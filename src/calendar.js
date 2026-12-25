// 돌봄 알림을 달력 파일(.ics)로 만든다. 화면을 모르고, 시각은 모두 인자로 받는다.
import { HOUR, state, timeText } from './game.js';

/** 아직 시작하지 않은 돌봄만. 같은 때에 시작하는 돌봄은 알림 하나로 묶는다. */
export function careEvents(save, animal, now) {
  const at = new Map(), st = state(save, animal.rules, now);
  if (st.phase === 'live') for (const s of st.list) if (s.status === 'later' && s.from > now) at.set(s.from, [...(at.get(s.from) ?? []), s]);
  return [...at].map(([from, list]) => ({
    uid: `care-${save.start}-${from}`,
    at: from - save.offset, // 시계가 뒤로 가 메운 날이 있으면 달력의 진짜 시각으로 되돌린다
    title: `${animal.name}: ${list.map((s) => animal.does[s.task]).join(', ')}`,
    text: list.map((s) => `${animal.does[s.task]}: ${timeText(s.to, save.tz)}까지`).join('\n'),
  }));
}

const stamp = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
const esc = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
/** 한 줄은 75바이트까지. 글자 가운데서 자르지 않는다. */
function fold(line) {
  let out = '', size = 0;
  for (const c of line) {
    const n = new TextEncoder().encode(c).length;
    if (size + n > 75) { out += '\r\n '; size = 1; }
    out += c; size += n;
  }
  return out;
}
/** 시각을 UTC로 적어, 어느 시간대의 달력에서도 같은 순간에 울린다. */
export function ics(events, now, url) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//week-pet//KO', 'CALSCALE:GREGORIAN',
    ...events.flatMap((e) => ['BEGIN:VEVENT', `UID:${e.uid}@week-pet`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.at)}`, `DTEND:${stamp(e.at + HOUR / 2)}`,
      `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(`${e.text}\n${url}`)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT']),
    'END:VCALENDAR', ''].map(fold).join('\r\n');
}
