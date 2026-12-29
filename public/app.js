/* global L */
const OPTIONS = {
  scope: { domestic: '국내', overseas: '해외', any: '상관없음' },
  areas: { japan: '일본', eastasia: '동아시아', southeast: '동남아', europe: '유럽', americas: '미주', oceania: '대양주' },
  companion: { solo: '혼자', couple: '연인', friends: '친구', kids: '아이와 가족', parents: '부모님과' },
  transport: { any: '상관없음', public: '대중교통', car: '렌터카', walk: '도보 위주' },
  styles: { nature: '자연', food: '맛집', history: '역사·문화', relax: '휴양', activity: '액티비티', shopping: '쇼핑', night: '야경', cafe: '카페', art: '예술·전시' },
  pace: { slow: '느긋하게', normal: '적당히', busy: '알차게' },
  stay: { any: '상관없음', budget: '게스트하우스', hotel: '호텔', local: '한옥·현지 숙소', resort: '리조트' },
};
const DEPARTURES = {
  서울: [37.5665, 126.978], 인천: [37.4563, 126.7052], 수원: [37.2636, 127.0286], 대전: [36.3504, 127.3845],
  대구: [35.8714, 128.6014], 광주: [35.1595, 126.8526], 부산: [35.1796, 129.0756], 제주: [33.4996, 126.5312],
};
const DEFAULTS = {
  scope: 'domestic', areas: [], departure: '서울', days: 2, startDate: null, budget: 40, people: 2,
  companion: 'friends', transport: 'any', styles: [], pace: 'normal', stay: 'any', note: '',
};
const MOVES = { walk: '걸어서', public: '대중교통으로', car: '차로', taxi: '택시로', boat: '배로' };
const DAY_COLORS = ['#1557ff', '#cf420a', '#0a7d52', '#b81f6e', '#7a5200', '#06748f', '#7438e0', '#cf2233', '#4b6e00', '#475569'];
const STORAGE_KEY = 'random-trip-conditions';
const POLL_MS = 2000;

const $ = (selector) => document.querySelector(selector);
const form = $('#form');
const result = $('#result');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tripLength = (days) => (days === 1 ? '당일치기' : `${days - 1}박 ${days}일`);
const won = (n) => (n >= 10000 ? `${(Math.round(n / 1000) / 10).toLocaleString('ko-KR')}만원` : `${n.toLocaleString('ko-KR')}원`);

/** 텍스트는 항상 textContent로 넣어 AI가 만든 글이 HTML로 해석되지 않게 한다. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null));
  return node;
}

/* ---------- 조건 ---------- */
for (const box of document.querySelectorAll('.choices')) {
  const { name, type } = box.dataset;
  for (const [value, label] of Object.entries(OPTIONS[name])) {
    box.append(el('label', {}, el('input', { type, name, value }), el('span', {}, label)));
  }
}
form.departure.append(...Object.keys(DEPARTURES).map((d) => new Option(d, d)));
form.days.append(...Array.from({ length: 10 }, (_, i) => new Option(tripLength(i + 1), i + 1)));
form.people.append(...Array.from({ length: 10 }, (_, i) => new Option(`${i + 1}명`, i + 1)));
const now = new Date();
form.startDate.min = new Date(now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

// 적은 금액은 촘촘하게, 큰 금액은 성기게 움직이는 로그 눈금
const range = $('#budget-range');
const toBudget = (v) => {
  const raw = 5 * (100 ** (v / 100));
  const step = raw < 50 ? 1 : raw < 200 ? 5 : 10;
  return Math.round(raw / step) * step;
};
const toRange = (b) => Math.round((Math.log(Math.min(500, Math.max(5, b)) / 5) / Math.log(100)) * 100);
range.addEventListener('input', () => { form.budget.value = toBudget(range.value); });
form.budget.addEventListener('input', () => { range.value = toRange(Number(form.budget.value) || 5); });

const showAreas = () => { $('#areas').hidden = form.scope.value === 'domestic'; };
form.addEventListener('change', showAreas);

function writeForm(c) {
  for (const input of form.querySelectorAll('input[type=radio], input[type=checkbox]')) {
    input.checked = [].concat(c[input.name]).includes(input.value);
  }
  for (const name of ['departure', 'days', 'people', 'budget', 'note']) form[name].value = c[name];
  form.startDate.value = c.startDate ?? '';
  range.value = toRange(c.budget);
  showAreas();
}
function readForm() {
  const data = new FormData(form);
  return {
    scope: data.get('scope'),
    areas: data.get('scope') === 'domestic' ? [] : data.getAll('areas'),
    departure: data.get('departure'),
    days: Number(data.get('days')),
    startDate: data.get('startDate') || null,
    budget: Number(data.get('budget')),
    people: Number(data.get('people')),
    companion: data.get('companion'),
    transport: data.get('transport'),
    styles: data.getAll('styles'),
    pace: data.get('pace'),
    stay: data.get('stay'),
    note: data.get('note').trim(),
  };
}
function savedConditions() {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY)), startDate: null };
    // 업데이트로 사라진 선택지가 저장돼 있으면 기본값으로 되돌린다.
    for (const [name, options] of Object.entries(OPTIONS)) {
      if (![].concat(saved[name]).every((v) => Object.hasOwn(options, v))) saved[name] = DEFAULTS[name];
    }
    return saved;
  } catch {
    return DEFAULTS;
  }
}
const oneOf = (list) => list[Math.floor(Math.random() * list.length)];

$('#shuffle').addEventListener('click', () => {
  const scope = oneOf(['domestic', 'domestic', 'overseas']);
  const days = scope === 'domestic' ? oneOf([1, 2, 2, 3, 4]) : oneOf([3, 4, 5, 6, 7]);
  const companion = oneOf(Object.keys(OPTIONS.companion));
  writeForm({
    ...readForm(), scope, days, companion, areas: [],
    people: companion === 'solo' ? 1 : companion === 'couple' ? 2 : oneOf([2, 3, 4]),
    budget: scope === 'domestic' ? days * oneOf([12, 15, 20]) + 10 : days * oneOf([20, 30, 40]) + 50,
    transport: oneOf(Object.keys(OPTIONS.transport)),
    styles: Object.keys(OPTIONS.styles).filter(() => Math.random() < 0.3),
    pace: oneOf(Object.keys(OPTIONS.pace)),
    stay: oneOf(Object.keys(OPTIONS.stay)),
  });
});

/* ---------- 지도 ---------- */
const map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView([36.2, 127.9], 7);
L.control.zoom({ position: 'topright' }).addTo(map);
const overlay = L.layerGroup().addTo(map);
let markers = [];
new ResizeObserver(() => map.invalidateSize()).observe($('#map'));

const numberIcon = (n, color) => {
  const num = el('span', { className: 'num' }, String(n));
  num.style.setProperty('--day', color);
  return L.divIcon({ className: 'pin', html: num, iconSize: [30, 30], iconAnchor: [15, 15] });
};
const mapsLink = (stop, destination) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${stop.localName || stop.name} ${destination.name}`)}`;

function drawTarget(trip) {
  overlay.clearLayers();
  const to = [trip.destination.lat, trip.destination.lng];
  const from = DEPARTURES[trip.conditions.departure];
  L.polyline([from, to], { color: '#1557ff', weight: 3, dashArray: '1 9' }).addTo(overlay);
  L.marker(to, { icon: L.divIcon({ className: '', html: el('div', { className: 'target' }), iconSize: [26, 26] }), alt: trip.destination.name }).addTo(overlay);
  map.flyToBounds([from, to], { padding: [70, 70], maxZoom: 11, animate: !calm, duration: 1.6 });
}

/** only가 null이면 모든 날짜를, 숫자면 그날만 그린다. */
function drawPlan(trip, only = null) {
  overlay.clearLayers();
  markers = trip.plan.days.map((day, d) => {
    if (only !== null && only !== d) return [];
    const color = DAY_COLORS[d];
    const points = day.stops.map((s) => [s.lat, s.lng]);
    L.polyline(points, { color: '#fff', weight: 8, opacity: 0.9 }).addTo(overlay);
    L.polyline(points, { color, weight: 4 }).addTo(overlay);
    return day.stops.map((stop, i) => L.marker(points[i], { icon: numberIcon(i + 1, color), title: stop.name, alt: `${d + 1}일차 ${i + 1}번 ${stop.name}` })
      .bindPopup(el('div', {}, el('b', {}, stop.name), `${d + 1}일차 ${stop.time} `, el('a', { href: mapsLink(stop, trip.destination), target: '_blank', rel: 'noopener' }, 'Google 지도에서 찾기')))
      .addTo(overlay));
  });
  const all = markers.flat().map((m) => m.getLatLng());
  map.flyToBounds(L.latLngBounds(all), { padding: [50, 50], maxZoom: 15, animate: !calm, duration: 1.2 });
}

/* ---------- 결과 ---------- */
let config = { names: [] };
let drawn = [];
let current = 0; // 새 요청이 시작되면 이전 폴링과 애니메이션을 멈추기 위한 번호

function showForm() {
  current += 1;
  form.hidden = false;
  result.hidden = true;
  document.body.classList.remove('has-trip');
  $('#submit').disabled = false;
  $('#sign-text').textContent = '조건만 고르세요.\n어디로 갈지는 뽑아 드립니다.';
  overlay.clearLayers();
  map.setView([36.2, 127.9], 7);
}
function showResult(...nodes) {
  form.hidden = true;
  result.hidden = false;
  document.body.classList.add('has-trip');
  result.replaceChildren(...nodes.filter((c) => c !== null));
}
const editButton = () => el('button', { type: 'button', className: 'secondary', onclick: () => { history.pushState(null, '', '/'); showForm(); } }, '조건 바꾸기');
const againButton = () => el('button', { type: 'button', className: 'primary', onclick: create }, '다시 뽑기');

const heading = (trip) => [
  el('p', { className: 'place' }, `${trip.destination.country}, ${tripLength(trip.conditions.days)}`),
  el('h2', { className: 'destination' }, trip.destination.name),
];

async function spinNames(name, token) {
  const target = el('h2', { className: 'destination', 'aria-hidden': 'true' });
  showResult(el('p', { className: 'place' }, '목적지를 뽑는 중'), target);
  if (calm || !config.names.length) return;
  for (let i = 0; i < 16 && token === current; i++) {
    target.textContent = oneOf(config.names);
    await wait(50 + i * i);
  }
  target.textContent = name;
}

function renderCost({ cost }, people) {
  const over = cost.total > cost.budget;
  const rows = [['왕복 교통', cost.arrival], ['숙박', cost.stay], ['현지 교통', cost.local], ['식사와 입장료', cost.spots]];
  return el('div', { className: 'cost' },
    el('div', {}, '1인 예상 비용 ', el('strong', { className: over ? 'over' : '' }, won(cost.total))),
    el('small', {}, over ? `예산 ${won(cost.budget)}보다 ${won(cost.total - cost.budget)} 많아요.` : `예산 ${won(cost.budget)} 안에서 다녀올 수 있어요.`),
    people > 1 ? el('small', {}, ` ${people}명이면 약 ${won(cost.total * people)}`) : null,
    el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, won(v))])));
}

function renderDay(trip, day, d) {
  const start = trip.conditions.startDate;
  let date = '';
  if (start) {
    const at = new Date(`${start}T00:00:00Z`);
    at.setUTCDate(at.getUTCDate() + d);
    date = ` ${at.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' })}`;
  }
  const section = el('section', { className: 'day' },
    el('h3', {}, el('b', {}, `${d + 1}일차`), `${date} ${day.theme}`),
    el('ol', { className: 'stops' }, ...day.stops.map((stop, i) => el('li', {},
      el('span', { className: 'num', 'aria-hidden': 'true' }, String(i + 1)),
      i > 0 && MOVES[stop.moveMode] ? el('p', { className: 'move' }, `${MOVES[stop.moveMode]} ${stop.moveMinutes}분`) : null,
      el('button', { type: 'button', className: 'stop', onclick: () => focusStop(d, i) }, el('time', {}, stop.time), stop.name),
      el('p', {}, stop.description),
      el('p', { className: 'meta' }, `${stop.stayMinutes}분 머무름, ${stop.costKrw ? `1인 ${won(stop.costKrw)}` : '비용 없음'} `,
        el('a', { href: mapsLink(stop, trip.destination), target: '_blank', rel: 'noopener', 'aria-label': `${stop.name} Google 지도에서 찾기` }, '위치 확인')),
    ))));
  section.style.setProperty('--day', DAY_COLORS[d]);
  return section;
}
function focusStop(d, i) {
  const marker = markers[d]?.[i];
  if (!marker) return;
  map.flyTo(marker.getLatLng(), 15, { animate: !calm, duration: 0.8 });
  marker.openPopup();
}

function renderTrip(trip) {
  const { plan } = trip;
  document.title = `${trip.destination.name} ${tripLength(trip.conditions.days)} | 랜덤여행`;
  $('#sign-text').textContent = `${trip.conditions.departure}에서 ${trip.destination.name}까지`;

  const sections = plan.days.map((day, d) => renderDay(trip, day, d));
  const tabs = el('div', { className: 'tabs', role: 'group', 'aria-label': '날짜별 보기' });
  const select = (only) => {
    [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(only === null ? i === 0 : i === only + 1)));
    sections.forEach((s, d) => { s.hidden = only !== null && only !== d; });
    drawPlan(trip, only);
  };
  tabs.append(el('button', { type: 'button', onclick: () => select(null) }, '전체'));
  plan.days.forEach((_, d) => {
    const b = el('button', { type: 'button', onclick: () => select(d) }, `${d + 1}일차`);
    b.style.setProperty('--day', DAY_COLORS[d]);
    tabs.append(b);
  });

  const share = el('button', { type: 'button', className: 'secondary', onclick: async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      share.textContent = '링크를 복사했어요';
    } catch {
      prompt('이 링크를 복사하세요.', location.href);
    }
  } }, '링크 복사');

  showResult(
    trip.sample ? el('p', { className: 'notice' }, '지금은 샘플 모드라서 고른 조건과 관계없이 같은 경주 여행이 나와요. 관리자 페이지에서 AI를 연결하면 실제 여행이 만들어집니다.') : null,
    ...heading(trip),
    el('h3', { className: 'trip-title' }, plan.title),
    el('p', {}, plan.summary),
    renderCost(plan, trip.conditions.people),
    tabs,
    ...sections,
    el('section', { className: 'info' },
      el('h3', {}, '가는 길'), el('p', {}, plan.arrival.description),
      ...(trip.conditions.days > 1 && plan.stay.area ? [el('h3', {}, '숙소 잡기 좋은 곳'), el('p', {}, `${plan.stay.area}. ${plan.stay.reason}`)] : []),
      el('h3', {}, '떠나기 전에'), el('ul', {}, ...plan.tips.map((t) => el('li', {}, t)))),
    el('p', { className: 'fine' }, '일정과 비용, 지도 위치는 AI가 추정한 값이라 실제와 다를 수 있어요. 지도의 선은 방문 순서이며 실제 도로가 아닙니다. 예약 전에 운영 여부와 요금을 확인하세요.'),
    el('div', { className: 'result-actions' }, againButton(), editButton(), share),
  );
  select(null);
}
function renderError(message) {
  $('#sign-text').textContent = '이번 여행은 만들지 못했어요.';
  showResult(el('p', { className: 'notice', role: 'alert' }, message), el('div', { className: 'result-actions' }, againButton(), editButton()));
}

async function api(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw Object.assign(new Error('인터넷 연결을 확인해 주세요.'), { retryable: true });
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || '서버에 문제가 생겼어요.'), { retryable: res.status >= 500 });
  return body;
}

async function follow(trip, token) {
  let failures = 0;
  if (trip.status === 'pending') {
    $('#sign-text').textContent = `${trip.conditions.departure}에서 ${trip.destination.name}까지`;
    showResult(...heading(trip), el('p', { className: 'waiting', role: 'status' }, '일정을 짜고 있어요. 보통 1분 안팎 걸립니다.'));
    drawTarget(trip);
  }
  while (trip.status === 'pending') {
    await wait(POLL_MS);
    if (token !== current) return;
    try {
      trip = await api(`/api/trips/${trip.id}`);
      failures = 0;
    } catch (error) {
      if (!error.retryable || ++failures > 5) throw error;
    }
  }
  if (token !== current) return;
  if (trip.status === 'done') renderTrip(trip);
  else renderError(trip.error);
}

async function create() {
  const conditions = readForm();
  const error = $('#form-error');
  error.hidden = true;
  if (!Number.isInteger(conditions.budget) || conditions.budget < 5 || conditions.budget > 2000) {
    error.textContent = '1인 예산은 5만원에서 2,000만원 사이의 숫자로 적어 주세요.';
    error.hidden = false;
    form.budget.focus();
    return;
  }
  const { note, ...toSave } = conditions;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave)); } catch { /* 저장이 막힌 브라우저 */ }

  const token = ++current;
  for (const b of document.querySelectorAll('.primary')) b.disabled = true;
  try {
    const trip = await api('/api/trips', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...conditions, exclude: drawn }),
    });
    if (token !== current) return;
    // 생성에 실패해도 다시 뽑을 때 같은 곳이 나오지 않도록 바로 기록한다.
    drawn = [...new Set([...drawn, trip.destination.name])].slice(-20);
    history.pushState(null, '', `/?trip=${trip.id}`);
    $('#panel').scrollTo(0, 0);
    scrollTo(0, 0);
    await spinNames(trip.destination.name, token);
    if (token === current) await follow(trip, token);
  } catch (e) {
    if (token !== current) return;
    if (form.hidden) renderError(e.message);
    else {
      error.textContent = e.message;
      error.hidden = false;
    }
  } finally {
    $('#submit').disabled = false;
  }
}
form.addEventListener('submit', (event) => { event.preventDefault(); create(); });

async function openFromUrl() {
  const id = new URLSearchParams(location.search).get('trip');
  if (!id) return showForm();
  const token = ++current;
  try {
    const trip = await api(`/api/trips/${encodeURIComponent(id)}`);
    if (token === current) await follow(trip, token);
  } catch (e) {
    if (token === current) renderError(e.message);
  }
}
addEventListener('popstate', openFromUrl);

writeForm(savedConditions());
api('/api/config').then((c) => {
  config = c;
  L.tileLayer(c.tileUrl, { maxZoom: 19, attribution: c.tileAttribution }).addTo(map);
}).catch((e) => console.error('설정을 불러오지 못했습니다.', e));
openFromUrl();
