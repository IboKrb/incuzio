// Aus den Elementen eines Bereichs wird eine Zeichnung: Rechtecke, Pfade, Textzeilen, Bilder – fertig ausgemessen
// und umgebrochen. SVG, PNG und PDF entstehen alle aus dieser einen Zeichnung, deshalb sehen sie gleich aus.
// Die Maße folgen dem Stylesheet des Boards (src/styles/board.css); wer dort etwas ändert, zieht es hier nach.
import type { Item } from '../../shared/types.ts';
import { pastelOf, vividOf } from '../../shared/colors.ts';
import { lineDrawing, roundedPath } from '../../shared/geometry.ts';
import { midpoint } from '../../shared/route.ts';
import { strokePath } from '../../shared/stroke.ts';
import { ER_HEAD, ER_ROW, entityFields, isCard, isRelation, notationOf, relationMarks } from '../../shared/er.ts';
import { tr } from '../i18n.ts';
import { baseline, clamp, fit, metrics, shape, wrap } from './fonts.ts';
import type { Face, FontRole, Line, TextStyle } from './fonts.ts';

// ───────── Farben der beiden Designs (wie in src/styles/base.css) ─────────

export type ThemeName = 'light' | 'dark';
export interface Theme {
  canvas: string; ink: string; bg: string; surface: string; surface2: string; surface3: string;
  lineStrong: string; text: string; text2: string; text3: string; ok: string;
  /** Akzentfarbe auf einer hellen Fläche (Datei-Symbol, Anbieter einer Einbettung) */
  accentInk: string;
  accentSoft: { color: string; opacity: number };
}
export const THEMES: Record<ThemeName, Theme> = {
  light: {
    canvas: '#efeee8', ink: '#1b1c22', bg: '#f3f2ed', surface: '#ffffff', surface2: '#f7f6f2', surface3: '#eceae4',
    lineStrong: '#cbc8bd', text: '#1b1c22', text2: '#595b69', text3: '#8c8e9a', ok: '#18794e',
    accentInk: '#9a5b00', accentSoft: { color: '#f09600', opacity: 0.14 },
  },
  dark: {
    canvas: '#13141a', ink: '#f1f1f5', bg: '#0f1015', surface: '#17181e', surface2: '#1e2028', surface3: '#282b36',
    lineStrong: '#3b3f4e', text: '#ececf1', text2: '#a8abbb', text3: '#737789', ok: '#46c98b',
    accentInk: '#ffb224', accentSoft: { color: '#ffb224', opacity: 0.13 },
  },
};

// ───────── Die Zeichnung ─────────

export interface Box { x: number; y: number; w: number; h: number }

export interface Paint {
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  /** In den Einheiten des Pfades – bei einem skalierten Pfad (Symbol) wächst die Linie mit */
  strokeWidth?: number;
  dash?: [number, number];
  /** Runde Enden und Ecken */
  round?: boolean;
  opacity?: number;
}

export type Node =
  | ({ t: 'rect'; x: number; y: number; w: number; h: number; r?: number } & Paint)
  | ({ t: 'ellipse'; cx: number; cy: number; rx: number; ry: number } & Paint)
  | ({ t: 'path'; d: string; /** Verschiebung und Maßstab, z. B. für Symbole und Freihand-Striche */ at?: { x: number; y: number }; scale?: { x: number; y: number } } & Paint)
  | { t: 'text'; style: TextStyle; color: string; opacity?: number; lines: PlacedLine[] }
  | { t: 'image'; x: number; y: number; w: number; h: number; key: string; opacity?: number }
  | { t: 'group'; id?: string; kind?: string; href?: string; box?: Box; clip?: Box & { r: number }; children: Node[] };

/** Eine Textzeile an ihrem Platz: `x` ist der linke Rand, `y` die Grundlinie. */
export interface PlacedLine extends Line { x: number; y: number; centered?: boolean }

export interface SceneImage { mime: string; data: Buffer }

export interface Scene {
  /** Fläche, die alle Elemente zusammen belegen – ohne Rand */
  bounds: Box;
  nodes: Node[];
  theme: Theme;
  images: Map<string, SceneImage>;
  /** Die Schriften, die vorkommen (fürs Einbetten ins SVG) */
  faces: Set<Face>;
  /** Zahl der gezeichneten Elemente */
  count: number;
}

// ───────── Bilder, die ein Bereich braucht ─────────

export interface ImageRef {
  /** Schlüssel in `Scene.images` */
  key: string;
  /** Hochgeladene Datei … */
  fileId?: string;
  /** … oder ein Bild im Netz */
  url?: string;
  /** Größe, in der das Bild gezeigt wird */
  w: number;
  h: number;
}

const httpUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

/** Vorschaubild einer Einbettung (wie embedPoster in src/board/media.ts). */
const posterOf = (it: Item): string | null =>
  it.data.provider === 'youtube' && typeof it.data.key === 'string' && /^[\w-]{6,15}$/.test(it.data.key) ? `https://i.ytimg.com/vi/${it.data.key}/hqdefault.jpg` : null;

function imageKey(it: Item): { key: string; fileId?: string; url?: string } | null {
  if (it.type === 'image') {
    if (typeof it.data.fileId === 'string' && it.data.fileId) return { key: `file:${it.data.fileId}`, fileId: it.data.fileId };
    const url = httpUrl(it.data.src);
    return url ? { key: `url:${url}`, url } : null;
  }
  const url = it.type === 'link' ? httpUrl(it.data.image) : it.type === 'embed' ? posterOf(it) : null;
  return url ? { key: `url:${url}`, url } : null;
}

/** Welche Bilder die Zeichnung dieser Elemente braucht – der Aufrufer lädt sie und gibt sie `buildScene` mit. */
export function imageRefs(items: Item[]): ImageRef[] {
  const seen = new Map<string, ImageRef>();
  for (const it of items) {
    const ref = imageKey(it);
    if (!ref) continue;
    const w = Math.max(1, it.w);
    const h = Math.max(1, it.h);
    const known = seen.get(ref.key);
    if (known) {
      known.w = Math.max(known.w, w);
      known.h = Math.max(known.h, h);
    } else {
      seen.set(ref.key, { ...ref, w, h });
    }
  }
  return [...seen.values()];
}

// ───────── Kleine Symbole (Umrisse aus Lucide, 24 × 24, Linienstärke 2) ─────────

const ICONS = {
  image: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M11 9a2 2 0 1 1-4 0a2 2 0 0 1 4 0z M21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21',
  file: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z M14 2v4a2 2 0 0 0 2 2h4',
  fileText: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8',
  music: 'M9 18V5l12-2v13 M9 18a3 3 0 1 1-6 0a3 3 0 0 1 6 0z M21 16a3 3 0 1 1-6 0a3 3 0 0 1 6 0z',
  film: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M7 3v18 M3 7.5h4 M3 12h18 M3 16.5h4 M17 3v18 M17 7.5h4 M17 16.5h4',
  globe: 'M22 12a10 10 0 1 1-20 0a10 10 0 0 1 20 0z M12 2a14.5 14.5 0 0 0 0 20a14.5 14.5 0 0 0 0-20 M2 12h20',
  check: 'M20 6L9 17l-5-5',
  play: 'M6 3l14 9l-14 9z',
} as const;

// ───────── Aufbau ─────────

const num = (v: unknown, fallback: number): number => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const oneLine = (v: unknown): string => text(v).replace(/\s*[\r\n]+\s*/g, ' ').trim();

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** `lang`: Sprache der Platzhalter für fehlende Titel und Bilder (die der Anfrage; ohne Angabe Englisch) */
export interface SceneOptions { theme: ThemeName; images?: Map<string, SceneImage>; lang?: string | null }

/** Baut die Zeichnung für diese Elemente – in der Reihenfolge, in der das Board sie stapelt. */
export function buildScene(items: Item[], opts: SceneOptions): Scene {
  const theme = THEMES[opts.theme];
  const label = (key: string) => tr(opts.lang, `server-content:export.placeholder.${key}`);
  const images = opts.images ?? new Map<string, SceneImage>();
  const faces = new Set<Face>();
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const grow = (x: number, y: number, w: number, h: number) => {
    if (![x, y, w, h].every(Number.isFinite)) return;
    x1 = Math.min(x1, x); y1 = Math.min(y1, y);
    x2 = Math.max(x2, x + w); y2 = Math.max(y2, y + h);
  };
  const ink = (hue: unknown) => vividOf(hue) ?? theme.ink;

  /**
   * Textzeilen an ihren Platz setzen: `left` ist der linke Rand (oder die Mitte), `top` die Oberkante der ersten Zeile.
   * `base` legt den Abstand der Grundlinie von `top` selbst fest – für Text, der sich an einer anderen Zeile ausrichtet.
   */
  const place = (lines: Line[], style: TextStyle, left: number, top: number, lineHeight: number, color: string, extra: { centered?: boolean; opacity?: number; base?: number } = {}): Node => {
    const base = extra.base ?? baseline(style, lineHeight);
    const m = metrics(style.role, style.weight);
    const placed = lines.map((line, i): PlacedLine => {
      const x = extra.centered ? left - line.width / 2 : left;
      const y = top + i * lineHeight + base;
      for (const run of line.runs) faces.add(run.face);
      if (line.text) grow(x, y - m.ascent * style.size, line.width, (m.ascent + m.descent) * style.size);
      return { ...line, x, y, centered: extra.centered };
    });
    return { t: 'text', style, color, lines: placed.filter((l) => l.text), ...(extra.opacity !== undefined ? { opacity: extra.opacity } : {}) };
  };
  const icon = (name: keyof typeof ICONS, x: number, y: number, size: number, color: string, filled = false): Node => ({
    t: 'path', d: ICONS[name], at: { x, y }, scale: { x: size / 24, y: size / 24 },
    ...(filled ? { fill: color } : { stroke: color, strokeWidth: 2, round: true }),
  });
  /** Karte wie Datei, Link, Checkliste: Fläche mit feinem Rand (der Rand liegt innen, wie in CSS). */
  const card = (x: number, y: number, w: number, h: number, r: number): Node =>
    ({ t: 'rect', x: x + 0.5, y: y + 0.5, w: Math.max(1, w - 1), h: Math.max(1, h - 1), r: Math.max(0, r - 0.5), fill: theme.surface, stroke: theme.lineStrong, strokeWidth: 1 });
  const sans = (weight: number, size: number): TextStyle => ({ role: 'sans', weight, size });
  const display = (weight: number, size: number, tracking?: number): TextStyle => ({ role: 'display' as FontRole, weight, size, ...(tracking ? { tracking } : {}) });

  /** Runder Abspiel-Knopf in der Mitte einer Fläche (Video, Einbettung). */
  const playButton = (cx: number, cy: number, size: number): Node[] => [
    { t: 'ellipse', cx, cy, rx: size / 2, ry: size / 2, fill: '#0f1015', fillOpacity: 0.68, stroke: '#ffffff', strokeWidth: 1.5, opacity: 1 },
    { t: 'path', d: ICONS.play, at: { x: cx - size * 0.2 + size * 0.03, y: cy - size * 0.2 }, scale: { x: (size * 0.4) / 24, y: (size * 0.4) / 24 }, fill: '#ffffff' },
  ];
  /** Bild, das seine Fläche füllt (beschnitten, mit runden Ecken). */
  const picture = (key: string, x: number, y: number, w: number, h: number, r: number, opacity?: number): Node =>
    ({ t: 'group', clip: { x, y, w, h, r }, children: [{ t: 'image', x, y, w, h, key, ...(opacity !== undefined ? { opacity } : {}) }] });
  /** Bildunterschrift unter Bildern und Videos. */
  const caption = (it: Item): Node[] => {
    const title = oneLine(it.data.title);
    if (!title) return [];
    const style = sans(550, 13);
    return [place([fit(title, style, it.w)], style, it.x, it.y + it.h + 6, 16.9, theme.text2)];
  };

  /**
   * Elementarten, die der Export (noch) nicht kennt, erscheinen als schlichte Karte mit ihrem Titel – so fehlt in der
   * Zeichnung nichts, auch wenn das Board eine neue Art dazubekommt, bevor sie hier ihre eigene Zeichnung hat.
   */
  const generic = (it: Item): Node[] => {
    const style = sans(600, 14);
    const label = oneLine(it.data.title) || oneLine(it.data.name) || oneLine(it.data.text) || String(it.type);
    const lines = clamp(label, style, Math.max(20, it.w - 26), Math.max(1, Math.floor((it.h - 20) / 19.6)));
    return [card(it.x, it.y, it.w, it.h, 10), place(lines, style, it.x + 13, it.y + 11, 19.6, theme.text)];
  };

  const draw: Record<string, (it: Item) => Node[]> = {
    frame(it) {
      const color = pastelOf(it.data.color);
      const out: Node[] = [{
        t: 'rect', x: it.x + 0.75, y: it.y + 0.75, w: Math.max(1, it.w - 1.5), h: Math.max(1, it.h - 1.5), r: 11.25,
        fill: color, fillOpacity: 0.07, stroke: color, strokeWidth: 1.5,
      }];
      const title = oneLine(it.data.title);
      if (title) {
        const style = display(650, 15);
        out.push(place([fit(title, style, Math.max(40, it.w - 4))], style, it.x + 2, it.y - 6 - 18, 18, color));
      }
      return out;
    },

    note(it) {
      const style = sans(500, 16);
      const lineHeight = 21.6;
      const body = text(it.data.text);
      const lines = body.trim() ? wrap(body, style, it.w - 28) : [];
      // Passt der Text nicht in die Notiz, wächst sie nach unten – abgeschnitten wird nichts
      const h = Math.max(it.h, lines.length * lineHeight + 28);
      return [
        { t: 'rect', x: it.x, y: it.y + 1.5, w: it.w, h, r: 3, fill: '#000000', fillOpacity: 0.16 },
        { t: 'rect', x: it.x, y: it.y, w: it.w, h, r: 3, fill: pastelOf(it.data.color) },
        ...(lines.length ? [place(lines, style, it.x + 14, it.y + 14, lineHeight, '#1d1c16')] : []),
      ];
    },

    text(it) {
      const size = Math.min(400, Math.max(6, num(it.data.size, 24) || 24));
      const style = display(size >= 32 ? 650 : 450, size, -0.01 * size);
      const body = text(it.data.text);
      if (!body.trim()) return [];
      return [place(wrap(body, style, it.w - 8), style, it.x + 4, it.y + 2, 1.22 * size, ink(it.data.color))];
    },

    shape(it) {
      const sw = 2.5;
      const vivid = vividOf(it.data.color);
      const paint: Paint = { fill: vivid ?? theme.ink, fillOpacity: vivid ? 0.2 : 0.07, stroke: vivid ?? theme.ink, strokeWidth: sw };
      const { x, y, w, h } = it;
      const kind = it.data.kind;
      const outline: Node = kind === 'ellipse'
        ? { t: 'ellipse', cx: x + w / 2, cy: y + h / 2, rx: Math.max(1, w / 2 - sw / 2), ry: Math.max(1, h / 2 - sw / 2), ...paint }
        : kind === 'diamond'
          ? { t: 'path', d: `M${x + w / 2},${y + sw / 2} L${x + w - sw / 2},${y + h / 2} L${x + w / 2},${y + h - sw / 2} L${x + sw / 2},${y + h / 2} Z`, round: true, ...paint }
          : { t: 'rect', x: x + sw / 2, y: y + sw / 2, w: Math.max(1, w - sw), h: Math.max(1, h - sw), r: Math.max(0, Math.min(12, w / 4, h / 4)), ...paint };
      const body = text(it.data.text);
      if (!body.trim()) return [outline];
      const style = sans(550, 15);
      const lineHeight = 19.5;
      const lines = wrap(body, style, w - 24);
      return [outline, place(lines, style, x + w / 2, y + h / 2 - (lines.length * lineHeight) / 2, lineHeight, theme.ink, { centered: true })];
    },

    line(it) {
      const g = lineDrawing(it);
      if (g.pts.length < 2) return [];
      const color = ink(it.data.color);
      const abs = (p: { x: number; y: number }) => ({ x: it.x + p.x, y: it.y + p.y });
      const reach = Math.max(g.width, g.head ? Math.max(13, g.width * 4.5) : 0);
      for (const p of g.pts) grow(it.x + p.x - reach, it.y + p.y - reach, 2 * reach, 2 * reach);
      const out: Node[] = [{
        t: 'path', d: roundedPath(g.shown.map(abs), 12), stroke: color, strokeWidth: g.width, round: true,
        ...(it.data.dash ? { dash: [g.width * 2.6, g.width * 2.6] as [number, number] } : {}),
      }];
      if (g.head) {
        const [a, b, c] = g.head.map(abs);
        out.push({ t: 'path', d: `M${a.x},${a.y} L${b.x},${b.y} L${c.x},${c.y} Z`, fill: color, stroke: color, strokeWidth: g.width * 0.5, round: true });
      }
      // ER-Modell: Zeichen an den Enden einer Beziehung (wie in der App, gleiche Geometrie aus shared/er.ts)
      if (isRelation(it)) {
        const marks = relationMarks(g.pts, isCard(it.data.cardA) ? it.data.cardA : null, isCard(it.data.cardB) ? it.data.cardB : null, notationOf(it));
        const mw = Math.max(1.6, g.width * 0.8);
        for (const m of marks) {
          if (m.d) out.push({ t: 'path', d: m.d, at: { x: it.x, y: it.y }, scale: { x: 1, y: 1 }, stroke: color, strokeWidth: mw, round: true });
          else if (m.circle) out.push({ t: 'ellipse', cx: it.x + m.circle.cx, cy: it.y + m.circle.cy, rx: m.circle.r, ry: m.circle.r, fill: theme.canvas, stroke: color, strokeWidth: mw });
          else if (m.text) {
            const style = sans(700, 13);
            const ln = shape(m.text.s, style);
            const mt = metrics(style.role, style.weight);
            out.push(place([ln], style, it.x + m.text.x, it.y + m.text.y, 0, color, { centered: true, base: ((mt.ascent - mt.descent) / 2) * style.size }));
          }
        }
      }
      const label = oneLine(it.data.title);
      if (label) {
        // Auf dem Board unterbricht ein Rand in Board-Farbe die Linie hinter der Schrift – hier ein Feld in derselben Farbe
        const style = sans(600, 13);
        const line = shape(label, style);
        const at = abs(midpoint(g.pts));
        out.push({ t: 'rect', x: at.x - line.width / 2 - 5, y: at.y - 10, w: line.width + 10, h: 20, r: 6, fill: theme.canvas });
        // Die Schrift sitzt mit ihrer Mitte auf der Linie (SVG: dominant-baseline central)
        const m = metrics(style.role, style.weight);
        out.push(place([line], style, at.x, at.y, 0, theme.ink, { centered: true, base: ((m.ascent - m.descent) / 2) * style.size }));
      }
      return out;
    },

    entity(it) {
      const fields = entityFields(it);
      const color = pastelOf(it.data.color ?? 'blue');
      const out: Node[] = [
        card(it.x, it.y, it.w, it.h, 10),
        { t: 'rect', x: it.x + 0.5, y: it.y + 0.5, w: Math.max(1, it.w - 1), h: ER_HEAD, r: 9.5, fill: color, fillOpacity: 0.28 },
        { t: 'path', d: `M${it.x + 1},${it.y + ER_HEAD} L${it.x + it.w - 1},${it.y + ER_HEAD}`, stroke: theme.lineStrong, strokeWidth: 1 },
      ];
      const titleStyle = display(650, 15);
      const title = oneLine(it.data.name);
      out.push(place([fit(title || label('table'), titleStyle, Math.max(40, it.w - 24))], titleStyle, it.x + 12, it.y + 10, 18, title ? theme.text : theme.text3));
      const nameStyle = sans(400, 13);
      const keyStyle = sans(650, 13);
      const typeStyle = sans(400, 11.5);
      const badgeStyle = sans(700, 9.5);
      fields.forEach((f, i) => {
        const top = it.y + ER_HEAD + i * ER_ROW;
        if (i) out.push({ t: 'path', d: `M${it.x + 6},${top} L${it.x + it.w - 6},${top}`, stroke: theme.lineStrong, strokeWidth: 0.5 });
        const badge = [f.pk ? 'PK' : '', f.fk ? 'FK' : ''].filter(Boolean).join(' ');
        if (badge) out.push(place([shape(badge, badgeStyle)], badgeStyle, it.x + 6, top + 8, 11, f.pk ? '#e5a50a' : '#3b82f6'));
        const type = fit(f.type || '', typeStyle, it.w * 0.45);
        if (f.type) out.push(place([type], typeStyle, it.x + it.w - 10 - type.width, top + 6, 15, theme.text3));
        const style = f.pk ? keyStyle : nameStyle;
        out.push(place([fit(f.name || label('field'), style, Math.max(30, it.w - 52 - type.width))], style, it.x + 36, top + 4, 17, theme.text));
      });
      return out;
    },

    draw(it) {
      const pts = (Array.isArray(it.data.pts) ? it.data.pts : []).map(Number).filter(Number.isFinite);
      const d = strokePath(pts, num(it.data.size, 4) || 4, !!it.data.marker);
      if (!d) return [];
      const bw = num(it.data.bw, it.w) || it.w;
      const bh = num(it.data.bh, it.h) || it.h;
      return [{ t: 'path', d, at: { x: it.x, y: it.y }, scale: { x: it.w / bw, y: it.h / bh }, fill: ink(it.data.color), ...(it.data.marker ? { opacity: 0.42 } : {}) }];
    },

    checklist(it) {
      const rows: { text: string; done: boolean }[] = (Array.isArray(it.data.items) ? it.data.items : [])
        .filter((r: unknown) => r && typeof r === 'object')
        .map((r: any) => ({ text: text(r.text), done: !!r.done }));
      const done = rows.filter((r) => r.done).length;
      // Innen: 1 px Rand, 12 px Abstand, im Kopf und in den Zeilen noch einmal 4 px
      const left = it.x + 1 + 12 + 4;
      const right = it.x + it.w - 1 - 12 - 4;
      const out: Node[] = [];
      let y = it.y + 1 + 12;

      // Kopf: Titel links, Zähler rechts auf derselben Grundlinie
      const titleStyle = display(650, 16);
      const countStyle = sans(600, 12);
      const count = rows.length ? shape(`${done}/${rows.length}`, countStyle) : null;
      const titleLines = wrap(oneLine(it.data.title) || label('checklist'), titleStyle, right - left - (count ? count.width + 8 : 0));
      const titleHeight = 23.2;
      out.push(place(titleLines, titleStyle, left, y, titleHeight, oneLine(it.data.title) ? theme.text : theme.text3));
      if (count) out.push(place([count], countStyle, right - count.width, y, titleHeight, theme.text3, { base: baseline(titleStyle, titleHeight) }));
      y += titleLines.length * titleHeight;

      if (rows.length) {
        // Fortschrittsbalken
        y += 2 + 7;
        out.push({ t: 'rect', x: left, y, w: Math.max(1, right - left), h: 4, r: 2, fill: theme.surface3 });
        if (done) out.push({ t: 'rect', x: left, y, w: Math.max(4, ((right - left) * done) / rows.length), h: 4, r: 2, fill: theme.ok });
        y += 4 + 6;
      }
      const rowStyle = sans(400, 14);
      const rowHeight = 19.6;
      const tx = left + 18 + 9;
      for (const row of rows) {
        y += 2 + 5;
        const by = y + 1;
        if (row.done) {
          out.push({ t: 'rect', x: left, y: by, w: 18, h: 18, r: 5, fill: theme.ok });
          out.push({ t: 'path', d: ICONS.check, at: { x: left + 3, y: by + 3 }, scale: { x: 0.5, y: 0.5 }, stroke: '#06150d', strokeWidth: 3.2, round: true });
        } else {
          out.push({ t: 'rect', x: left + 0.75, y: by + 0.75, w: 16.5, h: 16.5, r: 4.25, fill: theme.bg, stroke: theme.lineStrong, strokeWidth: 1.5 });
        }
        const lines = wrap(row.text || ' ', rowStyle, right - tx);
        out.push(place(lines, rowStyle, tx, y, rowHeight, row.done ? theme.text3 : theme.text));
        if (row.done) {
          // Durchgestrichen – als Linie, damit es in jedem Format gleich aussieht
          const base = baseline(rowStyle, rowHeight);
          lines.forEach((line, i) => {
            if (line.width) out.push({ t: 'rect', x: tx, y: y + i * rowHeight + base - 4.5, w: line.width, h: 1, fill: theme.text3 });
          });
        }
        y += Math.max(1, lines.length) * rowHeight + 5;
      }
      // Auf dem Board folgt noch der Knopf „+ Eintrag“; die Karte behält hier ihre Höhe, damit Pfeile weiter an ihrem Rand enden
      const h = Math.max(it.h, y + 8 + 1 - it.y);
      return [card(it.x, it.y, it.w, h, 12), ...out];
    },

    image(it) {
      const ref = imageKey(it);
      if (ref && images.has(ref.key)) {
        return [{ t: 'rect', x: it.x, y: it.y, w: it.w, h: it.h, r: 6, fill: theme.surface2 }, picture(ref.key, it.x, it.y, it.w, it.h, 6), ...caption(it)];
      }
      // Bild fehlt oder lässt sich nicht einbetten: derselbe Platzhalter wie auf dem Board
      const style = sans(400, 11.7);
      const name = fit(oneLine(it.data.name) || label('imageMissing'), style, Math.max(20, it.w * 0.9));
      return [
        { t: 'rect', x: it.x + 0.5, y: it.y + 0.5, w: Math.max(1, it.w - 1), h: Math.max(1, it.h - 1), r: 5.5, fill: theme.surface2, stroke: theme.lineStrong, strokeWidth: 1, dash: [4, 3] },
        icon('image', it.x + it.w / 2 - 11, it.y + it.h / 2 - 22, 22, theme.text3),
        place([name], style, it.x + it.w / 2, it.y + it.h / 2 + 6, 17, theme.text3, { centered: true }),
        ...caption(it),
      ];
    },

    video(it) {
      // Ein Standbild gibt es auf dem Server nicht – gezeigt wird die Fläche mit Abspiel-Knopf und Dateiname
      const style = sans(500, 12);
      const name = oneLine(it.data.name);
      const size = Math.max(16, Math.min(56, it.w - 16, it.h - 16));
      return [
        { t: 'rect', x: it.x, y: it.y, w: it.w, h: it.h, r: 6, fill: '#0b0b0e' },
        ...playButton(it.x + it.w / 2, it.y + it.h / 2, size),
        ...(name && it.h > 110 ? [place([fit(name, style, Math.max(20, it.w - 24))], style, it.x + it.w / 2, it.y + it.h - 30, 17.4, '#a8abbb', { centered: true })] : []),
        ...caption(it),
      ];
    },

    file(it) {
      const name = oneLine(it.data.name) || label('file');
      const mime = text(it.data.mime);
      const ext = name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 5) : label('fileExt');
      const symbol = mime.startsWith('audio/') ? 'music' : mime.startsWith('video/') ? 'film' : mime.startsWith('image/') ? 'image'
        : mime === 'application/pdf' || mime.startsWith('text/') ? 'fileText' : 'file';
      const nameStyle = sans(600, 13.5);
      const metaStyle = sans(400, 12);
      // Innen: 1 px Rand und 12 px Abstand; links das Symbol (40 px), daneben Name und Angaben
      const left = it.x + 1 + 12;
      const top = it.y + 1 + 12;
      const tx = left + 40 + 11;
      const tw = Math.max(20, it.x + it.w - 1 - 12 - tx);
      // Zwei Zeilen (19,575 + 20,3 px), zusammen mittig zum Symbol; die Angaben stehen auf der Grundlinie ihrer Zeile
      const ty = top + (40 - 39.875) / 2;
      return [
        card(it.x, it.y, it.w, it.h, 10),
        { t: 'rect', x: left, y: top, w: 40, h: 40, r: 9, fill: theme.accentSoft.color, fillOpacity: theme.accentSoft.opacity },
        icon(symbol, left + 10, top + 10, 20, theme.accentInk),
        place([fit(name, nameStyle, tw)], nameStyle, tx, ty, 19.575, theme.text),
        place([fit(`${ext} · ${formatBytes(Math.max(0, num(it.data.size, 0)))}`, metaStyle, tw)], metaStyle, tx, ty + 19.575, 20.3, theme.text3, { base: baseline(sans(400, 14), 20.3) }),
      ];
    },

    link(it) {
      const url = httpUrl(it.data.url);
      const siteStyle = sans(550, 11.5);
      const titleStyle = sans(620, 14);
      const descStyle = sans(400, 12.5);
      // Innen: 1 px Rand; der Text hat links 13 px Abstand, rechts 44 px (dort sitzt auf dem Board der Knopf zum Öffnen)
      const left = it.x + 1 + 13;
      const tw = Math.max(20, it.w - 2 - 13 - 44);
      const site = fit(oneLine(it.data.site) || label('link'), siteStyle, tw - 17);
      const title = clamp(oneLine(it.data.title) || url || label('link'), titleStyle, tw, 2);
      const desc = oneLine(it.data.description) ? clamp(oneLine(it.data.description), descStyle, tw, 2) : [];
      const siteHeight = 16.675;
      const titleHeight = 18.2;
      const descHeight = 16.875;
      const textHeight = 10 + siteHeight + 3 + title.length * titleHeight + (desc.length ? 3 + desc.length * descHeight : 0) + 12;
      const ref = imageKey(it);
      const imageHeight = it.h - 2 - textHeight;
      const hasImage = !!ref && images.has(ref.key) && imageHeight > 24;
      const out: Node[] = [card(it.x, it.y, it.w, it.h, 10)];
      if (hasImage) {
        // Oben folgt das Bild der Rundung der Karte, unten ist es gerade abgeschnitten
        const area: Box = { x: it.x + 1, y: it.y + 1, w: Math.max(1, it.w - 2), h: imageHeight };
        out.push({ t: 'group', clip: { x: area.x, y: area.y, w: area.w, h: Math.max(1, it.h - 2), r: 9 }, children: [
          { t: 'group', clip: { ...area, r: 0 }, children: [
            { t: 'rect', ...area, fill: theme.surface3 },
            { t: 'image', ...area, key: ref!.key },
          ] },
        ] });
      }
      // Mit Bild steht der Text unten, ohne Bild oben – wie die Karte auf dem Board
      let y = (hasImage ? it.y + it.h - 1 - textHeight : it.y + 1) + 10;
      out.push(icon('globe', left, y + (siteHeight - 12) / 2, 12, theme.text3));
      out.push(place([site], siteStyle, left + 17, y, siteHeight, theme.text3));
      y += siteHeight + 3;
      out.push(place(title, titleStyle, left, y, titleHeight, theme.text));
      y += title.length * titleHeight;
      if (desc.length) out.push(place(desc, descStyle, left, y + 3, descHeight, theme.text2));
      return out;
    },

    embed(it) {
      const provider = oneLine(it.data.provider);
      const providerStyle = sans(700, 12.5);
      const titleStyle = sans(400, 12.5);
      const name = shape(provider ? provider[0].toUpperCase() + provider.slice(1) : label('embed'), providerStyle);
      // Innen: 1 px Rand, darunter die Leiste (34 px) mit Anbieter und Titel, dann die Fläche des Videos
      const bar = 34;
      const lineHeight = 18.125;
      const top = it.y + 1 + (bar - lineHeight) / 2;
      const left = it.x + 1 + 11;
      const out: Node[] = [card(it.x, it.y, it.w, it.h, 10)];
      out.push(place([name], providerStyle, left, top, lineHeight, theme.accentInk));
      const title = oneLine(it.data.title);
      const room = it.x + it.w - 1 - 12 - (left + name.width + 8);
      if (title && room > 30) out.push(place([fit(title, titleStyle, room)], titleStyle, left + name.width + 8, top, lineHeight, theme.text2));
      const body: Box = { x: it.x + 1, y: it.y + 1 + bar, w: Math.max(1, it.w - 2), h: Math.max(1, it.h - bar - 2) };
      const ref = imageKey(it);
      // Unten folgt die Fläche der Rundung der Karte, oben stößt sie gerade an die Leiste
      out.push({ t: 'group', clip: { x: body.x, y: it.y + 1, w: body.w, h: Math.max(1, it.h - 2), r: 9 }, children: [
        { t: 'group', clip: { ...body, r: 0 }, children: [
          { t: 'rect', ...body, fill: '#0b0b0e' },
          ...(ref && images.has(ref.key) ? [{ t: 'image' as const, ...body, key: ref.key, opacity: 0.9 }] : []),
        ] },
      ] });
      const size = Math.max(16, Math.min(56, body.w - 16, body.h - 16));
      out.push(...playButton(body.x + body.w / 2, body.y + body.h / 2, size));
      return out;
    },
  };

  // Rahmen liegen immer unter allem anderen, danach entscheidet die Ebene – wie auf dem Board
  const order = (it: Item) => num(it.z, 0) - (it.type === 'frame' ? 1_000_000 : 0);
  const sorted = items
    .filter((it) => it && typeof it.type === 'string' && [it.x, it.y, it.w, it.h].every(Number.isFinite))
    .map((it, i) => ({ it, i }))
    .sort((a, b) => order(a.it) - order(b.it) || a.i - b.i);

  const nodes: Node[] = [];
  for (const { it } of sorted) {
    let children: Node[];
    try {
      children = (Object.hasOwn(draw, it.type) ? draw[it.type] : generic)(it);
    } catch {
      // Ein Element mit unbrauchbaren Daten soll nicht den ganzen Export kippen
      children = [];
    }
    if (!children.length) continue;
    if (it.type !== 'line') grow(it.x, it.y, it.w, it.h);
    for (const child of children) {
      if (child.t === 'rect') grow(child.x, child.y, child.w, child.h);
      else if (child.t === 'ellipse') grow(child.cx - child.rx, child.cy - child.ry, 2 * child.rx, 2 * child.ry);
    }
    const link = httpUrl(it.type === 'link' || it.type === 'embed' ? it.data.url : it.data.link);
    nodes.push({ t: 'group', id: it.id, kind: it.type, children, ...(link ? { href: link, box: { x: it.x, y: it.y, w: it.w, h: it.h } } : {}) });
  }
  const bounds = x1 <= x2 && y1 <= y2 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : { x: 0, y: 0, w: 0, h: 0 };
  return { bounds, nodes, theme, images, faces, count: nodes.length };
}
