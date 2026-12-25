// 실제 크롬으로 처음부터 통지표까지. 실행: PLAYWRIGHT=/경로/playwright-core node tests/browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build } from '../build.mjs';
import { ANIMALS } from '../src/animals.js';
import { slots } from '../src/game.js';
import { preview } from './preview.mjs';
const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT));
const shots = new URL('../docs/screens/', import.meta.url).pathname;
const dist = new URL('../dist', import.meta.url).pathname;
const PORT = 20000 + (process.pid * 3) % 39000; // 서버가 셋이라, 동시에 돌린 검사와 겹치지 않게 3씩 띈다
// 자료를 받지 못한 날의 화면들. 대조한 주의 자료(data/checked.json)로 만든다
const states = await mkdtemp(join(tmpdir(), 'week-pet-states-')), checked = JSON.parse(await readFile(new URL('../data/checked.json', import.meta.url), 'utf8'));
for (const [name, data, problem] of [['blank', null, 'nokey'], ['error', checked, 'error'], ['error-first', null, 'error'], ['empty', checked, 'empty'], ['empty-first', null, 'empty']]) await build({ out: join(states, name), data, checked: data, problem, site: 'http://localhost' });
// FAKE 가짜 응답, REAL npm run build가 만든 dist, STATES 자료가 없거나 받지 못한 화면
const servers = [[await preview(), PORT], [dist, PORT + 1], [states, PORT + 2]].map(([d, p]) => spawn(process.execPath, ['serve.mjs', d, p], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore' }));
await new Promise((r) => setTimeout(r, 500));
const FAKE = `http://localhost:${PORT}/`, REAL = `http://localhost:${PORT + 1}/`, STATES = `http://localhost:${PORT + 2}/`, BLANK = `${STATES}blank/`, KEY = 'week-pet:v1';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 860 } };
const base = { locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
const errors = [];
async function open(opts, url = REAL, before) {
  const context = await browser.newContext({ ...base, ...opts });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${url} ${e}`)); page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await before?.(page); await page.goto(url); return page;
}
const status = (p) => p.locator('#status').textContent();
const press = (p, name) => p.getByRole('button', { name, exact: true }).click();
const tap = (p, which) => p.locator(`[data-press=${which}]`).click();
/** 첫 화면에서 밥을 한 번 주고 일주일을 맡는다 */
const adopt = async (p) => { await press(p, '밥 주기'); await press(p, '일주일 맡기'); };
const phase = (p) => p.locator('body').getAttribute('data-phase');
const lit = (p) => p.evaluate(() => document.body.hasAttribute('data-due'));
/** 돌봄을 하나도 빠뜨리지 않은 기록. until까지만 돌본 것으로 할 수도 있다 */
const record = (animal, start, until = Infinity) => { const actions = slots(ANIMALS[animal].rules, +start, -540).filter((x) => x.from < until).map((x) => [x.from + 6e5, x.task]); return JSON.stringify({ v: 1, animal, start: +start, tz: -540, seen: actions.at(-1)?.[0] ?? +start, offset: 0, actions }); };
const seed = (raw) => (x) => x.addInitScript(([k, v]) => { if (!localStorage.getItem(k) && !sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, raw]);
/** 남은 햇수를 끝까지 본다. 멈출 때마다 answer번 바꾸고 정한다. 멈춰 있지 않은 동안 흐른 초를 돌려준다 */
async function years(p, answer = () => 0, each) {
  let sec = 0, stops = 0;
  while (await phase(p) === 'years') {
    if ((await p.locator('.buttons').innerText()).includes('정하기')) { await each?.(stops); for (let i = answer(stops); i > 0; i--) await tap(p, 'pick'); await tap(p, 'do'); stops++; }
    await p.clock.runFor(500); sec += 0.5; assert.ok(sec < 90, '남은 햇수가 끝나지 않음');
  }
  return { sec, stops };
}
const stored = (p) => p.evaluate((k) => localStorage.getItem(k), KEY);
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const at = (d, h, m = 0) => new Date(Date.UTC(2026, 11, 25 + d, h - 9, m));

const checks = {
  async '휴대폰: 빨리 보기 2분을 실제 시간으로 끝까지'() {
    const p = await open(PHONE);
    await p.screenshot({ path: shots + 'phone-1-start.png' }); await p.screenshot({ path: shots + 'phone-1-start-full.png', fullPage: true });
    assert.equal(await p.getByRole('button', { name: '소리 켜기' }).getAttribute('aria-pressed'), 'false');
    await adopt(p); // 실제 기록을 먼저 만든다
    const before = await stored(p); assert.ok(before);
    await p.getByRole('button', { name: /빨리 보기/ }).click();
    const t0 = Date.now(); let n = 0, late = '';
    while (await phase(p) === 'live') {
      if (/지금 할 일/.test(await status(p))) { await press(p, '하기'); n++; }
      if (n === 3 && !late) { late = 'x'; await p.screenshot({ path: shots + 'phone-2-quick.png' }); }
      if (/자고 있어요/.test(await status(p)) && late === 'x') { late = 'y'; await p.screenshot({ path: shots + 'phone-3-night.png' }); }
      await p.waitForTimeout(120); assert.ok(Date.now() - t0 < 135000, '2분 안에 끝나지 않음');
    }
    const sec = (Date.now() - t0) / 1000; assert.ok(sec > 112 && sec < 128, `${sec}초`);
    // 빨리 보기에서도 통지표 앞에 남은 햇수가 실제 시간으로 흐른다. 멈추는 장면에서 고르는 시간은 뺀다
    assert.equal(await phase(p), 'years'); assert.ok(await p.locator('#report').isHidden()); assert.match(await status(p), /36편 가운데 몇 년을 사는지 적은 답은 0편/);
    await p.screenshot({ path: shots + 'phone-11-years-card.png' });
    let run = 0, stops = 0, shot = 0;
    for (let last = Date.now(); await phase(p) === 'years'; last = Date.now()) {
      if ((await p.locator('.buttons').innerText()).includes('정하기')) { if (!stops) await p.screenshot({ path: shots + 'phone-12-years-stop.png' }); await press(p, '바꾸기'); await press(p, '정하기'); stops++; last = Date.now(); }
      if (/^9년 뒤/.test(await p.locator('#when').textContent()) && !shot++) await p.screenshot({ path: shots + 'phone-13-years-old.png' });
      await p.waitForTimeout(100); run += (Date.now() - last) / 1000; assert.ok(run < 70, '남은 11년이 끝나지 않음');
    }
    assert.ok(run > 38 && run < 52, `남은 11년 ${run}초`); assert.equal(stops, 3);
    assert.match(await p.locator('#report-end').textContent(), /7일을 채웠습니다/); assert.equal(await p.locator('#report-later dd').count(), 3);
    await p.locator('#report').screenshot({ path: shots + 'phone-4-report.png' });
    assert.equal(await stored(p), before, '빨리 보기가 실제 기록을 바꿈');
    await press(p, '빨리 보기 끝내기');
    assert.equal(await stored(p), before); assert.ok(await p.locator('#report').isHidden());
    return `일주일 ${sec.toFixed(0)}초, 남은 11년 ${run.toFixed(0)}초(멈춘 3번 빼고), 돌봄 ${n}번, 실제 기록 그대로`;
  },
  async '데스크톱: 실제 일주일을 날마다 다시 열어 통지표까지'() {
    const p = await open(DESK, REAL, (x) => x.clock.install({ time: at(0, 8) }));
    await p.screenshot({ path: shots + 'desktop-1-start.png' });
    await p.locator('[data-pet=cat]').click(); await adopt(p); // 아침 8시에 준 밥이 첫 돌봄으로 남는다
    let n = 0;
    for (let d = 0; d < 7; d++) for (const h of d === 0 ? [8, 18] : [9, 18]) {
      if (d === 3 && h === 9) continue; // 4일째 아침은 빼먹는다
      await p.goto('about:blank'); await p.clock.setSystemTime(at(d, h, 5)); await p.goto(REAL);
      if (d === 3) { assert.match(await p.locator('#away').innerText(), /23시간[^]*월요일 오전 7:00부터 오후 12:00까지, 밥 주기: 지나갔어요/); await p.screenshot({ path: shots + 'desktop-2-away.png' }); }
      for (let i = 0; i < 5; i++) { await p.clock.runFor(3000); if (!/지금 할 일/.test(await status(p))) break; await press(p, '하기'); n++; }
    }
    await p.clock.setSystemTime(at(7, 7, 59)); await p.reload(); assert.equal(await phase(p), 'live');
    await p.clock.setSystemTime(at(7, 8, 1)); await p.reload(); assert.equal(await phase(p), 'years'); assert.ok(await p.locator('#report').isHidden());
    await press(p, '건너뛰기'); assert.equal(await phase(p), 'done');
    const end = await p.locator('#report-end').textContent(), rows = await p.locator('#report-rows').innerText();
    await p.screenshot({ path: shots + 'desktop-3-report.png', fullPage: true });
    await p.locator('#age').selectOption('10'); assert.match(await p.locator('#report-years').textContent(), /그때 24살/);
    assert.match(rows, /밥 주기\s+13번\s+1번/, rows);
    return `${n}번 누름. ${end}`;
  },
  async '키보드만으로 시작하고, 때가 아닌 일과 밤을 알려 준다'() {
    const p = await open(DESK, REAL, (x) => x.clock.install({ time: at(0, 19) }));
    for (let i = 0; i < 20 && await p.evaluate(() => document.activeElement?.dataset?.press) !== 'do'; i++) await p.keyboard.press('Tab');
    await p.keyboard.press('Enter'); assert.equal(await phase(p), 'fed'); assert.equal(await stored(p), null); // 밥을 줘 보는 것만으로는 기록이 생기지 않는다
    await p.keyboard.press('Enter'); assert.match(await stored(p), /"actions":\[\[\d+,"feed"\]\]/); // 저녁 밥때라 방금 준 밥이 첫 돌봄
    await p.clock.runFor(5000); assert.match(await status(p), /지금 할 일/);
    for (let i = 0; i < 4; i++) await p.keyboard.press('Space'); assert.match(await status(p), /지금은 괜찮아요/);
    await p.clock.setSystemTime(at(0, 23)); await p.clock.runFor(5000); assert.match(await status(p), /자고 있어요|밤에 혼자/);
  },
  async '망가진 기록과 뒤로 간 시계'() {
    const p = await open(PHONE); await p.evaluate((k) => localStorage.setItem(k, '{"v":1,"animal":'), KEY); await p.reload();
    assert.match(await p.locator('#notice').textContent(), /읽을 수 없어/); assert.equal(await p.evaluate((k) => localStorage.getItem(k + ':broken'), KEY), '{"v":1,"animal":');
    await adopt(p); assert.ok(await stored(p));
    await p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.seen += 5 * 36e5; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    const q = await p.context().newPage(); await q.goto(REAL); await q.waitForTimeout(300); assert.match(await status(q), /시계가 뒤로/);
  },
  async '저장이 막힌 브라우저에서도 할 수 있고 알려 준다'() {
    const p = await open(PHONE, REAL, (x) => x.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } })));
    assert.match(await p.locator('#notice').textContent(), /저장을 막고/); await adopt(p);
    assert.equal(await phase(p), 'live'); await press(p, '고르기'); await press(p, '하기');
    assert.equal(await phase(p), 'live');
  },
  async '저장 공간이 가득 차도 옛 기록이 지금 기록을 덮지 않는다'() {
    const p = await open(PHONE, REAL, (x) => x.clock.install({ time: at(0, 8) })); await adopt(p); const old = await stored(p);
    await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await press(p, '하기'); assert.match(await p.locator('#notice').textContent(), /저장을 막고/); assert.equal(await stored(p), old);
    for (let i = 0; i < 3; i++) await press(p, '하기'); assert.match(await status(p), /지금은 괜찮아요/);
  },
  async '이틀 넘게 비우면 임시 보호자'() {
    const p = await open(PHONE, REAL, (x) => x.clock.install({ time: at(0, 8) })); await adopt(p);
    await p.clock.setSystemTime(at(2, 9, 30)); await p.reload(); assert.equal(await phase(p), 'years'); assert.ok(await p.locator('#report').isHidden());
    // 임시 보호자에게 갔으면 함께 늙는 그림 없이 같은 햇수를 짧게 보고, 한 번만 묻는다
    await p.clock.runFor(4000); assert.match(await status(p), /3일째에 임시 보호자에게 갔어요. 함께였다면/);
    const seen = await years(p, () => 1, async () => { assert.match(await status(p), /이틀을 비우게 되는 날은 또 옵니다/); await p.screenshot({ path: shots + 'phone-5-foster-years.png' }); });
    assert.equal(seen.stops, 1); assert.ok(seen.sec < 25, `${seen.sec}초`); assert.match(await status(p), /임시 보호자/);
    assert.match(await p.locator('#report-later').innerText(), /이틀을 비우는 날[^]*어른/);
    await p.screenshot({ path: shots + 'phone-5-foster.png' }); await p.locator('#report').screenshot({ path: shots + 'phone-5-foster-report.png' });
  },
  async '진행 중이면 며칠째, 할 일, 다음 시각이 먼저 나오고 예전 기록이 이어지고 달력 파일을 받는다'() {
    const raw = `{"v":1,"animal":"cat","start":${+at(0, 8)},"tz":-540,"seen":${+at(1, 18)},"offset":0,"actions":[[${+at(0, 8)},"feed"],[${+at(1, 18)},"play"]]}`;
    const p = await open(PHONE, REAL, async (x) => { await x.clock.install({ time: at(2, 18, 20) }); await x.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, raw]); });
    const box = p.locator('#today'); assert.match(await box.innerText(), /고양이, 3일째[^]*지금 할 일[^]*밥 주기[^]*오후 10:00까지[^]*지나갔어요/);
    assert.ok((await box.boundingBox()).y < 100); assert.ok(await p.locator('.card-top .intro').isHidden()); assert.ok(await p.locator('.stat').isHidden());
    assert.deepEqual(JSON.parse(await stored(p)).actions, JSON.parse(raw).actions);
    await p.screenshot({ path: shots + 'phone-9-today.png' });
    // 할 일이 가장 많은 때에도 달력 단추와 하기 단추가 한 화면에 있고, 달력을 누른 뒤에도 그대로다
    const calendar = p.locator('#today #calendar'), fits = async (tall) => { const c = await calendar.boundingBox(), d = await p.locator('[data-press=do]').boundingBox(); assert.ok(c.y >= 0 && c.height >= 44 && d.y + d.height <= tall, `높이 ${tall}: 달력 ${c.y}, 하기 ${d.y + d.height}`); };
    for (const [width, height] of [[360, 740], [390, 844]]) { await p.setViewportSize({ width, height }); await fits(height); await calendar.click(); assert.match(await p.locator('#calendar-note').innerText(), /받은 파일을 열어/); await fits(height); }
    assert.match(await p.locator('#away').innerText(), /지나갔어요/);
    for (let i = 0; i < 3; i++) { await press(p, '하기'); await p.clock.runFor(3000); }
    assert.doesNotMatch(await p.locator('#away').innerText(), /지금/); // 마친 일이 할 일로 남지 않는다
    assert.match(await box.innerText(), /다음 돌봄[^]*내일 오전 7:00[^]*밥 주기/);
    const [file] = await Promise.all([p.waitForEvent('download'), calendar.click()]);
    const text = await readFile(await file.path(), 'utf8'); assert.equal(file.suggestedFilename(), '고양이 돌봄 알림.ics');
    assert.equal(text.match(/BEGIN:VEVENT/g).length, Number((await calendar.textContent()).match(/\d+/)[0])); assert.match(text, /DTSTART:20261227T220000Z/);
    await p.locator('#quick').click(); assert.ok(await box.isHidden()); // 빨리 보기에서는 진짜 기록을 섞어 보이지 않는다
  },
  async '통지표에서 답하고 정하면 가족 약속표가 남고, 결정마다 이어진다'() {
    const p = await open(PHONE, REAL, (x) => x.clock.install({ time: at(0, 8) })), sent = [];
    p.on('request', (r) => sent.push(r.url() + (r.postData() ?? ''))); p.on('dialog', (d) => d.accept());
    await adopt(p); await p.clock.setSystemTime(at(2, 9, 30)); await p.reload(); assert.equal(await p.locator('#today .go').count(), 0);
    await press(p, '건너뛰기'); await p.locator('#today .go').click(); await p.locator('#report textarea').first().fill('지우가 <b>아침</b>에'); await p.reload();
    assert.equal(await p.locator('#report textarea').first().inputValue(), '지우가 <b>아침</b>에'); assert.ok(await p.locator('#promises').isHidden()); // 정하기 전 답도 남는다
    const card = p.locator('.promise'), decide = (name) => p.locator(`[data-decide="${name}"]`).click();
    await decide('데려오기'); assert.match(await card.innerText(), /데려오기[^]*지우가 <b>아침<\/b>에[^]*답이 빈 질문 2개[^]*돌봄 자료 다시 읽기[^]*입양 정보/);
    await decide('더 생각하기'); assert.equal(await card.count(), 1); const [file] = await Promise.all([p.waitForEvent('download'), card.getByRole('button', { name: /일주일 뒤/ }).click()]);
    assert.match(await readFile(await file.path(), 'utf8'), /DTSTART:20270103T100000Z/);
    await p.locator('#report textarea').nth(1).fill('비 오면 아빠가 나가요'); await p.locator('#report textarea').first().fill('아침은 지우, 저녁은 엄마'); assert.match(await card.innerText(), /아침은 지우[^]*비 오면[^]*답이 빈 질문 1개/); // 정한 뒤 고친 답도 따라온다
    await card.screenshot({ path: shots + 'phone-10-promise.png' });
    await p.evaluate(() => { window.print = () => { window.printed = document.body.className; }; }); await p.emulateMedia({ media: 'print' }); await card.getByRole('button', { name: '인쇄' }).click();
    assert.equal(await p.evaluate(() => window.printed), 'home print-one'); assert.ok(await card.isVisible()); assert.ok(await p.locator('#device').isHidden()); assert.ok(await p.locator('#report').isHidden());
    await p.evaluate(() => dispatchEvent(new Event('afterprint'))); await p.emulateMedia({ media: 'screen' }); assert.ok(await p.locator('#report').isVisible());
    await decide('다른 동물 해보기'); await card.getByRole('button', { name: '다른 동물 고르러 가기' }).click();
    assert.equal(await phase(p), 'try'); assert.equal(await p.locator('[data-pet=dog]').getAttribute('aria-pressed'), 'false'); assert.equal(await stored(p), null); assert.match(await status(p), /배고파요/);
    await p.reload(); assert.match(await card.innerText(), /다른 동물 해보기[^]*비 오면/); // 기록을 지워도 약속표는 남는다
    assert.ok(!sent.some((x) => /지우|비 오면|%EC/.test(x)), '가족의 답이 밖으로 나감');
    await card.getByRole('button', { name: '지우기' }).click(); assert.equal(await card.count(), 0);
  },
  async '첫 화면: 배고픈 동물과 노란 밥 주기가 먼저 보이고, 한 번 누르면 먹은 뒤 일주일 맡을지 묻는다'() {
    const p = await open(PHONE), box = (sel) => p.locator(sel).boundingBox();
    assert.equal(await phase(p), 'try'); assert.ok(await lit(p)); assert.match(await status(p), /개가 배고파요. 노란 ‘밥 주기’를/);
    assert.deepEqual((await p.locator('.buttons').innerText()).split('\n'), ['다른 동물', '밥 주기', '그만']);
    const feed = await box('[data-press=do]'), device = await box('#device'), stat = await box('.stat');
    assert.ok(feed.y + feed.height <= 844, '밥 주기가 첫 화면 밖에 있음'); assert.ok(stat.y > device.y + device.height, '통계 글이 게임기 위에 있음');
    assert.equal(await p.locator('[data-press=do] i').evaluate((x) => getComputedStyle(x).backgroundColor), 'rgb(245, 197, 24)');
    await press(p, '밥 주기'); assert.equal(await phase(p), 'fed'); assert.match(await status(p), /그릇을 끝까지 핥았어요/); assert.equal(await stored(p), null);
    await p.waitForTimeout(2600); assert.match(await status(p), /일주일 맡아 볼까요/); assert.deepEqual((await p.locator('.buttons').innerText()).split('\n'), ['다른 동물', '일주일 맡기', '그만']);
    await p.screenshot({ path: shots + 'phone-1-fed.png' });
    await press(p, '다른 동물'); assert.equal(await phase(p), 'try'); assert.match(await status(p), /고양이가 배고파요/); assert.equal(await p.locator('[data-pet=cat]').getAttribute('aria-pressed'), 'true');
    await press(p, '밥 주기'); await press(p, '일주일 맡기'); assert.equal(await phase(p), 'live'); assert.match(await stored(p), /"animal":"cat"/);
    assert.ok((await box('#today')).y < 100); // 맡은 뒤에는 오늘 할 돌봄이 먼저
  },
  async '남은 11년: 7일 뒤 통지표 앞에 흐르고, 멈춰 고른 답이 통지표와 약속표로 간다'() {
    const p = await open(PHONE, REAL, async (x) => { await x.clock.install({ time: at(8, 9) }); await seed(record('dog', at(0, 8)))(x); });
    assert.equal(await phase(p), 'years'); assert.ok(await p.locator('#report').isHidden()); assert.equal(await p.locator('#when').textContent(), '남은 11년');
    assert.match(await status(p), /AI의 강아지 추천 답 36편 가운데 몇 년을 사는지 적은 답은 0편/);
    const note = p.locator('#years-note'); assert.match(await note.innerText(), /출처: GenRank\.com, 2026년 12월 20일 주[^]*수명 자료: 평균 11\.2년[^]*게임이 정하거나 센/);
    assert.equal(await note.locator('a').first().getAttribute('href'), 'https://www.genrank.com/ko-kr/c/animals-dogs'); assert.match(await note.locator('a').nth(1).getAttribute('href'), /doi\.org/);
    await press(p, '아이 나이'); assert.equal(await p.locator('#picked').textContent(), '아이 나이 10살'); await p.clock.runFor(1000); assert.match(await status(p), /자료의 수명은 평균 11\.2년/);
    const whens = new Set(), asks = [];
    const seen = await years(p, (i) => [0, 1, 3][i], async () => { asks.push(await status(p)); whens.add(await p.locator('#when').textContent()); });
    // 한 해가 약 3초, 모두 40초 안팎. 누가 맡을지 고르는 동안은 멈춰 있다
    assert.ok(seen.sec > 36 && seen.sec < 48, `${seen.sec}초`); assert.equal(seen.stops, 3);
    assert.deepEqual([...whens], ['3년 뒤, 아이 13살', '7년 뒤, 아이 17살', '10년 뒤, 아이 20살']); assert.match(asks.join('\n'), /이사하는 주[^]*시험 기간[^]*병원에 데려가야/);
    assert.equal(await phase(p), 'done'); assert.ok(await p.locator('#report').isVisible()); assert.equal(await p.locator('#age').inputValue(), '10');
    assert.match(await p.locator('#report-years').textContent(), /그때 21살/);
    assert.match(await p.locator('#report-later').innerText(), /3년 뒤, 이사하는 주 \(아이 13살\)\s+13살 아이\s+7년 뒤, 아이가 바쁜 때 \(아이 17살\)\s+어른\s+10년 뒤, 병원 가는 날 \(아이 20살\)\s+아직 모르겠어요/);
    await p.locator('[data-decide="데려오기"]').click(); const card = p.locator('.promise');
    assert.match(await card.innerText(), /데려오기[^]*이사하는 주 \(아이 13살\)\s+13살 아이[^]*병원 가는 날[^]*아직 모르겠어요[^]*맡을 사람을 아직 모르는 장면 1개/);
    await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: shots + 'phone-14-years-promise.png' });
    await p.reload(); assert.equal(await phase(p), 'done'); assert.match(await card.innerText(), /아직 모르겠어요/); assert.match(await p.locator('#report-later').innerText(), /13살 아이/); // 다시 열어도 남아 있다
    // 다시 보며 고친 답이 약속표를 따라간다. 건너뛰어도 그때까지 고른 답은 남는다
    await p.getByRole('button', { name: '남은 11년 다시 보기' }).click(); assert.equal(await phase(p), 'years'); assert.ok(await p.locator('#report').isHidden());
    await press(p, '시작'); while (!(await p.locator('.buttons').innerText()).includes('정하기')) await press(p, '다음');
    await press(p, '바꾸기'); await press(p, '바꾸기'); await press(p, '정하기'); await press(p, '건너뛰기');
    assert.equal(await phase(p), 'done'); assert.match(await card.innerText(), /이사하는 주 \(아이 13살\)\s+아이와 어른이 번갈아/); assert.doesNotMatch(await card.innerText(), /병원 가는 날/);
  },
  async '남은 햇수: 움직임 줄이기에서는 그림이 가만히 있고, 멈춤과 건너뛰기가 된다'() {
    const p = await open({ ...PHONE, reducedMotion: 'reduce' }, REAL, async (x) => { await x.clock.install({ time: at(8, 9) }); await seed(record('cat', at(0, 8)))(x); });
    const picture = () => p.locator('#lcd').evaluate((c) => c.toDataURL()), frames = async () => { const all = new Set(); for (let i = 0; i < 4; i++) { all.add(await picture()); await p.clock.runFor(250); } return all.size; };
    await press(p, '시작'); await press(p, '다음'); assert.equal(await p.locator('#when').textContent(), '2년 뒤, 아이 11살'); assert.equal(await frames(), 1, '움직임 줄이기인데 그림이 움직임');
    await p.emulateMedia({ reducedMotion: 'no-preference' }); assert.ok(await frames() > 1, '그림이 움직이지 않음');
    await press(p, '멈춤'); const when = await p.locator('#when').textContent(); assert.equal(await frames(), 1); await p.clock.runFor(8000); assert.equal(await p.locator('#when').textContent(), when); // 멈추면 해도 넘어가지 않는다
    await press(p, '이어서'); await p.clock.runFor(3000); assert.notEqual(await p.locator('#when').textContent(), when);
    await press(p, '건너뛰기'); assert.equal(await phase(p), 'done'); assert.ok(await p.locator('#report').isVisible());
    assert.match(await p.locator('#report-later').innerText(), /고른 답이 없어요/);
  },
  async '수명 자료가 없는 구피는 햇수를 짓지 않고 첫 1년만 보고, 맡기 전에 먼저 볼 수도 있다'() {
    const p = await open(PHONE, `${REAL}?pet=guppy`, (x) => x.clock.install({ time: at(0, 9) }));
    await p.getByRole('button', { name: '첫 1년 먼저 보기' }).click(); assert.equal(await phase(p), 'years'); assert.equal(await stored(p), null);
    await p.clock.runFor(4000); assert.match(await status(p), /구피가 몇 년을 사는지는 믿을 자료를 찾지 못했어요. 지어내지 않고 첫 1년만/);
    assert.match(await p.locator('#years-note').innerText(), /관상어 처음 키울 때[^]*6편 중 햇수를 적은 답 0편[^]*수명은 믿을 자료를 찾지 못해 햇수를 적지 않았습니다/);
    const whens = new Set(), seen = await years(p, () => 0, async () => { whens.add(await p.locator('#when').textContent()); });
    assert.deepEqual([...whens], ['4개월 뒤, 아이 9살', '8개월 뒤, 아이 9살']); assert.equal(seen.stops, 2);
    assert.equal(await phase(p), 'try'); assert.match(await status(p), /일주일을 맡으면 통지표와 가족 약속표까지/); assert.ok(await p.locator('#report').isHidden());
    // 끝 화면: 1년에서 멈추고 수의사에게 묻게 한다
    await p.getByRole('button', { name: '첫 1년 먼저 보기' }).click(); await press(p, '시작'); for (let i = 0; i < 14 && !(await p.locator('.buttons').innerText()).includes('처음으로'); i++) await press(p, (await p.locator('.buttons').innerText()).includes('정하기') ? '정하기' : '다음');
    assert.equal(await p.locator('#when').textContent(), '1년 뒤, 아이 10살'); assert.match(await status(p), /여기부터는 수명 자료를 찾지 못했어요. 데려오기 전에 수의사에게/);
    await p.screenshot({ path: shots + 'phone-15-guppy-year.png' });
    // 다른 동물은 자기 수명 자료만큼 흐른다
    for (const [id, title] of [['dog', '남은 11년'], ['cat', '남은 14년'], ['cockatiel', '남은 20년'], ['budgie', '남은 10년']]) { await p.goto(`${REAL}?pet=${id}`); assert.equal(await p.locator('#peek').textContent(), `${title} 먼저 보기`); }
  },
  async '자료를 받지 못한 날, 빈 결과, 게임을 불러오지 못한 때를 화면에 적는다'() {
    const p = await open(PHONE, `${STATES}error/`), said = async (dir) => { await p.goto(STATES + dir); return p.locator('#data-state').innerText(); };
    assert.match(await p.locator('#data-state').innerText(), /새 측정을 읽지 못해 2026년 12월 20일 주 자료를 보여 줍니다/); assert.match(await p.locator('.stat').innerText(), /2026년 12월 20일 주 측정/);
    const state = await p.locator('#data-state').boundingBox(), names = await p.locator('#names').boundingBox(); assert.ok(state.y < names.y); // 숫자보다 먼저 읽힌다
    await p.locator('#data-state').scrollIntoViewIfNeeded(); await p.screenshot({ path: shots + 'state-1-error-last-week.png' });
    assert.match(await said('error-first/'), /GenRank\.com 자료를 읽지 못했습니다/); await p.screenshot({ path: shots + 'state-2-error-no-data.png', fullPage: true });
    assert.match(await said('empty/'), /새 측정에 이 동물들이 없어 2026년 12월 20일 주 자료를 보여 줍니다/);
    assert.match(await said('empty-first/'), /이번 주 AI 답에서 우리가 돌봄 자료를 확인한 동물을 찾지 못했습니다/); await p.screenshot({ path: shots + 'state-3-empty.png' });
    await p.goto(`${STATES}error/hamster/`); assert.match(await p.locator('main').innerText(), /새 측정을 읽지 못해[^]*햄스터 이야기가 없어 게임에서 고를 수 없습니다/); // 동물 페이지에도
    // 게임 파일을 받지 못하면 단추가 먹지 않는 까닭을 게임기 화면에 적는다
    const q = await open(PHONE, REAL, (x) => x.route('**/game.js', (r) => r.abort()));
    await q.waitForFunction(() => /불러오지 못했습니다/.test(document.getElementById('status').textContent)); await q.screenshot({ path: shots + 'state-4-game-not-loaded.png' });
    errors.splice(0, errors.length, ...errors.filter((e) => !/game\.js|ERR_FAILED/.test(e)));
    // 받는 동안에는 켜는 중이라고 적혀 있다
    const slow = await (await browser.newContext({ ...base, ...PHONE })).newPage(); await slow.route('**/app.js', (r) => setTimeout(() => r.continue(), 1500));
    await slow.goto(REAL, { waitUntil: 'commit' }); await slow.waitForSelector('#status'); assert.match(await status(slow), /게임기를 켜는 중이에요/); await slow.screenshot({ path: shots + 'state-5-game-loading.png' }); await slow.waitForFunction(() => /배고파요/.test(document.getElementById('status').textContent));
  },
  async '숫자마다 그 자료가 나온 GenRank 카테고리나 질문 페이지로 이어진다'() {
    const p = await open(PHONE), hrefs = (sel) => p.locator(sel).evaluateAll((all) => all.map((a) => a.getAttribute('href')));
    const G = 'https://www.genrank.com/ko-kr/';
    assert.deepEqual(await hrefs('.picks li > a'), ['c/animals-dogs', 'c/animals-cats', 'q/pets-best-general-2', 'q/pets-best-general-2', 'q/pets-best-general'].map((x) => G + x));
    const each = await hrefs('.each tbody a'); assert.equal(each.length, 12); assert.equal(new Set(each).size, 12); assert.ok(each.every((x) => x.startsWith(G + 'q/')));
    // 질문 하나씩 센 값을 더하면 위 표와 첫 화면의 숫자가 된다
    const sum = await p.locator('.each tbody tr').evaluateAll((rows) => [1, 2, 3].map((i) => rows.reduce((n, r) => n + Number(r.children[i].textContent), 0)));
    assert.deepEqual(sum, [72, 3, 0]);
    assert.equal(await p.locator('.count').getAttribute('href'), '#finding');
    for (const [id, path] of [['dog', 'c/animals-dogs'], ['guppy', 'q/pets-best-general']]) assert.equal(await p.locator(`[data-said=${id}] a`).first().getAttribute('href'), G + path);
    await p.goto(REAL + 'dog/'); const dog = await hrefs('main a[href*="genrank.com"]');
    for (const x of ['c/animals-dogs', 'q/dog-breeds-easiest-train-ko', `e/${encodeURIComponent('푸들')}`]) assert.ok(dog.includes(G + x), `${x} 없음: ${dog}`);
    return `질문 ${each.length}개, 고를 동물 5종`;
  },
  async '개를 돌보면 빗질을 겪고, 통지표에 한 횟수와 AI 답 6편의 말이 나온다'() {
    const p = await open(PHONE, REAL, (x) => x.clock.install({ time: at(0, 8) })); await adopt(p); await p.clock.runFor(5000);
    assert.match(await status(p), /다음: 오후 1:00 산책과 놀이\. 빗질은 언제든 할 수 있어요/);
    for (let i = 0; i < 3; i++) await press(p, '고르기'); assert.equal(await p.locator('#picked').textContent(), '빗질과 몸 살피기');
    await press(p, '하기'); assert.match(await status(p), /빗에 털이 한 움큼 묻어 나왔어요\. 정기적으로 빗겨 빠진 털을 걷어 내고/); await p.screenshot({ path: shots + 'phone-16-brush.png' });
    for (const h of [10, 12]) { await p.clock.setSystemTime(at(0, h)); await press(p, '하기'); } // 때가 정해지지 않은 일은 한 시간에 한 번까지 적힌다. 밥 준 직후의 첫 빗질은 적히지 않았다
    await p.clock.setSystemTime(at(2, 13)); await p.reload(); await press(p, '건너뛰기');
    assert.match(await p.locator('#report-uncounted').textContent(), /세지 않은 일: 빗질과 몸 살피기 2번\. 얼마나 자주 해야 하는지 정한 자료를 찾지 못해/);
    const box = p.locator('#report [data-said=dog]').nth(1); assert.match(await box.innerText(), /털 잘 안 빠지는 강아지 품종 추천해 줘’의 답 6편은 모두 푸들을 꼽았고, 6편 모두 빗질이나 미용이[^]*털이 계속 자라는 개의 이야기[^]*출처: GenRank\.com, 2026년 12월 20일 주/);
    assert.equal(await box.locator('a').first().getAttribute('href'), 'https://www.genrank.com/ko-kr/q/dogs-best-general'); await box.screenshot({ path: shots + 'phone-17-brush-report.png' });
    const found = p.locator('#hair + p'); assert.match(await found.innerText(), /답 36편 가운데 34편에 푸들이 나옵니다/); assert.equal(await found.locator('a').getAttribute('href'), 'https://www.genrank.com/ko-kr/q/dogs-best-general');
    // 고양이 통지표에는 개의 발견이 나오지 않는다
    const q = await open(PHONE, REAL, async (x) => { await x.clock.install({ time: at(8, 9) }); await seed(record('cat', at(0, 8)))(x); }); await press(q, '건너뛰기');
    assert.equal(await q.locator('#report [data-said=dog]:visible').count(), 0); assert.match(await q.locator('#report-uncounted').textContent(), /몸 살피기 0번/);
  },
  async '폭 320, 360, 390, 430과 데스크톱: 첫 화면, 남은 11년, 약속표를 찍고 단추와 글이 넘치지 않는지 본다'() {
    const out = [];
    for (const [width, height] of [[320, 568], [360, 740], [390, 844], [430, 932], [1280, 860]]) {
      const phone = width < 900, name = (n) => `${shots}w${width}-${n}.png`;
      const p = await open({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone }, REAL, (x) => x.clock.install({ time: at(8, 9) }));
      const fits = async (tag) => {
        assert.equal(await wide(p), 0, `${width} ${tag}: 옆으로 넘침`);
        const b = await p.locator('[data-press=do]').boundingBox(), spans = await p.locator('.buttons span').evaluateAll((all) => all.map((x) => [x.scrollWidth <= x.clientWidth + 1, x.getBoundingClientRect().height]));
        assert.ok(b.y >= 0 && b.y + b.height <= height, `${width} ${tag}: 가운데 단추가 화면 밖 (${Math.round(b.y + b.height)} > ${height})`);
        assert.ok(spans.every(([ok, h]) => ok && h < 30), `${width} ${tag}: 단추 글자가 넘치거나 두 줄`);
        const lines = await p.locator('#status').evaluate((x) => { const r = document.createRange(); r.selectNodeContents(x); return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size; });
        assert.ok(lines <= 3, `${width} ${tag}: 게임기 글이 ${lines}줄`); out.push(`${width} ${tag} ${lines}줄`);
      };
      await fits('first'); await p.screenshot({ path: name('1-first') });
      await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, record('dog', at(0, 8))]); await p.reload();
      const until = async (re) => { for (let i = 0; i < 30 && !re.test(await p.locator('#when').textContent()); i++) await tap(p, 'do'); };
      await until(/^3년 뒤/); await p.evaluate(() => scrollTo(0, 0)); assert.match(await status(p), /이사하는 주/); await fits('years-stop'); await p.screenshot({ path: name('2-years-stop') });
      await until(/^9년 뒤/); await p.clock.runFor(1000); await fits('years-old'); await p.screenshot({ path: name('3-years-old') });
      await press(p, '건너뛰기'); await p.locator('#report textarea').first().fill('아침은 아이, 저녁은 어른'); await p.locator('[data-decide="데려오기"]').click();
      assert.equal(await wide(p), 0); await p.locator('#report').screenshot({ path: name('4-report') }); await p.locator('.promise').screenshot({ path: name('5-promise') });
      await p.context().close();
    }
    return out.join(', ');
  },
  async '새 측정 확인이 느리거나 실패하면 알린다'() {
    const p = await open(PHONE, FAKE, async (x) => { await x.route('**/week.json', (r) => setTimeout(() => r.fulfill({ status: 500 }), 5500)); });
    await p.waitForTimeout(4600); assert.match(await p.locator('#week-state').textContent(), /느립니다/);
    await p.waitForTimeout(2000); assert.match(await p.locator('#week-state').textContent(), /확인하지 못했습니다/);
  },
  async '두 창에서 한 돌봄이 서로 지워지지 않는다'() {
    const a = await open(DESK), b = await a.context().newPage(); await adopt(a); await b.goto(REAL);
    await a.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.actions.push([s.seen, 'check']); localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    await b.waitForTimeout(500); await press(b, '하기'); assert.match(await stored(b), /"check"/);
    // 첫 화면을 열어 둔 창이 다른 창의 기록을 새 알로 덮지 않는다
    const c = await open(DESK), old = await stored(b); await c.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, old]); await press(c, '밥 주기'); assert.equal(await stored(c), old);
  },
  async '동물마다 깨어나고, 돌본 뒤 하는 말이 다르다'() {
    const said = [], fed = [];
    for (const id of Object.keys(ANIMALS)) {
      const p = await open(PHONE, `${FAKE}?pet=${id}`, (x) => x.clock.install({ time: at(0, 18) }));
      assert.match(await status(p), new RegExp(`${ANIMALS[id].name}가 배고파요`), id); await press(p, '밥 주기'); fed.push(await status(p)); await press(p, '일주일 맡기'); await p.clock.runFor(5000);
      assert.match(await status(p), /지금 할 일.*하기를 누르세요/, id); assert.ok(await lit(p), id);
      await press(p, '하기'); said.push(await status(p)); await p.context().close();
    }
    assert.equal(new Set(said).size, said.length, said.join(' / ')); assert.equal(new Set(fed).size, fed.length, fed.join(' / ')); return `${said.length}종`;
  },
  async '실제 자료: 첫 화면의 숫자가 표와 맞고 출처와 측정 주가 있다'() {
    const p = await open(PHONE), top = await p.locator('.stat').innerText(), rows = await p.locator('.finding table:not(.by-ai, .each) tbody tr').evaluateAll((x) => x.map((r) => [...r.querySelectorAll('td')].slice(0, 3).map((c) => Number(c.textContent))));
    const sum = (i) => rows.reduce((n, r) => n + r[i], 0); assert.ok(top.includes(`답 ${sum(0)}편`) && top.includes(`답은 ${sum(1)}편`), top); assert.match(top, /출처: GenRank\.com, 20\d\d년/);
    const ai = await p.locator('.by-ai tbody tr').evaluateAll((x) => x.map((r) => [r.querySelectorAll('.tally path')[0].getAttribute('d').split('M').length - 1 + r.querySelectorAll('.tally .on')[0].getAttribute('d').split('M').length - 1, ...[...r.querySelectorAll('td')].slice(1).map((c) => Number(c.textContent))]));
    for (const i of [0, 1, 2]) assert.equal(ai.reduce((n, r) => n + r[i], 0), sum(i)); // AI마다 그린 칸과 숫자의 합도 같다
    await p.locator('.finding').screenshot({ path: shots + 'phone-8-finding.png' }); return `${sum(0)}편 중 ${sum(1)}편`;
  },
  async '320, 360, 390, 430, 768, 1280 폭에서 옆으로 넘치거나 표 머리글이 끊기지 않는다'() {
    const p = await open(DESK), over = [];
    for (const base of [FAKE, REAL]) for (const path of ['', 'hamster/', 'gecko/', 'cockatiel/']) for (const width of [320, 360, 390, 430, 768, 1280]) { await p.setViewportSize({ width, height: 800 }); await p.goto(base + path); const n = await wide(p); if (n > 0) over.push(`${path}@${width}:${n}`);
      if (!path) over.push(...await p.locator('.finding thead th').evaluateAll((all, w) => all.filter((th) => { const r = document.createRange(); r.selectNodeContents(th); return new Set([...r.getClientRects()].map((x) => x.top)).size > th.textContent.split(' ').length; }).map((th) => `${th.textContent}@${w}`), width)); }
    assert.deepEqual(over, []);
    const q = await open(PHONE, REAL + 'guppy/'); await q.screenshot({ path: shots + 'phone-6-guppy.png', fullPage: true });
  },
  async 'GenRank 자료가 없으면 없다고 적는다'() {
    const p = await open(PHONE, BLANK); await p.screenshot({ path: shots + 'phone-7-nodata.png', fullPage: true });
    assert.match(await p.locator('#data-state').innerText(), /아직 읽지 않았습니다/); assert.equal(await p.locator('.stat, #finding, .picks a').count(), 0); // 없는 숫자를 보이지 않는다
    await press(p, '밥 주기'); await press(p, '일주일 맡기'); assert.equal(await phase(p), 'live'); return await p.locator('#data-state').innerText();
  },
};
// slow: 2분짜리 실제 시간 검사만, fast: 그 밖의 전부
const which = process.argv[2], only = process.argv[3], list = Object.entries(checks).filter(([n]) => !only || n.includes(only)).filter(([n]) => !which || (which === 'slow') === n.includes('2분'));
const results = [], todo = [...list];
// 컴퓨터가 바쁠 때도 버티게 한 번에 세 개씩만 한다
await Promise.all([1, 2, 3].map(async () => {
  for (let next; (next = todo.shift());) {
    const [name, run] = next, t = Date.now();
    try { results.push(['통과', name, (await run()) ?? '', `${((Date.now() - t) / 1000).toFixed(0)}초`]); } catch (e) { results.push(['실패', name, String(e.message).slice(0, 700)]); }
  }
}));
await browser.close(); servers.forEach((s) => s.kill());
for (const r of results) console.log(r.filter(Boolean).join(' | '));
if (errors.length) console.log('브라우저 오류:', [...new Set(errors)]);
process.exitCode = errors.length || results.some((r) => r[0] === '실패') ? 1 : 0;
