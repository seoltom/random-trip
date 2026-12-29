import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { conditionsSchema } from '../src/conditions.js';
import { NoMatchError, destinations, minimumCost, pickDestination } from '../src/destinations.js';
import { createPlanner, distanceKm, finalizePlan } from '../src/planner.js';
import { PlanError } from '../src/providers.js';
import { sampleDestination, samplePlan } from '../src/sample.js';
import { JOB_LIMIT_MS, createFileStorage } from '../src/store.js';

const base = {
  scope: 'any', areas: [], departure: '서울', days: 2, startDate: null, budget: 40, people: 2,
  companion: 'couple', transport: 'public', styles: ['food'], pace: 'normal', stay: 'any', note: '', exclude: [],
};
let dir;
const servers = [];
before(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'trip-')); });
after(async () => {
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  await rm(dir, { recursive: true, force: true });
});

async function start(name, options) {
  const store = createFileStorage(path.join(dir, name)).trips;
  const server = createApp({ store, ...options }).listen(0);
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(`${url}/api/trips`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { url, post, store };
}

test('후보 데이터가 올바르다', () => {
  assert.equal(new Set(destinations.map((d) => d.name)).size, destinations.length);
  for (const d of destinations) {
    assert.ok(Math.abs(d.lat) <= 90 && Math.abs(d.lng) <= 180 && d.fare > 0 && d.perDay > 0, d.name);
    if (d.area === 'domestic') assert.ok(d.lat > 33 && d.lat < 38.7 && d.lng > 125 && d.lng < 131.5, d.name);
  }
});

test('추첨은 지역, 일정, 예산, 출발지, 제외 조건을 지킨다', () => {
  for (let i = 0; i < 500; i++) {
    const d = pickDestination({ ...base, scope: 'domestic', exclude: ['부산'] });
    assert.equal(d.area, 'domestic');
    assert.ok(!['서울', '부산'].includes(d.name));
    assert.ok(minimumCost(d, 2) <= 40);
    assert.equal(pickDestination({ ...base, scope: 'overseas', areas: ['europe'], days: 7, budget: 900 }).area, 'europe');
  }
});

test('조건이 불가능하면 이유를 알려 준다', () => {
  assert.throws(() => pickDestination({ ...base, scope: 'overseas', areas: ['europe'] }), (e) => e instanceof NoMatchError && /5일/.test(e.message));
  assert.throws(() => pickDestination({ ...base, scope: 'overseas', areas: ['japan'], budget: 10 }), /44만원/);
});

test('잘못된 조건을 거른다', () => {
  assert.ok(conditionsSchema.safeParse(base).success);
  for (const bad of [{ days: 0 }, { days: 11 }, { budget: -1 }, { scope: 'moon' }, { startDate: '2026-02-31' }, { note: 'a'.repeat(201) }]) {
    assert.equal(conditionsSchema.safeParse({ ...base, ...bad }).success, false, JSON.stringify(bad));
  }
});

test('합계를 직접 계산하고 엉뚱한 좌표를 뺀다', () => {
  const raw = structuredClone(samplePlan);
  raw.days[0].stops[0].lat = 0;
  const plan = finalizePlan(raw, base, sampleDestination);
  assert.equal(plan.days[0].stops.length, 4);
  assert.equal(plan.cost.total, 100000 + 50000 + 15000 + 6000);
  assert.throws(() => finalizePlan(samplePlan, { ...base, days: 3 }, sampleDestination), PlanError);
  const d = distanceKm({ lat: 37.5665, lng: 126.978 }, { lat: 35.1796, lng: 129.0756 });
  assert.ok(d > 315 && d < 335);
});

test('AI 결과가 잘못되면 한 번만 다시 시도한다', async () => {
  const run = async (...replies) => {
    let calls = 0;
    const plan = createPlanner(async ({ prompt }) => {
      assert.match(prompt, /경주/);
      const reply = replies[calls++];
      if (reply instanceof Error) throw reply;
      return reply;
    });
    const result = await plan(base, sampleDestination).catch((e) => e);
    return { result, calls };
  };
  const good = JSON.stringify(samplePlan);
  assert.equal((await run('{', good)).result.days.length, 2);
  const failed = await run('x', new PlanError('refusal'));
  assert.ok(failed.result instanceof PlanError);
  assert.equal(failed.calls, 2);
  assert.equal((await run(new Error('network'))).calls, 1);
});

test('생성 요청 뒤 조회하면 완성된 여정이 나오고 요청 사항은 공개되지 않는다', async () => {
  const { url, post } = await start('ok', { resolvePlan: async () => async (c, d) => finalizePlan(samplePlan, c, { ...d, ...sampleDestination }) });
  const res = await post({ ...base, note: '비밀 메모' });
  assert.equal(res.status, 202);
  const { id, status } = await res.json();
  assert.equal(status, 'pending');
  let trip;
  for (let i = 0; i < 50; i++) {
    trip = await (await fetch(`${url}/api/trips/${id}`)).json();
    if (trip.status !== 'pending') break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(trip.status, 'done');
  assert.ok(!JSON.stringify(trip).includes('비밀 메모'));
});

test('생성 실패와 잘못된 요청을 구분해 응답한다', async () => {
  const { url, post } = await start('fail', { resolvePlan: async () => async () => { throw new Error('boom'); } });
  const { id } = await (await post(base)).json();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await (await fetch(`${url}/api/trips/${id}`)).json()).status, 'failed');
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ ...base, budget: 5 })).status, 422);
  assert.equal((await fetch(`${url}/api/trips/..%2F..%2Fpackage`)).status, 404);
  assert.equal((await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
});

test('사용자별 한도와 하루 한도를 지킨다', async () => {
  const a = await start('ip', { getGeneral: async () => ({ dailyLimit: 100, hourlyIpLimit: 1 }) });
  assert.equal((await a.post(base)).status, 202);
  assert.equal((await a.post(base)).status, 429);
  const b = await start('daily', { getGeneral: async () => ({ dailyLimit: 1, hourlyIpLimit: 100 }) });
  assert.equal((await b.post(base)).status, 202);
  assert.equal((await b.post(base)).status, 429);
});

test('중단된 작업은 실패로 보이고 오래된 여정은 지워진다', async () => {
  const store = createFileStorage(path.join(dir, 'store')).trips;
  const id = store.newId();
  await store.save({ id, status: 'pending', createdAt: Date.now() - JOB_LIMIT_MS - 20_000 });
  assert.equal((await store.get(id)).status, 'failed');
  const old = '20200101-abcdefghijkl';
  await writeFile(path.join(dir, 'store', `${old}.json`), '{}');
  await store.cleanup();
  assert.equal(await store.get(old), null);
  assert.ok(await store.get(id));
});
