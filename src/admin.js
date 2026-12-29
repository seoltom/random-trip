import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { EFFORTS, PROVIDERS, explainError, listModels, testConnection } from './providers.js';
import { SettingsError } from './settings.js';
import { StorageError } from './store.js';

const SESSION_MS = 12 * 3600_000;
const LOGIN_WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 8;
export const MIN_PASSWORD = 10;

const inputSchema = z.object({
  model: z.string().trim().min(1).max(120).regex(/^[\w.:/@-]+$/),
  effort: z.enum(EFFORTS),
  baseUrl: z.string().trim().max(300).default(''),
  // 빈 값이면 저장된 키를 그대로 쓴다. 헤더에 넣을 수 없는 문자는 받지 않는다.
  apiKey: z.string().trim().max(500).regex(/^[\x21-\x7e]*$/).default(''),
  activate: z.boolean().default(false),
});

const generalSchema = z.object({
  dailyLimit: z.number().int().min(1).max(100_000).nullable(),
  hourlyIpLimit: z.number().int().min(1).max(1000).nullable(),
  tileUrl: z.string().trim().min(1).max(500).nullable(),
  tileAttribution: z.string().trim().min(1).max(500).nullable(),
});

const sha = (text) => createHash('sha256').update(text).digest();

export function createAdminRouter({ settings, storage, password, clients }) {
  const router = express.Router();
  const enabled = Boolean(password) && password.length >= MIN_PASSWORD;
  const sessionKey = enabled ? scryptSync(password, 'random-trip-admin-session', 32) : null;
  const failures = new Map();

  const sign = (expires) => createHmac('sha256', sessionKey).update(String(expires)).digest('base64url');
  const isLoggedIn = (req) => {
    if (!enabled) return false;
    const [expires, mac] = (/(?:^|;\s*)admin=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '').split('.');
    return Boolean(mac) && Number(expires) > Date.now() && timingSafeEqual(sha(mac), sha(sign(expires)));
  };
  const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/api/admin' });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const site = req.headers['sec-fetch-site'];
    if (req.method !== 'GET' && site && site !== 'same-origin') return res.status(403).json({ error: '허용되지 않은 요청이에요.' });
    next();
  });
  router.use(express.json({ limit: '10kb' }));

  router.get('/session', (req, res) => res.json({ enabled, loggedIn: isLoggedIn(req), minPassword: MIN_PASSWORD }));

  router.post('/login', (req, res) => {
    if (!enabled) return res.status(403).json({ error: '관리자 비밀번호가 설정되지 않았어요.' });
    const now = Date.now();
    for (const [ip, f] of failures) if (now - f.start > LOGIN_WINDOW_MS) failures.delete(ip);
    const record = failures.get(req.ip) ?? { start: now, count: 0 };
    if (record.count >= MAX_FAILURES) return res.status(429).json({ error: '로그인 시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요.' });
    if (!timingSafeEqual(sha(String(req.body?.password ?? '')), sha(password))) {
      record.count += 1;
      failures.set(req.ip, record);
      return res.status(401).json({ error: '비밀번호가 맞지 않아요.' });
    }
    failures.delete(req.ip);
    const expires = now + SESSION_MS;
    res.cookie('admin', `${expires}.${sign(expires)}`, { ...cookieOptions(req), maxAge: SESSION_MS });
    res.json({ ok: true });
  });
  router.post('/logout', (req, res) => {
    res.clearCookie('admin', cookieOptions(req));
    res.json({ ok: true });
  });

  router.use((req, res, next) => (isLoggedIn(req) ? next() : res.status(401).json({ error: '다시 로그인해 주세요.' })));

  router.param('id', (req, res, next, id) => (Object.hasOwn(PROVIDERS, id) ? next() : res.status(404).json({ error: '없는 AI예요.' })));
  const readInput = (req, res, next) => {
    // 모델을 고르기 전에도 목록은 불러올 수 있어야 한다.
    const body = req.path.endsWith('/models') ? { ...req.body, model: req.body?.model || '-' } : req.body;
    const parsed = inputSchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ error: '모델 이름과 API 키에 빈칸이나 한글이 없는지 확인해 주세요.' });
    req.input = parsed.data;
    next();
  };
  const handle = (work) => async (req, res) => {
    try {
      res.json(await work(req));
    } catch (error) {
      if (error instanceof SettingsError) return res.status(422).json({ error: error.message });
      if (!(error instanceof StorageError)) throw error;
      console.error(error.message, error.cause?.message ?? '');
      res.status(503).json({ error: error.message });
    }
  };
  /** 제공사 쪽 오류는 원인을 화면에 알려 준다. */
  const callProvider = (work) => handle(async (req) => {
    const config = await settings.preview(req.params.id, req.input);
    try {
      return await work(config);
    } catch (error) {
      throw new SettingsError(explainError(error, config.apiKey));
    }
  });

  const generalView = async () => ({
    ...await settings.generalOverview(),
    storage: storage.kind,
    today: await storage.trips.countToday(),
  });
  router.get('/general', handle(generalView));
  router.put('/general', (req, res, next) => {
    const parsed = generalSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: '하루 횟수는 1~100,000, IP당 횟수는 1~1,000 사이의 정수로 적어 주세요.' });
    req.input = parsed.data;
    next();
  }, handle(async (req) => {
    await settings.saveGeneral(req.input);
    return generalView();
  }));

  router.get('/settings', handle(() => settings.overview()));
  router.put('/providers/:id', readInput, handle(async (req) => {
    await settings.save(req.params.id, req.input);
    return settings.overview();
  }));
  router.delete('/providers/:id/key', handle(async (req) => {
    await settings.removeKey(req.params.id);
    return settings.overview();
  }));
  router.post('/providers/:id/models', readInput, callProvider(async (config) => ({ models: await listModels(config, clients) })));
  router.post('/providers/:id/test', readInput, callProvider(async (config) => ({ ms: await testConnection(config, clients) })));
  return router;
}
