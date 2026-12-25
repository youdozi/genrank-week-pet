// GenRank API를 읽어 화면에 쓸 요약을 만든다. 원본 응답은 .cache에만 둔다.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ANIMALS } from './src/animals.js';

const BASE = 'https://www.genrank.com/api/v2';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function client({ key, fetch = globalThis.fetch, sleep = wait, timeout = 20000 }) {
  return async function get(path, query = {}) {
    const url = `${BASE}${path}?${new URLSearchParams({ language: 'ko', ...query })}`;
    for (let attempt = 0; ; attempt++) {
      let res, body;
      try {
        res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(timeout), redirect: 'error' });
        body = await res.json();
      } catch (e) {
        if (attempt < 1) { await sleep(2000); continue; }
        throw new Error(`GenRank ${path}: ${e.name === 'TimeoutError' ? '응답이 늦어 멈췄습니다' : '연결하거나 읽지 못했습니다'}`);
      }
      const retry = Number(res.headers.get('retry-after')) || 5;
      if (res.ok) {
        // 분당 한도를 다 쓰면 다음 분까지 기다린다
        const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now();
        if (res.headers.get('x-ratelimit-remaining') === '0' && reset > 0) await sleep(Math.min(reset, 60000) + 500);
        return body;
      }
      if (attempt < 2 && (res.status === 429 || res.status === 503) && retry <= 60) { await sleep(retry * 1000); continue; }
      throw new Error(`GenRank ${path}: ${res.status} ${body?.code ?? ''}`);
    }
  };
}

// 반려동물을 고르는 카테고리만. 농장, 야생, 승마와, 동물 아래에 함께 묶인 식물은 뺀다.
const isPetKey = (c) => c.key.startsWith('animals-') && !/farm|wild|horse|plant/.test(c.key);
const isPet = (c) => isPetKey(c) && c.questions > 0 && !/농장|야생|승마|식물/.test(c.name_ko);

export async function latestWeek(get) {
  const { runs } = await get('/runs', { weeks: 4 });
  const week = runs.filter((r) => r.status === 'completed' && r.scope === 'national').map((r) => r.week_start).sort().at(-1);
  if (!week) throw new Error('GenRank /runs: 끝난 측정 주가 없습니다');
  return week;
}

export async function fetchRaw(get, week) {
  const { categories } = await get('/categories');
  const pets = categories.filter(isPet).filter((c, _, all) => !all.some((x) => x.parent_key === c.key));
  const raw = { week, categories: [] };
  let left = 60; // 기본 키의 하루 한도 100건 안에 머문다
  for (const c of pets) {
    const { rankings, week_start } = await get(`/categories/${c.key}/rankings`, { limit: 50 });
    const { questions } = await get(`/categories/${c.key}/questions`, { limit: 200 });
    const slugs = questions.filter((q) => q.status === 'active' && !q.region_id).slice(0, Math.min(15, left)).map((q) => q.slug);
    left -= slugs.length;
    const results = slugs.length ? (await get('/questions/results', { slugs: slugs.join(',') })).results : [];
    raw.categories.push({ key: c.key, name: c.name_ko, week: week_start, rankings, results });
  }
  return raw;
}

/** 답 끝과 중간의 출처 링크를 뺀다. 링크 제목의 "수명", "비용"은 AI가 한 말이 아니다. */
const said = (text) => text.replace(/\[(?:[^[\]]|\[[^\]]*\])*\]\([^)]*\)/g, '');
const SPAN = String.raw`(?<!\d)\d{1,2}\s*년?\s*(?:[~∼–-]\s*\d{1,2}\s*)?년(?!\s*(?:연속|전|째|생|동안))`;
/** 몇 년 사는지 숫자로 적었나. "수명이 짧다"처럼 햇수가 없는 말은 세지 않는다. */
export const LIFE = new RegExp(`(?:수명|(?:살|삽니다|산다|사는)\\()[^\\n.]{0,20}?${SPAN}|${SPAN}[^\\n.,]{0,6}(?:살|삽|산다|사는)`);
/** 드는 돈을 금액으로 적었나 */
export const AMOUNT = /\d\s*[십백천만]*\s*원(?![칙인형점])/;
/** 금액은 없어도 돈이 든다고 했나 */
export const COST = /비용|(?:미용|병원|의료|치료|생활|유지|식|사료|수술)비(?![가-힣]*율)|분양가/;
/** 빗질이나 미용을 말했나 */
export const GROOM = /빗질|빗겨|빗어|미용|스트리핑/;
const counts = (list) => {
  const n = (re) => list.filter((x) => re.test(said(x.response_text))).length;
  return { answers: list.length, life: n(LIFE), amount: n(AMOUNT), cost: n(COST) };
};

/**
 * 동물마다 이름을 부른 답을, 물음 묶음(topic)마다 햇수와 금액을 적은 답을 센다.
 * 개와 고양이는 카테고리 전체가 한 묶음, 나머지는 질문 하나가 한 묶음이다.
 */
export function summarize(raw) {
  const animals = {}, topics = [], others = [], all = [], names = {};
  for (const cat of raw.categories.filter(isPetKey)) {
    for (const m of cat.results.flatMap((r) => r.models)) names[m.model_id] = m.name;
    const responses = cat.results.filter((r) => r.week_start === raw.week)
      .flatMap((r) => r.responses.filter((x) => x.status === 'ok' && x.week_start === raw.week).map((x) => ({ ...x, q: r.question })));
    all.push(...responses);
    const ranked = cat.week === raw.week ? cat.rankings : [];
    const whole = Object.values(ANIMALS).some((a) => a.ai.category?.test(cat.key));
    const group = (x) => (whole ? cat.key : x.q.slug);
    for (const key of new Set(responses.map(group))) {
      const list = responses.filter((x) => group(x) === key), { slug, text } = list[0].q;
      // each: 질문 하나씩 센 값. 화면에서 숫자마다 그 질문의 GenRank 페이지로 잇는다
      const each = [...Map.groupBy(list, (x) => x.q.slug)].map(([slug, answers]) => ({ slug, text: answers[0].q.text, ...counts(answers) }));
      topics.push({ key, ...(whole ? { category: cat.name, questions: each.length } : { question: text, slug }), ...counts(list), each });
    }
    const used = new Set();
    for (const [id, { ai }] of Object.entries(ANIMALS)) {
      const hits = ai.category ? (ai.category.test(cat.key) ? ranked.slice(0, 1) : []) : ranked.filter((e) => ai.name.test(e.name));
      if (!hits.length || animals[id]) continue;
      const ids = new Set(hits.map((e) => e.id));
      ids.forEach((x) => used.add(x));
      const named = responses.filter((x) => x.entities.some((e) => ids.has(e.id)));
      if (!named.length) continue;
      const times = Map.groupBy(named, (x) => x.q.slug);
      const [slug, most] = [...times].sort((a, b) => b[1].length - a[1].length)[0];
      const topic = group(most[0]);
      animals[id] = {
        label: hits[0].name, slug: hits[0].slug, topic, answers: named.filter((x) => group(x) === topic).length,
        category: { key: cat.key, name: cat.name }, question: { slug, text: most[0].q.text },
      };
    }
    // 개 카테고리만: 가장 많이 부른 이름을 크기 구분까지 합쳐 다시 세고(토이 푸들, 스탠다드 푸들도 푸들), 털 빠짐을 물은 질문의 답이 빗질과 미용을 말했는지 센다.
    // 순위의 이름별 값(animals.dog.answers)과 세는 법이 다르므로 화면에 그렇게 적는다. 답을 읽어 대조한 주에만 보인다
    if (ANIMALS.dog.ai.category.test(cat.key) && animals.dog?.topic === cat.key) {
      const name = animals.dog.label, has = (x) => x.entities.some((e) => e.name.includes(name)), topic = topics.find((t) => t.key === cat.key);
      const hair = topic.each.find((q) => /털.*(안|덜) ?빠지|털 ?빠짐/.test(q.text)), asked = hair ? responses.filter((x) => x.q.slug === hair.slug) : [];
      topic.merged = { name, answers: responses.filter(has).length };
      if (hair) topic.hair = { slug: hair.slug, text: hair.text, answers: asked.length, named: asked.filter(has).length, groom: asked.filter((x) => GROOM.test(said(x.response_text))).length };
    }
    if (!whole) others.push(...ranked.filter((e) => !used.has(e.id)).slice(0, 5).map((e) => e.name));
  }
  // AI마다 센 답. 이름 순서로 두어 순위처럼 보이지 않게 한다
  const models = Object.keys(names).map((id) => ({ name: names[id], ...counts(all.filter((x) => x.model_id === id)) })).filter((m) => m.answers).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { week: raw.week, total: counts(all), models, topics, animals, others: others.slice(0, 6) };
}

const readJson = async (file) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

/** 새 주가 끝났을 때만 다시 읽는다. 실패하면 지난 요약을 쓰고 까닭을 함께 돌려준다. */
export async function loadWeek({ key, file, cacheDir, log = console.log, ...net }) {
  const saved = await readJson(file);
  if (!key) return { data: saved, problem: saved ? null : 'nokey' };
  try {
    const get = client({ key, ...net });
    const week = await latestWeek(get);
    const cache = `${cacheDir}/${week}.json`;
    let raw = await readJson(cache); // 받아 둔 응답이 있으면 다시 받지 않고 세기만 한다
    if (raw || saved?.week === week) log(`${week} 주 자료가 이미 있어 다시 읽지 않습니다`);
    if (!raw && saved?.week === week) return { data: saved, problem: null };
    raw ??= await fetchRaw(get, week);
    log(`읽은 카테고리: ${raw.categories.map((c) => `${c.name}(${c.key}) 질문 ${c.results.length}개`).join(', ') || '없음'}`);
    const data = summarize(raw);
    // 빈 결과는 저장하지 않는다. 지난주 자료도 덮어쓰지 않는다
    if (!Object.keys(data.animals).length) return { data: saved, problem: 'empty' };
    await mkdir(cacheDir, { recursive: true });
    await writeFile(cache, JSON.stringify(raw));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(data, null, 1) + '\n');
    return { data, problem: null };
  } catch (e) {
    log(`경고: ${e.message}`);
    return { data: saved, problem: 'error' };
  }
}

// npm run data: 자료만 받는다. 받지 못하면 실패로 끝내 자동 배포를 멈춘다.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const at = (p) => new URL(p, import.meta.url).pathname;
  const { problem } = await loadWeek({ key: process.env.GENRANK_API_KEY?.trim(), file: at('./data/week.json'), cacheDir: at('./.cache') });
  if (problem || !process.env.GENRANK_API_KEY) { console.error(`자료를 받지 못했습니다: ${problem ?? 'nokey'}`); process.exitCode = 1; }
}
