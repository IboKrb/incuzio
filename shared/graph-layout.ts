// Anordnung des Wissensgraphen – deterministisch, ohne Math.random, rein rechnend (läuft in der App im Haupt-Thread).
// Je Gruppe (Bereich): zusammenhängende Inseln per Fruchterman-Reingold mit Raster-Abstoßung, große Inseln zuerst im
// Regal gepackt, einzelne Knoten als Raster darunter. Die Gruppen werden als beschriftete Blöcke in ihrer Reihenfolge
// (wie in der Seitenleiste) im Regal gepackt. Gleiche Eingabe → gleiches Bild. Werte auf 0,1 gerundet.
// Gemessen (Prototyp, Node): 1 160 Knoten ≈ 80 ms, eine Insel mit 2 000 Knoten ≈ 320 ms, 4 800 Knoten ≈ 260 ms.
// Zwei Stufen: layoutParts ordnet jede Gruppe für sich an (teuer), arrangeBlocks packt die Blöcke (billig). So kann die
// Fläche die Blöcke dem Seitenverhältnis des Fensters anpassen (bestRowWidth), ohne die Gruppen neu zu rechnen.
// Dazu placeLabels: wohin die Beschriftungen der Punkte und Linien passen, ohne sich zu überdecken.

export interface GNode { id: string; r?: number; group?: string }
export interface GEdge { from: string; to: string }
/** Kasten einer Gruppe in Weltkoordinaten (oben ist Platz für den Namen) */
export interface GBox { id: string; x: number; y: number; w: number; h: number }
export interface GraphLayout {
  pos: Record<string, { x: number; y: number }>;
  /** Kästen der Gruppen (ohne die Gruppe '' der Knoten ohne group) */
  groups: GBox[];
  width: number;
  height: number;
  /** Zahl der Inseln mit mindestens 2 Knoten */
  islands: number;
}
/** Block einer Gruppe vor dem Packen: Knoten-Indizes, Innenabstand und Größe samt Innenabstand */
export interface LayoutBlock { id: string; list: number[]; boxed: boolean; padX: number; padTop: number; w: number; h: number }
/** Zwischenstand: jede Gruppe angeordnet (x/y je Knoten-Index relativ zum Inhalt ihres Blocks), Blöcke noch nicht gepackt */
export interface LayoutParts { ids: string[]; x: Float64Array; y: Float64Array; blocks: LayoutBlock[]; islands: number }

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Innenabstand eines Gruppen-Kastens, oben mit Platz für den Namen */
const PAD = 24;
/** Platz über den Knoten eines Kastens – die Fläche setzt dort den Namen der Gruppe hinein */
export const PAD_TOP = 44;
/** Abstand zwischen den Gruppen-Blöcken */
const GROUP_GAP = 80;
const round = (v: number) => Math.round(v * 10) / 10;

/**
 * Ordnet den Graphen an. Mit `aspect` (Breite : Höhe der Fläche) werden die Blöcke so umbrochen, dass sie sie möglichst
 * groß füllen; ohne bleibt die feste Zeilenbreite (mindestens 1 200).
 */
export function layoutGraph(nodes: GNode[], edges: GEdge[], opt: { edgeLength?: number; gap?: number; aspect?: number } = {}): GraphLayout {
  const parts = layoutParts(nodes, edges, opt);
  return arrangeBlocks(parts, opt.aspect ? bestRowWidth(parts, opt.aspect) : undefined);
}

/** Erste Stufe: jede Gruppe für sich anordnen (Inseln, Kräfte, Raster der Einzelknoten) – der teure Teil */
export function layoutParts(nodes: GNode[], edges: GEdge[], opt: { edgeLength?: number; gap?: number } = {}): LayoutParts {
  const L = opt.edgeLength ?? 70;
  const gap = opt.gap ?? 60;
  const n = nodes.length;
  const index = new Map<string, number>();
  nodes.forEach((nd, i) => { if (!index.has(nd.id)) index.set(nd.id, i); });
  const r = nodes.map((nd) => (typeof nd.r === 'number' && Number.isFinite(nd.r) && nd.r > 0 ? nd.r : 6));
  const groupOf = nodes.map((nd) => nd.group ?? '');

  // Gruppen in Reihenfolge des ersten Auftretens
  const groupIds: string[] = [];
  const members = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (index.get(nodes[i].id) !== i) continue; // doppelte IDs: nur der erste zählt
    const g = groupOf[i];
    let list = members.get(g);
    if (!list) { members.set(g, (list = [])); groupIds.push(g); }
    list.push(i);
  }

  // Kanten: unbekannte Enden, Schleifen, doppelte und solche zwischen verschiedenen Gruppen verwerfen
  const pairs: [number, number][] = [];
  const seen = new Set<number>();
  for (const e of edges) {
    const a = index.get(e.from);
    const b = index.get(e.to);
    if (a === undefined || b === undefined || a === b || groupOf[a] !== groupOf[b]) continue;
    const key = a < b ? a * n + b : b * n + a;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push([a, b]);
  }
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of pairs) { adj[a].push(b); adj[b].push(a); }

  // Inseln (Union-Find); ihre Kanten je Wurzel gesammelt
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  for (const [a, b] of pairs) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  }
  const pairsOf = new Map<number, [number, number][]>();
  for (const p of pairs) {
    const root = find(p[0]);
    const list = pairsOf.get(root);
    if (list) list.push(p);
    else pairsOf.set(root, [p]);
  }

  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  let islandCount = 0;

  /** Ordnet eine Insel an (Startlage auf der Sonnenblumen-Spirale, dann Kräfte); danach liegt ihr Hüllrechteck bei (0, 0). */
  function placeIsland(list: number[], local: [number, number][]): { w: number; h: number } {
    let start = list[0];
    for (const i of list) if (adj[i].length > adj[start].length) start = i;
    const order = [start];
    const inOrder = new Set(order);
    for (let k = 0; k < order.length; k++) for (const j of adj[order[k]]) if (!inOrder.has(j)) { inOrder.add(j); order.push(j); }
    order.forEach((i, k) => {
      const rad = L * 0.6 * Math.sqrt(k);
      x[i] = rad * Math.cos(k * GOLDEN);
      y[i] = rad * Math.sin(k * GOLDEN);
    });
    const m = list.length;
    const iters = m < 50 ? 220 : m < 400 ? 160 : m < 1000 ? 110 : 80;
    let temp = L * Math.sqrt(m) * 0.25;
    const cool = temp / iters;
    const cell = 2 * L;
    const grid = new Map<number, number[]>();
    for (let it = 0; it < iters; it++) {
      for (const i of list) { dx[i] = 0; dy[i] = 0; }
      // Abstoßung nur in der Nachbarschaft (Raster) – O(n) statt O(n²)
      grid.clear();
      for (const i of list) {
        const key = (Math.floor(x[i] / cell) + 32768) * 65536 + (Math.floor(y[i] / cell) + 32768);
        const cellList = grid.get(key);
        if (cellList) cellList.push(i);
        else grid.set(key, [i]);
      }
      for (const i of list) {
        const gx = Math.floor(x[i] / cell);
        const gy = Math.floor(y[i] / cell);
        for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
          const near = grid.get((gx + ox + 32768) * 65536 + (gy + oy + 32768));
          if (!near) continue;
          for (const j of near) {
            if (j <= i) continue;
            let ddx = x[i] - x[j];
            let ddy = y[i] - y[j];
            let d2 = ddx * ddx + ddy * ddy;
            if (d2 < 0.01) {
              // Genau übereinander: fest vorgegebene kleine Verschiebung statt Zufall
              ddx = ((i * 7919) % 13) - 6 + 0.5;
              ddy = ((j * 104729) % 11) - 5 + 0.5;
              d2 = ddx * ddx + ddy * ddy;
            }
            if (d2 > cell * cell) continue;
            const f = (L * L) / d2;
            dx[i] += ddx * f; dy[i] += ddy * f; dx[j] -= ddx * f; dy[j] -= ddy * f;
          }
        }
      }
      // Anziehung entlang der Kanten
      for (const [a, b] of local) {
        const ddx = x[a] - x[b];
        const ddy = y[a] - y[b];
        const d = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01;
        const f = d / L;
        dx[a] -= ddx * f; dy[a] -= ddy * f; dx[b] += ddx * f; dy[b] += ddy * f;
      }
      for (const i of list) {
        const len = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]);
        if (len > 0) { const s = Math.min(len, temp) / len; x[i] += dx[i] * s; y[i] += dy[i] * s; }
      }
      temp = Math.max(temp - cool, 0.5);
    }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const i of list) {
      x1 = Math.min(x1, x[i] - r[i]); y1 = Math.min(y1, y[i] - r[i]);
      x2 = Math.max(x2, x[i] + r[i]); y2 = Math.max(y2, y[i] + r[i]);
    }
    for (const i of list) { x[i] -= x1; y[i] -= y1; }
    return { w: x2 - x1, h: y2 - y1 };
  }

  /** Ordnet eine Gruppe an; danach liegt das Hüllrechteck ihrer Knoten (mit Radius) bei (0, 0). */
  function placeGroup(list: number[]): { w: number; h: number } {
    const comps = new Map<number, number[]>();
    for (const i of list) {
      const root = find(i);
      const c = comps.get(root);
      if (c) c.push(i);
      else comps.set(root, [i]);
    }
    const islandsHere: { members: number[]; w: number; h: number; first: number }[] = [];
    const singles: number[] = [];
    for (const [root, comp] of comps) {
      if (comp.length === 1) { singles.push(comp[0]); continue; }
      islandCount++;
      islandsHere.push({ members: comp, ...placeIsland(comp, pairsOf.get(root) ?? []), first: comp[0] });
    }
    // Inseln packen: groß zuerst, Reihe für Reihe (Regal)
    islandsHere.sort((a, b) => b.members.length - a.members.length || a.first - b.first);
    const area = islandsHere.reduce((s, c) => s + (c.w + gap) * (c.h + gap), 0) + singles.length * (4 * L) * L;
    const rowW = Math.max(400, Math.sqrt(area) * 1.3);
    let cx = 0, cy = 0, rowH = 0, width = 0;
    for (const c of islandsHere) {
      if (cx > 0 && cx + c.w > rowW) { cx = 0; cy += rowH + gap; rowH = 0; }
      for (const i of c.members) { x[i] += cx; y[i] += cy; }
      cx += c.w + gap;
      rowH = Math.max(rowH, c.h);
      width = Math.max(width, cx - gap);
    }
    // Einzelne Knoten (ohne Verbindung) als Raster darunter, in Eingabe-Reihenfolge
    if (singles.length) {
      cy += islandsHere.length ? rowH + gap * 1.5 : 0;
      const step = Math.max(L * 0.9, 2 * singles.reduce((m, i) => Math.max(m, r[i]), 0) + 12);
      const cols = Math.max(1, Math.floor(Math.max(rowW, width) / step));
      singles.sort((a, b) => a - b).forEach((i, k) => {
        x[i] = (k % cols) * step + step / 2;
        y[i] = cy + Math.floor(k / cols) * step + step / 2;
      });
    }
    // Hüllrechteck (mit Radius) nach (0, 0)
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const i of list) {
      x1 = Math.min(x1, x[i] - r[i]); y1 = Math.min(y1, y[i] - r[i]);
      x2 = Math.max(x2, x[i] + r[i]); y2 = Math.max(y2, y[i] + r[i]);
    }
    for (const i of list) { x[i] -= x1; y[i] -= y1; }
    return { w: x2 - x1, h: y2 - y1 };
  }

  // Jede Gruppe für sich, dann als Block mit Innenabstand (die Gruppe '' ohne Kasten und ohne Abstand)
  const blocks = groupIds.map((id): LayoutBlock => {
    const list = members.get(id)!;
    const size = placeGroup(list);
    const boxed = id !== '';
    const padX = boxed ? PAD : 0;
    const padTop = boxed ? PAD_TOP : 0;
    const padBottom = boxed ? PAD : 0;
    return { id, list, boxed, padX, padTop, w: size.w + 2 * padX, h: size.h + padTop + padBottom };
  });
  return { ids: nodes.map((nd) => nd.id), x, y, blocks, islands: islandCount };
}

/** Feste Zeilenbreite des Regals, wenn das Seitenverhältnis der Fläche nicht bekannt ist */
function defaultRowWidth(blocks: LayoutBlock[]): number {
  const total = blocks.reduce((s, b) => s + (b.w + GROUP_GAP) * (b.h + GROUP_GAP), 0);
  return Math.max(1200, Math.sqrt(total) * 1.4);
}

/** Regal: Blöcke in ihrer Reihenfolge Zeile für Zeile, umbrochen bei rowW. Liefert je Block die Ecke und die Gesamtgröße. */
function shelf(blocks: LayoutBlock[], rowW: number) {
  let cx = 0, cy = 0, rowH = 0, width = 0, height = 0;
  const at: { x: number; y: number }[] = [];
  for (const b of blocks) {
    if (cx > 0 && cx + b.w > rowW) { cx = 0; cy += rowH + GROUP_GAP; rowH = 0; }
    at.push({ x: cx, y: cy });
    width = Math.max(width, cx + b.w);
    height = Math.max(height, cy + b.h);
    cx += b.w + GROUP_GAP;
    rowH = Math.max(rowH, b.h);
  }
  return { at, width, height };
}

/** Zweite Stufe: Blöcke im Regal packen – in Gruppen-Reihenfolge, nicht nach Größe. Verändert `parts` nicht. */
export function arrangeBlocks(parts: LayoutParts, rowWidth?: number): GraphLayout {
  const { blocks, ids, x, y } = parts;
  const { at, width, height } = shelf(blocks, rowWidth ?? defaultRowWidth(blocks));
  const groups: GBox[] = [];
  const pos: Record<string, { x: number; y: number }> = {};
  blocks.forEach((b, k) => {
    const { x: cx, y: cy } = at[k];
    if (b.boxed) groups.push({ id: b.id, x: round(cx), y: round(cy), w: round(b.w), h: round(b.h) });
    for (const i of b.list) pos[ids[i]] = { x: round(x[i] + (cx + b.padX)), y: round(y[i] + (cy + b.padTop)) };
  });
  return { pos, groups, width: round(width), height: round(height), islands: parts.islands };
}

/**
 * Zeilenbreite, bei der die gepackten Blöcke eine Fläche mit dem Seitenverhältnis `aspect` (Breite : Höhe) am größten
 * füllen. Geprüft werden die Breiten aller zusammenhängenden Blockfolgen; bei Gleichstand gewinnt die breitere (weniger
 * Zeilen). Dieselbe Breite für einen ganzen Bereich von Seitenverhältnissen – die Fläche ordnet also nur dann neu an,
 * wenn sich der Umbruch wirklich ändert.
 */
export function bestRowWidth(parts: LayoutParts, aspect: number): number {
  const { blocks } = parts;
  if (blocks.length < 2 || !(aspect > 0) || !Number.isFinite(aspect)) return defaultRowWidth(blocks);
  const widest = blocks.reduce((m, b) => Math.max(m, b.w), 0);
  const cands = new Set<number>();
  const n = blocks.length;
  for (let i = 0; i < n; i++) {
    let s = -GROUP_GAP;
    for (let j = i; j < n; j++) {
      s += blocks[j].w + GROUP_GAP;
      // +0,5: Rundung beim Aufsummieren darf keinen ungewollten Umbruch auslösen
      if (s >= widest - 0.01) cands.add(round(s) + 0.5);
      if (n > 150 && i > 0) break; // sehr viele Bereiche: nur die Folgen ab dem ersten Block
    }
  }
  let best = defaultRowWidth(blocks);
  let bestScore = -1;
  for (const rowW of [...cands].sort((a, b) => b - a)) {
    const { width, height } = shelf(blocks, rowW);
    const score = Math.min(aspect / Math.max(1, width), 1 / Math.max(1, height));
    if (score > bestScore * (1 + 1e-9)) { bestScore = score; best = rowW; }
  }
  return best;
}

// ───────── Beschriftungen ohne Überdeckung ─────────
// Alles in Bildschirm-Pixeln ohne Verschiebung (Weltkoordinate · Zoom): Verschieben ändert die Abstände nicht, das
// Ergebnis gilt also, bis sich Zoom, Auswahl, Filter oder Daten ändern. Raster (Spatial Hash) statt Paarvergleich.

/** Platz einer Beschriftung am Punkt: unten, rechts, links, oben */
export type LabelSpot = 'b' | 'r' | 'l' | 't';
export interface LabelRect { x1: number; y1: number; x2: number; y2: number }
export interface NodeLabel {
  id: string;
  /** Mittelpunkt und Radius des Punkts */
  x: number; y: number; r: number;
  /** Breite des Textes und Schriftgröße */
  w: number; fs: number;
  /** Vorrang (Auswahl, Nachbarn, Weg, Treffer): vor allen anderen und notfalls außerhalb des eigenen Blocks */
  must?: boolean;
  /** Mit `must`: auch ohne freien Platz beschriften – dort, wo am wenigsten überdeckt wird (der ausgewählte Knoten) */
  pin?: boolean;
  /** Eigener Block: andere Beschriftungen bleiben darin, Pflicht-Beschriftungen bevorzugt */
  within?: LabelRect;
  /** Bevorzugt auf der Seite, die von diesem Punkt weg zeigt (Nachbarn: weg vom ausgewählten Knoten) */
  away?: { x: number; y: number };
}
export interface EdgeLabel { id: string; ax: number; ay: number; bx: number; by: number; w: number; fs: number }
export interface LabelSegment { ax: number; ay: number; bx: number; by: number }
export interface LabelPlan {
  spots: Map<string, LabelSpot>;
  /** Mittelpunkt der Linien-Beschriftungen, die Platz gefunden haben */
  edges: Map<string, { x: number; y: number }>;
}

/**
 * Kasten des Textes an einem Platz – passend zu den Abständen in labelOffset (em = Schriftgröße). Jeder Kasten ist je
 * Seite gut halb so viel größer als der Rand (Halo, 0,15 em je Seite): Zwei Kästen ohne Überschneidung halten also
 * mindestens 0,16 em Abstand – kein Halo deckt die Schrift eines anderen Namens ab.
 */
export function labelRect(l: Pick<NodeLabel, 'x' | 'y' | 'r' | 'w' | 'fs'>, spot: LabelSpot): LabelRect {
  const { x, y, r, w, fs } = l;
  const hx = fs * 0.08;
  const hy = fs * 0.08;
  switch (spot) {
    case 'b': return { x1: x - w / 2 - hx, x2: x + w / 2 + hx, y1: y + r + 0.25 * fs - hy, y2: y + r + 1.27 * fs + hy };
    case 't': return { x1: x - w / 2 - hx, x2: x + w / 2 + hx, y1: y - r - 1.22 * fs - hy, y2: y - r - 0.2 * fs + hy };
    case 'r': return { x1: x + r + 0.3 * fs - hx, x2: x + r + 0.3 * fs + w + hx, y1: y - 0.46 * fs - hy, y2: y + 0.56 * fs + hy };
    default: return { x1: x - r - 0.3 * fs - w - hx, x2: x - r - 0.3 * fs + hx, y1: y - 0.46 * fs - hy, y2: y + 0.56 * fs + hy };
  }
}

/** Lage des Textes zum Punkt (Radius r): x/y in Einheiten des Punkts, dx/dy in em; Ausrichtung macht die Fläche per CSS */
export function labelOffset(spot: LabelSpot, r: number): { x: number; y: number; dx: string; dy: string } {
  switch (spot) {
    case 'b': return { x: 0, y: r, dx: '0', dy: '1.05em' };
    case 't': return { x: 0, y: -r, dx: '0', dy: '-0.42em' };
    case 'r': return { x: r, y: 0, dx: '0.3em', dy: '0.34em' };
    default: return { x: -r, y: 0, dx: '-0.3em', dy: '0.34em' };
  }
}
/** Grundlinie einer Linien-Beschriftung unter ihrem Mittelpunkt (em) – dazu passt der Kasten in placeLabels */
export const EDGE_LABEL_DY = '0.32em';

const CELL = 64;
const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
const hit = (a: LabelRect, b: LabelRect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const area = (a: LabelRect, b: LabelRect) =>
  Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
const inside = (a: LabelRect, box: LabelRect) => a.x1 >= box.x1 && a.x2 <= box.x2 && a.y1 >= box.y1 && a.y2 <= box.y2;

/** Schneidet die Strecke den Kasten? (Liang–Barsky) */
function segHits(s: LabelSegment, b: LabelRect): boolean {
  let t0 = 0, t1 = 1;
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  return clip(-dx, s.ax - b.x1) && clip(dx, b.x2 - s.ax) && clip(-dy, s.ay - b.y1) && clip(dy, b.y2 - s.ay) && t0 <= t1;
}

/** Raster mit Kästen: „überdeckt etwas?“ in O(Kästen in der Nähe); Kästen lassen sich entfernen (zum Umsetzen) */
class RectGrid {
  private cells = new Map<number, number[]>();
  private rects: LabelRect[] = [];
  private dead = new Set<number>();
  /** Fügt einen Kasten hinzu und liefert seine Nummer */
  add(r: LabelRect): number {
    const i = this.rects.push(r) - 1;
    const x1 = Math.floor(r.x1 / CELL), x2 = Math.floor(r.x2 / CELL), y1 = Math.floor(r.y1 / CELL), y2 = Math.floor(r.y2 / CELL);
    for (let cx = x1; cx <= x2; cx++) for (let cy = y1; cy <= y2; cy++) {
      const key = cellKey(cx, cy);
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    }
    return i;
  }
  remove(i: number) { this.dead.add(i); }
  restore(i: number) { this.dead.delete(i); }
  /** Ruft fn für jeden Kasten, den r schneidet; fn liefert true = aufhören */
  private each(r: LabelRect, fn: (i: number, o: LabelRect) => boolean | void) {
    const x1 = Math.floor(r.x1 / CELL), x2 = Math.floor(r.x2 / CELL), y1 = Math.floor(r.y1 / CELL), y2 = Math.floor(r.y2 / CELL);
    const seen = x2 > x1 || y2 > y1 ? new Set<number>() : null;
    for (let cx = x1; cx <= x2; cx++) for (let cy = y1; cy <= y2; cy++) {
      const list = this.cells.get(cellKey(cx, cy));
      if (!list) continue;
      for (const i of list) {
        if (seen) { if (seen.has(i)) continue; seen.add(i); }
        if (this.dead.has(i)) continue;
        const o = this.rects[i];
        if (hit(r, o) && fn(i, o)) return;
      }
    }
  }
  /** Überdeckte Fläche (stop: beim ersten Treffer aufhören und 1 liefern) */
  covered(r: LabelRect, stop: boolean): number {
    let sum = 0;
    this.each(r, (_, o) => {
      if (stop) { sum = 1; return true; }
      sum += area(r, o);
    });
    return sum;
  }
  /** Nummern der Kästen, die r schneidet (höchstens max + 1) */
  hits(r: LabelRect, max: number): number[] {
    const out: number[] = [];
    this.each(r, (i) => out.push(i) > max);
    return out;
  }
}

/** Reihenfolge der Plätze: unten, rechts, links, oben – oder zuerst die Seite, die vom Punkt `away` weg zeigt */
function spotOrder(l: NodeLabel): LabelSpot[] {
  if (!l.away) return ['b', 'r', 'l', 't'];
  const dx = l.x - l.away.x;
  const dy = l.y - l.away.y;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return ['b', 'r', 'l', 't'];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? ['r', dy >= 0 ? 'b' : 't', dy >= 0 ? 't' : 'b', 'l'] : ['l', dy >= 0 ? 'b' : 't', dy >= 0 ? 't' : 'b', 'r'];
  return dy > 0 ? ['b', dx >= 0 ? 'r' : 'l', dx >= 0 ? 'l' : 'r', 't'] : ['t', dx >= 0 ? 'r' : 'l', dx >= 0 ? 'l' : 'r', 'b'];
}

/**
 * Verteilt Beschriftungen ohne Überdeckung. Reihenfolge: zuerst die Pflicht-Beschriftungen (`must`, in der gegebenen
 * Reihenfolge), dann die Linien-Beschriftungen, dann alle übrigen in der gegebenen Reihenfolge (die wichtigsten zuerst).
 * Hindernisse: alle Punkte (`circles`), feste Kästen (Namen der Bereiche) und schon gesetzte Beschriftungen; Pflicht-
 * und Linien-Beschriftungen meiden außerdem die hervorgehobenen Linien (`lines`). Eine übrige Beschriftung ohne Platz
 * bekommt einen zweiten Versuch (eine andere rückt zur Seite, siehe repair), sonst entfällt sie. Eine feste (`must` und
 * `pin`) kommt notfalls an den Platz mit der geringsten Überdeckung.
 */
export function placeLabels(
  labels: NodeLabel[],
  opt: { circles: { x: number; y: number; r: number }[]; boxes?: LabelRect[]; lines?: LabelSegment[]; edges?: EdgeLabel[] },
): LabelPlan {
  const grid = new RectGrid();
  for (const c of opt.circles) grid.add({ x1: c.x - c.r, y1: c.y - c.r, x2: c.x + c.r, y2: c.y + c.r });
  for (const b of opt.boxes ?? []) grid.add(b);
  const lines = opt.lines ?? [];
  const onLine = (r: LabelRect) => lines.some((s) => segHits(s, r));
  const spots = new Map<string, LabelSpot>();
  const edges = new Map<string, { x: number; y: number }>();
  /** Gesetzte übrige Beschriftungen je Kasten-Nummer – nur sie dürfen später zur Seite rücken */
  const movable = new Map<number, NodeLabel>();
  const dropped: NodeLabel[] = [];

  const placeNode = (l: NodeLabel) => {
    const order = spotOrder(l);
    const rects = order.map((s) => labelRect(l, s));
    const free = rects.map((r) => grid.covered(r, true) === 0);
    const inBox = (i: number) => !l.within || inside(rects[i], l.within);
    // Stufen: frei im eigenen Block und abseits der Linien → frei im Block → frei abseits der Linien → frei
    const levels: ((i: number) => boolean)[] = l.must
      ? [(i) => free[i] && inBox(i) && !onLine(rects[i]), (i) => free[i] && inBox(i), (i) => free[i] && !onLine(rects[i]), (i) => free[i]]
      : [(i) => free[i] && inBox(i)];
    let pick = -1;
    for (const ok of levels) {
      pick = order.findIndex((_, i) => ok(i));
      if (pick >= 0) break;
    }
    if (pick < 0 && l.must && l.pin) {
      let least = Infinity;
      rects.forEach((r, i) => {
        const c = grid.covered(r, false);
        if (c < least) { least = c; pick = i; }
      });
    }
    if (pick < 0) {
      if (!l.must) dropped.push(l);
      return;
    }
    spots.set(l.id, order[pick]);
    const i = grid.add(rects[pick]);
    if (!l.must) movable.set(i, l);
  };

  /**
   * Zweiter Versuch für eine übrige Beschriftung ohne Platz: Steht an einem ihrer Plätze genau eine andere übrige
   * Beschriftung im Weg, die selbst einen anderen freien Platz hat, rückt diese dorthin. Ein Schritt, keine Kette.
   */
  const repair = (l: NodeLabel) => {
    const order = spotOrder(l);
    for (const spot of order) {
      const want = labelRect(l, spot);
      if (l.within && !inside(want, l.within)) continue;
      const hits = grid.hits(want, 1);
      if (hits.length !== 1) continue;
      const other = movable.get(hits[0]);
      if (!other) continue;
      grid.remove(hits[0]);
      const was = spots.get(other.id);
      const alt = spotOrder(other).find((s) => {
        if (s === was) return false;
        const r = labelRect(other, s);
        return (!other.within || inside(r, other.within)) && !hit(r, want) && grid.covered(r, true) === 0;
      });
      if (!alt) {
        grid.restore(hits[0]);
        continue;
      }
      movable.delete(hits[0]);
      movable.set(grid.add(labelRect(other, alt)), other);
      spots.set(other.id, alt);
      movable.set(grid.add(want), l);
      spots.set(l.id, spot);
      return;
    }
  };

  for (const l of labels) if (l.must) placeNode(l);

  // Linien-Beschriftungen: neben der Linie (nicht darauf), entlang der Linie verschoben, bis Platz ist
  for (const e of opt.edges ?? []) {
    const dx = e.bx - e.ax;
    const dy = e.by - e.ay;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const w = e.w + e.fs * 0.16;
    const h = e.fs * 1.12;
    // Zuerst die Seite, auf der die Normale nach oben (bzw. rechts) zeigt
    const sides = ny < 0 || (ny === 0 && nx > 0) ? [1, -1] : [-1, 1];
    const off = 2 + Math.abs(nx) * (w / 2) + Math.abs(ny) * (h / 2);
    let done = false;
    for (const t of [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8]) {
      for (const s of sides) {
        const cx = e.ax + dx * t + nx * off * s;
        const cy = e.ay + dy * t + ny * off * s;
        const r = { x1: cx - w / 2, x2: cx + w / 2, y1: cy - h / 2, y2: cy + h / 2 };
        if (grid.covered(r, true) || onLine(r)) continue;
        edges.set(e.id, { x: cx, y: cy });
        grid.add(r);
        done = true;
        break;
      }
      if (done) break;
    }
  }

  for (const l of labels) if (!l.must) placeNode(l);
  for (const l of dropped) repair(l);
  return { spots, edges };
}
