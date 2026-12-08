// Berichte als Datei: Markdown (zum Weitergeben in Chats, Wikis, Tickets) und PDF (A4 hochkant, liest sich wie ein
// Dokument). Beide entstehen aus demselben Dokument (server/report-doc.ts) in der Sprache des Lesers.
//
// Aus reports.ts kommen hier nur Typen (Import-Kreis, § 5.14 der Bauanleitung).
import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { clamp, FEATURES, fit, measure, shape, wrap } from './export/fonts.ts';
import type { FontRole, Line, TextStyle } from './export/fonts.ts';
import { inTurn } from './export/http.ts';
import { fmtNumber, tr } from './i18n.ts';
import { readFacts, reportDoc } from './report-doc.ts';
import { statsPerPerson } from './stats.ts';
import type { ReportBlock, ReportDoc } from '../shared/types.ts';
import type { ReportRow } from './reports.ts';

export const REPORT_FORMATS = ['md', 'pdf'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export const REPORT_MIME = { md: 'text/markdown; charset=utf-8', pdf: 'application/pdf' } as const;

const rx = (lang: string, key: string, p?: Record<string, unknown>) => tr(lang, `server-content:reports.${key}`, p);

// ───────── Markdown ─────────

/** Nutzertext für Markdown: Steuerzeichen maskiert, Zeilenumbrüche werden Leerzeichen. */
const esc = (s: string) => String(s).replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\\`*_[\]<>|~]/g, (c) => `\\${c}`);
/** Absatz: wie esc, dazu ein Zeichen am Anfang, das sonst eine Überschrift, Liste oder ein Zitat beginnen würde. */
const para = (s: string) => esc(s).replace(/^(\s*)([#>+=-]|\d+[.)])/, '$1\\$2');

/** Höchstens `max` Zeilen, gleichmäßig ausgedünnt; erste und letzte immer dabei. */
function thin(n: number, max: number): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const out = new Set<number>();
  for (let k = 0; k < max; k++) out.add(Math.round((k * (n - 1)) / (max - 1)));
  return [...out].sort((a, b) => a - b);
}

function mdTable(head: { label: string; align?: 'right' }[], rows: string[][]): string[] {
  return [
    `| ${head.map((c) => esc(c.label)).join(' | ')} |`,
    `|${head.map((c) => (c.align === 'right' ? '---:' : '---')).join('|')}|`,
    ...rows.map((r) => `| ${r.map((c) => esc(c)).join(' | ')} |`),
  ];
}

function mdBlock(b: ReportBlock, lang: string): string[] {
  switch (b.type) {
    case 'kpis':
      return b.items.map((k) => `- ${esc(k.label)}: **${esc(k.value)}**${k.sub ? ` (${esc(k.sub)})` : ''}`);
    case 'table':
      return [...mdTable(b.columns, b.rows.map((r) => r.cells)), ...(b.more ? ['', para(b.more)] : [])];
    case 'list':
      return [...b.items.map((i) => `- ${esc(i)}`), ...(b.more ? [`- ${esc(b.more)}`] : [])];
    case 'text':
      return [b.tone === 'muted' ? `_${esc(b.text)}_` : para(b.text)];
    case 'chart': {
      const idx = thin(b.dates.length, 15);
      return mdTable(
        [{ label: b.dayHead }, ...b.series.map((s) => ({ label: s.name, align: 'right' as const }))],
        // Zahlen im Format der Sprache (2,8 statt 2.8) – wie alle anderen Zahlen im Bericht
        idx.map((i) => [b.labels[i] ?? b.dates[i], ...b.series.map((s) => (Number.isFinite(s.values[i]) ? fmtNumber(lang, s.values[i], { maximumFractionDigits: 1 }) : ''))]),
      );
    }
  }
  return [];
}

/** Der Bericht als Markdown (UTF-8 ohne BOM, Zeilenende LF). `lang` für die wenigen eigenen Wörter (Fazit, Hinweise, Fuß). */
export function reportMarkdown(doc: ReportDoc, team: string, lang = 'en'): string {
  void team; // steht schon in der Unterzeile
  const out: string[] = [`# ${esc(doc.title)}`];
  const head = [doc.subtitle, rx(lang, 'head.asOf', { stamp: doc.asOf }), rx(lang, 'head.by', { name: doc.by })].filter(Boolean);
  out.push(para(head.join(' · ')), '');
  if (doc.note.text.trim()) {
    const who = [doc.note.by, doc.note.at].filter(Boolean).join(', ');
    out.push(`> **${esc(rx(lang, 'head.conclusion'))}**${who ? ` (${esc(who)})` : ''}`);
    for (const line of doc.note.text.replace(/\r\n?/g, '\n').trim().split('\n')) out.push(`> ${line.replace(/</g, '&lt;')}`.trimEnd());
    out.push('');
  }
  if (doc.caveats.length) {
    out.push(`**${esc(rx(lang, 'md.goodToKnow'))}**`, ...doc.caveats.map((c) => `- ${esc(c)}`), '');
  }
  for (const s of doc.sections) {
    out.push(`## ${esc(s.title)}`);
    for (const b of s.blocks) out.push(...mdBlock(b, lang), '');
  }
  out.push('---', para(rx(lang, 'md.footer', { stamp: doc.asOf })), '');
  return out.join('\n');
}

// ───────── PDF ─────────

const INK = '#1c1d21';
const MUTED = '#6b7280';
const HAIR = '#e3e5ea';
const SOFT = '#f3f4f7';
const RED = '#b42318';
const GREEN = '#17803d';

/** Markdown-Zeichen, die im PDF nur stören würden */
const plain = (s: string) => s.replace(/\*\*|__|`/g, '');

// Tabellen im PDF: Innenabstand und Schrift der Zellen und der Kopfzeile
const PADX = 5;
const CELL: TextStyle = { role: 'sans', weight: 400, size: 9 };
const CELL_HEAD: TextStyle = { role: 'sans', weight: 600, size: 8 };

/**
 * Spaltenbreiten einer Tabelle auf `W` Punkt Breite: feste Spalten so breit wie ihr längster Inhalt (höchstens 30 %),
 * die erste grow-Spalte (meist „Aufgabe“) nimmt den Rest – aber mindestens 35 %. Reicht der Platz dafür nicht (lange
 * Namen bei Zuständig und Durch), schrumpfen die festen Spalten anteilig und werden beim Zeichnen mit „…“ gekürzt.
 */
export function columnWidths(b: { columns: { label: string; grow?: boolean }[]; rows: { cells: string[] }[] }, W: number): { growAt: number; widths: number[] } {
  const growAt = Math.max(0, b.columns.findIndex((c) => c.grow));
  const cap = W * 0.3;
  const widths = b.columns.map((c, i) => {
    if (i === growAt) return 0;
    let w = measure(c.label, CELL_HEAD);
    for (const r of b.rows) w = Math.max(w, measure(r.cells[i] ?? '', CELL));
    return Math.min(cap, Math.ceil(w) + 2 * PADX + 2);
  });
  let fixed = widths.reduce((a, w) => a + w, 0);
  const minGrow = W * 0.35;
  if (fixed > 0 && W - fixed < minGrow) {
    const scale = (W - minGrow) / fixed;
    for (let i = 0; i < widths.length; i++) widths[i] = Math.floor(widths[i] * scale);
    fixed = widths.reduce((a, w) => a + w, 0);
  }
  widths[growAt] = W - fixed;
  return { growAt, widths };
}

/**
 * Schrittweite der drei Gitterlinien im PDF-Diagramm für den Spitzenwert `top`: glatte Zahlen (1, 2, 3, 4, 5, 6, 8 · 10ⁿ,
 * ab 10 auch 1,5 und 2,5 · 10ⁿ), die oberste Linie (3 × Schritt) liegt knapp über dem Spitzenwert – 162 Aufgaben ergeben
 * 60/120/180 statt 100/200/300, das Diagramm nutzt die Höhe.
 */
export function axisStep(top: number): number {
  const raw = Math.max(1, top) / 3;
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const factors = mag >= 10 ? [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10] : [1, 2, 3, 4, 5, 6, 8, 10];
  return Math.max(1, factors.map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag);
}

/** A4 hochkant: Kopf, Fazit, Hinweise, dann die Abschnitte. Der Text bleibt Text (markierbar, durchsuchbar). */
export function reportPdf(doc: ReportDoc, team: string, lang: string): Promise<Buffer> {
  const PW = 595.28;
  const PH = 841.89;
  const M = 42;
  const W = PW - 2 * M;
  const BOTTOM = PH - M - 14; // darunter steht die Fußzeile

  const pdf = new PDFDocument({
    size: [PW, PH], margin: 0, compress: true, bufferPages: true,
    info: { Title: doc.title, Author: doc.by, Creator: 'Incuzio', Producer: 'Incuzio' },
  });
  const chunks: Buffer[] = [];
  pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });

  const fonts = new Set<string>();
  const st = (size: number, weight = 400, role: FontRole = 'sans'): TextStyle => ({ role, weight, size });
  /** Zeichnet eine fertig ausgemessene Zeile; `y` ist die Grundlinie. */
  const put = (line: Line, px: number, y: number, style: TextStyle, color: string) => {
    pdf.fillColor(color);
    for (const run of line.runs) {
      if (!fonts.has(run.face.id)) {
        pdf.registerFont(run.face.id, run.face.data);
        fonts.add(run.face.id);
      }
      pdf.font(run.face.id).fontSize(style.size);
      pdf.text(run.text, px + run.x, y, { lineBreak: false, baseline: 'alphabetic', features: FEATURES as any });
    }
  };
  /** Einzeiliger Text, bei Bedarf mit „…“ gekürzt; `right` richtet ihn an der rechten Kante von `maxW` aus. */
  const text = (value: string, px: number, y: number, style: TextStyle, color = INK, maxW = 0, right = false) => {
    const line = maxW ? fit(value, style, maxW) : shape(value, style);
    put(line, right && maxW ? px + maxW - line.width : px, y, style, color);
    return line.width;
  };
  const hair = (y: number, x0 = M, x1 = M + W) => pdf.moveTo(x0, y).lineTo(x1, y).lineWidth(0.6).strokeColor(HAIR).stroke();

  let y = M;
  const page = () => {
    pdf.addPage();
    y = M;
  };
  /** Passt `h` nicht mehr auf die Seite, beginnt eine neue. */
  const room = (h: number) => {
    if (y + h > BOTTOM) page();
  };

  // ── Kopf
  const TITLE = st(20, 700, 'display');
  const titleLines = clamp(doc.title, TITLE, W - 170, 2);
  titleLines.forEach((line, i) => put(line, M, y + 20 + i * 24, TITLE, INK));
  text(rx(lang, 'head.asOf', { stamp: doc.asOf }), M + W - 160, y + 10, st(9), MUTED, 160, true);
  text(rx(lang, 'head.by', { name: doc.by }), M + W - 160, y + 22, st(9), MUTED, 160, true);
  y += 20 + (titleLines.length - 1) * 24 + 16;
  for (const line of wrap(doc.subtitle, st(9.5), W)) {
    put(line, M, y, st(9.5), MUTED);
    y += 13;
  }
  y += 6;

  // ── Fazit
  if (doc.note.text.trim()) {
    const BODY = st(10);
    let lines = wrap(plain(doc.note.text.trim()), BODY, W - 24);
    const cut = lines.length > 40;
    if (cut) lines = lines.slice(0, 40);
    const h = 12 + 14 + lines.length * 13.5 + (cut ? 13.5 : 0) + 8;
    room(h);
    pdf.roundedRect(M, y, W, h, 6).fill(SOFT);
    const hw = text(rx(lang, 'head.conclusion'), M + 12, y + 20, st(10, 600), INK, W - 24);
    const who = [doc.note.by, doc.note.at].filter(Boolean).join(', ');
    if (who) text(who, M + 12 + hw + 8, y + 20, st(8.5), MUTED, W - 32 - hw);
    let ly = y + 20 + 16;
    for (const line of lines) {
      put(line, M + 12, ly, BODY, INK);
      ly += 13.5;
    }
    if (cut) text(rx(lang, 'pdf.noteCut'), M + 12, ly, st(8.5), MUTED, W - 24);
    y += h + 10;
  }

  // ── Hinweise
  if (doc.caveats.length) {
    const SMALL = st(8.5);
    for (const c of doc.caveats) {
      const lines = wrap(c, SMALL, W - 12);
      room(lines.length * 11.5);
      text('•', M, y + 8, SMALL, MUTED);
      for (const line of lines) {
        put(line, M + 10, y + 8, SMALL, MUTED);
        y += 11.5;
      }
    }
    y += 6;
  }

  // ── Bausteine

  const kpis = (b: Extract<ReportBlock, { type: 'kpis' }>) => {
    const per = 4;
    const gap = 8;
    const tw = (W - gap * (per - 1)) / per;
    const inner = tw - 20;
    const LABEL = st(8.5);
    // Lange Werte („46 von 53 (87 %)“) werden erst kleiner und nur im Notfall gekürzt
    const valueStyle = (value: string) => [14, 12, 10.5].map((size) => st(size, 700)).find((s) => measure(value, s) <= inner) ?? st(10.5, 700);
    for (let i = 0; i < b.items.length; i += per) {
      const row = b.items.slice(i, i + per);
      // Bezeichnungen dürfen zwei Zeilen haben; alle Kacheln einer Reihe sind gleich hoch
      const labels = row.map((k) => clamp(k.label, LABEL, inner, 2));
      const extra = (Math.max(1, ...labels.map((l) => l.length)) - 1) * 10.5;
      const hasSub = row.some((k) => k.sub);
      const h = 33 + extra + (hasSub ? 19 : 9);
      room(h + 8);
      row.forEach((k, j) => {
        const tx = M + j * (tw + gap);
        pdf.roundedRect(tx, y, tw, h, 6).fill(SOFT);
        text(k.value, tx + 10, y + 20, valueStyle(k.value), k.tone === 'alert' ? RED : k.tone === 'ok' ? GREEN : INK, inner);
        labels[j].forEach((line, li) => put(line, tx + 10, y + 33 + li * 10.5, LABEL, MUTED));
        if (k.sub) text(k.sub, tx + 10, y + 44 + extra, st(7.5), MUTED, inner);
      });
      y += h + 8;
    }
  };

  const table = (b: Extract<ReportBlock, { type: 'table' }>) => {
    const { growAt, widths } = columnWidths(b, W);

    const head = () => {
      pdf.rect(M, y, W, 16).fill(SOFT);
      let px = M;
      b.columns.forEach((c, i) => {
        text(c.label, px + PADX, y + 11, CELL_HEAD, MUTED, widths[i] - 2 * PADX, c.align === 'right');
        px += widths[i];
      });
      y += 16;
    };
    const layout = (cells: string[]) => {
      const lines = clamp(cells[growAt] ?? '', CELL, widths[growAt] - 2 * PADX, 2);
      return { lines, h: Math.max(19, 6 + lines.length * 11.5 + 4) };
    };

    const first = b.rows.length ? layout(b.rows[0].cells) : { lines: [], h: 0 };
    room(16 + first.h);
    head();
    b.rows.forEach((r, ri) => {
      const l = ri === 0 ? first : layout(r.cells);
      if (y + l.h > BOTTOM) {
        page();
        head();
      }
      const base = y + 6 + 8;
      let px = M;
      b.columns.forEach((c, i) => {
        // „alert“ färbt nur die letzte Spalte (dort steht die Fälligkeit), nicht die ganze Zeile
        const color = r.tone === 'muted' ? MUTED : r.tone === 'alert' && i === b.columns.length - 1 && i !== growAt ? RED : INK;
        if (i === growAt) {
          l.lines.forEach((line, k) => put(line, px + PADX, base + k * 11.5, CELL, r.tone === 'muted' ? MUTED : INK));
        } else {
          text(r.cells[i] ?? '', px + PADX, base, CELL, color, widths[i] - 2 * PADX, c.align === 'right');
        }
        px += widths[i];
      });
      y += l.h;
      hair(y);
    });
    if (b.more) {
      room(14);
      text(b.more, M + PADX, y + 11, st(8.5), MUTED, W - 2 * PADX);
      y += 14;
    }
    y += 8;
  };

  const list = (b: Extract<ReportBlock, { type: 'list' }>) => {
    const items = [...b.items, ...(b.more ? [b.more] : [])];
    for (const item of items) {
      const lines = wrap(item, CELL, W - 12);
      room(lines.length * 12 + 2);
      text('•', M + 2, y + 9, CELL, MUTED);
      for (const line of lines) {
        put(line, M + 12, y + 9, CELL, INK);
        y += 12;
      }
      y += 2;
    }
    y += 6;
  };

  const paragraph = (b: Extract<ReportBlock, { type: 'text' }>) => {
    const style = b.tone === 'muted' ? st(9.5) : st(10);
    for (const line of wrap(b.text, style, W)) {
      room(13.5);
      put(line, M, y + 10, style, b.tone === 'muted' ? MUTED : INK);
      y += 13.5;
    }
    y += 8;
  };

  const chart = (b: Extract<ReportBlock, { type: 'chart' }>) => {
    const H = 150;
    room(H + 10);
    const n = b.dates.length;
    const all = b.series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
    const step = axisStep(Math.max(1, ...all));
    const max = step * 3;
    const x0 = M + 26;
    const x1 = M + W;
    const y0 = y + 18;
    const y1 = y + H - 16;
    const px = (i: number) => x0 + (n > 1 ? (i / (n - 1)) * (x1 - x0) : 0);
    const py = (v: number) => y1 - (Math.max(0, v) / max) * (y1 - y0);

    // Beschriftung und Legende
    text(b.label, M, y + 9, st(8.5, 600), MUTED, W / 2);
    let lx = M + W;
    for (const s of [...b.series].reverse()) {
      const w = measure(s.name, st(8));
      lx -= w;
      text(s.name, lx, y + 9, st(8), MUTED);
      lx -= 18;
      pdf.save();
      pdf.moveTo(lx, y + 6).lineTo(lx + 14, y + 6).lineWidth(s.ref ? 1 : 1.6).strokeColor(s.ref ? MUTED : INK);
      if (s.ref) pdf.dash(3, { space: 3 });
      pdf.stroke();
      if (s.ref) pdf.undash();
      pdf.restore();
      lx -= 10;
    }

    // Gitter: Grundlinie und drei Linien
    for (let k = 0; k <= 3; k++) {
      const gy = py(step * k);
      hair(gy, x0, x1);
      text(String(step * k), M, gy + 3, st(7.5), MUTED, 20, true);
    }
    // Tage unten: erster, mittlerer, letzter
    const marks = [...new Set([0, Math.floor((n - 1) / 2), n - 1])].filter((i) => i >= 0 && i < n);
    for (const i of marks) {
      const label = b.labels[i] ?? b.dates[i];
      const w = measure(label, st(7.5));
      const lxPos = Math.min(Math.max(px(i) - w / 2, x0), x1 - w);
      text(label, lxPos, y1 + 11, st(7.5), MUTED);
    }
    // Linien
    for (const s of b.series) {
      const pts = s.values.map((v, i) => [px(i), py(Number.isFinite(v) ? v : 0)] as const);
      if (pts.length < 2) continue;
      pdf.save();
      pdf.moveTo(pts[0][0], pts[0][1]);
      for (const [lx2, ly2] of pts.slice(1)) pdf.lineTo(lx2, ly2);
      pdf.lineWidth(s.ref ? 1 : 1.8).strokeColor(s.ref ? MUTED : INK).lineJoin('round');
      if (s.ref) pdf.dash(3, { space: 3 });
      pdf.stroke();
      if (s.ref) pdf.undash();
      pdf.restore();
    }
    y += H + 8;
  };

  // ── Abschnitte
  for (const s of doc.sections) {
    // Überschrift und der Anfang des ersten Bausteins gehören zusammen auf eine Seite
    room(26 + 44);
    y += 8;
    text(s.title, M, y + 12, st(12.5, 700), INK, W);
    y += 18;
    hair(y);
    y += 8;
    for (const b of s.blocks) {
      if (b.type === 'kpis') kpis(b);
      else if (b.type === 'table') table(b);
      else if (b.type === 'list') list(b);
      else if (b.type === 'text') paragraph(b);
      else if (b.type === 'chart') chart(b);
    }
  }

  // ── Fußzeile auf jeder Seite
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    text(['Incuzio', team, doc.title].filter(Boolean).join(' · '), M, PH - M + 6, st(8.5), MUTED, W - 110);
    text(rx(lang, 'pdf.page', { page: i + 1, pages: range.count }), M + W - 100, PH - M + 6, st(8.5), MUTED, 100, true);
  }
  pdf.flushPages();
  pdf.end();
  return done;
}

// ───────── Ausliefern ─────────

/** Ortstag JJJJ-MM-TT eines Zeitpunkts */
const localDay = (ms: number, tz: number) => new Date(ms - tz * 60_000).toISOString().slice(0, 10);

/**
 * „<Titel> – 2026-12-07.<format>“, ohne Zeichen, die Dateisysteme verbieten, höchstens 100 Zeichen. Schrägstriche werden
 * zu Bindestrichen – sie stehen in den automatischen Titeln als Datums-Trenner (en: „Weekly status 12/07–12/13/2026“).
 */
export function reportFileName(title: string, createdAt: number, tz: number, format: ReportFormat): string {
  const tail = ` – ${localDay(createdAt, tz)}.${format}`;
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/[\\/]/g, '-').replace(/[\u0000-\u001f\u007f<>:"|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = [...clean].slice(0, 100 - tail.length).join('').replace(/[. ]+$/, '') || 'Incuzio';
  return cut + tail;
}

/** RFC 5987: wie encodeURIComponent, dazu ' ( ) * */
const encodeRfc5987 = (s: string) => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Baut die Datei und schickt sie. Ob die anfragende Seite den Bericht sehen darf, hat der Aufrufer geprüft. */
export async function sendReportFile(res: Response, row: ReportRow, format: ReportFormat, lang: string, team: string): Promise<void> {
  const facts = readFacts(row);
  const doc = reportDoc(row, facts, lang, statsPerPerson(row.team_id));
  const body = format === 'pdf'
    ? await inTurn(() => reportPdf(doc, team, lang))
    : Buffer.from(reportMarkdown(doc, team, lang), 'utf8');
  const tz = facts && 'tz' in facts && typeof facts.tz === 'number' && Number.isFinite(facts.tz) ? facts.tz : 0;
  const ascii = rx(lang, 'file.ascii').replace(/[^A-Za-z0-9 _-]/g, '') || 'report';
  res.setHeader('Content-Type', REPORT_MIME[format]);
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}.${format}"; filename*=UTF-8''${encodeRfc5987(reportFileName(doc.title, row.created_at, tz, format))}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Report-Kind', row.kind);
  res.end(body);
}
