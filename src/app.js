import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { conditionsSchema } from './conditions.js';
import { NoMatchError, destinations, pickDestination } from './destinations.js';
import { finalizePlan } from './planner.js';
import { sampleConditions, sampleDestination, samplePlan } from './sample.js';
import { generalDefaults } from './settings.js';
import { JOB_LIMIT_MS, StorageError } from './store.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOUR = 3600_000;

function createHourlyLimiter() {
  const hits = new Map();
  return (key, limit) => {
    const now = Date.now();
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now - v.start > HOUR) hits.delete(k);
    }
    const entry = hits.get(key);
    if (!entry || now - entry.start > HOUR) {
      hits.set(key, { start: now, count: 1 });
      return limit >= 1;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}

/** resolvePlan: 지금 설정된 AI의 여정 생성 함수를 돌려준다. null이면 샘플 모드로 동작한다. */
export function createApp({ store, resolvePlan = async () => null, getGeneral = async () => generalDefaults(), defaults = generalDefaults(), admin }) {
  const app = express();
  const allowIp = createHourlyLimiter();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      // OpenStreetMap 타일은 Referer가 없으면 차단되므로 no-referrer를 쓰지 않는다.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': [
        "default-src 'self'", "img-src 'self' data: https:",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self'", "frame-ancestors 'none'", "base-uri 'none'",
      ].join('; '),
    });
    next();
  });

  app.use('/vendor/leaflet', express.static(path.join(root, 'node_modules/leaflet/dist'), { maxAge: '7d' }));
  app.use('/vendor/pretendard', express.static(path.join(root, 'node_modules/pretendard/dist/web/variable'), { maxAge: '7d' }));
  app.use(express.static(path.join(root, 'public')));

  app.get('/admin', (req, res) => res.set('X-Robots-Tag', 'noindex').sendFile(path.join(root, 'public/admin.html')));
  if (admin) app.use('/api/admin', admin);

  app.get('/api/config', async (req, res) => {
    // 저장소에 문제가 있어도 지도는 보이게 한다.
    const { tileUrl, tileAttribution } = await getGeneral().catch((error) => {
      console.error('설정을 읽지 못했습니다:', error.message);
      return defaults;
    });
    res.json({ tileUrl, tileAttribution, names: destinations.map((d) => d.name) });
  });

  app.post('/api/trips', express.json({ limit: '10kb' }), async (req, res) => {
    const parsed = conditionsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: '조건을 다시 확인해 주세요.' });
    const c = parsed.data;

    let plan;
    let general;
    try {
      [plan, general] = await Promise.all([resolvePlan(), getGeneral()]);
    } catch (error) {
      console.error('여행을 만들 수 없는 설정:', error.message);
      return res.status(503).json({ error: '지금은 여행을 만들 수 없어요. 잠시 뒤 다시 시도해 주세요.' });
    }

    let destination;
    try {
      destination = plan ? pickDestination(c) : sampleDestination;
    } catch (error) {
      if (error instanceof NoMatchError) return res.status(422).json({ error: error.message });
      throw error;
    }
    if (!allowIp(req.ip, general.hourlyIpLimit)) {
      return res.status(429).json({ error: '한 시간에 만들 수 있는 횟수를 넘었어요. 잠시 뒤 다시 시도해 주세요.' });
    }
    if (await store.countToday() >= general.dailyLimit) {
      return res.status(429).json({ error: '오늘 만들 수 있는 여행이 모두 소진됐어요. 내일 다시 찾아 주세요.' });
    }

    const { name, country, area, lat, lng } = destination;
    const trip = {
      id: store.newId(), status: 'pending', createdAt: Date.now(), sample: !plan,
      destination: { name, country, area, lat, lng },
      // 공유 링크로 공개되므로 직접 쓴 요청 사항(note)은 저장하지 않는다.
      conditions: plan
        ? { departure: c.departure, days: c.days, startDate: c.startDate, budget: c.budget, people: c.people }
        : { departure: '서울', startDate: null, people: c.people, ...sampleConditions },
    };
    if (!plan) {
      Object.assign(trip, { status: 'done', plan: finalizePlan(samplePlan, sampleConditions, destination) });
    }
    await store.save(trip);
    res.status(202).json(trip);

    if (plan) runJob(plan, trip, c, destination);
  });

  async function runJob(plan, trip, c, destination) {
    try {
      const result = await plan(c, destination, { signal: AbortSignal.timeout(JOB_LIMIT_MS), sessionId: trip.id });
      await store.save({ ...trip, status: 'done', plan: result });
    } catch (error) {
      console.error(`여정 생성 실패 ${trip.id}:`, error.name, error.message);
      await store.save({ ...trip, status: 'failed', error: '여정을 만들지 못했어요. 다시 뽑아 주세요.' })
        .catch((e) => console.error('실패 상태 저장 실패:', e.message));
    }
  }

  app.get('/api/trips/:id', async (req, res) => {
    const trip = await store.get(req.params.id);
    if (!trip) return res.status(404).json({ error: '여행을 찾을 수 없어요. 보관 기간이 지났을 수 있어요.' });
    res.set('Cache-Control', 'no-store').json(trip);
  });

  app.use('/api', (req, res) => res.status(404).json({ error: '없는 주소예요.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof StorageError) {
      console.error(error.message, error.cause?.message ?? '');
      return res.status(503).json({ error: '지금은 이용할 수 없어요. 잠시 뒤 다시 시도해 주세요.' });
    }
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? '서버에 문제가 생겼어요.' : '요청을 읽을 수 없어요.' });
  });
  return app;
}
