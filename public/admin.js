const $ = (selector) => document.querySelector(selector);
const login = $('#login');
const editor = $('#editor');
const general = $('#general');
const EFFORT_LABELS = { '': '모델 기본값', low: '낮음', medium: '보통', high: '높음' };
let state = null;
let selected = null;

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api/admin${path}`, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('서버에 연결할 수 없어요.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') showLogin();
  if (!res.ok) throw new Error(data.error || '서버에 문제가 생겼어요.');
  return data;
}

function say(form, text, tone = '') {
  const box = form.querySelector('.message');
  box.textContent = text;
  box.className = `message ${tone}`;
}
/** 처리하는 동안 버튼을 잠그고 실패하면 이유를 보여 준다. */
async function run(form, waiting, work) {
  const buttons = document.querySelectorAll('main button');
  for (const b of buttons) b.disabled = true;
  say(form, waiting);
  try {
    say(form, await work() ?? '', 'good');
  } catch (error) {
    say(form, error.message, 'bad');
  } finally {
    for (const b of buttons) b.disabled = false;
  }
}

function showLogin() {
  for (const id of ['#sections', '#workspace', '#general']) $(id).hidden = true;
  $('#logout').hidden = true;
  login.hidden = false;
  $('#status').textContent = 'AI 연결을 관리하려면 로그인하세요.';
  login.password.focus();
}

const describe = (p) => {
  if (p.id === state.active) return p.ready ? '사용 중' : '사용 중, 키 확인 필요';
  if (p.keySource === 'unreadable') return '키를 다시 입력해야 함';
  return p.ready ? '연결 가능' : '설정 안 됨';
};

/** 저장해도 목록 버튼을 새로 만들지 않아 초점과 잠금 상태가 유지된다. */
function renderState(next) {
  state = next;
  const nav = $('#providers');
  if (!nav.children.length) {
    for (const p of state.providers) {
      const button = document.createElement('button');
      button.type = 'button';
      button.append(Object.assign(document.createElement('b'), { textContent: p.label }), document.createElement('small'));
      button.addEventListener('click', () => { select(p.id); say(editor, ''); });
      nav.append(button);
    }
  }
  state.providers.forEach((p, i) => {
    const small = nav.children[i].querySelector('small');
    small.textContent = describe(p);
    small.className = p.id === state.active ? 'active' : '';
  });
  const active = state.providers.find((p) => p.id === state.active);
  $('#status').textContent = !active ? '연결된 AI가 없어 샘플 여행만 보여 주고 있습니다.'
    : active.ready ? `${active.label}, ${active.model} 사용 중`
      : `${active.label}의 API 키를 확인해야 합니다. 지금은 여행을 만들 수 없습니다.`;
}

function select(id) {
  selected = id;
  const p = state.providers.find((x) => x.id === id);
  state.providers.forEach((x, i) => $('#providers').children[i].setAttribute('aria-current', String(x.id === id)));
  $('#title').textContent = p.label;
  $('#warning').textContent = p.warning ?? '';
  $('#warning').hidden = !p.warning;
  $('#url-field').hidden = !p.customUrl;
  editor.baseUrl.value = p.customUrl ? p.baseUrl : '';
  editor.apiKey.value = '';
  editor.apiKey.placeholder = p.keySource === 'saved' ? '바꿀 때만 입력하세요' : '';
  const hint = p.keyHint ? ` (끝 4자리 ${p.keyHint})` : '';
  $('#key-status').textContent = {
    saved: `저장된 키가 있습니다${hint}.`,
    env: `서버 환경 변수의 키를 쓰고 있습니다${hint}.`,
    unreadable: '관리자 비밀번호가 바뀌어 저장된 키를 읽을 수 없습니다. 다시 입력하세요.',
    none: p.customUrl ? '키가 필요 없는 서버라면 비워 두세요.' : '아직 저장된 키가 없습니다.',
  }[p.keySource];
  $('#key-link').hidden = !p.keyUrl;
  if (p.keyUrl) $('#key-link').href = p.keyUrl;
  $('#remove-key').hidden = !['saved', 'unreadable'].includes(p.keySource);
  editor.model.value = p.model;
  editor.effort.replaceChildren(...state.efforts.map((e) => new Option(EFFORT_LABELS[e], e)));
  editor.effort.value = p.effort;
  $('#model-list').hidden = true;
}

const values = (activate = false) => ({
  model: editor.model.value.trim(), effort: editor.effort.value, baseUrl: editor.baseUrl.value.trim(),
  apiKey: editor.apiKey.value.trim(), activate,
});
const save = (activate) => run(editor, '저장하는 중입니다.', async () => {
  const id = selected;
  renderState(await api('PUT', `/providers/${id}`, values(activate)));
  select(id);
  return activate ? '저장했습니다. 다음 여행부터 이 AI를 사용합니다.' : '저장했습니다.';
});

editor.addEventListener('submit', (event) => { event.preventDefault(); save(false); });
$('#activate').addEventListener('click', () => save(true));
$('#test').addEventListener('click', () => run(editor, '연결을 확인하는 중입니다. 최대 1분 걸립니다.', async () => {
  const { ms } = await api('POST', `/providers/${selected}/test`, values());
  return `연결됐습니다. 응답까지 ${(ms / 1000).toFixed(1)}초 걸렸습니다.`;
}));
$('#load-models').addEventListener('click', () => run(editor, '모델 목록을 불러오는 중입니다.', async () => {
  const { models } = await api('POST', `/providers/${selected}/models`, values());
  if (!models.length) throw new Error('불러온 모델이 없습니다. 모델 이름을 직접 입력하세요.');
  const list = $('#model-list select');
  list.replaceChildren(new Option('선택하세요', ''), ...models.map((m) => new Option(m, m)));
  list.value = models.includes(editor.model.value) ? editor.model.value : '';
  $('#model-list').hidden = false;
  return `모델 ${models.length}개를 불러왔습니다.`;
}));
$('#model-list select').addEventListener('change', (event) => { if (event.target.value) editor.model.value = event.target.value; });
$('#remove-key').addEventListener('click', () => {
  const id = selected;
  const label = state.providers.find((p) => p.id === id).label;
  if (!confirm(`${label}의 저장된 API 키를 삭제할까요?`)) return;
  run(editor, '삭제하는 중입니다.', async () => {
    renderState(await api('DELETE', `/providers/${id}/key`));
    select(id);
    return '저장된 키를 삭제했습니다.';
  });
});

/* ---------- 서비스 설정 ---------- */
const GENERAL_FIELDS = ['dailyLimit', 'hourlyIpLimit', 'tileUrl', 'tileAttribution'];
function renderGeneral({ values: saved, defaults, storage, today }) {
  for (const name of GENERAL_FIELDS) {
    general[name].value = saved[name] ?? '';
    general[name].placeholder = defaults[name];
  }
  $('#today').textContent = `오늘 ${today.toLocaleString('ko-KR')}개를 만들었습니다.`;
  $('#storage').textContent = storage === 'mysql'
    ? 'MySQL에 연결됨'
    : '파일에 저장 중. 환경 변수 DATABASE_URL을 넣으면 MySQL을 씁니다.';
}
general.addEventListener('submit', (event) => {
  event.preventDefault();
  run(general, '저장하는 중입니다.', async () => {
    const input = {};
    for (const name of GENERAL_FIELDS) {
      const field = general[name];
      if (field.validity.badInput) throw new Error('횟수는 숫자로 적어 주세요.');
      const value = field.value.trim();
      input[name] = value === '' ? null : field.type === 'number' ? Number(value) : value;
    }
    renderGeneral(await api('PUT', '/general', input));
    return '저장했습니다. 지금부터 적용됩니다.';
  });
});

function showSection(id) {
  for (const button of $('#sections').children) {
    const current = button.dataset.target === id;
    button.setAttribute('aria-current', String(current));
    $(`#${button.dataset.target}`).hidden = !current;
  }
}
for (const button of $('#sections').children) button.addEventListener('click', () => showSection(button.dataset.target));

async function open() {
  const [ai, service] = await Promise.all([api('GET', '/settings'), api('GET', '/general')]);
  renderState(ai);
  renderGeneral(service);
  select(state.active ?? state.providers[0].id);
  login.hidden = true;
  $('#sections').hidden = false;
  showSection('workspace');
  $('#logout').hidden = false;
}
login.addEventListener('submit', (event) => {
  event.preventDefault();
  run(login, '확인하는 중입니다.', async () => {
    await api('POST', '/login', { password: login.password.value });
    login.password.value = '';
    await open();
  });
});
$('#logout').addEventListener('click', async () => {
  try {
    await api('POST', '/logout');
    showLogin();
  } catch (error) {
    say(editor, error.message, 'bad');
  }
});

try {
  const session = await api('GET', '/session');
  if (!session.enabled) {
    $('#status').textContent = '관리자 기능이 꺼져 있습니다.';
    $('#disabled').textContent = `서버 환경 변수 ADMIN_PASSWORD에 ${session.minPassword}자 이상의 비밀번호를 넣고 서버를 다시 시작하세요.`;
    $('#disabled').hidden = false;
  } else if (session.loggedIn) await open();
  else showLogin();
} catch (error) {
  $('#status').textContent = error.message;
}
