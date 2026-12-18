// Export von Notizbuch-Seiten und ganzen Notizbüchern als Markdown (.md) oder PDF (.pdf).
// Nutzt denselben PDF- und Schrift-Stack wie server/report-render.ts (pdfkit + server/export/fonts.ts).
import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { clamp, FEATURES, fit, measure, shape, wrap } from './export/fonts.ts';
import type { FontRole, Line, TextStyle } from './export/fonts.ts';
import { inTurn } from './export/http.ts';
import { fmtDate, tr } from './i18n.ts';
import { depthOf } from './pages.ts';
import type { NotebookRow, PageRow } from './pages.ts';
import { parseBlocks } from '../shared/notes-md.ts';
import type { ListItem, MdBlock } from '../shared/notes-md.ts';

export const NOTEBOOK_EXPORT_FORMATS = ['md', 'pdf'] as const;
export type NotebookExportFormat = (typeof NOTEBOOK_EXPORT_FORMATS)[number];
export const NOTEBOOK_EXPORT_MIME: Record<NotebookExportFormat, string> = {
  md: 'text/markdown; charset=utf-8',
  pdf: 'application/pdf',
};

const pageTitle = (p: { title: string }, lang: string) => p.title.trim() || tr(lang, 'server-content:notebook.untitled');

/**
 * Entfernt Inline-Markdown für saubere PDF-Ausgabe und behält Link-Texte sowie Wiki-Namen lesbar.
 * Die Klammer-Muster schließen „[“ bzw. „(“ im Inneren aus: Sonst prüft die Suche bei vielen „[[“ ohne Abschluss
 * jede Stelle bis zum Textende (quadratisch, 60.000 Zeichen hielten den Server 7 s fest).
 */
export function inlinePlain(s: string): string {
  return s
    .replace(/\[\[([^\][|]+)(?:\|([^\][]+))?\]\]/g, (_m, target, label) => (label || target).trim())
    .replace(/\[([^\][]+)\]\(([^()]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?;:])/g, '$1$2');
}

/** Verschiebt Markdown-Überschriften in einem Seiteninhalt um `shift` Ebenen nach unten (bis höchstens h6). */
function shiftHeadings(md: string, shift: number): string {
  if (!shift) return md;
  let inFence = false;
  return md
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      const m = /^(\s{0,3})(#{1,6})(\s+.*)$/.exec(line);
      if (!m) return line;
      const level = Math.min(6, m[2].length + shift);
      return `${m[1]}${'#'.repeat(level)}${m[3]}`;
    })
    .join('\n');
}

// ───────── Markdown ─────────

/** Eine einzelne Seite als Markdown-Datei. */
export function pageMarkdown(page: PageRow, lang = 'en'): string {
  const title = pageTitle(page, lang);
  const body = (page.body || '').replace(/\r\n?/g, '\n').trim();
  return body ? `# ${title}\n\n${body}\n` : `# ${title}\n`;
}

/** Ganzes Notizbuch (alle Seiten in Baumreihenfolge mit Inhaltsverzeichnis) als Markdown-Datei. */
export function notebookMarkdown(nb: NotebookRow, pages: PageRow[], team: string, lang = 'en'): string {
  const out: string[] = [`# ${nb.name}`];
  const day = fmtDate(lang, new Date().toISOString().slice(0, 10));
  const meta = [team, tr(lang, 'server-content:notebook.export.pagesCount', { count: pages.length }), day].filter(Boolean);
  out.push(meta.join(' · '), '');

  if (pages.length > 1) {
    out.push(`## ${tr(lang, 'server-content:notebook.export.toc')}`, '');
    for (const p of pages) {
      const depth = depthOf(pages, p.id);
      out.push(`${'  '.repeat(depth)}- ${pageTitle(p, lang)}`);
    }
    out.push('');
  }

  for (const p of pages) {
    const depth = depthOf(pages, p.id);
    const headingLevel = Math.min(4, 2 + depth);
    out.push('---', '', `${'#'.repeat(headingLevel)} ${pageTitle(p, lang)}`, '');
    const body = shiftHeadings((p.body || '').trim(), headingLevel);
    if (body) out.push(body, '');
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// ───────── PDF ─────────

const INK = '#1c1d21';
const MUTED = '#6b7280';
const HAIR = '#e3e5ea';
const SOFT = '#f3f4f7';
const ACCENT = '#e58a00';

/** Erzeugt ein sauberes A4-PDF für eine Seite oder ein ganzes Notizbuch. */
export function notebookPdf(opts: {
  title: string;
  subtitle?: string;
  team: string;
  lang: string;
  pages: { title: string; path?: string; depth: number; body: string }[];
  includeToc?: boolean;
}): Promise<Buffer> {
  const { title, subtitle, team, lang, pages, includeToc } = opts;
  const PW = 595.28;
  const PH = 841.89;
  const M = 44;
  const W = PW - 2 * M;
  const BOTTOM = PH - M - 16;

  const pdf = new PDFDocument({
    size: [PW, PH],
    margin: 0,
    compress: true,
    bufferPages: true,
    info: { Title: title, Creator: 'Incuzio', Producer: 'Incuzio' },
  });
  const chunks: Buffer[] = [];
  pdf.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });

  const fonts = new Set<string>();
  const st = (size: number, weight = 400, role: FontRole = 'sans'): TextStyle => ({ role, weight, size });
  const put = (line: Line, px: number, ly: number, style: TextStyle, color: string) => {
    pdf.fillColor(color);
    for (const run of line.runs) {
      if (!fonts.has(run.face.id)) {
        pdf.registerFont(run.face.id, run.face.data);
        fonts.add(run.face.id);
      }
      pdf.font(run.face.id).fontSize(style.size);
      pdf.text(run.text, px + run.x, ly, { lineBreak: false, baseline: 'alphabetic', features: FEATURES as any });
    }
  };
  const text = (value: string, px: number, ly: number, style: TextStyle, color = INK, maxW = 0, right = false) => {
    const line = maxW ? fit(value, style, maxW) : shape(value, style);
    put(line, right && maxW ? px + maxW - line.width : px, ly, style, color);
    return line.width;
  };
  const hair = (ly: number, x0 = M, x1 = M + W) =>
    pdf.moveTo(x0, ly).lineTo(x1, ly).lineWidth(0.6).strokeColor(HAIR).stroke();

  let y = M;
  const nextPage = () => {
    pdf.addPage();
    y = M;
  };
  const room = (h: number) => {
    if (y + h > BOTTOM) nextPage();
  };

  const renderLines = (
    raw: string,
    x: number,
    maxW: number,
    style: TextStyle,
    lineH: number,
    color = INK,
    prefix?: { text: string; offset: number; color?: string },
  ) => {
    const lines = wrap(raw, style, Math.max(40, maxW));
    if (!lines.length) return;
    lines.forEach((line, idx) => {
      room(lineH);
      if (idx === 0 && prefix) {
        text(prefix.text, x - prefix.offset, y + style.size, style, prefix.color ?? color);
      }
      put(line, x, y + style.size, style, color);
      y += lineH;
    });
  };

  const renderTable = (head: string[], rows: string[][], x: number, availW: number) => {
    const cols = Math.max(head.length, ...rows.map((r) => r.length), 1);
    const padX = 5;
    const padY = 4;
    const cellStyle = st(9);
    const headStyle = st(8.5, 600);
    const lineH = 12;

    // Gleichmäßige oder inhaltsorientierte Spaltenbreiten
    const natural = Array.from({ length: cols }, (_, c) => {
      let w = measure(inlinePlain(head[c] ?? ''), headStyle);
      for (const r of rows) w = Math.max(w, measure(inlinePlain(r[c] ?? ''), cellStyle));
      return Math.max(42, Math.min(availW * 0.45, Math.ceil(w) + 2 * padX + 2));
    });
    const sum = natural.reduce((a, b) => a + b, 0);
    const widths = sum > 0 ? natural.map((w) => (w / sum) * availW) : Array(cols).fill(availW / cols);

    const drawRow = (cells: string[], style: TextStyle, bg?: string) => {
      const wrapped = widths.map((cw, c) => wrap(inlinePlain(cells[c] ?? ''), style, Math.max(20, cw - 2 * padX)));
      const maxLines = Math.max(1, ...wrapped.map((l) => l.length));
      const rowH = maxLines * lineH + 2 * padY;
      room(rowH);
      if (bg) pdf.rect(x, y, availW, rowH).fill(bg);
      let cx = x;
      for (let c = 0; c < cols; c++) {
        wrapped[c].forEach((line, li) => {
          put(line, cx + padX, y + padY + style.size + li * lineH, style, INK);
        });
        cx += widths[c];
      }
      pdf.rect(x, y, availW, rowH).lineWidth(0.5).strokeColor(HAIR).stroke();
      cx = x;
      for (let c = 0; c < cols - 1; c++) {
        cx += widths[c];
        pdf.moveTo(cx, y).lineTo(cx, y + rowH).lineWidth(0.5).strokeColor(HAIR).stroke();
      }
      y += rowH;
    };

    y += 3;
    drawRow(head, headStyle, SOFT);
    for (const r of rows) drawRow(r, cellStyle);
    y += 6;
  };

  const renderList = (kind: 'ul' | 'ol' | 'check', start: number, items: ListItem[], x: number, availW: number, depth = 0) => {
    const body = st(10);
    const lineH = 14;
    const indent = 16;
    items.forEach((item, idx) => {
      const clean = inlinePlain(item.text);
      const tx = x + indent;
      const maxW = Math.max(40, availW - indent);
      const lines = wrap(clean, body, maxW);
      room(lineH);

      if (kind === 'check') {
        const bx = x + 1;
        const by = y + 2;
        const size = 9;
        if (item.checked) {
          pdf.roundedRect(bx, by, size, size, 2).fill(ACCENT);
          pdf.moveTo(bx + 2, by + 4.8).lineTo(bx + 4, by + 6.8).lineTo(bx + 7.2, by + 2.4).lineWidth(1.3).strokeColor('#ffffff').stroke();
        } else {
          pdf.roundedRect(bx, by, size, size, 2).lineWidth(0.8).strokeColor(MUTED).stroke();
        }
      } else {
        const marker = kind === 'ol' ? `${start + idx}.` : depth % 2 === 0 ? '•' : '◦';
        text(marker, x, y + body.size, body, MUTED);
      }

      if (lines.length) {
        lines.forEach((line, li) => {
          if (li > 0) room(lineH);
          put(line, tx, y + body.size, body, item.checked ? MUTED : INK);
          y += lineH;
        });
      } else {
        y += lineH;
      }

      if (item.children.length) {
        renderBlocks(item.children, tx, maxW, depth + 1);
      }
    });
    if (depth === 0) y += 4;
  };

  const renderBlocks = (blocks: MdBlock[], x: number, availW: number, depth = 0) => {
    for (const b of blocks) {
      if (b.t === 'h') {
        const size = b.level === 1 ? 15 : b.level === 2 ? 12.5 : 11;
        const lineH = size + 4.5;
        const style = st(size, 700, 'display');
        room(lineH + 16);
        y += b.level === 1 ? 8 : 5;
        renderLines(inlinePlain(b.text), x, availW, style, lineH, INK);
        y += 3;
      } else if (b.t === 'p') {
        const paraLines = b.text.split('\n');
        for (const pl of paraLines) {
          renderLines(inlinePlain(pl), x, availW, st(10), 14.5, INK);
        }
        y += 5;
      } else if (b.t === 'list') {
        renderList(b.kind, b.start, b.items, x, availW, depth);
      } else if (b.t === 'quote') {
        const startY = y;
        const qx = x + 12;
        const startPage = pdf.bufferedPageRange().count;
        renderBlocks(b.blocks, qx, Math.max(40, availW - 12), depth + 1);
        const endPage = pdf.bufferedPageRange().count;
        if (endPage === startPage && y > startY) {
          pdf.moveTo(x + 3, startY + 2).lineTo(x + 3, y - 4).lineWidth(2).strokeColor(ACCENT).stroke();
        }
        y += 3;
      } else if (b.t === 'code') {
        const codeStyle = st(8.5, 400, 'sans');
        const lineH = 12;
        const codeLines = b.text.replace(/\r\n?/g, '\n').split('\n').flatMap((l) => {
          const w = wrap(l || ' ', codeStyle, Math.max(40, availW - 18));
          return w.length ? w : [shape(' ', codeStyle)];
        });
        const boxPad = 8;
        const maxChunk = 45;
        for (let i = 0; i < codeLines.length; i += maxChunk) {
          const slice = codeLines.slice(i, i + maxChunk);
          const h = slice.length * lineH + 2 * boxPad;
          room(h);
          pdf.roundedRect(x, y, availW, h, 4).fill(SOFT);
          let cy = y + boxPad;
          for (const line of slice) {
            put(line, x + 9, cy + codeStyle.size, codeStyle, INK);
            cy += lineH;
          }
          y += h + 6;
        }
      } else if (b.t === 'table') {
        renderTable(b.head, b.rows, x, availW);
      } else if (b.t === 'hr') {
        room(14);
        y += 6;
        hair(y, x, x + availW);
        y += 8;
      }
    }
  };

  // ── Kopfbereich
  const headStyle = st(21, 700, 'display');
  const titleLines = clamp(title, headStyle, W, 2);
  titleLines.forEach((line, i) => put(line, M, y + 21 + i * 25, headStyle, INK));
  y += 21 + (titleLines.length - 1) * 25 + 10;
  if (subtitle) {
    renderLines(subtitle, M, W, st(9.5), 13, MUTED);
    y += 4;
  }
  hair(y);
  y += 14;

  // ── Optionales Inhaltsverzeichnis (bei Export des ganzen Notizbuchs)
  if (includeToc && pages.length > 1) {
    text(tr(lang, 'server-content:notebook.export.toc'), M, y + 12, st(12, 700, 'display'), INK, W);
    y += 20;
    for (const p of pages) {
      const indent = p.depth * 14;
      renderLines(`• ${p.title}`, M + indent, W - indent, st(9.5), 13.5, INK);
    }
    y += 10;
  }

  // ── Seiteninhalt
  pages.forEach((p, idx) => {
    if (pages.length > 1) {
      if (idx > 0) {
        // Neue Hauptseite startet sauber auf einer frischen Seite, wenn unten wenig Platz bleibt
        if (p.depth === 0 && y > PH * 0.55) nextPage();
        else {
          room(48);
          y += 8;
          hair(y);
          y += 14;
        }
      }
      if (p.path) {
        room(14);
        text(p.path, M, y + 8, st(8.5), MUTED, W);
        y += 12;
      }
      const pSize = p.depth === 0 ? 16 : p.depth === 1 ? 14 : 12.5;
      const pStyle = st(pSize, 700, 'display');
      room(pSize + 28);
      renderLines(p.title, M, W, pStyle, pSize + 5, INK);
      y += 6;
    }
    const blocks = parseBlocks(p.body || '');
    if (blocks.length) {
      renderBlocks(blocks, M, W);
    } else {
      renderLines(tr(lang, 'server-content:notebook.export.emptyPage'), M, W, st(9.5), 13, MUTED);
      y += 4;
    }
  });

  // ── Fußzeile auf jeder Seite
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    text(['Incuzio', team, title].filter(Boolean).join(' · '), M, PH - M + 8, st(8.5), MUTED, W - 110);
    text(tr(lang, 'server-content:reports.pdf.page', { page: i + 1, pages: range.count }), M + W - 100, PH - M + 8, st(8.5), MUTED, 100, true);
  }
  pdf.flushPages();
  pdf.end();
  return done;
}

// ───────── Ausliefern ─────────

const encodeRfc5987 = (s: string) =>
  encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function notebookFileName(title: string, format: NotebookExportFormat): string {
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/[\\/]/g, '-').replace(/[\u0000-\u001f\u007f<>:"|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = [...clean].slice(0, 90).join('').replace(/[. ]+$/, '') || 'Incuzio';
  return `${cut}.${format}`;
}

export async function sendPageExport(res: Response, page: PageRow, team: string, format: NotebookExportFormat, lang: string): Promise<void> {
  const title = pageTitle(page, lang);
  const day = fmtDate(lang, new Date().toISOString().slice(0, 10));
  const body = format === 'pdf'
    ? await inTurn(() => notebookPdf({ title, subtitle: [team, day].filter(Boolean).join(' · '), team, lang, pages: [{ title, depth: 0, body: page.body }] }))
    : Buffer.from(pageMarkdown(page, lang), 'utf8');
  res.setHeader('Content-Type', NOTEBOOK_EXPORT_MIME[format]);
  res.setHeader('Content-Disposition', `attachment; filename="page.${format}"; filename*=UTF-8''${encodeRfc5987(notebookFileName(title, format))}`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

export async function sendNotebookExport(res: Response, nb: NotebookRow, pages: PageRow[], team: string, format: NotebookExportFormat, lang: string): Promise<void> {
  const day = fmtDate(lang, new Date().toISOString().slice(0, 10));
  const byId = new Map(pages.map((p) => [p.id, p]));
  const pathOf = (p: PageRow): string | undefined => {
    const chain: string[] = [];
    let cur = p.parent_id ? byId.get(p.parent_id) : undefined;
    while (cur && chain.length < 5) {
      chain.unshift(pageTitle(cur, lang));
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return chain.length ? chain.join(' / ') : undefined;
  };

  const body = format === 'pdf'
    ? await inTurn(() =>
      notebookPdf({
        title: nb.name,
        subtitle: [team, tr(lang, 'server-content:notebook.export.pagesCount', { count: pages.length }), day].filter(Boolean).join(' · '),
        team,
        lang,
        includeToc: true,
        pages: pages.map((p) => ({
          title: pageTitle(p, lang),
          path: pathOf(p),
          depth: depthOf(pages, p.id),
          body: p.body,
        })),
      }),
    )
    : Buffer.from(notebookMarkdown(nb, pages, team, lang), 'utf8');
  res.setHeader('Content-Type', NOTEBOOK_EXPORT_MIME[format]);
  res.setHeader('Content-Disposition', `attachment; filename="notebook.${format}"; filename*=UTF-8''${encodeRfc5987(notebookFileName(nb.name, format))}`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}
