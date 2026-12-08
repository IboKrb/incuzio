// Rechtwinklige Wege für Verbindungen („Pfeile mit Knick“): Der Weg verlässt ein Element gerade, biegt nur im
// rechten Winkel ab und läuft um fremde Elemente herum statt durch sie hindurch.
// Reine Geometrie ohne Datenbank und Browser – Server und App rechnen damit dasselbe.

export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
/** Leserichtung eines Diagramms: Pfeile verlassen ein Element in dieser Richtung und kommen von der Gegenseite an. */
export type Flow = 'right' | 'down';
export type Outline = 'rect' | 'ellipse' | 'diamond';

export interface RouteEnd {
  /** Element, an dem das Ende hängt – null bei einem losen Ende */
  rect: Rect | null;
  /** Lage eines losen Endes */
  pt: Pt;
  outline?: Outline;
  /**
   * Feste Höhe, an der die Linie links oder rechts ansetzt – die Zeile eines Feldes in einer Tabelle (ER-Modell).
   * Oben und unten setzt eine solche Linie nicht an.
   */
  row?: number;
}

export interface RouteOptions {
  /**
   * Flächen, die ein Weg nur ungern durchquert: Rahmen, in denen keines der beiden Enden liegt. Quer hindurch geht,
   * wenn der Umweg zu groß wäre – längs hindurch läuft ein Weg nicht.
   */
  soft?: Rect[];
  flow?: Flow;
  /** Wo zwischen zwei Elementen der Knick sitzt: 0 = direkt am Start, 1 = direkt am Ziel (Standard: Mitte). */
  bend?: number;
}

/** Abstand der Linie zum Element, an dem sie hängt (wie bei geraden Pfeilen). */
export const LINE_GAP = 7;
/** So weit läuft eine Linie mindestens gerade aus einem Element heraus, bevor sie abbiegt. */
const CLEAR = 24;
/** Abstand zu fremden Elementen. */
const MARGIN = 14;
/** Was ein Knick „kostet“, umgerechnet in Weglänge: lieber 40 Einheiten Umweg als ein Knick mehr. */
const BEND = 40;
/** Aufpreis für eine Seite, die nicht zur Richtung passt. */
const OFF = 70;
/** Um so viel teurer ist ein Stück Weg durch einen fremden Rahmen. */
const SOFT = 4;
/** Abstand, den ein Weg außen an einem fremden Rahmen hält. */
const SOFT_MARGIN = 12;

// Seiten und Richtungen: 0 = rechts, 1 = unten, 2 = links, 3 = oben
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/** Punkt auf dem Rand von r (plus Abstand) in Richtung `toward`, vom Mittelpunkt aus gesehen. */
export function anchorPoint(r: Rect, toward: Pt, gap = LINE_GAP): Pt {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: r.y - gap };
  const t = Math.min(
    dx !== 0 ? (r.w / 2 + gap) / Math.abs(dx) : Infinity,
    dy !== 0 ? (r.h / 2 + gap) / Math.abs(dy) : Infinity,
    1,
  );
  return { x: cx + dx * t, y: cy + dy * t };
}

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Schneidet die achsparallele Strecke p–q das Innere von r? */
function crosses(p: Pt, q: Pt, r: Rect): boolean {
  const x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x);
  const y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y);
  // Eine Strecke ohne Breite liegt nur dann im Inneren, wenn sie echt zwischen den Kanten verläuft
  return x1 < r.x + r.w && x2 > r.x && y1 < r.y + r.h && y2 > r.y;
}
const free = (pts: Pt[], boxes: Rect[]) => {
  for (let i = 0; i + 1 < pts.length; i++) for (const b of boxes) if (crosses(pts[i], pts[i + 1], b)) return false;
  return true;
};

/** Nimmt Punkte heraus, die auf einer geraden Strecke liegen oder doppelt sind. */
function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const n = out.length;
    if (n && Math.abs(out[n - 1].x - p.x) < 0.05 && Math.abs(out[n - 1].y - p.y) < 0.05) continue;
    if (n >= 2) {
      const a = out[n - 2];
      const b = out[n - 1];
      const sameX = Math.abs(a.x - b.x) < 0.05 && Math.abs(b.x - p.x) < 0.05;
      const sameY = Math.abs(a.y - b.y) < 0.05 && Math.abs(b.y - p.y) < 0.05;
      if (sameX || sameY) {
        out[n - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/**
 * Anschlusspunkt auf Seite `side` von r. `at` ist die Stelle entlang der Seite (Standard: Mitte); bei Ellipsen und
 * Rauten rückt der Punkt auf die tatsächliche Kontur statt auf den umgebenden Kasten.
 */
function port(r: Rect, side: number, outline: Outline, at?: number, gap = LINE_GAP): Pt {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const horizontal = side % 2 === 0;
  const half = horizontal ? r.h / 2 : r.w / 2;
  const reach = horizontal ? r.w / 2 : r.h / 2;
  const c = at ?? (horizontal ? cy : cx);
  const off = half > 0 ? Math.min(1, Math.abs(c - (horizontal ? cy : cx)) / half) : 0;
  const inset = outline === 'diamond' ? reach * off : outline === 'ellipse' ? reach * (1 - Math.sqrt(1 - off * off)) : 0;
  const d = reach - inset + gap;
  return horizontal ? { x: cx + DX[side] * d, y: c } : { x: c, y: cy + DY[side] * d };
}

/** Bereich entlang einer Seite, in dem ein Pfeil sauber ansetzen kann (nicht in den Ecken, bei Rauten nur mittig). */
function span(r: Rect, horizontal: boolean, outline: Outline): [number, number] {
  const lo = horizontal ? r.y : r.x;
  const len = horizontal ? r.h : r.w;
  const inset = outline === 'rect' ? Math.min(12, len * 0.25) : len * 0.3;
  return [lo + inset, lo + len - inset];
}

/** Bereich entlang Seite `side` von r, in dem ein Pfeil sauber ansetzen kann. */
export const portSpan = (r: Rect, side: number, outline: Outline = 'rect'): [number, number] => span(r, side % 2 === 0, outline);

/**
 * Welche Seiten zu einer Verbindung passen (0 = passt, sonst Aufpreis). Mit Leserichtung verlässt der Pfeil den
 * Start nach vorn und kommt von hinten an; liegt das Ziel zurück, läuft er als Bogen außen herum. Ohne Leserichtung
 * zählt, in welcher Richtung die beiden Elemente am weitesten auseinanderliegen.
 */
function sideCosts(a: Rect, b: Rect, flow: Flow | undefined, need: number): { ca: number[]; cb: number[]; facing: number | null } {
  // Freier Raum, wenn B rechts von, unter, links von bzw. über A liegt
  const gap = [b.x - (a.x + a.w), b.y - (a.y + a.h), a.x - (b.x + b.w), a.y - (b.y + b.h)];
  const ca = [OFF, OFF, OFF, OFF];
  const cb = [OFF, OFF, OFF, OFF];
  let facing: number | null = null;
  const face = (s: number) => {
    ca[s] = 0;
    cb[(s + 2) % 4] = 0;
    ca[(s + 2) % 4] = 3 * OFF;
    cb[s] = 3 * OFF;
    facing = s;
  };
  const any = () => {
    ca.fill(0);
    cb.fill(0);
  };
  if (flow) {
    const fwd = flow === 'down' ? 1 : 0;
    const sides = [(fwd + 1) % 4, (fwd + 3) % 4];
    if (gap[fwd] >= need) {
      face(fwd);
    } else if (gap[(fwd + 2) % 4] >= need) {
      // Das Ziel liegt zurück: seitlich hinaus und seitlich wieder hinein, nicht rückwärts durch die Kette
      for (const s of sides) ca[s] = cb[s] = 0;
      ca[(fwd + 2) % 4] = 3 * OFF;
      cb[fwd] = 3 * OFF;
    } else {
      const s = sides.find((o) => gap[o] >= need);
      if (s === undefined) any();
      else face(s);
    }
  } else {
    const best = [1, 2, 3].reduce((m, s) => (gap[s] > gap[m] ? s : m), 0);
    if (gap[best] >= need) face(best);
    else any();
  }
  return { ca, cb, facing };
}

// ───────────────────────── Wegsuche ─────────────────────────

/** Kleinster-zuerst-Stapel für die Wegsuche: Einträge sind [Kosten, laufende Nummer, Zustand]. */
class Heap {
  private a: number[][] = [];
  get size() {
    return this.a.length;
  }
  push(e: number[]) {
    const a = this.a;
    a.push(e);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] < e[0] || (a[p][0] === e[0] && a[p][1] < e[1])) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = e;
  }
  pop(): number[] {
    const a = this.a;
    const top = a[0];
    const e = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && (a[c + 1][0] < a[c][0] || (a[c + 1][0] === a[c][0] && a[c + 1][1] < a[c][1]))) c++;
        if (e[0] < a[c][0] || (e[0] === a[c][0] && e[1] < a[c][1])) break;
        a[i] = a[c];
        i = c;
      }
      a[i] = e;
    }
    return top;
  }
}

const uniq = (list: number[]) => {
  const sorted = [...list].sort((p, q) => p - q);
  const out: number[] = [];
  for (const v of sorted) if (!out.length || v - out[out.length - 1] > 0.05) out.push(v);
  return out;
};
const indexOf = (list: number[], v: number) => {
  let lo = 0, hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < v - 0.05) lo = mid + 1;
    else hi = mid;
  }
  return Math.abs(list[lo] - v) <= 0.05 ? lo : -1;
};

interface SearchEnd { rect: Rect; clear: number; costs: number[]; outline: Outline; loose: boolean; row?: number }

/**
 * Kürzester Weg mit möglichst wenigen Knicken auf einem Gitter aus den Kanten aller Hindernisse. Start und Ziel
 * sind die Punkte, an denen der Weg die Elemente gerade verlassen hat. Gibt null zurück, wenn es keinen Weg gibt.
 */
function search(a: SearchEnd, b: SearchEnd, solids: Rect[], soft: Rect[], prefer: { x?: number; y?: number }): Pt[] | null {
  const boxA = grow(a.rect, a.clear);
  const boxB = grow(b.rect, b.clear);
  const hard = [boxA, boxB, ...solids.map((s) => grow(s, MARGIN))];
  const zones = soft.map((s) => grow(s, SOFT_MARGIN));
  const boxes = [...hard, ...zones];
  const xsRaw: number[] = [a.rect.x + a.rect.w / 2, b.rect.x + b.rect.w / 2];
  const ysRaw: number[] = [a.rect.y + a.rect.h / 2, b.rect.y + b.rect.h / 2];
  if (a.row !== undefined) ysRaw.push(a.row);
  if (b.row !== undefined) ysRaw.push(b.row);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of boxes) {
    xsRaw.push(r.x, r.x + r.w);
    ysRaw.push(r.y, r.y + r.h);
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  // Außen herum muss immer ein Weg frei sein
  xsRaw.push(x1 - MARGIN, x2 + MARGIN);
  ysRaw.push(y1 - MARGIN, y2 + MARGIN);
  // Mitten der Lücken zwischen Hindernissen: dort läuft ein Weg lieber als dicht an einer Kante entlang
  const gaps = (lo: (r: Rect) => number, hi: (r: Rect) => number) => {
    const ends = boxes.map(hi).sort((p, q) => p - q);
    const starts = boxes.map(lo).sort((p, q) => p - q);
    const mids: number[] = [];
    for (const e of ends) {
      const s = starts.find((v) => v > e + 0.05);
      if (s !== undefined && !boxes.some((r) => lo(r) < (e + s) / 2 && hi(r) > (e + s) / 2)) mids.push((e + s) / 2);
    }
    return mids;
  };
  const midX = gaps((r) => r.x, (r) => r.x + r.w);
  const midY = gaps((r) => r.y, (r) => r.y + r.h);
  xsRaw.push(...midX);
  ysRaw.push(...midY);
  if (prefer.x !== undefined) xsRaw.push(prefer.x);
  if (prefer.y !== undefined) ysRaw.push(prefer.y);
  const xs = uniq(xsRaw);
  const ys = uniq(ysRaw);
  const nx = xs.length;
  const ny = ys.length;
  if (nx * ny > 60_000) return null;

  // Bevorzugte Linien kosten etwas weniger – so landet der Knick dort, wenn sonst alles gleich ist
  const fx = new Float64Array(nx).fill(1);
  const fy = new Float64Array(ny).fill(1);
  for (const v of midX) fx[indexOf(xs, v)] = 0.97;
  for (const v of midY) fy[indexOf(ys, v)] = 0.97;
  if (prefer.x !== undefined) fx[indexOf(xs, prefer.x)] = 0.92;
  if (prefer.y !== undefined) fy[indexOf(ys, prefer.y)] = 0.92;

  // Gesperrt: Punkte im Inneren eines Hindernisses und Schritte, die durch eines führen
  const node = new Uint8Array(nx * ny);
  const stepX = new Uint8Array(nx * ny); // Schritt von (i, j) nach (i + 1, j): 1 = gesperrt, 2 = durch einen fremden Rahmen
  const stepY = new Uint8Array(nx * ny); // Schritt von (i, j) nach (i, j + 1)
  boxes.forEach((r, k) => {
    if (r.w <= 0.1 || r.h <= 0.1) return; // lose Enden haben kein Inneres
    const mark = k < hard.length ? 1 : 2;
    let i0 = 0;
    while (i0 < nx && xs[i0] < r.x - 0.05) i0++;
    let i1 = i0;
    while (i1 + 1 < nx && xs[i1 + 1] <= r.x + r.w + 0.05) i1++;
    let j0 = 0;
    while (j0 < ny && ys[j0] < r.y - 0.05) j0++;
    let j1 = j0;
    while (j1 + 1 < ny && ys[j1 + 1] <= r.y + r.h + 0.05) j1++;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const inX = i > i0 && i < i1;
        const inY = j > j0 && j < j1;
        if (inX && inY && mark === 1) node[i * ny + j] = 1;
        if (i < i1 && inY && stepX[i * ny + j] !== 1) stepX[i * ny + j] = mark;
        if (j < j1 && inX && stepY[i * ny + j] !== 1) stepY[i * ny + j] = mark;
      }
    }
  });

  // Start- und Zielpunkte: je Seite der Punkt, an dem der Weg das Element gerade verlassen hat
  const exits = (e: SearchEnd, box: Rect) => [0, 1, 2, 3].map((s) => {
    const cx = e.rect.x + e.rect.w / 2;
    const cy = e.row ?? e.rect.y + e.rect.h / 2;
    if (e.row !== undefined && s % 2 === 1) return null; // Feld-Zeilen setzen nur links oder rechts an
    const p = s % 2 === 0 ? { x: s === 0 ? box.x + box.w : box.x, y: cy } : { x: cx, y: s === 1 ? box.y + box.h : box.y };
    const i = indexOf(xs, p.x);
    const j = indexOf(ys, p.y);
    return i < 0 || j < 0 || node[i * ny + j] ? null : { i, j, p };
  });
  const from = exits(a, boxA);
  const to = exits(b, boxB);
  if (!from.some(Boolean) || !to.some(Boolean)) return null;
  const goalAt = new Map<number, number[]>();
  to.forEach((t, s) => {
    if (!t) return;
    const key = t.i * ny + t.j;
    if (!goalAt.has(key)) goalAt.set(key, []);
    goalAt.get(key)!.push(s);
  });
  const goals = to.filter(Boolean) as { i: number; j: number; p: Pt }[];
  const guess = (i: number, j: number) => {
    let best = Infinity;
    for (const t of goals) best = Math.min(best, Math.abs(xs[i] - xs[t.i]) + Math.abs(ys[j] - ys[t.j]));
    return best * 0.9;
  };

  const states = nx * ny * 4;
  const cost = new Float64Array(states + 1).fill(Infinity);
  const prev = new Int32Array(states + 1).fill(-1);
  const GOAL = states;
  const heap = new Heap();
  let seq = 0;
  from.forEach((f, s) => {
    if (!f) return;
    const id = (f.i * ny + f.j) * 4 + s;
    if (a.costs[s] < cost[id]) {
      cost[id] = a.costs[s];
      heap.push([a.costs[s] + guess(f.i, f.j), seq++, id]);
    }
  });
  let done = false;
  while (heap.size) {
    const [f, , id] = heap.pop();
    if (id === GOAL) {
      done = true;
      break;
    }
    const g = cost[id];
    const dir = id & 3;
    const cell = id >> 2;
    const i = Math.floor(cell / ny);
    const j = cell - i * ny;
    if (f - guess(i, j) > g + 1e-6) continue; // veralteter Eintrag
    const sides = goalAt.get(cell);
    if (sides) {
      for (const s of sides) {
        // Ankommen heißt: in Richtung des Elements laufen, also entgegen der Seite, auf der man steht
        const total = g + b.costs[s] + (b.loose || dir === (s + 2) % 4 ? 0 : BEND);
        if (total < cost[GOAL]) {
          cost[GOAL] = total;
          prev[GOAL] = id;
          heap.push([total, seq++, GOAL]);
        }
      }
    }
    for (let d = 0; d < 4; d++) {
      if (d === (dir + 2) % 4) continue; // nicht auf der Stelle umkehren
      const ni = i + DX[d];
      const nj = j + DY[d];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const way = d === 0 ? stepX[cell] : d === 2 ? stepX[ni * ny + nj] : d === 1 ? stepY[cell] : stepY[ni * ny + nj];
      if (way === 1 || node[ni * ny + nj]) continue;
      const len = (d % 2 === 0 ? Math.abs(xs[ni] - xs[i]) * fy[j] : Math.abs(ys[nj] - ys[j]) * fx[i]) * (way === 2 ? SOFT : 1);
      const next = (ni * ny + nj) * 4 + d;
      const total = g + len + (d === dir ? 0 : BEND);
      if (total < cost[next] - 1e-9) {
        cost[next] = total;
        prev[next] = id;
        heap.push([total + guess(ni, nj), seq++, next]);
      }
    }
  }
  if (!done) return null;
  const pts: Pt[] = [];
  for (let id = prev[GOAL]; id >= 0; id = prev[id]) {
    const cell = id >> 2;
    const i = Math.floor(cell / ny);
    pts.push({ x: xs[i], y: ys[cell - i * ny] });
  }
  pts.reverse();
  // Welche Seiten es geworden sind, ergibt sich aus dem ersten und letzten Punkt
  const sideOf = (list: ({ i: number; j: number; p: Pt } | null)[], p: Pt, costs: number[]) => {
    let best = -1;
    list.forEach((e, s) => {
      if (e && Math.abs(e.p.x - p.x) < 0.05 && Math.abs(e.p.y - p.y) < 0.05 && (best < 0 || costs[s] < costs[best])) best = s;
    });
    return best;
  };
  const sa = sideOf(from, pts[0], a.costs);
  const sb = sideOf(to, pts[pts.length - 1], b.costs);
  const start = a.loose ? [] : [port(a.rect, sa, a.outline, sa % 2 === 0 ? a.row : undefined)];
  const end = b.loose ? [] : [port(b.rect, sb, b.outline, sb % 2 === 0 ? b.row : undefined)];
  return [...start, ...pts, ...end];
}

// ───────────────────────── Der Weg einer Verbindung ─────────────────────────

/**
 * Rechtwinkliger Weg von a nach b als Liste von Eckpunkten (mindestens zwei). `solids` sind die Elemente, um die
 * der Weg herumlaufen soll – ohne die beiden, an denen die Verbindung hängt.
 */
export function elbowPath(a: RouteEnd, b: RouteEnd, solids: Rect[], opts: RouteOptions = {}): Pt[] {
  const ra: Rect = a.rect ?? { x: a.pt.x, y: a.pt.y, w: 0, h: 0 };
  const rb: Rect = b.rect ?? { x: b.pt.x, y: b.pt.y, w: 0, h: 0 };
  const oa = a.outline ?? 'rect';
  const ob = b.outline ?? 'rect';
  const ca0 = { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 };
  const cb0 = { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 };
  // Ein Ende an einer Feld-Zeile setzt links oder rechts an, auf der Seite zum anderen Element hin
  const rowPort = (r: Rect, row: number, toward: Pt, gap: number) => (toward.x >= r.x + r.w / 2 ? { x: r.x + r.w + gap, y: row } : { x: r.x - gap, y: row });
  const endA = () => (a.rect ? (a.row !== undefined ? rowPort(ra, a.row, cb0, LINE_GAP) : anchorPoint(ra, cb0)) : a.pt);
  const endB = () => (b.rect ? (b.row !== undefined ? rowPort(rb, b.row, ca0, LINE_GAP) : anchorPoint(rb, ca0)) : b.pt);
  const direct = () => [endA(), endB()];
  // Liegen die beiden aufeinander oder fast aneinander, gibt es nichts zu führen
  const apart = Math.max(rb.x - (ra.x + ra.w), rb.y - (ra.y + ra.h), ra.x - (rb.x + rb.w), ra.y - (rb.y + rb.h));
  if (apart < 12) return direct();

  const gapA = a.rect ? LINE_GAP : 0;
  const gapB = b.rect ? LINE_GAP : 0;
  const sc = sideCosts(ra, rb, opts.flow, 20);
  const { ca, cb } = sc;
  // Feld-Zeilen: oben und unten gesperrt; stehen die Tabellen übereinander, sucht der Weg seitlich herum
  const HUGE = 1e7;
  if (a.row !== undefined) ca[1] = ca[3] = HUGE;
  if (b.row !== undefined) cb[1] = cb[3] = HUGE;
  const facing = sc.facing !== null && sc.facing % 2 === 1 && (a.row !== undefined || b.row !== undefined) ? null : sc.facing;
  const walls = solids.map((s) => grow(s, MARGIN));
  const soft = opts.soft ?? [];
  // Der einfache Weg gilt nur, wenn er weder durch ein Element noch durch einen fremden Rahmen führt
  const clean = (pts: Pt[]) => free(pts, walls) && free(pts, soft);

  if (facing !== null) {
    const s = facing;
    const horizontal = s % 2 === 0;
    const [la, ha] = a.rect ? span(ra, horizontal, oa) : horizontal ? [a.pt.y, a.pt.y] : [a.pt.x, a.pt.x];
    const [lb, hb] = b.rect ? span(rb, horizontal, ob) : horizontal ? [b.pt.y, b.pt.y] : [b.pt.x, b.pt.x];
    const lo = Math.max(la, lb);
    const hi = Math.min(ha, hb);
    const ma = horizontal ? a.row ?? ca0.y : ca0.x;
    const mb = horizontal ? b.row ?? cb0.y : cb0.x;
    // 1. Stehen sich die beiden gegenüber, reicht eine gerade Linie
    if (hi - lo >= -0.05) {
      const inA = ma >= lo - 0.05 && ma <= hi + 0.05;
      const inB = mb >= lo - 0.05 && mb <= hi + 0.05;
      const at = inA && inB ? (ma + mb) / 2 : inA ? ma : inB ? mb : (lo + hi) / 2;
      // Feste Zeilen: gerade nur, wenn beide auf derselben Höhe liegen (oder nur eine fest ist und die andere Seite dort Platz hat)
      const fixed = a.row ?? b.row;
      const straightOk = a.row === undefined && b.row === undefined
        || (a.row !== undefined && b.row !== undefined ? Math.abs(a.row - b.row) < 0.5 : fixed! >= lo - 0.05 && fixed! <= hi + 0.05);
      const atRow = fixed ?? at;
      const line = [
        a.rect ? port(ra, s, oa, horizontal ? atRow : at, gapA) : a.pt,
        b.rect ? port(rb, (s + 2) % 4, ob, horizontal ? atRow : at, gapB) : b.pt,
      ];
      if (straightOk && clean(line)) return line;
    }
    // 2. Sonst ein Z: gerade hinaus, in der Lücke abbiegen, gerade hinein
    const pa = a.rect ? port(ra, s, oa, horizontal ? a.row : undefined, gapA) : a.pt;
    const pb = b.rect ? port(rb, (s + 2) % 4, ob, horizontal ? b.row : undefined, gapB) : b.pt;
    const edgeA = horizontal ? (s === 0 ? ra.x + ra.w : ra.x) : s === 1 ? ra.y + ra.h : ra.y;
    const edgeB = horizontal ? (s === 0 ? rb.x : rb.x + rb.w) : s === 1 ? rb.y : rb.y + rb.h;
    const t = Math.min(0.85, Math.max(0.15, opts.bend ?? 0.5));
    const m = edgeA + (edgeB - edgeA) * t;
    const z = simplify(horizontal ? [pa, { x: m, y: pa.y }, { x: m, y: pb.y }, pb] : [pa, { x: pa.x, y: m }, { x: pb.x, y: m }, pb]);
    if (clean(z)) return z;
    // 3. Etwas steht im Weg: suchen
    const clear = Math.min(CLEAR, Math.max(8, apart / 2));
    const found = search(
      { rect: ra, clear: a.rect ? clear : 0, costs: ca, outline: oa, loose: !a.rect, row: a.row },
      { rect: rb, clear: b.rect ? clear : 0, costs: cb, outline: ob, loose: !b.rect, row: b.row },
      solids, soft, horizontal ? { x: m } : { y: m },
    );
    return found ? simplify(found) : z;
  }

  const clear = Math.min(CLEAR, Math.max(8, apart / 2));
  const found = search(
    { rect: ra, clear: a.rect ? clear : 0, costs: ca, outline: oa, loose: !a.rect, row: a.row },
    { rect: rb, clear: b.rect ? clear : 0, costs: cb, outline: ob, loose: !b.rect, row: b.row },
    solids, soft, {},
  );
  return found ? simplify(found) : direct();
}

/** Punkt auf halber Länge eines Weges – dort sitzt die Beschriftung. */
export function midpoint(pts: Pt[]): Pt {
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  let left = total / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (left <= len && len > 0) {
      const t = left / len;
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t };
    }
    left -= len;
  }
  return pts[pts.length - 1] ?? { x: 0, y: 0 };
}

// ───────────────────────── Eigene Knicke ─────────────────────────
// Wer einen Pfeil selbst biegt, legt Knickpunkte fest. Gerade Pfeile laufen von Punkt zu Punkt; rechtwinklige laufen
// durch die Punkte und biegen dazwischen nur im rechten Winkel ab. Die Enden setzen an der Seite an, die zum ersten
// bzw. letzten Knick zeigt – und rutschen dort mit, solange es geht.

/** Seite von r, an der eine Linie zum Knick `first` ansetzt (`next` ist der Knick danach). */
function sideToward(r: Rect, first: Pt, next: Pt | undefined, row: number | undefined): number {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const horSide = first.x >= cx ? 0 : 2;
  const verSide = first.y >= cy ? 1 : 3;
  if (row !== undefined) return horSide;
  const right = first.x > r.x + r.w;
  const left = first.x < r.x;
  const below = first.y > r.y + r.h;
  const above = first.y < r.y;
  const hor = right || left;
  const ver = below || above;
  if (hor && !ver) return horSide;
  if (ver && !hor) return verSide;
  if (hor && ver) {
    // Schräg davor: die Seite, von der aus der Weg ohne Kehrtwende in den nächsten Knick weiterläuft
    if (next && Math.abs(next.y - first.y) < 0.5) return Math.sign(first.x - cx) === Math.sign(next.x - first.x) ? verSide : horSide;
    if (next && Math.abs(next.x - first.x) < 0.5) return Math.sign(first.y - cy) === Math.sign(next.y - first.y) ? horSide : verSide;
    const gx = right ? first.x - (r.x + r.w) : r.x - first.x;
    const gy = below ? first.y - (r.y + r.h) : r.y - first.y;
    return gx >= gy ? horSide : verSide;
  }
  return Math.abs(first.x - cx) / Math.max(1, r.w) >= Math.abs(first.y - cy) / Math.max(1, r.h) ? horSide : verSide;
}

/** Anschlusspunkt auf Seite `side`, so nah an `toward` wie möglich (sonst in der Mitte der Seite). */
function portToward(r: Rect, side: number, outline: Outline, toward: Pt, row: number | undefined): Pt {
  const horizontal = side % 2 === 0;
  if (horizontal && row !== undefined) return port(r, side, outline, row);
  const [lo, hi] = span(r, horizontal, outline);
  const want = horizontal ? toward.y : toward.x;
  return port(r, side, outline, want >= lo - 0.05 && want <= hi + 0.05 ? want : undefined);
}

/**
 * Rechtwinkliger Linienzug durch alle Punkte. `sideA`/`sideB`: Seite, an der Anfang bzw. Ende an einem Element
 * hängen – das erste und letzte Stück steht dann senkrecht auf dieser Seite.
 */
function orthoThrough(pts: Pt[], sideA: number | null, sideB: number | null): Pt[] {
  const out: Pt[] = [pts[0]];
  let arrive: number | null = null; // 0 = waagrecht angekommen, 1 = senkrecht
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = out[out.length - 1];
    const q = pts[i + 1];
    const force = i === 0 && sideA !== null ? sideA % 2 : null;
    const need = i + 2 === pts.length && sideB !== null ? sideB % 2 : null;
    const alignedH = Math.abs(q.y - p.y) < 0.5;
    const alignedV = Math.abs(q.x - p.x) < 0.5;
    if (alignedH && alignedV) continue;
    if (alignedH && (force ?? 0) === 0 && (need ?? 0) === 0) { out.push(q); arrive = 0; continue; }
    if (alignedV && (force ?? 1) === 1 && (need ?? 1) === 1) { out.push(q); arrive = 1; continue; }
    const hv = !alignedH && !alignedV && (force ?? 0) === 0 && (need ?? 1) === 1;
    const vh = !alignedH && !alignedV && (force ?? 1) === 1 && (need ?? 0) === 0;
    // An einem Knick abbiegen statt geradeaus weiter: erst quer zur Richtung, aus der wir kommen
    const prefer = force ?? (arrive === null ? null : 1 - arrive);
    if (hv && (!vh || prefer !== 1)) { out.push({ x: q.x, y: p.y }, q); arrive = 1; continue; }
    if (vh) { out.push({ x: p.x, y: q.y }, q); arrive = 0; continue; }
    // Zwei Knicke: erstes und letztes Stück in derselben Richtung, mit Abstand vor dem Element
    const o = force ?? need ?? 0;
    let m = o === 0 ? (p.x + q.x) / 2 : (p.y + q.y) / 2;
    if (force !== null && sideA !== null) {
      const d = o === 0 ? DX[sideA] : DY[sideA];
      const base = o === 0 ? p.x : p.y;
      if ((m - base) * d < CLEAR) m = base + d * CLEAR;
    }
    if (need !== null && sideB !== null) {
      const d = o === 0 ? DX[sideB] : DY[sideB];
      const base = o === 0 ? q.x : q.y;
      if ((m - base) * d < CLEAR) m = base + d * CLEAR;
    }
    if (o === 0) out.push({ x: m, y: p.y }, { x: m, y: q.y }, q);
    else out.push({ x: p.x, y: m }, { x: q.x, y: m }, q);
    arrive = o;
  }
  return simplify(out);
}

/** Weg einer Verbindung durch selbst gesetzte Knicke (`bends`, mindestens einer). */
export function throughPath(a: RouteEnd, b: RouteEnd, bends: Pt[], elbow: boolean): Pt[] {
  const first = bends[0];
  const last = bends[bends.length - 1];
  if (!elbow) {
    const end = (e: RouteEnd, toward: Pt) => {
      if (!e.rect) return e.pt;
      if (e.row === undefined) return anchorPoint(e.rect, toward);
      return toward.x >= e.rect.x + e.rect.w / 2 ? { x: e.rect.x + e.rect.w + LINE_GAP, y: e.row } : { x: e.rect.x - LINE_GAP, y: e.row };
    };
    return [end(a, first), ...bends, end(b, last)];
  }
  const sa = a.rect ? sideToward(a.rect, first, bends[1], a.row) : null;
  const sb = b.rect ? sideToward(b.rect, last, bends[bends.length - 2], b.row) : null;
  const start = a.rect ? portToward(a.rect, sa!, a.outline ?? 'rect', first, a.row) : a.pt;
  const end = b.rect ? portToward(b.rect, sb!, b.outline ?? 'rect', last, b.row) : b.pt;
  return orthoThrough([start, ...bends, end], sa, sb);
}

// ───────────────────────── Bündel entwirren ─────────────────────────

/** Mindestabstand zwischen Pfeilen, die nichts miteinander zu tun haben. */
export const WIRE_GAP = 24;

export interface Wire {
  from: string | null;
  to: string | null;
  pts: Pt[];
  /** Liegt fest (schon auf dem Board oder selbst gebogen): andere weichen ihr aus, sie selbst rückt nicht. */
  fixed?: boolean;
}

/**
 * Hält Pfeile auseinander, die nichts miteinander zu tun haben: Laufen zwei Strecken nebeneinander her, rückt die
 * spätere so weit zur Seite, dass `gap` dazwischen frei bleibt (geht das nicht, wenigstens die Hälfte). Pfeile mit
 * demselben Ziel oder demselben Start laufen dagegen zusammen – liegen ihre Strecken dicht beieinander, werden sie
 * eine (das liest sich als ein Pfeil, der sich verzweigt). Verschoben werden nur Strecken zwischen zwei Knicken:
 * Anfang und Ende hängen an ihren Elementen. `walls` sind Elemente, in die keine Strecke rücken darf. Ändert `pts` direkt.
 */
export function untangle(wires: Wire[], opts: { gap?: number; walls?: Rect[] } = {}): void {
  interface Seg { wire: number; at: number; pos: number; lo: number; hi: number; pinned: boolean; shift: number }
  const GAP = opts.gap ?? WIRE_GAP;
  const walls = opts.walls ?? [];
  for (const vertical of [true, false]) {
    const segs: Seg[] = [];
    wires.forEach((w, k) => {
      for (let i = 0; i + 1 < w.pts.length; i++) {
        const p = w.pts[i];
        const q = w.pts[i + 1];
        const isVertical = Math.abs(p.x - q.x) < 0.05;
        const isHorizontal = Math.abs(p.y - q.y) < 0.05;
        if (vertical ? !isVertical || isHorizontal : !isHorizontal || isVertical) continue;
        const lo = vertical ? Math.min(p.y, q.y) : Math.min(p.x, q.x);
        const hi = vertical ? Math.max(p.y, q.y) : Math.max(p.x, q.x);
        segs.push({ wire: k, at: i, pos: vertical ? p.x : p.y, lo, hi, pinned: !!w.fixed || i === 0 || i === w.pts.length - 2, shift: 0 });
      }
    });
    // Feste Strecken zuerst, dann der Reihe nach – so ist das Ergebnis immer dasselbe
    segs.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.pos - b.pos || a.lo - b.lo || a.wire - b.wire);
    const related = (a: Seg, b: Seg) => {
      const u = wires[a.wire];
      const v = wires[b.wire];
      return a.wire === b.wire || (u.from !== null && u.from === v.from) || (u.to !== null && u.to === v.to);
    };
    const done: Seg[] = [];
    for (const s of segs) {
      if (!s.pinned) {
        const w = wires[s.wire].pts;
        // Wie weit sich die Strecke schieben lässt, ohne dass ein Nachbarstück umklappt oder zu kurz wird
        const room = (off: number) => {
          for (const [near, far] of [[s.at, s.at - 1], [s.at + 1, s.at + 2]]) {
            const here = vertical ? w[near].x : w[near].y;
            const there = vertical ? w[far].x : w[far].y;
            if (Math.abs(there - here) < 0.05) continue;
            if (Math.sign(there - (here + off)) !== Math.sign(there - here) || Math.abs(there - (here + off)) < 8) return false;
          }
          return true;
        };
        // … und ohne dass sie oder ihre Nachbarstücke in ein Element geraten
        const moved = (off: number) => w.map((p, i) => (i === s.at || i === s.at + 1 ? (vertical ? { x: p.x + off, y: p.y } : { x: p.x, y: p.y + off }) : p));
        const hits = (pts: Pt[]) => {
          let n = 0;
          for (let i = Math.max(0, s.at - 1); i <= Math.min(pts.length - 2, s.at + 1); i++) for (const r of walls) if (crosses(pts[i], pts[i + 1], r)) n++;
          return n;
        };
        const base = walls.length ? hits(w) : 0;
        const ok = (off: number) => room(off) && (!walls.length || hits(moved(off)) <= base);
        const near = done.filter((o) => Math.min(s.hi, o.hi) - Math.max(s.lo, o.lo) > 4 && Math.abs(o.pos + o.shift - s.pos) < GAP * 3.5);
        const foes = near.filter((o) => !related(s, o));
        const fits = (pos: number, need: number) => foes.every((o) => Math.abs(o.pos + o.shift - pos) >= need - 0.01);
        let pick = 0;
        // 1. Gleiches Ziel oder gleicher Start, dicht daneben: zusammenlegen (auch Stücke, die sich nur berühren –
        // etwa zwei, die von oben und unten auf denselben Ansatz zulaufen)
        const friends = done.filter((o) => related(s, o) && o.wire !== s.wire && Math.min(s.hi, o.hi) - Math.max(s.lo, o.lo) > -0.5)
          .map((o) => o.pos + o.shift - s.pos)
          .filter((off) => Math.abs(off) > 0.05 && Math.abs(off) < GAP)
          .sort((p, q) => Math.abs(p) - Math.abs(q) || p - q);
        const join = friends.find((off) => fits(s.pos + off, GAP) && ok(off));
        if (join !== undefined) pick = join;
        // 2. Zu dicht an fremden Pfeilen: zur nächsten Stelle mit genug Abstand
        else if (!fits(s.pos, GAP)) {
          for (const need of [GAP, GAP / 2, 6]) {
            const options = new Set<number>();
            for (const o of foes) {
              const at = o.pos + o.shift;
              options.add(at + need - s.pos);
              options.add(at - need - s.pos);
            }
            const off = [...options]
              .filter((v) => Math.abs(v) <= GAP * 2.5)
              .sort((p, q) => Math.abs(p) - Math.abs(q) || p - q)
              .find((v) => fits(s.pos + v, need) && ok(v));
            if (off !== undefined) {
              pick = off;
              break;
            }
          }
        }
        s.shift = pick;
      }
      done.push(s);
    }
    for (const s of segs) {
      if (!s.shift) continue;
      const w = wires[s.wire].pts;
      for (const i of [s.at, s.at + 1]) w[i] = vertical ? { x: w[i].x + s.shift, y: w[i].y } : { x: w[i].x, y: w[i].y + s.shift };
    }
  }
}
