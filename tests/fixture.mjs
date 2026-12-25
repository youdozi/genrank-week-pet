// 2026-12-20 주 실제 응답과 같은 모양의 가짜 응답. 숫자와 답 글은 꾸몄고, 질문과 카테고리 이름마다 [시험용]을 붙인다.
export const KEY = 'grk_test_not_a_real_key';
export const WEEK = '2026-12-20';
const MODELS = ['anthropic/a', 'google/b', 'openai/c', 'serpapi/google-ai-overview', 'serpapi/naver-ai-mode', 'serpapi/naver-ai-overview'];
const cat = (key, name_ko, questions, parent_key = 'animals') => ({ key, name_ko, level: 2, geo_mode: 'country', parent_key, questions, regional_questions: 0, brands: 5, leaders: [] });
const CATEGORIES = [cat('animals', '[시험용] 동물', 5, null), cat('animals-dogs', '[시험용] 강아지', 2), cat('animals-cats', '[시험용] 고양이', 1),
  cat('animals-pets', '[시험용] 기타 반려동물', 2), cat('animals-farm', '[시험용] 농장 동물', 3), cat('animals-wildlife', '[시험용] 야생 동물', 3), cat('animals-plants', '[시험용] 식물 및 가드닝', 4), cat('products-toys', '[시험용] 장난감', 3)];
// 질문마다 나오는 이름. 실제처럼 기타 반려동물은 질문마다 동물이 다르고, 같은 동물이 두 이름으로 나오기도 한다.
const NAMES = {
  'animals-dogs-q1': ['가상견종', '다른견종'], 'animals-dogs-q2': ['가상견종', '다른견종'], 'animals-cats-q1': ['가상묘종'],
  'animals-pets-q1': ['구피', '베타피쉬'], 'animals-pets-q2': ['사랑앵무', '왕관앵무(코카틸, cockatiel)', '코카틸', '햄스터', '토끼', '레오파드 게코'],
};
const slugs = (key) => Object.keys(NAMES).filter((s) => s.startsWith(key + '-q'));
const entity = (name) => ({ id: `id-${name}`, slug: name, name });
const ranking = (key) => [...new Set(slugs(key).flatMap((s) => NAMES[s]))].map((name, i) => ({ ...entity(name), rank: i + 1, score: 10 - i, previous_rank: null }));
const question = (slug) => ({ id: slug, slug, text: `[시험용] ${slug} 질문`, status: 'active', replaced_by: null, region_id: null, intent: 'recommend', topic: 'test', categories: [] });
const TEXT = ['시험용 답. 수명은 보통 5~10년 정도입니다.', '시험용 답. 수명이 짧은 편이고 미용비가 듭니다.', '시험용 답. 한 달 3만 원쯤 듭니다. 비용을 확인하세요.',
  '시험용 답. 2026년 인기 순위입니다.', '시험용 답. [1]\n\n[1] [[종류] 수명 10년 사는 동물 비용 5만원](https://example.test/a)', '시험용 답.'];
const result = (slug, week) => ({
  question: question(slug), week_start: week, methodology_version: 1, models: MODELS.map((model_id) => ({ model_id, name: `[시험용] ${model_id}` })), cells_4w: [], entities: NAMES[slug].map(entity),
  responses: MODELS.map((model_id, m) => ({
    model_id, measured_at: `${week}T00:00:00Z`, week_start: week, route: 'api', search_location: 'KR', status: m === 5 && slug === 'animals-dogs-q2' ? 'empty' : 'ok', response_text: TEXT[m],
    entities: NAMES[slug].filter((_, i) => i <= m + 3).map((name, i) => ({ ...entity(name), rank: i + 1, role: 'answer' })), citations: [],
  })),
});
export function body(url, { week = WEEK, empty = false } = {}) {
  const u = new URL(url), p = u.pathname.replace('/api/v2', ''), key = p.split('/')[2];
  if (p === '/runs') return { runs: [{ week_start: '2026-12-27', scope: 'national', status: 'running' }, { week_start: week, scope: 'national', status: 'completed' }, { week_start: '2026-12-13', scope: 'national', status: 'completed' }] };
  if (p === '/categories') return { total: CATEGORIES.length, categories: empty ? [] : CATEGORIES };
  if (p.endsWith('/rankings')) return { week_start: week, rankings: ranking(key) };
  if (p.endsWith('/questions')) return { questions: slugs(key).map(question), total: slugs(key).length };
  if (p === '/questions/results') return { results: u.searchParams.get('slugs').split(',').map((s) => result(s, week)), missing: [], unchanged: [] };
  throw new Error(`가짜 응답이 없는 경로: ${p}`);
}
export const reply = (json, status = 200, headers = {}) => new Response(JSON.stringify(json), { status, headers });
export function fakeFetch(options = {}) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return reply(body(url, options)); };
  return { fetch, calls };
}
