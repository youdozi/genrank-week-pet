import { ANIMALS, FIELDS } from './animals.js';
import { PETS, ICONS, PROPS, dots, svgPath } from './sprites.js';
import { DAY, HOUR, TASKS, act, clock, isNight, minuteOfDay, newSave, parsePromises, parseSave, quickElapsed, state, timeText } from './game.js';
import { careEvents, ics } from './calendar.js';

const $ = (id) => document.getElementById(id);
const KEY = 'week-pet:v1', PROMISES = 'week-pet:promises';
const IDS = Object.keys(ANIMALS);
const still = matchMedia('(prefers-reduced-motion: reduce)');
const picks = [...document.querySelectorAll('[data-pet]')];

/* ---------- 저장 ---------- */
let save = null, canStore = true;
function read() {
  try { return parseSave(localStorage.getItem(KEY), IDS); } catch (e) {
    if (e.name === 'SecurityError') { blocked(); return save; }
    // 망가진 기록은 지우지 않고 옆에 옮겨 둔다
    try { localStorage.setItem(KEY + ':broken', localStorage.getItem(KEY)); localStorage.removeItem(KEY); } catch { blocked(); return save; }
    notice('저장된 기록을 읽을 수 없어 새로 시작합니다. 망가진 기록은 이 브라우저에 따로 남겨 두었습니다.');
    return null;
  }
}
function write() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); canStore = true; } catch { blocked(); }
}
function blocked() {
  if (canStore) notice('이 브라우저가 저장을 막고 있습니다. 창을 닫으면 기록이 사라집니다.');
  canStore = false;
}
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }

/* ---------- 상태 ---------- */
let quick = null; // {save, sec, last} 빨리 보기는 여기에만 있고 저장하지 않는다
let pet = picks[0]?.dataset.pet ?? IDS[0], cursor = 0, message = '', messageUntil = 0, reaction = null, lastDue = '', reported = '';
const current = () => quick?.save ?? save;
const tz = () => new Date().getTimezoneOffset();

function now() {
  if (quick) return quick.save.start + quickElapsed(quick.sec);
  const c = clock(save, Date.now());
  save.offset = c.offset;
  return c.now;
}
const dayOf = (t, z) => `${'일월화수목금토'[new Date(t - z * 6e4).getUTCDay()]}요일`;
const say = (text, ms = 2600) => { message = text; messageUntil = performance.now() + ms; };

/* ---------- 소리 ---------- */
let audio = null, sound = false;
function beep(...notes) {
  if (!sound) return;
  audio ??= new AudioContext();
  audio.resume();
  notes.forEach((hz, i) => {
    const at = audio.currentTime + i * 0.09, o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = hz;
    g.gain.setValueAtTime(0.04, at); g.gain.setValueAtTime(0, at + 0.07);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.08);
  });
}

/* ---------- 도트 화면 ---------- */
const canvas = $('lcd'), ctx = canvas.getContext('2d'), DOT = 6, COLS = 72, ROWS = 46;
canvas.width = COLS * DOT; canvas.height = ROWS * DOT;
function draw(art, x, y, { asleep = false, invert = false } = {}) {
  ctx.fillStyle = invert ? '#a9b795' : '#1d2a1b';
  for (const [dx, dy] of dots(art, asleep)) ctx.fillRect((x + dx) * DOT, (y + dy) * DOT, DOT - 1, DOT - 1);
}
// 동물마다 다른 몸짓. n은 0.25초마다 1씩 는다. 돌려주는 값은 [옆으로, 위아래로] 몇 점
const sway = (n, m) => m - Math.abs((n % (2 * m)) - m);
const bird = (n, busy) => (busy === 'play' ? [sway(n, 10) * 2 - 10, -5 - (n % 2) * 2] : [sway(n >> 1, 5) - 2, n % 10 === 0 ? -1 : 0]);
const MOVES = {
  dog: (n, busy) => (busy === 'play' ? [sway(n, 8) * 2 - 8, -(n % 2)] : [0, (n >> 1) % 2]),
  cat: (n, busy) => (busy === 'play' && n % 8 > 3 ? [8, n % 8 === 4 ? -4 : 0] : [0, 0]),
  rabbit: (n, busy) => (busy === 'play' ? [sway(n, 10) * 2 - 10, n % 2 ? -4 : 0] : [0, n % 12 === 0 ? -3 : 0]),
  hamster: (n, busy) => (busy === 'play' ? [10 + (n % 2), 0] : [sway(n >> 1, 5) - 2, 0]),
  budgie: bird, cockatiel: bird,
  guppy: (n, busy) => [Math.round(Math.sin(n / (busy ? 3 : 8)) * 9), Math.round(Math.sin(n / 5) * 2) - 1],
  gecko: (n, busy) => (busy === 'feed' && n % 8 > 5 ? [-5, 0] : [0, 0]),
};
function scenery(id, n) {
  const dot = (x, y, w = 1) => ctx.fillRect(x * DOT, y * DOT, w * DOT - 1, DOT - 1);
  ctx.fillStyle = '#1d2a1b';
  if (id === 'guppy') { // 물결과 거품
    for (let x = 0; x < COLS; x += 4) dot(x, 14 + ((x / 4 + (n >> 2)) % 2), 3);
    for (let i = 0; i < 3; i++) dot(66 + (i % 2), 44 - ((n + i * 9) % 28));
  }
  if (id === 'budgie' || id === 'cockatiel') dot(20, 45, 32); // 횃대
}
function paint(view, t) {
  ctx.fillStyle = '#a9b795'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const frame = still.matches ? 0 : Math.floor(performance.now() / 500) % 2;
  if (!view) { // 알 고르기
    draw(PETS.egg, 6 + (still.matches ? 0 : frame), 15);
    draw(PETS[pet], 40, 15);
    return;
  }
  const { s, st, animal } = view;
  if (st.phase === 'live') TASKS.forEach((task, i) => {
    const x = 5 + i * 18, on = i === cursor && st.phase === 'live';
    if (on) { ctx.fillStyle = '#1d2a1b'; ctx.fillRect((x - 2) * DOT, 0, 13 * DOT - 1, 12 * DOT - 1); }
    draw(ICONS[task], x, 1, { invert: on });
    if (!on && st.due.some((d) => d.task === task)) { ctx.fillStyle = '#1d2a1b'; ctx.fillRect(x * DOT, 11 * DOT, 9 * DOT - 1, DOT - 1); }
  });
  if (st.phase === 'foster') { draw(ICONS.check, 31, 26); return; }
  const night = isNight(t, s.tz), asleep = st.phase === 'live' && (animal.nocturnal ? !night && minuteOfDay(t, s.tz) < 17 * 60 : night);
  const busy = reaction && performance.now() < reaction.until ? reaction.task : null;
  const n = still.matches ? 0 : Math.floor(performance.now() / 250), [dx, dy] = asleep ? [0, 0] : (MOVES[s.animal] ?? MOVES.dog)(n, busy);
  const due = (task) => st.due.some((d) => d.task === task), fish = s.animal === 'guppy';
  scenery(s.animal, n);
  draw(PETS[s.animal], 24 + dx, 25 + dy, { asleep: asleep || (n % 24 === 23 && !still.matches) });
  const food = PROPS[{ gecko: 'bug', rabbit: 'hay', guppy: 'flakes' }[s.animal] ?? (busy === 'feed' ? 'full' : 'bowl')];
  if (busy === 'feed') draw(food, 7, fish ? 19 + (n % 6) : 40); else if (due('feed')) draw(food, 7, fish ? 17 : 40);
  if (due('clean')) { draw(PROPS.mess, 53, 40); draw(PROPS.mess, 62, 37); }
  if (busy === 'play' && s.animal === 'hamster') draw(PROPS.wheel, 58, 34);
  if (busy === 'play' && ['dog', 'cat'].includes(s.animal)) draw(PROPS.ball, 60, n % 4 < 2 ? 28 : 38);
  if (busy === 'clean' || busy === 'check') { draw(PROPS.spark, 57, 17 + frame); draw(PROPS.spark, 9, 21 - frame); }
  if (asleep) { draw(PROPS.zed, 53, 20 - frame); draw(PROPS.zed, 60, 15 + frame); }
}

/* ---------- 화면 글자 ---------- */
function statusText(view, t) {
  if (!view) return '하기를 누르면 알이 깨어나요';
  const { s, st, animal } = view;
  if (st.phase === 'done') return '일주일이 끝났어요. 아래에 통지표가 나왔어요';
  if (st.phase === 'foster') return '임시 보호자에게 갔어요. 거기서 잘 지내요';
  if (performance.now() < messageUntil) return message;
  if (!quick && view.frozen) return '시계가 뒤로 가서, 시간이 맞을 때까지 기다려요';
  if (st.due.length) return `지금 할 일: ${[...new Set(st.due.map((d) => animal.does[d.task]))].join(', ')}${st.kept.length < 2 ? '. 하기를 누르세요' : ''}`;
  const next = st.list.find((x) => x.status === 'later');
  if (isNight(t, s.tz)) return animal.nocturnal ? '밤에 혼자 놀아요. 깨어 있지 않아도 돼요' : '자고 있어요. 아침 7시까지 부르지 않아요';
  if (quick) { // 빨리 보기에서는 기다리는 동안 날마다 다른 돌봄 자료를 읽어 준다
    const facts = FIELDS.filter(([k]) => animal[k]?.text), [k, name] = facts[(st.day - 1) % facts.length];
    return `${name}: ${animal[k].text.split('. ')[0]}`;
  }
  return next ? `다음: ${timeText(next.from, s.tz)} ${animal.does[next.task]}` : '남은 돌봄이 없어요';
}
function setText(el, text) { if (el.textContent !== text) el.textContent = text; }

function tick() {
  if (quick) {
    const p = performance.now();
    if (!document.hidden) quick.sec += Math.min(1, (p - quick.last) / 1000); // 다른 탭에 가 있으면 멈춘다
    quick.last = p;
  }
  const s = current();
  let view = null, t = 0;
  if (s) {
    t = now();
    const animal = ANIMALS[s.animal];
    view = { s, st: state(s, animal.rules, t), animal, frozen: !quick && s.seen - (Date.now() + s.offset) > 6e4 };
    const dueKey = view.st.due.map((d) => d.task + d.from).join();
    if (dueKey !== lastDue) {
      const fresh = view.st.due.find((d) => !lastDue.includes(d.task + d.from));
      const left = view.st.due[0];
      if (fresh) { cursor = TASKS.indexOf(fresh.task); beep(880, 1175); }
      else if (left && !view.st.due.some((d) => d.task === TASKS[cursor])) cursor = TASKS.indexOf(left.task); // 하나를 하면 다음 할 일로
      lastDue = dueKey;
    }
    if (view.st.phase !== 'live') report(view);
  }
  today(view, t);
  paint(view, t);
  document.body.dataset.phase = view?.st.phase ?? 'pick';
  document.body.toggleAttribute('data-due', !!view?.st.due.length && view.st.phase === 'live');
  setText($('when'), view ? `${view.st.day}일째 ${view.st.phase === 'live' ? timeText(t, s.tz) : ''}` : '누구를 깨울까요?');
  setText($('mode'), quick ? `빨리 보기 ${Math.max(0, Math.ceil(120 - quick.sec))}초` : '');
  setText($('status'), statusText(view, t));
  const label = view ? `${view.animal.name} 도트 그림${view.st.phase === 'live' ? `. 고른 일: ${view.animal.does[TASKS[cursor]]}` : ''}` : `알과 ${ANIMALS[pet].name} 도트 그림`;
  if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
  setText($('picked'), view ? (view.st.phase === 'live' ? view.animal.does[TASKS[cursor]] : '') : ANIMALS[pet].name);
}

/* ---------- 진행 중이면 맨 위에: 며칠째, 지금 할 일, 오늘의 돌봄 ---------- */
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const dayNo = (t, z) => Math.floor((t - z * 6e4) / DAY);
let shownToday = '';
function today(view, t) {
  const on = !!view && !quick;
  document.body.toggleAttribute('data-going', on);
  $('today').hidden = !on;
  if (!on) { $('calendar').hidden = true; $('calendar-note').textContent = shownToday = ''; return; }
  const { s, st, animal } = view, z = s.tz, live = st.phase === 'live';
  const list = live ? st.list.filter((x) => dayNo(x.from, z) === dayNo(t, z)) : [];
  const next = live && st.list.find((x) => x.status === 'later'), left = live ? careEvents(s, animal, t).length : 0;
  const key = JSON.stringify([s.start, s.animal, st.phase, st.day, list, next, left]);
  if (key === shownToday) return;
  shownToday = key;
  const day = (x) => ['오늘', '내일'][dayNo(x, z) - dayNo(t, z)] ?? dayOf(x, z), names = (a) => a.map((x) => animal.does[x.task]).join(', ');
  $('today-title').textContent = live ? `${animal.name}, ${st.day}일째` : st.phase === 'done' ? `${animal.name}, 7일을 채웠어요` : `${animal.name}, 임시 보호자에게 갔어요`;
  $('today-now').replaceChildren(...(!live ? [el('a', '통지표 보고 함께 정하기', { href: '#report', className: 'go' })]
    : st.due.length ? [el('small', '지금 할 일'), ...st.due.map((x, i) => el('b', animal.does[x.task] + (i < st.due.length - 1 ? ',' : ''))), el('span', `${timeText(Math.min(...st.due.map((x) => x.to)), z)}까지`)]
    : next ? [el('small', '다음 돌봄'), el('b', `${day(next.from)} ${timeText(next.from, z)}`), el('span', names(st.list.filter((x) => x.from === next.from)))] : [el('b', '남은 돌봄이 없어요')]));
  const word = { kept: '했어요', missed: '지나갔어요', due: '지금' };
  $('today-list').replaceChildren(...list.map((x) => {
    const li = el('li', '', { className: x.status });
    li.append(el('b', animal.does[x.task]), el('span', `${timeText(x.from, z)}~${timeText(x.to, z)}`.replaceAll(':00', '시')), el('em', word[x.status] ?? '이따가'));
    return li;
  }));
  $('today-end').textContent = live ? `통지표 ${dayOf(st.end, z)} ${timeText(st.end, z)}` : '';
  $('calendar').hidden = !left; $('calendar').textContent = `남은 돌봄 알림 ${left}개를 달력에 넣기`;
  if (!left) $('calendar-note').textContent = '';
}
/** 달력 파일을 이 브라우저에서 만들어 내려받는다. */
function saveCalendar(name, events, note) {
  const href = URL.createObjectURL(new Blob([ics(events, Date.now(), location.origin + location.pathname)], { type: 'text/calendar;charset=utf-8' }));
  el('a', '', { href, download: `${name}.ics` }).click();
  setTimeout(() => URL.revokeObjectURL(href), 6e4);
  note.textContent = '받은 파일을 열어 달력에 추가하세요. 게임에서 먼저 돌봤거나 처음부터 다시 해도 달력의 알림은 그대로 남습니다.';
}
$('calendar').onclick = () => { const s = save, animal = ANIMALS[s.animal]; saveCalendar(`${animal.name} 돌봄 알림`, careEvents(s, animal, now()), $('calendar-note')); };

/* ---------- 단추 세 개 ---------- */
function choose(id) {
  pet = id;
  for (const b of picks) b.setAttribute('aria-pressed', b.dataset.pet === id);
}
function step(d) { const i = picks.findIndex((b) => b.dataset.pet === pet); choose(picks.at((i + d) % picks.length).dataset.pet); }

function start(fast) {
  $('report').hidden = true; reported = ''; lastDue = ''; cursor = 0; $('away').hidden = true;
  if (fast) {
    const z = tz(), t = Date.now(), seven = t - minuteOfDay(t, z) * 6e4 + 7 * HOUR;
    quick = { save: newSave(pet, seven, z), sec: 0, last: performance.now() };
  } else { quick = null; save = newSave(pet, Date.now(), tz()); write(); }
  say(`알이 깨어났어요. ${ANIMALS[pet].name}예요`);
  beep(523, 659, 784, 1047);
  refreshControls(); tick();
}
function press(which) {
  const s = current();
  if (!s) {
    if (which !== 'do') step(which === 'pick' ? 1 : -1);
    else if (canStore && (save = read())) refreshControls(); // 다른 창에서 이미 깨웠으면 그 기록을 잇는다
    else start(false);
    beep(660); return tick();
  }
  if (!quick) { const other = canStore ? read() : null; if (other) save = other; else if (canStore) { save = null; refreshControls(); return tick(); } } // 다른 창에서 한 일을 먼저 읽는다
  const active = current(), animal = ANIMALS[active.animal], t = now(), st = state(active, animal.rules, t);
  if (st.phase !== 'live') { if (which === 'do') $('report').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); return tick(); }
  if (which === 'pick') { cursor = (cursor + 1) % 4; messageUntil = 0; beep(660); }
  if (which === 'stop') { messageUntil = 0; reaction = null; cursor = Math.max(0, TASKS.indexOf(st.due[0]?.task)); beep(440); }
  if (which === 'do') {
    const task = TASKS[cursor], night = isNight(t, active.tz), lines = animal.did[task];
    const line = lines[(st.day - 1 + (minuteOfDay(t, active.tz) > 15 * 60)) % lines.length]; // 날마다, 아침저녁으로 다른 말
    if (night) say(animal.nocturnal ? '오늘 할 일은 끝났어요. 저녁 5시에 만나요' : '쉿, 자고 있어요. 아침 7시에 만나요');
    else if (act(active, animal.rules, task, t)) { say(line); reaction = { task, until: performance.now() + 2200 }; beep(784, 988, 1319); }
    else {
      const next = state(active, animal.rules, t).list.find((x) => x.task === task && x.status === 'later');
      const fact = animal[task]?.text;
      say(next ? `지금은 괜찮아요. 다음은 ${dayOf(next.from, active.tz)} ${timeText(next.from, active.tz)}`
        : animal.rules.some((x) => x.task === task) ? '이번 주에 할 일은 다 했어요'
        : fact ? `${line}. ${fact.split('. ')[0]}` : line, 4200);
      reaction = { task, until: performance.now() + 1800 }; beep(523);
    }
    if (!quick) { save.seen = t; write(); }
  }
  tick();
}

/* ---------- 창을 닫은 동안 ---------- */
function away() {
  if (quick || !save) return;
  const from = save.seen, t = now(), animal = ANIMALS[save.animal], st = state(save, animal.rules, t);
  if (t - from >= HOUR && from < st.end) {
    const hours = Math.floor((Math.min(t, st.end) - from) / HOUR);
    const gone = st.missed.filter((x) => x.to > from);
    const lines = gone.map((x) => `${dayOf(x.from, save.tz)} ${timeText(x.from, save.tz)}부터 ${timeText(x.to, save.tz)}까지, ${animal.does[x.task]}: 지나갔어요`);
    if (st.due.length) lines.push(`지금 할 수 있어요: ${st.due.map((x) => animal.does[x.task]).join(', ')}`);
    $('away-title').textContent = `창을 닫은 ${hours >= 24 ? `${Math.floor(hours / 24)}일 ${hours % 24}시간` : `${hours}시간`} 동안`;
    $('away-list').replaceChildren(...(lines.length ? lines : ['지나간 돌봄이 없어요. 편히 쉬고 있었어요.']).map((x) => Object.assign(document.createElement('li'), { textContent: x })));
    $('away').hidden = false;
  }
  save.seen = Math.max(save.seen, t); write();
}

/* ---------- 통지표 ---------- */
const years = ([a, b], add = 0) => (a === b ? `${Math.round((a + add) * 10) / 10}` : `${a + add}~${b + add}`);
const won = (n) => (n >= 1e4 ? `${Math.round(n / 1e4).toLocaleString('ko')}만 원` : `${n.toLocaleString('ko')}원`);

function questions(st, animal) {
  const worst = TASKS.map((task) => [task, st.missed.filter((x) => x.task === task).length]).sort((a, b) => b[1] - a[1])[0];
  return [
    worst[1] ? `이번 주에 가장 많이 빠뜨린 일은 ‘${animal.does[worst[0]]}’입니다. 이 일은 누가 맡으면 될까요?` : '이번 주처럼 매일 하려면 누가 어떤 일을 맡을까요?',
    animal.ask,
    animal.years ? `${animal.name}는 ${animal.upto ? '길면' : '약'} ${years(animal.upto ? [animal.years[1], animal.years[1]] : animal.years)}년을 삽니다. 가족이 집을 비우는 명절과 여행에는 누가 돌볼까요?` : '가족이 집을 비우는 명절과 여행에는 누가 돌볼까요?',
  ];
}
function report({ s, st, animal }) {
  const id = `${s.start}${s.animal}${!!quick}`;
  if (reported === id) return;
  reported = id;
  const total = st.kept.length + st.missed.length;
  $('report-kind').textContent = quick ? '빨리 보기로 만든 통지표입니다. 돌봄 기록은 저장하지 않습니다.' : '';
  $('report-name').textContent = animal.name;
  $('report-end').textContent = st.phase === 'foster'
    ? `${st.day}일째에 임시 보호자에게 갔어요. 이틀 동안 돌볼 사람이 없었기 때문이고, 동물은 잘 지냅니다. 지금 집에 돌볼 시간이 있는지 알게 된 것도 이번 주의 답입니다.`
    : `7일을 채웠습니다. 돌봄 ${total}번 가운데 ${st.kept.length}번을 지켰습니다.`;
  const counted = TASKS.filter((task) => animal.rules.some((x) => x.task === task));
  const rest = TASKS.filter((task) => !counted.includes(task)).map((task) => animal.does[task]);
  $('report-uncounted').textContent = rest.length ? `세지 않은 일: ${rest.join(', ')}. 얼마나 자주 해야 하는지 정한 자료를 찾지 못했습니다.` : '';
  document.querySelectorAll('[data-said]').forEach((x) => { x.hidden = x.dataset.said !== s.animal; });
  const rowsFor = counted.map((task) => {
    const all = st.list.filter((x) => x.task === task), kept = all.filter((x) => x.status === 'kept').length, missed = all.filter((x) => x.status === 'missed').length;
    const tr = el('tr', '');
    tr.append(el('th', animal.does[task], { scope: 'row' }), el('td', `${kept}번`), el('td', `${missed}번`));
    return tr;
  });
  $('report-rows').replaceChildren(...rowsFor);
  const age = () => {
    const a = Number($('age').value);
    $('report-years').textContent = animal.years
      ? `평균 수명까지 ${animal.upto ? `길면 ${animal.years[1]}` : `약 ${years(animal.years)}`}년 남았습니다. 지금 ${a}살인 아이는 그때 ${years(animal.years.map(Math.round), a)}살이 됩니다.`
      : `${animal.name}의 수명은 믿을 자료를 찾지 못했습니다. 데려오기 전에 수의사에게 물어보세요.`;
  };
  $('age').onchange = () => { age(); if (promiseOf(id)) keep(); }; age();
  $('report-cost').textContent = animal.won
    ? `한 달 ${animal.cost.text}. 2025년 조사의 평균이고, 범위는 발표되지 않았습니다. ${years(animal.years)}년이면 약 ${won(animal.won * 12 * animal.years[0])}입니다.`
    : `${animal.name}만 따로 조사한 비용은 찾지 못했습니다. 먹이, 집, 병원비를 가게와 동물병원에 물어 적어 보세요.`;
  const old = promiseOf(id), asked = questions(st, animal);
  const boxes = asked.map((q, i) => el('textarea', '', { value: old?.qa[i]?.[1] ?? '', rows: 2, maxLength: 200, placeholder: '우리 가족의 답', oninput: () => keep() }));
  $('report-questions').replaceChildren(...asked.map((q, i) => { const li = el('li', ''), label = el('label', q); label.append(boxes[i]); li.append(label); return li; }));
  /** 답을 쓰는 대로 저장한다. 결정을 누르면 약속표로 보인다. */
  const keep = (decision = promiseOf(id)?.decision ?? '') => {
    keepPromise({ id, animal: s.animal, made: Date.now(), quick: !!quick, decision, years: $('report-years').textContent, qa: asked.map((q, i) => [q, boxes[i].value.trim()]),
      result: st.phase === 'foster' ? `${st.day}일째에 임시 보호자에게 갔어요.` : `돌봄 ${total}번 가운데 ${st.kept.length}번을 지켰어요.` });
    pressDecision(decision);
  };
  const pressDecision = (d) => document.querySelectorAll('[data-decide]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.decide === d));
  document.querySelectorAll('[data-decide]').forEach((b) => { b.onclick = () => { keep(b.dataset.decide); showPromise(id); }; });
  pressDecision(old?.decision);
  $('report-care').href = `${s.animal}/`;
  $('share').onclick = () => share(s, st, animal);
  $('share-note').textContent = '';
  $('report').hidden = false;
  if (quick) $('report').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' });
  beep(523, 784, 1047);
}
async function share(s, st, animal) {
  const text = [`${animal.name} 일주일 통지표${quick ? ' (빨리 보기)' : ''}`,
    st.phase === 'foster' ? `${st.day}일째에 임시 보호자에게 갔어요.` : `돌봄 ${st.kept.length + st.missed.length}번 가운데 ${st.kept.length}번을 지켰어요.`,
    $('report-years').textContent, '', '함께 정할 질문', ...questions(st, animal).map((q, i) => `${i + 1}. ${q}`), '', new URL(`${s.animal}/`, location.href).href].join('\n');
  send(text, $('share-note'));
}
async function send(text, note) {
  try {
    if (navigator.share) await navigator.share({ title: '일주일만 키워 봐', text });
    else { await navigator.clipboard.writeText(text); note.textContent = '복사했습니다. 가족 대화방에 붙여 넣으세요.'; }
  } catch (e) {
    if (e.name !== 'AbortError') note.textContent = '공유하지 못했습니다. 이 화면을 캡처해 보내 주세요.';
  }
}

/* ---------- 가족 약속표: 돌봄 기록과 따로 저장한다 ---------- */
let promises = [];
function readPromises() { if (canStore) try { promises = parsePromises(localStorage.getItem(PROMISES), IDS); } catch { blocked(); } return promises; }
function writePromises(list) { promises = list; try { localStorage.setItem(PROMISES, JSON.stringify(list)); } catch { blocked(); } showPromises(); }
const promiseOf = (id) => readPromises().find((p) => p.id === id);
const keepPromise = (p) => writePromises([p, ...readPromises().filter((x) => x.id !== p.id)]);
/** 정하지 않은 채 떠난 통지표의 답은 남기지 않는다. */
const dropDrafts = (left) => writePromises(readPromises().filter((p) => p.decision || !left(p)));
const dateText = (t) => new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

/** 결정마다 이어서 할 일. 새 조언을 만들지 않고, 비운 답과 돌봄 자료에서만 고른다. */
function steps(p, note) {
  const animal = ANIMALS[p.animal], blank = p.qa.filter(([, a]) => !a).length, out = [];
  const missing = FIELDS.filter(([k]) => animal[k] && !animal[k].text).map(([, name]) => name);
  const care = el('a', `${animal.name} 돌봄 자료 다시 읽기`, { href: `${p.animal}/` });
  if (p.decision === '다른 동물 해보기') return [el('button', '다른 동물 고르러 가기', { type: 'button', onclick: () => another(p.animal) })];
  if (blank) out.push(el('span', `아직 답이 빈 질문 ${blank}개를 함께 정하기`));
  if (p.decision === '더 생각하기') {
    return [...out, care, el('button', '일주일 뒤 저녁 7시에 다시 이야기하기, 달력에 넣기', { type: 'button', onclick: () => {
      const at = new Date(p.made); at.setDate(at.getDate() + 7); at.setHours(19, 0, 0, 0);
      saveCalendar('다시 이야기하기', [{ uid: `talk-${p.id}`, at: at.getTime(), title: `${animal.name} 이야기 다시 하기`, text: p.qa.map(([q]) => q).join('\n') }], note);
    } })];
  }
  if (missing.length) out.push(el('span', `자료에서 확인하지 못한 것을 동물병원에 물어보기: ${missing.join(', ')}`));
  return [...out, care, el('a', '입양 정보 보기 (국가동물보호정보시스템)', { href: 'https://www.animal.go.kr/' })];
}
function promiseCard(p) {
  const card = el('article', '', { className: 'promise' }), name = ANIMALS[p.animal].name, note = el('p', '', { className: 'small' }), next = el('ul', '', { className: 'steps' }), qa = el('dl', ''), foot = el('div', '', { className: 'next' });
  note.setAttribute('role', 'status'); card.dataset.id = p.id;
  const face = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), dot = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  face.setAttribute('viewBox', '0 0 24 21'); face.setAttribute('aria-hidden', 'true'); dot.setAttribute('d', svgPath(dots(PETS[p.animal]))); face.append(dot);
  p.qa.forEach(([q, a]) => qa.append(el('dt', q), el('dd', a || '아직 정하지 않았어요')));
  steps(p, note).forEach((x) => { const li = el('li', ''); li.append(x); next.append(li); });
  const text = [`가족 약속표: ${name}`, `우리의 결정: ${p.decision}`, p.result, p.years, '', ...p.qa.flatMap(([q, a]) => [q, `→ ${a || '아직 정하지 않았어요'}`]), '', new URL(`${p.animal}/`, location.href).href].join('\n');
  const print = () => { document.body.classList.add('print-one'); card.classList.add('printing'); addEventListener('afterprint', () => { document.body.classList.remove('print-one'); card.classList.remove('printing'); }, { once: true }); window.print(); };
  foot.append(el('button', '보내기', { type: 'button', onclick: () => send(text, note) }), el('button', '인쇄', { type: 'button', onclick: print }),
    el('button', '지우기', { type: 'button', onclick: () => { if (confirm('이 약속표를 지울까요?')) { writePromises(readPromises().filter((x) => x.id !== p.id)); document.querySelectorAll('[data-decide]').forEach((b) => b.setAttribute('aria-pressed', 'false')); } } }));
  card.append(face, el('p', `${name} 가족 약속표`, { className: 'who' }), el('p', p.decision, { className: 'decision' }), el('p', `${dateText(p.made)}${p.quick ? ', 2분 빨리 보기로 해 봄' : ''}. ${p.result} ${p.years}`), qa, el('p', '이어서 할 일', { className: 'then' }), next, foot, note);
  return card;
}
function showPromises() {
  const list = readPromises().filter((p) => p.decision);
  $('promises').hidden = !list.length;
  $('promise-list').replaceChildren(...list.map(promiseCard));
}
function showPromise(id) { document.querySelector(`.promise[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); }
/** 다른 동물 고르기 화면으로. 진행 중인 진짜 기록이 있으면 지우지 않고 그 화면을 보인다. */
function another(id) {
  if (quick) endQuick();
  if (save && state(save, ANIMALS[save.animal].rules, now()).phase !== 'live' && !clearSave('끝난 돌봄 기록과 통지표를 지우고 새 동물을 고를까요? 약속표는 남습니다.')) return;
  if (save) notice(`${ANIMALS[save.animal].name}를 돌보는 중이라 그대로 두었습니다. 새 동물은 이 일주일이 끝나거나 ‘처음부터’를 누른 뒤에 고를 수 있습니다.`);
  else { choose(id); step(1); tick(); }
  (save ? $('today') : $('device')).scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' });
}

/* ---------- 그 밖의 단추 ---------- */
function refreshControls() {
  const real = save && !quick;
  $('quick').hidden = !!quick; $('quick-end').hidden = !quick; $('reset').hidden = !real;
  $('names').hidden = !!current();
}
document.querySelectorAll('[data-press]').forEach((b) => b.addEventListener('click', () => press(b.dataset.press)));
picks.forEach((b) => b.addEventListener('click', () => { choose(b.dataset.pet); beep(660); tick(); }));
$('quick').onclick = () => { if (save) pet = save.animal; start(true); $('device').scrollIntoView({ block: 'nearest' }); };
function endQuick() { dropDrafts((p) => p.quick); quick = null; reported = ''; lastDue = ''; messageUntil = 0; $('report').hidden = true; refreshControls(); tick(); }
$('quick-end').onclick = endQuick;
function clearSave(question) {
  if (!confirm(question)) return false;
  dropDrafts(() => true);
  save = null; reported = ''; lastDue = ''; try { localStorage.removeItem(KEY); } catch { /* 저장이 막힌 브라우저 */ }
  $('report').hidden = true; $('away').hidden = true; refreshControls(); tick();
  return true;
}
$('reset').onclick = () => clearSave('지금 기록을 지우고 처음부터 할까요?');
$('sound').onclick = () => { sound = !sound; $('sound').setAttribute('aria-pressed', sound); $('sound').textContent = sound ? '소리 끄기' : '소리 켜기'; beep(880); };
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { save = read(); reported = ''; refreshControls(); tick(); } if (e.key === PROMISES) showPromises(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (save) { save.seen = Math.max(save.seen, clock(save, Date.now()).now); write(); } } else { away(); checkWeek(); }
});

/* ---------- 새 측정 주 확인: 창을 일주일 열어 둘 수 있다 ---------- */
async function checkWeek() {
  const box = $('week-state'), shown = box.dataset.week;
  const slow = setTimeout(() => { box.textContent = '새 측정이 나왔는지 확인하는데 연결이 느립니다. 게임은 그대로 할 수 있습니다.'; }, 4000);
  try {
    const res = await fetch('week.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    box.textContent = data?.week && data.week !== shown ? '새 측정 주 자료가 나왔습니다. 새로 고침하면 보입니다.' : '';
  } catch { box.textContent = shown ? '새 측정이 나왔는지 확인하지 못했습니다. 위 숫자는 적힌 주의 자료입니다.' : ''; } finally { clearTimeout(slow); }
}

/* ---------- 시작 ---------- */
save = read();
if (canStore) { try { localStorage.setItem(KEY + ':t', '1'); localStorage.removeItem(KEY + ':t'); } catch { blocked(); } }
const params = new URLSearchParams(location.search), wanted = params.get('pet');
choose(picks.some((b) => b.dataset.pet === wanted) ? wanted : pet);
if (save) away();
showPromises(); refreshControls(); tick(); setInterval(tick, 125); checkWeek();
