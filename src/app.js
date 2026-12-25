import { ANIMALS, FIELDS, SOURCES } from './animals.js';
import { PETS, ICONS, MOMENTS, PROPS, dots, grey, person, svgPath } from './sprites.js';
import { DAY, HOUR, KID, TASKS, WHO, act, careCount, clock, isNight, minuteOfDay, newSave, parsePromises, parseSave, parseYears, quickElapsed, state, timeText, yearsPlan } from './game.js';
import { careEvents, ics } from './calendar.js';

const $ = (id) => document.getElementById(id);
const KEY = 'week-pet:v1', PROMISES = 'week-pet:promises', YEARS = 'week-pet:years';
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
let tried = ''; // 첫 화면에서 밥을 줘 본 동물. 저장하지 않는다
let yrs = null; // 「남은 햇수」가 흐르는 동안의 상태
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
  if (!view) {
    if (performance.now() < messageUntil) return message;
    return tried === pet ? '일주일 맡아 볼까요? 진짜 7일 동안 밥때를 알려요' : `${ANIMALS[pet].name}가 배고파요. 노란 ‘밥 주기’를 눌러 보세요`;
  }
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
  return next ? `다음: ${timeText(next.from, s.tz)} ${animal.does[next.task]}${animal.groom ? '. 빗질은 언제든 할 수 있어요' : ''}` : '남은 돌봄이 없어요';
}
function setText(el, text) { if (el.textContent !== text) el.textContent = text; }

// 첫 화면: 고른 동물이 배고픈 채로 기다린다. 게임기 그림을 그대로 쓰려고 저녁 6시의 임시 상태를 만든다(낮 동물도 밤 동물도 깨어 있는 때)
const introView = () => ({ s: { animal: pet, tz: 0 }, st: { phase: 'live', due: tried === pet ? [] : [{ task: 'feed' }] }, animal: ANIMALS[pet] });
const idOf = (s) => `${s.start}${s.animal}${!!quick}`;
const buttons = ['pick', 'do', 'stop'].map((name) => document.querySelector(`[data-press=${name}] span`));

function tick() {
  if (quick) {
    const p = performance.now();
    if (!document.hidden) quick.sec += Math.min(1, (p - quick.last) / 1000); // 다른 탭에 가 있으면 멈춘다
    quick.last = p;
  }
  if (yrs && !yrs.done) yearsTick(yrs); // 여기서 끝나면 바로 아래에서 통지표가 나온다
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
    // 7일이 끝나면 통지표보다 먼저 남은 햇수가 흐른다
    if (view.st.phase !== 'live') { const id = idOf(s); if (yearsDone(id)) report(view); else if (yrs?.id !== id) beginYears({ id, animal: s.animal, foster: view.st.phase === 'foster', day: view.st.day, real: !quick }); }
  }
  const y = yrs && !yrs.done ? yrs : null, fed = tried === pet;
  today(view, t);
  if (y) paintYears(y); else if (view) paint(view, t); else { cursor = 0; paint(introView(), 18 * HOUR); }
  document.body.dataset.phase = y ? 'years' : view?.st.phase ?? (fed ? 'fed' : 'try');
  document.body.toggleAttribute('data-due', y ? y.i < 0 || y.open || y.i >= y.plan.steps.length : view ? !!view.st.due.length && view.st.phase === 'live' : true);
  (y ? yearsLabels(y) : view ? ['고르기', '하기', '그만'] : ['다른 동물', fed ? '일주일 맡기' : '밥 주기', '그만']).forEach((text, i) => setText(buttons[i], text));
  setText($('when'), y ? yearsWhen(y) : view ? `${view.st.day}일째 ${view.st.phase === 'live' ? timeText(t, s.tz) : ''}` : fed ? '일주일 맡을까요?' : `배고픈 ${ANIMALS[pet].name}`);
  setText($('mode'), quick ? (view.st.phase === 'live' ? `빨리 보기 ${Math.max(0, Math.ceil(120 - quick.sec))}초` : '빨리 보기') : '');
  setText($('status'), y ? yearsStatus(y) : statusText(view, t));
  const label = y ? `${ANIMALS[y.animal].name}와 아이 도트 그림. ${yearsWhen(y)}` : view ? `${view.animal.name} 도트 그림${view.st.phase === 'live' ? `. 고른 일: ${view.animal.does[TASKS[cursor]]}` : ''}` : `${ANIMALS[pet].name} 도트 그림. ${fed ? '밥을 먹었어요' : '밥그릇이 비었어요'}`;
  if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
  setText($('picked'), y ? yearsPicked(y) : view ? (view.st.phase === 'live' ? view.animal.does[TASKS[cursor]] : '') : fed ? ANIMALS[pet].name : ANIMALS[pet].does.feed);
  yearsNote(y);
  if (!current() && !y) setText($('peek'), `${yearsPlan(ANIMALS[pet], 9).title} 먼저 보기`);
  $('peek').hidden = !!current() || !!y;
}

/* ---------- 「남은 햇수」: 7일 뒤, 통지표 앞에서 같은 게임기 화면에 흐른다 ---------- */
const SAID = JSON.parse($('said')?.textContent || '{}'); // 대조한 주의 AI 답 숫자. 빌드가 넣어 둔다
const CARD = 7, END = 5; // 앞뒤 화면에 머무는 초
function readYears() { if (canStore) try { return parseYears(localStorage.getItem(YEARS)); } catch { blocked(); } return null; }
function storeYears(y) { if (y.real) try { localStorage.setItem(YEARS, JSON.stringify({ id: y.id, kid: y.kid, picks: y.picks, done: y.done })); } catch { blocked(); } }
let doneId = '';
function yearsDone(id) {
  if (yrs?.id === id) return yrs.done;
  if (doneId === id) return true;
  if (quick) return false;
  const old = readYears();
  // 이 장면이 생기기 전에 이미 결정까지 한 통지표는 그대로 보인다
  if (old?.id === id ? old.done : !!promiseOf(id)?.decision) { doneId = id; return true; }
  return false;
}
/** 통지표와 약속표에 넣을, 멈춘 장면마다 고른 답 */
const yearsPicks = (id) => (yrs?.id === id ? yrs.picks : (!quick && readYears()?.id === id && readYears().picks) || promiseOf(id)?.later || []);
function beginYears(o) {
  const old = o.real ? readYears() : null, kid = old?.id === o.id ? old.kid : Number($('age').value) || 9;
  yrs = { ...o, kid, i: -1, t: 0, last: performance.now(), paused: false, open: false, opt: 0, picks: [], done: false, note: '', said: SAID[o.animal] ?? null, plan: yearsPlan(ANIMALS[o.animal], kid, o.foster) };
  $('report').hidden = true; reported = '';
  storeYears(yrs);
}
function yearsEnter(y, i) {
  const step = y.plan.steps[i];
  Object.assign(y, { i, t: 0, open: !!step?.stop, opt: 0, note: '' });
  if (!step) beep(392, 523); else if (step.stop) beep(880, 1175); else beep(330);
}
function yearsTick(y) {
  const p = performance.now(), dt = document.hidden || y.paused ? 0 : Math.min(1, (p - y.last) / 1000);
  y.last = p;
  if (y.open) return; // 누가 맡을지 고를 때까지 기다린다
  y.t += dt;
  const n = y.plan.steps.length, limit = y.i < 0 ? (y.said ? CARD : CARD / 2) : y.i >= n ? END : y.plan.sec;
  if (y.t >= limit) { if (y.i >= n) yearsFinish(y); else yearsEnter(y, y.i + 1); }
}
function yearsFinish(y) {
  y.done = true; storeYears(y);
  if (y.peek) { yrs = null; say('일주일을 맡으면 통지표와 가족 약속표까지 이어져요', 6000); return; }
  toReport = true;
}
let toReport = false;
function yearsPress(y, which) {
  const n = y.plan.steps.length, step = y.plan.steps[y.i];
  if (which === 'stop') { beep(440); return yearsFinish(y); } // 건너뛰기. 고른 답은 남는다
  if (y.i < 0) {
    if (which === 'pick') { y.kid = y.kid >= KID[1] ? KID[0] : y.kid + 1; y.plan = yearsPlan(ANIMALS[y.animal], y.kid, y.foster); y.t = y.said ? CARD / 2 : 0; $('age').value = y.kid; storeYears(y); beep(660); }
    else yearsEnter(y, 0);
  } else if (y.open) {
    if (which === 'pick') { y.opt = (y.opt + 1) % WHO.length; beep(660); }
    else { const a = whoText(step, y.opt); y.picks.push([`${step.stop.name} (아이 ${step.kid}살)`, a]); y.open = false; y.note = `${a}. 약속표에 적어 둘게요`; storeYears(y); beep(784, 988, 1319); }
  } else if (which === 'pick') { y.paused = !y.paused; beep(660); }
  else if (y.i >= n) yearsFinish(y);
  else yearsEnter(y, y.i + 1);
}
const whoText = (step, i) => (i ? WHO[i] : `${step.kid}살 ${WHO[0]}`);
const yearsLabels = (y) => (y.i < 0 ? ['아이 나이', '시작', '건너뛰기'] : y.open ? ['바꾸기', '정하기', '건너뛰기'] : [y.paused ? '이어서' : '멈춤', y.i >= y.plan.steps.length ? (y.peek ? '처음으로' : '통지표') : '다음', '건너뛰기']);
const lastStep = (y) => y.plan.steps[Math.min(y.i, y.plan.steps.length - 1)];
const yearsWhen = (y) => (y.i < 0 ? y.plan.title : `${lastStep(y).after} 뒤, 아이 ${lastStep(y).kid}살`);
function yearsPicked(y) {
  const a = ANIMALS[y.animal], step = lastStep(y);
  if (y.i < 0) return `아이 나이 ${y.kid}살`;
  if (y.open) return `누가? ${whoText(step, y.opt)} (${y.opt + 1}/${WHO.length})`;
  if (y.foster) return `${a.name}는 임시 보호자 집에`;
  return step.inRange ? `자료의 수명 ${a.years.join('~')}년 안` : step.stage === 'old' ? `나이 든 ${a.name}` : step.stage === 'young' ? `아직 어린 ${a.name}` : a.name;
}
function yearsStatus(y) {
  const a = ANIMALS[y.animal], n = y.plan.steps.length, step = lastStep(y), life = a.life.text?.split('. ')[0];
  if (y.i < 0) {
    if (y.said && y.t < CARD / 2) return `AI의 ${y.said.label} ${y.said.n}편 가운데 몇 년을 사는지 적은 답은 ${y.said.life}편이었어요`;
    const add = y.foster ? ` 이번 주는 ${y.day}일째에 임시 보호자에게 갔어요. 함께였다면 흘렀을 시간을 봅니다` : '';
    return y.plan.known ? `자료의 수명은 ${life}.${add || ` 그 ${y.plan.title.slice(3)}을 지금 봅니다`}` : `${a.name}가 몇 년을 사는지는 믿을 자료를 찾지 못했어요. 지어내지 않고 첫 1년만 봅니다.${add}`;
  }
  if (y.open) return step.stop.ask;
  if (y.i >= n) {
    if (y.foster) return `함께였다면 여기까지였어요. 임시 보호자에게 간 ${a.name}는 거기서 잘 지내요`;
    if (!y.plan.known) return '1년이 지났어요. 여기부터는 수명 자료를 찾지 못했어요. 데려오기 전에 수의사에게 물어보세요';
    return `자료의 수명은 ${life}. ${a.years[0] < a.years[1] || a.upto ? '길면 여기까지 함께 살아요' : '더 짧을 수도 길 수도 있어요'}. 아이는 ${step.kid}살`;
  }
  if (y.note) return y.note;
  const counts = careCount(a.rules, step.at).slice(0, 2).map(([task, k]) => `${a.does[task]} 약 ${k.toLocaleString('ko')}번`);
  if (a.won) counts.push(`약 ${won(a.won * 12 * step.at)}`);
  return `${y.foster ? '함께였다면' : '지금까지'} ${counts.join(', ')}`;
}
function paintYears(y) {
  ctx.fillStyle = '#a9b795'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1d2a1b';
  const put = (list, x, yy) => { for (const [dx, dy] of list) ctx.fillRect((x + dx) * DOT, (yy + dy) * DOT, DOT - 1, DOT - 1); };
  const box = (x, yy, w, h, hollow) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (!hollow || i === 0 || j === 0 || i === w - 1 || j === h - 1) put([[i, j]], x, yy); };
  const { plan } = y, n = plan.steps.length, art = PETS[y.animal], moving = !still.matches && !y.paused && !y.open && y.i < n, f = moving ? Math.floor(performance.now() / 250) : 0;
  if (y.i < 0) { // 흐르기 전: AI 답 한 편이 한 칸, 햇수를 적은 답만 칠한다
    if (y.said) {
      const all = y.said.n, cols = [12, 10, 9, 8, 6].find((c) => all % c === 0 && all / c <= 5) ?? Math.min(all, 17), size = Math.ceil(all / cols) > 5 ? 2 : 3;
      for (let k = 0; k < all; k++) box(Math.floor((COLS - cols * (size + 1) + 1) / 2) + (k % cols) * (size + 1), 2 + Math.floor(k / cols) * (size + 1), size, size, k >= y.said.life);
    }
    put(dots(art), 24, y.said ? 24 : 14);
    return;
  }
  // 위: 한 해(또는 한 달, 반년)가 한 칸. 멈추는 자리는 아래에 점
  const w = Math.min(6, Math.floor(70 / n)), x0 = Math.floor((COLS - n * w + 1) / 2), at = Math.min(y.i, n - 1), step = plan.steps[at];
  plan.steps.forEach((st, k) => { box(x0 + k * w, k <= at ? 1 : 3, w - 1, k <= at ? 3 : 1); if (st.stop) box(x0 + k * w + ((w - 1) >> 1), 5, 1, 1); });
  const kid = person(step.kid, f % 2);
  put(dots(kid), 8, 46 - kid.split('\n').length);
  if (plan.foster) put(dots(ICONS.check), 47, 34);
  else {
    const old = step.stage === 'old', dozing = old && (f >> 2) % 3 === 2;
    const [dx, dy] = y.animal === 'guppy' ? [Math.round(Math.sin(f / 8) * 3), Math.round(Math.sin(f / 5) * 2) - 2] : step.stage === 'young' ? [sway(f, 4) - 2, f % 2 ? -2 : 0] : old ? [0, 0] : [0, (f >> 1) % 2];
    const body = dots(art, dozing);
    put(old ? grey(body) : body, 42 + dx, 25 + dy);
    if (y.animal === 'budgie' || y.animal === 'cockatiel') box(40, 45, 28, 1);
    if (dozing) put(dots(PROPS.zed), 64, 20);
  }
  if (y.open) put(dots(MOMENTS[step.stop.key]), 25, 12 + (still.matches ? 0 : Math.floor(performance.now() / 500) % 2));
}
/** 게임기 아래: 방금 본 숫자가 어디서 왔는지, 무엇이 게임이 정한 것인지 */
let notedFor = '';
function yearsNote(y) {
  const box = $('years-note');
  box.hidden = !y;
  if (!y || notedFor === y.id + y.animal) return;
  notedFor = y.id + y.animal;
  const a = ANIMALS[y.animal], lines = [];
  if (y.said) { const p = el('p', ''); p.append(el('a', `AI의 ${y.said.label} ${y.said.n}편 중 햇수를 적은 답 ${y.said.life}편`, { href: y.said.url }), ` · 출처: GenRank.com, ${y.said.week} 측정. 수명을 묻지는 않은 질문이고, 이 게임이 센 숫자입니다.`); lines.push(p); }
  else lines.push(el('p', `${a.name}는 답을 대조한 주의 AI 답에 없어, 견줄 숫자가 없습니다.`));
  const life = el('p', a.years ? `수명 자료: ${a.life.text} · ` : `${a.name}의 수명은 믿을 자료를 찾지 못해 햇수를 적지 않았습니다. `);
  if (a.years) life.append(...a.life.src.map((k) => el('a', SOURCES[k][0], { href: SOURCES[k][1] })));
  lines.push(life, el('p', '멈추는 장면, 나이 드는 그림, 돌봄 횟수는 이 게임이 정하거나 센 것입니다. 횟수는 이 게임의 일주일 일정을 그대로 이어 셌습니다.'));
  box.replaceChildren(...lines);
}

/* ---------- 진행 중이면 맨 위에: 며칠째, 지금 할 일, 오늘의 돌봄 ---------- */
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const dayNo = (t, z) => Math.floor((t - z * 6e4) / DAY);
let shownToday = '';
function today(view, t) {
  const on = !!view && !quick;
  document.body.toggleAttribute('data-going', on);
  $('today').hidden = !on;
  if (!on) { shownToday = ''; return; }
  const { s, st, animal } = view, z = s.tz, live = st.phase === 'live';
  const list = live ? st.list.filter((x) => dayNo(x.from, z) === dayNo(t, z)) : [];
  const next = live && st.list.find((x) => x.status === 'later'), left = live ? careEvents(s, animal, t).length : 0;
  const seen = live || yearsDone(idOf(s));
  const key = JSON.stringify([s.start, s.animal, st.phase, st.day, list, next, left, seen]);
  if (key === shownToday) return;
  shownToday = key;
  const day = (x) => ['오늘', '내일'][dayNo(x, z) - dayNo(t, z)] ?? dayOf(x, z), names = (a) => a.map((x) => animal.does[x.task]).join(', ');
  $('today-title').textContent = live ? `${animal.name}, ${st.day}일째` : st.phase === 'done' ? `${animal.name}, 7일을 채웠어요` : `${animal.name}, 임시 보호자에게 갔어요`;
  const head = (label) => { const x = el('small', label); x.append(el('span', `통지표 ${dayOf(st.end, z)} ${timeText(st.end, z)}`)); return x; };
  $('today-now').replaceChildren(...(!live ? (seen ? [el('a', '통지표 보고 함께 정하기', { href: '#report', className: 'go' })] : [el('span', `통지표보다 먼저, 게임기에 ${yearsPlan(animal, 9).title}이 흐릅니다`)])
    : st.due.length ? [head('지금 할 일'), ...st.due.map((x, i) => el('b', animal.does[x.task] + (i < st.due.length - 1 ? ',' : ''))), el('span', `${timeText(Math.min(...st.due.map((x) => x.to)), z)}까지`)]
    : next ? [head('다음 돌봄'), el('b', `${day(next.from)} ${timeText(next.from, z)}`), el('span', names(st.list.filter((x) => x.from === next.from)))] : [head(''), el('b', '남은 돌봄이 없어요')]));
  const word = { kept: '했어요', missed: '지나갔어요', due: '지금' };
  $('today-list').replaceChildren(...list.map((x) => {
    const li = el('li', '', { className: x.status });
    li.append(el('b', animal.does[x.task]), el('span', `${timeText(x.from, z)}~${timeText(x.to, z)}`.replaceAll(':00', '시')), el('em', word[x.status] ?? '이따가'));
    return li;
  }));
  $('calendar').hidden = !left; $('calendar').textContent = `알림 ${left}개 달력에 넣기`;
  $('calendar-note').textContent = ''; // 돌보거나 다음 때가 되면 안내를 거둔다
}
/** 달력 파일을 이 브라우저에서 만들어 내려받는다. */
function saveCalendar(name, events, note) {
  const href = URL.createObjectURL(new Blob([ics(events, Date.now(), location.origin + location.pathname)], { type: 'text/calendar;charset=utf-8' }));
  el('a', '', { href, download: `${name}.ics` }).click();
  setTimeout(() => URL.revokeObjectURL(href), 6e4);
  note.textContent = '받은 파일을 열어 달력에 추가하세요. 게임에서 먼저 돌봐도 알림은 남습니다.';
}
$('calendar').onclick = () => { const s = save, animal = ANIMALS[s.animal]; saveCalendar(`${animal.name} 돌봄 알림`, careEvents(s, animal, now()), $('calendar-note')); };

/* ---------- 단추 세 개 ---------- */
function choose(id) {
  pet = id;
  for (const b of picks) b.setAttribute('aria-pressed', b.dataset.pet === id);
}
function step(d) { const i = picks.findIndex((b) => b.dataset.pet === pet); choose(picks.at((i + d) % picks.length).dataset.pet); }

function start(fast) {
  $('report').hidden = true; reported = ''; lastDue = ''; cursor = 0; $('away').hidden = true; yrs = null; doneId = '';
  if (fast) {
    const z = tz(), t = Date.now(), seven = t - minuteOfDay(t, z) * 6e4 + 7 * HOUR;
    quick = { save: newSave(pet, seven, z), sec: 0, last: performance.now() };
    say(`빨리 보기: 아침 7시, ${ANIMALS[pet].name}와 일주일이 시작돼요`);
  } else {
    const t = Date.now();
    quick = null; save = newSave(pet, t, tz());
    // 방금 준 밥이 지금 밥때였으면 첫 돌봄으로 남는다
    const counted = act(save, ANIMALS[pet].rules, 'feed', t);
    write();
    say(counted ? `오늘부터 일주일, ${ANIMALS[pet].name}를 맡았어요. 방금 준 밥이 첫 돌봄이에요` : `오늘부터 일주일, ${ANIMALS[pet].name}를 맡았어요. 때가 되면 불러요`, 4200);
  }
  tried = '';
  beep(523, 659, 784, 1047);
  refreshControls(); tick();
}
function press(which) {
  if (yrs && !yrs.done) { yearsPress(yrs, which); return tick(); }
  const s = current();
  if (!s) { // 첫 화면: 밥을 한 번 줘 보고, 일주일 맡을지 다른 동물을 볼지 고른다
    if (which === 'pick') { step(1); tried = ''; messageUntil = 0; reaction = null; beep(660); }
    else if (which === 'stop') { tried = ''; messageUntil = 0; reaction = null; beep(440); }
    else if (canStore && (save = read())) refreshControls(); // 다른 창에서 이미 맡았으면 그 기록을 잇는다
    else if (tried !== pet) { const lines = ANIMALS[pet].did.feed; tried = pet; say(lines[0], 2400); reaction = { task: 'feed', until: performance.now() + 2200 }; beep(784, 988, 1319); }
    else start(false);
    return tick();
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
      const fact = (task === 'check' && animal.groom?.text) || animal[task]?.text;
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
    $('away-title').textContent = `창을 닫은 ${hours >= 24 ? `${Math.floor(hours / 24)}일 ${hours % 24}시간` : `${hours}시간`} 동안`;
    $('away-list').replaceChildren(...(lines.length ? lines : ['지나간 돌봄이 없어요.']).map((x) => Object.assign(document.createElement('li'), { textContent: x })));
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
  const id = idOf(s);
  if (reported === id) return;
  reported = id;
  const later = yearsPicks(id), stored = !quick && readYears();
  if (yrs?.id === id) $('age').value = yrs.kid; else if (stored?.id === id) $('age').value = stored.kid;
  const total = st.kept.length + st.missed.length;
  $('report-kind').textContent = quick ? '빨리 보기로 만든 통지표입니다. 돌봄 기록은 저장하지 않습니다.' : '';
  $('report-name').textContent = animal.name;
  $('report-end').textContent = st.phase === 'foster'
    ? `${st.day}일째에 임시 보호자에게 갔어요. 이틀 동안 돌볼 사람이 없었기 때문이고, 동물은 잘 지냅니다. 지금 집에 돌볼 시간이 있는지 알게 된 것도 이번 주의 답입니다.`
    : `7일을 채웠습니다. 돌봄 ${total}번 가운데 ${st.kept.length}번을 지켰습니다.`;
  const counted = TASKS.filter((task) => animal.rules.some((x) => x.task === task));
  const rest = TASKS.filter((task) => !counted.includes(task)).map((task) => `${animal.does[task]} ${s.actions.filter((a) => a[1] === task).length}번`);
  $('report-uncounted').textContent = rest.length ? `세지 않은 일: ${rest.join(', ')}. 얼마나 자주 해야 하는지 정한 자료를 찾지 못해, 한 횟수만 적습니다(한 시간에 한 번까지).` : '';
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
  // 남은 햇수에서 멈춰 고른 답. 약속표로 함께 간다
  const title = yearsPlan(animal, 9).title;
  $('report-later-title').textContent = `${title}에 고른 것`;
  $('report-later').replaceChildren(...(later.length ? later : [['멈춘 장면에서 고른 답이 없어요', '다시 보기로 고를 수 있어요']]).flatMap(([q, a]) => [el('dt', q), el('dd', a)]));
  $('years-again').textContent = `${title} 다시 보기`;
  $('years-again').onclick = () => { beginYears({ id, animal: s.animal, foster: st.phase === 'foster', day: st.day, real: !quick }); doneId = ''; $('device').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth', block: 'center' }); tick(); };
  /** 답을 쓰는 대로 저장한다. 결정을 누르면 약속표로 보인다. */
  const keep = (decision = promiseOf(id)?.decision ?? '') => {
    keepPromise({ id, animal: s.animal, made: Date.now(), quick: !!quick, decision, years: $('report-years').textContent, qa: asked.map((q, i) => [q, boxes[i].value.trim()]), later,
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
  if (old && JSON.stringify(old.later) !== JSON.stringify(later)) keep(); // 다시 보고 고친 답도 약속표를 따라간다
  if (quick || toReport) $('report').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' });
  toReport = false;
  beep(523, 784, 1047);
}
async function share(s, st, animal) {
  const text = [`${animal.name} 일주일 통지표${quick ? ' (빨리 보기)' : ''}`,
    st.phase === 'foster' ? `${st.day}일째에 임시 보호자에게 갔어요.` : `돌봄 ${st.kept.length + st.missed.length}번 가운데 ${st.kept.length}번을 지켰어요.`,
    $('report-years').textContent, ...yearsPicks(idOf(s)).map(([q, a]) => `${q} → ${a}`), '', '함께 정할 질문', ...questions(st, animal).map((q, i) => `${i + 1}. ${q}`), '', new URL(`${s.animal}/`, location.href).href].join('\n');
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
  const open = p.later.filter(([, a]) => a === WHO.at(-1)).length;
  if (open) out.push(el('span', `맡을 사람을 아직 모르는 장면 ${open}개를 함께 정하기`));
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
  p.later.forEach(([q, a]) => qa.append(el('dt', q), el('dd', a)));
  steps(p, note).forEach((x) => { const li = el('li', ''); li.append(x); next.append(li); });
  const text = [`가족 약속표: ${name}`, `우리의 결정: ${p.decision}`, p.result, p.years, '', ...p.qa.flatMap(([q, a]) => [q, `→ ${a || '아직 정하지 않았어요'}`]), ...p.later.flatMap(([q, a]) => [q, `→ ${a}`]), '', new URL(`${p.animal}/`, location.href).href].join('\n');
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
  else { choose(id); step(1); tried = ''; tick(); }
  (save ? $('today') : $('device')).scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' });
}

/* ---------- 그 밖의 단추 ---------- */
function refreshControls() {
  const real = save && !quick;
  $('quick').hidden = !!quick; $('quick-end').hidden = !quick; $('reset').hidden = !real;
  $('names').hidden = !!current();
}
document.querySelectorAll('[data-press]').forEach((b) => b.addEventListener('click', () => press(b.dataset.press)));
picks.forEach((b) => b.addEventListener('click', () => { choose(b.dataset.pet); tried = ''; messageUntil = 0; if (yrs?.peek) yrs = null; beep(660); tick(); $('device').scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' }); }));
$('quick').onclick = () => { if (save) pet = save.animal; start(true); $('device').scrollIntoView({ block: 'nearest' }); };
$('peek').onclick = () => { beginYears({ id: `peek${pet}`, animal: pet, foster: false, real: false, peek: true }); $('device').scrollIntoView({ block: 'nearest' }); tick(); };
function endQuick() { dropDrafts((p) => p.quick); quick = null; yrs = null; doneId = ''; reported = ''; lastDue = ''; messageUntil = 0; $('report').hidden = true; refreshControls(); tick(); }
$('quick-end').onclick = endQuick;
function clearSave(question) {
  if (!confirm(question)) return false;
  dropDrafts(() => true);
  save = null; yrs = null; doneId = ''; reported = ''; lastDue = ''; try { localStorage.removeItem(KEY); localStorage.removeItem(YEARS); } catch { /* 저장이 막힌 브라우저 */ }
  $('report').hidden = true; $('away').hidden = true; refreshControls(); tick();
  return true;
}
$('reset').onclick = () => clearSave('지금 기록을 지우고 처음부터 할까요?');
$('sound').onclick = () => { sound = !sound; $('sound').setAttribute('aria-pressed', sound); $('sound').textContent = sound ? '소리 끄기' : '소리 켜기'; beep(880); };
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { save = read(); reported = ''; if (yrs?.peek || (yrs && !quick)) yrs = null; doneId = ''; refreshControls(); tick(); } if (e.key === PROMISES) showPromises(); });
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
