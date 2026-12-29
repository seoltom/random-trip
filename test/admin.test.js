import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { createAdminRouter } from '../src/admin.js';
import { createApp } from '../src/app.js';
import { PROVIDERS, createCompleter, listModels, parseJson, testConnection } from '../src/providers.js';
import { SettingsError, createSettings, normalizeBaseUrl } from '../src/settings.js';
import { createFileStorage } from '../src/store.js';

const password = 'correct-horse-battery';
const KEY = 'sk-test-1234567890abcd';
const input = { model: 'm', effort: 'low', baseUrl: '', apiKey: KEY, activate: true };
let root;
let n = 0;
const servers = [];
const listen = async (server) => {
  servers.push(server);
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  return `http://127.0.0.1:${server.address().port}`;
};
before(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'admin-')); });
after(async () => {
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  await rm(root, { recursive: true, force: true });
});
const newDir = () => path.join(root, String(n++));

/** OpenAI 형식의 가짜 제공사 서버 */
async function fakeProvider(reply) {
  const requests = [];
  const url = await listen(http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const record = { path: req.url, headers: req.headers, body: body && JSON.parse(body) };
    requests.push(record);
    const { status = 200, json, content, finish = 'stop' } = reply(record, requests.length);
    if (json) {
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const part of [{ reasoning_content: '생각 중' }, { content: content.slice(0, 5) }, { content: content.slice(5) }]) {
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: part, finish_reason: null }] })}\n\n`);
    }
    res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`);
  }).listen(0));
  return { requests, baseUrl: `${url}/v1` };
}
const ask = { system: 's', prompt: 'p', schema: z.object({ ok: z.boolean() }), sessionId: 'trip-1' };

test('OpenAI 형식 제공사에 스키마, effort, 세션을 보내고 스트림을 읽는다', async () => {
  const { requests, baseUrl } = await fakeProvider(() => ({ content: '{"ok":true}' }));
  const text = await createCompleter({ id: 'openai', apiKey: KEY, baseUrl, model: 'gpt', effort: 'low' })(ask);
  assert.deepEqual(parseJson(text), { ok: true });
  const { body, headers, path: url } = requests[0];
  assert.equal(url, '/v1/chat/completions');
  assert.equal(headers.authorization, `Bearer ${KEY}`);
  assert.equal(body.reasoning_effort, 'low');
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.response_format.json_schema.schema.additionalProperties, false);
  assert.equal(headers['x-opencode-session'], undefined);

  await createCompleter({ id: 'opencode-go', apiKey: KEY, baseUrl, model: 'k', effort: '' })(ask);
  assert.equal(requests[1].headers['x-opencode-session'], 'trip-1');
  assert.match(requests[1].headers['user-agent'], /^random-trip/);
  assert.ok(!('reasoning_effort' in requests[1].body));

  await createCompleter({ id: 'minimax', apiKey: KEY, baseUrl, model: 'M', effort: 'low' })(ask);
  assert.ok(!('response_format' in requests[2].body));
  assert.match(requests[2].body.messages[0].content, /JSON Schema/);
});

test('옵션을 지원하지 않는 모델은 옵션 없이 다시 요청하고 다른 오류는 그대로 알린다', async () => {
  const a = await fakeProvider((r, i) => (i === 1 ? { status: 400, json: { error: { message: 'unsupported' } } } : { content: '<think>{x}</think>```json\n{"ok":true}\n```' }));
  assert.ok(await testConnection({ id: 'custom', apiKey: null, baseUrl: a.baseUrl, model: 'x', effort: 'low' }) >= 0);
  assert.ok(!('response_format' in a.requests[1].body) && !('reasoning_effort' in a.requests[1].body));
  const b = await fakeProvider(() => ({ status: 401, json: { error: { message: 'bad key' } } }));
  await assert.rejects(testConnection({ id: 'openai', apiKey: KEY, baseUrl: b.baseUrl, model: 'x', effort: '' }), { status: 401 });
  assert.equal(b.requests.length, 1);
  const c = await fakeProvider(() => ({ content: '{"ok":true}', finish: 'length' }));
  await assert.rejects(testConnection({ id: 'openai', apiKey: KEY, baseUrl: c.baseUrl, model: 'x', effort: '' }), /length/);
});

test('Claude는 지원하는 모델에만 fallback과 effort를 보낸다', async () => {
  const bodies = [];
  const clients = { anthropic: () => ({ beta: { messages: { stream(body) {
    bodies.push(body);
    return { finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] }) };
  } } } }) };
  for (const model of ['claude-opus-5-6', 'claude-haiku-4-5']) await testConnection({ id: 'claude', apiKey: KEY, model, effort: 'low' }, clients);
  assert.equal(bodies[0].fallbacks, 'default');
  assert.equal(bodies[0].output_config.effort, 'low');
  assert.ok(!('fallbacks' in bodies[1]) && !('effort' in bodies[1].output_config));
});

test('모델 목록에서 글을 쓰는 모델만 고른다', async () => {
  const { baseUrl } = await fakeProvider(() => ({ json: { object: 'list', data: [
    { id: 'models/gemini-b' }, { id: 'models/gemini-embedding-2' }, { id: 'models/gemini-a', type: 'chat' }, { id: 'e', type: 'embedding' },
  ] } }));
  assert.deepEqual(await listModels({ id: 'gemini', apiKey: KEY, baseUrl }), ['gemini-a', 'gemini-b']);
  assert.ok(!(await listModels({ id: 'opencode-go', apiKey: KEY, baseUrl })).includes('e'));
  assert.ok((await listModels({ id: 'minimax' })).includes(PROVIDERS.minimax.model));
});

test('API 키는 암호화해 저장하고 비밀번호가 바뀌면 읽지 못한다', async () => {
  const dir = newDir();
  const settings = createSettings({ storage: createFileStorage(dir), password });
  assert.equal(await settings.active(), null);
  await settings.save('openai', input);
  assert.ok(!(await readFile(path.join(dir, 'settings.json'), 'utf8')).includes(KEY));
  assert.equal((await settings.active()).apiKey, KEY);
  await settings.save('openai', { ...input, apiKey: '', model: 'new' });
  assert.deepEqual([(await settings.active()).apiKey, (await settings.active()).model], [KEY, 'new']);

  const changed = createSettings({ storage: createFileStorage(dir), password: 'another-password' });
  await assert.rejects(changed.active(), SettingsError);
  assert.equal((await changed.overview()).providers.find((p) => p.id === 'openai').keySource, 'unreadable');
  await settings.removeKey('openai');
  await assert.rejects(settings.active(), SettingsError);
});

test('환경 변수 키로도 연결되고 동시에 저장해도 잃지 않는다', async () => {
  const settings = createSettings({ storage: createFileStorage(newDir()), password, env: { GEMINI_API_KEY: KEY } });
  assert.equal((await settings.active()).id, 'gemini');
  await Promise.all(['openai', 'claude', 'minimax'].map((id) => settings.save(id, { ...input, activate: false })));
  const saved = (await settings.overview()).providers.filter((p) => p.keySource === 'saved').map((p) => p.id);
  assert.deepEqual(saved, ['claude', 'openai', 'minimax']);
  assert.equal((await settings.active()).id, 'gemini');
});

test('직접 입력 주소를 검사하고 주소가 바뀌면 키를 다시 요구한다', async () => {
  assert.equal(normalizeBaseUrl('https://a.com/v1/chat/completions/'), 'https://a.com/v1');
  assert.equal(normalizeBaseUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1');
  for (const bad of ['', 'a.com', 'http://a.com/v1', 'file:///etc', 'https://u:p@a.com']) assert.throws(() => normalizeBaseUrl(bad), SettingsError, bad);
  const settings = createSettings({ storage: createFileStorage(newDir()), password });
  await settings.save('custom', { ...input, baseUrl: 'https://a.com/v1' });
  await assert.rejects(settings.preview('custom', { ...input, apiKey: '', baseUrl: 'https://b.com/v1' }), SettingsError);
  await assert.rejects(settings.save('custom', { ...input, apiKey: '', baseUrl: 'https://b.com/v1' }), SettingsError);
});

test('관리자 API는 로그인해야 쓸 수 있고 키를 돌려주지 않는다', async () => {
  const dir = newDir();
  const settings = createSettings({ storage: createFileStorage(dir), password });
  const url = await listen(createApp({ store: createFileStorage(dir).trips, admin: createAdminRouter({ settings, storage: createFileStorage(dir), password }) }).listen(0));
  const call = (method, route, body, headers = {}) => fetch(`${url}/api/admin${route}`, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body),
  });
  for (const [m, r] of [['GET', '/settings'], ['PUT', '/providers/openai'], ['DELETE', '/providers/openai/key'], ['POST', '/providers/openai/test'], ['POST', '/providers/openai/models']]) {
    assert.equal((await call(m, r, m === 'GET' ? undefined : input)).status, 401, r);
  }
  assert.equal((await call('GET', '/settings', undefined, { cookie: `admin=${Date.now() + 9999}.forged` })).status, 401);
  assert.equal((await call('POST', '/login', { password }, { 'sec-fetch-site': 'cross-site' })).status, 403);

  const login = await call('POST', '/login', { password });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  const auth = { cookie: setCookie.split(';')[0] };
  const saved = await call('PUT', '/providers/openai', input, auth);
  assert.equal(saved.status, 200);
  const text = await saved.text();
  assert.ok(!text.includes(KEY));
  assert.equal(JSON.parse(text).active, 'openai');
  assert.equal((await call('PUT', '/providers/nope', input, auth)).status, 404);
  assert.equal((await call('PUT', '/providers/openai', { ...input, model: '' }, auth)).status, 400);
  assert.equal((await call('POST', '/providers/claude/test', { ...input, apiKey: '' }, auth)).status, 422);

  for (let i = 0; i < 8; i++) assert.equal((await call('POST', '/login', { password: 'x' })).status, 401);
  assert.equal((await call('POST', '/login', { password })).status, 429);
});

test('비밀번호가 짧으면 관리자 기능이 꺼지고, 연결이 깨지면 샘플 대신 오류를 알린다', async () => {
  const dir = newDir();
  const settings = createSettings({ storage: createFileStorage(dir), password });
  const url = await listen(createApp({
    store: createFileStorage(dir).trips, admin: createAdminRouter({ settings, storage: createFileStorage(dir), password: 'short' }),
    resolvePlan: async () => { throw new SettingsError('키 없음'); },
  }).listen(0));
  assert.equal((await (await fetch(`${url}/api/admin/session`)).json()).enabled, false);
  const res = await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    scope: 'domestic', departure: '서울', days: 2, budget: 40, people: 1, companion: 'solo', transport: 'any', pace: 'slow', stay: 'any',
  }) });
  assert.equal(res.status, 503);
});

test('서비스 설정은 저장한 값, 환경 변수, 기본값 순서로 쓴다', async () => {
  const settings = createSettings({ storage: createFileStorage(newDir()), password, env: { DAILY_TRIP_LIMIT: '7', HOURLY_IP_LIMIT: 'abc' } });
  assert.deepEqual([(await settings.general()).dailyLimit, (await settings.general()).hourlyIpLimit], [7, 10]);
  const empty = { dailyLimit: null, hourlyIpLimit: null, tileUrl: null, tileAttribution: null };
  await settings.saveGeneral({ ...empty, dailyLimit: 3, tileUrl: 'https://t.example/{z}/{x}/{y}.png?key=1', tileAttribution: '출처' });
  assert.equal((await settings.general()).dailyLimit, 3);
  assert.equal((await settings.general()).tileAttribution, '출처');
  for (const bad of [{ tileUrl: 'http://t/{z}/{x}/{y}', tileAttribution: 'a' }, { tileUrl: 'https://t/{z}', tileAttribution: 'a' }, { tileUrl: 'https://t/{z}/{x}/{y}' }]) {
    await assert.rejects(settings.saveGeneral({ ...empty, ...bad }), SettingsError);
  }
  await settings.save('openai', input);
  assert.equal((await settings.general()).dailyLimit, 3);
  await settings.saveGeneral(empty);
  assert.equal((await settings.general()).dailyLimit, 7);
  assert.equal((await settings.active()).apiKey, KEY);
});
