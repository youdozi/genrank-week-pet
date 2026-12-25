import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AMOUNT, COST, LIFE, client, loadWeek, GROOM } from '../genrank.mjs';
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
  // 식물, 농장, 야생은 읽지 않는다
  assert.deepEqual([...new Set(calls.map((c) => c.url.match(/categories\/([\w-]+)/)?.[1]).filter(Boolean))], ['animals-dogs', 'animals-cats', 'animals-pets']);
  // 강아지는 두 질문을 한 묶음으로(빈 답 1개 빼고 11편), 나머지는 질문마다 센다. 출처 제목의 글은 세지 않는다
  assert.deepEqual(data.topics.map((t) => [t.key, t.answers, t.life, t.amount, t.cost]), [['animals-dogs', 11, 2, 2, 4], ['animals-cats', 6, 1, 1, 2], ['animals-pets-q1', 6, 1, 1, 2], ['animals-pets-q2', 6, 1, 1, 2]]);
  assert.deepEqual(data.total, { answers: 29, life: 5, amount: 5, cost: 10 });
  // 질문 하나씩 센 값을 더하면 묶음의 값이 되고, 이름의 GenRank 주소(slug)도 남긴다
  for (const t of data.topics) for (const k of ['answers', 'life', 'amount', 'cost']) assert.equal(t.each.reduce((n, q) => n + q[k], 0), t[k], `${t.key} ${k}`);
  assert.deepEqual(data.topics[0].each.map((q) => q.slug), ['animals-dogs-q1', 'animals-dogs-q2']); assert.equal(data.animals.dog.slug, '가상견종');
  // AI마다 센 답을 더하면 전체와 같다. 이름 순서다
  assert.deepEqual(data.models.map((m) => [m.name.slice(6), m.answers, m.life, m.amount]), [['anthropic/a', 5, 5, 0], ['google/b', 5, 0, 0], ['openai/c', 5, 0, 5], ['serpapi/google-ai-overview', 5, 0, 0], ['serpapi/naver-ai-mode', 5, 0, 0], ['serpapi/naver-ai-overview', 4, 0, 0]]);
  assert.equal(data.animals.dog.label, '가상견종'); assert.equal(data.animals.dog.answers, 11);
  assert.equal(data.animals.cockatiel.answers, 6); // 두 이름으로 나와도 답 하나는 한 번
  assert.equal(data.animals.gecko.answers, 4); assert.equal(data.animals.guppy.topic, 'animals-pets-q1');
  assert.deepEqual(data.others, ['베타피쉬']);
  assert.ok(calls.every((c) => c.init.headers.Authorization === `Bearer ${KEY}` && !c.url.includes(KEY) && c.url.includes('language=ko')));
  const before = calls.length;
  await load(dir, fetch);
  assert.equal(calls.length, before + 1); // /runs만
  await rm(join(dir, 'data'), { recursive: true });
  const again = calls.length; assert.deepEqual((await load(dir, fetch)).data, data);
  assert.equal(calls.length, again + 1); // 요약이 없어도 받아 둔 원본으로 다시 센다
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

test('답 글에서 햇수, 금액, 돈 이야기를 가려낸다', () => {
  for (const x of ['수명은 보통 5~10년 정도', '수명: 약 15~20년 이상', '15~20년 정도 사는 편', '수명이 길어 50년 이상 살기도', '오래 삽니다(10년~20년 이상)', '10년 이상 삽니다']) assert.match(x, LIFE);
  for (const x of ['수명이 짧은 편', '3년 전에 나온', '2026년 인기 동물', '2년 연속 1위', '10년 보증', '2025년 조사에서 함께 사는']) assert.doesNotMatch(x, LIFE);
  for (const x of ['5만 원', '30,000원', '월 10만원']) assert.match(x, AMOUNT);
  for (const x of ['3가지 원칙', '1수조 원칙', '동물원']) assert.doesNotMatch(x, AMOUNT);
  for (const x of ['초기 비용이', '미용비가 높음', '예상치 못한 병원비']) assert.match(x, COST);
  for (const x of ['나비 모양', '치즈태비', '준비']) assert.doesNotMatch(x, COST);
});

const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

test('결과물: 키가 없고, 페이지마다 제목, 설명, 그림, 출처가 있다', async (t) => {
  const dir = await temp(t), out = join(dir, 'dist'), logs = [];
  const { data, problem } = await load(dir, fakeFetch().fetch, { log: (x) => logs.push(x) });
  await build({ out, data, checked: data, problem, site });
  for (const f of [...await files(out), join(dir, 'data', 'week.json')]) assert.ok(!(await readFile(f)).includes(KEY), f);
  assert.ok(!logs.join().includes(KEY));
  const titles = new Set();
  for (const id of ['', ...Object.keys(ANIMALS)]) {
    const html = await readFile(join(out, id, 'index.html'), 'utf8');
    titles.add(html.match(/<title>(.+?)<\/title>/)[1]);
    assert.match(html, /<meta name="description" content=".{40,}">/);
    assert.match(html, /og:image" content="https:\/\/example\.test\/og\/\w+\.png"/);
    assert.match(html, /출처: <a href="https:\/\/www\.genrank\.com/); assert.match(html, /2026년 12월 20일 주 측정/);
    assert.match(html, /genrank\.com\/ko-kr\/[cq]\/animals-/); assert.ok(!/noindex/.test(html));
  }
  assert.equal(titles.size, 9);
});

test('새 주의 햇수와 금액은 대조하기 전에는 화면에 나오지 않는다', async (t) => {
  const out = join(await temp(t), 'dist'), { data: checked } = await load(await temp(t), fakeFetch().fetch);
  const data = structuredClone(checked); data.week = '2026-12-27';
  for (const x of [data.total, ...data.topics, ...data.models]) Object.assign(x, { life: 991, amount: 992, cost: 993 });
  await build({ out, data, checked, problem: null, site });
  for (const f of await files(out)) if (f.endsWith('.html')) assert.doesNotMatch(await readFile(f, 'utf8'), /99[123]/, f);
  const html = await readFile(join(out, 'index.html'), 'utf8');
  assert.match(html, /class="intro stat">[^]*몇 년을 사는지 적은 답은 <b>5편<\/b>[^]*2026년 12월 20일 주 측정<\/p><\/div>/); // 센 숫자는 대조한 주
  assert.match(html, /class="picks">[^]*2026년 12월 27일 주 측정/); // 추천한 동물은 새 주
});

test('대조를 마친 주: AI마다 센 값과 질문마다 센 값의 합이 모두 72편, 3편, 0편이다', async (t) => {
  const checked = JSON.parse(await readFile(new URL('../data/checked.json', import.meta.url), 'utf8'));
  const sum = (list) => ['answers', 'life', 'amount'].map((k) => list.reduce((n, x) => n + x[k], 0));
  assert.equal(checked.week, '2026-12-20'); // 새 주를 대조해 바꾸면 아래 숫자도 함께 고친다
  for (const list of [[checked.total], checked.models, checked.topics]) assert.deepEqual(sum(list), [72, 3, 0]);
  // 답 원문을 읽어 확인한 값
  assert.deepEqual(checked.models.filter((m) => m.life).map((m) => [m.name, m.life]), [['Claude Haiku 5.5', 1], ['Gemini 3.5 Flash-Lite', 1], ['Google AI Overviews', 1]]);
  const out = join(await temp(t), 'dist'); await build({ out, data: checked, checked, problem: null, site });
  const html = await readFile(join(out, 'index.html'), 'utf8');
  for (const m of checked.models) assert.ok(html.includes(m.name));
  assert.match(html, /수명이나 비용을 묻지는 않았습니다\. GenRank\.com이 발표한 결과가 아니라, 이 게임이 답 글에서 센 숫자/); assert.match(html, /어느 AI가 더 나은지 매긴 것이 아닙니다/);
});

test('대조를 마친 주: 강아지 답 36편 중 34편에 푸들, 털 질문의 답 6편은 모두 푸들과 빗질을 말한다', async (t) => {
  const checked = JSON.parse(await readFile(new URL('../data/checked.json', import.meta.url), 'utf8')), dogs = checked.topics.find((x) => x.key === 'animals-dogs');
  // 답 원문을 읽어 확인한 값. 34는 크기를 나눈 이름을 합친 값이라 순위의 이름별 값 24와 다르다
  assert.deepEqual(dogs.merged, { name: '푸들', answers: 34 }); assert.equal(checked.animals.dog.answers, 24);
  assert.deepEqual(dogs.hair, { slug: 'dogs-best-general', text: '털 잘 안 빠지는 강아지 품종 추천해 줘', answers: 6, named: 6, groom: 6 });
  const out = join(await temp(t), 'dist'); await build({ out, data: checked, checked, problem: null, site });
  const html = await readFile(join(out, 'index.html'), 'utf8'), dog = await readFile(join(out, 'dog/index.html'), 'utf8');
  assert.match(html, /이 주의 강아지 질문 6개에 AI 6곳이 쓴 답 36편 가운데 <strong>34편<\/strong>에 푸들이 나옵니다[^]*ko-kr\/q\/dogs-best-general[^]*답 6편은 모두 푸들을 꼽았고, 6편 모두 빗질이나 미용이 필요하다고/);
  assert.match(html, /이름 하나로 센 값이라 서로 다릅니다[^]*늘 푸들을 권한다는 뜻은 아닙니다[^]*모든 개가 그렇지는 않습니다/);
  assert.match(dog, /빗질<\/th><td>정기적으로 빗겨[^]*얼마나 자주인지는 자료에 없습니다[^]*routine-health-care-of-dogs/); assert.match(dog, /36편 가운데 34편에 푸들이 나옵니다/);
  // 털 질문이 없는 주나 모두가 그렇게 쓰지 않은 주에는 이 발견이 나오지 않는다
  const other = structuredClone(checked); other.topics[0].hair.groom = 5; await build({ out, data: other, checked: other, problem: null, site });
  assert.doesNotMatch(await readFile(join(out, 'index.html'), 'utf8'), /id="hair"|빗질이나 미용이 필요하다고/);
});

test('빗질과 미용을 말한 답만 세고, 출처 링크의 제목은 세지 않는다', () => {
  for (const yes of ['자주 빗겨 줘야 합니다', '매일 빗질이 필요', '정기적인 미용이 필수', '주기적인 스트리핑']) assert.match(yes, GROOM);
  for (const no of ['털이 적게 빠집니다', '산책을 자주 해 주세요']) assert.doesNotMatch(no, GROOM);
});

test('자료가 없을 때: 순위처럼 보이는 숫자 없이 까닭을 적는다', async (t) => {
  const out = join(await temp(t), 'dist');
  for (const problem of ['nokey', 'error', 'empty']) {
    await build({ out, data: null, problem, site });
    const html = await readFile(join(out, 'index.html'), 'utf8');
    assert.ok(!/편 중|genrank\.com\/ko-kr\/c\//.test(html)); assert.match(html, /class="notice" id="data-state">[^<]*(않았습니다|못했습니다)/);
  }
  assert.equal(choices(null).length, 8);
});

test('API가 준 글자는 태그가 되지 않는다', async (t) => {
  const dir = await temp(t), out = join(dir, 'dist'), { data } = await load(dir, fakeFetch().fetch);
  data.animals.dog.label = '<img src=x onerror=alert(1)>'; data.others = ['"><script>x</script>'];
  await build({ out, data, checked: data, problem: null, site });
  for (const f of ['index.html', 'dog/index.html']) assert.ok(!/<img|<script>x/.test(await readFile(join(out, f), 'utf8')));
});
