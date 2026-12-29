import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { EFFORTS, PROVIDERS } from './providers.js';

export class SettingsError extends Error {}

export function normalizeBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new SettingsError('주소는 https://로 시작하는 전체 주소로 적어 주세요.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new SettingsError('주소는 https://로 시작해야 합니다. 같은 서버 안의 localhost만 http를 쓸 수 있습니다.');
  }
  if (url.username || url.password || url.search || url.hash) throw new SettingsError('주소에 계정 정보나 ?, # 뒤의 값은 넣을 수 없습니다.');
  return url.href.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

/** 관리자 화면에서 바꿀 수 있는 서비스 설정. 저장한 값, 환경 변수, 기본값 순서로 쓴다. */
const GENERAL = {
  dailyLimit: { env: 'DAILY_TRIP_LIMIT', fallback: 100, number: true },
  hourlyIpLimit: { env: 'HOURLY_IP_LIMIT', fallback: 10, number: true },
  tileUrl: { env: 'TILE_URL', fallback: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' },
  tileAttribution: {
    env: 'TILE_ATTRIBUTION',
    fallback: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
};
export function generalDefaults(env = {}) {
  return Object.fromEntries(Object.entries(GENERAL).map(([name, g]) => {
    const value = g.number ? Math.floor(Number(env[g.env])) : env[g.env];
    return [name, (g.number ? value > 0 : value) ? value : g.fallback];
  }));
}

/**
 * AI 연결과 서비스 설정을 저장한다. API 키는 관리자 비밀번호에서 만든 키로 암호화하므로
 * 비밀번호를 바꾸면 저장된 API 키를 다시 입력해야 한다.
 */
export function createSettings({ storage, password, env = {} }) {
  const { read, update } = storage.settings;
  const derived = new Map();

  const cipherKey = (salt) => {
    if (!derived.has(salt)) derived.set(salt, scryptSync(password, Buffer.from(salt, 'base64'), 32));
    return derived.get(salt);
  };
  const encrypt = (text, salt) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', cipherKey(salt), iv);
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  };
  const decrypt = (value, salt) => {
    if (!password) return null;
    try {
      const data = Buffer.from(value, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', cipherKey(salt), data.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(data.subarray(12, 28));
      return decipher.update(data.subarray(28), undefined, 'utf8') + decipher.final('utf8');
    } catch {
      return null;
    }
  };

  const envCredential = (id) => {
    if (env[PROVIDERS[id].envKey]) return env[PROVIDERS[id].envKey];
    // Anthropic SDK는 이 변수들을 스스로 읽으므로 키 없이도 연결할 수 있다.
    return id === 'claude' && (env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE) ? '' : null;
  };

  function configOf(data, id) {
    const provider = PROVIDERS[id];
    const saved = data.providers[id] ?? {};
    const fromEnv = envCredential(id);
    const savedKey = saved.key ? decrypt(saved.key, data.salt) : null;
    const apiKey = saved.key ? savedKey : fromEnv;
    return {
      id,
      apiKey,
      baseUrl: provider.customUrl ? saved.baseUrl ?? '' : provider.baseUrl,
      model: saved.model ?? provider.model,
      effort: saved.effort ?? provider.effort,
      keySource: saved.key ? (savedKey === null ? 'unreadable' : 'saved') : fromEnv !== null ? 'env' : 'none',
    };
  }
  // 직접 입력한 서버(예: 로컬 Ollama)는 키가 필요 없을 수 있다.
  const isReady = (c) => Boolean(c.model) && (PROVIDERS[c.id].customUrl
    ? Boolean(c.baseUrl) && c.keySource !== 'unreadable'
    : c.apiKey !== null);

  const activeId = (data) => data.active
    ?? Object.keys(PROVIDERS).find((id) => envCredential(id) !== null) ?? null;

  /** 저장된 값 위에 화면에서 입력한 값을 덮어쓴다. */
  function merge(data, id, input) {
    const provider = PROVIDERS[id];
    const current = configOf(data, id);
    const next = { ...current, model: input.model, effort: input.effort };
    if (input.apiKey) next.apiKey = input.apiKey;
    if (provider.customUrl) {
      next.baseUrl = normalizeBaseUrl(input.baseUrl);
      if (current.baseUrl && next.baseUrl !== current.baseUrl && current.keySource === 'saved' && !input.apiKey) {
        throw new SettingsError('주소를 바꿀 때는 API 키도 다시 입력해 주세요. 저장된 키가 다른 서버로 전송되는 것을 막기 위해서입니다.');
      }
    }
    return next;
  }

  const defaults = generalDefaults(env);

  return {
    defaults,
    async general() {
      return { ...defaults, ...(await read()).general };
    },
    async generalOverview() {
      return { values: (await read()).general ?? {}, defaults };
    },
    /** null인 항목은 저장하지 않아 환경 변수나 기본값을 따르게 한다. */
    async saveGeneral(input) {
      if (input.tileUrl) {
        const url = URL.canParse(input.tileUrl) ? new URL(input.tileUrl) : null;
        if (url?.protocol !== 'https:' || !['{z}', '{x}', '{y}'].every((part) => input.tileUrl.includes(part))) {
          throw new SettingsError('지도 주소는 https://로 시작하고 {z}, {x}, {y}가 들어 있어야 합니다.');
        }
        if (!input.tileAttribution) throw new SettingsError('지도를 바꾸면 그 지도의 출처 문구도 적어 주세요.');
      }
      await update((data) => {
        data.general = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null));
      });
    },
    async overview() {
      const data = await read();
      return {
        active: activeId(data),
        efforts: EFFORTS,
        providers: Object.entries(PROVIDERS).map(([id, p]) => {
          const c = configOf(data, id);
          return {
            id, label: p.label, keyUrl: p.keyUrl ?? null, warning: p.warning ?? null, customUrl: Boolean(p.customUrl),
            baseUrl: c.baseUrl ?? null, model: c.model, effort: c.effort, ready: isReady(c), keySource: c.keySource,
            keyHint: c.apiKey?.length >= 12 ? c.apiKey.slice(-4) : null,
          };
        }),
      };
    },
    async preview(id, input) {
      const config = merge(await read(), id, input);
      if (config.apiKey === null && !PROVIDERS[id].customUrl) throw new SettingsError('API 키를 먼저 입력해 주세요.');
      return config;
    },
    save: (id, input) => update((data) => {
      const next = merge(data, id, input);
      const entry = { ...data.providers[id], model: next.model, effort: next.effort };
      if (PROVIDERS[id].customUrl) entry.baseUrl = next.baseUrl;
      if (input.apiKey) entry.key = encrypt(input.apiKey, data.salt);
      data.providers[id] = entry;
      if (input.activate) {
        if (!isReady(configOf(data, id))) throw new SettingsError('API 키와 모델을 입력해야 사용할 수 있습니다.');
        data.active = id;
      }
    }),
    removeKey: (id) => update((data) => { delete data.providers[id]?.key; }),
    /** 지금 쓸 연결. 설정한 적이 없으면 null, 설정했지만 쓸 수 없으면 오류를 던진다. */
    async active() {
      const data = await read();
      const id = activeId(data);
      if (!id) return null;
      const config = configOf(data, id);
      if (!isReady(config)) throw new SettingsError(`${PROVIDERS[id].label} 연결을 쓸 수 없습니다. 관리자 페이지에서 API 키와 모델을 확인하세요.`);
      return config;
    },
  };
}
