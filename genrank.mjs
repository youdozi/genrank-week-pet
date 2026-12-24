// GenRank API를 읽어 화면에 쓸 요약을 만든다. 원본 응답은 .cache에만 둔다.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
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

// 반려동물을 고르는 카테고리만. 농장, 야생, 승마처럼 집에서 키우지 않는 것은 뺀다.
const isPet = (c) => c.key.startsWith('animals-') && c.questions > 0 && !/farm|wild|horse/.test(c.key) && !/농장|야생|승마/.test(c.name_ko);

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

export const LIFE = /수명|\d+\s*년\s*(이상|정도|가까이|넘게|까지)?(을|를)?\s*(살|산다|삽니다|함께)/;
export const COST = /비용|\d\s*만\s*원|\d원/;

export function summarize(raw) {
  const animals = {}, others = [];
  let answers = 0;
  for (const cat of raw.categories) {
    const responses = cat.results.filter((r) => r.week_start === raw.week)
      .flatMap((r) => r.responses.filter((x) => x.status === 'ok' && x.week_start === raw.week).map((x) => ({ ...x, q: r.question })));
    answers += responses.length;
    const ranked = cat.week === raw.week ? cat.rankings : [];
    const used = new Set();
    for (const [id, { ai }] of Object.entries(ANIMALS)) {
      const hits = ai.category ? (ai.category.test(cat.key) ? ranked.slice(0, 1) : []) : ranked.filter((e) => ai.name.test(e.name));
      if (!hits.length || animals[id]) continue;
      const ids = new Set(hits.map((e) => e.id));
      ids.forEach((x) => used.add(x));
      const named = responses.filter((x) => x.entities.some((e) => ids.has(e.id)));
      if (!named.length) continue;
      const top = {};
      for (const x of named) top[x.q.slug] = { slug: x.q.slug, text: x.q.text, n: (top[x.q.slug]?.n ?? 0) + 1 };
      const { slug, text } = Object.values(top).sort((a, b) => b.n - a.n)[0];
      animals[id] = {
        label: hits[0].name, rank: hits[0].rank, category: { key: cat.key, name: cat.name }, question: { slug, text },
        models: new Set(named.map((x) => x.model_id)).size, modelsAsked: new Set(responses.map((x) => x.model_id)).size,
        answers: named.length, answersAsked: responses.length,
        life: named.filter((x) => LIFE.test(x.response_text)).length, cost: named.filter((x) => COST.test(x.response_text)).length,
      };
    }
    if (!Object.values(ANIMALS).some((a) => a.ai.category?.test(cat.key))) {
      others.push(...ranked.filter((e) => !used.has(e.id)).slice(0, 5).map((e) => e.name));
    }
  }
  return { week: raw.week, answers, animals, others: others.slice(0, 6), categories: raw.categories.map(({ key, name }) => ({ key, name })) };
}

const readJson = async (file) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

/** 새 주가 끝났을 때만 다시 읽는다. 실패하면 지난 요약을 쓰고 까닭을 함께 돌려준다. */
export async function loadWeek({ key, file, cacheDir, log = console.log, ...net }) {
  const saved = await readJson(file);
  if (!key) return { data: saved, problem: saved ? null : 'nokey' };
  try {
    const get = client({ key, ...net });
    const week = await latestWeek(get);
    if (saved?.week === week) { log(`${week} 주 자료가 이미 있어 다시 읽지 않습니다`); return { data: saved, problem: null }; }
    const raw = await fetchRaw(get, week);
    log(`읽은 카테고리: ${raw.categories.map((c) => `${c.name}(${c.key}) 질문 ${c.results.length}개`).join(', ') || '없음'}`);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(`${cacheDir}/${week}.json`, JSON.stringify(raw));
    const data = summarize(raw);
    // 빈 결과로 지난주 자료를 덮어쓰지 않는다
    if (!Object.keys(data.animals).length) return { data: saved, problem: 'empty' };
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(data, null, 1) + '\n');
    return { data, problem: null };
  } catch (e) {
    log(`경고: ${e.message}`);
    return { data: saved, problem: 'error' };
  }
}
