import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import OpenAI from 'openai';
import { z } from 'zod';

export const EFFORTS = ['', 'low', 'medium', 'high']; // ''는 모델 기본값

/**
 * jsonSchema: response_format의 json_schema를 요청에 쓸지 여부. 문서에 없는 곳은 프롬프트로 형식을 지시한다.
 * tokenLimit: max_completion_tokens를 지원한다고 확인된 곳만 켠다.
 * 기본 모델은 2026-12-28 공식 문서 기준이며, 관리자 화면에서 최신 목록을 불러와 바꿀 수 있다.
 */
export const PROVIDERS = {
  claude: {
    label: 'Claude', kind: 'anthropic', envKey: 'ANTHROPIC_API_KEY', model: 'claude-opus-5-6', effort: 'low',
    keyUrl: 'https://platform.claude.com',
  },
  openai: {
    label: 'GPT (OpenAI)', baseUrl: 'https://api.openai.com/v1', envKey: 'OPENAI_API_KEY', model: 'gpt-6.3-astra', effort: 'low',
    jsonSchema: true, tokenLimit: true, modelFilter: /^gpt-(?!.*(image|audio|realtime|transcribe|tts|live))/,
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  gemini: {
    label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', envKey: 'GEMINI_API_KEY', model: 'gemini-helium', effort: 'low',
    jsonSchema: true, tokenLimit: true, modelFilter: /^gemini-(?!.*(image|audio|embedding|tts|live|decision))/,
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  minimax: {
    label: 'MiniMax', baseUrl: 'https://api.minimax.io/v1', envKey: 'MINIMAX_API_KEY', model: 'MiniMax-M4', effort: 'low',
    tokenLimit: true, models: ['MiniMax-M4', 'MiniMax-M4-Highspeed', 'MiniMax-M3.1-Flash', 'MiniMax-M3'],
    keyUrl: 'https://platform.minimax.io',
  },
  'opencode-go': {
    label: 'OpenCode Go', baseUrl: 'https://opencode.ai/inference/go/openai/v1', envKey: 'OPENCODE_API_KEY', model: 'kimi-k3', effort: '',
    jsonSchema: true, sessionHeader: 'x-opencode-session', keyUrl: 'https://opencode.ai/docs/go',
    warning: 'OpenCode Go는 코딩 에이전트용 구독 상품입니다. 공식 문서가 코딩 에이전트다운 사용을 요구하고 이용 내역을 감시하므로, 여행 서비스에 쓰면 제한될 수 있습니다. 공개 운영에는 종량제인 OpenCode Zen을 권합니다.',
  },
  'opencode-zen': {
    label: 'OpenCode Zen', baseUrl: 'https://opencode.ai/inference/openai/v1', envKey: 'OPENCODE_ZEN_API_KEY', model: 'deepseek-v4.1-flash', effort: '',
    jsonSchema: true, sessionHeader: 'x-opencode-session', keyUrl: 'https://opencode.ai/docs/zen',
  },
  custom: {
    label: '직접 입력 (OpenAI 호환)', baseUrl: '', customUrl: true, model: '', effort: '', jsonSchema: true,
    warning: 'OpenRouter, DeepSeek, Ollama처럼 OpenAI Chat Completions 형식을 지원하는 서비스를 연결합니다.',
  },
};

/** AI가 답은 했지만 쓸 수 없는 경우. 한 번 더 시도할 가치가 있다. */
export class PlanError extends Error {}

/** 생각 과정 태그나 코드 블록이 섞여 와도 JSON 본문만 읽는다. */
export function parseJson(text) {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  try {
    return JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
  } catch {
    throw new PlanError('AI 응답을 읽을 수 없습니다.');
  }
}

const USER_AGENT = 'random-trip/0.2';
const defaultClients = {
  anthropic: ({ apiKey }) => new Anthropic({ ...(apiKey ? { apiKey } : {}), maxRetries: 2 }),
  openai: ({ apiKey, baseUrl }) => new OpenAI({
    apiKey: apiKey || 'none', baseURL: baseUrl, maxRetries: 2, organization: null, project: null,
    defaultHeaders: { 'User-Agent': USER_AGENT },
  }),
};

// 거절 시 다른 모델로 이어받는 기능과 effort는 지원하는 모델에만 보낸다.
const CLAUDE_FALLBACK = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/;
const CLAUDE_NO_EFFORT = /^claude-(haiku-4|sonnet-4-5)/;

async function completeClaude(client, config, { system, prompt, schema, signal }) {
  const { type, schema: jsonSchema } = betaZodOutputFormat(schema);
  const effort = config.effort && !CLAUDE_NO_EFFORT.test(config.model) ? { effort: config.effort } : {};
  const message = await client.beta.messages.stream({
    model: config.model,
    max_tokens: 32000,
    ...(CLAUDE_FALLBACK.test(config.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    output_config: { ...effort, format: { type, schema: jsonSchema } },
    system,
    messages: [{ role: 'user', content: prompt }],
  }, { signal }).finalMessage();
  if (message.stop_reason !== 'end_turn') throw new PlanError(`생성 중단: ${message.stop_reason}`);
  return message.content.filter((b) => b.type === 'text').at(-1)?.text ?? '';
}

async function completeOpenAi(client, config, { system, prompt, schema, signal, sessionId }) {
  const provider = PROVIDERS[config.id];
  const { $schema, ...jsonSchema } = z.toJSONSchema(schema);

  async function request(strict) {
    const useSchema = strict && provider.jsonSchema;
    const stream = await client.chat.completions.create({
      model: config.model,
      stream: true, // 긴 생성 중에 중간 프록시가 연결을 끊지 않게 한다.
      messages: [
        { role: 'system', content: useSchema ? system : `${system}\n\n다음 JSON Schema를 만족하는 JSON 객체 하나만 출력하세요. 다른 글은 쓰지 마세요.\n${JSON.stringify(jsonSchema)}` },
        { role: 'user', content: prompt },
      ],
      ...(useSchema ? { response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: jsonSchema } } } : {}),
      ...(strict && config.effort ? { reasoning_effort: config.effort } : {}),
      ...(provider.tokenLimit ? { max_completion_tokens: 32000 } : {}),
    }, {
      signal,
      ...(provider.sessionHeader && sessionId ? { headers: { [provider.sessionHeader]: sessionId } } : {}),
    });
    let text = '';
    let finish = null;
    for await (const chunk of stream) {
      const choice = chunk.choices?.[0];
      text += choice?.delta?.content ?? '';
      finish = choice?.finish_reason ?? finish;
    }
    if (finish && finish !== 'stop') throw new PlanError(`생성 중단: ${finish}`);
    if (!text) throw new PlanError('AI가 빈 응답을 보냈습니다.');
    return text;
  }

  try {
    return await request(true);
  } catch (error) {
    // 모델이 JSON 스키마나 effort를 지원하지 않으면 400이 온다. 그 옵션 없이 다시 요청한다.
    if (error.status !== 400 || !(provider.jsonSchema || config.effort)) throw error;
    console.warn(`${config.id}/${config.model}: 기본 형식으로 다시 요청합니다. ${error.message}`);
    return request(false);
  }
}

/** config: { id, apiKey, baseUrl, model, effort } */
export function createCompleter(config, clients = defaultClients) {
  const kind = PROVIDERS[config.id].kind ?? 'openai';
  const client = clients[kind](config);
  return (input) => (kind === 'anthropic' ? completeClaude : completeOpenAi)(client, config, input);
}

export async function listModels(config, clients = defaultClients) {
  const provider = PROVIDERS[config.id];
  if (provider.models) return provider.models;
  const client = clients[provider.kind ?? 'openai'](config);
  const ids = [];
  for await (const model of client.models.list({}, { signal: AbortSignal.timeout(20_000) })) {
    // OpenCode 목록에는 임베딩 같은 다른 종류의 모델이 섞여 있다.
    if (provider.sessionHeader && model.type && model.type !== 'chat') continue;
    const id = model.id.replace(/^models\//, '');
    if (!provider.modelFilter || provider.modelFilter.test(id)) ids.push(id);
    if (ids.length >= 1000) break;
  }
  return ids.sort();
}

const testSchema = z.object({ ok: z.boolean() });
export async function testConnection(config, clients) {
  const started = Date.now();
  const text = await createCompleter(config, clients)({
    system: '연결 확인용 요청입니다.', prompt: 'ok 값이 true인 JSON 객체로 답하세요.', schema: testSchema,
    signal: AbortSignal.timeout(60_000), sessionId: `test-${started}`,
  });
  if (!testSchema.safeParse(parseJson(text)).success) throw new PlanError('AI가 정해진 형식으로 답하지 않았습니다. 다른 모델을 골라 주세요.');
  return Date.now() - started;
}

/** 관리자에게만 보여 주는 오류 설명 */
export function explainError(error, apiKey) {
  if (error instanceof PlanError) return error.message;
  if (error.name === 'TimeoutError' || /abort|timed? ?out/i.test(`${error.name} ${error.message}`)) return '응답이 너무 늦어 중단했습니다. 다른 모델을 고르거나 잠시 뒤 다시 시도하세요.';
  const reason = {
    401: 'API 키가 올바르지 않습니다.',
    402: '계정 잔액이 부족합니다.',
    403: '이 키로는 사용할 권한이 없습니다.',
    404: '모델 이름이나 주소를 찾을 수 없습니다.',
    429: '사용 한도를 넘었거나 잔액이 부족합니다.',
  }[error.status] ?? (error.status ? `제공사가 오류를 보냈습니다(${error.status}).` : '제공사에 연결할 수 없습니다. 주소를 확인하세요.');
  let detail = String(error.message ?? '').slice(0, 300);
  if (apiKey) detail = detail.replaceAll(apiKey, '(키 숨김)');
  return `${reason} 상세: ${detail}`;
}
