# 랜덤여행

조건을 고르고 **여행 만들기**를 누르면 목적지를 추첨하고, AI가 짠 일정을 지도 위에 그려 주는 서비스입니다.

## 동작 방식

1. 서버가 지역, 기간, 예산에 맞는 후보(`src/destinations.js`) 중에서 목적지를 무작위로 뽑습니다. 취향이 맞는 곳은 뽑힐 확률이 높습니다.
2. 관리자가 고른 AI가 그 목적지의 날짜별 일정을 만듭니다(`src/planner.js`, `src/providers.js`).
3. 서버가 좌표와 날짜 수를 검증하고 비용 합계를 계산해 저장합니다. 브라우저는 완성될 때까지 2초마다 확인합니다.

만든 여정은 `/?trip=...` 링크로 공유할 수 있고 90일 뒤 삭제됩니다. 링크를 아는 사람은 누구나 볼 수 있습니다.

## 로컬 실행

Node.js 22 이상이 필요합니다.

```powershell
npm install
```
```powershell
Copy-Item .env.example .env
```
```powershell
npm run dev
```

`.env`의 `ADMIN_PASSWORD`에 10자 이상의 비밀번호를 정해 넣고 `http://localhost:3000/admin`에서 AI를 연결하세요. 연결하기 전에는 샘플 모드로 실행되어 항상 같은 경주 여행이 나옵니다. 테스트는 `npm test`이며 API를 호출하지 않습니다.

DB 환경 변수가 없으면 `data` 폴더에 파일로 저장하므로 로컬에서는 MySQL이 없어도 됩니다. MySQL 저장까지 테스트하려면 **비어 있는 시험용 DB** 주소를 `TEST_DATABASE_URL`에 넣고 `npm test`를 실행합니다. 이 테스트는 `randomtrip_` 표를 지우므로 운영 DB를 넣으면 안 됩니다.

## AI 연결

`/admin`에서 제공사를 고르고 API 키와 모델을 넣은 뒤 **연결 테스트**, **저장하고 사용** 순서로 누릅니다. 재시작 없이 다음 여행부터 적용됩니다.

| 제공사 | 참고 |
|---|---|
| Claude | 공식 Anthropic SDK로 연결 |
| GPT, Gemini, MiniMax | 각 제공사의 OpenAI 호환 API로 연결 |
| OpenCode Go | [코딩 에이전트용 구독](https://opencode.ai/docs/go)이라 이 서비스에서는 이용이 제한될 수 있음 |
| OpenCode Zen | 종량제 |
| 직접 입력 | OpenAI Chat Completions 형식을 지원하는 서비스의 주소를 입력 |

API 키는 암호화해 저장하며 화면에는 끝 4자리만 나옵니다. 암호화에 관리자 비밀번호를 쓰므로 **비밀번호를 바꾸면 API 키를 다시 입력**해야 합니다.

## 서비스 설정

`/admin`의 **서비스 설정**에서 하루 전체 횟수, IP당 시간당 횟수, 지도 타일과 출처 문구를 바꿀 수 있습니다. 저장하면 재시작 없이 적용됩니다. 저장한 값이 환경 변수보다 우선하고, 칸을 비우면 환경 변수나 기본값을 씁니다.

DB 접속 정보와 `ADMIN_PASSWORD`는 서버가 켜질 때 필요하므로 환경 변수로만 정할 수 있습니다.

## Hostinger 웹/클라우드 호스팅에 배포

1. 이 폴더를 GitHub 저장소에 올립니다. ZIP으로 올린다면 `node_modules`, `.env`, `data`는 빼고 압축합니다.
2. Hostinger에서 **Websites → Add website → I need a new site → Web app**을 고르고 저장소나 ZIP을 선택합니다.
3. 빌드 설정을 확인합니다.

   | 항목 | 값 |
   |---|---|
   | Framework | Express |
   | Node version | 22.x 또는 24.x |
   | Build command | None |
   | Output directory | 비움 |
   | Entry file | `server.js` |

4. 환경 변수에 `ADMIN_PASSWORD`를 넣고 배포합니다. `PORT`는 Hostinger가 정하므로 넣지 않습니다.
5. **Websites → Manage site → Databases**의 **Hostinger MySQL** 카드에서 **Create**를 누르고 **Add to app**까지 진행합니다. Hostinger가 `DATABASE_URL`을 앱에 넣어 줍니다([안내](https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/)).
6. 앱을 재시작하고 `https://내도메인/admin`에 로그인합니다. **서비스 설정**에 "MySQL에 연결됨"이 보이면 **AI 연결**에서 AI를 연결합니다.

표는 앱이 처음 켜질 때 자동으로 만듭니다. DB 없이 배포하면 재배포할 때 **AI 설정과 공유 링크가 사라질 수 있습니다.** 파일에 저장하던 내용은 MySQL로 자동으로 옮겨지지 않습니다.

## 환경 변수

| 이름 | 기본값 | 설명 |
|---|---|---|
| `ADMIN_PASSWORD` | 없음 | 관리자 비밀번호. 10자 미만이면 관리자 페이지가 꺼짐 |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MINIMAX_API_KEY`, `OPENCODE_API_KEY`(Go), `OPENCODE_ZEN_API_KEY` | 없음 | 관리자 페이지 대신 키를 넣는 방법. 관리자 페이지에 저장한 키가 우선 |
| `DATABASE_URL` | 없음 | `mysql://사용자:비밀번호@127.0.0.1:3306/DB이름`. 비밀번호의 특수 문자는 `%40`처럼 바꿔 적음 |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | 없음 | `DATABASE_URL` 대신 나눠 적는 방법 |
| `DATA_DIR` | `./data` | DB가 없을 때 쓰는 저장 폴더 |
| `DAILY_TRIP_LIMIT` | `100` | 하루 전체 생성 횟수. 관리자 페이지에서도 변경 |
| `HOURLY_IP_LIMIT` | `10` | IP당 시간당 생성 횟수. 관리자 페이지에서도 변경 |
| `TILE_URL`, `TILE_ATTRIBUTION` | OpenStreetMap | 지도 타일과 출처 문구. 관리자 페이지에서도 변경 |

여정 한 번마다 API 요금이 나옵니다. 쓰는 AI 제공사에서 월 사용 한도도 함께 걸어 두세요.

기본 지도 타일은 OpenStreetMap의 공용 서버라 [사용 정책](https://operations.osmfoundation.org/policies/tiles/)이 적용됩니다. 방문자가 많아지거나 상업적으로 운영하면 전용 타일 제공자로 바꾸세요.
