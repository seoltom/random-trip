import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIN_PASSWORD, createAdminRouter } from './src/admin.js';
import { createApp } from './src/app.js';
import { createMysqlStorage, readDbConfig } from './src/mysql.js';
import { createPlanner } from './src/planner.js';
import { createCompleter } from './src/providers.js';
import { createSettings } from './src/settings.js';
import { createFileStorage } from './src/store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(here, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;

const password = env.ADMIN_PASSWORD || '';
if (password.length < MIN_PASSWORD) console.warn(`ADMIN_PASSWORD를 ${MIN_PASSWORD}자 이상으로 설정해야 관리자 페이지를 쓸 수 있습니다.`);

const dbConfig = readDbConfig(env);
const storage = dbConfig ? createMysqlStorage(dbConfig) : createFileStorage(env.DATA_DIR || path.join(here, 'data'));
storage.check().then(
  () => console.log(dbConfig ? `MySQL에 연결했습니다: ${dbConfig.database}` : 'DB 환경 변수가 없어 파일에 저장합니다.'),
  // 서버는 켜 두고, 요청이 올 때마다 다시 연결을 시도한다.
  (error) => console.error('MySQL 연결 실패:', error.message, error.cause?.message ?? ''),
);

const settings = createSettings({ storage, password, env });
const cleanup = () => storage.trips.cleanup().catch((e) => console.error('정리 실패:', e.message));
cleanup();
setInterval(cleanup, 24 * 3600_000).unref();

const app = createApp({
  store: storage.trips,
  // 요청마다 설정을 읽으므로 관리자 화면에서 바꾸면 재시작 없이 바로 적용된다.
  resolvePlan: async () => {
    const config = await settings.active();
    return config && createPlanner(createCompleter(config));
  },
  admin: createAdminRouter({ settings, storage, password }),
  getGeneral: settings.general,
  defaults: settings.defaults,
});

const port = env.PORT || 3000;
app.listen(port, (error) => {
  if (error) throw error;
  console.log(`랜덤여행 서버: http://localhost:${port}`);
});
