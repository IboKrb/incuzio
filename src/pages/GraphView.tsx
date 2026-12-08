// Fläche des Wissensgraphen: ein SVG mit Bereichs-Blöcken, Linien und Punkten.
// Verschieben und Zoomen wie auf dem Board (src/board/Canvas.tsx): Die Ansicht steht in einem Ref und wird direkt ins DOM
// geschrieben – beim Ziehen und Zoomen rendert React nichts neu. Die Basis-Ebene (Blöcke, Linien, Punkte) entsteht nur
// bei neuer Anordnung oder geänderten Filtern; Auswahl, Weg und Suche zeichnen die kleine Ebene „kg-hl“ darüber und
// blassen die Basis über eine Klasse ab. Keine Animation: Einpassen und Zentrieren springen (prefers-reduced-motion).
// Beschriftungen: placeLabels (shared/graph-layout.ts) verteilt sie ohne Überdeckung – neu nur bei anderem Zoom, anderer
// Auswahl, anderen Filtern oder Daten (gebündelt per requestAnimationFrame); beim Verschieben bleibt das Ergebnis.
// Die Namen der Basis stehen in einer eigenen kleinen Ebene „kg-names“ (nur die, die Platz haben); die Schriftgröße
// hängt nur an ihr und der Hervorhebung – so stylt ein Zoomschritt ein paar hundert Texte neu statt aller Punkte.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { GraphEdge, GraphNode } from '../../shared/types.ts';
import { EDGE_LABEL_DY, labelOffset, PAD_TOP, placeLabels } from '../../shared/graph-layout.ts';
import type { EdgeLabel, GraphLayout, LabelRect, LabelSegment, LabelSpot, NodeLabel } from '../../shared/graph-layout.ts';
import { clamp, cx, ink, pastel } from '../lib/util.ts';
import { fmtNumber } from '../i18n/format.ts';

const MIN_K = 0.05;
const MAX_K = 4;
/** Unterhalb dieser Zoomstufe bewerben sich nur zentrale Knoten (und die Hervorhebung) um eine Beschriftung … */
const FAR_K = 0.55;
/** … außer in kleinen Graphen: bis zu so vielen Knoten bewerben sich bei jeder Zoomstufe alle */
const SMALL_GRAPH = 150;
/** So weit (Weltkoordinaten) darf eine Beschriftung seitlich und unten über ihren Block ragen – Blockabstand ist 80 */
const BLOCK_SPILL = 30;
/** Einpassen: Rand in Bildschirm-Pixeln und höchste Zoomstufe (kleine Graphen werden bis dahin vergrößert) */
const FIT_PAD = 40;
const FIT_MAX_K = 1.8;
/** Suchtreffer sind Pflicht-Beschriftungen, solange es nicht mehr als so viele sind – sonst nur bevorzugt */
const MATCH_MUST = 30;
/** Höchstens so viele Linien-Beschriftungen in der Hervorhebung */
const EDGE_LABELS_MAX = 60;
/** Ab so vielen Pfeilen gilt ein Knoten als zentral: größer und auch weit draußen beschriftet */
export const HUB_DEGREE = 6;
/** Bewegung, ab der ein Druck als Ziehen statt als Klick zählt (Bildschirm-Pixel) */
const DRAG_PX = 4;
/** Zwei Klicks auf denselben Knoten innerhalb dieser Zeit = Doppelklick (öffnet das Element auf dem Board) */
const DOUBLE_MS = 450;
/** Längere Namen werden mit „…“ gekürzt, alle anderen stehen ganz oder gar nicht da */
export const NAME_MAX = 28;

/** Radius eines Punkts: wächst mit der Zahl der Pfeile */
export const nodeRadius = (degree: number) => 5 + Math.min(9, 2 * Math.sqrt(degree));
const short = (s: string, max = NAME_MAX) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * Schriftgröße der Namen in Weltkoordinaten (die Beschriftungen zoomen mit): auf dem Bildschirm 11 px · Zoom, aber nie
 * kleiner als 10,5 und nie größer als 15 px. In Stufen von ~3,5 %, damit nicht jedes Bild beim Zoomen alle Texte neu stylt.
 */
export function labelFont(k: number): number {
  const world = clamp(11 * k, 10.5, 15) / k;
  return Math.round(2 ** (Math.round(Math.log2(world) * 20) / 20) * 100) / 100;
}

export interface ViewGroup { id: string; x: number; y: number; w: number; h: number; name: string; color: string }
interface View { x: number; y: number; k: number }
interface Pt { x: number; y: number }
/** Ein Knoten mit allem, was das Verteilen der Beschriftungen braucht (Weltkoordinaten) */
interface LabelNode { id: string; x: number; y: number; r: number; name: string; degree: number; board: string; hub: boolean }
/** Was die Hervorhebung beschriftet haben will: Vorrang-Knoten (mit „weg von“, pin = auch ohne Platz), bevorzugte, Linien */
interface HlLabels {
  must: { id: string; away?: string; pin?: boolean }[];
  prefer: string[];
  edges: { id: string; from: string; to: string; text: string }[];
  lines: { from: string; to: string }[];
}
const NO_POS: Record<string, { x: number; y: number }> = {};
const NO_HL: HlLabels = { must: [], prefer: [], edges: [], lines: [] };

/** Textbreiten über ein Canvas messen (gemerkt je Schrift und Text, bei 100 px; skaliert linear) */
function textMeter() {
  const ctx = document.createElement('canvas').getContext('2d');
  const cache = new Map<string, number>();
  let family = '';
  let display = '';
  const fam = () => {
    if (!family) {
      const cs = getComputedStyle(document.documentElement);
      family = cs.getPropertyValue('--font').trim() || 'system-ui, sans-serif';
      display = cs.getPropertyValue('--font-display').trim() || family;
    }
  };
  return {
    /** Breite von `text` in Pixeln bei Schriftgröße `px`; style z. B. '600', 'italic 400', 'display 650' */
    width(text: string, style: string, px: number): number {
      const key = `${style}|${text}`;
      let w100 = cache.get(key);
      if (w100 === undefined) {
        fam();
        const isDisplay = style.startsWith('display ');
        if (ctx) ctx.font = `${isDisplay ? style.slice(8) : style} 100px ${isDisplay ? display : family}`;
        // Ohne Canvas grob schätzen: mittlere Zeichenbreite 0,56 em
        w100 = ctx ? ctx.measureText(text).width : text.length * 56;
        cache.set(key, w100);
      }
      // Gezeichnet wird kleine Schrift bis zu 6 % breiter als gemessen (Hinting) – lieber etwas Luft einplanen
      return (w100 * px * 1.06) / 100;
    },
    /** Nach dem Laden der Webschriften stimmen die gemerkten Breiten nicht mehr */
    reset() { cache.clear(); family = ''; },
  };
}

export interface GraphViewProps {
  /** Sichtbare Knoten (nach Bereich und ausgeblendeten Arten gefiltert) */
  nodes: GraphNode[];
  /** Sichtbare Kanten, abgeleitete nur, wenn „Gleiche Namen verbinden“ an ist */
  edges: GraphEdge[];
  /** Anordnung – neue Anordnung = neu einpassen; null, solange die Fläche ihre Größe noch nicht gemeldet hat */
  layout: GraphLayout | null;
  /** Größe der Fläche (beim ersten Messen und wenn sie sich ändert) – die Seite packt die Blöcke passend dazu */
  onSize?: (w: number, h: number) => void;
  /** Bereichs-Blöcke (leer, wenn nur ein Bereich gezeigt wird) */
  groups: ViewGroup[];
  /** Farbe je Art (ID → Farbton) */
  kindColor: Map<string, string>;
  /** Suchtreffer (der Rest blasst ab) oder null */
  match: Set<string> | null;
  selected: string | null;
  target: string | null;
  /** Auswahl und ihre Nachbarn samt Linien */
  focusNodes: Set<string>;
  focusEdges: Set<string>;
  /** Weg (Knoten und Kanten) – hat Vorrang vor der Auswahl */
  path: { nodes: string[]; edges: string[] } | null;
  /** Auftrag, einen Knoten in die Mitte zu holen (n zählt hoch, damit derselbe Knoten erneut geht) */
  center: { id: string; n: number } | null;
  nodeName: (n: GraphNode) => string;
  /** Art bzw. Typ und Bereich für das Schild am Mauszeiger */
  nodeMeta: (n: GraphNode) => string;
  /** Beschriftung einer hervorgehobenen Linie ('' = keine) */
  edgeLabel: (e: GraphEdge) => string;
  onSelect: (id: string | null, shift: boolean) => void;
  onOpen: (id: string) => void;
}

/** Endpunkt einer Linie um `cut` vor dem Ziel gekürzt (damit die Pfeilspitze am Rand des Punkts sitzt) */
function cutEnd(a: Pt, b: Pt, cut: number): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const f = Math.max(0, d - cut) / d;
  return { x: a.x + dx * f, y: a.y + dy * f };
}

export function GraphView(props: GraphViewProps) {
  const { t } = useTranslation('graph');
  const { nodes, edges, layout, groups, kindColor, match, selected, target, focusNodes, focusEdges, path, center, nodeName, edgeLabel } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  /** Ebene über der Basis: Namen der Basis (kg-names) und Hervorhebung – trägt die Schriftgröße */
  const topRef = useRef<SVGGElement>(null);
  const namesRef = useRef<SVGGElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const size = useRef({ w: 0, h: 0 });
  const fitPending = useRef(true);
  const fontPx = useRef(0);
  // Immer die aktuellen Props, damit die Zeiger-Handler keine alten Werte sehen
  const live = useRef(props);
  live.current = props;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  const pos = layout?.pos ?? NO_POS;
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const radius = useMemo(() => new Map(nodes.map((n) => [n.id, nodeRadius(n.degree)])), [nodes]);
  const edgeById = useMemo(() => new Map(edges.map((e) => [e.id, e])), [edges]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;

  // ───────── Beschriftungen ─────────
  const meter = useMemo(() => textMeter(), []);
  /** Knoten nach Wichtigkeit: mehr Pfeile zuerst, dann Name, dann ID – die wichtigsten bekommen zuerst einen Platz */
  const labelNodes = useMemo<LabelNode[]>(() => nodes
    .filter((n) => pos[n.id])
    .map((n) => ({ id: n.id, x: pos[n.id].x, y: pos[n.id].y, r: nodeRadius(n.degree), name: short(nodeName(n)), degree: n.degree, board: n.board, hub: n.degree >= HUB_DEGREE }))
    .sort((a, b) => b.degree - a.degree || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.id < b.id ? -1 : 1)), [nodes, pos, nodeName]);
  const labelById = useMemo(() => new Map(labelNodes.map((l) => [l.id, l])), [labelNodes]);
  const labelNodesRef = useRef(labelNodes);
  labelNodesRef.current = labelNodes;
  const labelByIdRef = useRef(labelById);
  labelByIdRef.current = labelById;
  const hlLabelsRef = useRef<HlLabels>(NO_HL);
  /** Namen der Bereiche als Hindernisse (Bildschirm ohne Verschiebung), geschrieben von apply() */
  const titleBoxes = useRef<LabelRect[]>([]);
  /** Namen der Basis, die gerade stehen (Text-Elemente in kg-names, je Knoten-ID) */
  const nameEls = useRef(new Map<string, SVGTextElement>());
  /** Knoten-Elemente der Hervorhebung und Linien-Beschriftungen – gesammelt nach jedem Zeichnen */
  const hlEls = useRef({ nodes: new Map<string, Element>(), edges: new Map<string, Element>() });
  /** Zuletzt geschriebener Platz je Element ('' = keine Beschriftung) – geschrieben wird nur, was sich ändert */
  const written = useRef(new WeakMap<Element, string>());
  /** Zoomstufe der letzten Verteilung (-1 = neu nötig) und das ausstehende Bild */
  const pass = useRef({ k: -1, raf: 0 });

  /** Verteilt die Beschriftungen für die aktuelle Zoomstufe und schreibt sie ins DOM */
  const runLabels = useCallback(() => {
    pass.current.raf = 0;
    const k = view.current.k;
    pass.current.k = k;
    const list = labelNodesRef.current;
    const byLabel = labelByIdRef.current;
    const hl = hlLabelsRef.current;
    const fs = labelFont(k) * k;
    const fe = fs * 0.9;
    // Mit Blöcken bleibt jede Beschriftung bei ihrem Block (Pflicht-Beschriftungen nur, wenn es geht): seitlich und unten
    // darf sie etwas über den Rand ragen, aber nicht bis in den Nachbarblock (Abstand 80), oben nicht über die Kante
    const blocks = new Map<string, LabelRect>();
    for (const g of groupsRef.current) blocks.set(g.id, { x1: (g.x - BLOCK_SPILL) * k, y1: g.y * k + 2, x2: (g.x + g.w + BLOCK_SPILL) * k, y2: (g.y + g.h + BLOCK_SPILL / 2) * k });
    const toLabel = (n: LabelNode, must: boolean, weight: string, away?: LabelNode, pin?: boolean): NodeLabel => ({
      id: n.id, x: n.x * k, y: n.y * k, r: n.r * k, w: meter.width(n.name, weight, fs), fs, must, pin,
      within: blocks.get(n.board), away: away && away !== n ? { x: away.x * k, y: away.y * k } : undefined,
    });
    const labels: NodeLabel[] = [];
    const taken = new Set<string>();
    for (const m of hl.must) {
      const n = byLabel.get(m.id);
      if (!n || taken.has(m.id)) continue;
      taken.add(m.id);
      labels.push(toLabel(n, true, '600', m.away ? byLabel.get(m.away) : undefined, m.pin));
    }
    for (const id of hl.prefer) {
      const n = byLabel.get(id);
      if (!n || taken.has(id)) continue;
      taken.add(id);
      labels.push(toLabel(n, false, '600'));
    }
    // Weit draußen bewerben sich in großen Graphen nur zentrale Knoten; die winzigen Punkte der übrigen dürfen sie dann
    // überdecken (der Rand der Schrift verdeckt sie), sonst fände in einem dichten Block keiner Platz
    const all = k >= FAR_K || list.length <= SMALL_GRAPH;
    const circles: { x: number; y: number; r: number }[] = [];
    for (const n of list) {
      const cand = all || n.hub || taken.has(n.id);
      if (cand || n.r * k >= 2.5) circles.push({ x: n.x * k, y: n.y * k, r: n.r * k + 1 });
      // Hervorgehobene stehen in der Ebene darüber
      if (cand && !taken.has(n.id)) labels.push(toLabel(n, false, n.hub ? '600' : '400'));
    }
    const seg = (from: string, to: string): LabelSegment | null => {
      const a = byLabel.get(from);
      const b = byLabel.get(to);
      return a && b ? { ax: a.x * k, ay: a.y * k, bx: b.x * k, by: b.y * k } : null;
    };
    const lines: LabelSegment[] = [];
    for (const l of hl.lines) { const s = seg(l.from, l.to); if (s) lines.push(s); }
    const edgeLabels: EdgeLabel[] = [];
    for (const e of hl.edges) {
      const s = seg(e.from, e.to);
      if (s) edgeLabels.push({ id: e.id, ...s, w: meter.width(e.text, 'italic 400', fe), fs: fe });
    }
    const plan = placeLabels(labels, { circles, boxes: titleBoxes.current, lines, edges: edgeLabels });

    /** Lage eines Textes zum Platz; (ax, ay) = Ursprung (0 im Knoten der Hervorhebung, Knotenmitte in kg-names) */
    const place = (text: Element, spot: LabelSpot, r: number, ax: number, ay: number) => {
      const o = labelOffset(spot, r);
      text.setAttribute('x', String(ax + o.x));
      text.setAttribute('y', String(ay + o.y));
      text.setAttribute('dx', o.dx);
      text.setAttribute('dy', o.dy);
    };
    // Namen der Basis: nur die mit Platz stehen im DOM; Hervorgehobene beschriftet ihre eigene Ebene
    const namesEl = namesRef.current;
    const pool = nameEls.current;
    for (const [id, el] of pool) {
      if (taken.has(id) || !plan.spots.has(id)) {
        el.remove();
        pool.delete(id);
      }
    }
    if (namesEl) {
      for (const [id, spot] of plan.spots) {
        const n = byLabel.get(id);
        if (!n || taken.has(id)) continue;
        let el = pool.get(id);
        if (!el) {
          el = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          el.setAttribute('data-i', id);
          if (n.hub) el.setAttribute('class', 'hub');
          el.textContent = n.name;
          namesEl.appendChild(el);
          pool.set(id, el);
        }
        if (written.current.get(el) === spot) continue;
        written.current.set(el, spot);
        place(el, spot, n.r, n.x, n.y);
        el.setAttribute('data-lp', spot);
      }
    }
    for (const [id, g] of hlEls.current.nodes) {
      const spot = plan.spots.get(id);
      const key = spot ?? '';
      if (written.current.get(g) === key) continue;
      written.current.set(g, key);
      const text = g.lastElementChild;
      if (spot && text?.tagName === 'text') place(text, spot, byLabel.get(id)?.r ?? 0, 0, 0);
      if (spot) g.setAttribute('data-lp', spot);
      else g.removeAttribute('data-lp');
    }
    for (const [id, el] of hlEls.current.edges) {
      const p = plan.edges.get(id);
      if (!p) {
        el.removeAttribute('data-lp');
        continue;
      }
      el.setAttribute('x', (p.x / k).toFixed(1));
      el.setAttribute('y', (p.y / k).toFixed(1));
      el.setAttribute('data-lp', '');
    }
  }, [meter]);

  /** Verteilen im nächsten Bild (vor dem Zeichnen) – mehrere Anlässe im selben Bild ergeben eine Verteilung */
  const scheduleLabels = useCallback(() => {
    if (!pass.current.raf) pass.current.raf = requestAnimationFrame(runLabels);
  }, [runLabels]);
  /** Auswahl, Filter, Daten oder Blöcke geändert: auch bei gleicher Zoomstufe neu verteilen */
  const relabel = useCallback(() => {
    pass.current.k = -1;
    scheduleLabels();
  }, [scheduleLabels]);
  useEffect(() => () => cancelAnimationFrame(pass.current.raf), []);

  /** Rechte Grenze für den Namen jedes Bereichs: der nächste Block rechts daneben in Höhe des Namens (Weltkoordinaten) */
  const titleLimit = useMemo(() => groups.map((g) => {
    let lim = Infinity;
    for (const o of groups) if (o !== g && o.x > g.x && o.y < g.y + PAD_TOP && o.y + o.h > g.y) lim = Math.min(lim, o.x);
    return lim;
  }), [groups]);
  const titleLimitRef = useRef(titleLimit);
  titleLimitRef.current = titleLimit;

  /** Schreibt die Ansicht ins DOM: Verschiebung/Zoom, Schriftgröße und die Namen der Bereiche */
  const apply = useCallback(() => {
    const v = view.current;
    const world = worldRef.current;
    const svg = svgRef.current;
    if (!world || !svg) return;
    world.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`);
    const fs = labelFont(v.k);
    const layer = topRef.current;
    if (layer && fs !== fontPx.current) {
      fontPx.current = fs;
      layer.style.setProperty('--kg-fs', `${fs}px`);
    }
    // Namen der Bereiche als HTML über der Fläche: immer lesbar. Sie sitzen im freien Streifen über den Knoten (PAD_TOP),
    // werden so groß, wie er es zulässt (10–15 px), und dürfen breiter sein als ihr Block – bis kurz vor den nächsten Block.
    const labels = labelsRef.current?.children;
    const boxes: LabelRect[] = [];
    if (labels) {
      const room = PAD_TOP * v.k;
      const fsLabel = clamp((room * 0.82 - 2) / 1.35, 10, 15);
      const top = Math.max(2, (room - (fsLabel * 1.35 + 2)) / 2);
      groupsRef.current.forEach((g, i) => {
        const el = labels[i] as HTMLElement | undefined;
        if (!el) return;
        const left = g.x * v.k + Math.max(6, 18 * v.k);
        const y = g.y * v.k + top;
        const maxW = Math.max(0, (titleLimitRef.current[i] ?? Infinity) * v.k - left - 8);
        el.style.transform = `translate(${Math.round(left + v.x)}px, ${Math.round(y + v.y)}px)`;
        el.style.maxWidth = Number.isFinite(maxW) ? `${Math.floor(maxW)}px` : 'none';
        el.style.fontSize = `${fsLabel}px`;
        const hidden = maxW < 40;
        el.style.visibility = hidden ? 'hidden' : '';
        if (!hidden) boxes.push({ x1: left, y1: y, x2: left + Math.min(maxW, meter.width(g.name, 'display 650', fsLabel) + 14), y2: y + fsLabel * 1.35 + 2 });
      });
    }
    titleBoxes.current = boxes;
    if (v.k !== pass.current.k) scheduleLabels();
  }, [meter, scheduleLabels]);

  const setView = useCallback((v: View) => {
    view.current = { x: v.x, y: v.y, k: clamp(v.k, MIN_K, MAX_K) };
    apply();
  }, [apply]);

  const zoomAt = useCallback((k: number, sx: number, sy: number) => {
    const v = view.current;
    const next = clamp(k, MIN_K, MAX_K);
    setView({ k: next, x: sx - ((sx - v.x) / v.k) * next, y: sy - ((sy - v.y) / v.k) * next });
  }, [setView]);

  const zoomBy = useCallback((f: number) => {
    zoomAt(view.current.k * f, size.current.w / 2, size.current.h / 2);
  }, [zoomAt]);

  /**
   * Passt alles Sichtbare ein: füllt die Fläche bis auf einen Rand von 40 px und vergrößert kleine Graphen bis Zoom 1,8 –
   * false, solange die Fläche noch keine Größe oder Anordnung hat
   */
  const fit = useCallback((): boolean => {
    const { w, h } = size.current;
    const { layout: lay, nodes: list, groups: boxes, nodeName: name } = live.current;
    if (!w || !h || !lay) return false;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const b of boxes) {
      x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
    }
    for (const n of list) {
      const p = lay.pos[n.id];
      if (!p) continue;
      const r = nodeRadius(n.degree);
      // Ohne Blöcke ragen die Namen am Rand über die Punkte hinaus (grob: halbe Breite bei 11 px)
      const half = boxes.length ? r : Math.max(r, Math.min(name(n).length, NAME_MAX) * 3.2);
      x1 = Math.min(x1, p.x - half); y1 = Math.min(y1, p.y - r); x2 = Math.max(x2, p.x + half); y2 = Math.max(y2, p.y + r + 16);
    }
    if (!Number.isFinite(x1)) {
      setView({ x: w / 2, y: h / 2, k: 1 });
      return true;
    }
    const bw = Math.max(1, x2 - x1);
    const bh = Math.max(1, y2 - y1);
    const k = clamp(Math.min((w - 2 * FIT_PAD) / bw, (h - 2 * FIT_PAD) / bh), MIN_K, FIT_MAX_K);
    setView({ k, x: (w - bw * k) / 2 - x1 * k, y: (h - bh * k) / 2 - y1 * k });
    return true;
  }, [setView]);

  // Größe der Fläche verfolgen und der Seite melden (sie packt die Blöcke passend); die erste Messung mit Größe passt ein
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === size.current.w && h === size.current.h) return;
      size.current = { w, h };
      if (w && h) live.current.onSize?.(w, h);
      if (fitPending.current && fit()) fitPending.current = false;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // Neue Anordnung: alles einpassen
  useLayoutEffect(() => {
    if (layout) fitPending.current = !fit();
  }, [layout, fit]);

  // Zentrieren auf Auftrag (Suche, Adresse): Knoten in die Mitte, mindestens Zoom 1 – sobald es eine Anordnung gibt
  const ready = !!layout;
  useLayoutEffect(() => {
    if (!center || !ready) return;
    const p = live.current.layout?.pos[center.id];
    const { w, h } = size.current;
    if (!p || !w || !h) return;
    fitPending.current = false;
    const k = Math.max(view.current.k, 1);
    setView({ k, x: w / 2 - p.x * k, y: h / 2 - p.y * k });
  }, [center, ready, setView]);

  // Die Namen der Bereiche neu setzen und die Beschriftungen neu verteilen, wenn sich die Blöcke ändern
  useLayoutEffect(() => {
    apply();
    relabel();
  }, [groups, apply, relabel]);

  // Webschriften geladen: Breiten neu messen
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let alive = true;
    const again = () => {
      if (!alive) return;
      meter.reset();
      apply();
      relabel();
    };
    void fonts.ready.then(again);
    fonts.addEventListener('loadingdone', again);
    return () => {
      alive = false;
      fonts.removeEventListener('loadingdone', again);
    };
  }, [meter, apply, relabel]);

  // Mausrad zoomt, Touchpad verschiebt, Strg/Cmd+Rad und Pinch zoomen – wie auf dem Board. Schmal steht die Leiste unter
  // der fast fensterbreiten Fläche und die Seite scrollt: Dort scrollt das Rad die Seite weiter (wie bei eingebetteten
  // Karten), gezoomt wird mit Strg/Cmd+Rad, zwei Fingern oder den Knöpfen.
  useEffect(() => {
    const el = wrapRef.current!;
    const narrow = window.matchMedia('(max-width: 900px)');
    let mode: 'zoom' | 'pan' | null = null;
    let lastT = 0;
    const onWheel = (e: WheelEvent) => {
      if (narrow.matches && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const v = view.current;
      if (e.ctrlKey || e.metaKey) {
        zoomAt(v.k * Math.exp(-e.deltaY * (e.deltaMode ? 0.08 : 0.01)), sx, sy);
        return;
      }
      const now = performance.now();
      if (!mode || now - lastT > 180) {
        const wheel = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
        mode = wheel ? 'zoom' : 'pan';
      }
      lastT = now;
      if (mode === 'zoom') {
        const dy = e.deltaMode ? e.deltaY * 33 : e.deltaY;
        zoomAt(v.k * Math.exp(-dy * 0.0016), sx, sy);
      } else {
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, setView]);

  // ───────── Zeiger: Ziehen verschiebt, kurzer Druck wählt aus, zwei Finger zoomen ─────────
  const drag = useRef<{ pointer: number; sx: number; sy: number; vx: number; vy: number; node: string | null; moved: boolean; shift: boolean; panOnly: boolean } | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; cx: number; cy: number; view: View } | null>(null);
  const lastClick = useRef<{ id: string; t: number } | null>(null);
  const tipFor = useRef<string | null>(null);

  const hideTip = () => {
    tipFor.current = null;
    if (tipRef.current) tipRef.current.style.display = 'none';
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.target as Element;
    if (el.closest('.kg-zoom')) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    const wrap = wrapRef.current!;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()];
        pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, view: { ...view.current } };
        drag.current = null;
        wrap.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (pinch.current) return;
    const nodeEl = e.button === 0 ? el.closest('[data-i]') : null;
    drag.current = {
      pointer: e.pointerId, sx: e.clientX, sy: e.clientY, vx: view.current.x, vy: view.current.y,
      node: nodeEl?.getAttribute('data-i') ?? null, moved: false, shift: e.shiftKey, panOnly: e.button === 1,
    };
    wrap.setPointerCapture(e.pointerId);
    hideTip();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const wrap = wrapRef.current!;
    if (pinch.current && touches.current.size >= 2) {
      const [a, b] = [...touches.current.values()];
      const p0 = pinch.current;
      const r = wrap.getBoundingClientRect();
      const k = clamp((p0.view.k * Math.hypot(a.x - b.x, a.y - b.y)) / p0.d, MIN_K, MAX_K);
      const wx = (p0.cx - r.left - p0.view.x) / p0.view.k;
      const wy = (p0.cy - r.top - p0.view.y) / p0.view.k;
      setView({ k, x: (a.x + b.x) / 2 - r.left - wx * k, y: (a.y + b.y) / 2 - r.top - wy * k });
      return;
    }
    const d = drag.current;
    if (d && d.pointer === e.pointerId) {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < DRAG_PX) return;
      if (!d.moved) wrap.setAttribute('data-drag', '');
      d.moved = true;
      setView({ ...view.current, x: d.vx + dx, y: d.vy + dy });
      return;
    }
    if (e.pointerType === 'touch') return;
    // Schild am Mauszeiger: Name · Art · Bereich
    const id = (e.target as Element).closest('[data-i]')?.getAttribute('data-i') ?? null;
    const tip = tipRef.current;
    if (!tip) return;
    const n = id ? byIdRef.current.get(id) : undefined;
    if (!n) {
      if (tipFor.current) hideTip();
      return;
    }
    if (tipFor.current !== id) {
      tipFor.current = id;
      tip.textContent = `${live.current.nodeName(n)} · ${live.current.nodeMeta(n)}`;
      tip.style.display = 'block';
    }
    const r = wrap.getBoundingClientRect();
    const x = Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth - 6);
    tip.style.transform = `translate(${Math.max(6, x)}px, ${e.clientY - r.top + 16}px)`;
  };

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    touches.current.delete(e.pointerId);
    const wrap = wrapRef.current!;
    if (wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
    if (pinch.current) {
      if (touches.current.size < 2) pinch.current = null;
      drag.current = null;
      return;
    }
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    wrap.removeAttribute('data-drag');
    if (d.moved || cancelled || d.panOnly) return;
    const { onSelect, onOpen } = live.current;
    if (!d.node) {
      onSelect(null, false);
      return;
    }
    const now = performance.now();
    const shift = d.shift || e.shiftKey;
    if (!shift && lastClick.current?.id === d.node && now - lastClick.current.t < DOUBLE_MS) {
      lastClick.current = null;
      onOpen(d.node);
      return;
    }
    lastClick.current = { id: d.node, t: now };
    onSelect(d.node, shift);
  };

  // Tastatur auf der Fläche: + − 0 zoomen, Pfeile verschieben, Enter öffnet die Auswahl (Esc regelt die Seite)
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const v = view.current;
    switch (e.key) {
      case '+': case '=': zoomBy(1.25); break;
      case '-': case '_': zoomBy(0.8); break;
      case '0': fit(); break;
      case 'ArrowLeft': setView({ ...v, x: v.x + 60 }); break;
      case 'ArrowRight': setView({ ...v, x: v.x - 60 }); break;
      case 'ArrowUp': setView({ ...v, y: v.y + 60 }); break;
      case 'ArrowDown': setView({ ...v, y: v.y - 60 }); break;
      case 'Enter':
        if (!live.current.selected) return;
        live.current.onOpen(live.current.selected);
        break;
      default: return;
    }
    e.preventDefault();
  };

  // ───────── Zeichnen ─────────
  // Punkte der Basis tragen keinen Text (ihre Namen setzt runLabels in kg-names). In der Hervorhebung (cls) steht die
  // Beschriftung ohne Lage im DOM und ist ausgeblendet; runLabels setzt Platz (data-lp) und Lage.
  const renderNode = useCallback((n: GraphNode, cls?: string): ReactNode => {
    const at = pos[n.id];
    if (!at) return null;
    const r = radius.get(n.id) ?? nodeRadius(n.degree);
    const color = n.kind ? kindColor.get(n.kind) : undefined;
    return (
      <g
        key={n.id} data-i={n.id} transform={`translate(${at.x} ${at.y})`}
        className={cx('kg-node', cls, n.degree >= HUB_DEGREE && 'hub', n.type === 'frame' && 'frame', n.check === 'unverifiedAi' && 'ai', !color && 'nokind')}
      >
        {n.check === 'unverifiedAi' && <circle className="kg-ring" r={r + 3} />}
        {cls && /\b(sel|target)\b/.test(cls) && <circle className="kg-sel" r={r + 5} />}
        <circle r={r} style={color ? { fill: ink(color) } : undefined} />
        {cls && <text>{short(nodeName(n))}</text>}
      </g>
    );
  }, [pos, radius, kindColor, nodeName]);

  const renderEdge = useCallback((e: GraphEdge, cls?: string, marker = 'kg-arrow'): ReactNode => {
    const a = pos[e.from];
    const b = pos[e.to];
    if (!a || !b) return null;
    const end = e.arrow ? cutEnd(a, b, (radius.get(e.to) ?? 6) + 2) : b;
    return (
      <line
        key={e.id} x1={a.x} y1={a.y} x2={end.x} y2={end.y}
        className={cx(cls, e.derived ? 'derived' : e.dashed && 'dash')}
        markerEnd={e.arrow ? `url(#${marker})` : undefined}
      />
    );
  }, [pos, radius]);

  // Basis-Ebene: nur bei neuer Anordnung oder geänderten Filtern
  const base = useMemo(() => ({
    edges: edges.map((e) => renderEdge(e)),
    nodes: nodes.map((n) => renderNode(n)),
  }), [edges, nodes, renderEdge, renderNode]);

  // Neue Basis im DOM: Lage oder Namen können sich geändert haben – alle Namen neu setzen
  useLayoutEffect(() => {
    for (const el of nameEls.current.values()) el.remove();
    nameEls.current.clear();
    relabel();
  }, [base, relabel]);

  const blocks = useMemo(() => groups.map((g) => (
    <rect key={g.id} className="kg-group" x={g.x} y={g.y} width={g.w} height={g.h} rx={18} style={{ fill: pastel(g.color), stroke: pastel(g.color) }} />
  )), [groups]);

  // Hervorhebung: Weg oder Auswahl mit Nachbarn, dazu Suchtreffer – über der Basis. Ihre Beschriftungen haben Vorrang:
  // Auswahl und Ziel stehen immer (pin), Weg, Nachbarn (weg vom ausgewählten Knoten) und Suchtreffer bis MATCH_MUST
  // kommen vor allen anderen dran, mehr Treffer werden bevorzugt. Ganz weit draußen, wo Nachbarn aufeinander liegen,
  // entfällt lieber ein Name, als dass zwei sich überdecken.
  const hlInfo = useMemo(() => {
    const nodeCls = new Map<string, string>();
    const edgeCls = new Map<string, string>();
    const must: HlLabels['must'] = [];
    if (selected) must.push({ id: selected, pin: true });
    if (target) must.push({ id: target, pin: true });
    if (path) {
      for (const id of path.nodes) { nodeCls.set(id, 'on'); must.push({ id }); }
      for (const id of path.edges) edgeCls.set(id, 'path');
    } else if (selected) {
      for (const id of focusNodes) { nodeCls.set(id, 'on'); must.push({ id, away: selected }); }
      for (const id of focusEdges) edgeCls.set(id, 'on');
    }
    if (selected && nodeCls.has(selected)) nodeCls.set(selected, 'on sel');
    if (target && nodeCls.has(target)) nodeCls.set(target, 'on target');
    const hits: GraphNode[] = [];
    if (match) for (const id of match) {
      const n = byId.get(id);
      if (n && !nodeCls.has(id)) { nodeCls.set(id, 'match'); hits.push(n); }
    }
    hits.sort((a, b) => b.degree - a.degree || (a.id < b.id ? -1 : 1));
    const prefer: string[] = [];
    for (const n of hits) {
      if (hits.length <= MATCH_MUST) must.push({ id: n.id, pin: hits.length === 1 });
      else prefer.push(n.id);
    }
    const labelEdges: HlLabels['edges'] = [];
    const lines: HlLabels['lines'] = [];
    for (const id of edgeCls.keys()) {
      const e = edgeById.get(id);
      if (!e) continue;
      lines.push({ from: e.from, to: e.to });
      const text = !e.derived && labelEdges.length < EDGE_LABELS_MAX ? edgeLabel(e) : '';
      if (text) labelEdges.push({ id, from: e.from, to: e.to, text: short(text, 24) });
    }
    return { nodeCls, edgeCls, labels: { must: must.filter((m) => nodeCls.has(m.id)), prefer, edges: labelEdges, lines } };
  }, [path, selected, target, focusNodes, focusEdges, match, byId, edgeById, edgeLabel]);
  hlLabelsRef.current = hlInfo.labels;

  const hl = useMemo(() => {
    const { nodeCls, edgeCls, labels } = hlInfo;
    if (!nodeCls.size && !edgeCls.size) return null;
    const text = new Map(labels.edges.map((e) => [e.id, e.text]));
    const lines: ReactNode[] = [];
    const edgeTexts: ReactNode[] = [];
    for (const [id, cls] of edgeCls) {
      const e = edgeById.get(id);
      if (!e) continue;
      lines.push(renderEdge(e, cls, cls === 'path' ? 'kg-arrow-path' : 'kg-arrow-hl'));
      const label = text.get(id);
      if (label) edgeTexts.push(<text key={`l:${id}`} className="kg-elabel" data-e={id} dy={EDGE_LABEL_DY}>{label}</text>);
    }
    const marks: ReactNode[] = [];
    for (const [id, cls] of nodeCls) {
      const n = byId.get(id);
      if (n) marks.push(renderNode(n, cls));
    }
    return <>{lines}{edgeTexts}{marks}</>;
  }, [hlInfo, edgeById, byId, renderEdge, renderNode]);

  // Neue Hervorhebung im DOM: Elemente merken, Beschriftungen neu verteilen
  useLayoutEffect(() => {
    const nodesEl = new Map<string, Element>();
    const edgesEl = new Map<string, Element>();
    const svg = svgRef.current;
    svg?.querySelectorAll('.kg-hl .kg-node').forEach((g) => nodesEl.set(g.getAttribute('data-i') ?? '', g));
    svg?.querySelectorAll('.kg-hl .kg-elabel').forEach((el) => edgesEl.set(el.getAttribute('data-e') ?? '', el));
    hlEls.current = { nodes: nodesEl, edges: edgesEl };
    relabel();
  }, [hl, relabel]);

  const realEdges = useMemo(() => edges.filter((e) => !e.derived).length, [edges]);

  return (
    <div
      ref={wrapRef} className="kg-view" tabIndex={0} aria-describedby="kg-help"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => endPointer(e, false)} onPointerCancel={(e) => endPointer(e, true)}
      onPointerLeave={(e) => { if (e.pointerType !== 'touch' && !drag.current) hideTip(); }}
      onKeyDown={onKeyDown}
    >
      <svg ref={svgRef} className={cx('kg-svg', !!hl && 'kg-dim')} role="img" aria-label={t('aria.graph', { nodes: fmtNumber(nodes.length), edges: fmtNumber(realEdges) })}>
        <defs>
          <marker id="kg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto">
            <path className="kg-tip-base" d="M0,1 L10,5 L0,9 z" />
          </marker>
          <marker id="kg-arrow-hl" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto">
            <path className="kg-tip-hl" d="M0,1 L10,5 L0,9 z" />
          </marker>
          <marker id="kg-arrow-path" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto">
            <path className="kg-tip-path" d="M0,1 L10,5 L0,9 z" />
          </marker>
        </defs>
        <g ref={worldRef}>
          <g className="kg-groups">{blocks}</g>
          <g className="kg-base">
            <g className="kg-edges">{base.edges}</g>
            <g className="kg-nodes">{base.nodes}</g>
          </g>
          <g ref={topRef}>
            <g ref={namesRef} className="kg-names" />
            {hl && <g className="kg-hl">{hl}</g>}
          </g>
        </g>
      </svg>
      <div ref={labelsRef} className="kg-glabels" aria-hidden="true">
        {groups.map((g) => <span key={g.id}>{g.name}</span>)}
      </div>
      <div ref={tipRef} className="kg-tip" aria-hidden="true" />
      <div className="kg-zoom" role="group" aria-label={t('zoom.label')}>
        <button type="button" className="tool-btn" onClick={() => zoomBy(1.25)} aria-label={t('zoom.in')} title={t('zoom.in')}><Plus size={16} /></button>
        <button type="button" className="tool-btn" onClick={() => zoomBy(0.8)} aria-label={t('zoom.out')} title={t('zoom.out')}><Minus size={16} /></button>
        <button type="button" className="tool-btn" onClick={() => fit()} aria-label={t('zoom.fit')} title={t('zoom.fit')}><Maximize size={15} /></button>
      </div>
    </div>
  );
}
