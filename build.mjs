import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { ANIMALS, CHECKED, FIELDS, SOURCES } from './src/animals.js';
import { GLYPHS, PETS, dots, rows } from './src/sprites.js';
import { loadWeek } from './genrank.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const GR = 'https://www.genrank.com/ko-kr';
const TITLE = '일주일만 키워 봐';
const weekText = (w) => { const [y, m, d] = w.split('-').map(Number); return `${y}년 ${m}월 ${d}일 주`; };
const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;

const path = (list) => list.map(([x, y]) => `M${x} ${y}h.86v.86h-.86z`).join('');
function titleDots() {
  let x = 0; const out = [];
  for (const c of TITLE) { if (c === ' ') { x += 5; continue; } for (const [dx, dy] of dots(GLYPHS[c])) out.push([x + dx, dy]); x += 13; }
  return { list: out, w: x - 2 };
}
const T = titleDots();
const titleSvg = `<svg viewBox="0 0 ${T.w} 11" role="img" aria-label="${TITLE}"><path d="${path(T.list)}"/></svg>`;
const petSvg = (id) => `<svg class="pet" viewBox="0 0 24 21" aria-hidden="true"><path d="${path(dots(PETS[id]))}"/></svg>`;

/** 공유 그림. 외부 도구 없이 색 네 가지짜리 PNG를 쓴다. */
export function png(id) {
  const W = 1200, H = 630, px = Buffer.alloc((W + 1) * H);
  const rect = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) px.fill(c, j * (W + 1) + 1 + x, j * (W + 1) + 1 + x + w); };
  const put = (list, X, Y, k, c) => { for (const [x, y] of list) rect(X + x * k, Y + y * k, k - 1, k - 1, c); };
  put(T.list, Math.round((W - T.w * 11) / 2), 48, 11, 1);
  rect(300, 210, 600, 380, 2); rect(330, 236, 540, 328, 3);
  put(dots(PETS[id]), Math.round(600 - rows(PETS[id])[0].length * 7), 262, 14, 1);
  const chunk = (type, data) => {
    const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4);
    n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 3;
  const palette = Buffer.from('f5c518' + '1d2a1b' + 'd23c26' + 'a9b795', 'hex');
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('PLTE', palette), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}

const page = ({ site, url, root, title, desc, image, body, cls }) => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(site + url)}">
<meta property="og:image" content="${esc(site + image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f5c518">
<link rel="canonical" href="${esc(site + url)}">
<link rel="icon" href="${root}icon.svg">
<link rel="stylesheet" href="${root}style.css">
</head>
<body class="${cls}">
${body}
</body>
</html>
`;

const PROBLEM = {
  nokey: () => 'GenRank.com 자료를 아직 읽지 않았습니다. AI가 부른 정도 없이, 돌봄 자료를 확인한 동물만 보여 줍니다.',
  error: (d) => (d ? `새 측정을 읽지 못해 ${weekText(d.week)} 자료를 보여 줍니다.` : 'GenRank.com 자료를 읽지 못했습니다. AI가 부른 정도 없이, 돌봄 자료를 확인한 동물만 보여 줍니다.'),
  empty: (d) => (d ? `새 측정에 이 동물들이 없어 ${weekText(d.week)} 자료를 보여 줍니다.` : '이번 주 AI 답에서 우리가 돌봄 자료를 확인한 동물을 찾지 못했습니다. 확인한 동물을 모두 보여 줍니다.'),
};
export function choices(data) {
  const ids = Object.keys(ANIMALS);
  if (!data) return ids.sort((a, b) => ANIMALS[a].name.localeCompare(ANIMALS[b].name, 'ko'));
  return ids.filter((id) => data.animals[id]).sort((a, b) => data.animals[b].models - data.animals[a].models || data.animals[b].answers - data.animals[a].answers);
}
const credit = (data, links) => `<p class="credit">출처: ${link('https://www.genrank.com/ko-kr', 'GenRank.com')}, ${weekText(data.week)} 측정. ${links}</p>`;
const calledAs = (id, a) => (a.label === ANIMALS[id].name || !ANIMALS[id].ai.category ? '' : `${a.label} `);

function finding(data) {
  const list = Object.values(data.animals), sum = (k) => list.reduce((n, a) => n + a[k], 0);
  const cats = [...new Map(list.map((a) => [a.category.key, a.category])).values()];
  return `<section class="finding" aria-labelledby="finding">
<h2 id="finding">AI가 이 동물을 추천할 때 몇 년을 사는지도 말했을까요?</h2>
<p class="big">이 동물들을 부른 답 ${sum('answers')}번 가운데 수명을 말한 답은 <strong>${sum('life')}번</strong>, 돈 이야기를 한 답은 <strong>${sum('cost')}번</strong>입니다.</p>
<table><thead><tr><th scope="col">동물</th><th scope="col">부른 답</th><th scope="col">수명을 말함</th><th scope="col">실제 수명</th></tr></thead><tbody>
${choices(data).map((id) => { const a = data.animals[id], y = ANIMALS[id].years; return `<tr><th scope="row">${link(`${id}/`, ANIMALS[id].name)}</th><td>${a.answers}</td><td>${a.life}</td><td>${y ? (y[0] === y[1] ? `약 ${y[0]}년` : `${y[0]}~${y[1]}년`) : '확인 못 함'}</td></tr>`; }).join('\n')}
</tbody></table>
<p class="small">답 글에서 ‘수명’이나 ‘몇 년을 산다’, 비용과 금액이 적힌 것을 규칙으로 셌습니다. 한 답이 여러 동물을 부르면 동물마다 셉니다. 개와 고양이는 가장 많이 부른 품종으로 셉니다. 많이 불렸다고 키우기 좋은 동물이라는 뜻은 아닙니다.</p>
${credit(data, cats.map((c) => link(`${GR}/c/${c.key}`, c.name)).join(', '))}
${data.others.length ? `<p class="small">AI가 불렀지만 돌봄 자료를 아직 확인하지 않아 고를 수 없는 이름: ${data.others.map(esc).join(', ')}</p>` : ''}
</section>`;
}

function home({ data, problem, site }) {
  const ids = choices(data);
  const state = problem ? PROBLEM[problem](data) : '';
  const picks = ids.map((id, i) => {
    const a = data?.animals[id];
    return `<li><button type="button" data-pet="${id}" aria-pressed="${i === 0}">${petSvg(id)}<b>${esc(ANIMALS[id].name)}</b>${a ? `<span>${esc(calledAs(id, a))}AI ${a.modelsAsked}곳 중 ${a.models}곳</span>` : ''}</button></li>`;
  }).join('\n');
  return page({
    site, url: '/', root: '', cls: 'home', image: `/og/${ids[0]}.png`,
    title: `${TITLE}: 반려동물을 조르는 아이에게 먼저 건네는 게임기`,
    desc: `${data ? 'AI가 추천한 ' : ''}동물을 데려오기 전에 일주일만 돌봐 보세요. ${ids.map((id) => ANIMALS[id].name).join(', ')}의 실제 먹이와 청소 주기로 움직이고, 7일 뒤 통지표가 나옵니다.`,
    body: `<header class="card-top"><i class="hole" aria-hidden="true"></i><h1>${titleSvg}</h1>
<p>동물을 키우자고 조르는 아이에게 먼저 건네는 일주일. ${data ? 'AI가 추천한' : '고른'} 동물이 진짜 하루에 맞춰 밥때를 알립니다.</p></header>
<main>
<div class="toy">
<section id="device" class="device" aria-label="게임기">
<i class="handle" aria-hidden="true"></i>
<div class="shell">
<div class="screen">
<p class="line"><span id="when">누구를 깨울까요?</span><b id="mode"></b></p>
<canvas id="lcd" width="432" height="276" role="img" aria-label="알 도트 그림"></canvas>
<p class="line" id="picked"></p>
<p id="status" role="status">고르기로 동물을 바꾸고, 하기를 누르세요</p>
</div>
<div class="buttons">
<button type="button" data-press="pick"><i></i>고르기</button>
<button type="button" data-press="do"><i></i>하기</button>
<button type="button" data-press="stop"><i></i>그만</button>
</div>
</div>
</section>
<noscript><p class="notice">이 게임은 자바스크립트가 있어야 움직입니다. 아래 동물별 돌봄 자료는 그대로 읽을 수 있습니다.</p></noscript>
<div class="extras">
<button type="button" id="quick">2분 만에 빨리 보기</button>
<button type="button" id="quick-end" hidden>빨리 보기 끝내기</button>
<button type="button" id="sound" aria-pressed="false">소리 켜기</button>
<button type="button" id="reset" hidden>처음부터</button>
</div>
<p id="notice" class="notice" role="alert" hidden></p>
<section id="away" class="away" aria-labelledby="away-title" hidden><h2 id="away-title"></h2><ul id="away-list"></ul></section>
<section id="names" aria-labelledby="names-title">
<h2 id="names-title">${data ? '이번 주 AI가 부른 동물' : '깨울 수 있는 동물'}</h2>
${state ? `<p class="notice">${esc(state)}</p>` : ''}
<ul class="picks">
${picks}
</ul>
${data ? credit(data, '많이 부른 순서이고, 키우기 좋은 순서가 아닙니다.') : ''}
</section>
<p id="week-state" class="small" role="status" data-week="${esc(data?.week ?? '')}"></p>
</div>
<div class="paper">
<section id="report" class="report" aria-labelledby="report-title" hidden>
<p id="report-kind" class="stamp"></p>
<h2 id="report-title">일주일 통지표</h2>
<p>함께 지낸 동물: <b id="report-name"></b></p>
<p id="report-end"></p>
<table><thead><tr><th scope="col">돌봄</th><th scope="col">지킴</th><th scope="col">빠뜨림</th></tr></thead><tbody id="report-rows"></tbody></table>
<h3>진짜로 데려오면</h3>
<p><label>아이 나이 <select id="age">${Array.from({ length: 14 }, (_, i) => `<option value="${i + 4}"${i === 5 ? ' selected' : ''}>${i + 4}살</option>`).join('')}</select></label></p>
<p id="report-years"></p>
<p id="report-cost"></p>
<h3>저녁 먹으며 함께 정할 질문</h3>
<ol id="report-questions"></ol>
<div class="next">
<button type="button" id="share">가족에게 보내기</button>
<a id="report-care" href="#care">돌봄 자료 보기</a>
<a href="https://www.animal.go.kr/">입양 정보 보기 (국가동물보호정보시스템)</a>
</div>
<p id="share-note" role="status"></p>
</section>
${data ? finding(data) : ''}
<section class="how" aria-labelledby="how">
<h2 id="how">설명서</h2>
<dl>
<dt>고르기</dt><dd>동물을 바꾸고, 깨운 뒤에는 할 일을 바꿉니다.</dd>
<dt>하기</dt><dd>알을 깨우고, 고른 일을 합니다. 때가 되면 할 일이 먼저 골라져 있습니다.</dd>
<dt>그만</dt><dd>앞으로 돌아갑니다.</dd>
</dl>
<p>창을 닫아도 시간은 흐릅니다. 밤 10시부터 아침 7시까지는 부르지 않습니다. 이틀 동안 아무도 돌보지 않으면 임시 보호자에게 갑니다. 기록은 이 브라우저에만 남습니다.</p>
</section>
<section id="care" aria-labelledby="care-title">
<h2 id="care-title">동물별 돌봄 자료</h2>
<ul class="links">${Object.keys(ANIMALS).map((id) => `<li>${link(`${id}/`, ANIMALS[id].name)}: ${esc(ANIMALS[id].feed.text)}</li>`).join('\n')}</ul>
<p class="small">공공기관, 수의대, 수의사 단체의 글과 수의학 참고서에서 옮겼습니다. ${CHECKED}에 확인했고 수의사의 검수는 받지 않았습니다.</p>
</section>
</div>
</main>
<script type="module" src="app.js"></script>`,
  });
}

function animalPage(id, { data, problem, site }) {
  const a = ANIMALS[id], g = data?.animals[id];
  const care = FIELDS.filter(([k]) => a[k]).map(([k, name]) => `<tr><th scope="row">${name}</th><td>${a[k].text ? `${esc(a[k].text)}<ul class="src">${a[k].src.map((s) => `<li>${link(SOURCES[s][1], SOURCES[s][0])}</li>`).join('')}</ul>` : '확인 못 함'}</td></tr>`).join('\n');
  const life = a.years ? a.life.text : '수명은 확인하지 못했습니다';
  return page({
    site, url: `/${id}/`, root: '../', cls: 'animal', image: `/og/${id}.png`,
    title: `${a.name} 키우기 전에: 수명, 먹이, 청소 주기와 한 달 비용 | ${TITLE}`,
    desc: `${a.name}: ${life}. 먹이: ${a.feed.text}. 출처와 함께 읽고, 일주일 먼저 돌봐 보세요.`,
    body: `<header class="card-top"><i class="hole" aria-hidden="true"></i><p class="brand"><a href="../">${titleSvg}</a></p></header>
<main><div class="toy"><div class="portrait">${petSvg(id)}</div>
<p><a class="go" href="../?pet=${id}">${esc(a.name)} 일주일 먼저 돌봐 보기</a></p></div>
<div class="paper">
<h1>${esc(a.name)}, 데려오기 전에</h1>
<table class="care"><tbody>
${care}
</tbody></table>
<p class="small">${CHECKED}에 확인했습니다. 자료에 따라 다르면 범위로 적었고, 믿을 자료를 찾지 못한 항목은 비워 두었습니다. 외국 자료가 많고 수의사의 검수는 받지 않았습니다. 아프거나 걱정되면 동물병원에 물어보세요.</p>
<section aria-labelledby="ai"><h2 id="ai">이번 주 AI 답에서는</h2>
${problem ? `<p class="notice">${esc(PROBLEM[problem](data))}</p>` : ''}
${g ? `<p>AI ${g.modelsAsked}곳 가운데 ${g.models}곳이 ${esc(g.label)}${calledAs(id, g) ? ` (${esc(a.name)} 품종 가운데 가장 많이 부른 이름)` : ''} 이름을 불렀습니다. 답 ${g.answersAsked}편 중 ${g.answers}편이고, 그 가운데 수명을 말한 답은 ${g.life}편, 돈 이야기를 한 답은 ${g.cost}편입니다. 품질이나 키우기 쉬운 정도의 순위가 아닙니다.</p>
${credit(data, `카테고리 ${link(`${GR}/c/${g.category.key}`, g.category.name)}, 가장 많이 불린 질문 ${link(`${GR}/q/${g.question.slug}`, g.question.text)}`)}` : data ? `<p>${weekText(data.week)} AI 답에서는 ${esc(a.name)}를 찾지 못했습니다.</p>${credit(data, data.categories.map((c) => link(`${GR}/c/${c.key}`, c.name)).join(', '))}` : ''}
</section>
<nav aria-label="다른 동물"><h2>다른 동물</h2><ul class="links">${Object.keys(ANIMALS).filter((x) => x !== id).map((x) => `<li>${link(`../${x}/`, ANIMALS[x].name)}</li>`).join('')}</ul></nav>
</div></main>`,
  });
}

export async function build({ out, data, problem, site }) {
  await rm(out, { recursive: true, force: true });
  await mkdir(`${out}/og`, { recursive: true });
  await cp(new URL('./src/', import.meta.url), out, { recursive: true });
  const ctx = { data, problem, site }, ids = Object.keys(ANIMALS);
  await writeFile(`${out}/index.html`, home(ctx));
  for (const id of ids) {
    await mkdir(`${out}/${id}`);
    await writeFile(`${out}/${id}/index.html`, animalPage(id, ctx));
    await writeFile(`${out}/og/${id}.png`, png(id));
  }
  await writeFile(`${out}/week.json`, JSON.stringify({ week: data?.week ?? null }));
  await writeFile(`${out}/icon.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 28 22"><rect x="-2" y="-2" width="28" height="22" fill="#f5c518"/><path fill="#1d2a1b" d="${path(dots(PETS.egg))}"/></svg>`);
  await writeFile(`${out}/robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`);
  await writeFile(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', ...ids.map((id) => `/${id}/`)].map((u) => `<url><loc>${esc(site + u)}</loc></url>`).join('')}</urlset>\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const at = (p) => new URL(p, import.meta.url).pathname;
  const site = (process.env.SITE_URL || 'http://localhost:4173').replace(/\/$/, '');
  const { data, problem } = await loadWeek({ key: process.env.GENRANK_API_KEY?.trim(), file: at('./data/week.json'), cacheDir: at('./.cache') });
  await build({ out: at('./dist'), data, problem, site });
  console.log(`dist 완성. GenRank 자료: ${data ? `${data.week} 주` : '없음'}${problem ? ` (${{ nokey: '.env에 키가 없음', error: '읽기 실패', empty: '맞는 동물 없음' }[problem]})` : ''}`);
  if (!process.env.SITE_URL) console.log('SITE_URL이 없어 공유 그림과 대표 주소가 localhost입니다. 배포할 때 SITE_URL을 넣으세요.');
}
