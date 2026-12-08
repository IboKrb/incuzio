// Die Zeichnung als PDF: eine Seite in der Größe des Inhalts, alles als Vektor – Text bleibt Text (markierbar,
// durchsuchbar), Links lassen sich anklicken, und beim Hineinzoomen wird nichts unscharf.
import PDFDocument from 'pdfkit';
import { FEATURES } from './fonts.ts';
import type { Node, Paint, Scene } from './scene.ts';
import { pageOf } from './svg.ts';

/** Ein Pixel auf dem Board bei 100 % entspricht 0,75 Punkt (96 dpi) … */
const POINTS_PER_PIXEL = 0.75;
/** … solange die Seite nicht größer wird, als PDF-Programme anzeigen (200 Zoll). Größere Bereiche werden verkleinert. */
const MAX_PAGE_POINTS = 14_400;

export interface PdfOptions { title?: string; background?: boolean; margin?: number }

export function toPdf(scene: Scene, opts: PdfOptions = {}): Promise<Buffer> {
  const page = pageOf(scene, opts.margin);
  const k = Math.min(POINTS_PER_PIXEL, MAX_PAGE_POINTS / Math.max(page.w, page.h));
  const doc = new PDFDocument({
    size: [page.w * k, page.h * k], margin: 0, compress: true,
    info: { Title: opts.title ?? 'Incuzio', Creator: 'Incuzio', Producer: 'Incuzio' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.scale(k).translate(-page.x, -page.y);
  if (opts.background !== false) doc.rect(page.x, page.y, page.w, page.h).fill(scene.theme.canvas);

  const fonts = new Set<string>();
  const opened = new Map<string, unknown>();

  /** Füllt und umrandet die zuletzt beschriebene Form. */
  const finish = (p: Paint) => {
    if (p.fill) doc.fillOpacity(p.fillOpacity ?? 1);
    if (p.stroke) {
      doc.lineWidth(p.strokeWidth ?? 1).strokeOpacity(1);
      if (p.round) doc.lineCap('round').lineJoin('round');
      if (p.dash) doc.dash(p.dash[0], { space: p.dash[1] });
    }
    if (p.fill && p.stroke) doc.fillAndStroke(p.fill, p.stroke);
    else if (p.fill) doc.fill(p.fill);
    else if (p.stroke) doc.stroke(p.stroke);
  };
  /** Eine Form zeichnen, ohne dass Deckkraft, Strichart oder Verschiebung auf die nächste abfärben. */
  const shape = (p: Paint, outline: () => void) => {
    doc.save();
    if (p.opacity !== undefined && p.opacity < 1) doc.opacity(p.opacity);
    outline();
    finish(p);
    doc.restore();
  };

  const draw = (node: Node): void => {
    switch (node.t) {
      case 'rect':
        shape(node, () => (node.r ? doc.roundedRect(node.x, node.y, node.w, node.h, Math.min(node.r, node.w / 2, node.h / 2)) : doc.rect(node.x, node.y, node.w, node.h)));
        break;
      case 'ellipse':
        shape(node, () => doc.ellipse(node.cx, node.cy, node.rx, node.ry));
        break;
      case 'path':
        shape(node, () => {
          if (node.at) doc.translate(node.at.x, node.at.y);
          if (node.scale) doc.scale(node.scale.x, node.scale.y);
          doc.path(node.d);
        });
        break;
      case 'image': {
        const img = scene.images.get(node.key);
        if (!img) break;
        try {
          let handle = opened.get(node.key);
          // openImage liest das Bild einmal ein; jede weitere Stelle verweist nur noch darauf
          if (!handle) opened.set(node.key, (handle = (doc as any).openImage(img.data)));
          doc.save();
          if (node.opacity !== undefined && node.opacity < 1) doc.opacity(node.opacity);
          doc.image(handle as any, node.x, node.y, { cover: [node.w, node.h], align: 'center', valign: 'center' });
          doc.restore();
        } catch {
          // Ein Bild, das sich nicht einbetten lässt, fehlt dann eben – der Rest der Seite stimmt
        }
        break;
      }
      case 'text': {
        doc.save();
        doc.fillColor(node.color).fillOpacity(node.opacity ?? 1);
        for (const line of node.lines) {
          for (const run of line.runs) {
            if (!fonts.has(run.face.id)) {
              doc.registerFont(run.face.id, run.face.data);
              fonts.add(run.face.id);
            }
            doc.font(run.face.id).fontSize(node.style.size);
            doc.text(run.text, line.x + run.x, line.y, {
              lineBreak: false, baseline: 'alphabetic', features: FEATURES as any,
              ...(node.style.tracking ? { characterSpacing: node.style.tracking } : {}),
            });
          }
        }
        doc.restore();
        break;
      }
      case 'group': {
        if (node.clip) {
          const c = node.clip;
          doc.save();
          if (c.r) doc.roundedRect(c.x, c.y, c.w, c.h, Math.min(c.r, c.w / 2, c.h / 2));
          else doc.rect(c.x, c.y, c.w, c.h);
          doc.clip();
        }
        node.children.forEach(draw);
        if (node.clip) doc.restore();
        if (node.href && node.box) doc.link(node.box.x, node.box.y, node.box.w, node.box.h, node.href);
        break;
      }
    }
  };

  scene.nodes.forEach(draw);
  doc.end();
  return done;
}
