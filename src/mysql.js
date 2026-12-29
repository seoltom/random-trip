import mysql from 'mysql2/promise';
import { KEEP_DAYS, StorageError, asTrip, emptySettings, isTripId, kstDay, newTripId } from './store.js';

const RECONNECT = ['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT'];
const REASONS = {
  ECONNREFUSED: 'DB 서버에 연결할 수 없습니다. 호스트와 포트를 확인하세요.',
  ENOTFOUND: 'DB 호스트 이름을 찾을 수 없습니다.',
  ETIMEDOUT: 'DB 서버가 응답하지 않습니다.',
  ER_ACCESS_DENIED_ERROR: 'DB 사용자 이름이나 비밀번호가 맞지 않습니다.',
  ER_DBACCESS_DENIED_ERROR: 'DB 사용자에게 이 데이터베이스를 쓸 권한이 없습니다.',
  ER_BAD_DB_ERROR: '데이터베이스 이름을 찾을 수 없습니다.',
};
// Node.js는 localhost를 IPv6(::1)로 풀 수 있는데 Hostinger MySQL은 이 접속을 거부한다.
const ipv4 = (host) => (host === 'localhost' ? '127.0.0.1' : host);

/** DB 환경 변수가 하나도 없으면 null. 일부만 있으면 파일 저장으로 넘어가지 않고 오류를 낸다. */
export function readDbConfig(env) {
  if (env.DATABASE_URL) {
    let url;
    try {
      url = new URL(env.DATABASE_URL);
    } catch {
      throw new Error('DATABASE_URL 형식이 올바르지 않습니다. 비밀번호의 특수 문자는 %40처럼 바꿔 적어야 합니다.');
    }
    if (!['mysql:', 'mariadb:'].includes(url.protocol)) throw new Error('DATABASE_URL은 mysql://로 시작해야 합니다.');
    const config = {
      host: ipv4(url.hostname), port: Number(url.port) || 3306, user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)),
    };
    if (!config.user || !config.database) throw new Error('DATABASE_URL에 사용자 이름과 데이터베이스 이름이 필요합니다.');
    return config;
  }
  if (!env.DB_HOST && !env.DB_USER && !env.DB_NAME) return null;
  const missing = ['DB_USER', 'DB_NAME'].filter((name) => !env[name]);
  if (missing.length) throw new Error(`${missing.join(', ')} 환경 변수가 필요합니다.`);
  return {
    host: ipv4(env.DB_HOST || '127.0.0.1'), port: Number(env.DB_PORT) || 3306,
    user: env.DB_USER, password: env.DB_PASSWORD || '', database: env.DB_NAME,
  };
}

export function createMysqlStorage(config) {
  const pool = mysql.createPool({ ...config, charset: 'utf8mb4', connectionLimit: 5, connectTimeout: 10_000, enableKeepAlive: true });
  let preparing = null;

  async function prepare() {
    await pool.query(`CREATE TABLE IF NOT EXISTS randomtrip_trips (
      id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
      day CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      status VARCHAR(16) NOT NULL,
      destination VARCHAR(100) NOT NULL,
      data MEDIUMTEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX randomtrip_day (day)
    ) DEFAULT CHARSET=utf8mb4`);
    await pool.query(`CREATE TABLE IF NOT EXISTS randomtrip_settings (
      name VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
      value MEDIUMTEXT NOT NULL
    ) DEFAULT CHARSET=utf8mb4`);
    await pool.query("INSERT IGNORE INTO randomtrip_settings (name, value) VALUES ('main', ?)", [JSON.stringify(emptySettings())]);
  }
  /** 처음 쓸 때 표를 만든다. DB가 늦게 켜져도 다음 요청에서 다시 시도한다. */
  function ready() {
    preparing ??= prepare().catch((error) => {
      preparing = null;
      throw error;
    });
    return preparing;
  }

  /** 모든 작업은 다시 실행해도 결과가 같으므로, 끊어진 연결은 한 번 더 시도한다. */
  async function run(work, retry = true) {
    try {
      await ready();
      return await work();
    } catch (error) {
      if (!error.code) throw error; // 설정 검증 오류처럼 DB와 무관한 것
      if (retry && RECONNECT.includes(error.code)) return run(work, false);
      throw new StorageError(REASONS[error.code] ?? `DB 오류가 발생했습니다(${error.code}).`, { cause: error });
    }
  }
  const query = (sql, values) => run(async () => (await pool.execute(sql, values))[0]);

  return {
    kind: 'mysql',
    check: () => run(async () => { await pool.query('SELECT 1'); }),
    close: () => pool.end(),
    trips: {
      newId: newTripId,
      save: (trip) => query(
        `INSERT INTO randomtrip_trips (id, day, status, destination, data) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), data = VALUES(data)`,
        [trip.id, trip.id.slice(0, 8), trip.status, trip.destination.name, JSON.stringify(trip)],
      ),
      async get(id) {
        if (!isTripId(id)) return null;
        const [row] = await query('SELECT data FROM randomtrip_trips WHERE id = ?', [id]);
        return row ? asTrip(row.data) : null;
      },
      async countToday() {
        const [row] = await query('SELECT COUNT(*) AS n FROM randomtrip_trips WHERE day = ?', [kstDay(Date.now())]);
        return Number(row.n);
      },
      cleanup: () => query('DELETE FROM randomtrip_trips WHERE day < ?', [kstDay(Date.now() - KEEP_DAYS * 86400_000)]),
    },
    settings: {
      async read() {
        const [row] = await query("SELECT value FROM randomtrip_settings WHERE name = 'main'", []);
        return row ? JSON.parse(row.value) : emptySettings();
      },
      /** 행을 잠그고 바꾸므로 프로세스가 여럿이어도 서로 덮어쓰지 않는다. */
      update: (change) => run(async () => {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const [[row]] = await connection.query("SELECT value FROM randomtrip_settings WHERE name = 'main' FOR UPDATE");
          const data = row ? JSON.parse(row.value) : emptySettings();
          change(data);
          await connection.query("REPLACE INTO randomtrip_settings (name, value) VALUES ('main', ?)", [JSON.stringify(data)]);
          await connection.commit();
          connection.release();
        } catch (error) {
          connection.destroy(); // 되돌리기까지 실패할 수 있으니 연결째 버린다. 커밋 전 변경은 사라진다.
          throw error;
        }
      }),
    },
  };
}
