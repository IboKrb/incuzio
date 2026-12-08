// Der Export eines Bereichs in den vier Formaten. Hier steht nur Rechnen – kein Zugriff auf Datenbank oder Dateien;
// was ein Export braucht (Elemente, Bilder), bekommt er mitgegeben. So lässt sich alles ohne laufenden Server testen.
import { renderAsync } from '@resvg/resvg-js';
import { tr } from '../i18n.ts';
import type { Item } from '../../shared/types.ts';
import { insideFrame, withFrameChildren } from '../../shared/geometry.ts';
import { buildScene } from './scene.ts';
import type { Box, SceneImage, ThemeName } from './scene.ts';
import { pageOf, toSvg } from './svg.ts';
import { toPdf } from './pdf.ts';
import { pngScale, rasterize } from './png.ts';

export { MAX_PNG_PIXELS, MAX_PNG_SIDE, pngScale } from './png.ts';

export const EXPORT_FORMATS = ['json', 'svg', 'png', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const MIME: Record<ExportFormat, string> = {
  json: 'application/json; charset=utf-8', svg: 'image/svg+xml; charset=utf-8', png: 'image/png', pdf: 'application/pdf',
};

/** Dateiname aus dem Namen des Bereichs – ohne Zeichen, an denen Dateisysteme sich stören. `lang`: Sprache der Anfrage. */
export function fileName(boardName: string, format: ExportFormat, selection: boolean, lang?: string | null): string {
  // eslint-disable-next-line no-control-regex
  const base = boardName.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80) || tr(lang, 'server-content:export.board');
  return `${selection ? tr(lang, 'server-content:export.selectionName', { name: base }) : base}.${format}`;
}

// ───────── Was gehört zum Export? ─────────

/**
 * Die Elemente eines Exports. Ohne `ids` der ganze Bereich. Mit `ids` die Auswahl so, wie man sie auf dem Board
 * versteht: Ein Rahmen bringt seinen Inhalt mit, und Pfeile zwischen zwei ausgewählten Elementen kommen dazu.
 */
export function exportScope(items: Record<string, Item>, ids?: string[]): Item[] {
  if (!ids) return Object.values(items);
  const set = new Set(withFrameChildren(ids.filter((id) => Object.hasOwn(items, id)), items));
  for (const id in items) {
    const it = items[id];
    if (it.type !== 'line' || set.has(id)) continue;
    const { from, to } = it.data;
    if (typeof from === 'string' && typeof to === 'string' && set.has(from) && set.has(to)) set.add(id);
  }
  return Object.values(items).filter((it) => set.has(it.id));
}

// ───────── JSON ─────────

export interface BoardInfo { id: string; name: string; description?: string; color?: string; icon?: string }
export interface FileEntry { id: string; name: string; mime: string; size: number; url: string }
export interface CommentEntry { itemId: string; author: string; text: string; createdAt: number }

export interface BoardJson {
  format: 'incuzio-board';
  version: 1;
  exportedAt: string;
  /** Adresse der App, aus der der Export stammt */
  app: string;
  board: BoardInfo;
  /** `board` = der ganze Bereich, `selection` = nur ausgewählte Elemente */
  scope: 'board' | 'selection';
  /** Belegte Fläche (ohne Linien) – null, wenn nichts da ist */
  bounds: Box | null;
  count: number;
  /** Die Elemente, wie das Board sie speichert – damit lässt sich der Bereich wieder aufbauen */
  items: { id: string; type: Item['type']; x: number; y: number; w: number; h: number; z: number; data: Record<string, any> }[];
  /** Die Verbindungen noch einmal lesbar: wer mit wem, Beschriftung, Art */
  connections: { id: string; from: string | null; to: string | null; label: string | null; arrow: boolean; dashed: boolean; route: 'straight' | 'elbow'; color: string }[];
  /** Hochgeladene Dateien, auf die Elemente verweisen (`data.fileId`) – der Inhalt liegt unter `url` */
  files: FileEntry[];
  comments: CommentEntry[];
}

/** Zähler, die das Board aus Kommentaren und Aufgaben selbst nachführt – sie gehören nicht in einen Export. */
const DERIVED = new Set(['cc', 'tc']);

export function boardJson(input: {
  board: BoardInfo; items: Item[]; scope: 'board' | 'selection'; app: string; files?: FileEntry[]; comments?: CommentEntry[]; now?: Date;
}): BoardJson {
  const items = [...input.items].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || a.y - b.y || a.x - b.x);
  const boxed = items.filter((it) => it.type !== 'line');
  const ids = new Set(items.map((it) => it.id));
  const end = (v: unknown) => (typeof v === 'string' && ids.has(v) ? v : null);
  return {
    format: 'incuzio-board',
    version: 1,
    exportedAt: (input.now ?? new Date()).toISOString(),
    app: input.app,
    board: input.board,
    scope: input.scope,
    bounds: boxed.length ? (() => {
      const x = Math.min(...boxed.map((i) => i.x));
      const y = Math.min(...boxed.map((i) => i.y));
      return { x, y, w: Math.max(...boxed.map((i) => i.x + i.w)) - x, h: Math.max(...boxed.map((i) => i.y + i.h)) - y };
    })() : null,
    count: items.length,
    items: items.map((it) => ({
      id: it.id, type: it.type, x: it.x, y: it.y, w: it.w, h: it.h, z: it.z,
      data: Object.fromEntries(Object.entries(it.data ?? {}).filter(([key]) => !DERIVED.has(key))),
    })),
    connections: items.filter((it) => it.type === 'line' && (it.data.from || it.data.to)).map((l) => ({
      id: l.id, from: end(l.data.from), to: end(l.data.to),
      label: typeof l.data.title === 'string' && l.data.title.trim() ? l.data.title.trim() : null,
      arrow: !!l.data.arrow, dashed: !!l.data.dash, route: l.data.route === 'elbow' ? 'elbow' : 'straight',
      color: typeof l.data.color === 'string' ? l.data.color : 'auto',
    })),
    files: input.files ?? [],
    comments: input.comments ?? [],
  };
}

/** In welchem Rahmen ein Element liegt – praktisch für alle, die den Export weiterverarbeiten. */
export const frameOf = (it: Item, frames: Item[]): string | null =>
  it.type === 'frame' || it.type === 'line' ? null : frames.find((f) => insideFrame(it, f))?.id ?? null;

// ───────── Bild und PDF ─────────

export interface RenderInput {
  title: string;
  items: Item[];
  theme: ThemeName;
  images?: Map<string, SceneImage>;
  /** Board-Farbe als Hintergrund (Standard) oder durchsichtig */
  background?: boolean;
  /** Nur PNG: Pixel je Board-Pixel (Standard 2) */
  scale?: number;
  /** Sprache der Platzhalter („Bild nicht verfügbar“ …) – die der Anfrage; ohne Angabe Englisch */
  lang?: string | null;
}

export interface Rendered {
  body: Buffer;
  /** Breite und Höhe: beim PNG in Pixeln, sonst in Board-Pixeln bei 100 % */
  width: number;
  height: number;
  /** Nur PNG: der Maßstab, in dem wirklich gerechnet wurde */
  scale?: number;
  /** Zahl der gezeichneten Elemente */
  count: number;
}

export async function renderBoard(format: Exclude<ExportFormat, 'json'>, input: RenderInput): Promise<Rendered> {
  const scene = buildScene(input.items, { theme: input.theme, images: input.images, lang: input.lang });
  const page = pageOf(scene);
  const common = { title: input.title, background: input.background };
  if (format === 'svg') {
    return { body: Buffer.from(toSvg(scene, { ...common, text: 'text' }), 'utf8'), width: page.w, height: page.h, count: scene.count };
  }
  if (format === 'pdf') {
    return { body: await toPdf(scene, common), width: page.w, height: page.h, count: scene.count };
  }
  const scale = pngScale(page, input.scale ?? 2);
  const image = await rasterize(toSvg(scene, { ...common, text: 'outline' }), page, scale, input.background !== false);
  return { body: image.data, width: image.width, height: image.height, scale, count: scene.count };
}

/**
 * Bringt ein Bild in eine Form, die in jedes Format passt: PNG oder JPEG, nicht größer als nötig. GIF und WebP werden
 * zu PNG (das erste Bild einer Animation), große Fotos auf die doppelte Anzeigegröße verkleinert.
 */
export async function prepareImage(data: Buffer, mime: string, size: { w: number; h: number } | null, shown: { w: number; h: number }, scale = 2): Promise<SceneImage | null> {
  const direct = mime === 'image/png' || mime === 'image/jpeg';
  if (direct && data.length <= 700_000) return { mime, data };
  if (!direct && mime !== 'image/gif' && mime !== 'image/webp' && mime !== 'image/svg+xml') return null;
  try {
    // So groß, dass das Bild seine Fläche auch im doppelten Maßstab scharf füllt – aber nie größer als das Original
    const ratio = size && size.w > 0 && size.h > 0 ? size.w / size.h : shown.w / shown.h;
    const cover = Math.max(shown.w, shown.h * ratio) * Math.max(2, scale);
    const w = Math.max(1, Math.round(Math.min(cover, size?.w ?? cover, 4096)));
    const h = Math.max(1, Math.round(w / ratio));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<image width="${w}" height="${h}" preserveAspectRatio="none" href="data:${mime};base64,${data.toString('base64')}"/></svg>`;
    const png = (await renderAsync(svg, { font: { loadSystemFonts: false }, logLevel: 'off' })).asPng();
    return direct && png.length >= data.length ? { mime, data } : { mime: 'image/png', data: png };
  } catch {
    return direct ? { mime, data } : null;
  }
}
