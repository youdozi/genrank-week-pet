// 공개 주소를 크롬으로 찍어 .cache/demo/demo-2.mp4를 만든다(약 5분, macOS와 Swift 필요).
// PLAYWRIGHT=/경로/playwright-core node demo/film.mjs [keep]
// keep은 찍은 화면을 .cache/demo/raw에 남긴다. 남아 있으면 다시 찍지 않고 자막만 새로 입힌다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ANIMALS } from '../src/animals.js';
import { DAY, HOUR, slots } from '../src/game.js';
const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT));

const URL_ = 'https://youdozi.github.io/genrank-week-pet/', ADDRESS = 'youdozi.github.io<br>/genrank-week-pet';
const DIR = new URL('../.cache/demo/', import.meta.url).pathname, RAW = DIR + 'raw/', LOG = RAW + 'log.json';
const PHONE = { x: 708, y: 22, w: 504, h: 1036 }, ZOOM = 504 / 390; // 폭 390 휴대폰 화면을 키워 또렷하게 찍는다
const SOURCE = '출처: GenRank.com,<br>2026년 12월 20일 주';
const SKIP = '5일째';
// 가족의 답은 꾸민 것이라 답마다 예시라고 적는다
const ANSWERS = ['예시: 아침은 어른이, 저녁은 아이가', '예시: 베란다에 두고 저녁마다 아이가'];
// [찍은 구간, 배속, 왼쪽 큰 자막, 오른쪽 자막, 오른쪽 작은 글, 알림표]
const SCENES = [
  ['first', 1, '동물을 데려오기 전에 일주일 돌봐 보는 게임', 'AI가 추천한 동물을 골라 진짜 하루에 맞춰 돌봅니다', ''],
  ['pick', 1, '동물을 골라 알을 깨웁니다', '이번에는 고양이', ''],
  ['wake', 1, '밥때가 되면<br>게임기가<br>부릅니다', '2분 빨리 보기', '원래 게임은 진짜 7일 동안 흐릅니다.'],
  ['today', 1, '다시 열면<br>며칠째인지,<br>오늘 할 일부터', '남은 돌봄은 달력에 넣습니다', '실제로 사흘을 기다린 것이 아니라, 시계와 돌봄 기록을 3일째로 맞췄습니다.', '맞춰 찍은 화면'],
  ['week', 12, '바빠서 하루를 빠뜨리면?', '2분 빨리 보기', '5일째에는 일부러 돌보지 않았습니다.'],
  ['report', 1, '7일 뒤<br>통지표가<br>나옵니다', '지킨 돌봄과<br>빠뜨린 돌봄', '빨리 보기로 만든 통지표입니다.'],
  ['promise', 1, '함께 답하고 정하면 가족 약속표', '데려오기, 더 생각하기, 다른 동물 해보기', '적은 답은 영상용 예시입니다.'],
  ['finding', 1, 'AI 답 72편 중<br>몇 년을 사는지 적은 답은 <b>3편</b>', '수명을 묻지 않은 질문이었습니다', `GenRank 발표가 아니라, 이 게임이 AI 도구 Claude로 센 숫자입니다.<br><br>${SOURCE}`],
  ['end', 1, '일주일만<br>키워 봐', ADDRESS, `AI 도구 Claude Code로<br>만들었습니다.<br><br>${SOURCE}`],
];

const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function film() {
  await rm(RAW, { recursive: true, force: true }); await mkdir(RAW, { recursive: true });
  const phone = { viewport: { width: PHONE.w, height: PHONE.h }, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
  const context = await browser.newContext(phone);
  const setUp = (zoom) => {
    addEventListener('DOMContentLoaded', () => { document.documentElement.style.zoom = zoom; });
    // 게임이 내는 음의 높이와 때를 적어 둔다. 소리 파일은 같은 음으로 다시 만든다
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (at) { (window.notes ??= []).push([Date.now() / 1000, at - this.context.currentTime, this.frequency.value]); return start.call(this, at); };
  };
  await context.addInitScript(setUp, ZOOM);
  const errors = [], frames = [], saving = [], marks = {};
  let p, cdp;
  const record = async (page) => {
    p = page; p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto(URL_); await p.evaluate(() => document.fonts.ready);
    cdp = await p.context().newCDPSession(p);
    const session = cdp;
    session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = `${RAW}${frames.length}.jpg`;
      frames.push({ file, t: metadata.timestamp }); saving.push(writeFile(file, data, 'base64'));
      session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95 }); await wait(1);
  };
  const wait = (s) => p.waitForTimeout(s * 1000), text = (id) => p.locator(id).textContent();
  const scene = async (name, run) => { const from = Date.now() / 1000; await run(); marks[name] = [from, Date.now() / 1000]; };
  // 손가락처럼 눌렀다 뗀다
  const tap = async (target) => { await target.scrollIntoViewIfNeeded(); const b = await target.boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 30)); await p.mouse.down(); await wait(0.12); await p.mouse.up(); };
  const press = (name) => tap(p.locator(`[data-press=${name}]`));
  const scroll = (selector, gap = 16) => p.evaluate(([s, g]) => scrollTo({ top: s ? document.querySelector(s).getBoundingClientRect().top + scrollY - g : 0, behavior: 'smooth' }), [selector, gap]);
  const care = async (until) => {
    while (await p.getAttribute('body', 'data-phase') === 'live' && !until?.(await text('#when'))) {
      if (await p.evaluate(() => document.body.hasAttribute('data-due')) && !(await text('#when')).startsWith(SKIP)) { await wait(0.35); await press('do'); await wait(1.1); }
      await wait(0.1);
    }
  };

  // 진행 중 첫 화면: 시계를 오늘 오후 6시 20분에 두고, 그저께 아침 8시에 시작한 기록을 넣는다. 자막에 그렇게 밝힌다
  const midnight = Math.floor((Date.now() + 9 * HOUR) / DAY) * DAY - 9 * HOUR, start = midnight - 2 * DAY + 8 * HOUR, noon = midnight + 13 * HOUR;
  const save = { v: 1, animal: 'cat', start, tz: -540, seen: noon, offset: 0, actions: slots(ANIMALS.cat.rules, start, -540).filter((x) => x.from < noon).map((x) => [x.from + HOUR / 2, x.task]) };
  const later = await browser.newContext(phone);
  await later.clock.install({ time: midnight + 18.33 * HOUR });
  await later.addInitScript(setUp, ZOOM); await later.addInitScript((save) => localStorage.setItem('week-pet:v1', save), JSON.stringify(save));
  await record(await later.newPage());
  assert.match(await text('#today'), /고양이, 3일째/);
  await tap(p.locator('#sound')); await scroll(''); await wait(1);
  await scene('today', async () => {
    await wait(2.6); await press('do'); await wait(1.4); await press('do'); await wait(1.4);
    await scroll('.device', -10); await wait(0.8); await Promise.all([p.waitForEvent('download'), tap(p.locator('#calendar'))]); await wait(2.4);
  });
  // 이 창의 시계는 옮겨 놓았으므로 소리가 난 때를 진짜 시각으로 되돌린다
  const ahead = await p.evaluate(() => Date.now()) / 1000 - Date.now() / 1000, notes = (await p.evaluate(() => window.notes)).map(([t, ...rest]) => [t - ahead, ...rest]);
  await cdp.send('Page.stopScreencast'); await later.close();

  await record(await context.newPage());
  // 자막에 적은 숫자가 화면과 다르면 멈춘다
  assert.match(await text('#finding'), /답 72편 가운데 몇 년을 사는지 적은 답은 3편/); assert.match(await text('.card-top'), /2026년 12월 20일 주/);
  await scene('first', () => wait(5));
  await tap(p.locator('#sound')); await wait(0.5);
  await scene('pick', async () => { await wait(0.8); do { await press('pick'); await wait(1); } while (await text('#picked') !== '고양이'); await wait(1.8); });
  await scene('wake', async () => { await tap(p.locator('#quick')); const t = Date.now(); await care(() => Date.now() - t > 8000); });
  await scene('week', () => care());
  await scene('report', async () => { await wait(1); await scroll('#report', 10); await wait(4); });
  await scroll('#report-questions', 70); await wait(0.9);
  await scene('promise', async () => {
    await wait(0.8);
    for (const [i, answer] of ANSWERS.entries()) { await tap(p.locator('#report textarea').nth(i)); await p.keyboard.type(answer, { delay: 70 }); await wait(0.4); }
    await wait(0.4); await tap(p.locator('[data-decide="더 생각하기"]')); await wait(4.5);
  });
  assert.match(await text('.promise'), /더 생각하기.*예시: 아침은/);
  notes.push(...await p.evaluate(() => window.notes));
  await scroll('#finding', 24); await wait(1.2);
  await scene('finding', () => wait(8));
  await p.goto(URL_); await wait(1);
  await scene('end', () => wait(5.5));
  await cdp.send('Page.stopScreencast'); await Promise.all(saving); await context.close();
  assert.deepEqual(errors, []);
  await writeFile(LOG, JSON.stringify({ frames, marks, notes }));
}

/** 게임이 낸 음을 같은 높이, 같은 모양으로 다시 만든다. */
async function sound(page, notes, seconds) {
  const pcm = Buffer.from(await page.evaluate(async ([notes, seconds]) => {
    const c = new OfflineAudioContext(1, Math.ceil(seconds * 48000), 48000);
    for (const [at, hz] of notes) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'square'; o.frequency.value = hz; g.gain.setValueAtTime(0.08, at); g.gain.setValueAtTime(0, at + 0.07);
      o.connect(g).connect(c.destination); o.start(at); o.stop(at + 0.08);
    }
    const bytes = new Uint8Array(Int16Array.from((await c.startRendering()).getChannelData(0), (x) => x * 32767).buffer);
    let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  }, [notes, seconds]), 'base64');
  const head = Buffer.alloc(44);
  head.write('RIFF'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(48000, 24); head.writeUInt32LE(96000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  await writeFile(RAW + 'sound.wav', Buffer.concat([head, pcm]));
}

const stage = ([, speed, left, right, small, tag = speed > 1 ? `영상 ${speed}배속` : '']) => `<!doctype html><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; } body { width: 1920px; height: 1080px; background: #f5c518; color: #1d1d18; font: 700 56px/1.3 "Apple SD Gothic Neo"; word-break: keep-all; }
div { position: absolute; top: 0; height: 1080px; display: flex; flex-direction: column; justify-content: center; }
.left { left: 70px; width: 580px; } .right { left: 1270px; width: 580px; gap: 36px; }
h1 { font-size: 84px; line-height: 1.25; letter-spacing: -.03em; text-wrap: balance; } b { color: #9f2817; } p { text-wrap: balance; } .small { font-size: 46px; font-weight: 600; line-height: 1.4; }
.speed { align-self: flex-start; padding: 6px 26px; background: #1d1d18; color: #fff; font-size: 64px; }
i { position: absolute; left: ${PHONE.x - 12}px; top: ${PHONE.y - 12}px; width: ${PHONE.w + 24}px; height: ${PHONE.h + 24}px; border-radius: 10px; background: #1d1d18; }
</style><div class="left"><h1>${left}</h1></div><i></i><div class="right">${tag ? `<p class="speed">${tag}</p>` : ''}${right ? `<p>${right}</p>` : ''}${small ? `<p class="small">${small}</p>` : ''}</div>`;

try {
  if (!existsSync(LOG)) await film();
  const { frames, marks, notes } = JSON.parse(await readFile(LOG, 'utf8'));
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } }), scenes = [], heard = [];
  let start = 0;
  for (const [i, s] of SCENES.entries()) {
    const [from, to] = marks[s[0]], bg = `${RAW}bg-${i}.png`, speed = s[1];
    await page.setContent(stage(s));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('div')].every((d) => d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight)), `자막이 넘침: ${s[0]}`);
    await page.screenshot({ path: bg });
    if (speed < 12) for (const [t, after, hz] of notes) if (t >= from && t < to) heard.push([start + (t - from) / speed + after, hz]); // 12배속에서는 음이 겹쳐 뭉개지므로 뺀다
    scenes.push({ bg, from, to, speed }); start += (to - from) / speed;
  }
  await sound(page, heard, start);
  await writeFile(RAW + 'plan.json', JSON.stringify({ out: RAW + 'demo.mp4', frame: DIR + 'demo-2-', wav: RAW + 'sound.wav', ...PHONE, scenes, frames }));
  execFileSync('swiftc', ['-O', new URL('mp4.swift', import.meta.url).pathname, '-o', RAW + 'mp4'], { stdio: 'inherit' });
  execFileSync(RAW + 'mp4', [RAW + 'plan.json'], { stdio: 'inherit' });
  await rename(RAW + 'demo.mp4', DIR + 'demo-2.mp4');
  if (process.argv[2] !== 'keep') await rm(RAW, { recursive: true });
} finally { await browser.close(); }
