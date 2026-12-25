import test from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, FIELDS, SOURCES } from '../src/animals.js';
import { PETS, rows } from '../src/sprites.js';
import { DAY, HOUR, WEEK, act, clock, isNight, newSave, parsePromises, parseSave, quickElapsed, slots, state } from '../src/game.js';

const KST = -540;
const at = (day, h, m = 0) => Date.UTC(2026, 11, 25 + day, h - 9, m); // 한국 시각
const cat = ANIMALS.cat.rules;
const fresh = (h = 8) => newSave('cat', at(0, h), KST);
const careAll = (save, rules) => { for (const s of slots(rules, save.start, save.tz)) save.actions.push([s.from, s.task]); };

test('창을 닫은 동안 지나간 돌봄은 빠뜨림, 지금 할 수 있는 돌봄은 할 일이 된다', () => {
  const s = fresh();
  assert.equal(act(s, cat, 'feed', at(0, 8)), true);
  const st = state(s, cat, at(1, 13)); // 다음 날 오후 1시에 다시 엶
  assert.deepEqual(st.missed.map((x) => [x.task, x.from]), [['clean', at(0, 12)], ['feed', at(0, 17)], ['play', at(0, 17)], ['feed', at(1, 7)]]);
  assert.deepEqual(st.due.map((x) => x.task), ['clean']);
  assert.equal(st.kept.length, 1);
});

test('모든 동물: 밤 10시부터 아침 7시까지는 할 일이 없다', () => {
  for (const [id, { rules }] of Object.entries(ANIMALS)) {
    const s = newSave(id, at(0, 8), KST);
    for (let d = 0; d < 7; d++) for (const h of [22, 23, 24, 27, 30.99]) {
      assert.equal(isNight(at(d, h), KST), true);
      assert.equal(slots(rules, s.start, KST).some((x) => x.from <= at(d, h) && at(d, h) < x.to), false, `${id} ${d}일 ${h}시`);
    }
  }
  assert.equal(isNight(at(0, 7), KST), false);
  assert.equal(isNight(at(0, 21, 59), KST), false);
});

test('밤 11시에 깨우면 첫 할 일은 다음 날 아침이고, 놓친 것으로 시작하지 않는다', () => {
  const s = fresh(23);
  assert.equal(slots(cat, s.start, KST)[0].from, at(1, 7));
  assert.deepEqual(state(s, cat, at(1, 6)).missed, []);
});

test('시작 직후 두 시간이 안 남은 돌봄은 세지 않는다', () => {
  const feeds = (h, m) => slots(cat, at(0, h, m), KST).filter((x) => x.task === 'feed');
  assert.equal(feeds(10, 0)[0].from, at(0, 10)); // 정오까지 두 시간
  assert.equal(feeds(10, 1)[0].from, at(0, 17));
});

test('7일 경계: 1밀리초 전에는 진행 중, 정각에는 끝', () => {
  const s = fresh(); careAll(s, cat);
  assert.equal(state(s, cat, s.start + WEEK - 1).phase, 'live');
  const end = state(s, cat, s.start + WEEK);
  assert.equal(end.phase, 'done');
  assert.equal(end.day, 7);
  assert.equal(end.missed.length, 0);
  assert.equal(end.kept.length, end.list.length);
  assert.deepEqual(state(s, cat, s.start + 30 * DAY), end); // 한참 뒤에 열어도 같은 통지표
});

test('모든 동물: 아무것도 안 하면 끝에서 지킴 + 빠뜨림이 일정 전체와 맞는다', () => {
  for (const [id, { rules }] of Object.entries(ANIMALS)) for (const h of [0, 6, 8, 13, 21, 23]) {
    const s = newSave(id, at(0, h), KST); careAll(s, rules);
    s.actions.push(...Array.from({ length: 14 }, (_, i) => [s.start + (i + 1) * 12 * HOUR - 1, 'check'])); // 들여다보기만 한 기록
    s.actions.sort((a, b) => a[0] - b[0]);
    const st = state(s, rules, s.start + WEEK);
    assert.equal(st.phase, 'done', `${id} ${h}시`);
    assert.equal(st.kept.length + st.missed.length, st.list.length);
    assert.ok(st.list.length > 5);
  }
});

test('이틀 넘게 돌봄이 없으면 임시 보호자, 딱 이틀까지는 진행 중', () => {
  const s = fresh();
  assert.equal(state(s, cat, s.start + 2 * DAY).phase, 'live');
  const st = state(s, cat, s.start + 2 * DAY + 1);
  assert.equal(st.phase, 'foster');
  assert.equal(st.stop, s.start + 2 * DAY);
  assert.equal(st.due.length, 0);
  assert.equal(state(s, cat, s.start + 20 * DAY).phase, 'foster');
});

test('시계를 뒤로 돌려도 시간이 되돌아가지 않고 낮밤은 실제와 맞는다', () => {
  const s = fresh(); s.seen = at(3, 12);
  assert.deepEqual(clock(s, at(3, 13)), { now: at(3, 13), offset: 0, frozen: false });
  const a = clock(s, at(3, 9)); // 3시간 뒤로
  assert.deepEqual(a, { now: at(3, 12), offset: 0, frozen: true });
  const b = clock(s, at(0, 9)); // 사흘 3시간 뒤로
  assert.equal(b.offset, 3 * DAY); assert.equal(b.now, at(3, 12));
  assert.equal(clock({ ...s, offset: b.offset }, at(0, 13)).now, at(3, 13)); // 따라잡으면 다시 흐름
  assert.deepEqual(clock({ ...s, offset: b.offset }, at(3, 14)), { now: at(3, 14), offset: 0, frozen: false }); // 잠깐 틀렸던 시계가 맞으면 건너뛰지 않음
});

test('여행으로 시간대가 바뀌어도 일정은 그대로다', () => {
  const s = JSON.parse(JSON.stringify(fresh()));
  assert.equal(slots(cat, s.start, s.tz).find((x) => x.from > s.start).from, at(0, 12));
});

test('할 때가 아니면 지킨 것으로 세지 않고, 연타해도 기록이 늘지 않는다', () => {
  const s = fresh();
  assert.equal(act(s, cat, 'feed', at(0, 8)), true);
  for (let i = 1; i < 50; i++) assert.equal(act(s, cat, 'feed', at(0, 8) + i * 1000), false);
  assert.equal(s.actions.length, 1);
});

test('저장 기록: 없음은 null, 성한 기록은 그대로, 망가진 기록은 예외', () => {
  const ids = Object.keys(ANIMALS), good = fresh(); act(good, cat, 'feed', at(0, 9));
  assert.equal(parseSave(null, ids), null);
  assert.deepEqual(parseSave(JSON.stringify(good), ids), good);
  const bad = ['', '{', 'null', '[]', '{}', '"x"', ...[{ v: 2 }, { animal: 'dragon' }, { animal: '__proto__' }, { start: null }, { start: '1' }, { seen: 0 }, { tz: 99999 }, { offset: -1 }, { actions: null }, { actions: [[1, 'feed']] }, { actions: [[good.start, 'eat']] }, { actions: ['feed'] }]
    .map((x) => JSON.stringify({ ...good, ...x }))];
  for (const raw of bad) assert.throws(() => parseSave(raw, ids), undefined, raw);
});

test('먼저 나온 판에서 저장한 기록이 그대로 이어진다', () => {
  // 2026-12-25 공개본(51616bc)이 남긴 모양 그대로
  const raw = `{"v":1,"animal":"cat","start":${at(0, 8)},"tz":-540,"seen":${at(1, 18)},"offset":0,"actions":[[${at(0, 8)},"feed"],[${at(1, 18)},"play"]]}`;
  const s = parseSave(raw, Object.keys(ANIMALS)); assert.equal(JSON.stringify(s), raw);
  const st = state(s, cat, at(2, 9)); assert.equal(st.phase, 'live'); assert.equal(st.day, 3); assert.equal(st.kept.length, 2);
});

test('가족 약속표: 성한 것만 읽고, 망가진 기록에서도 멈추지 않는다', () => {
  const ids = Object.keys(ANIMALS), good = { id: '1cat', animal: 'cat', made: 1, quick: false, decision: '더 생각하기', result: 'r', years: 'y', qa: [['q', 'a']] };
  assert.deepEqual(parsePromises(JSON.stringify([good, { ...good, decision: '' }]), ids).length, 2);
  for (const bad of [null, '', '{', 'null', '{}']) assert.deepEqual(parsePromises(bad, ids), []);
  for (const x of [null, 1, { ...good, animal: 'dragon' }, { ...good, decision: 'x' }, { ...good, qa: [['q']] }, { ...good, qa: 'x' }, { ...good, made: null }]) assert.deepEqual(parsePromises(JSON.stringify([x, good]), ids), [good]);
});

test('빨리 보기: 2분에 일주일, 뒤로 가지 않고, 돌봄마다 누를 시간이 있다', () => {
  assert.equal(quickElapsed(0), 0); assert.equal(quickElapsed(120), WEEK); assert.equal(quickElapsed(999), WEEK);
  let last = -1; const seconds = new Map(), start = at(0, 7), list = slots(ANIMALS.rabbit.rules, start, KST);
  for (let s = 0; s <= 120; s += 0.05) {
    const e = quickElapsed(s); assert.ok(e >= last); last = e;
    list.forEach((x, i) => { if (start + e >= x.from && start + e < x.to) seconds.set(i, (seconds.get(i) ?? 0) + 0.05); });
  }
  assert.equal(seconds.size, list.length);
  assert.ok(Math.min(...seconds.values()) > 4.5, `${Math.min(...seconds.values())}초`);
});

test('돌봄 자료: 적은 항목마다 출처가 있고, 게임에서 세는 일마다 근거 글이 있다', () => {
  for (const [id, a] of Object.entries(ANIMALS)) {
    for (const [k] of FIELDS) if (a[k]?.text) { assert.ok(a[k].src.length, `${id}.${k}`); a[k].src.forEach((s) => assert.match(SOURCES[s][1], /^https:/)); }
    for (const r of a.rules) assert.ok(a[r.task].text, `${id}.${r.task}`);
    assert.equal(!!a.years, !!a.life.text); assert.equal(!!a.won, !!a.cost.text);
    assert.ok(rows(PETS[id]).every((x) => x.length === 24), id);
  }
});
