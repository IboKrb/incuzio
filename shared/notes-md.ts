// Markdown der Notizbuch-Seiten: lesen, als HTML zeigen, aus dem Editor zurückschreiben, als reinen Text durchsuchen.
//
// Gespeichert wird jede Seite als Markdown – so lesen und schreiben KIs sie ohne Umweg. Der Editor in der App zeigt
// formatierten Text (contenteditable); beim Speichern macht htmlToMd aus dem, was im Editor steht, wieder Markdown.
// Bewusst ein kleiner, fester Wortschatz – genau das, was die Werkzeugleiste kann:
//   Blöcke:  # / ## / ### Überschrift · Absatz (einfacher Zeilenumbruch = Umbruch) · - Liste · 1. Liste · - [ ] Checkliste
//            (verschachtelt durch Einrücken) · > Zitat · ``` Code ``` · --- Trennlinie
//            · Tabelle: | Kopf | Kopf | / | --- | --- | / | Zelle | Zelle | (eine Zeile je Reihe, „\|“ für einen Strich im Text)
//   Im Text: **fett** · *kursiv* · ~~durchgestrichen~~ · `Code` · [Text](Adresse) · [[Seitentitel]] · nackte https://-Adressen
// Alles andere bleibt Text. mdToHtml baut HTML nur aus diesem Wortschatz und maskiert jeden Text – fremdes HTML im
// Markdown erscheint als Text, nie als HTML.

// ───────── Blöcke ─────────

export interface ListItem { text: string; checked?: boolean; children: MdBlock[] }
/** Ausrichtung einer Tabellenspalte (aus :--- / :---: / ---:) – leer = wie der Text */
export type Align = '' | 'left' | 'center' | 'right';
export type MdBlock =
  | { t: 'h'; level: 1 | 2 | 3; text: string }
  | { t: 'p'; text: string }
  | { t: 'list'; kind: 'ul' | 'ol' | 'check'; start: number; items: ListItem[] }
  | { t: 'quote'; blocks: MdBlock[] }
  | { t: 'code'; lang: string; text: string }
  | { t: 'table'; align: Align[]; head: string[]; rows: string[][] }
  | { t: 'hr' };

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/;
const LIST_EMPTY_RE = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+\[( |x|X)\])?\s*$/;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const HEAD_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;

const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * Zellen einer Tabellenzeile: geteilt an „|“ (nicht an „\|“), die Striche am Rand fallen weg, „\|“ wird zu „|“
 * (wie bei GitHub – auch in `Code` braucht ein Strich in einer Tabelle den Rückstrich).
 */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  const cells: string[] = [];
  let cur = '';
  let closed = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    closed = false;
    if (c === '\\' && i + 1 < s.length) {
      cur += c + s[i + 1];
      i++;
      continue;
    }
    if (c === '|') {
      cells.push(cur);
      cur = '';
      closed = true;
      continue;
    }
    cur += c;
  }
  if (!closed || !cells.length) cells.push(cur);
  return cells.map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** Beginnt bei Zeile i eine Tabelle? Kopfzeile mit „|“, darunter die Trennzeile mit gleich vielen Spalten. */
function tableAt(lines: string[], i: number): boolean {
  const head = lines[i];
  const sep = lines[i + 1];
  if (!head?.includes('|') || sep === undefined || !TABLE_SEP_RE.test(sep) || listLine(head)) return false;
  return splitRow(head).length === splitRow(sep).length;
}

const alignOf = (cell: string): Align => {
  const c = cell.trim();
  return c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : '';
};

const widthOf = (indent: string) => [...indent].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);

function listLine(line: string): { indent: number; ordered: boolean; num: number; check?: boolean; text: string } | null {
  // Leere Punkte zuerst: sonst würde aus „- [ ]“ ohne Text ein Punkt mit dem Text „[ ]“
  const m = LIST_EMPTY_RE.exec(line) ?? LIST_RE.exec(line);
  if (!m) return null;
  const ordered = /\d/.test(m[2]);
  return { indent: widthOf(m[1]), ordered, num: ordered ? parseInt(m[2], 10) : 1, ...(m[3] !== undefined ? { check: m[3] !== ' ' } : {}), text: (m[4] ?? '').trimEnd() };
}

/** Zerlegt Markdown in Blöcke (nur der Wortschatz oben). */
export function parseBlocks(md: string): MdBlock[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i].trim().startsWith(fence[1][0].repeat(fence[1].length)) && /^\s*(`{3,}|~{3,})\s*$/.test(lines[i]))) body.push(lines[i++]);
      i++;
      out.push({ t: 'code', lang: fence[2] ?? '', text: body.join('\n') });
      continue;
    }
    const head = HEAD_RE.exec(line);
    if (head) {
      out.push({ t: 'h', level: Math.min(3, head[1].length) as 1 | 2 | 3, text: head[2] });
      i++;
      continue;
    }
    if (HR_RE.test(line) && !listLine(line)?.text) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) inner.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      out.push({ t: 'quote', blocks: parseBlocks(inner.join('\n')) });
      continue;
    }
    if (tableAt(lines, i)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map(alignOf);
      const rows: string[][] = [];
      i += 2;
      // Zeilen bis zur Leerzeile; jede Reihe bekommt so viele Zellen wie der Kopf
      while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !FENCE_RE.test(lines[i]) && !HEAD_RE.test(lines[i])) {
        const cells = splitRow(lines[i++]);
        rows.push(head.map((_, k) => cells[k] ?? ''));
      }
      out.push({ t: 'table', align, head, rows });
      continue;
    }
    if (listLine(line)) {
      const chunk: string[] = [];
      while (i < lines.length) {
        const l = lines[i];
        if (listLine(l)) chunk.push(l);
        else if (l.trim() && /^\s+/.test(l) && chunk.length) chunk.push(l);
        else if (!l.trim() && i + 1 < lines.length && listLine(lines[i + 1]) && widthOf(/^\s*/.exec(lines[i + 1])![0]) > 0) { /* Leerzeile in einer verschachtelten Liste */ }
        else break;
        i++;
      }
      out.push(...parseList(chunk));
      continue;
    }
    // Absatz: bis zur Leerzeile oder bis ein anderer Block beginnt
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !FENCE_RE.test(lines[i]) && !HEAD_RE.test(lines[i]) && !/^\s{0,3}>/.test(lines[i])
      && !listLine(lines[i]) && !(HR_RE.test(lines[i]) && para.length === 0) && !(para.length && tableAt(lines, i))) {
      para.push(lines[i++].trim());
    }
    if (para.length) out.push({ t: 'p', text: para.join('\n') });
    else i++;
  }
  return out;
}

const kindOf = (l: { ordered: boolean; check?: boolean }): 'ul' | 'ol' | 'check' => (l.check !== undefined ? 'check' : l.ordered ? 'ol' : 'ul');

/** Liste mit Verschachtelung: tiefer eingerückte Einträge gehören zum Eintrag davor. */
function parseList(chunk: string[]): MdBlock[] {
  interface Level { indent: number; list: Extract<MdBlock, { t: 'list' }>; into: MdBlock[] }
  const top: MdBlock[] = [];
  const stack: Level[] = [];
  let last: ListItem | null = null;
  for (const raw of chunk) {
    const l = listLine(raw);
    if (!l) {
      // Fortsetzungszeile: gehört zum letzten Eintrag
      if (last) last.text += (last.text ? '\n' : '') + raw.trim();
      continue;
    }
    while (stack.length && l.indent < stack[stack.length - 1].indent) stack.pop();
    let level = stack[stack.length - 1];
    if (level && l.indent > level.indent && last) {
      // tiefer: neue Liste im letzten Eintrag
      const list = { t: 'list' as const, kind: kindOf(l), start: l.num, items: [] as ListItem[] };
      last.children.push(list);
      level = { indent: l.indent, list, into: last.children };
      stack.push(level);
    } else if (!level) {
      const list = { t: 'list' as const, kind: kindOf(l), start: l.num, items: [] as ListItem[] };
      top.push(list);
      level = { indent: l.indent, list, into: top };
      stack.push(level);
    } else if (level.list.kind !== kindOf(l)) {
      // andere Art auf derselben Ebene: neue Liste daneben
      const list = { t: 'list' as const, kind: kindOf(l), start: l.num, items: [] as ListItem[] };
      level.into.push(list);
      level.list = list;
    }
    last = { text: l.text, ...(l.check !== undefined ? { checked: l.check } : {}), children: [] };
    level.list.items.push(last);
  }
  return top;
}

// ───────── Im Text ─────────

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'b' | 'i' | 's'; c: MdInline[] }
  | { t: 'code'; v: string }
  | { t: 'a'; href: string; c: MdInline[] }
  | { t: 'wiki'; title: string };

const ESCAPABLE = '\\`*_~[](){}#+-.!>|';
const URL_RE = /^https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/;
const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Erlaubte Ziele für Links: http(s), mailto und Pfade in der App (/t/…). Alles andere ergibt null. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^https?:\/\/[^\s]+$/i.test(h) || /^mailto:[^\s]+$/i.test(h)) return h;
  if (/^\/[^/\s][^\s]*$/.test(h) || h === '/') return h;
  return null;
}

/** Text einer Zeile in Bausteine zerlegen. */
export function parseInline(src: string): MdInline[] {
  const out: MdInline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', v: text });
    text = '';
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length && ESCAPABLE.includes(src[i + 1])) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '\n') {
      flush();
      out.push({ t: 'br' });
      i++;
      continue;
    }
    if (c === '`') {
      const run = /^`+/.exec(src.slice(i))![0];
      const end = src.indexOf(run, i + run.length);
      if (end > i) {
        let v = src.slice(i + run.length, end);
        if (v.startsWith(' ') && v.endsWith(' ') && v.trim()) v = v.slice(1, -1);
        flush();
        out.push({ t: 'code', v });
        i = end + run.length;
        continue;
      }
      text += run;
      i += run.length;
      continue;
    }
    if (c === '[' && src[i + 1] === '[') {
      const end = src.indexOf(']]', i + 2);
      const title = end > i ? src.slice(i + 2, end).trim() : '';
      if (title && !title.includes('\n') && title.length <= 200) {
        flush();
        out.push({ t: 'wiki', title });
        i = end + 2;
        continue;
      }
    }
    if (c === '[') {
      const close = findClose(src, i + 1, ']');
      if (close > i && src[close + 1] === '(') {
        const end = src.indexOf(')', close + 2);
        const href = end > close ? src.slice(close + 2, end).trim().replace(/^<|>$/g, '') : '';
        const safe = href ? safeHref(href) : null;
        if (end > close && safe) {
          flush();
          out.push({ t: 'a', href: safe, c: parseInline(src.slice(i + 1, close)) });
          i = end + 1;
          continue;
        }
      }
    }
    if ((c === 'h' || c === 'H') && !isWordChar(src[i - 1])) {
      const m = URL_RE.exec(src.slice(i));
      if (m) {
        flush();
        out.push({ t: 'a', href: m[0], c: [{ t: 'text', v: m[0] }] });
        i += m[0].length;
        continue;
      }
    }
    const pair = c === '*' && src[i + 1] === '*' ? '**' : c === '_' && src[i + 1] === '_' ? '__' : c === '~' && src[i + 1] === '~' ? '~~' : '';
    if (pair && src[i + 2] && src[i + 2] !== ' ' && (pair[0] !== '_' || !isWordChar(src[i - 1]))) {
      const end = findDelim(src, i + 2, pair);
      if (end > i + 2) {
        flush();
        out.push({ t: pair === '~~' ? 's' : 'b', c: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((c === '*' || c === '_') && src[i + 1] && src[i + 1] !== ' ' && src[i + 1] !== c && (c === '*' || !isWordChar(src[i - 1]))) {
      const end = findDelim(src, i + 1, c);
      if (end > i + 1) {
        flush();
        out.push({ t: 'i', c: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    text += c;
    i++;
  }
  flush();
  return out;
}

/** Schließende Klammer derselben Ebene (Maskierungen überspringen). */
function findClose(src: string, from: number, close: string): number {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === '\n') return -1;
    if (src[i] === '[') depth++;
    else if (src[i] === close) {
      if (!depth) return i;
      depth--;
    }
  }
  return -1;
}

/** Ende einer Hervorhebung: dasselbe Zeichen, davor kein Leerzeichen; bei _ danach kein Buchstabe. */
function findDelim(src: string, from: number, delim: string): number {
  for (let i = from; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === '`') {
      const run = /^`+/.exec(src.slice(i))![0];
      const end = src.indexOf(run, i + run.length);
      if (end > 0) { i = end + run.length - 1; continue; }
    }
    if (src.startsWith(delim, i) && src[i - 1] !== ' ' && src[i - 1] !== '\n') {
      if (delim.length === 1 && src[i + 1] === delim) { i++; continue; }
      if (delim[0] === '_' && isWordChar(src[i + delim.length])) continue;
      return i;
    }
  }
  return -1;
}

// ───────── Als HTML ─────────

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface HtmlOptions {
  /** Ziel eines [[Seitentitel]]-Links – ohne bleibt es ein Link ohne Adresse (der Editor kümmert sich darum) */
  wikiHref?: (title: string) => string | null;
}

function inlineHtml(nodes: MdInline[], o: HtmlOptions): string {
  return nodes.map((n) => {
    switch (n.t) {
      case 'text': return escHtml(n.v);
      case 'br': return '<br>';
      case 'b': return `<strong>${inlineHtml(n.c, o)}</strong>`;
      case 'i': return `<em>${inlineHtml(n.c, o)}</em>`;
      case 's': return `<s>${inlineHtml(n.c, o)}</s>`;
      case 'code': return `<code>${escHtml(n.v)}</code>`;
      case 'a': return `<a href="${escHtml(n.href)}">${inlineHtml(n.c, o)}</a>`;
      case 'wiki': {
        const href = o.wikiHref?.(n.title);
        return `<a class="wiki${href ? '' : ' missing'}" data-wiki="${escHtml(n.title)}"${href ? ` href="${escHtml(href)}"` : ''}>${escHtml(n.title)}</a>`;
      }
    }
    return '';
  }).join('');
}

function blocksHtml(blocks: MdBlock[], o: HtmlOptions): string {
  return blocks.map((b) => {
    switch (b.t) {
      case 'h': return `<h${b.level}>${inlineHtml(parseInline(b.text), o) || '<br>'}</h${b.level}>`;
      case 'p': return `<p>${inlineHtml(parseInline(b.text), o) || '<br>'}</p>`;
      case 'hr': return '<hr>';
      case 'code': return `<pre>${escHtml(b.text) || '<br>'}</pre>`;
      case 'quote': return `<blockquote>${blocksHtml(b.blocks, o) || '<p><br></p>'}</blockquote>`;
      case 'list': {
        const tag = b.kind === 'ol' ? 'ol' : 'ul';
        const attrs = b.kind === 'check' ? ' data-check=""' : b.kind === 'ol' && b.start !== 1 ? ` start="${b.start}"` : '';
        const items = b.items.map((it) => {
          const checked = b.kind === 'check' ? ` data-checked="${it.checked ? 'true' : 'false'}"` : '';
          return `<li${checked}>${inlineHtml(parseInline(it.text), o) || '<br>'}${blocksHtml(it.children, o)}</li>`;
        }).join('');
        return `<${tag}${attrs}>${items}</${tag}>`;
      }
      case 'table': {
        const cell = (tag: 'th' | 'td', text: string, k: number) =>
          `<${tag}${b.align[k] ? ` data-align="${b.align[k]}"` : ''}>${inlineHtml(parseInline(text), o) || '<br>'}</${tag}>`;
        const head = `<thead><tr>${b.head.map((h, k) => cell('th', h, k)).join('')}</tr></thead>`;
        const body = `<tbody>${b.rows.map((r) => `<tr>${r.map((c, k) => cell('td', c, k)).join('')}</tr>`).join('')}</tbody>`;
        return `<table>${head}${body}</table>`;
      }
    }
    return '';
  }).join('');
}

/** Markdown als HTML für den Editor und die Ansicht. Jeder Text ist maskiert. */
export function mdToHtml(md: string, o: HtmlOptions = {}): string {
  return blocksHtml(parseBlocks(md), o);
}

// ───────── Als reiner Text (Suche, Ausschnitte, Vorschau) ─────────

function inlineText(nodes: MdInline[]): string {
  return nodes.map((n) => (n.t === 'text' || n.t === 'code' ? n.v : n.t === 'br' ? '\n' : n.t === 'wiki' ? n.title : inlineText(n.c))).join('');
}
function blocksText(blocks: MdBlock[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.t === 'h' || b.t === 'p') out.push(inlineText(parseInline(b.text)));
    else if (b.t === 'code') out.push(b.text);
    else if (b.t === 'quote') out.push(...blocksText(b.blocks));
    else if (b.t === 'list') for (const it of b.items) out.push(inlineText(parseInline(it.text)), ...blocksText(it.children));
    else if (b.t === 'table') {
      for (const row of [b.head, ...b.rows]) out.push(row.map((c) => inlineText(parseInline(c)).trim()).filter(Boolean).join(' · '));
    }
  }
  return out;
}

/** Der Text einer Seite ohne Markdown-Zeichen – Zeilen getrennt durch \n. */
export function mdPlain(md: string): string {
  return blocksText(parseBlocks(md)).filter((l) => l.trim()).join('\n');
}

/** Die [[Seitentitel]] einer Seite (ohne Doppelte). */
export function wikiTitles(md: string): string[] {
  const out = new Set<string>();
  const walk = (nodes: MdInline[]) => {
    for (const n of nodes) {
      if (n.t === 'wiki') out.add(n.title);
      else if (n.t === 'b' || n.t === 'i' || n.t === 's' || n.t === 'a') walk(n.c);
    }
  };
  const blocks = (list: MdBlock[]) => {
    for (const b of list) {
      if (b.t === 'h' || b.t === 'p') walk(parseInline(b.text));
      else if (b.t === 'quote') blocks(b.blocks);
      else if (b.t === 'list') for (const it of b.items) { walk(parseInline(it.text)); blocks(it.children); }
      else if (b.t === 'table') for (const c of [...b.head, ...b.rows.flat()]) walk(parseInline(c));
    }
  };
  blocks(parseBlocks(md));
  return [...out];
}

/** Links in die App: Seiten und Elemente (…/b/<Bereich>?page=<id> bzw. ?item=<id>), auch als volle Adresse. */
export function appLinks(md: string): { boardId: string; id: string }[] {
  const out: { boardId: string; id: string }[] = [];
  const re = /\/b\/([A-Za-z0-9_-]{6,40})\?(?:[^\s)#]*&)?(?:page|item)=([A-Za-z0-9_-]{6,40})/g;
  for (const m of md.matchAll(re)) if (!out.some((x) => x.boardId === m[1] && x.id === m[2])) out.push({ boardId: m[1], id: m[2] });
  return out;
}

// ───────── Aus dem Editor zurück zu Markdown ─────────

/** Das, was htmlToMd von einem DOM-Knoten braucht – so läuft es auch in Tests ohne Browser. */
export interface DomLike {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<DomLike>;
  getAttribute?: (name: string) => string | null;
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'HR', 'TABLE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'LI', 'DL', 'FIGURE']);
const kids = (n: DomLike): DomLike[] => Array.from(n.childNodes ?? []);
const attr = (n: DomLike, name: string): string | null => (n.getAttribute ? n.getAttribute(name) : null);
const isBlock = (n: DomLike) => n.nodeType === 1 && BLOCK_TAGS.has(n.nodeName.toUpperCase());

/** Text so maskieren, dass er beim Lesen genau so wieder herauskommt. */
export function escapeMd(text: string): string {
  return text
    .replace(/\\(?=[\\`*_~[\](){}#+\-.!>|]|$)/g, '\\\\')
    .replace(/[`*]/g, (c) => `\\${c}`)
    .replace(/~~/g, '\\~\\~')
    .replace(/\[\[/g, '\\[\\[')
    .replace(/\]\]/g, '\\]\\]')
    .replace(/\[(?=[^\]]*\]\()/g, '\\[')
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m) => m.replace('_', '\\_'));
}

/** Zeilenanfänge, die sonst als Block gelesen würden, bekommen einen Rückstrich. */
function guardLineStarts(text: string): string {
  return text.split('\n').map((l) => {
    if (/^\s*\d{1,9}[.)](\s|$)/.test(l)) return l.replace(/^(\s*\d{1,9})([.)])/, '$1\\$2');
    return /^(\s*)(#{1,6}(\s|$)|>|[-+*](\s|$)|(?:-{3,}|_{3,})\s*$|`{3}|~{3})/.test(l) ? l.replace(/^(\s*)/, '$1\\') : l;
  }).join('\n');
}

function styleMarks(n: DomLike): { b: boolean; i: boolean; s: boolean } {
  const style = (attr(n, 'style') ?? '').toLowerCase();
  return {
    b: /font-weight\s*:\s*(bold|[6-9]00)/.test(style),
    i: /font-style\s*:\s*italic/.test(style),
    s: /text-decoration[^;]*line-through/.test(style),
  };
}

const wrap = (inner: string, mark: string) => {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : inner;
};

function inlineMd(nodes: DomLike[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.nodeType === 3) {
      out += escapeMd((n.textContent ?? '').replace(/ /g, ' ').replace(/​/g, '').replace(/\n/g, ' '));
      continue;
    }
    if (n.nodeType !== 1) continue;
    const tag = n.nodeName.toUpperCase();
    if (tag === 'BR') { out += '\n'; continue; }
    if (tag === 'IMG' || tag === 'SCRIPT' || tag === 'STYLE') continue;
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') {
      const v = (n.textContent ?? '').replace(/ /g, ' ').replace(/\n/g, ' ');
      if (!v) continue;
      const longest = Math.max(0, ...(v.match(/`+/g) ?? []).map((r) => r.length));
      const fence = '`'.repeat(longest + 1);
      out += fence + (v.startsWith('`') || v.endsWith('`') ? ` ${v} ` : v) + fence;
      continue;
    }
    if (tag === 'A') {
      const wiki = attr(n, 'data-wiki');
      const label = inlineMd(kids(n));
      if (wiki !== null) { out += `[[${(wiki || n.textContent || '').replace(/\]\]/g, '')}]]`; continue; }
      const href = safeHref(attr(n, 'href') ?? '');
      if (!href) { out += label; continue; }
      out += label.replace(/\\/g, '') === href ? href : `[${label || href}](${href})`;
      continue;
    }
    let inner = inlineMd(kids(n).filter((c) => !isBlock(c)));
    const marks = styleMarks(n);
    if (tag === 'B' || tag === 'STRONG' || marks.b) inner = wrap(inner, '**');
    if (tag === 'I' || tag === 'EM' || marks.i) inner = wrap(inner, '*');
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || marks.s) inner = wrap(inner, '~~');
    out += inner;
  }
  // Doppelte Marker (**a****b**) zusammenziehen, damit es lesbar bleibt
  return out.replace(/\*\*\*\*/g, '').replace(/~~~~/g, '');
}

/** Inhalt eines Listeneintrags: Text vor der ersten Unterliste, dann die Unterlisten. */
function listMd(list: DomLike, indent: string): string[] {
  const tag = list.nodeName.toUpperCase();
  const check = attr(list, 'data-check') !== null;
  const start = Number(attr(list, 'start')) || 1;
  const lines: string[] = [];
  let n = start;
  const items = kids(list);
  for (const li of items) {
    if (li.nodeType === 1 && (li.nodeName.toUpperCase() === 'UL' || li.nodeName.toUpperCase() === 'OL')) {
      // Liste direkt in einer Liste (so rückt der Browser ein): gehört unter den Eintrag davor
      lines.push(...listMd(li, indent + (tag === 'OL' ? '   ' : '  ')));
      continue;
    }
    if (li.nodeType !== 1) {
      const t = (li.textContent ?? '').trim();
      if (t) lines.push(`${indent}- ${escapeMd(t)}`);
      continue;
    }
    const marker = tag === 'OL' ? `${n++}.` : '-';
    const box = check ? (attr(li, 'data-checked') === 'true' ? '[x] ' : '[ ] ') : '';
    const sub = tag === 'OL' ? ' '.repeat(marker.length + 1) : '  ';
    const inlineKids: DomLike[] = [];
    const nested: DomLike[] = [];
    for (const c of kids(li)) {
      if (c.nodeType === 1 && (c.nodeName.toUpperCase() === 'UL' || c.nodeName.toUpperCase() === 'OL')) nested.push(c);
      else if (c.nodeType === 1 && isBlock(c)) inlineKids.push(...kids(c), { nodeType: 1, nodeName: 'BR', textContent: '', childNodes: [] });
      else inlineKids.push(c);
    }
    const text = inlineMd(inlineKids).replace(/\n+$/, '').trim();
    const [first, ...rest] = guardLineStarts(text).split('\n');
    lines.push(`${indent}${marker} ${box}${first}`.trimEnd());
    for (const r of rest) lines.push(`${indent}${sub}${r}`);
    for (const l of nested) lines.push(...listMd(l, indent + sub));
  }
  return lines;
}

const SPACE: DomLike = { nodeType: 3, nodeName: '#text', textContent: ' ', childNodes: [] };
const isCell = (n: DomLike) => n.nodeType === 1 && /^T[DH]$/.test(n.nodeName.toUpperCase());

/** Inhalt einer Zelle als eine Zeile Markdown: Blöcke darin werden zu Leerzeichen, „|“ bekommt den Rückstrich. */
function cellMd(cell: DomLike): string {
  const flat: DomLike[] = [];
  const collect = (n: DomLike) => {
    for (const c of kids(n)) {
      if (c.nodeType === 1 && isBlock(c)) {
        collect(c);
        flat.push(SPACE);
      } else flat.push(c);
    }
  };
  collect(cell);
  return inlineMd(flat).replace(/\s*\n\s*/g, ' ').trim().replace(/\|/g, '\\|');
}

/** Ausrichtung einer Zelle aus dem Editor (data-align) oder aus eingefügtem HTML (style/align). */
function cellAlign(cell: DomLike): Align {
  const v = (attr(cell, 'data-align') ?? attr(cell, 'align') ?? /text-align\s*:\s*(\w+)/i.exec(attr(cell, 'style') ?? '')?.[1] ?? '').toLowerCase();
  return v === 'center' || v === 'right' || v === 'left' ? v : '';
}

/** Eine Tabelle (aus dem Editor oder eingefügt) als Markdown-Tabelle; die erste Zeile ist der Kopf. */
function tableMd(table: DomLike): string {
  const rows: DomLike[][] = [];
  const walk = (n: DomLike) => {
    for (const c of kids(n)) {
      if (c.nodeType !== 1) continue;
      const tag = c.nodeName.toUpperCase();
      if (tag === 'THEAD' || tag === 'TBODY' || tag === 'TFOOT') walk(c);
      else if (tag === 'TR') rows.push(kids(c).filter(isCell));
    }
  };
  walk(table);
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return '';
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const text = rows.map((r) => Array.from({ length: width }, (_, k) => (r[k] ? cellMd(r[k]) : '')));
  const sep = Array.from({ length: width }, (_, k) => {
    const a = rows[0][k] ? cellAlign(rows[0][k]) : '';
    return a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---';
  });
  return [line(text[0]), line(sep), ...text.slice(1).map(line)].join('\n');
}

function blocksMd(nodes: DomLike[]): string[] {
  const out: string[] = [];
  let inline: DomLike[] = [];
  const flushInline = () => {
    const text = inlineMd(inline).replace(/^\n+|\n+$/g, '');
    inline = [];
    if (text.trim()) out.push(guardLineStarts(text.split('\n').map((l) => l.trim()).join('\n')));
  };
  for (const n of nodes) {
    if (!isBlock(n)) {
      inline.push(n);
      continue;
    }
    flushInline();
    const tag = n.nodeName.toUpperCase();
    if (tag === 'HR') out.push('---');
    else if (/^H[1-6]$/.test(tag)) {
      const text = inlineMd(kids(n)).replace(/\n+/g, ' ').trim();
      if (text) out.push(`${'#'.repeat(Math.min(3, Number(tag[1])))} ${text}`);
    } else if (tag === 'UL' || tag === 'OL') {
      const lines = listMd(n, '');
      if (lines.length) out.push(lines.join('\n'));
    } else if (tag === 'PRE') {
      const text = (n.textContent ?? '').replace(/ /g, ' ').replace(/\n$/, '');
      const fence = text.includes('```') ? '~~~' : '```';
      out.push(`${fence}\n${text}\n${fence}`);
    } else if (tag === 'TABLE') {
      const md = tableMd(n);
      if (md) out.push(md);
    } else if (tag === 'BLOCKQUOTE') {
      const inner = blocksMd(kids(n)).join('\n\n');
      if (inner.trim()) out.push(inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n'));
    } else {
      // P, DIV und Verwandte: enthält es Blöcke, sind das eigene Absätze
      if (kids(n).some(isBlock)) out.push(...blocksMd(kids(n)));
      else {
        inline = kids(n);
        flushInline();
      }
    }
  }
  flushInline();
  return out;
}

/** Inhalt des Editors (oder eingefügtes HTML) als Markdown. */
export function htmlToMd(root: DomLike): string {
  return blocksMd(kids(root)).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Gleicht Zeilenenden und Leerzeilen an – zum Vergleichen, ob sich wirklich etwas geändert hat. */
export const normalizeMd = (md: string) => md.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
