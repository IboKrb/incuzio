// Schriften für den Export: dieselben wie im Board (Geist, Bricolage Grotesque), dazu Ersatzschriften für Zeichen,
// die sie nicht haben (Pfeile, Häkchen, Emojis). Der Server misst damit Text aus, bricht ihn um und zeichnet ihn –
// als Umriss fürs PNG, als eingebettete Schrift im PDF. Im Browser erledigt das alles die Seite selbst; hier gibt es
// keinen Browser.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import * as fontkit from 'fontkit';
import type { Font } from 'fontkit';
import { LineBreaker } from 'linebreak';

const require = createRequire(import.meta.url);

/** `sans` ist die Schrift für Fließtext (Geist), `display` die für Titel und freie Texte (Bricolage Grotesque). */
export type FontRole = 'sans' | 'display';

export interface Face {
  /** Eindeutiger Name, z. B. `geist-latin-500` – auch der Name, unter dem das PDF die Schrift führt */
  id: string;
  /** Familienname, wie ihn CSS kennt */
  family: string;
  weight: number;
  font: Font;
  /** Die Schrift als TTF/OTF – so bettet das PDF sie ein */
  data: Buffer;
  /** Für Schriften, die ins SVG eingebettet werden: Datei und Zeichenbereich. Ersatzschriften haben das nicht. */
  embed: { file: string; range: string } | null;
}

export interface TextStyle {
  role: FontRole;
  /** Strichstärke wie in CSS (400 … 700); gewählt wird die nächste vorhandene darunter */
  weight: number;
  /** Schriftgröße in Pixeln */
  size: number;
  /** Zusätzlicher Abstand zwischen den Zeichen in Pixeln (CSS letter-spacing) */
  tracking?: number;
}

export interface Run { face: Face; text: string; /** Abstand vom Zeilenanfang in Pixeln */ x: number; width: number }
export interface Line { text: string; width: number; runs: Run[] }

// Ligaturen aus: „fi“ bleibt zwei Zeichen – sonst findet die Suche im PDF solche Wörter nicht
export const FEATURES: Record<string, boolean> = { liga: false };

// ───────── WOFF → TTF ─────────

/**
 * Packt eine WOFF-Datei (Version 1) zu einer gewöhnlichen TTF/OTF-Datei aus. Die Schriftpakete liefern nur WOFF und
 * WOFF2 – PDF und Bildausgabe brauchen die unverpackte Form.
 */
export function woffToSfnt(woff: Buffer): Buffer {
  if (woff.length < 44 || woff.readUInt32BE(0) !== 0x774f4646) throw new Error('Not a WOFF file');
  const count = woff.readUInt16BE(12);
  const header = Buffer.alloc(12 + count * 16);
  woff.copy(header, 0, 4, 8); // Kennung der Schriftart (TrueType oder CFF)
  header.writeUInt16BE(count, 4);
  const pow = 2 ** Math.floor(Math.log2(count));
  header.writeUInt16BE(pow * 16, 6);
  header.writeUInt16BE(Math.log2(pow), 8);
  header.writeUInt16BE(count * 16 - pow * 16, 10);
  const chunks: Buffer[] = [header];
  let offset = header.length;
  for (let i = 0; i < count; i++) {
    const entry = 44 + i * 20;
    const at = woff.readUInt32BE(entry + 4);
    const packed = woff.readUInt32BE(entry + 8);
    const size = woff.readUInt32BE(entry + 12);
    const raw = woff.subarray(at, at + packed);
    const table = packed < size ? zlib.inflateSync(raw) : raw;
    if (table.length !== size) throw new Error('WOFF file is damaged');
    const out = 12 + i * 16;
    woff.copy(header, out, entry, entry + 4); // Name der Tabelle
    woff.copy(header, out + 4, entry + 16, entry + 20); // Prüfsumme
    header.writeUInt32BE(offset, out + 8);
    header.writeUInt32BE(size, out + 12);
    const padded = Buffer.alloc(Math.ceil(size / 4) * 4);
    table.copy(padded);
    chunks.push(padded);
    offset += padded.length;
  }
  return Buffer.concat(chunks);
}

// ───────── Schriften laden ─────────

interface Family { pkg: string; file: string; family: string; subsets: string[]; weights: number[] }

const FAMILIES: Record<FontRole, Family> = {
  sans: { pkg: '@fontsource/geist', file: 'geist', family: 'Geist', subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'vietnamese'], weights: [400, 500, 600, 700] },
  display: { pkg: '@fontsource/bricolage-grotesque', file: 'bricolage-grotesque', family: 'Bricolage Grotesque', subsets: ['latin', 'latin-ext', 'vietnamese'], weights: [400, 500, 600, 700] },
};

/** So nennt das SVG die Schriften – mit Ausweichschriften, falls ein Programm die eingebetteten nicht liest. */
export const CSS_FAMILY: Record<FontRole, string> = {
  sans: "Geist, 'Geist Variable', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  display: "'Bricolage Grotesque', 'Bricolage Grotesque Variable', Geist, system-ui, -apple-system, 'Segoe UI', sans-serif",
};

const open = (data: Buffer): Font => fontkit.create(data) as Font;

/** Ordner `files` eines Fontsource-Pakets. */
const filesDir = (f: Family) => path.dirname(require.resolve(`${f.pkg}/files/${f.file}-latin-${f.weights[0]}-normal.woff`));

interface Loaded {
  /** role → weight → Schriften in der Reihenfolge, in der nach einem Zeichen gesucht wird */
  primary: Record<FontRole, Map<number, Face[]>>;
  /** Ersatzschriften: [normal, fett] mit breiter Zeichenabdeckung, danach Emojis */
  wide: [Face, Face];
  emoji: Face[];
}

let loaded: Loaded | null = null;

function load(): Loaded {
  if (loaded) return loaded;
  const primary = { sans: new Map<number, Face[]>(), display: new Map<number, Face[]>() };
  for (const role of ['sans', 'display'] as const) {
    const f = FAMILIES[role];
    const dir = filesDir(f);
    const ranges: Record<string, string> = JSON.parse(fs.readFileSync(path.join(dir, '..', 'unicode.json'), 'utf8'));
    for (const weight of f.weights) {
      primary[role].set(weight, f.subsets.map((subset) => {
        const base = path.join(dir, `${f.file}-${subset}-${weight}-normal`);
        const data = woffToSfnt(fs.readFileSync(`${base}.woff`));
        return { id: `${f.file}-${subset}-${weight}`, family: f.family, weight, font: open(data), data, embed: { file: `${base}.woff2`, range: ranges[subset] ?? '' } };
      }));
    }
  }
  const dejavu = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
  const wide = (['DejaVuSans', 'DejaVuSans-Bold'] as const).map((name, i): Face => {
    const data = fs.readFileSync(path.join(dejavu, `${name}.ttf`));
    return { id: name.toLowerCase(), family: 'DejaVu Sans', weight: i ? 700 : 400, font: open(data), data, embed: null };
  }) as [Face, Face];
  const emojiDir = path.dirname(require.resolve('@fontsource/noto-emoji/files/noto-emoji-0-400-normal.woff'));
  const emoji = fs.readdirSync(emojiDir)
    .filter((name) => /^noto-emoji-\d+-400-normal\.woff$/.test(name))
    .sort((a, b) => Number(a.split('-')[2]) - Number(b.split('-')[2]))
    .map((name): Face => {
      const data = woffToSfnt(fs.readFileSync(path.join(emojiDir, name)));
      return { id: name.replace('-400-normal.woff', ''), family: 'Noto Emoji', weight: 400, font: open(data), data, embed: null };
    });
  loaded = { primary, wide, emoji };
  return loaded;
}

const chains = new Map<string, Face[]>();

/** Die Schriften, in denen ein Text dieser Art gesetzt wird – die erste, die ein Zeichen hat, zeichnet es. */
export function chainFor(role: FontRole, weight: number): Face[] {
  const key = `${role}/${weight}`;
  let chain = chains.get(key);
  if (!chain) {
    const all = load();
    const nearest = (r: FontRole) => {
      const have = FAMILIES[r].weights;
      return Math.max(...have.filter((w) => w <= weight), have[0]);
    };
    chain = [
      ...all.primary[role].get(nearest(role))!,
      // Titel-Schrift ohne das Zeichen (etwa Kyrillisch): erst die Textschrift, dann die Ersatzschriften
      ...(role === 'display' ? all.primary.sans.get(nearest('sans'))! : []),
      all.wide[weight >= 600 ? 1 : 0],
      ...all.emoji,
    ];
    chains.set(key, chain);
  }
  return chain;
}

// ───────── Text in Schriften aufteilen und ausmessen ─────────

const pickCache = new Map<Face[], Map<number, Face>>();

function faceFor(chain: Face[], cp: number): Face {
  let cache = pickCache.get(chain);
  if (!cache) pickCache.set(chain, (cache = new Map()));
  let face = cache.get(cp);
  if (!face) {
    face = chain.find((f) => f.font.hasGlyphForCodePoint(cp)) ?? chain[0];
    cache.set(cp, face);
  }
  return face;
}

/** Zeichen, die sich an das Zeichen davor hängen (Akzente, Emoji-Verbinder, Hauttöne) – sie wechseln die Schrift nicht. */
const clings = (cp: number) =>
  cp === 0x200d || cp === 0x20e3 || (cp >= 0x300 && cp <= 0x36f) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1f3fb && cp <= 0x1f3ff);

const widths = new Map<string, number>();

/** Breite eines Textstücks in einer Schrift, in Geviert (× Schriftgröße = Pixel). */
function advance(face: Face, text: string): number {
  const key = `${face.id}\u0000${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    w = face.font.layout(text, FEATURES).advanceWidth / face.font.unitsPerEm;
    if (widths.size > 60_000) widths.clear();
    widths.set(key, w);
  }
  return w;
}

/** Teilt einen einzeiligen Text in Stücke je Schrift und misst sie aus. */
export function shape(text: string, style: TextStyle): Line {
  const chain = chainFor(style.role, style.weight);
  const tracking = style.tracking ?? 0;
  const runs: Run[] = [];
  let x = 0;
  let face: Face | null = null;
  let part = '';
  const flush = () => {
    if (!face || !part) return;
    const width = advance(face, part) * style.size + tracking * [...part].length;
    runs.push({ face, text: part, x, width });
    x += width;
    part = '';
  };
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const current: Face | null = face;
    let next: Face;
    if (current && (clings(cp) || (ch === ' ' && current.font.hasGlyphForCodePoint(cp)))) next = current;
    else next = faceFor(chain, cp);
    if (next !== current) {
      flush();
      face = next;
    }
    part += ch;
  }
  flush();
  return { text, width: x, runs };
}

/** Breite eines einzeiligen Textes, so wie er gezeichnet wird (in der nächsten vorhandenen Strichstärke darunter). */
export const measure = (text: string, style: TextStyle): number => shape(text, style).width;

/**
 * Breite, wie der Browser sie misst. Das Board benutzt stufenlose Schriften und setzt z. B. Formen in Stärke 550 –
 * die gibt es hier nicht als eigene Datei. Zwischen zwei vorhandenen Stärken wächst die Breite gleichmäßig, also
 * lässt sie sich aus den beiden Nachbarn mitteln. Damit bricht der Export an denselben Stellen um wie das Board.
 */
export function browserWidth(text: string, style: TextStyle): number {
  const have = FAMILIES[style.role].weights;
  const lower = Math.max(...have.filter((w) => w <= style.weight), have[0]);
  const upper = Math.min(...have.filter((w) => w >= style.weight), have[have.length - 1]);
  const low = measure(text, { ...style, weight: lower });
  if (upper <= lower) return low;
  const t = (style.weight - lower) / (upper - lower);
  return low + t * (measure(text, { ...style, weight: upper }) - low);
}

/** Höhe über und unter der Grundlinie, wie der Browser sie für die Zeilenhöhe nimmt – in Geviert. */
export function metrics(role: FontRole, weight: number): { ascent: number; descent: number } {
  const { font } = chainFor(role, weight)[0];
  return { ascent: font.ascent / font.unitsPerEm, descent: -font.descent / font.unitsPerEm };
}

/**
 * Abstand der Grundlinie von der Oberkante einer Zeile der Höhe `lineHeight`. Gerechnet wie im Browser: Ober- und
 * Unterlänge der Schrift auf ganze Pixel gerundet; was von der Zeilenhöhe übrig bleibt, liegt je zur Hälfte darüber
 * und darunter (die obere Hälfte abgerundet). Damit sitzt der Text im Export auf demselben Pixel wie auf dem Board.
 */
export function baseline(style: TextStyle, lineHeight: number): number {
  const m = metrics(style.role, style.weight);
  const ascent = Math.round(m.ascent * style.size);
  const descent = Math.round(m.descent * style.size);
  return Math.floor((lineHeight - (ascent + descent)) / 2) + ascent;
}

// ───────── Umbrechen ─────────

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Zeilenumbruch, Wagenrücklauf, Tabulator – als Zahlen, damit hier keine unsichtbaren Zeichen im Quelltext stehen. */
const LF = 10;
const CR = 13;
const TAB = 9;
/** Steuerzeichen und unsichtbare Trenner (Zeilen- und Absatztrenner, BOM). */
const invisible = (cp: number) => cp < 0x20 || cp === 0x7f || cp === 0x2028 || cp === 0x2029 || cp === 0xfeff;

/** Tabs werden zu Leerzeichen, und raus mit allem, was keine Schrift zeichnen kann – übrig bleibt, was man sieht. */
function tidy(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === LF || cp === CR) out += ch;
    else if (cp === TAB) out += '    ';
    else if (!invisible(cp)) out += ch;
  }
  return out;
}

/**
 * Zerlegt einen Absatz in Stücke, zwischen denen umgebrochen werden darf. Grundlage sind die Unicode-Regeln, mit zwei
 * Abweichungen, die der Browser so macht: Hinter einem Schrägstrich wird nicht getrennt („Genres/Kategorien“ bleibt
 * zusammen), hinter Leerzeichen dagegen immer (auch zwischen einem Anführungszeichen und einer Klammer).
 */
function pieces(paragraph: string): string[] {
  const cuts = new Set<number>([paragraph.length]);
  const breaker = new LineBreaker(paragraph);
  for (let bk = breaker.nextBreak(); bk; bk = breaker.nextBreak()) {
    if (paragraph[bk.position - 1] !== '/') cuts.add(bk.position);
  }
  for (let i = 1; i < paragraph.length; i++) {
    if (paragraph[i - 1] === ' ' && paragraph[i] !== ' ') cuts.add(i);
  }
  const out: string[] = [];
  let from = 0;
  for (const at of [...cuts].sort((a, b) => a - b)) {
    if (at > from) out.push(paragraph.slice(from, at));
    from = at;
  }
  return out;
}

/**
 * Bricht Text so um, wie das Board es tut (CSS `white-space: pre-wrap; overflow-wrap: anywhere`): an Zeilenumbrüchen
 * immer, sonst an Wortgrenzen, und ein Wort, das allein nicht in die Zeile passt, mittendrin.
 */
export function wrap(raw: string, style: TextStyle, maxWidth: number): Line[] {
  const lines: Line[] = [];
  const limit = maxWidth > 0 && Number.isFinite(maxWidth) ? maxWidth + 0.01 : Infinity;
  for (const paragraph of tidy(raw).split(/\r\n|\r|\n/)) {
    if (limit === Infinity || browserWidth(paragraph.trimEnd(), style) <= limit) {
      lines.push(shape(paragraph.trimEnd(), style));
      continue;
    }
    let line = '';
    const push = () => {
      lines.push(shape(line.trimEnd(), style));
      line = '';
    };
    for (const piece of pieces(paragraph)) {
      // Leerzeichen am Zeilenende hängen über und zählen nicht mit
      if (line && browserWidth(line + piece.trimEnd(), style) > limit) push();
      if (!line && browserWidth(piece.trimEnd(), style) > limit) {
        // Ein einzelnes Wort ist breiter als die Zeile: Zeichen für Zeichen füllen
        for (const { segment } of graphemes.segment(piece)) {
          if (line && browserWidth((line + segment).trimEnd(), style) > limit) push();
          line += segment;
        }
      } else {
        line += piece;
      }
    }
    push();
  }
  return lines;
}

/** Kürzt einen einzeiligen Text mit „…“, bis er in `maxWidth` passt. */
export function fit(raw: string, style: TextStyle, maxWidth: number): Line {
  const text = tidy(raw).replace(/\s*[\r\n]+\s*/g, ' ').trim();
  if (!text || browserWidth(text, style) <= maxWidth + 0.01) return shape(text, style);
  const parts = [...graphemes.segment(text)].map((s) => s.segment);
  let lo = 0;
  let hi = parts.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (browserWidth(parts.slice(0, mid).join('').trimEnd() + '…', style) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return shape(parts.slice(0, lo).join('').trimEnd() + '…', style);
}

/** Umbrechen auf höchstens `max` Zeilen; was nicht mehr passt, endet mit „…“ (CSS line-clamp). */
export function clamp(raw: string, style: TextStyle, maxWidth: number, max: number): Line[] {
  const lines = wrap(raw, style, maxWidth);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  kept[max - 1] = fit(`${kept[max - 1].text}…`, style, maxWidth);
  // Passte die letzte Zeile schon genau, hängt jetzt ein „…“ zu viel dran – fit hat sie dann passend gekürzt
  return kept;
}

// ───────── Umrisse (für die Bildausgabe) ─────────

export interface Glyph { /** Eindeutig je Schrift und Zeichenform */ key: string; /** Umriss in Schrift-Einheiten, y nach oben */ d: string; x: number; y: number; scale: number }

const outlines = new Map<string, string>();

/** Die Zeichen eines Textstücks als Umrisse: wo jedes steht (Grundlinie bei y = 0) und wie groß. */
export function glyphs(run: Run, style: TextStyle): Glyph[] {
  const { font } = run.face;
  const scale = style.size / font.unitsPerEm;
  const tracking = style.tracking ?? 0;
  const laid = font.layout(run.text, FEATURES);
  const out: Glyph[] = [];
  let pen = 0;
  // Der Zeichenabstand gilt je Zeichen des Textes, nicht je Zeichenform – bei 1:1 (der Regelfall) ist das dasselbe
  const perGlyph = laid.glyphs.length ? (tracking * [...run.text].length) / laid.glyphs.length : 0;
  laid.glyphs.forEach((g, i) => {
    const pos = laid.positions[i];
    const key = `${run.face.id}-${g.id}`;
    let d = outlines.get(key);
    if (d === undefined) {
      d = g.path.toSVG();
      if (outlines.size > 20_000) outlines.clear();
      outlines.set(key, d);
    }
    if (d) out.push({ key, d, x: pen + pos.xOffset * scale, y: -pos.yOffset * scale, scale });
    pen += pos.xAdvance * scale + perGlyph;
  });
  return out;
}

/** Die WOFF2-Datei einer Schrift als Base64 – zum Einbetten ins SVG. */
export function embedData(face: Face): string | null {
  if (!face.embed) return null;
  try {
    return fs.readFileSync(face.embed.file).toString('base64');
  } catch {
    return null;
  }
}
