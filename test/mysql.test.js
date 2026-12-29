import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import mysql from 'mysql2/promise';
import { createMysqlStorage, readDbConfig } from '../src/mysql.js';
import { SettingsError, createSettings } from '../src/settings.js';
import { JOB_LIMIT_MS, StorageError } from '../src/store.js';

test('DB 환경 변수를 읽고 일부만 있으면 오류를 낸다', () => {
  assert.equal(readDbConfig({}), null);
  assert.deepEqual(readDbConfig({ DATABASE_URL: 'mysql://u:p%40ss@localhost:3307/db' }), { host: '127.0.0.1', port: 3307, user: 'u', password: 'p@ss', database: 'db' });
  assert.deepEqual(readDbConfig({ DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'db' }), { host: '127.0.0.1', port: 3306, user: 'u', password: 'p', database: 'db' });
  assert.throws(() => readDbConfig({ DB_HOST: 'h' }), /DB_USER, DB_NAME/);
  assert.throws(() => readDbConfig({ DATABASE_URL: 'postgres://u:p@h/db' }), /mysql/);
});

test('DB에 연결할 수 없으면 이유를 담은 저장소 오류를 낸다', async () => {
  const storage = createMysqlStorage({ host: '127.0.0.1', port: 1, user: 'u', password: 'p', database: 'd' });
  await assert.rejects(storage.check(), (e) => e instanceof StorageError && /연결할 수 없습니다/.test(e.message));
  await storage.close();
});

// 실제 DB 테스트. 표를 지우므로 반드시 시험용 DB 주소를 넣는다.
const url = process.env.TEST_DATABASE_URL;
const options = { skip: url ? false : 'TEST_DATABASE_URL이 없음' };
const storages = [];
const connect = () => {
  const storage = createMysqlStorage(readDbConfig({ DATABASE_URL: url }));
  storages.push(storage);
  return storage;
};
const raw = async (sql, values) => {
  const connection = await mysql.createConnection(readDbConfig({ DATABASE_URL: url }));
  try {
    return (await connection.query(sql, values))[0];
  } finally {
    await connection.end();
  }
};
after(() => Promise.all(storages.map((s) => s.close())));

test('여행을 저장, 수정, 조회, 집계, 정리한다', options, async () => {
  await raw('DROP TABLE IF EXISTS randomtrip_trips, randomtrip_settings');
  const [a, b] = [connect(), connect()];
  await Promise.all([a.check(), b.check()]); // 두 프로세스가 동시에 표를 만들어도 된다.
  const id = a.trips.newId();
  const trip = { id, status: 'pending', createdAt: Date.now(), destination: { name: '경주' }, plan: { title: '한글 😀' } };
  await a.trips.save(trip);
  await a.trips.save({ ...trip, status: 'done' });
  assert.deepEqual(await b.trips.get(id), { ...trip, status: 'done' });
  assert.equal(await a.trips.countToday(), 1);
  const swapped = id.slice(0, 9) + id.slice(9).replace(/[a-zA-Z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
  assert.equal(await a.trips.get(swapped), null);
  assert.equal(await a.trips.get("' OR 1=1 --"), null);

  const old = '20200101-abcdefghijkl';
  await a.trips.save({ ...trip, id: old, createdAt: Date.now() - JOB_LIMIT_MS - 20_000 });
  assert.equal((await a.trips.get(old)).status, 'failed');
  await a.trips.cleanup();
  assert.equal(await a.trips.get(old), null);
  assert.ok(await a.trips.get(id));
});

test('여러 프로세스가 동시에 설정을 바꿔도 잃지 않고, 실패하면 되돌린다', options, async () => {
  const [a, b] = [connect(), connect()].map((storage) => createSettings({ storage, password: 'correct-horse-battery' }));
  const input = { model: 'm', effort: 'low', apiKey: 'sk-test-1234567890abcd' };
  await Promise.all(['claude', 'openai', 'gemini', 'minimax', 'opencode-go', 'opencode-zen'].map((id, i) => (i % 2 ? a : b).save(id, { ...input, activate: id === 'openai' })));
  assert.equal((await a.overview()).providers.filter((p) => p.keySource === 'saved').length, 6);
  assert.equal((await b.active()).apiKey, input.apiKey);
  await assert.rejects(a.save('custom', { ...input, model: '', baseUrl: 'https://a.com/v1', activate: true }), SettingsError);
  assert.equal((await b.active()).id, 'openai');
  assert.equal((await b.overview()).providers.at(-1).baseUrl, '');
});

test('DB가 연결을 끊어도 다시 연결한다', options, async () => {
  const storage = connect();
  await storage.trips.countToday();
  for (const { Id } of await raw('SHOW PROCESSLIST').then((rows) => rows.filter((r) => r.Command === 'Sleep'))) await raw(`KILL ${Number(Id)}`).catch(() => {});
  assert.equal(await storage.trips.countToday(), 1);
});
