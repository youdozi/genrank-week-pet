// API 문서(v2.13.1)의 응답 모양을 따른 가짜 응답. 실제 순위가 아니다. 이름마다 [시험용]을 붙인다.
export const KEY = 'grk_test_not_a_real_key';
export const WEEK = '2026-12-20';
const MODELS = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `fake/model-${x}`);
const cat = (key, name_ko, questions, parent_key = 'animals') => ({ key, name_ko, level: 2, geo_mode: 'country', parent_key, questions, regional_questions: 0, brands: 5, leaders: [] });
const CATEGORIES = [cat('animals', '[시험용] 동물', 9, null), cat('animals-dogs', '[시험용] 강아지', 2), cat('animals-cats', '[시험용] 고양이', 1),
  cat('animals-pets', '[시험용] 기타 반려동물', 2), cat('animals-farm', '[시험용] 농장 동물', 3), cat('animals-wildlife', '[시험용] 야생 동물', 3), cat('products-toys', '[시험용] 장난감', 3)];
const NAMES = {
  'animals-dogs': ['가상견종', '다른견종'], 'animals-cats': ['가상묘종'],
  'animals-pets': ['햄스터', '구피', '사랑앵무', '레오파드 게코', '토끼', '코카틸'],
};
const entity = (key, name, i) => ({ id: `${key}-${i}`, slug: `${key}-${i}`, name });
const ranking = (key) => NAMES[key].map((name, i) => ({ ...entity(key, name, i), rank: i + 1, score: 10 - i, previous_rank: null }));
const questions = (key) => [1, 2].map((n) => ({ id: `${key}-q${n}`, slug: `${key}-q${n}`, text: `[시험용] ${key} 질문 ${n}`, status: 'active', region_id: null }));
const result = (slug, week) => {
  const key = slug.replace(/-q\d$/, ''), list = NAMES[key].map((n, i) => entity(key, n, i));
  return {
    question: { slug, text: `[시험용] ${key} 질문 ${slug.at(-1)}`, status: 'active' }, week_start: week,
    responses: MODELS.map((model_id, m) => ({
      model_id, week_start: week, status: m === 5 && slug.endsWith('2') ? 'empty' : 'ok',
      response_text: m === 0 ? '시험용 답. 수명은 짧습니다. 한 달 3만 원쯤 듭니다.' : '시험용 답.',
      entities: list.filter((_, i) => i <= m).map((e, i) => ({ ...e, rank: i + 1, role: 'answer' })), citations: [],
    })),
  };
};
export function body(url, { week = WEEK, empty = false } = {}) {
  const u = new URL(url), p = u.pathname.replace('/api/v2', ''), key = p.split('/')[2];
  if (p === '/runs') return { runs: [{ week_start: '2026-12-27', scope: 'national', status: 'running' }, { week_start: week, scope: 'national', status: 'completed' }, { week_start: '2026-12-13', scope: 'national', status: 'completed' }] };
  if (p === '/categories') return { total: CATEGORIES.length, categories: empty ? [] : CATEGORIES };
  if (p.endsWith('/rankings')) return { week_start: week, rankings: ranking(key) };
  if (p.endsWith('/questions')) return { questions: questions(key), total: 2 };
  if (p === '/questions/results') return { results: u.searchParams.get('slugs').split(',').map((s) => result(s, week)), missing: [], unchanged: [] };
  throw new Error(`가짜 응답이 없는 경로: ${p}`);
}
export const reply = (json, status = 200, headers = {}) => new Response(JSON.stringify(json), { status, headers });
export function fakeFetch(options = {}) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return reply(body(url, options)); };
  return { fetch, calls };
}
