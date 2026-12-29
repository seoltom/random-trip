import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';

const ID = /^\d{8}-[A-Za-z0-9_-]{12}$/;
export const KEEP_DAYS = 90;
export const JOB_LIMIT_MS = 5 * 60 * 1000;

export const kstDay = (ms) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10).replaceAll('-', '');

/** 저장소에 문제가 생긴 경우. message는 관리자에게만 보여 준다. */
export class StorageError extends Error {}

export const isTripId = (id) => ID.test(id);
export const newTripId = () => `${kstDay(Date.now())}-${randomBytes(9).toString('base64url')}`;
export const emptySettings = () => ({ active: null, salt: randomBytes(16).toString('base64'), providers: {}, general: {} });

export function asTrip(json) {
  const trip = JSON.parse(json);
  // 생성 도중 서버가 재시작되면 영원히 대기하지 않도록 실패로 알린다.
  if (trip.status === 'pending' && Date.now() - trip.createdAt > JOB_LIMIT_MS + 10_000) {
    return { ...trip, status: 'failed', error: '생성이 중단됐어요. 다시 뽑아 주세요.' };
  }
  return trip;
}

/** 쓰는 도중의 파일이 읽히지 않도록 임시 파일에 쓴 뒤 바꿔치기한다. */
async function replaceFile(target, content) {
  const tmp = `${target}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, content, { mode: 0o600 });
  // Windows에서는 다른 요청이 파일을 읽는 순간 교체가 거부될 수 있어 잠깐 기다렸다 다시 한다.
  for (let tries = 0; ; tries++) {
    try {
      return await rename(tmp, target);
    } catch (error) {
      if (tries >= 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      await setTimeout(20 * (tries + 1));
    }
  }
}

/** AI 연결과 서비스 설정을 담는 settings.json */
function createSettingsFile(dir) {
  const file = path.join(dir, 'settings.json');
  let queue = Promise.resolve();
  async function read() {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return emptySettings();
    }
  }
  return {
    read,
    /** 동시에 저장해도 서로 덮어쓰지 않도록 차례로 처리한다. */
    update(change) {
      const run = queue.then(async () => {
        const data = await read();
        change(data);
        await mkdir(dir, { recursive: true });
        await replaceFile(file, JSON.stringify(data, null, 2));
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}

/** DB 없이 개발할 때 쓰는 파일 저장소. MySQL 저장소(mysql.js)와 같은 모양이다. */
export function createFileStorage(dir) {
  return { kind: 'file', check: async () => {}, trips: createTripFiles(dir), settings: createSettingsFile(dir) };
}

/** 여정 하나를 JSON 파일 하나로 저장한다. */
function createTripFiles(dir) {
  const file = (id) => path.join(dir, `${id}.json`);

  async function save(trip) {
    await mkdir(dir, { recursive: true });
    await replaceFile(file(trip.id), JSON.stringify(trip));
  }

  return {
    newId: newTripId,
    save,
    async get(id) {
      if (!ID.test(id)) return null;
      try {
        return asTrip(await readFile(file(id), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async countToday() {
      await mkdir(dir, { recursive: true });
      const today = kstDay(Date.now());
      return (await readdir(dir)).filter((f) => f.startsWith(`${today}-`) && f.endsWith('.json')).length;
    },
    async cleanup() {
      await mkdir(dir, { recursive: true });
      const oldest = kstDay(Date.now() - KEEP_DAYS * 86400_000);
      for (const f of await readdir(dir)) {
        if (/^\d{8}-.*\.(json|tmp)$/.test(f) && f.slice(0, 8) < oldest) await unlink(path.join(dir, f));
      }
    },
  };
}
