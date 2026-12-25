import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { ANIMALS, CHECKED, FIELDS, SOURCES } from './src/animals.js';
import { GLYPHS, PETS, dots, rows, svgPath as path } from './src/sprites.js';
import { DECISIONS } from './src/game.js';
import { loadWeek } from './genrank.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const GR = 'https://www.genrank.com/ko-kr';
const TITLE = '일주일만 키워 봐';
const weekText = (w) => { const [y, m, d] = w.split('-').map(Number); return `${y}년 ${m}월 ${d}일 주`; };
const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;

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
  return ids.filter((id) => data.animals[id]).sort((a, b) => data.animals[b].answers - data.animals[a].answers);
}
const topicOf = (data, id) => data.topics.find((t) => t.key === data.animals[id].topic);
const topicUrl = (t) => (t.category ? `${GR}/c/${t.key}` : `${GR}/q/${t.slug}`);
const lifeShort = ({ years: y, upto }) => (!y ? '확인 못 함' : upto ? `${y[1]}년까지` : y[0] === y[1] ? `약 ${y[0]}년` : `${y[0]}~${y[1]}년`);
const credit = (data, links) => `<p class="credit">출처: ${link(GR, 'GenRank.com')}, ${weekText(data.week)} 측정. ${links}</p>`;
const topicName = (t) => (t.category ? `${t.category} 카테고리` : `질문 ‘${t.question}’`);
// AI가 부른 이름(품종, 종류)의 GenRank 페이지. 예전에 받아 둔 요약에는 slug가 없다
const nameUrl = (a) => (a.slug ? `${GR}/e/${encodeURIComponent(a.slug)}` : null);
const METHOD = 'https://www.genrank.com/methodology#data-collection';
const calledAs = (id, a) => (ANIMALS[id].ai.category ? `${a.label}, ` : '');

// 햇수와 금액은 답 글을 규칙으로 센 것이라 틀릴 수 있다. 답을 읽어 대조한 주(data/checked.json)의 숫자만 보인다.
function finding(data) {
  const { total, topics, models } = data, silent = topics.filter((t) => t.category && !t.life), told = topics.filter((t) => t.life);
  const real = (t) => choices(data).filter((id) => data.animals[id].topic === t.key).map((id) => `${ANIMALS[id].name} <span>${lifeShort(ANIMALS[id])}</span>`).join('<br>');
  return `<section class="finding" id="finding" aria-labelledby="finding-title">
<h2 id="finding-title">AI는 이 동물이 몇 년을 사는지 말해 줬을까요?</h2>
<p class="big">반려동물을 추천한 답 ${total.answers}편 가운데 몇 년을 사는지 적은 답은 <strong>${total.life}편</strong>, 얼마가 드는지 금액을 적은 답은 <strong>${total.amount}편</strong>입니다.${silent.length ? ` ${silent.map((t) => esc(t.category)).join('와 ')} 답 ${silent.reduce((n, t) => n + t.answers, 0)}편에는 햇수가 한 번도 없었습니다.` : ''}</p>
<p class="small">${NOT_ASKED} ${OURS}</p>
<h3>AI마다 센 답</h3>
<table class="by-ai"><thead><tr><th scope="col">AI</th><th scope="col">답</th><th scope="col">햇수를 적음</th><th scope="col">금액을 적음</th></tr></thead><tbody>
${models.map((m) => `<tr><th scope="row">${esc(m.name)}</th><td>${tally(m.answers, m.life, 6)}<span class="sr">답 ${m.answers}편</span></td><td>${m.life}</td><td>${m.amount}</td></tr>`).join('\n')}
</tbody></table>
<p class="small">한 칸이 답 한 편이고, 칠한 칸이 몇 년을 사는지 적은 답입니다.${told.length === 1 ? ` ${total.life}편 모두 ${told[0].category ? esc(told[0].category) : `‘${esc(told[0].question)}’`} 질문의 답입니다.` : ''} 이름 순서이고, 어느 AI가 더 나은지 매긴 것이 아닙니다. 어떤 AI에게 어떻게 물었는지는 ${link(METHOD, 'GenRank.com 방법론')}에 있습니다.</p>
<h3>질문마다 센 답과 실제 수명</h3>
<table><thead><tr><th scope="col">AI에게 한 질문</th><th scope="col">답</th><th scope="col">햇수를 적음</th><th scope="col">금액을 적음</th><th scope="col">실제 수명</th></tr></thead><tbody>
${topics.map((t) => `<tr><th scope="row">${link(topicUrl(t), t.category ? `${t.category} 질문 ${t.questions}개` : t.question)}</th><td>${t.answers}</td><td>${t.life}</td><td>${t.amount}</td><td>${real(t) || '확인 못 함'}</td></tr>`).join('\n')}
</tbody></table>
<p class="small">“수명이 짧은 편”처럼 햇수가 없는 말은 세지 않았습니다. 금액 없이 돈이 든다고만 한 답은 ${total.cost}편입니다. 실제 수명의 출처는 동물별 돌봄 자료에 있습니다.</p>
${hairFinding(data)}
${topics.every((t) => t.each) ? `<h3>질문 하나씩</h3>
<table class="each"><thead><tr><th scope="col">AI에게 한 질문</th><th scope="col">답</th><th scope="col">햇수를 적음</th><th scope="col">금액을 적음</th></tr></thead><tbody>
${topics.flatMap((t) => t.each).map((q) => `<tr><th scope="row">${link(`${GR}/q/${q.slug}`, q.text)}</th><td>${q.answers}</td><td>${q.life}</td><td>${q.amount}</td></tr>`).join('\n')}
</tbody></table>
<p class="small">질문을 누르면 GenRank.com에서 그 질문에 AI마다 쓴 답을 읽을 수 있습니다. 위 숫자를 직접 세어 볼 수 있습니다.</p>` : ''}
<p class="small">AI 도구 Claude로 답을 모두 읽어 대조한 주만 보여 줍니다.</p>
${credit(data, `카테고리: ${[...new Set(topics.map((t) => (t.category ? t.key : null)).filter(Boolean)), ...new Set(Object.values(data.animals).filter((a) => !topics.find((t) => t.key === a.topic)?.category).map((a) => a.category.key))].map((key) => link(`${GR}/c/${key}`, Object.values(data.animals).find((a) => a.category.key === key)?.category.name ?? key)).join(', ')}`)}
${data.others.length ? `<p class="small">AI가 불렀지만 돌봄 자료를 아직 확인하지 않아 고를 수 없는 이름: ${data.others.map(esc).join(', ')}</p>` : ''}
</section>`;
}
/** 답 한 편이 한 칸. 햇수를 적은 답만 칠한다. */
function tally(all, on, cols) {
  const cell = (i) => `M${(i % cols) * 10 + 1.5} ${Math.floor(i / cols) * 10 + 1.5}h7v7h-7z`, cells = Array.from({ length: all }, (_, i) => cell(i));
  return `<svg class="tally" viewBox="0 0 ${cols * 10} ${Math.ceil(all / cols) * 10}" aria-hidden="true"><path d="${cells.slice(on).join('')}"/><path class="on" d="${cells.slice(0, on).join('')}"/></svg>`;
}
const OURS = 'GenRank.com이 발표한 결과가 아니라, 이 게임이 답 글에서 센 숫자입니다.';
const NOT_ASKED = '질문은 품종이나 종류를 추천해 달라는 것이었고 수명이나 비용을 묻지는 않았습니다.';
/** 개 답에서 센 두 번째 발견: 털이 안 빠진다는 답은 모두 빗질을 덧붙였다. 대조한 주에 털 질문이 있을 때만 */
const hairOf = (data) => data?.topics.find((t) => t.hair && t.hair.answers && t.hair.groom === t.hair.answers && t.hair.named === t.hair.answers);
const hairLine = (t) => `${link(`${GR}/q/${t.hair.slug}`, `‘${t.hair.text}’`)}의 답 ${t.hair.answers}편은 모두 ${esc(t.merged.name)}을 꼽았고, ${t.hair.groom}편 모두 빗질이나 미용이 필요하다고 적었습니다.`;
const hairNote = '털이 안 빠진다고 손이 덜 가는 것은 아닙니다.';
function hairFinding(data) {
  const t = hairOf(data), g = t && Object.values(data.animals).find((a) => a.topic === t.key);
  return t ? `<h3 id="hair">털이 안 빠지는 강아지를 물으면</h3>
<p class="big">이 주의 ${esc(t.category)} 질문 ${t.questions}개에 AI ${data.models.length}곳이 쓴 답 ${t.answers}편 가운데 <strong>${t.merged.answers}편</strong>에 ${esc(t.merged.name)}이 나옵니다. ${hairLine(t)} ${hairNote}</p>
<p class="small">${t.merged.answers}편은 토이 ${esc(t.merged.name)}, 스탠다드 ${esc(t.merged.name)}처럼 크기를 나눈 이름까지 이 게임이 합쳐 센 값입니다. 동물 목록의 ‘${esc(g.label)}, 답 ${t.answers}편 중 ${g.answers}편’은 GenRank.com이 ‘${esc(g.label)}’ 이름 하나로 센 값이라 서로 다릅니다. 이 주의 질문 ${t.questions}개에서 센 것이고, AI가 늘 ${esc(t.merged.name)}을 권한다는 뜻은 아닙니다.</p>
<p class="small">빗질 이야기는 답들이 말한 대로 ${esc(t.merged.name)}처럼 털이 계속 자라는 개의 것이고, 모든 개가 그렇지는 않습니다. 그래서 게임의 개 돌봄에 ‘빗질’을 넣었습니다. 얼마나 자주인지 적은 수의 자료는 찾지 못해 때를 알리지 않고, 한 횟수만 통지표에 적습니다. ${link('dog/', '개 돌봄 자료와 출처')}</p>` : '';
}
/** 통지표에 넣을 발견. 고른 동물 것만 보인다. */
const said = (data, id) => { const t = topicOf(data, id); return `<p class="said" data-said="${id}" hidden>${tally(t.answers, t.life, 12)}<span>AI의 ${link(topicUrl(t), t.category ? `${t.category} 추천 답` : `‘${t.question}’ 답`)} ${t.answers}편 가운데 몇 년을 사는지 적은 답은 <b>${t.life}편</b>이었습니다.</span> <small>수명을 묻지는 않은 질문이고, 이 게임이 센 숫자입니다. 출처: ${link(GR, 'GenRank.com')}, ${weekText(data.week)}</small></p>`; };

function home({ data, checked, problem, site }) {
  const ids = choices(data);
  const state = problem ? PROBLEM[problem](data) : '';
  const picks = ids.map((id, i) => {
    const a = data?.animals[id];
    const t = a && topicOf(data, id);
    return `<li><button type="button" data-pet="${id}" aria-pressed="${i === 0}">${petSvg(id)}<b>${esc(ANIMALS[id].name)}</b>${a ? `<span>${esc(calledAs(id, a))}답 ${t.answers}편 중 ${a.answers}편</span>` : ''}</button>${a ? `<a href="${esc(topicUrl(t))}" aria-label="${esc(`${ANIMALS[id].name} 숫자의 출처: GenRank.com ${topicName(t)}`)}">출처</a>` : ''}</li>`;
  }).join('\n');
  return page({
    site, url: '/', root: '', cls: 'home', image: `/og/${ids[0]}.png`,
    title: `${TITLE}: 반려동물을 조르는 아이에게 먼저 건네는 게임기`,
    desc: `${data ? 'AI가 추천한 ' : ''}동물을 데려오기 전에 일주일만 돌봐 보세요. ${ids.map((id) => ANIMALS[id].name).join(', ')}의 실제 먹이와 청소 주기로 움직이고, 7일 뒤 통지표가 나옵니다.`,
    body: `<header class="card-top"><i class="hole" aria-hidden="true"></i><h1>${titleSvg}</h1>
<div class="intro">
<p class="lead">아이가 조르는 동물, <br>데려오기 전에 일주일만 돌봐 보세요</p>
</div></header>
<main>
<div class="toy">
<section id="today" class="today" aria-labelledby="today-title" hidden>
<div class="line"><h2 id="today-title"></h2><button type="button" id="calendar" hidden></button></div>
<p id="calendar-note" class="small" role="status"></p>
<p id="today-now"></p>
<ul id="today-list"></ul>
</section>
<section id="device" class="device" aria-label="게임기">
<i class="handle" aria-hidden="true"></i>
<div class="shell">
<div class="screen">
<p class="line"><span id="when">${esc(`배고픈 ${ANIMALS[ids[0]].name}`)}</span><b id="mode"></b></p>
<canvas id="lcd" width="432" height="276" role="img" aria-label="게임기 화면"></canvas>
<p class="line" id="picked"></p>
<p id="status" role="status">게임기를 켜는 중이에요. 잠깐만 기다려 주세요</p>
</div>
<div class="buttons">
<button type="button" data-press="pick"><i></i><span>다른 동물</span></button>
<button type="button" data-press="do"><i></i><span>밥 주기</span></button>
<button type="button" data-press="stop"><i></i><span>그만</span></button>
</div>
</div>
</section>
<div id="years-note" class="years-note small" hidden></div>
<noscript><p class="notice">이 게임은 자바스크립트가 있어야 움직입니다. 아래 동물별 돌봄 자료는 그대로 읽을 수 있습니다.</p></noscript>
<div class="extras">
<button type="button" id="quick">2분 만에 빨리 보기</button>
<button type="button" id="quick-end" hidden>빨리 보기 끝내기</button>
<button type="button" id="peek" hidden></button>
<button type="button" id="sound" aria-pressed="false">소리 켜기</button>
<button type="button" id="reset" hidden>처음부터</button>
</div>
<p id="notice" class="notice" role="alert" hidden></p>
<section id="away" class="away" aria-labelledby="away-title" hidden><h2 id="away-title"></h2><ul id="away-list"></ul></section>
<p id="week-state" class="small" role="status" data-week="${esc(data?.week ?? '')}"></p>
${state ? `<p class="notice" id="data-state">${esc(state)}</p>` : ''}
${checked ? `<div class="intro stat"><a class="count" href="#finding">${tally(checked.total.answers, checked.total.life, 24)}<span>AI가 반려동물을 추천한 답 ${checked.total.answers}편 중 몇 년을 사는지 적은 답은 <b>${checked.total.life}편</b></span></a>
<p class="small">수명을 묻지는 않은 질문입니다. 누르면 질문마다 센 표와 GenRank.com의 질문 페이지로 이어집니다.<br>출처: ${link(GR, 'GenRank.com')}, ${weekText(checked.week)} 측정</p></div>` : ''}
<section id="names" aria-labelledby="names-title">
<h2 id="names-title">${data ? '이번 주 AI가 추천한 동물' : '돌봐 볼 수 있는 동물'}</h2>
<ul class="picks">
${picks}
</ul>
${data ? credit(data, '이름이 나온 답이 많은 순서이고, 키우기 좋은 순서가 아닙니다. 개와 고양이는 가장 많이 나온 품종으로 셉니다. 줄마다 ‘출처’를 누르면 그 숫자가 나온 GenRank.com의 카테고리나 질문이 열립니다.') : ''}
</section>
</div>
<div class="paper">
<section id="report" class="report" aria-labelledby="report-title" hidden>
<p id="report-kind" class="stamp"></p>
<h2 id="report-title">일주일 통지표</h2>
<p>함께 지낸 동물: <b id="report-name"></b></p>
<p id="report-end"></p>
<table><thead><tr><th scope="col">돌봄</th><th scope="col">지킴</th><th scope="col">빠뜨림</th></tr></thead><tbody id="report-rows"></tbody></table>
<p id="report-uncounted" class="small"></p>
<h3>진짜로 데려오면</h3>
<p><label>아이 나이 <select id="age">${Array.from({ length: 14 }, (_, i) => `<option value="${i + 4}"${i === 5 ? ' selected' : ''}>${i + 4}살</option>`).join('')}</select></label></p>
<p id="report-years"></p>
${checked ? choices(checked).map((id) => said(checked, id)).join('\n') : ''}
<p id="report-cost"></p>
${hairOf(checked) ? `<p class="said" data-said="dog" hidden><span>AI의 ${hairLine(hairOf(checked))}</span> <small>${hairNote} 털이 계속 자라는 개의 이야기이고, 이 게임이 센 숫자입니다. 빗질은 위 ‘세지 않은 일’에 한 횟수만 적었습니다. 출처: ${link(GR, 'GenRank.com')}, ${weekText(checked.week)}</small></p>` : ''}
<h3 id="report-later-title"></h3>
<dl id="report-later" class="later"></dl>
<p class="small">멈춘 장면은 게임이 정했습니다. 고른 답은 아래에서 결정을 누르면 가족 약속표에 함께 적힙니다. <button type="button" id="years-again" class="plain"></button></p>
<h3>저녁 먹으며 함께 정할 질문</h3>
<ol id="report-questions"></ol>
<h3 id="decide-title">우리 가족은 어떻게 할까요?</h3>
<div class="decide" role="group" aria-labelledby="decide-title">
${DECISIONS.map((d) => `<button type="button" data-decide="${d}" aria-pressed="false">${d}</button>`).join('\n')}
</div>
<p class="small">하나를 누르면 가족 약속표가 됩니다. 언제든 바꿀 수 있습니다. 적은 답은 이 브라우저에만 남고, 보내기를 누를 때만 고른 곳으로 나갑니다.</p>
<div class="next">
<button type="button" id="share">통지표만 보내기</button>
<a id="report-care" href="#care">돌봄 자료 보기</a>
</div>
<p id="share-note" role="status"></p>
</section>
<section id="promises" aria-labelledby="promises-title" hidden>
<h2 id="promises-title">가족 약속표</h2>
<div id="promise-list"></div>
</section>
${checked ? finding(checked) : ''}
<section class="how" aria-labelledby="how">
<h2 id="how">설명서</h2>
<dl>
<dt>왼쪽</dt><dd>처음에는 다른 동물로 바꾸고, 맡은 뒤에는 할 일을 고릅니다.</dd>
<dt>가운데</dt><dd>밥을 주고, 일주일을 맡고, 고른 일을 합니다. 누를 때가 되면 노랗게 바뀝니다.</dd>
<dt>오른쪽</dt><dd>앞으로 돌아가거나 건너뜁니다.</dd>
</dl>
<p>단추에 적힌 글자가 지금 그 단추가 하는 일입니다. 7일이 끝나면 통지표보다 먼저, 그 동물과 살게 될 햇수가 같은 화면에서 40초쯤 흐릅니다. 몇 번 멈춰 누가 맡을지 묻고, 고른 답은 가족 약속표로 갑니다. 건너뛸 수 있고, 기기에서 움직임 줄이기를 켜 두면 그림이 움직이지 않습니다.</p>
<p>창을 닫아도 시간은 흐릅니다. 밤 10시부터 아침 7시까지는 부르지 않습니다. 이틀 동안 아무도 돌보지 않으면 임시 보호자에게 갑니다. 기록과 가족 약속표는 이 브라우저에만 남습니다.</p>
</section>
<section id="care" aria-labelledby="care-title">
<h2 id="care-title">동물별 돌봄 자료</h2>
<ul class="links">${Object.keys(ANIMALS).map((id) => `<li><a href="${id}/"><b>${esc(ANIMALS[id].name)}</b> ${esc(ANIMALS[id].feed.text)}</a></li>`).join('\n')}</ul>
<p class="small">공공기관, 수의대, 수의사 단체의 글과 수의사가 쓴 참고서(머크 수의학 매뉴얼)에서 옮겼습니다. ${CHECKED}에 확인했고 수의사의 검수는 받지 않았습니다.</p>
</section>
</div>
</main>
${checked ? `<script type="application/json" id="said">${JSON.stringify(Object.fromEntries(choices(checked).map((id) => { const t = topicOf(checked, id); return [id, { n: t.answers, life: t.life, label: t.category ? `${t.category} 추천 답` : `‘${t.question}’ 답`, url: topicUrl(t), week: weekText(checked.week) }]; }))).replace(/</g, '\\u003c')}</script>` : ''}
<script type="module" src="app.js" onerror="document.getElementById('status').textContent='게임을 불러오지 못했습니다. 연결을 확인하고 새로 고침해 주세요. 아래 돌봄 자료는 그대로 읽을 수 있습니다.'"></script>`,
  });
}

function animalPage(id, { data, checked, problem, site }) {
  const a = ANIMALS[id], g = data?.animals[id], t = g && topicOf(data, id);
  const care = FIELDS.filter(([k]) => a[k]?.text).map(([k, name]) => `<tr><th scope="row">${name}</th><td>${esc(a[k].text)}<ul class="src">${a[k].src.map((s) => `<li>${link(SOURCES[s][1], SOURCES[s][0])}</li>`).join('')}</ul></td></tr>`).join('\n');
  const missing = FIELDS.filter(([k]) => a[k] && !a[k].text).map(([, name]) => name);
  const life = a.years ? a.life.text : '수명은 확인하지 못했습니다';
  return page({
    site, url: `/${id}/`, root: '../', cls: 'animal', image: `/og/${id}.png`,
    title: `${a.name} 키우기 전에: 수명, 먹이, 청소 주기와 한 달 비용 | ${TITLE}`,
    desc: `${a.name}: ${life}. 먹이: ${a.feed.text}. 출처와 함께 읽고, 일주일 먼저 돌봐 보세요.`,
    body: `<header class="card-top"><i class="hole" aria-hidden="true"></i><p class="brand"><a href="../">${titleSvg}</a></p></header>
<main><div class="toy"><div class="portrait">${petSvg(id)}<dl><dt>수명</dt><dd>${lifeShort(a)}</dd><dt>한 달 비용</dt><dd>${a.won ? esc(a.cost.text.replace(/ \(.*/, '')) : '확인 못 함'}</dd></dl></div>
<p><a class="go" href="../?pet=${id}">${data && !g ? '이번 주 AI가 추천한 동물 돌봐 보기' : `${esc(a.name)} 일주일 먼저 돌봐 보기`}</a></p></div>
<div class="paper">
<h1>${esc(a.name)}, 데려오기 전에</h1>
<table class="care"><tbody>
${care}
</tbody></table>
${missing.length ? `<p class="missing"><b>확인 못 함: ${missing.join(', ')}.</b> 공공기관, 수의대, 수의사 단체 자료에서 찾지 못해 짐작으로 적지 않았습니다. 데려오기 전에 동물병원에 물어보세요.</p>` : ''}
<p class="small">${CHECKED}에 확인했습니다. 자료에 따라 다르면 범위로 적었습니다. 외국 자료가 많고 수의사의 검수는 받지 않았습니다. 아프거나 걱정되면 동물병원에 물어보세요.</p>
<section aria-labelledby="ai"><h2 id="ai">이번 주 AI 답에서는</h2>
${problem ? `<p class="notice">${esc(PROBLEM[problem](data))}</p>` : ''}
${g ? `<p>${link(topicUrl(t), t.category ? `${t.category} 질문 ${t.questions}개` : t.question)}의 답 ${t.answers}편 중 ${g.answers}편에 ${esc(g.label)}${calledAs(id, g) && a.ai.category ? ' (가장 많이 나온 품종)' : ''} 이름이 나왔습니다. 품질이나 키우기 쉬운 정도의 순위가 아닙니다.</p>
${credit(data, `카테고리 ${link(`${GR}/c/${g.category.key}`, g.category.name)}, 이름이 가장 많이 나온 질문 ${link(`${GR}/q/${g.question.slug}`, g.question.text)}${nameUrl(g) ? `, 이름 ${link(nameUrl(g), g.label)}` : ''}`)}` : data ? `<p>${weekText(data.week)} 답에는 ${esc(a.name)} 이야기가 없어 게임에서 고를 수 없습니다. AI가 다시 추천하면 고를 수 있게 됩니다.</p>${credit(data, data.topics.map((x) => link(topicUrl(x), x.category ?? x.question)).join(', '))}` : ''}
${checked?.animals[id] ? said(checked, id).replace(' hidden', '') : ''}
${id === 'dog' && hairOf(checked) ? `<p class="said"><span>${hairOf(checked).answers}편 가운데 ${hairOf(checked).merged.answers}편에 ${esc(hairOf(checked).merged.name)}이 나옵니다(크기를 나눈 이름까지 이 게임이 합쳐 센 값). ${hairLine(hairOf(checked))}</span> <small>${hairNote} 털이 계속 자라는 개의 이야기이고 모든 개가 그렇지는 않습니다. 빗질을 얼마나 자주 하는지는 위 돌봄 자료에도 없습니다. 출처: ${link(GR, 'GenRank.com')}, ${weekText(checked.week)}</small></p>` : ''}
</section>
<nav aria-label="다른 동물"><h2>다른 동물</h2><ul class="links">${Object.keys(ANIMALS).filter((x) => x !== id).map((x) => `<li>${link(`../${x}/`, ANIMALS[x].name)}</li>`).join('')}</ul></nav>
</div></main>`,
  });
}

export async function build({ out, data, checked, problem, site }) {
  await rm(out, { recursive: true, force: true });
  await mkdir(`${out}/og`, { recursive: true });
  await cp(new URL('./src/', import.meta.url), out, { recursive: true });
  const ctx = { data, checked, problem, site }, ids = Object.keys(ANIMALS);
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
  const checked = JSON.parse(await readFile(at('./data/checked.json'), 'utf8'));
  await build({ out: at('./dist'), data, checked, problem, site });
  console.log(`dist 완성. GenRank 자료: ${data ? `${data.week} 주` : '없음'}${problem ? ` (${{ nokey: '.env에 키가 없음', error: '읽기 실패', empty: '맞는 동물 없음' }[problem]})` : ''}`);
  if (!process.env.SITE_URL) console.log('SITE_URL이 없어 공유 그림과 대표 주소가 localhost입니다. 배포할 때 SITE_URL을 넣으세요.');
}
