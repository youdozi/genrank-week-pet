// 실제 크롬으로 처음부터 통지표까지. 실행: PLAYWRIGHT=/경로/playwright-core node tests/browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { preview } from './preview.mjs';
const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT));
const shots = new URL('../docs/screens/', import.meta.url).pathname;
const dist = new URL('../dist', import.meta.url).pathname;
const PORT = 20000 + (process.pid % 20000);
const servers = [[await preview(), PORT], [dist, PORT + 1]].map(([d, p]) => spawn(process.execPath, ['serve.mjs', d, p], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore' }));
await new Promise((r) => setTimeout(r, 500));
const FAKE = `http://localhost:${PORT}/`, REAL = `http://localhost:${PORT + 1}/`, KEY = 'week-pet:v1';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 860 } };
const base = { locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
const errors = [];
async function open(opts, url = FAKE, before) {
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
    const p = await open(DESK, FAKE, (x) => x.clock.install({ time: at(0, 8) }));
    await p.screenshot({ path: shots + 'desktop-1-start.png' });
    await p.locator('[data-pet=rabbit]').click(); await press(p, '하기');
    let n = 0;
    for (let d = 0; d < 7; d++) for (const h of d === 0 ? [8, 18] : [9, 18]) {
      if (d === 3 && h === 9) continue; // 4일째 아침은 빼먹는다
      await p.goto('about:blank'); await p.clock.setSystemTime(at(d, h, 5)); await p.goto(FAKE);
      if (d === 3) { assert.match(await p.locator('#away').innerText(), /23시간[^]*월요일 오전 7:00부터 오후 12:00까지, 건초와 잎채소: 지나갔어요/); await p.screenshot({ path: shots + 'desktop-2-away.png' }); }
      for (let i = 0; i < 5 && await p.evaluate(() => /지금 할 일|했어요/.test(document.getElementById('status').textContent)); i++) { await p.clock.runFor(3000); if (/지금 할 일/.test(await status(p))) { await press(p, '하기'); n++; } }
    }
    await p.clock.setSystemTime(at(7, 7, 59)); await p.reload(); assert.equal(await p.locator('body').getAttribute('data-phase'), 'live');
    await p.clock.setSystemTime(at(7, 8, 1)); await p.reload(); assert.equal(await p.locator('body').getAttribute('data-phase'), 'done');
    const end = await p.locator('#report-end').textContent(), rows = await p.locator('#report-rows').innerText();
    await p.screenshot({ path: shots + 'desktop-3-report.png', fullPage: true });
    await p.locator('#age').selectOption('10'); assert.match(await p.locator('#report-years').textContent(), /18~22살/);
    assert.match(rows, /건초와 잎채소\s+13번\s+1번/, rows);
    return `${n}번 누름. ${end}`;
  },
  async '키보드만으로 시작하고, 때가 아닌 일과 밤을 알려 준다'() {
    const p = await open(DESK, FAKE, (x) => x.clock.install({ time: at(0, 19) }));
    for (let i = 0; i < 20 && await p.evaluate(() => document.activeElement?.dataset?.press) !== 'do'; i++) await p.keyboard.press('Tab');
    await p.keyboard.press('Enter'); await p.clock.runFor(3000); assert.match(await status(p), /지금 할 일/);
    await p.keyboard.press('Space'); assert.match(await status(p), /했어요/);
    await p.keyboard.press('Space'); await p.keyboard.press('Space'); assert.match(await status(p), /지금은 괜찮아요/);
    await p.clock.setSystemTime(at(0, 23)); await p.clock.runFor(5000); assert.match(await status(p), /자고 있어요|밤에 혼자/);
  },
  async '망가진 기록과 뒤로 간 시계'() {
    const p = await open(PHONE); await p.evaluate((k) => localStorage.setItem(k, '{"v":1,"animal":'), KEY); await p.reload();
    assert.match(await p.locator('#notice').textContent(), /읽을 수 없어/); assert.equal(await p.evaluate((k) => localStorage.getItem(k + ':broken'), KEY), '{"v":1,"animal":');
    await press(p, '하기'); assert.ok(await stored(p));
    await p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.seen += 5 * 36e5; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    const q = await p.context().newPage(); await q.goto(FAKE); await q.waitForTimeout(300); assert.match(await status(q), /시계가 뒤로/);
  },
  async '저장이 막힌 브라우저에서도 할 수 있고 알려 준다'() {
    const p = await open(PHONE, FAKE, (x) => x.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } })));
    assert.match(await p.locator('#notice').textContent(), /저장을 막고/); await press(p, '하기');
    assert.equal(await p.locator('body').getAttribute('data-phase'), 'live'); await press(p, '고르기'); await press(p, '하기');
    assert.equal(await p.locator('body').getAttribute('data-phase'), 'live');
  },
  async '저장 공간이 가득 차도 옛 기록이 지금 기록을 덮지 않는다'() {
    const p = await open(PHONE, FAKE, (x) => x.clock.install({ time: at(0, 8) })); await press(p, '하기'); const old = await stored(p);
    await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await press(p, '하기'); assert.match(await p.locator('#notice').textContent(), /저장을 막고/); assert.equal(await stored(p), old);
    await press(p, '하기'); await press(p, '하기'); assert.match(await status(p), /지금은 괜찮아요/);
  },
  async '이틀 넘게 비우면 임시 보호자'() {
    const p = await open(PHONE, FAKE, (x) => x.clock.install({ time: at(0, 8) })); await press(p, '하기');
    await p.clock.setSystemTime(at(2, 9)); await p.reload(); assert.match(await status(p), /임시 보호자/);
    await p.screenshot({ path: shots + 'phone-5-foster.png' }); await p.locator('#report').screenshot({ path: shots + 'phone-5-foster-report.png' });
  },
  async '새 측정 확인이 느리거나 실패하면 알린다'() {
    const p = await open(PHONE, FAKE, async (x) => { await x.route('**/week.json', (r) => setTimeout(() => r.fulfill({ status: 500 }), 5500)); });
    await p.waitForTimeout(4600); assert.match(await p.locator('#week-state').textContent(), /느립니다/);
    await p.waitForTimeout(2000); assert.match(await p.locator('#week-state').textContent(), /확인하지 못했습니다/);
  },
  async '두 창에서 한 돌봄이 서로 지워지지 않는다'() {
    const a = await open(DESK), b = await a.context().newPage(); await press(a, '하기'); await b.goto(FAKE);
    await a.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.actions.push([s.seen, 'check']); localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    await press(b, '하기'); assert.match(await stored(b), /"check"/);
  },
  async '320, 390, 768, 1280 폭에서 옆으로 넘치지 않는다'() {
    const p = await open(DESK), over = [];
    for (const path of ['', 'hamster/', 'gecko/']) for (const width of [320, 390, 768, 1280]) { await p.setViewportSize({ width, height: 800 }); await p.goto(FAKE + path); const n = await wide(p); if (n > 0) over.push(`${path}@${width}:${n}`); }
    assert.deepEqual(over, []);
    const q = await open(PHONE, FAKE + 'hamster/'); await q.screenshot({ path: shots + 'phone-6-hamster.png', fullPage: true });
  },
  async '배포용 dist: GenRank 자료가 없으면 없다고 적는다'() {
    const p = await open(PHONE, REAL); await p.screenshot({ path: shots + 'phone-7-nodata.png', fullPage: true });
    return (await p.locator('#names').innerText()).split('\n').slice(0, 2).join(' / ');
  },
};
// slow: 2분짜리 실제 시간 검사만, fast: 그 밖의 전부
const which = process.argv[2], list = Object.entries(checks).filter(([n]) => !which || (which === 'slow') === n.includes('2분'));
const results = await Promise.all(list.map(async ([name, run]) => { try { return ['통과', name, (await run()) ?? '']; } catch (e) { return ['실패', name, String(e.message).slice(0, 700)]; } }));
await browser.close(); servers.forEach((s) => s.kill());
for (const r of results) console.log(r.filter(Boolean).join(' | '));
if (errors.length) console.log('브라우저 오류:', [...new Set(errors)]);
process.exitCode = errors.length || results.some((r) => r[0] === '실패') ? 1 : 0;
