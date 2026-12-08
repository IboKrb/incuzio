// Statistik: was wann von wem mit wie viel Aufwand geschafft wurde.
// Die Zahlen rechnet der Server (GET /teams/:id/stats, dieselben bekommen KIs über get_stats). Hier stehen die Filter,
// die Kennzahlen und die Diagramme. Die Diagramme sind eigenes SVG mit festen Farbwerten je Theme – so lässt sich jedes
// als Bild speichern. Zu jedem Diagramm gibt es eine Tabellen-Ansicht, und alle Zahlen zusammen als CSV.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { ArrowRight, ChartColumn, Download, ImageDown, Table2, TriangleAlert } from 'lucide-react';
import type { Member, TeamStats } from '../../shared/types.ts';
import { LANGS } from '../../shared/i18n-config.ts';
import { api } from '../lib/api.ts';
import { cx, todayIso } from '../lib/util.ts';
import { personColors, PROFILE_COLORS } from '../lib/person-colors.ts';
import { i18n, useLang } from '../i18n/index.ts';
import { compareText, fmtDate, fmtNumber, fmtShortDate } from '../i18n/format.ts';
import { useTeam } from '../state/team.ts';
import { Spinner, toast, useTheme } from '../ui.tsx';

// ───────────────────────── Farben und Schrift ─────────────────────────

/** Feste Farbwerte je Theme (keine CSS-Variablen): Nur so stimmen die Farben auch im gespeicherten Bild. */
interface ChartTheme {
  surface: string; band: string; text: string; text2: string; muted: string; grid: string; axis: string;
  /** Kategorische Farben in fester Reihenfolge (geprüft gegen die jeweilige Fläche) */
  series: string[];
  /** „Niemand“ und „Andere“ – bewusst grau, keine Serienfarbe */
  nobody: string; others: string;
  /** Eine Farbe von wenig nach viel (Wärmebild) */
  seq: string[];
  /** Schrift in einer gefüllten Fläche */
  onFill: (fill: string) => string;
}
const THEMES: Record<'dark' | 'light', ChartTheme> = {
  dark: {
    surface: '#17181e', band: '#20222b', text: '#ececf1', text2: '#a8abbb', muted: '#737789', grid: '#2a2d38', axis: '#3b3f4e',
    series: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'],
    nobody: '#565a6b', others: '#8d91a3',
    seq: ['#104281', '#1c5cab', '#2a78d6', '#5598e7', '#9ec5f4'],
    onFill: () => '#ffffff',
  },
  light: {
    surface: '#ffffff', band: '#f3f2ed', text: '#1b1c22', text2: '#595b69', muted: '#8c8e9a', grid: '#e3e1d9', axis: '#cbc8bd',
    series: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
    nobody: '#b9bbc6', others: '#8c8e9a',
    seq: ['#cde2fb', '#86b6ef', '#3987e5', '#1c5cab', '#0d366b'],
    onFill: (fill) => (fill === '#eda100' ? '#0b0b0b' : '#ffffff'),
  },
};
export const useChartTheme = () => THEMES[useTheme((s) => s.theme)];

const FONT = '"Geist Variable", system-ui, -apple-system, "Segoe UI", sans-serif';
let measureCtx: CanvasRenderingContext2D | null = null;
/** Breite eines Textes in Pixeln – für Achsen, Legenden und die Frage, ob eine Beschriftung passt. */
function textW(text: string, size = 11, weight = 400): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.56;
  measureCtx.font = `${weight} ${size}px ${FONT}`;
  return measureCtx.measureText(text).width;
}
/** Kürzt einen Text mit „…“, bis er in die Breite passt. */
function fit(text: string, max: number, size = 11, weight = 400): string {
  if (textW(text, size, weight) <= max) return text;
  let t = text;
  while (t.length > 1 && textW(`${t}…`, size, weight) > max) t = t.slice(0, -1);
  return `${t}…`;
}

// ───────────────────────── Zahlen und Daten ─────────────────────────

// Alles in der Sprache der Oberfläche (src/i18n/format.ts) – die Funktionen lesen sie bei jedem Aufruf.
const num = (n: number) => fmtNumber(n, { maximumFractionDigits: 1 });
/** 2026-10-05 als Ortsdatum (new Date('2026-10-05') wäre UTC und westlich von Greenwich der Vortag) */
const localDay = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) || 1);
/** 2026-10-05 → 05.10.2026 / 10/05/2026 */
const dmy = (iso: string) => fmtDate(localDay(iso), { day: '2-digit', month: '2-digit', year: 'numeric' });
/** 2026-10-05 → 05.10. / 10/05 / 05.10 – mit den Trennzeichen des vollen Datums (Türkisch sonst „05/10“ neben „05.10.2026“) */
const dm = (iso: string) => fmtShortDate(localDay(iso), { day: '2-digit', month: '2-digit' });
/** 2026-10 → Oktober 2026 / October 2026 */
const monthLong = (m: string) => fmtDate(localDay(`${m}-01`), { month: 'long', year: 'numeric' });
/** 2026-10 → Okt. 2026 / Oct 2026 / Eki 2026 – mit vollem Jahr („Dec 26“ las sich wie der 26. Dezember) */
const monthShort = (m: string) => fmtDate(localDay(`${m}-01`), { month: 'short', year: 'numeric' });
/** 0 = Montag … 6 = Sonntag, ausgeschrieben (der 1. Januar 2024 war ein Montag) */
const weekday = (d: number) => fmtDate(new Date(2024, 0, 1 + d), { weekday: 'long' });
/** 0 = Mo … 6 = So (kurz, ohne Punkt) */
const weekdayShort = (d: number) => fmtDate(new Date(2024, 0, 1 + d), { weekday: 'short' }).replace(/\.$/, '');
const priorityLabel = (k: string) => (k === 'high' || k === 'medium' || k === 'low' ? i18n.t(`stats:priority.${k}`) : k);
const sprintLabel = (k: string) => (k === 'planned' || k === 'active' || k === 'done' ? i18n.t(`stats:sprintStatus.${k}`) : k);
/** „3 Tage“ / „1 Tag“ */
const daysText = (n: number) => i18n.t('stats:charts.days', { count: n, n: num(n) });

/** Runde Achsenwerte von 0 bis über das Maximum (ganze Zahlen – hier wird gezählt). */
function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  const step = Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow);
  const out: number[] = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(Math.floor(el.clientWidth));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// ───────────────────────── Bausteine der Diagramme ─────────────────────────

interface TipRow { color?: string; line?: boolean; value: string; label: string }
/** Was beim Überfahren erscheint: der Wert vorn und fett, der Name dahinter. */
interface Tip { key: string; x: number; y: number; title: string; rows: TipRow[]; foot?: string }
type SetTip = (tip: Tip | null) => void;
type Draw = (width: number, th: ChartTheme, tip: Tip | null, setTip: SetTip) => ReactNode;
export interface TableData { head: string[]; rows: (string | number)[][] }

interface LegendItem { name: string; color: string; kind: 'rect' | 'line' | 'dot' }
/** Legende im SVG (damit sie im gespeicherten Bild mit drauf ist). Bricht um, wenn es eng wird. */
function legend(items: LegendItem[], width: number, th: ChartTheme): { node: ReactNode; height: number } {
  if (!items.length) return { node: null, height: 0 };
  let x = 0;
  let row = 0;
  const nodes = items.map((it) => {
    const w = 16 + textW(it.name) + 14;
    if (x > 0 && x + w > width) { x = 0; row++; }
    const node = (
      <g key={it.name} transform={`translate(${x}, ${row * 18})`}>
        {it.kind === 'rect'
          ? <rect x={0} y={3} width={10} height={10} rx={2} fill={it.color} />
          : it.kind === 'dot' ? <circle cx={5} cy={8} r={4.5} fill={it.color} />
            : <line x1={0} y1={8} x2={12} y2={8} stroke={it.color} strokeWidth={2} strokeLinecap="round" />}
        <text x={16} y={12} fill={th.text2}>{it.name}</text>
      </g>
    );
    x += w;
    return node;
  });
  return { node: <g>{nodes}</g>, height: (row + 1) * 18 + 6 };
}

const svgProps = (width: number, height: number, label: string) => ({
  width, height, viewBox: `0 0 ${width} ${height}`, role: 'img' as const, 'aria-label': label,
  style: { fontFamily: FONT, fontSize: 11, display: 'block' },
});
/** Säule: oben 4px gerundet, an der Grundlinie eckig */
const columnPath = (x: number, y: number, w: number, h: number, r = 4) => {
  const q = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h} V${y + q} Q${x},${y} ${x + q},${y} H${x + w - q} Q${x + w},${y} ${x + w},${y + q} V${y + h} Z`;
};
/** Liegender Balken: rechts 4px gerundet, links eckig */
const barPath = (x: number, y: number, w: number, h: number, r = 4) => {
  const q = Math.max(0, Math.min(r, h / 2, w));
  return `M${x},${y} H${x + w - q} Q${x + w},${y} ${x + w},${y + q} V${y + h - q} Q${x + w},${y + h} ${x + w - q},${y + h} H${x} Z`;
};

// ── Säulen, gestapelt nach Serie (eine Serie = einfache Säulen) ──

interface ColSeries { name: string; color: string }
interface ColRow { key: string; label: string; long: string; values: Record<string, number> }
/** Was gezählt wird: unit = „erledigte Aufgaben“, none = „Keine erledigte Aufgaben“, label = Name des Diagramms für Screenreader */
interface ColTexts { unit: string; none: string; label: string }

function drawColumns(rows: ColRow[], allSeries: ColSeries[], what: ColTexts): Draw {
  return (W, th, tip, setTip) => {
    const series = allSeries.filter((s) => rows.some((r) => (r.values[s.name] ?? 0) > 0));
    const multi = series.length > 1;
    const lg = multi ? legend(series.map((s) => ({ name: s.name, color: s.color, kind: 'rect' as const })), W, th) : { node: null, height: 0 };
    const totals = rows.map((r) => series.reduce((n, s) => n + (r.values[s.name] ?? 0), 0));
    const tk = ticks(Math.max(1, ...totals));
    const top = tk[tk.length - 1];
    const direct = multi && series.length <= 4;
    const padL = Math.max(20, textW(num(top)) + 10);
    const padR = direct ? Math.min(120, Math.max(...series.map((s) => textW(s.name))) + 14) : 8;
    const y0 = lg.height + 16;
    const H = 170;
    const yb = y0 + H;
    const plotW = Math.max(40, W - padL - padR);
    const band = plotW / rows.length;
    const bw = Math.max(2, Math.min(24, band - 4));
    const y = (v: number) => yb - (v / top) * H;
    const every = Math.max(1, Math.ceil((Math.max(...rows.map((r) => textW(r.label))) + 12) / band));
    const iMax = totals.indexOf(Math.max(...totals));
    const hovered = rows.findIndex((r) => r.key === tip?.key);
    const last = rows.length - 1;
    // Namen direkt an der letzten Säule, wenn dort Platz ist (sonst trägt die Legende)
    const labels: { name: string; y: number }[] = [];
    if (direct) {
      let cum = 0;
      for (const s of series) {
        const v = rows[last].values[s.name] ?? 0;
        const mid = (y(cum) + y(cum + v)) / 2;
        if (v > 0 && y(cum) - y(cum + v) >= 12 && labels.every((l) => Math.abs(l.y - mid) >= 13)) labels.push({ name: s.name, y: mid });
        cum += v;
      }
    }
    const show = (i: number) => {
      const r = rows[i];
      setTip({
        key: r.key, x: padL + i * band + band / 2, y: Math.max(y0 + 10, y(totals[i]) - 4), title: r.long,
        rows: [...series].reverse().filter((s) => (r.values[s.name] ?? 0) > 0).map((s) => ({ color: s.color, value: num(r.values[s.name]), label: multi ? s.name : what.unit })),
        foot: multi ? i18n.t('stats:charts.total', { n: num(totals[i]) }) : totals[i] === 0 ? what.none : undefined,
      });
    };
    return (
      <svg {...svgProps(W, yb + 24, what.label)}>
        {lg.node}
        {hovered >= 0 && <rect data-hover x={padL + hovered * band} y={y0} width={band} height={H} fill={th.band} />}
        {tk.map((v) => (
          <g key={v}>
            <line x1={padL} x2={padL + plotW} y1={y(v)} y2={y(v)} stroke={v === 0 ? th.axis : th.grid} strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" fill={th.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{num(v)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const x = padL + i * band + (band - bw) / 2;
          let cum = 0;
          const parts = series.filter((s) => (r.values[s.name] ?? 0) > 0);
          return (
            <g key={r.key}>
              {parts.map((s, k) => {
                const v = r.values[s.name];
                const bottom = cum === 0 ? y(0) : y(cum) - 2; // 2px Lücke zwischen den Segmenten
                const topY = Math.min(y(cum + v), bottom - 1);
                cum += v;
                return k === parts.length - 1
                  ? <path key={s.name} d={columnPath(x, topY, bw, bottom - topY)} fill={s.color} />
                  : <rect key={s.name} x={x} y={topY} width={bw} height={bottom - topY} fill={s.color} />;
              })}
              {i === iMax && totals[i] > 0 && (
                <text x={x + bw / 2} y={y(totals[i]) - 5} textAnchor="middle" fill={th.text} fontWeight={600}>{num(totals[i])}</text>
              )}
              {i % every === 0 && <text x={padL + i * band + band / 2} y={yb + 16} textAnchor="middle" fill={th.muted}>{r.label}</text>}
            </g>
          );
        })}
        {labels.map((l) => <text key={l.name} x={padL + last * band + (band + bw) / 2 + 8} y={l.y + 4} fill={th.text2}>{fit(l.name, padR - 10)}</text>)}
        {rows.map((r, i) => (
          <rect
            key={r.key} data-hit x={padL + i * band} y={y0} width={band} height={H + 22} fill="transparent" tabIndex={0}
            aria-label={`${r.long}: ${num(totals[i])}`}
            onPointerEnter={() => show(i)} onPointerMove={() => show(i)} onFocus={() => show(i)} onBlur={() => setTip(null)}
          />
        ))}
      </svg>
    );
  };
}

// ── Sprints: Säule = erledigt, Strich = geplant ──

interface SprintRow { key: string; label: string; long: string; done: number; planned: number; foot: string }

function drawTargets(rows: SprintRow[]): Draw {
  return (W, th, tip, setTip) => {
    const doneName = i18n.t('stats:series.done');
    const plannedName = i18n.t('stats:series.planned');
    const lg = legend([{ name: doneName, color: th.series[0], kind: 'rect' }, { name: plannedName, color: th.text2, kind: 'line' }], W, th);
    const tk = ticks(Math.max(1, ...rows.map((r) => Math.max(r.done, r.planned))));
    const top = tk[tk.length - 1];
    const padL = Math.max(20, textW(num(top)) + 10);
    const y0 = lg.height + 16;
    const H = 170;
    const yb = y0 + H;
    const plotW = Math.max(40, W - padL - 8);
    const band = plotW / rows.length;
    const bw = Math.max(2, Math.min(24, band - 12));
    const y = (v: number) => yb - (v / top) * H;
    const maxLabel = Math.max(20, band - 6);
    const hovered = rows.findIndex((r) => r.key === tip?.key);
    const show = (i: number) => {
      const r = rows[i];
      setTip({
        key: r.key, x: padL + i * band + band / 2, y: Math.max(y0 + 10, y(Math.max(r.done, r.planned)) - 4), title: r.long,
        rows: [{ color: th.series[0], value: num(r.done), label: doneName }, { color: th.text2, line: true, value: num(r.planned), label: plannedName }],
        foot: r.foot,
      });
    };
    return (
      <svg {...svgProps(W, yb + 24, i18n.t('stats:charts.sprints.label'))}>
        {lg.node}
        {hovered >= 0 && <rect data-hover x={padL + hovered * band} y={y0} width={band} height={H} fill={th.band} />}
        {tk.map((v) => (
          <g key={v}>
            <line x1={padL} x2={padL + plotW} y1={y(v)} y2={y(v)} stroke={v === 0 ? th.axis : th.grid} strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" fill={th.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{num(v)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx0 = padL + i * band + band / 2;
          return (
            <g key={r.key}>
              {r.done > 0 && <path d={columnPath(cx0 - bw / 2, y(r.done), bw, y(0) - y(r.done))} fill={th.series[0]} />}
              <line x1={cx0 - bw / 2 - 6} x2={cx0 + bw / 2 + 6} y1={y(r.planned)} y2={y(r.planned)} stroke={th.text2} strokeWidth={2} strokeLinecap="round" />
              {i === rows.length - 1 && (
                <text x={cx0} y={y(Math.max(r.done, r.planned)) - 6} textAnchor="middle" fill={th.text} fontWeight={600}>{i18n.t('stats:charts.ofTotal', { done: num(r.done), total: num(r.planned) })}</text>
              )}
              <text x={cx0} y={yb + 16} textAnchor="middle" fill={th.muted}>{fit(r.label, maxLabel)}</text>
            </g>
          );
        })}
        {rows.map((r, i) => (
          <rect
            key={r.key} data-hit x={padL + i * band} y={y0} width={band} height={H + 22} fill="transparent" tabIndex={0}
            aria-label={i18n.t('stats:charts.sprints.barAria', { name: r.long, done: num(r.done), total: num(r.planned) })}
            onPointerEnter={() => show(i)} onPointerMove={() => show(i)} onFocus={() => show(i)} onBlur={() => setTip(null)}
          />
        ))}
      </svg>
    );
  };
}

// ── Linien über die Zeit ──

export interface LineSeries { name: string; color: string; values: number[]; unit: string }

export function drawLines(dates: string[], series: LineSeries[], label: string): Draw {
  return (W, th, tip, setTip) => {
    const lg = legend(series.map((s) => ({ name: s.name, color: s.color, kind: 'line' as const })), W, th);
    const n = dates.length;
    const tk = ticks(Math.max(1, ...series.flatMap((s) => s.values)));
    const top = tk[tk.length - 1];
    const padL = Math.max(20, textW(num(top)) + 10);
    const endLabel = (s: LineSeries) => `${s.name} ${num(s.values[n - 1])}`;
    const padR = Math.min(140, Math.max(...series.map((s) => textW(endLabel(s)))) + 16);
    const y0 = lg.height + 16;
    const H = 170;
    const yb = y0 + H;
    const plotW = Math.max(40, W - padL - padR);
    const x = (i: number) => padL + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const y = (v: number) => yb - (v / top) * H;
    // Endbeschriftungen nur, wo sie sich nicht in die Quere kommen (sonst trägt die Legende)
    const ends: { s: LineSeries; y: number }[] = [];
    for (const s of series) {
      const ey = y(s.values[n - 1]);
      if (ends.every((e) => Math.abs(e.y - ey) >= 14)) ends.push({ s, y: ey });
    }
    const slots = Math.max(2, Math.min(n, Math.floor(plotW / 78)));
    const marks = new Set(n <= slots ? dates.map((_, i) => i) : Array.from({ length: slots }, (_, k) => Math.round((k / (slots - 1)) * (n - 1))));
    const at = tip ? Number(tip.key) : -1;
    const show = (i: number) => setTip({
      key: String(i), x: x(i), y: y0 + 26, title: dmy(dates[i]),
      rows: series.map((s) => ({ color: s.color, line: true, value: num(s.values[i]), label: `${s.name}${s.unit ? ` ${s.unit}` : ''}` })),
    });
    const move = (e: PointerEvent<SVGRectElement>) => {
      const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
      const px = e.clientX - box.left;
      show(Math.max(0, Math.min(n - 1, n === 1 ? 0 : Math.round(((px - padL) / plotW) * (n - 1)))));
    };
    const key = (e: KeyboardEvent<SVGRectElement>) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      show(Math.max(0, Math.min(n - 1, (at < 0 ? n - 1 : at) + (e.key === 'ArrowLeft' ? -1 : 1))));
    };
    return (
      <svg {...svgProps(W, yb + 24, label)}>
        {lg.node}
        {tk.map((v) => (
          <g key={v}>
            <line x1={padL} x2={padL + plotW} y1={y(v)} y2={y(v)} stroke={v === 0 ? th.axis : th.grid} strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" fill={th.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{num(v)}</text>
          </g>
        ))}
        {dates.map((d, i) => marks.has(i) && (
          <text key={d + i} x={x(i)} y={yb + 16} textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'} fill={th.muted}>{dm(d)}</text>
        ))}
        {at >= 0 && at < n && <line data-hover x1={x(at)} x2={x(at)} y1={y0} y2={yb} stroke={th.axis} strokeWidth={1} />}
        {series.map((s) => (
          <g key={s.name}>
            {n > 1 && <path d={`M${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' L')}`} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            <circle cx={x(n - 1)} cy={y(s.values[n - 1])} r={4} fill={s.color} stroke={th.surface} strokeWidth={2} />
            {at >= 0 && at < n - 1 && <circle data-hover cx={x(at)} cy={y(s.values[at])} r={4} fill={s.color} stroke={th.surface} strokeWidth={2} />}
          </g>
        ))}
        {ends.map((e) => <text key={e.s.name} x={x(n - 1) + 9} y={e.y + 4} fill={th.text2}>{fit(endLabel(e.s), padR - 12)}</text>)}
        <rect
          data-hit x={padL - 4} y={y0} width={plotW + 8} height={H + 22} fill="transparent" tabIndex={0}
          aria-label={i18n.t('stats:charts.linesKeys', { label })}
          onPointerMove={move} onFocus={() => show(at < 0 ? n - 1 : at)} onBlur={() => setTip(null)} onKeyDown={key}
        />
      </svg>
    );
  };
}

// ── Punkte: zwei Maße je Eintrag (Aufwand gegen Dauer) ──

interface DotRow { key: string; label: string; x: number; y: number }
interface DotAxis {
  /** z. B. „Dauer“ */
  name: string;
  /** Beschriftung der Achse, z. B. „Dauer (Tage)“ */
  axis: string;
  /** Wert mit Einheit, z. B. „3 Tage“ */
  unit: (v: number) => string;
}
interface DotNames {
  /** ein Punkt in der Legende, z. B. „fertiges Feature“ */
  dot: string;
  /** mehrere Einträge auf demselben Punkt, z. B. „3 Features“ */
  dots: (n: number) => string;
  /** Name der Linie „üblich“ (Median von y je x) */
  line: (slope: number) => string;
  /** Zeile im Tooltip: was bei diesem x üblich wäre, z. B. „Üblich bei diesem Aufwand: 4 Tage“ */
  usual: (value: string) => string;
}

function drawDots(rows: DotRow[], xAxis: DotAxis, yAxis: DotAxis, names: DotNames, label: string): Draw {
  return (W, th, tip, setTip) => {
    // Einträge mit denselben Werten lägen genau aufeinander: Sie werden ein (etwas größerer) Punkt, der Tooltip nennt alle.
    const spots = new Map<string, { key: string; x: number; y: number; rows: DotRow[] }>();
    for (const r of rows) {
      const k = `${r.x}|${r.y}`;
      if (!spots.has(k)) spots.set(k, { key: k, x: r.x, y: r.y, rows: [] });
      spots.get(k)!.rows.push(r);
    }
    const pts = [...spots.values()].sort((a, b) => a.x - b.x || a.y - b.y);
    // „Üblich“: Median von y je x, als Linie durch den Ursprung. Was darüber liegt, hat länger gedauert als üblich.
    const ratios = rows.filter((r) => r.x > 0).map((r) => r.y / r.x).sort((a, b) => a - b);
    const mid = Math.floor(ratios.length / 2);
    const slope = ratios.length >= 3 ? (ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2) : 0;
    const lg = legend([
      { name: names.dot, color: th.series[0], kind: 'dot' as const },
      ...(slope > 0 ? [{ name: names.line(slope), color: th.muted, kind: 'line' as const }] : []),
    ], W, th);
    const tx = ticks(Math.max(1, ...pts.map((p) => p.x)));
    const ty = ticks(Math.max(1, ...pts.map((p) => p.y)));
    const topX = tx[tx.length - 1];
    const topY = ty[ty.length - 1];
    const padL = Math.max(20, textW(num(topY)) + 10);
    const padR = 14;
    const y0 = lg.height + 34; // darüber steht der Name der senkrechten Achse
    const H = 170;
    const yb = y0 + H;
    const plotW = Math.max(40, W - padL - padR);
    const x = (v: number) => padL + (v / topX) * plotW;
    const y = (v: number) => yb - (v / topY) * H;
    const radius = (p: { rows: DotRow[] }) => 5 + Math.min(3, p.rows.length - 1);
    const at = pts.findIndex((p) => p.key === tip?.key);
    const show = (i: number) => {
      const p = pts[i];
      const many = p.rows.length > 1;
      const usual = slope > 0 ? names.usual(yAxis.unit(Math.round(slope * p.x * 10) / 10)) : '';
      setTip({
        key: p.key, x: x(p.x), y: Math.max(y0 + 10, y(p.y)),
        title: many ? names.dots(p.rows.length) : p.rows[0].label,
        rows: [{ value: xAxis.unit(p.x), label: xAxis.name }, { value: yAxis.unit(p.y), label: yAxis.name }],
        foot: [many ? p.rows.map((r) => r.label).join(' · ') : '', usual].filter(Boolean).join(' – ') || undefined,
      });
    };
    const move = (e: PointerEvent<SVGRectElement>) => {
      const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
      const px = e.clientX - box.left;
      const py = e.clientY - box.top;
      let best = 0;
      let dist = Infinity;
      pts.forEach((p, i) => {
        const d = (x(p.x) - px) ** 2 + (y(p.y) - py) ** 2;
        if (d < dist) { dist = d; best = i; }
      });
      show(best);
    };
    const key = (e: KeyboardEvent<SVGRectElement>) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      show(Math.max(0, Math.min(pts.length - 1, (at < 0 ? 0 : at) + (e.key === 'ArrowLeft' ? -1 : 1))));
    };
    // Namen direkt am Punkt nur für die zwei Auffälligsten: am weitesten über „üblich“ und die längste Dauer (wenn Platz ist)
    const over = (p: { x: number; y: number }) => p.y - slope * p.x;
    const byOver = slope > 0 ? [...pts].sort((a, b) => over(b) - over(a))[0] : undefined;
    const byY = [...pts].sort((a, b) => b.y - a.y)[0];
    const labels: { key: string; text: string; x: number; y: number; end: boolean; w: number }[] = [];
    for (const p of pts.length > 1 ? [...new Set([byOver && over(byOver) > 0 ? byOver : byY, byY])] : []) {
      const text = fit(p.rows.length > 1 ? `${p.rows[0].label} +${p.rows.length - 1}` : p.rows[0].label, 150);
      const w = textW(text);
      const r = radius(p);
      const end = x(p.x) + r + 6 + w > padL + plotW;
      const lx = end ? x(p.x) - r - 6 : x(p.x) + r + 6;
      const ly = y(p.y) + 4;
      const [a0, a1] = end ? [lx - w, lx] : [lx, lx + w];
      const clash = labels.some((l) => Math.abs(l.y - ly) < 14 && a0 < (l.end ? l.x : l.x + l.w) && a1 > (l.end ? l.x - l.w : l.x));
      // nicht über andere Punkte schreiben
      const covers = pts.some((q) => q !== p && Math.abs(y(q.y) - (ly - 4)) < 10 && x(q.x) + radius(q) > a0 && x(q.x) - radius(q) < a1);
      if (!clash && !covers && a0 >= padL) labels.push({ key: p.key, text, x: lx, y: ly, end, w });
    }
    const xe = slope > 0 ? Math.min(topX, topY / slope) : 0;
    return (
      <svg {...svgProps(W, yb + 40, label)}>
        {lg.node}
        <text x={0} y={y0 - 14} fill={th.muted}>{yAxis.axis}</text>
        {ty.map((v) => (
          <g key={`y${v}`}>
            <line x1={padL} x2={padL + plotW} y1={y(v)} y2={y(v)} stroke={v === 0 ? th.axis : th.grid} strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" fill={th.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{num(v)}</text>
          </g>
        ))}
        {tx.map((v) => (
          <g key={`x${v}`}>
            <line x1={x(v)} x2={x(v)} y1={y0} y2={yb} stroke={v === 0 ? th.axis : th.grid} strokeWidth={1} />
            <text x={x(v)} y={yb + 16} textAnchor="middle" fill={th.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{num(v)}</text>
          </g>
        ))}
        <text x={padL + plotW} y={yb + 34} textAnchor="end" fill={th.muted}>{xAxis.axis}</text>
        {slope > 0 && <line x1={x(0)} y1={y(0)} x2={x(xe)} y2={y(slope * xe)} stroke={th.muted} strokeWidth={2} strokeLinecap="round" />}
        {at >= 0 && (
          <g data-hover>
            <line x1={x(pts[at].x)} x2={x(pts[at].x)} y1={y(pts[at].y)} y2={yb} stroke={th.axis} strokeWidth={1} strokeDasharray="3 3" />
            <line x1={padL} x2={x(pts[at].x)} y1={y(pts[at].y)} y2={y(pts[at].y)} stroke={th.axis} strokeWidth={1} strokeDasharray="3 3" />
          </g>
        )}
        {pts.map((p) => <circle key={p.key} cx={x(p.x)} cy={y(p.y)} r={radius(p)} fill={th.series[0]} stroke={th.surface} strokeWidth={2} />)}
        {at >= 0 && <circle data-hover cx={x(pts[at].x)} cy={y(pts[at].y)} r={radius(pts[at]) + 3} fill="none" stroke={th.series[0]} strokeWidth={2} />}
        {labels.map((l) => <text key={l.key} x={l.x} y={l.y} textAnchor={l.end ? 'end' : 'start'} fill={th.text2}>{l.text}</text>)}
        <rect
          data-hit x={padL - 10} y={y0 - 10} width={plotW + 20} height={H + 32} fill="transparent" tabIndex={0}
          aria-label={i18n.t('stats:charts.dotsKeys', { label })}
          onPointerMove={move} onFocus={() => show(at < 0 ? 0 : at)} onBlur={() => setTip(null)} onKeyDown={key}
        />
      </svg>
    );
  };
}

// ── Liegende Balken (eine Farbe), wahlweise in Gruppen mit gemeinsamem Maßstab ──

interface BarRow { key: string; label: string; value: number; display: string; hint?: string }
interface BarGroup { title?: string; rows: BarRow[] }

function drawBars(groups: BarGroup[], label: string): Draw {
  return (W, th, tip, setTip) => {
    const all = groups.flatMap((g) => g.rows);
    const max = Math.max(1, ...all.map((r) => r.value));
    const labelW = Math.min(W * 0.44, Math.max(...all.map((r) => textW(r.label, 12))) + 12);
    const valueW = Math.max(...all.map((r) => textW(r.display, 11, 600))) + 10;
    const barW = Math.max(30, W - labelW - valueW);
    const ROW = 26;
    const TH = 12;
    let yy = 0;
    const nodes: ReactNode[] = [];
    const hits: ReactNode[] = [];
    groups.forEach((g, gi) => {
      if (g.title) {
        nodes.push(<text key={`t${gi}`} x={0} y={yy + 14} fill={th.text2} fontWeight={600}>{g.title}</text>);
        yy += 22;
      }
      for (const r of g.rows) {
        const y = yy;
        const w = Math.max(r.value > 0 ? 2 : 0, (r.value / max) * barW);
        if (tip?.key === r.key) nodes.push(<rect key={`h${r.key}`} data-hover x={0} y={y} width={W} height={ROW} rx={5} fill={th.band} />);
        nodes.push(
          <g key={r.key}>
            <text x={0} y={y + 17} fill={th.text} fontSize={12}>{fit(r.label, labelW - 12, 12)}</text>
            {w > 0 && <path d={barPath(labelW, y + (ROW - TH) / 2, w, TH)} fill={th.series[0]} />}
            <text x={labelW + w + 6} y={y + 17} fill={th.text} fontWeight={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{r.display}</text>
          </g>,
        );
        const show = () => setTip({ key: r.key, x: labelW + w / 2, y: y + ROW / 2, title: r.label, rows: [{ color: th.series[0], value: r.display, label: r.hint ?? '' }] });
        hits.push(
          <rect
            key={`x${r.key}`} data-hit x={0} y={y} width={W} height={ROW} fill="transparent" tabIndex={0} aria-label={`${r.label}: ${r.display}`}
            onPointerEnter={show} onPointerMove={show} onFocus={show} onBlur={() => setTip(null)}
          />,
        );
        yy += ROW;
      }
      yy += gi < groups.length - 1 ? 10 : 0;
    });
    return <svg {...svgProps(W, yy + 2, label)}>{nodes}{hits}</svg>;
  };
}

// ── Zwei Teile eines Ganzen je Zeile (Menschen und KI) ──

interface SplitRow { key: string; label: string; a: number; b: number }

function drawSplit(rows: SplitRow[], names: [string, string], label: string): Draw {
  return (W, th, tip, setTip) => {
    const colors: [string, string] = [th.series[0], th.series[1]];
    const lg = legend([{ name: names[0], color: colors[0], kind: 'rect' }, { name: names[1], color: colors[1], kind: 'rect' }], W, th);
    const labelW = Math.min(W * 0.4, Math.max(...rows.map((r) => textW(r.label, 12))) + 14);
    const barW = Math.max(40, W - labelW);
    const ROW = 40;
    const TALL = 28;
    const y0 = lg.height + 6;
    return (
      <svg {...svgProps(W, y0 + rows.length * ROW, label)}>
        {lg.node}
        {rows.map((r, i) => {
          const y = y0 + i * ROW + (ROW - TALL) / 2;
          const total = r.a + r.b;
          const parts = [{ v: r.a, c: colors[0] }, { v: r.b, c: colors[1] }].filter((p) => p.v > 0);
          let x = labelW;
          const free = barW - (parts.length - 1) * 2;
          const show = () => setTip({
            key: r.key, x: labelW + barW / 2, y: y + TALL / 2, title: r.label,
            rows: [0, 1].map((k) => {
              const v = k === 0 ? r.a : r.b;
              return { color: colors[k], value: num(v), label: `${names[k]}${total ? ` (${fmtNumber(v / total, { style: 'percent', maximumFractionDigits: 0 })})` : ''}` };
            }),
          });
          return (
            <g key={r.key}>
              {tip?.key === r.key && <rect data-hover x={0} y={y0 + i * ROW} width={W} height={ROW} rx={5} fill={th.band} />}
              <text x={0} y={y + 18} fill={th.text} fontSize={12}>{fit(r.label, labelW - 12, 12)}</text>
              {total === 0 && <text x={labelW} y={y + 18} fill={th.muted}>{i18n.t('stats:charts.humans.nothing')}</text>}
              {parts.map((p) => {
                const w = Math.max(3, (p.v / total) * free);
                const text = num(p.v);
                const node = (
                  <g key={p.c}>
                    <rect x={x} y={y} width={w} height={TALL} rx={4} fill={p.c} />
                    {textW(text, 12, 600) + 16 <= w && <text x={x + 8} y={y + 18} fill={th.onFill(p.c)} fontSize={12} fontWeight={600}>{text}</text>}
                  </g>
                );
                x += w + 2;
                return node;
              })}
              <rect
                data-hit x={0} y={y0 + i * ROW} width={W} height={ROW} fill="transparent" tabIndex={0}
                aria-label={`${r.label}: ${names[0]} ${num(r.a)}, ${names[1]} ${num(r.b)}`}
                onPointerEnter={show} onPointerMove={show} onFocus={show} onBlur={() => setTip(null)}
              />
            </g>
          );
        })}
      </svg>
    );
  };
}

// ── Wärmebild: Wochentag × Uhrzeit, eine Farbe von wenig nach viel ──

function drawHeat(grid: number[][]): Draw {
  return (W, th, tip, setTip) => {
    const max = Math.max(1, ...grid.flat());
    const labelW = 26;
    const cw = Math.max(8, Math.floor((W - labelW) / 24));
    const ch = 20;
    const y0 = 16;
    const color = (v: number) => (v === 0 ? th.band : th.seq[Math.min(4, Math.ceil((v / max) * 5) - 1)]);
    const ly = y0 + 7 * ch + 12;
    const hovered = tip ? tip.key.split('-').map(Number) : null;
    // „weniger“ ist je nach Sprache unterschiedlich lang – die Farbkästchen beginnen dahinter (mindestens wie bisher bei 50px)
    const less = i18n.t('stats:charts.heat.less');
    const lessW = labelW + Math.max(50, textW(less) + 8);
    return (
      <svg {...svgProps(W, ly + 18, i18n.t('stats:charts.heat.title'))}>
        {[0, 6, 12, 18, 23].map((h) => (
          <text key={h} x={h === 23 ? labelW + 24 * cw : labelW + h * cw + (h === 0 ? 0 : cw / 2)} y={10} textAnchor={h === 23 ? 'end' : h === 0 ? 'start' : 'middle'} fill={th.muted}>{i18n.t('stats:charts.heat.hour', { h })}</text>
        ))}
        {grid.map((row, d) => (
          <g key={d}>
            <text x={0} y={y0 + d * ch + 14} fill={th.muted}>{weekdayShort(d)}</text>
            {row.map((v, h) => (
              <rect key={h} x={labelW + h * cw + 1} y={y0 + d * ch + 1} width={cw - 2} height={ch - 2} rx={3} fill={color(v)} />
            ))}
          </g>
        ))}
        {hovered && (
          <rect data-hover x={labelW + hovered[1] * cw} y={y0 + hovered[0] * ch} width={cw} height={ch} rx={4} fill="none" stroke={th.text} strokeWidth={1.5} />
        )}
        <text x={labelW} y={ly + 11} fill={th.muted}>{less}</text>
        {[th.band, ...th.seq].map((c, i) => <rect key={c} x={lessW + i * 16} y={ly + 1} width={14} height={12} rx={3} fill={c} />)}
        <text x={lessW + 6 * 16 + 4} y={ly + 11} fill={th.muted}>{i18n.t('stats:charts.heat.more', { n: num(max) })}</text>
        {grid.map((row, d) => row.map((v, h) => (
          <rect
            key={`${d}-${h}`} data-hit x={labelW + h * cw} y={y0 + d * ch} width={cw} height={ch} fill="transparent"
            onPointerEnter={() => setTip({
              key: `${d}-${h}`, x: labelW + h * cw + cw / 2, y: y0 + d * ch + ch / 2, title: i18n.t('stats:charts.heat.slot', { day: weekday(d), from: h, to: h + 1 }),
              rows: [{ color: color(v), value: num(v), label: i18n.t('stats:charts.heat.entries', { count: v }) }],
            })}
          />
        )))}
      </svg>
    );
  };
}

// ───────────────────────── Karte um ein Diagramm ─────────────────────────

function TipBox({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = tip.x > width / 2;
  return (
    <div className="sx-tip" role="status" style={{ left: tip.x, top: tip.y, transform: `translate(${left ? 'calc(-100% - 12px)' : '12px'}, -50%)` }}>
      <div className="sx-tip-title">{tip.title}</div>
      {tip.rows.map((r, i) => (
        <div key={i} className="sx-tip-row">
          {r.color && <i className={cx('sx-tip-key', r.line && 'line')} style={{ background: r.color }} />}
          <b>{r.value}</b>
          <span>{r.label}</span>
        </div>
      ))}
      {tip.foot && <div className="sx-tip-foot">{tip.foot}</div>}
    </div>
  );
}

function Plot({ draw }: { draw: Draw }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const th = useChartTheme();
  const [tip, setTip] = useState<Tip | null>(null);
  return (
    <div className="sx-plot" ref={ref} onPointerLeave={() => setTip(null)}>
      {width > 0 && draw(width, th, tip, setTip)}
      <TipBox tip={tip} width={width} />
    </div>
  );
}

function DataTable({ data }: { data: TableData }) {
  return (
    <div className="sx-table-wrap">
      <table className="sx-table">
        <thead><tr>{data.head.map((h, i) => <th key={i} className={cx(i > 0 && 'num')}>{h}</th>)}</tr></thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} className={cx(j > 0 && typeof c === 'number' && 'num')}>{typeof c === 'number' ? num(c) : c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
/** Dateiname aus dem Titel: Umlaute wie bisher als ae/oe/ue/ss, andere Akzente (ç, ş, ğ, ı …) ohne Zeichen */
const slug = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || i18n.t('stats:card.fileFallback');

/** Speichert ein Diagramm als PNG: Titel oben, Fläche in der Farbe des Themes, doppelte Auflösung. */
async function savePng(svg: SVGSVGElement, title: string, th: ChartTheme) {
  const w = svg.width.baseVal.value;
  const h = svg.height.baseVal.value;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.querySelectorAll('[data-hit], [data-hover]').forEach((n) => n.remove());
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(i18n.t('stats:card.imageFailed')));
      img.src = url;
    });
    const pad = 18;
    const head = 32;
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = (w + pad * 2) * scale;
    canvas.height = (h + head + pad * 2) * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.fillStyle = th.surface;
    ctx.fillRect(0, 0, w + pad * 2, h + head + pad * 2);
    ctx.fillStyle = th.text;
    ctx.font = `600 15px ${FONT}`;
    ctx.textBaseline = 'top';
    ctx.fillText(title, pad, pad);
    ctx.drawImage(img, pad, pad + head, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(i18n.t('stats:card.imageFailed'));
    download(blob, `incuzio-${slug(title)}.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Karte mit Titel, Diagramm, Umschalter „Als Tabelle“ und „Als Bild“. Ohne Daten steht dort ein freundlicher Satz. */
export function ChartCard({ title, hint, draw, table, empty, extra, wide, children }: {
  title: string; hint?: string; draw?: Draw; table?: TableData; empty?: string | false; extra?: ReactNode; wide?: boolean; children?: ReactNode;
}) {
  const { t } = useTranslation('stats');
  const th = useChartTheme();
  const body = useRef<HTMLDivElement>(null);
  const [asTable, setAsTable] = useState(false);
  const hasChart = !!draw && !empty;
  async function image() {
    const svg = body.current?.querySelector('svg');
    if (!svg) return;
    try {
      await savePng(svg as SVGSVGElement, title, th);
    } catch (err) {
      toast((err as Error).message || t('card.imageFailed'), 'error');
    }
  }
  return (
    <section className={cx('card sx-card', wide && 'wide')} aria-label={title}>
      <header className="sx-card-head">
        <div className="sx-card-title">
          <h3>{title}</h3>
          {hint && <p>{hint}</p>}
        </div>
        <div className="sx-card-tools">
          {extra}
          {hasChart && table && (
            <button className={cx('btn sm ghost', asTable && 'on')} aria-pressed={asTable} onClick={() => setAsTable((v) => !v)} title={t('card.tableHint')}>
              <Table2 size={14} />{asTable ? t('card.asChart') : t('card.asTable')}
            </button>
          )}
          {hasChart && !asTable && (
            <button className="btn sm ghost" onClick={image} title={t('card.imageHint')}><ImageDown size={14} />{t('card.asImage')}</button>
          )}
        </div>
      </header>
      <div ref={body}>
        {empty ? <p className="sx-empty">{empty}</p> : asTable && table ? <DataTable data={table} /> : draw ? <Plot draw={draw} /> : null}
      </div>
      {children}
    </section>
  );
}

// ───────────────────────── Filter ─────────────────────────

type Preset = 'month' | 'quarter' | 'year' | 'all' | 'custom';
/** Namen unter stats:preset.* */
const PRESETS: readonly Exclude<Preset, 'custom'>[] = ['month', 'quarter', 'year', 'all'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function presetRange(p: Preset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  if (p === 'month') return { from: iso(new Date(y, now.getMonth(), 1)), to: iso(new Date(y, now.getMonth() + 1, 0)) };
  if (p === 'quarter') {
    const q = Math.floor(now.getMonth() / 3) * 3;
    return { from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) };
  }
  if (p === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  return { from: '', to: '' };
}

interface Filter { preset: Preset; from: string; to: string; assignee: string; sprint: string; label: string; board: string }
const NO_FILTER: Filter = { preset: 'all', from: '', to: '', assignee: '', sprint: '', label: '', board: '' };

function statsUrl(teamId: string, f: Pick<Filter, 'from' | 'to' | 'assignee' | 'sprint' | 'label' | 'board'>) {
  const q = new URLSearchParams();
  for (const k of ['from', 'to', 'assignee', 'sprint', 'label', 'board'] as const) if (f[k]) q.set(k, f[k]);
  q.set('tz', String(new Date().getTimezoneOffset()));
  return `/teams/${teamId}/stats?${q.toString()}`;
}

/** Lädt die Statistik und lädt neu, wenn sich Filter oder Aufgaben ändern (bei Live-Änderungen kurz entprellt). */
function useStats(f: Filter) {
  const teamId = useTeam((s) => s.teamId)!;
  const tasks = useTeam((s) => s.tasks);
  const perPerson = useTeam((s) => s.team?.statsPerPerson ?? true);
  // Bei einem Sprachwechsel neu laden: Der Server liefert Namen und Texte (z. B. „Niemand“) in der Sprache der Anfrage
  const lang = useLang();
  const [stats, setStats] = useState<TeamStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const url = statsUrl(teamId, f);
  const seen = useRef('');
  const run = useRef(0);
  useEffect(() => {
    const fresh = seen.current !== url;
    seen.current = url;
    const mine = ++run.current;
    setLoading(true);
    const timer = setTimeout(() => {
      api.get<TeamStats>(url)
        .then((data) => {
          if (run.current !== mine) return;
          setStats(data);
          setError('');
        })
        .catch((err) => {
          if (run.current === mine) setError((err as { message?: string })?.message || i18n.t('stats:loadFailed'));
        })
        .finally(() => {
          if (run.current === mine) setLoading(false);
        });
    }, fresh ? 0 : 500);
    return () => clearTimeout(timer);
  }, [url, tasks, perPerson, lang]);
  return { stats, loading, error };
}

// ───────────────────────── Farben nach Person ─────────────────────────

/**
 * Ob ein Name aus der Statistik „niemand zugewiesen“ meint. Der Server nennt das bisher „Niemand“ (= stats:series.nobody
 * auf Deutsch); übersetzt er es, kommt der Name in der Sprache der Anfrage – also in irgendeiner der Sprachen.
 */
function isNobody(name: string): boolean {
  return LANGS.some((l) => i18n.t('stats:series.nobody', { lng: l.code }) === name);
}
/**
 * Farbe folgt der Person, nicht dem Rang: Jedes Mitglied erscheint in seiner Mitgliederfarbe (wie an Avatar und Cursor)
 * und behält sie, egal was gefiltert ist. Haben zwei dieselbe Farbe, bekommt die spätere in der Reihenfolge des Teams eine
 * freie (person-colors.ts). Mehr als acht Mitglieder: die ersten sieben in Farbe, der Rest als „Andere“ (grau).
 * Die Namen „Niemand“ und „Andere“ kommen in der aktuellen Sprache (beim Zeichnen aufrufen).
 */
function personSeries(members: Member[], th: ChartTheme) {
  const nobody = i18n.t('stats:series.nobody');
  const others = i18n.t('stats:series.others');
  const names = [...new Set(members.map((m) => m.displayName))];
  const colored = names.length > 8 ? names.slice(0, 7) : names;
  const colorOf = personColors(colored.map((n) => ({ name: n, color: members.find((m) => m.displayName === n)?.color })), [...PROFILE_COLORS, ...th.series]);
  const keyOf = (name: string) => (colorOf.has(name) ? name : isNobody(name) ? nobody : others);
  const series: ColSeries[] = [...colored.map((n) => ({ name: n, color: colorOf.get(n)! })), { name: others, color: th.others }, { name: nobody, color: th.nobody }];
  return { series, keyOf, color: (name: string) => colorOf.get(name) ?? (isNobody(name) ? th.nobody : th.others) };
}

// ───────────────────────── CSV ─────────────────────────

function toCsv(s: TeamStats): string {
  const t = i18n.getFixedT(null, 'stats');
  // Wie Excel in der Sprache es erwartet: Dezimalkomma → Spalten mit „;“ (de, tr), Dezimalpunkt → Spalten mit „,“ (en)
  const dec = fmtNumber(1.5).replace(/\d/g, '').charAt(0) || '.';
  const sep = dec === ',' ? ';' : ',';
  const cell = (v: string | number | null | undefined) => {
    let x = typeof v === 'number' ? String(v).replace('.', dec) : String(v ?? '');
    if (/^[=+\-@\t\r]/.test(x) && typeof v !== 'number') x = `'${x}`; // kein Text darf in Excel als Formel laufen
    return x.includes('"') || x.includes(sep) || /[\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
  };
  const out: string[] = [];
  const section = (title: string, head: string[], rows: (string | number | null)[][]) => {
    out.push(cell(title), head.map(cell).join(sep), ...rows.map((r) => r.map(cell).join(sep)), '');
  };
  const people = [...new Set([...s.doneByWeek, ...s.doneByMonth].flatMap((p) => Object.keys(p.byPerson)))];
  out.push(cell(t('csv.title', { from: s.range.from ? dmy(s.range.from) : t('csv.start'), to: s.range.to ? dmy(s.range.to) : t('csv.today') })), '');
  section(t('csv.kpis'), [t('col.kpi'), t('col.value')], [
    [t('csv.kpi.done'), s.totals.done], [t('csv.kpi.effortDone'), s.totals.effortDone], [t('csv.kpi.created'), s.totals.created],
    [t('csv.kpi.open'), s.totals.open], [t('csv.kpi.overdue'), s.totals.overdue],
    [t('csv.kpi.cycleAvg'), s.totals.avgCycleDays], [t('csv.kpi.cycleMedian'), s.totals.medianCycleDays],
  ]);
  section(t('csv.doneByWeek'), [t('col.weekFrom'), t('col.done'), t('col.effort'), ...people], s.doneByWeek.map((p) => [dmy(p.period), p.total, p.effort, ...people.map((n) => p.byPerson[n] ?? 0)]));
  section(t('csv.doneByMonth'), [t('col.month'), t('col.done'), t('col.effort'), ...people], s.doneByMonth.map((p) => [monthLong(p.period), p.total, p.effort, ...people.map((n) => p.byPerson[n] ?? 0)]));
  section(t('charts.flow.title'), [t('col.asOf'), t('col.open'), t('col.done')], s.flow.map((p) => [dmy(p.date), p.open, p.done]));
  const who = s.perPerson ? [t('col.person')] : [];
  section(t('csv.slowest'), [t('col.task'), t('col.days'), ...who], s.slowest.map((x) => [x.title, x.days, ...(s.perPerson ? [x.assignee] : [])]));
  section(t('csv.overdueByLabel'), [t('col.label'), t('col.tasks')], Object.entries(s.overdue.byLabel));
  section(t('csv.overdueByPriority'), [t('col.priority'), t('col.tasks')], Object.entries(s.overdue.byPriority).map(([k, v]) => [priorityLabel(k), v]));
  section(t('csv.overdueTasks'), [t('col.task'), t('col.dueOn'), ...who], s.overdue.list.map((x) => [x.title, dmy(x.dueDate), ...(s.perPerson ? [x.assignee] : [])]));
  section(t('csv.sprints'), [t('col.sprint'), t('col.status'), t('col.start'), t('col.end'), t('col.planned'), t('col.done'), t('col.effortPlanned'), t('col.effortDone')],
    s.sprints.map((x) => [x.name, sprintLabel(x.status), x.startDate ? dmy(x.startDate) : '', x.endDate ? dmy(x.endDate) : '', x.planned, x.done, x.effortPlanned, x.effortDone]));
  if (s.burndown) section(t('csv.burndown', { name: s.burndown.name }), [t('col.day'), t('col.remaining'), t('col.ideal')], s.burndown.days.map((d) => [dmy(d.date), d.remaining, d.ideal]));
  if (s.sprintReview) section(t('review.title'), [t('col.text')], [[s.sprintReview.text]]);
  if (s.perPerson) section(t('csv.people'), [t('col.person'), t('col.done'), t('col.effort'), t('col.open')], s.people.map((p) => [p.name, p.done, p.effort, p.open]));
  section(t('charts.humans.title'), [t('col.what'), t('col.humans'), t('col.ai')], [
    [t('charts.humans.tasksDone'), s.humansVsAi.tasksDone.human, s.humansVsAi.tasksDone.ai],
    [t('charts.humans.tasksCreated'), s.humansVsAi.tasksCreated.human, s.humansVsAi.tasksCreated.ai],
    [t('charts.humans.boardChanges'), s.humansVsAi.boardChanges.human, s.humansVsAi.boardChanges.ai],
  ]);
  section(t('csv.features'), [t('col.feature'), t('col.status'), t('col.tasksDone'), t('col.tasksTotal'), t('col.effort'), t('col.startedOn'), t('col.doneOn'), t('col.days')],
    s.features.map((x) => [x.name, x.state, x.done, x.tasks, x.effort, x.startedAt ? dmy(x.startedAt) : '', x.doneAt ? dmy(x.doneAt) : '', x.days]));
  section(t('charts.featuresMonth.title'), [t('col.month'), t('col.featuresDone'), t('col.effort')], s.featuresByMonth.map((m) => [monthLong(m.month), m.done, m.effort]));
  section(t('charts.heat.title'), [t('col.weekday'), ...Array.from({ length: 24 }, (_, h) => t('charts.heat.hour', { h }))], s.heatmap.map((row, d) => [weekday(d), ...row]));
  section(t('charts.boards.title'), [t('col.board'), t('col.activityEntries')], s.activeBoards.map((b) => [b.name, b.count]));
  return `﻿${out.join('\r\n')}`;
}

// ───────────────────────── Die Ansicht ─────────────────────────

export function Tile({ label, value, sub, alert }: { label: string; value: string; sub?: string; alert?: boolean }) {
  return (
    <div className="card sx-tile">
      <span className="sx-tile-label">{alert && <TriangleAlert size={13} />}{label}</span>
      <b className="sx-tile-value">{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

export function StatsView() {
  const teamId = useTeam((s) => s.teamId)!;
  const members = useTeam((s) => s.members);
  const sprints = useTeam((s) => s.sprints);
  const boards = useTeam((s) => s.boards);
  const tasks = useTeam((s) => s.tasks);
  const perPerson = useTeam((s) => s.team?.statsPerPerson ?? true);
  const canAdmin = useTeam((s) => !!s.team && s.team.myRole !== 'member');
  const th = useChartTheme();
  const { t } = useTranslation('stats');
  const lang = useLang();
  const [f, setF] = useState<Filter>(NO_FILTER);
  const [grain, setGrain] = useState<'week' | 'month'>('week');
  const { stats: s, loading, error } = useStats(f);
  // lang in den Abhängigkeiten: Sortierung, „Niemand“ und „Andere“ folgen der Sprache
  const labels = useMemo(() => [...new Set(tasks.map((x) => x.label).filter(Boolean))].sort((a, b) => compareText(a, b)), [tasks, lang]);
  const persons = useMemo(() => personSeries(members, th), [members, th, lang]);
  const filtered = f.preset !== 'all' || !!(f.assignee || f.sprint || f.label || f.board);

  const set = (patch: Partial<Filter>) => setF((cur) => ({ ...cur, ...patch }));
  // Statistik pro Person ausgeschaltet: ein gesetzter Personen-Filter fällt weg
  useEffect(() => {
    if (!perPerson) setF((cur) => (cur.assignee ? { ...cur, assignee: '' } : cur));
  }, [perPerson]);
  const pick = (p: Exclude<Preset, 'custom'>) => set({ preset: p, ...presetRange(p) });

  const filters = (
    <div className="sx-filters" role="group" aria-label={t('filters.label')}>
      <div className="seg" role="group" aria-label={t('filters.range')}>
        {PRESETS.map((p) => <button key={p} aria-pressed={f.preset === p} onClick={() => pick(p)}>{t(`preset.${p}`)}</button>)}
      </div>
      <label className="sx-date">{t('filters.from')}<input type="date" className="input sm" value={f.from} max={f.to || undefined} onChange={(e) => set({ preset: 'custom', from: e.target.value })} /></label>
      <label className="sx-date">{t('filters.to')}<input type="date" className="input sm" value={f.to} min={f.from || undefined} onChange={(e) => set({ preset: 'custom', to: e.target.value })} /></label>
      {perPerson && (
        <select className="select sm" value={f.assignee} onChange={(e) => set({ assignee: e.target.value })} aria-label={t('filters.person')}>
          <option value="">{t('filters.allPeople')}</option>
          {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
          <option value="none">{t('filters.unassigned')}</option>
        </select>
      )}
      <select className="select sm" value={f.sprint} onChange={(e) => set({ sprint: e.target.value })} aria-label={t('filters.sprint')}>
        <option value="">{t('filters.allSprints')}</option>
        {sprints.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        <option value="none">{t('filters.noSprint')}</option>
      </select>
      <select className="select sm" value={f.label} onChange={(e) => set({ label: e.target.value })} aria-label={t('filters.labelFilter')}>
        <option value="">{t('filters.allLabels')}</option>
        {labels.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      <select className="select sm" value={f.board} onChange={(e) => set({ board: e.target.value })} aria-label={t('filters.board')}>
        <option value="">{t('filters.allBoards')}</option>
        {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      {filtered && <button className="btn sm ghost" onClick={() => setF(NO_FILTER)}>{t('filters.reset')}</button>}
      <span className="sx-grow" />
      <button
        className="btn sm" disabled={!s} title={t('csv.buttonHint')}
        onClick={() => s && download(new Blob([toCsv(s)], { type: 'text/csv;charset=utf-8' }), t('csv.fileName', { date: todayIso() }))}
      ><Download size={14} />CSV</button>
    </div>
  );

  if (!s) {
    return (
      <div className="sx-view">
        {filters}
        {error ? <div className="empty"><h3>{t('errorTitle')}</h3><p>{error}</p></div> : <div className="splash" style={{ height: 220 }}><Spinner /></div>}
      </div>
    );
  }

  // ── Daten für die Diagramme
  const periods = grain === 'week' ? s.doneByWeek : s.doneByMonth;
  const team = t('series.team');
  const doneRows: ColRow[] = periods.map((p) => {
    const values: Record<string, number> = {};
    if (!s.perPerson) values[team] = p.total;
    for (const [name, v] of Object.entries(p.byPerson)) values[persons.keyOf(name)] = (values[persons.keyOf(name)] ?? 0) + v;
    return grain === 'week'
      ? { key: p.period, label: dm(p.period), long: t('charts.weekFrom', { date: dmy(p.period) }), values }
      : { key: p.period, label: monthShort(p.period), long: monthLong(p.period), values };
  });
  const doneSeries: ColSeries[] = s.perPerson ? persons.series : [{ name: team, color: th.series[0] }];
  const doneNames = s.perPerson ? persons.series.map((x) => x.name).filter((n) => doneRows.some((r) => r.values[n])) : [];
  const doneTable: TableData = {
    head: [grain === 'week' ? t('col.weekFrom') : t('col.month'), t('col.done'), t('col.effort'), ...doneNames],
    rows: periods.map((p, i) => [grain === 'week' ? dmy(p.period) : monthLong(p.period), p.total, p.effort, ...doneNames.map((n) => doneRows[i].values[n] ?? 0)]),
  };
  const doneHint = grain === 'week'
    ? (s.perPerson ? t('charts.done.hintWeekPerson') : t('charts.done.hintWeek'))
    : (s.perPerson ? t('charts.done.hintMonthPerson') : t('charts.done.hintMonth'));

  const sprintRows: SprintRow[] = s.sprints.map((x) => ({
    key: x.id, label: x.name, long: `${x.name} (${sprintLabel(x.status)})`, done: x.done, planned: x.planned,
    foot: t('charts.sprints.effort', { done: num(x.effortDone), total: num(x.effortPlanned) }),
  }));
  const hv = s.humansVsAi;
  const splitRows: SplitRow[] = [
    { key: 'done', label: t('charts.humans.tasksDone'), a: hv.tasksDone.human, b: hv.tasksDone.ai },
    { key: 'created', label: t('charts.humans.tasksCreated'), a: hv.tasksCreated.human, b: hv.tasksCreated.ai },
    { key: 'board', label: t('charts.humans.boardChanges'), a: hv.boardChanges.human, b: hv.boardChanges.ai },
  ];
  const splitTotal = splitRows.reduce((n, r) => n + r.a + r.b, 0);
  const overdueGroups: BarGroup[] = [
    { title: t('charts.overdue.byLabel'), rows: Object.entries(s.overdue.byLabel).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: `l-${k}`, label: k, value: v, display: num(v), hint: t('charts.overdue.unit', { count: v }) })) },
    { title: t('charts.overdue.byPriority'), rows: ['high', 'medium', 'low'].filter((k) => s.overdue.byPriority[k]).map((k) => ({ key: `p-${k}`, label: priorityLabel(k), value: s.overdue.byPriority[k], display: num(s.overdue.byPriority[k]), hint: t('charts.overdue.unit', { count: s.overdue.byPriority[k] }) })) },
  ];
  const maxDone = Math.max(1, ...s.people.map((p) => p.done));
  const maxEffort = Math.max(1, ...s.people.map((p) => p.effort));
  const features = [...s.features].sort((a, b) => b.effort - a.effort || b.tasks - a.tasks);
  const withCode = features.some((x) => x.branches > 0);
  // Aufwand gegen Dauer: nur fertige Features, bei denen beides bekannt ist
  const dots: DotRow[] = s.features.filter((x) => x.days !== null && x.effort > 0).map((x) => ({ key: x.id, label: x.name, x: x.effort, y: x.days! }));
  const dotsSkipped = s.features.filter((x) => x.doneAt && !(x.days !== null && x.effort > 0)).length;
  const heatTotal = s.heatmap.flat().reduce((a, b) => a + b, 0);
  const review = s.sprintReview;

  return (
    <div className="sx-view">
      {filters}
      {error && <p className="sx-error" role="alert">{error}</p>}
      <div className={cx('sx-body', loading && 'loading')}>
        <div className="sx-tiles">
          <Tile label={t('tiles.done')} value={num(s.totals.done)} sub={t('tiles.createdSub', { n: num(s.totals.created) })} />
          <Tile label={t('tiles.effort')} value={num(s.totals.effortDone)} sub={t('tiles.points')} />
          <Tile label={t('tiles.open')} value={num(s.totals.open)} sub={t('tiles.openSub')} />
          <Tile label={t('tiles.overdue')} value={num(s.totals.overdue)} sub={s.totals.overdue ? t('tiles.overdueSub') : t('tiles.overdueNone')} alert={s.totals.overdue > 0} />
          <Tile
            label={t('tiles.cycle')} value={s.totals.avgCycleDays === null ? '–' : t('tiles.cycleDays', { count: s.totals.avgCycleDays, n: num(s.totals.avgCycleDays) })}
            sub={s.totals.medianCycleDays === null ? t('tiles.cycleHint') : t('tiles.cycleSub', { count: s.totals.medianCycleDays, n: num(s.totals.medianCycleDays) })}
          />
        </div>

        <div className="sx-grid">
          <ChartCard
            title={t('charts.done.title')} hint={doneHint}
            draw={drawColumns(doneRows, doneSeries, { unit: t('charts.done.unit'), none: t('charts.done.none'), label: t('charts.done.label') })} table={doneTable}
            empty={!periods.length && t('charts.done.empty')}
            extra={(
              <div className="seg sx-seg" role="group" aria-label={t('charts.done.grain')}>
                <button aria-pressed={grain === 'week'} onClick={() => setGrain('week')}>{t('charts.done.week')}</button>
                <button aria-pressed={grain === 'month'} onClick={() => setGrain('month')}>{t('charts.done.month')}</button>
              </div>
            )}
          />

          <ChartCard
            title={t('charts.flow.title')} hint={t('charts.flow.hint')}
            draw={drawLines(s.flow.map((p) => p.date), [
              { name: t('series.open'), color: th.series[0], values: s.flow.map((p) => p.open), unit: '' },
              { name: t('series.done'), color: th.series[1], values: s.flow.map((p) => p.done), unit: '' },
            ], t('charts.flow.label'))}
            table={{ head: [t('col.asOf'), t('col.open'), t('col.done')], rows: s.flow.map((p) => [dmy(p.date), p.open, p.done]) }}
            empty={!s.flow.length && t('charts.noTasks')}
          />

          <ChartCard
            title={t('charts.sprints.title')} hint={t('charts.sprints.hint')}
            draw={drawTargets(sprintRows)}
            table={{
              head: [t('col.sprint'), t('col.status'), t('col.planned'), t('col.done'), t('col.effortPlanned'), t('col.effortDone')],
              rows: s.sprints.map((x) => [x.name, sprintLabel(x.status), x.planned, x.done, x.effortPlanned, x.effortDone]),
            }}
            empty={!s.sprints.length && t('charts.sprints.empty')}
          />

          <ChartCard
            title={s.burndown ? t('charts.burndown.titleNamed', { name: s.burndown.name }) : t('charts.burndown.title')} hint={t('charts.burndown.hint')}
            draw={s.burndown && s.burndown.days.length ? drawLines(s.burndown.days.map((d) => d.date), [
              { name: t('series.remaining'), color: th.series[0], values: s.burndown.days.map((d) => d.remaining), unit: '' },
              { name: t('series.ideal'), color: th.muted, values: s.burndown.days.map((d) => d.ideal), unit: '' },
            ], t('charts.burndown.label')) : undefined}
            table={s.burndown ? { head: [t('col.day'), t('col.remaining'), t('col.ideal')], rows: s.burndown.days.map((d) => [dmy(d.date), d.remaining, d.ideal]) } : undefined}
            empty={!s.burndown ? t('charts.noSprint') : !s.burndown.days.length && t('charts.burndown.notStarted')}
          />

          <section className="card sx-card" aria-label={t('review.title')}>
            <header className="sx-card-head"><div className="sx-card-title"><h3>{t('review.title')}</h3>{review && <p>{review.name}{review.goal ? ` · ${t('review.goal', { goal: review.goal })}` : ''}</p>}</div></header>
            {!review ? <p className="sx-empty">{t('charts.noSprint')}</p> : (
              <div className="sx-review">
                <p className="sx-review-lead">
                  <Trans t={t} i18nKey="review.lead" values={{ done: num(review.done), total: num(review.total) }} components={{ hl: <b /> }} />
                  <span className={cx('chip', review.goalReached ? 'ok' : review.status === 'done' ? 'danger' : 'info')}>
                    {review.goalReached ? t('review.goalReached') : review.status === 'done' ? t('review.notAll') : t('review.running')}
                  </span>
                </p>
                {review.byPerson.length > 0 && (
                  <div>
                    <h4>{t('review.who')}</h4>
                    <ul className="sx-list">{review.byPerson.map((p) => <li key={p.name}><span>{p.name}</span><b>{t('review.tasks', { count: p.done, n: num(p.done) })}</b></li>)}</ul>
                  </div>
                )}
                {review.left.length > 0 && (
                  <div>
                    <h4>{t('review.left', { n: review.left.length })}</h4>
                    <ul className="sx-bullets">{review.left.slice(0, 8).map((x, i) => <li key={i}>{x}</li>)}{review.left.length > 8 && <li className="faint">{t('review.more', { n: review.left.length - 8 })}</li>}</ul>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="card sx-card" aria-label={t('people.title')}>
            <header className="sx-card-head"><div className="sx-card-title"><h3>{t('people.title')}</h3><p>{t('people.hint')}</p></div></header>
            {!s.perPerson ? (
              <p className="sx-empty">
                {t('people.off')}
                {canAdmin && <>{' '}<Trans t={t} i18nKey="people.enable" components={{ link: <Link to={`/t/${teamId}/settings`} /> }} /></>}
              </p>
            ) : !s.people.length ? <p className="sx-empty">{t('charts.noTasks')}</p> : (
              <div className="sx-table-wrap">
                <table className="sx-table">
                  <thead><tr><th>{t('col.person')}</th><th className="num">{t('col.done')}</th><th className="num">{t('col.effort')}</th><th className="num">{t('col.open')}</th></tr></thead>
                  <tbody>
                    {s.people.map((p) => (
                      <tr key={p.userId ?? p.name}>
                        <td><i className="sx-swatch" style={{ background: persons.color(p.name) }} />{p.name}</td>
                        <td className="num"><span className="sx-meter"><i style={{ width: `${(p.done / maxDone) * 100}%`, background: th.series[0] }} /></span>{num(p.done)}</td>
                        <td className="num"><span className="sx-meter"><i style={{ width: `${(p.effort / maxEffort) * 100}%`, background: th.series[0] }} /></span>{num(p.effort)}</td>
                        <td className="num">{num(p.open)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <ChartCard
            title={t('charts.humans.title')} hint={t('charts.humans.hint')}
            draw={drawSplit(splitRows, [t('col.humans'), t('col.aiBots')], t('charts.humans.label'))}
            table={{ head: [t('col.what'), t('col.humans'), t('col.aiBots')], rows: splitRows.map((r) => [r.label, r.a, r.b]) }}
            empty={!splitTotal && t('charts.humans.empty')}
          />

          <ChartCard
            title={t('charts.slowest.title')} hint={t('charts.slowest.hint')}
            draw={drawBars([{ rows: s.slowest.map((x) => ({ key: x.id, label: x.title, value: x.days, display: daysText(x.days), hint: s.perPerson ? x.assignee ?? t('charts.slowest.unassigned') : t('tiles.cycleHint') })) }], t('charts.slowest.label'))}
            table={s.perPerson ? { head: [t('col.task'), t('col.days'), t('col.person')], rows: s.slowest.map((x) => [x.title, x.days, x.assignee ?? '–']) } : { head: [t('col.task'), t('col.days')], rows: s.slowest.map((x) => [x.title, x.days]) }}
            empty={!s.slowest.length && t('charts.slowest.empty')}
          />

          <ChartCard
            title={t('charts.overdue.title')} hint={t('charts.overdue.hint')}
            draw={drawBars(overdueGroups.filter((g) => g.rows.length), t('charts.overdue.label'))}
            table={s.perPerson ? { head: [t('col.task'), t('col.dueOn'), t('col.person')], rows: s.overdue.list.map((x) => [x.title, dmy(x.dueDate), x.assignee ?? '–']) } : { head: [t('col.task'), t('col.dueOn')], rows: s.overdue.list.map((x) => [x.title, dmy(x.dueDate)]) }}
            empty={!s.totals.overdue && t('charts.overdue.empty')}
          >
            {s.overdue.list.length > 0 && (
              <ul className="sx-list sx-overdue">
                {s.overdue.list.slice(0, 6).map((x) => <li key={x.id}><span>{x.title}</span><small>{dmy(x.dueDate)}{x.assignee ? ` · ${x.assignee}` : ''}</small></li>)}
                {s.totals.overdue > 6 && <li className="faint">{t(s.totals.overdue > 20 ? 'charts.overdue.moreFirst20' : 'charts.overdue.more', { n: s.totals.overdue - 6 })}</li>}
              </ul>
            )}
          </ChartCard>

          <ChartCard
            title={t('charts.boards.title')} hint={t('charts.boards.hint')}
            draw={drawBars([{ rows: s.activeBoards.map((b) => ({ key: b.id, label: b.name, value: b.count, display: num(b.count), hint: t('charts.boards.entry', { count: b.count }) })) }], t('charts.boards.title'))}
            table={{ head: [t('col.board'), t('col.entries')], rows: s.activeBoards.map((b) => [b.name, b.count]) }}
            empty={!s.activeBoards.length && t('charts.boards.empty')}
          />

          <section className="card sx-card wide" aria-label={t('features.title')}>
            <header className="sx-card-head">
              <div className="sx-card-title"><h3>{t('features.title')}</h3><p>{t('features.hint')}</p></div>
            </header>
            {(s.bestMonths.features || s.bestMonths.effort) && (
              <p className="sx-best">
                {s.bestMonths.features && <span><Trans t={t} i18nKey="features.bestCount" values={{ month: monthLong(s.bestMonths.features.month), n: num(s.bestMonths.features.count) }} components={{ hl: <b /> }} /></span>}
                {s.bestMonths.effort && <span><Trans t={t} i18nKey="features.bestEffort" values={{ month: monthLong(s.bestMonths.effort.month), n: num(s.bestMonths.effort.effort) }} components={{ hl: <b /> }} /></span>}
              </p>
            )}
            {!features.length ? (
              <p className="sx-empty">{t('features.empty')}</p>
            ) : (
              <div className="sx-table-wrap">
                <table className="sx-table">
                  <thead><tr><th>{t('col.feature')}</th><th>{t('col.status')}</th><th className="num">{t('col.tasks')}</th><th className="num">{t('col.effort')}</th>{withCode && <th className="num" title={t('col.branchesPrsHint')}>{t('col.branchesPrs')}</th>}<th className="num">{t('col.doneOn')}</th><th className="num">{t('col.days')}</th></tr></thead>
                  <tbody>
                    {features.map((x) => (
                      <tr key={x.id}>
                        <td><Link to={`/t/${teamId}/b/${x.boardId}?item=${x.id}`}>{x.name}</Link></td>
                        <td>{x.state ?? <span className="faint">–</span>}</td>
                        <td className="num"><span className="sx-meter"><i style={{ width: `${x.tasks ? (x.done / x.tasks) * 100 : 0}%`, background: th.series[0] }} /></span>{t('charts.ofTotal', { done: num(x.done), total: num(x.tasks) })}</td>
                        <td className="num">{num(x.effort)}</td>
                        {withCode && <td className="num">{x.branches ? <span title={t('features.merged', { n: x.merged })}>{num(x.branches)} · {num(x.prs)}</span> : <span className="faint">–</span>}</td>}
                        <td className="num">{x.doneAt ? dmy(x.doneAt) : <span className="faint">{t('features.open')}</span>}</td>
                        <td className="num">{x.days === null ? <span className="faint">–</span> : num(x.days)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <ChartCard
            title={t('charts.featuresMonth.title')} hint={t('charts.featuresMonth.hint')}
            draw={drawColumns(
              s.featuresByMonth.map((m) => ({ key: m.month, label: monthShort(m.month), long: t('charts.featuresMonth.long', { month: monthLong(m.month), n: num(m.effort) }), values: { features: m.done } })),
              [{ name: 'features', color: th.series[0] }],
              { unit: t('charts.featuresMonth.unit'), none: t('charts.featuresMonth.none'), label: t('charts.featuresMonth.label') },
            )}
            table={{ head: [t('col.month'), t('col.featuresDone'), t('col.effort')], rows: s.featuresByMonth.map((m) => [monthLong(m.month), m.done, m.effort]) }}
            empty={!s.featuresByMonth.length && t('charts.featuresMonth.empty')}
          />

          <ChartCard
            title={t('charts.dots.title')} hint={t('charts.dots.hint')}
            draw={drawDots(
              dots,
              { name: t('charts.dots.effort'), axis: t('charts.dots.effortAxis'), unit: (v) => t('charts.dots.points', { count: v, n: num(v) }) },
              { name: t('charts.dots.duration'), axis: t('charts.dots.durationAxis'), unit: daysText },
              {
                dot: t('charts.dots.dot'),
                dots: (n) => t('charts.dots.features', { n: num(n) }),
                usual: (value) => t('charts.dots.usualAt', { value }),
                line: (k) => t('charts.dots.usualLine', { count: k, n: fmtNumber(k, { maximumFractionDigits: k < 1 ? 2 : 1 }) }),
              },
              t('charts.dots.label'),
            )}
            table={{ head: [t('col.feature'), t('col.effortPoints'), t('col.durationDays'), t('col.daysPerPoint')], rows: [...dots].sort((a, b) => b.y - a.y).map((d) => [d.label, d.x, d.y, Math.round((d.y / d.x) * 100) / 100]) }}
            empty={!dots.length && t('charts.dots.empty')}
          >
            {dots.length > 0 && dotsSkipped > 0 && (
              <p className="sx-best"><span>{t('charts.dots.skipped', { count: dotsSkipped, n: num(dotsSkipped) })}</span></p>
            )}
          </ChartCard>

          <ChartCard
            title={t('charts.heat.title')} hint={t('charts.heat.hint')} wide
            draw={drawHeat(s.heatmap)}
            table={{ head: [t('col.weekday'), ...Array.from({ length: 24 }, (_, h) => `${h}`)], rows: s.heatmap.map((row, d) => [weekday(d), ...row]) }}
            empty={!heatTotal && t('charts.heat.empty')}
          />
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Kurzfassung für die Team-Übersicht ─────────────────────────

/** Schmaler Streifen über den Bereichen: diese Woche erledigt, offen, überfällig – mit Sprung zur Statistik. */
export function StatsSummary() {
  const { t } = useTranslation('stats');
  const teamId = useTeam((s) => s.teamId)!;
  const hasTasks = useTeam((s) => s.tasks.length > 0);
  const week = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Montag dieser Woche
    return { ...NO_FILTER, from: iso(d), to: todayIso() };
  }, []);
  const { stats } = useStats(week);
  if (!hasTasks || !stats) return null;
  const openStats = () => {
    try {
      localStorage.setItem('qb-task-view', 'stats');
    } catch { /* ohne Speicher landet man im Board */ }
  };
  return (
    <div className="card sx-summary" aria-label={t('summary.label')}>
      <ChartColumn size={16} />
      <span><Trans t={t} i18nKey="summary.done" values={{ n: num(stats.totals.done) }} components={{ hl: <b /> }} /></span>
      <span><Trans t={t} i18nKey="summary.open" values={{ n: num(stats.totals.open) }} components={{ hl: <b /> }} /></span>
      <span className={cx(stats.totals.overdue > 0 && 'late')}>
        {stats.totals.overdue > 0 && <TriangleAlert size={13} />}<Trans t={t} i18nKey="summary.overdue" values={{ n: num(stats.totals.overdue) }} components={{ hl: <b /> }} />
      </span>
      <Link to={`/t/${teamId}/tasks`} onClick={openStats} className="sx-summary-link">{t('summary.link')}<ArrowRight size={14} /></Link>
    </div>
  );
}
