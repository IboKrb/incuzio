// Kleiner Markdown-Darsteller für Chat-Antworten: Absätze, Listen, Überschriften, Code, fett/kursiv, Links.
// Baut React-Elemente statt HTML – fremder Text kann so nie als Markup im Dokument landen.
import type { ReactNode } from 'react';
import { safeUrl } from './util.ts';

const INLINE = /(`[^`\n]+`)|(\*\*[^\n]+?\*\*)|(\*[^*\s][^*\n]*?\*)|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${n++}`;
    if (m[1]) out.push(<code key={k}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k}>{inline(m[2].slice(2, -2), k)}</strong>);
    else if (m[3]) out.push(<em key={k}>{inline(m[3].slice(1, -1), k)}</em>);
    else {
      const href = safeUrl(m[5] ?? m[6]);
      const label = m[4] ?? m[6];
      out.push(href ? <a key={k} href={href} target="_blank" rel="noopener noreferrer">{label}</a> : label);
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Zeilen eines Absatzes: einfache Umbrüche bleiben erhalten. */
function lines(rows: string[], key: string): ReactNode[] {
  const out: ReactNode[] = [];
  rows.forEach((row, i) => {
    if (i) out.push(<br key={`${key}-br${i}`} />);
    out.push(...inline(row, `${key}-${i}`));
  });
  return out;
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^(#{1,4})\s+(.*)$/;

export function Markdown({ text }: { text: string }) {
  const src = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < src.length) {
    const row = src[i];
    const key = `b${blocks.length}`;
    if (!row.trim()) {
      i++;
      continue;
    }
    if (row.trimStart().startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < src.length && !src[i].trimStart().startsWith('```')) body.push(src[i++]);
      i++;
      blocks.push(<pre key={key}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const h = row.match(HEADING);
    if (h) {
      blocks.push(<h5 key={key}>{inline(h[2], key)}</h5>);
      i++;
      continue;
    }
    const ordered = NUMBER.test(row);
    if (ordered || BULLET.test(row)) {
      const pattern = ordered ? NUMBER : BULLET;
      const entries: string[][] = [];
      while (i < src.length) {
        const m = src[i].match(pattern);
        if (m) entries.push([m[1]]);
        // Eingerückte Folgezeile gehört zum Eintrag davor
        else if (src[i].trim() && /^\s{2,}/.test(src[i]) && entries.length) entries[entries.length - 1].push(src[i].trim());
        else break;
        i++;
      }
      const list = entries.map((e, n) => <li key={n}>{lines(e, `${key}-${n}`)}</li>);
      blocks.push(ordered ? <ol key={key}>{list}</ol> : <ul key={key}>{list}</ul>);
      continue;
    }
    const para: string[] = [];
    while (i < src.length && src[i].trim() && !src[i].trimStart().startsWith('```') && !HEADING.test(src[i]) && !BULLET.test(src[i]) && !NUMBER.test(src[i])) {
      para.push(src[i++]);
    }
    blocks.push(<p key={key}>{lines(para, key)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
