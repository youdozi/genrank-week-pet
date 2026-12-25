import test from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS } from '../src/animals.js';
import { DAY, HOUR, WEEK, isNight, newSave, state } from '../src/game.js';
import { careEvents, ics } from '../src/calendar.js';

const at = (day, h, m = 0) => Date.UTC(2026, 11, 25 + day, h - 9, m), KST = -540; // 한국 시각
const read = (text) => text.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1).map((e) => Object.fromEntries(e.split('\r\n').filter((x) => x.includes(':')).map((x) => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 1)]).reverse()));
const time = (x) => Date.parse(x.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'));

test('모든 동물과 시간대: 밤에 울리지 않고, 지난 돌봄이 없고, 남은 돌봄이 빠지지 않는다', () => {
  for (const [id, animal] of Object.entries(ANIMALS)) for (const tz of [KST, 0, 300, -330, 720]) for (const h of [0, 8, 13, 23]) {
    const s = newSave(id, at(0, h), tz); s.actions.push([s.start + DAY, 'check'], [s.start + 2 * DAY, 'check']);
    const now = s.start + 2.4 * DAY, list = read(ics(careEvents(s, animal, now), now, 'https://example.test/'));
    const starts = list.map((e) => time(e.DTSTART)), later = state(s, animal.rules, now).list.filter((x) => x.from > now);
    assert.ok(starts.every((t) => t > now && t < s.start + WEEK && !isNight(t, tz)), `${id} ${tz} ${h}시`);
    assert.deepEqual(new Set(starts), new Set(later.map((x) => x.from))); assert.equal(new Set(starts).size, starts.length); // 같은 때는 한 번만
    assert.equal(new Set(list.map((e) => e.UID)).size, list.length);
  }
});

test('고양이: 한국 오후 5시 돌봄 둘은 알림 하나, UTC 오전 8시로 적힌다', () => {
  const s = newSave('cat', at(0, 8), KST), list = careEvents(s, ANIMALS.cat, at(0, 8));
  assert.equal(list[0].at, at(0, 12)); assert.equal(list.length, 20); // 21번 가운데 지금 할 수 있는 첫 아침밥은 뺀다
  const e = read(ics([list[1]], at(0, 8), 'https://example.test/'))[0];
  assert.equal(e.DTSTART, '20261225T080000Z'); assert.equal(e.SUMMARY, '고양이: 밥 주기\\, 놀아 주기'); assert.match(e.DESCRIPTION, /밥 주기: 오후 10:00까지\\n놀아 주기/); assert.equal(e.TRIGGER, 'PT0M');
});

test('끝났거나 임시 보호자에게 갔으면 알림이 없고, 시계를 메운 날은 진짜 시각으로 되돌린다', () => {
  const s = newSave('cat', at(0, 8), KST);
  assert.deepEqual(careEvents(s, ANIMALS.cat, at(8, 8)), []); assert.deepEqual(careEvents(s, ANIMALS.cat, at(3, 8)), []);
  assert.equal(careEvents({ ...s, offset: 2 * DAY }, ANIMALS.cat, at(0, 8))[0].at, at(-2, 12));
});

test('달력 파일의 모양: 줄은 75바이트까지, CRLF, 글자가 깨지지 않는다', () => {
  const text = ics([{ uid: 'a', at: at(0, 12), title: '가'.repeat(80), text: 'a;b,c\\d\ne' }], at(0, 8), 'https://example.test/');
  for (const line of text.split('\r\n')) { assert.ok(Buffer.byteLength(line) <= 75, line); assert.ok(!/[\r\n\uFFFD]/.test(line)); }
  const [e] = read(text); assert.equal(e.SUMMARY, '가'.repeat(80)); assert.equal(e.DESCRIPTION.startsWith('a\\;b\\,c\\\\d\\ne'), true);
  assert.equal(time(e.DTEND) - time(e.DTSTART), HOUR / 2); assert.ok(text.endsWith('END:VCALENDAR\r\n'));
});
