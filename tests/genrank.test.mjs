import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COST, LIFE, client, loadWeek } from '../genrank.mjs';
import { build, choices } from '../build.mjs';
import { ANIMALS } from '../src/animals.js';
import { KEY, WEEK, fakeFetch, reply } from './fixture.mjs';

const site = 'https://example.test', sleep = async () => {};
async function temp(t) { const dir = await mkdtemp(join(tmpdir(), 'week-pet-')); t.after(() => rm(dir, { recursive: true })); return dir; }
const load = (dir, fetch, more) => loadWeek({ key: KEY, file: join(dir, 'data', 'week.json'), cacheDir: join(dir, 'cache'), fetch, sleep, log() {}, ...more });

test('끝난 최신 주를 읽어 요약하고, 같은 주면 다시 읽지 않는다', async (t) => {
  const dir = await temp(t), { fetch, calls } = fakeFetch();
  const { data, problem } = await load(dir, fetch);
  assert.equal(problem, null); assert.equal(data.week, WEEK);
  assert.deepEqual(data.categories.map((c) => c.key), ['animals-dogs', 'animals-cats', 'animals-pets']);
  // 두 질문 × 6곳에서 빈 답 1개를 뺀 11편. 첫 이름은 모든 답, 둘째 이름(구피)은 첫 모델을 뺀 답
  assert.deepEqual([data.animals.hamster.answers, data.animals.hamster.answersAsked, data.animals.hamster.models, data.animals.hamster.life, data.animals.hamster.cost], [11, 11, 6, 2, 2]);
  assert.deepEqual([data.animals.guppy.answers, data.animals.guppy.models, data.animals.guppy.life], [9, 5, 0]);
  assert.equal(data.animals.dog.label, '가상견종');
  assert.deepEqual(data.others, ['코카틸']);
  assert.ok(calls.every((c) => c.init.headers.Authorization === `Bearer ${KEY}` && !c.url.includes(KEY) && c.url.includes('language=ko')));
  const before = calls.length;
  await load(dir, fetch);
  assert.equal(calls.length, before + 1); // /runs만
  const next = fakeFetch({ week: '2026-12-27' });
  assert.equal((await load(dir, next.fetch)).data.week, '2026-12-27');
});

test('API 오류와 빈 결과는 지난 자료를 지우지 않는다', async (t) => {
  const dir = await temp(t);
  for (const bad of [async () => reply({ error: 'x', code: 'UNAUTHORIZED' }, 401), async () => reply({ code: 'UNAVAILABLE' }, 503, { 'retry-after': '1' }), async () => { throw new TypeError('network'); }, async () => new Response('<html>')]) {
    assert.deepEqual(await load(dir, bad), { data: null, problem: 'error' });
  }
  assert.deepEqual(await load(dir, fakeFetch({ empty: true }).fetch), { data: null, problem: 'empty' });
  await load(dir, fakeFetch().fetch);
  const kept = await load(dir, async () => reply({ code: 'QUOTA_EXCEEDED' }, 429, { 'retry-after': '40000' }));
  assert.equal(kept.data.week, WEEK); assert.equal(kept.problem, 'error');
  const empty = await load(dir, fakeFetch({ week: '2026-12-27', empty: true }).fetch);
  assert.equal(empty.data.week, WEEK); assert.equal(empty.problem, 'empty');
  assert.deepEqual(await load(await temp(t), null, { key: '' }), { data: null, problem: 'nokey' });
});

test('느린 응답은 끊고, 429는 기다렸다가 다시 읽는다', async () => {
  const hang = (_, { signal }) => new Promise((_, no) => { const open = setTimeout(() => {}, 2000); signal.addEventListener('abort', () => { clearTimeout(open); no(signal.reason); }); });
  await assert.rejects(client({ key: KEY, fetch: hang, sleep, timeout: 20 })('/runs'), (e) => /늦어/.test(e.message) && !e.message.includes(KEY));
  let n = 0; const slept = [];
  const get = client({ key: KEY, sleep: async (ms) => slept.push(ms), fetch: async () => (n++ ? reply({ ok: 1 }) : reply({ code: 'RATE_LIMITED' }, 429, { 'retry-after': '23' })) });
  assert.deepEqual(await get('/runs'), { ok: 1 }); assert.deepEqual(slept, [23000]);
});

test('답 글에서 수명과 돈 이야기를 가려낸다', () => {
  for (const x of ['평균 수명이 깁니다', '2~3년 정도 살아요', '10년 이상 삽니다', '15년을 함께']) assert.match(x, LIFE);
  for (const x of ['3년 전에 나온', '2026년 인기 동물', '10년 보증']) assert.doesNotMatch(x, LIFE);
  for (const x of ['초기 비용이', '5만 원', '30,000원']) assert.match(x, COST);
  for (const x of ['동물원', '공원 산책']) assert.doesNotMatch(x, COST);
});

const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

test('결과물: 키가 없고, 페이지마다 제목, 설명, 그림, 출처가 있다', async (t) => {
  const dir = await temp(t), out = join(dir, 'dist'), logs = [];
  const { data, problem } = await load(dir, fakeFetch().fetch, { log: (x) => logs.push(x) });
  await build({ out, data, problem, site });
  for (const f of [...await files(out), join(dir, 'data', 'week.json')]) assert.ok(!(await readFile(f)).includes(KEY), f);
  assert.ok(!logs.join().includes(KEY));
  const titles = new Set();
  for (const id of ['', ...Object.keys(ANIMALS)]) {
    const html = await readFile(join(out, id, 'index.html'), 'utf8');
    titles.add(html.match(/<title>(.+?)<\/title>/)[1]);
    assert.match(html, /<meta name="description" content=".{40,}">/);
    assert.match(html, /og:image" content="https:\/\/example\.test\/og\/\w+\.png"/);
    assert.match(html, /출처: <a href="https:\/\/www\.genrank\.com/); assert.match(html, /2026년 12월 20일 주 측정/);
    assert.match(html, /genrank\.com\/ko-kr\/c\/animals-/); assert.ok(!/noindex/.test(html));
  }
  assert.equal(titles.size, 8);
});

test('자료가 없을 때: 순위처럼 보이는 숫자 없이 까닭을 적는다', async (t) => {
  const out = join(await temp(t), 'dist');
  for (const problem of ['nokey', 'error', 'empty']) {
    await build({ out, data: null, problem, site });
    const html = await readFile(join(out, 'index.html'), 'utf8');
    assert.ok(!/곳 중|genrank\.com\/ko-kr\/c\//.test(html)); assert.match(html, /class="notice">[^<]*(않았습니다|못했습니다)/);
  }
  assert.equal(choices(null).length, 7);
});

test('API가 준 글자는 태그가 되지 않는다', async (t) => {
  const dir = await temp(t), out = join(dir, 'dist'), { data } = await load(dir, fakeFetch().fetch);
  data.animals.dog.label = '<img src=x onerror=alert(1)>'; data.others = ['"><script>x</script>'];
  await build({ out, data, problem: null, site });
  for (const f of ['index.html', 'dog/index.html']) assert.ok(!/<img|<script>x/.test(await readFile(join(out, f), 'utf8')));
});
