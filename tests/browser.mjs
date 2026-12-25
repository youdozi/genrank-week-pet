// 실제 크롬으로 처음부터 통지표까지. 실행: PLAYWRIGHT=/경로/playwright-core node tests/browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build } from '../build.mjs';
import { ANIMALS } from '../src/animals.js';
import { preview } from './preview.mjs';
const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT));
const shots = new URL('../docs/screens/', import.meta.url).pathname;
const dist = new URL('../dist', import.meta.url).pathname;
const PORT = 20000 + (process.pid * 3) % 39000; // 서버가 셋이라, 동시에 돌린 검사와 겹치지 않게 3씩 띈다
const blank = join(await mkdtemp(join(tmpdir(), 'week-pet-blank-')), 'dist');
await build({ out: blank, data: null, problem: 'nokey', site: 'http://localhost' });
// FAKE 가짜 응답, REAL npm run build가 만든 dist, BLANK 자료 없음
const servers = [[await preview(), PORT], [dist, PORT + 1], [blank, PORT + 2]].map(([d, p]) => spawn(process.execPath, ['serve.mjs', d, p], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore' }));
await new Promise((r) => setTimeout(r, 500));
const FAKE = `http://localhost:${PORT}/`, REAL = `http://localhost:${PORT + 1}/`, BLANK = `http://localhost:${PORT + 2}/`, KEY = 'week-pet:v1';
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
const stored = (p) => p.evaluate((k) => localStorage.getItem(k), KEY);
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const at = (d, h, m = 0) => new Date(Date.UTC(2026, 11, 25 + d, h - 9, m));

const checks = {
  async '휴대폰: 빨리 보기 2분을 실제 시간으로 끝까지'() {
    const p = await open(PHONE);
    await p.screenshot({ path: shots + 'phone-1-start.png' }); await p.screenshot({ path: shots + 'phone-1-start-full.png', fullPage: true });
    assert.equal(await p.getByRole('button', { name: '소리 켜기' }).getAttribute('aria-pressed'), 'false');
    await press(p, '하기'); // 실제 기록을 먼저 만든다
    const before = await stored(p); assert.ok(before);
    await p.getByRole('button', { name: /빨리 보기/ }).click();
    const t0 = Date.now(); let n = 0, late = '';
    while (await p.locator('body').getAttribute('data-phase') === 'live') {
      if (/지금 할 일/.test(await status(p))) { await press(p, '하기'); n++; }
      if (n === 3 && !late) { late = 'x'; await p.screenshot({ path: shots + 'phone-2-quick.png' }); }
      if (/자고 있어요/.test(await status(p)) && late === 'x') { late = 'y'; await p.screenshot({ path: shots + 'phone-3-night.png' }); }
      await p.waitForTimeout(120); assert.ok(Date.now() - t0 < 135000, '2분 안에 끝나지 않음');
    }
    const sec = (Date.now() - t0) / 1000; assert.ok(sec > 112 && sec < 128, `${sec}초`);
    assert.match(await p.locator('#report-end').textContent(), /7일을 채웠습니다/);
    await p.locator('#report').screenshot({ path: shots + 'phone-4-report.png' });
    assert.equal(await stored(p), before, '빨리 보기가 실제 기록을 바꿈');
    await press(p, '빨리 보기 끝내기');
    assert.equal(await stored(p), before); assert.ok(await p.locator('#report').isHidden());
    return `${sec.toFixed(0)}초, 돌봄 ${n}번, 실제 기록 그대로`;
  },
  async '데스크톱: 실제 일주일을 날마다 다시 열어 통지표까지'() {
    const p = await open(DESK, REAL, (x) => x.clock.install({ time: at(0, 8) }));
    await p.screenshot({ path: shots + 'desktop-1-start.png' });
    await p.locator('[data-pet=cat]').click(); await press(p, '하기');
    let n = 0;
    for (let d = 0; d < 7; d++) for (const h of d === 0 ? [8, 18] : [9, 18]) {
      if (d === 3 && h === 9) continue; // 4일째 아침은 빼먹는다
      await p.goto('about:blank'); await p.clock.setSystemTime(at(d, h, 5)); await p.goto(REAL);
      if (d === 3) { assert.match(await p.locator('#away').innerText(), /23시간[^]*월요일 오전 7:00부터 오후 12:00까지, 밥 주기: 지나갔어요/); await p.screenshot({ path: shots + 'desktop-2-away.png' }); }
      for (let i = 0; i < 5; i++) { await p.clock.runFor(3000); if (!/지금 할 일/.test(await status(p))) break; await press(p, '하기'); n++; }
    }
    await p.clock.setSystemTime(at(7, 7, 59)); await p.reload(); assert.equal(await p.locator('body').getAttribute('data-phase'), 'live');
    await p.clock.setSystemTime(at(7, 8, 1)); await p.reload(); assert.equal(await p.locator('body').getAttribute('data-phase'), 'done');
    const end = await p.locator('#report-end').textContent(), rows = await p.locator('#report-rows').innerText();
    await p.screenshot({ path: shots + 'desktop-3-report.png', fullPage: true });
    await p.locator('#age').selectOption('10'); assert.match(await p.locator('#report-years').textContent(), /그때 24살/);
    assert.match(rows, /밥 주기\s+13번\s+1번/, rows);
    return `${n}번 누름. ${end}`;
  },
  async '키보드만으로 시작하고, 때가 아닌 일과 밤을 알려 준다'() {
    const p = await open(DESK, REAL, (x) => x.clock.install({ time: at(0, 19) }));
    for (let i = 0; i < 20 && await p.evaluate(() => document.activeElement?.dataset?.press) !== 'do'; i++) await p.keyboard.press('Tab');
    await p.keyboard.press('Enter'); await p.clock.runFor(3000); assert.match(await status(p), /지금 할 일/);
    await p.keyboard.press('Space'); assert.match(await stored(p), /"actions":\[\[\d+,"feed"\]\]/);
    for (let i = 0; i < 3; i++) await p.keyboard.press('Space'); assert.match(await status(p), /지금은 괜찮아요/);
    await p.clock.setSystemTime(at(0, 23)); await p.clock.runFor(5000); assert.match(await status(p), /자고 있어요|밤에 혼자/);
  },
  async '망가진 기록과 뒤로 간 시계'() {
    const p = await open(PHONE); await p.evaluate((k) => localStorage.setItem(k, '{"v":1,"animal":'), KEY); await p.reload();
    assert.match(await p.locator('#notice').textContent(), /읽을 수 없어/); assert.equal(await p.evaluate((k) => localStorage.getItem(k + ':broken'), KEY), '{"v":1,"animal":');
    await press(p, '하기'); assert.ok(await stored(p));
    await p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.seen += 5 * 36e5; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    const q = await p.context().newPage(); await q.goto(REAL); await q.waitForTimeout(300); assert.match(await status(q), /시계가 뒤로/);
  },
  async '저장이 막힌 브라우저에서도 할 수 있고 알려 준다'() {
    const p = await open(PHONE, REAL, (x) => x.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } })));
    assert.match(await p.locator('#notice').textContent(), /저장을 막고/); await press(p, '하기');
    assert.equal(await p.locator('body').getAttribute('data-phase'), 'live'); await press(p, '고르기'); await press(p, '하기');
    assert.equal(await p.locator('body').getAttribute('data-phase'), 'live');
  },
  async '저장 공간이 가득 차도 옛 기록이 지금 기록을 덮지 않는다'() {
    const p = await open(PHONE, REAL, (x) => x.clock.install({ time: at(0, 8) })); await press(p, '하기'); const old = await stored(p);
    await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await press(p, '하기'); assert.match(await p.locator('#notice').textContent(), /저장을 막고/); assert.equal(await stored(p), old);
    for (let i = 0; i < 3; i++) await press(p, '하기'); assert.match(await status(p), /지금은 괜찮아요/);
  },
  async '이틀 넘게 비우면 임시 보호자'() {
    const p = await open(PHONE, REAL, (x) => x.clock.install({ time: at(0, 8) })); await press(p, '하기');
    await p.clock.setSystemTime(at(2, 9)); await p.reload(); assert.match(await status(p), /임시 보호자/);
    await p.screenshot({ path: shots + 'phone-5-foster.png' }); await p.locator('#report').screenshot({ path: shots + 'phone-5-foster-report.png' });
  },
  async '진행 중이면 며칠째, 할 일, 다음 시각이 먼저 나오고 예전 기록이 이어지고 달력 파일을 받는다'() {
    const raw = `{"v":1,"animal":"cat","start":${+at(0, 8)},"tz":-540,"seen":${+at(1, 18)},"offset":0,"actions":[[${+at(0, 8)},"feed"],[${+at(1, 18)},"play"]]}`;
    const p = await open(PHONE, REAL, async (x) => { await x.clock.install({ time: at(2, 18, 20) }); await x.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, raw]); });
    const box = p.locator('#today'); assert.match(await box.innerText(), /고양이, 3일째[^]*지금 할 일[^]*밥 주기[^]*오후 10:00까지[^]*지나갔어요/);
    assert.ok((await box.boundingBox()).y < 100); assert.ok(await p.locator('.intro').isHidden());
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
    await press(p, '하기'); await p.clock.setSystemTime(at(2, 9)); await p.reload();
    await p.locator('#today .go').click(); await p.locator('#report textarea').first().fill('지우가 <b>아침</b>에'); await p.reload();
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
    assert.equal(await p.locator('body').getAttribute('data-phase'), 'pick'); assert.equal(await p.locator('[data-pet=dog]').getAttribute('aria-pressed'), 'false'); assert.equal(await stored(p), null);
    await p.reload(); assert.match(await card.innerText(), /다른 동물 해보기[^]*비 오면/); // 기록을 지워도 약속표는 남는다
    assert.ok(!sent.some((x) => /지우|비 오면|%EC/.test(x)), '가족의 답이 밖으로 나감');
    await card.getByRole('button', { name: '지우기' }).click(); assert.equal(await card.count(), 0);
  },
  async '새 측정 확인이 느리거나 실패하면 알린다'() {
    const p = await open(PHONE, FAKE, async (x) => { await x.route('**/week.json', (r) => setTimeout(() => r.fulfill({ status: 500 }), 5500)); });
    await p.waitForTimeout(4600); assert.match(await p.locator('#week-state').textContent(), /느립니다/);
    await p.waitForTimeout(2000); assert.match(await p.locator('#week-state').textContent(), /확인하지 못했습니다/);
  },
  async '두 창에서 한 돌봄이 서로 지워지지 않는다'() {
    const a = await open(DESK), b = await a.context().newPage(); await press(a, '하기'); await b.goto(REAL);
    await a.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.actions.push([s.seen, 'check']); localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    await b.waitForTimeout(500); await press(b, '하기'); assert.match(await stored(b), /"check"/);
    // 첫 화면을 열어 둔 창이 다른 창의 기록을 새 알로 덮지 않는다
    const c = await open(DESK), old = await stored(b); await c.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, old]); await press(c, '하기'); assert.equal(await stored(c), old);
  },
  async '동물마다 깨어나고, 돌본 뒤 하는 말이 다르다'() {
    const said = [];
    for (const id of Object.keys(ANIMALS)) {
      const p = await open(PHONE, `${FAKE}?pet=${id}`, (x) => x.clock.install({ time: at(0, 18) })); await press(p, '하기'); await p.clock.runFor(3000);
      assert.match(await status(p), /지금 할 일.*하기를 누르세요/, id); assert.ok(await p.evaluate(() => document.body.hasAttribute('data-due')), id);
      await press(p, '하기'); said.push(await status(p)); await p.context().close();
    }
    assert.equal(new Set(said).size, said.length, said.join(' / ')); return `${said.length}종`;
  },
  async '실제 자료: 첫 화면의 숫자가 표와 맞고 출처와 측정 주가 있다'() {
    const p = await open(PHONE), top = await p.locator('.card-top').innerText(), rows = await p.locator('.finding table:not(.by-ai) tbody tr').evaluateAll((x) => x.map((r) => [...r.querySelectorAll('td')].slice(0, 3).map((c) => Number(c.textContent))));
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
    assert.match(await p.locator('#names').innerText(), /아직 읽지 않았습니다/); return (await p.locator('#names').innerText()).split('\n').slice(0, 2).join(' / ');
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
