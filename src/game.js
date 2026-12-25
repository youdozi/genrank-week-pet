// 게임 규칙. 화면과 저장소를 모르고, 시각은 모두 인자로 받는다.
export const HOUR = 36e5, DAY = 24 * HOUR, WEEK = 7 * DAY;
export const GONE = 2 * DAY; // 이만큼 아무 돌봄이 없으면 임시 보호자에게 간다
const GRACE = 2 * HOUR; // 시작이나 끝에 걸려 이보다 짧게 남은 돌봄은 세지 않는다
export const TASKS = ['feed', 'clean', 'play', 'check'];
export const DECISIONS = ['데려오기', '더 생각하기', '다른 동물 해보기'];

// tz는 시작할 때의 getTimezoneOffset() 값. 여행을 가도 동물의 하루는 바뀌지 않는다.
export const minuteOfDay = (t, tz) => ((((t - tz * 6e4) % DAY) + DAY) % DAY) / 6e4;
export const timeText = (t, tz) => {
  const m = Math.floor(minuteOfDay(t, tz)), h = Math.floor(m / 60);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m % 60).padStart(2, '0')}`;
};
export const isNight = (t, tz) => { const h = minuteOfDay(t, tz) / 60; return h >= 22 || h < 7; };

export const newSave = (animal, now, tz) => ({ v: 1, animal, start: now, tz, seen: now, offset: 0, actions: [] });

/** 저장 기록을 읽는다. 없으면 null, 망가졌으면 예외. */
export function parseSave(raw, ids) {
  if (raw == null) return null;
  const s = JSON.parse(raw);
  const num = Number.isFinite;
  const ok = s && s.v === 1 && ids.includes(s.animal) && num(s.start) && num(s.seen) && s.seen >= s.start &&
    num(s.tz) && Math.abs(s.tz) <= 900 && num(s.offset) && s.offset >= 0 && Array.isArray(s.actions) &&
    s.actions.every((a) => Array.isArray(a) && num(a[0]) && a[0] >= s.start && a[0] <= s.seen && TASKS.includes(a[1]));
  if (!ok) throw new Error('저장 기록의 모양이 맞지 않습니다');
  return s;
}

const text = (x) => typeof x === 'string';
const pairs = (list) => Array.isArray(list) && list.every((x) => Array.isArray(x) && x.length === 2 && x.every(text));

/** 가족 약속표를 읽는다. 성한 것만 남긴다. later(남은 햇수에 고른 답)는 나중에 생긴 칸이라, 없거나 망가졌으면 빈 것으로 본다. */
export function parsePromises(raw, ids) {
  let list; try { list = JSON.parse(raw); } catch { return []; }
  return Array.isArray(list) ? list.filter((p) => p && text(p.id) && ids.includes(p.animal) && Number.isFinite(p.made) && text(p.result) && text(p.years) &&
    ['', ...DECISIONS].includes(p.decision) && pairs(p.qa)).map((p) => ({ ...p, later: pairs(p.later) ? p.later : [] })) : [];
}

/** 「남은 햇수」를 어디까지 봤는지. 돌봄 기록과 따로 두고, 망가졌으면 없는 것으로 본다. */
export function parseYears(raw) {
  let y; try { y = JSON.parse(raw); } catch { return null; }
  return y && text(y.id) && Number.isInteger(y.kid) && y.kid >= KID[0] && y.kid <= KID[1] && pairs(y.picks) && typeof y.done === 'boolean' ? y : null;
}

/**
 * 시계가 뒤로 가도 게임 시간은 뒤로 가지 않는다. 하루 단위로 메워 낮과 밤은 실제와 맞추고,
 * 남은 하루 미만은 시계가 따라올 때까지 멈춘다. 시계가 다시 맞으면 메운 날은 버린다.
 */
export function clock(save, real) {
  if (real >= save.seen) return { now: real, offset: 0, frozen: false };
  const back = save.seen - (real + save.offset);
  if (back <= 0) return { now: real + save.offset, offset: save.offset, frozen: false };
  return { now: save.seen, offset: save.offset + Math.floor(back / DAY) * DAY, frozen: back > 6e4 };
}

/** 일주일 동안의 돌봄 일정. rule: {task, from, to, every?, first?} (시, 며칠마다, 첫날) */
export function slots(rules, start, tz) {
  const end = start + WEEK;
  const midnight = start - minuteOfDay(start, tz) * 6e4;
  const out = [];
  for (let d = 0; d <= 7; d++) {
    for (const { task, from, to, every = 1, first = 0 } of rules) {
      if (d < first || (d - first) % every) continue;
      const a = Math.max(start, midnight + d * DAY + from * HOUR);
      const b = Math.min(end, midnight + d * DAY + to * HOUR);
      if (b - a >= GRACE) out.push({ task, from: a, to: b });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

export function state(save, rules, now) {
  const end = save.start + WEEK;
  const times = [save.start, ...save.actions.map((a) => a[0]), Math.min(now, end)];
  const gap = times.findIndex((t, i) => i && t - times[i - 1] > GONE);
  const stop = gap > 0 ? times[gap - 1] + GONE : Math.min(now, end);
  const phase = gap > 0 ? 'foster' : now >= end ? 'done' : 'live';
  const list = slots(rules, save.start, save.tz).map((s) => ({
    ...s,
    status: save.actions.some(([t, task]) => task === s.task && t >= s.from && t < s.to) ? 'kept'
      : s.to <= stop ? 'missed' : s.from <= stop && phase === 'live' ? 'due' : 'later',
  }));
  return {
    phase, stop, end, list,
    day: Math.min(7, Math.floor((stop - save.start) / DAY) + 1),
    due: list.filter((s) => s.status === 'due'),
    kept: list.filter((s) => s.status === 'kept'),
    missed: list.filter((s) => s.status === 'missed'),
  };
}

/** 돌봄 한 번. 지금 할 때였으면 true. 할 때가 아니어도 들여다본 기록은 한 시간에 한 번 남긴다. */
export function act(save, rules, task, now) {
  const due = state(save, rules, now).due.some((s) => s.task === task);
  const last = save.actions.at(-1)?.[0] ?? -Infinity;
  if (due || now - last >= HOUR) save.actions.push([now, task]);
  save.seen = now;
  return due;
}

const QUICK_DAY = 120 / 7, NIGHT_SEC = 1.7;
/** 빨리 보기: 지난 초를 아침 7시부터 흐른 게임 시간으로 바꾼다. 일주일이 120초, 밤은 짧게. */
export function quickElapsed(sec) {
  const s = Math.min(120, Math.max(0, sec));
  const day = Math.min(6, Math.floor(s / QUICK_DAY)), rest = s - day * QUICK_DAY, light = QUICK_DAY - NIGHT_SEC;
  return s >= 120 ? WEEK : day * DAY + (rest < light ? (rest / light) * 15 * HOUR : 15 * HOUR + ((rest - light) / NIGHT_SEC) * 9 * HOUR);
}

/* ---------- 「남은 햇수」: 7일 뒤, 통지표 앞 ---------- */
export const KID = [4, 17]; // 고를 수 있는 아이 나이
export const WHO = ['아이', '어른', '아이와 어른이 번갈아', '아직 모르겠어요'];
const MOMENTS = {
  move: (name) => `이사하는 주예요. 짐을 싸고 푸는 동안 ${name} 돌봄은 누가 맡을까요?`,
  busy: (name, kid) => `${kid >= 20 ? `${kid}살이 된 아이가 일이나 공부로 바쁜 달이에요` : kid >= 13 ? `아이가 ${kid}살, 시험 기간이에요` : `아이가 ${kid}살, 학교 일로 바쁜 주예요`}. ${name} 돌봄은 누가 맡을까요?`,
  vet: (name) => `${name}를 병원에 데려가야 하는 날이에요. 누가 데려갈까요?`,
  away: (name) => `가족 여행으로 집을 비우는 주예요. ${name} 먹이는 누가 줄까요?`,
  gap: () => '이틀을 비우게 되는 날은 또 옵니다. 그때는 누가 맡을까요?',
};
const MOMENT_NAMES = { move: '이사하는 주', busy: '아이가 바쁜 때', vet: '병원 가는 날', away: '집을 비우는 주', gap: '이틀을 비우는 날' };
export const afterText = (at) => { const y = Math.floor(at + 1e-9), m = Math.round((at - y) * 12); return [y && `${y}년`, m && `${m}개월`].filter(Boolean).join(' '); };

/**
 * 흐를 해의 차례. 햇수는 돌봄 자료의 수명에서만 온다: 평균이나 가운데값이면 거기까지, 범위면 긴 쪽까지.
 * 수명 자료가 없는 동물(years가 null)은 햇수를 짓지 않고 첫 1년을 달마다 본다.
 * 멈추는 장면(stop)과 그 자리, 어린 때와 나이 든 때를 나누는 금은 게임이 정했다.
 * foster: 이번 주에 임시 보호자에게 갔으면 같은 햇수를 짧게 보고 한 번만 묻는다.
 */
export function yearsPlan(animal, kid, foster = false) {
  const y = animal.years, known = !!y, top = known ? y[1] : 1;
  const unit = !known ? 1 / 12 : top <= 3 ? 0.5 : 1, n = Math.max(1, Math.round(top / unit));
  const marks = foster ? [[0.5, 'gap']] : known ? [[0.3, 'move'], [0.6, 'busy'], [0.9, 'vet']] : [[1 / 3, 'away'], [2 / 3, 'busy']];
  const stops = new Map();
  for (const [share, key] of marks) { let i = Math.min(n - 1, Math.max(0, Math.round(n * share) - 1)); while (stops.has(i) && i < n - 1) i++; if (!stops.has(i)) stops.set(i, key); }
  const steps = Array.from({ length: n }, (_, i) => {
    const at = Math.round((i + 1) * unit * 12) / 12, age = kid + Math.floor(at + 1e-9), key = stops.get(i);
    return {
      at, kid: age, after: afterText(at),
      stage: !known ? 'grown' : at <= Math.max(unit, y[0] * 0.1) ? 'young' : at >= y[0] * 0.75 ? 'old' : 'grown',
      inRange: known && y[0] < y[1] && at >= y[0],
      ...(key ? { stop: { key, ask: MOMENTS[key](animal.name, age), name: `${afterText(at)} 뒤, ${MOMENT_NAMES[key]}` } } : {}),
    };
  });
  return { known, foster, steps, sec: foster ? 1.2 : Math.min(3, Math.max(1.8, 36 / n)), title: known ? `남은 ${Math.round(top)}년` : '첫 1년' };
}

/** 이 게임의 일주일 일정을 그대로 이어 가면 at년 동안 일마다 몇 번인지. 자료의 주기에서 왔지만 센 것은 게임이다. */
export function careCount(rules, at) {
  const out = {};
  for (const { task, every = 1 } of rules) out[task] = (out[task] ?? 0) + 365 / every;
  return Object.entries(out).map(([task, perYear]) => [task, Math.round(perYear * at)]);
}
