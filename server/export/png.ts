// Aus der Zeichnung (SVG mit Umrissen statt Schrift) wird ein PNG. Kleine und mittlere Bilder rechnet resvg in einem
// Stück. Sehr große würden als Ganzes zu viel Speicher brauchen (jedes Pixel vier Bytes) – die entstehen streifenweise:
// Streifen rechnen, in die PNG-Datei packen, vergessen, nächster Streifen.
import zlib from 'node:zlib';
import { once } from 'node:events';
import { renderAsync } from '@resvg/resvg-js';
import type { ResvgRenderOptions } from '@resvg/resvg-js';

/** Größer wird kein Bild: Kantenlänge (darüber streiken viele Programme) und Gesamtzahl der Pixel. */
export const MAX_PNG_SIDE = 16_000;
export const MAX_PNG_PIXELS = 130_000_000;
/** Bis zu dieser Größe in einem Stück, darüber in Streifen von etwa dieser Größe. */
const DIRECT_PIXELS = 24_000_000;
const STRIP_PIXELS = 8_000_000;

const OPTIONS: ResvgRenderOptions = { font: { loadSystemFonts: false }, logLevel: 'off' };

/** Der Maßstab, in dem ein Bild dieser Fläche gerechnet wird: der gewünschte, solange das Bild nicht zu groß wird. */
export function pngScale(page: { w: number; h: number }, wanted: number): number {
  const want = Math.min(4, Math.max(0.1, Number.isFinite(wanted) ? wanted : 2));
  const fits = Math.min(want, MAX_PNG_SIDE / Math.max(page.w, page.h), Math.sqrt(MAX_PNG_PIXELS / (page.w * page.h)));
  return Math.max(0.01, Math.floor(fits * 1000) / 1000);
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Ein Abschnitt einer PNG-Datei: Länge, Name, Inhalt, Prüfsumme. */
function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(data, zlib.crc32(head.subarray(4))) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

/** resvg liefert Farben mit der Deckkraft verrechnet; PNG will sie unverrechnet. Betrifft nur halb durchsichtige Pixel. */
function unpremultiply(px: Buffer) {
  for (let i = 3; i < px.length; i += 4) {
    const a = px[i];
    if (a === 255 || a === 0) continue;
    px[i - 3] = Math.min(255, Math.round((px[i - 3] * 255) / a));
    px[i - 2] = Math.min(255, Math.round((px[i - 2] * 255) / a));
    px[i - 1] = Math.min(255, Math.round((px[i - 1] * 255) / a));
  }
}

export interface Raster { data: Buffer; width: number; height: number }

/**
 * Rechnet den Ausschnitt `page` der Zeichnung im Maßstab `scale` zu einem PNG. `opaque` sagt, dass die Zeichnung einen
 * deckenden Hintergrund hat – dann entfällt das Umrechnen durchsichtiger Pixel.
 */
export async function rasterize(
  svg: string, page: { x: number; y: number; w: number; h: number }, scale: number, opaque: boolean,
  /** Ab wie vielen Pixeln in Streifen gerechnet wird und wie groß ein Streifen ist (zum Testen einstellbar) */
  limits: { direct: number; strip: number } = { direct: DIRECT_PIXELS, strip: STRIP_PIXELS },
): Promise<Raster> {
  const width = Math.max(1, Math.round(page.w * scale));
  const k = width / page.w;
  const height = Math.max(1, Math.round(page.h * k));
  // Derselbe Inhalt, nur ein anderer Ausschnitt: Der Kopf der SVG-Datei bestimmt, welcher Teil in wie vielen Pixeln landet
  const view = (y: number, h: number, rows: number) =>
    svg.replace(/<svg [^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${rows}" viewBox="${page.x} ${y} ${page.w} ${h}" preserveAspectRatio="none">`);

  if (width * height <= limits.direct) {
    const image = await renderAsync(view(page.y, page.h, height), OPTIONS);
    return { data: image.asPng(), width: image.width, height: image.height };
  }

  const deflate = zlib.createDeflate({ level: 3 });
  const packed: Buffer[] = [];
  deflate.on('data', (part: Buffer) => packed.push(part));
  const finished = once(deflate, 'end');
  const rowsPerStrip = Math.max(32, Math.floor(limits.strip / width));
  const rowBytes = width * 4;
  for (let top = 0; top < height; top += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - top);
    const image = await renderAsync(view(page.y + top / k, rows / k, rows), OPTIONS);
    if (image.width !== width || image.height !== rows) throw new Error('Strip does not have the expected size');
    const px = image.pixels;
    if (!opaque) unpremultiply(px);
    // Jede Bildzeile beginnt in PNG mit einem Byte für den Filter (0 = keiner)
    const lines = Buffer.alloc(rows * (rowBytes + 1));
    for (let r = 0; r < rows; r++) px.copy(lines, r * (rowBytes + 1) + 1, r * rowBytes, (r + 1) * rowBytes);
    if (!deflate.write(lines)) await once(deflate, 'drain');
  }
  deflate.end();
  await finished;

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // Bits je Farbkanal
  header[9] = 6; // Rot, Grün, Blau, Deckkraft
  return { data: Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', Buffer.concat(packed)), chunk('IEND', Buffer.alloc(0))]), width, height };
}
