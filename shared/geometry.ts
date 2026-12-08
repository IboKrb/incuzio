// Geometrie, die Client und Server gleich rechnen müssen: angedockte Linien, Rahmen-Inhalte.
import type { Item, Op } from './types.ts';
import { anchorPoint, elbowPath, portSpan, throughPath, untangle, WIRE_GAP } from './route.ts';
import { fieldRowY } from './er.ts';
import type { Flow, Outline, Pt, Rect, RouteEnd, Wire } from './route.ts';

export { anchorPoint, WIRE_GAP } from './route.ts';
export type { Pt, Rect } from './route.ts';

export const r1 = (n: number) => Math.round(n * 10) / 10;

export const canConnect = (it: Item | undefined): it is Item => !!it && it.type !== 'line' && it.type !== 'draw' && it.type !== 'frame';

/** Wie eine Verbindung geführt wird: gerade von Rand zu Rand oder rechtwinklig mit Knicken. */
export const ROUTES = ['straight', 'elbow'] as const;
export type Route = (typeof ROUTES)[number];
export const routeOf = (line: Item): Route => (line.data.route === 'elbow' ? 'elbow' : 'straight');

export interface LineGeo {
  x: number; y: number; w: number; h: number;
  a: number[]; b: number[];
  /** Eckpunkte einer rechtwinklig geführten Linie (x, y abwechselnd, relativ zur Linie) – null bei einer geraden */
  pts: number[] | null;
}

export function lineGeometry(a: Pt, b: Pt): LineGeo {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x: r1(x), y: r1(y), w: r1(Math.max(1, Math.abs(a.x - b.x))), h: r1(Math.max(1, Math.abs(a.y - b.y))),
    a: [r1(a.x - x), r1(a.y - y)], b: [r1(b.x - x), r1(b.y - y)], pts: null,
  };
}

/** Geometrie einer Linie, die über mehrere Eckpunkte läuft. */
export function pathGeometry(path: Pt[]): LineGeo {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of path) {
    x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y);
  }
  const x = r1(x1);
  const y = r1(y1);
  const pts: number[] = [];
  for (const p of path) pts.push(r1(p.x - x), r1(p.y - y));
  return {
    x, y, w: r1(Math.max(1, x2 - x1)), h: r1(Math.max(1, y2 - y1)),
    a: [pts[0], pts[1]], b: [pts[pts.length - 2], pts[pts.length - 1]], pts,
  };
}

export function lineEnds(line: Item): { a: Pt; b: Pt } {
  return {
    a: { x: line.x + (line.data.a?.[0] ?? 0), y: line.y + (line.data.a?.[1] ?? 0) },
    b: { x: line.x + (line.data.b?.[0] ?? line.w), y: line.y + (line.data.b?.[1] ?? line.h) },
  };
}

/** Eckpunkte einer Linie in Board-Koordinaten (bei einer geraden Linie nur Anfang und Ende). */
export function linePath(line: Item): Pt[] {
  const pts: unknown = line.data.pts;
  if (Array.isArray(pts) && pts.length >= 4 && pts.length % 2 === 0) {
    const out: Pt[] = [];
    for (let i = 0; i < pts.length; i += 2) out.push({ x: line.x + Number(pts[i]), y: line.y + Number(pts[i + 1]) });
    return out;
  }
  const { a, b } = lineEnds(line);
  return [a, b];
}

const centerOf = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Geometrie einer (teilweise) angedockten, geraden Linie aus der aktuellen Lage ihrer Objekte. */
export function connectorGeometry(items: Record<string, Item>, from: string | null, to: string | null, a: Pt, b: Pt, fields: { from?: string | null; to?: string | null } = {}): LineGeo {
  const A = from ? items[from] : undefined;
  const B = to ? items[to] : undefined;
  const ra = A ? fieldRowY(A, fields.from) : null;
  const rb = B ? fieldRowY(B, fields.to) : null;
  const ca = A ? (ra !== null ? { x: A.x + A.w / 2, y: ra } : centerOf(A)) : a;
  const cb = B ? (rb !== null ? { x: B.x + B.w / 2, y: rb } : centerOf(B)) : b;
  // An einer Feld-Zeile setzt die Linie links oder rechts an, auf der Seite zum anderen Ende hin
  const side = (r: Item, y: number, toward: Pt): Pt => (toward.x >= r.x + r.w / 2 ? { x: r.x + r.w + 7, y } : { x: r.x - 7, y });
  return lineGeometry(
    A ? (ra !== null ? side(A, ra, cb) : anchorPoint(A, cb)) : a,
    B ? (rb !== null ? side(B, rb, ca) : anchorPoint(B, ca)) : b,
  );
}

const outlineOf = (it: Item): Outline => (it.type === 'shape' && (it.data.kind === 'ellipse' || it.data.kind === 'diamond') ? it.data.kind : 'rect');
const inside = (p: Pt, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/**
 * Was einer rechtwinklig geführten Linie im Weg stehen kann: feste Elemente in der Nähe (außer ihren eigenen Enden)
 * und – als Flächen, die sie nur ungern durchquert – Rahmen, in denen keines ihrer Enden liegt.
 */
function solidsFor(items: Record<string, Item>, A: Item | undefined, B: Item | undefined, a: Pt, b: Pt): { solids: Rect[]; soft: Rect[] } {
  const ra: Rect = A ?? { x: a.x, y: a.y, w: 0, h: 0 };
  const rb: Rect = B ?? { x: b.x, y: b.y, w: 0, h: 0 };
  const pad = 160;
  const x1 = Math.min(ra.x, rb.x) - pad;
  const y1 = Math.min(ra.y, rb.y) - pad;
  const x2 = Math.max(ra.x + ra.w, rb.x + rb.w) + pad;
  const y2 = Math.max(ra.y + ra.h, rb.y + rb.h) + pad;
  const ca = centerOf(ra);
  const cb = centerOf(rb);
  const out: Rect[] = [];
  const soft: Rect[] = [];
  for (const id in items) {
    const it = items[id];
    if (it.x > x2 || it.x + it.w < x1 || it.y > y2 || it.y + it.h < y1) continue;
    if (it.type === 'frame') {
      if (!inside(ca, it) && !inside(cb, it) && soft.length < 40) soft.push(it);
      continue;
    }
    if (it === A || it === B || !canConnect(it)) continue;
    // Was unter oder auf einem der Enden liegt, lässt sich nicht umgehen
    if (inside(ca, it) || inside(cb, it) || inside(centerOf(it), ra) || inside(centerOf(it), rb)) continue;
    out.push(it);
  }
  if (out.length > 120) {
    // Sehr volle Boards: nur die nächsten Nachbarn zählen, sonst wird die Wegsuche zu teuer
    const mx = (ca.x + cb.x) / 2;
    const my = (ca.y + cb.y) / 2;
    const dist = (r: Rect) => Math.abs(r.x + r.w / 2 - mx) + Math.abs(r.y + r.h / 2 - my);
    out.sort((p, q) => dist(p) - dist(q));
    out.length = 120;
  }
  return { solids: out, soft };
}

export interface LineSpec {
  from: string | null;
  to: string | null;
  /** Feld einer Tabelle, an dessen Zeile das Ende ansetzt (ER-Modell) */
  fromField?: string | null;
  toField?: string | null;
  route?: Route | null;
  flow?: Flow | null;
  bend?: number | null;
  /** Selbst gesetzte Knicke in Board-Koordinaten – der Weg läuft durch sie hindurch */
  bends?: Pt[] | null;
}

// ───────── Selbst gesetzte Knicke ─────────
// `data.bends` hält die Knicke wie `a`, `b` und `pts` relativ zur linken oberen Ecke der Linie. Wer eine Linie
// verschiebt, verschiebt ihre Knicke mit; wer ihren Weg neu rechnet, rechnet die Knicke auf die neue Ecke um.

/** Selbst gesetzte Knicke einer Linie in Board-Koordinaten (leer, wenn sie automatisch geführt wird). */
export function bendsOf(line: Item): Pt[] {
  const raw: unknown = line.data.bends;
  if (!Array.isArray(raw) || raw.length < 2) return [];
  const out: Pt[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const x = Number(raw[i]);
    const y = Number(raw[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push({ x: line.x + x, y: line.y + y });
  }
  return out;
}

/** Knicke zum Speichern: relativ zur Ecke `at` der Linie (null, wenn es keine gibt). */
export const relBends = (bends: Pt[], at: { x: number; y: number }): number[] | null =>
  bends.length ? bends.flatMap((p) => [r1(p.x - at.x), r1(p.y - at.y)]) : null;

/** Daten einer Linie, die eine neue Geometrie bekommt – Knicke bleiben auf dem Board, wo sie waren. */
export function geoData(line: Item, g: LineGeo, bends: Pt[] = bendsOf(line)): Record<string, any> {
  const hadPath = Array.isArray(line.data.pts) && line.data.pts.length > 0;
  return {
    a: g.a, b: g.b,
    ...(g.pts || hadPath ? { pts: g.pts } : {}),
    ...(bends.length || line.data.bends ? { bends: relBends(bends, g) } : {}),
  };
}

const KNEE = 24;

/**
 * Neue Knicke, wenn man das Stück `k` des Weges `path` (Board-Koordinaten) einer rechtwinkligen Linie quer zu
 * seiner Richtung um (dx, dy) zieht. Hängt das Stück an einem Element und lässt sich dort nicht weiter schieben,
 * bekommt es einen kurzen Ansatz – so wandert es trotzdem mit.
 */
export function moveSegment(items: Record<string, Item>, line: Item, path: Pt[], k: number, dx: number, dy: number): Pt[] {
  const m = path.length - 1;
  if (k < 0 || k >= m) return bendsOf(line);
  const p = path[k];
  const q = path[k + 1];
  const horizontal = Math.abs(p.y - q.y) < 0.5;
  const d = horizontal ? dy : dx;
  const shift = (pt: Pt): Pt => (horizontal ? { x: pt.x, y: pt.y + d } : { x: pt.x + d, y: pt.y });
  const along = (pt: Pt) => (horizontal ? pt.y : pt.x);
  // Kann das Ende an seinem Element mitrutschen?
  const slides = (end: 'a' | 'b') => {
    const id = end === 'a' ? line.data.from : line.data.to;
    const it = id ? items[id] : undefined;
    if (!it) return false;
    if ((end === 'a' ? line.data.fromField : line.data.toField) && fieldRowY(it, end === 'a' ? line.data.fromField : line.data.toField) !== null) return false;
    const side = horizontal ? 0 : 1;
    const [lo, hi] = portSpan(it, side, outlineOf(it));
    const c = along(end === 'a' ? p : q) + d;
    return c >= lo && c <= hi;
  };
  // Ansatz am Ende: ein Stück gerade aus dem Element heraus, dann quer zur neuen Lage
  const stub = (from: Pt, toward: Pt): Pt[] => {
    const len = Math.min(KNEE, Math.hypot(toward.x - from.x, toward.y - from.y) / 3);
    const sx = Math.sign(toward.x - from.x);
    const sy = Math.sign(toward.y - from.y);
    const out = horizontal ? { x: from.x + sx * len, y: from.y } : { x: from.x, y: from.y + sy * len };
    return [out, shift(out)];
  };
  const head: Pt[] = [];
  const tail: Pt[] = [];
  const bends = path.slice(1, -1).map((pt) => ({ ...pt }));
  if (k === 0) {
    if (!slides('a')) head.push(...stub(p, q));
  } else bends[k - 1] = shift(bends[k - 1]);
  if (k + 1 === m) {
    if (!slides('b')) tail.push(...stub(q, p).reverse());
  } else bends[k] = shift(bends[k]);
  // Eine einzige gerade Strecke: ein Knick in ihrer Mitte hält die neue Lage fest
  if (m === 1 && !head.length && !tail.length) return [shift({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })];
  return [...head, ...bends, ...tail];
}

/**
 * Geometrie einer Linie aus der aktuellen Lage der Elemente: gerade von Rand zu Rand oder – bei `route: 'elbow'` –
 * rechtwinklig um alles herum, was im Weg steht. `a` und `b` sind die Lage loser Enden.
 */
export function routeGeometry(items: Record<string, Item>, spec: LineSpec, a: Pt, b: Pt): LineGeo {
  if (spec.bends?.length) return pathGeometry(bentFor(items, spec, a, b));
  if (spec.route !== 'elbow') {
    return connectorGeometry(items, spec.from && items[spec.from] ? spec.from : null, spec.to && items[spec.to] ? spec.to : null, a, b, { from: spec.fromField, to: spec.toField });
  }
  return pathGeometry(elbowFor(items, spec, a, b));
}

/** Ende einer Linie für die Wegsuche: Element (mit Kontur und Feld-Zeile) oder loser Punkt. */
function routeEnd(it: Item | undefined, field: string | null | undefined, pt: Pt): RouteEnd {
  if (!it) return { rect: null, pt };
  const row = fieldRowY(it, field);
  return { rect: it, pt, outline: outlineOf(it), ...(row !== null ? { row } : {}) };
}

/** Weg einer Linie durch ihre selbst gesetzten Knicke. */
function bentFor(items: Record<string, Item>, spec: LineSpec, a: Pt, b: Pt): Pt[] {
  const A = spec.from ? items[spec.from] : undefined;
  const B = spec.to ? items[spec.to] : undefined;
  return throughPath(routeEnd(A, spec.fromField, a), routeEnd(B, spec.toField, b), spec.bends!, spec.route === 'elbow');
}

/** Eckpunkte des rechtwinkligen Weges einer Linie in Board-Koordinaten. */
function elbowFor(items: Record<string, Item>, spec: LineSpec, a: Pt, b: Pt): Pt[] {
  const A = spec.from ? items[spec.from] : undefined;
  const B = spec.to ? items[spec.to] : undefined;
  const { solids, soft } = solidsFor(items, A, B, a, b);
  const rowA = A ? fieldRowY(A, spec.fromField) : null;
  const rowB = B ? fieldRowY(B, spec.toField) : null;
  return elbowPath(
    { rect: A ?? null, pt: a, outline: A ? outlineOf(A) : 'rect', ...(rowA !== null ? { row: rowA } : {}) },
    { rect: B ?? null, pt: b, outline: B ? outlineOf(B) : 'rect', ...(rowB !== null ? { row: rowB } : {}) },
    solids,
    { soft, flow: spec.flow === 'right' || spec.flow === 'down' ? spec.flow : undefined, bend: typeof spec.bend === 'number' ? spec.bend : undefined },
  );
}

/**
 * Führt mehrere Linien auf einmal: jede für sich um die Hindernisse herum, danach rücken Strecken auseinander, die
 * übereinanderliegen, ohne zusammenzugehören. So sieht ein ganzes Diagramm aufgeräumt aus – einzelne Linien, die
 * später ihren Elementen folgen, rechnen wieder für sich allein.
 */
export function routeLines(items: Record<string, Item>, ids: string[]): Map<string, LineGeo> {
  const out = new Map<string, LineGeo>();
  const wires: (Wire & { id: string })[] = [];
  for (const id of ids) {
    const line = items[id];
    if (line?.type !== 'line') continue;
    const spec = specOf(line, items);
    const ends = lineEnds(line);
    if (spec.route !== 'elbow' || spec.bends?.length) out.set(id, routeGeometry(items, spec, ends.a, ends.b));
    else wires.push({ id, from: spec.from, to: spec.to, pts: elbowFor(items, spec, ends.a, ends.b) });
  }
  spread(items, wires, new Set(ids));
  for (const w of wires) out.set(w.id, pathGeometry(w.pts));
  return out;
}

const boxOfPts = (wires: Wire[]): Rect | null => {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const w of wires) for (const p of w.pts) {
    x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y);
  }
  return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
};

/**
 * Hält frisch geführte Pfeile von allen anderen in ihrer Nähe fern (`WIRE_GAP`) – die liegen schon auf dem Board
 * oder sind selbst gebogen und bleiben, wie sie sind. Pfeile mit demselben Ziel laufen zusammen.
 */
function spread(items: Record<string, Item>, wires: Wire[], skip: Set<string>) {
  if (!wires.length) return;
  const box = boxOfPts(wires)!;
  const pad = WIRE_GAP * 3;
  const x1 = box.x - pad, y1 = box.y - pad, x2 = box.x + box.w + pad, y2 = box.y + box.h + pad;
  const fixed: Wire[] = [];
  const walls: Rect[] = [];
  for (const id in items) {
    const it = items[id];
    if (it.x > x2 || it.x + it.w < x1 || it.y > y2 || it.y + it.h < y1) continue;
    if (it.type === 'line') {
      if (!skip.has(id)) fixed.push({ from: it.data.from ?? null, to: it.data.to ?? null, pts: linePath(it), fixed: true });
    } else if (canConnect(it)) {
      walls.push({ x: it.x - 4, y: it.y - 4, w: it.w + 8, h: it.h + 8 });
    }
  }
  untangle([...wires, ...fixed], { walls });
}

/** Linien, deren Weg in `ops` ausdrücklich mitgegeben wurde – die rechnet danach niemand neu. */
export function routedIds(ops: Op[]): Set<string> {
  const set = new Set<string>();
  for (const op of ops) {
    if (op.op === 'patch' && Array.isArray(op.patch.data?.pts)) set.add(op.id);
    else if (op.op === 'put' && op.item.type === 'line' && Array.isArray(op.item.data.pts)) set.add(op.item.id);
  }
  return set;
}

/** Wie eine Linie geführt wird, aus ihren Daten (nur Enden an Elementen, die es noch gibt). */
export const lineSpec = (line: Item, items: Record<string, Item>): LineSpec => ({
  from: line.data.from && items[line.data.from] ? line.data.from : null,
  to: line.data.to && items[line.data.to] ? line.data.to : null,
  fromField: line.data.fromField ?? null,
  toField: line.data.toField ?? null,
  route: routeOf(line), flow: line.data.flow, bend: line.data.bend,
  bends: bendsOf(line),
});
const specOf = lineSpec;

const sameList = (p: unknown, q: number[] | null) => {
  const list = Array.isArray(p) && p.length ? p : null;
  if (!list || !q) return list === q;
  return list.length === q.length && list.every((v, i) => v === q[i]);
};

/**
 * Änderungen, die angedockte Linien nachziehen, nachdem sich die Elemente in `changed` bewegt haben.
 * Linien in `keep` haben ihren Weg gerade ausdrücklich bekommen und bleiben, wie sie sind.
 */
export function connectorOps(items: Record<string, Item>, changed: Set<string>, keep?: Set<string>): Op[] {
  const out: Op[] = [];
  const todo: { line: Item; data: Record<string, any>; g?: LineGeo; wire?: Wire }[] = [];
  for (const id in items) {
    const line = items[id];
    if (line.type !== 'line' || keep?.has(id)) continue;
    const from: string | null = line.data.from ?? null;
    const to: string | null = line.data.to ?? null;
    const hasPath = Array.isArray(line.data.pts) && line.data.pts.length > 0;
    const bent = Array.isArray(line.data.bends) && line.data.bends.length >= 2;
    if (!from && !to) {
      // Lose Linien rechnen nur neu, wenn sich ihre Führung geändert hat (gerade ↔ rechtwinklig, Knicke)
      if (!changed.has(id) || (!bent && (routeOf(line) === 'elbow') === hasPath && !(hasPath && line.data.bends === null))) continue;
    } else if (!changed.has(id) && !(from && changed.has(from)) && !(to && changed.has(to))) {
      continue;
    }
    const data: Record<string, any> = {};
    // Angedocktes Objekt gelöscht → Ende bleibt stehen, wo es war
    if (from && !items[from]) data.from = null;
    if (to && !items[to]) data.to = null;
    const spec = specOf(line, items);
    const ends = lineEnds(line);
    if (spec.route === 'elbow' && !spec.bends?.length) todo.push({ line, data, wire: { from: spec.from, to: spec.to, pts: elbowFor(items, spec, ends.a, ends.b) } });
    else todo.push({ line, data, g: routeGeometry(items, spec, ends.a, ends.b) });
  }
  // Neu geführte Pfeile halten Abstand zu allen anderen in der Nähe
  const wires = todo.flatMap((t) => (t.wire ? [t.wire] : []));
  spread(items, wires, new Set(todo.map((t) => t.line.id)));
  for (const { line, data, g: geo, wire } of todo) {
    const g = geo ?? pathGeometry(wire!.pts);
    const same = g.x === line.x && g.y === line.y && g.w === line.w && g.h === line.h &&
      g.a[0] === line.data.a?.[0] && g.a[1] === line.data.a?.[1] && g.b[0] === line.data.b?.[0] && g.b[1] === line.data.b?.[1] &&
      sameList(line.data.pts, g.pts);
    if (same && !Object.keys(data).length) continue;
    // `pts` nur anfassen, wo es Eckpunkte gibt oder gab – gerade Linien bleiben so schlank wie bisher
    out.push({ op: 'patch', id: line.id, patch: same ? { data } : { x: g.x, y: g.y, w: g.w, h: g.h, data: { ...data, ...geoData(line, g) } } });
  }
  return out;
}

/** IDs, deren Lage oder Verbindung sich durch `ops` geändert hat. */
export function touchedIds(ops: Op[]): Set<string> {
  const set = new Set<string>();
  for (const op of ops) {
    if (op.op === 'put') set.add(op.item.id);
    else if (op.op === 'del') set.add(op.id);
    else if (op.patch.x !== undefined || op.patch.y !== undefined || op.patch.w !== undefined || op.patch.h !== undefined ||
      op.patch.data?.from !== undefined || op.patch.data?.to !== undefined || op.patch.data?.a !== undefined || op.patch.data?.b !== undefined ||
      op.patch.data?.route !== undefined || op.patch.data?.flow !== undefined || op.patch.data?.bend !== undefined || op.patch.data?.bends !== undefined ||
      // Formen haben je nach Art eine andere Kontur – daran setzen die Pfeile an
      op.patch.data?.kind !== undefined ||
      // Tabellen: Felder verschieben die Zeilen, an denen Beziehungen ansetzen
      op.patch.data?.fields !== undefined || op.patch.data?.fromField !== undefined || op.patch.data?.toField !== undefined) set.add(op.id);
  }
  return set;
}

/** Liegt der Mittelpunkt von `it` im Rahmen `f`? */
export const insideFrame = (it: Rect, f: Rect) => {
  const cx = it.x + it.w / 2;
  const cy = it.y + it.h / 2;
  return cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h;
};

// ───────── Gruppen ─────────
// Ein Rahmen ist eine Gruppe: Alles, dessen Mitte darin liegt, gehört dazu – und Rahmen, die ganz darin liegen,
// samt ihrem Inhalt. Die Gruppe bewegt sich zusammen und zählt beim Ausrichten und Anordnen als ein Objekt.

const area = (r: Rect) => r.w * r.h;

/** Liegt der Rahmen `g` ganz im (größeren) Rahmen `f`? */
const frameInFrame = (g: Rect, f: Rect) =>
  area(g) < area(f) && g.x >= f.x - 2 && g.y >= f.y - 2 && g.x + g.w <= f.x + f.w + 2 && g.y + g.h <= f.y + f.h + 2;

/** Gehört `it` zur Gruppe des Rahmens `f`? */
export const inGroup = (it: Item, f: Item) =>
  it.id !== f.id && f.type === 'frame' && (it.type === 'frame' ? frameInFrame(it, f) : insideFrame(it, f));

/** Die Gruppe, zu der `it` direkt gehört: der kleinste Rahmen um es herum – oder null. */
export function groupOf(it: Item, items: Record<string, Item>): Item | null {
  let best: Item | null = null;
  for (const key in items) {
    const f = items[key];
    if (f.type === 'frame' && inGroup(it, f) && (!best || area(f) < area(best))) best = f;
  }
  return best;
}

/** Alle Gruppen um `it` herum, von innen nach außen. */
export function groupsOf(it: Item, items: Record<string, Item>): Item[] {
  const out: Item[] = [];
  for (const key in items) if (items[key].type === 'frame' && inGroup(it, items[key])) out.push(items[key]);
  return out.sort((a, b) => area(a) - area(b));
}

/** Rahmen nehmen beim Verschieben ihre ganze Gruppe mit – auch Rahmen darin samt deren Inhalt. */
export function withFrameChildren(sel: string[], items: Record<string, Item>): string[] {
  const set = new Set(sel);
  for (const id of sel) {
    const f = items[id];
    if (f?.type !== 'frame') continue;
    for (const key in items) if (!set.has(key) && inGroup(items[key], f)) set.add(key);
  }
  return [...set];
}

/**
 * Die Einheiten einer Auswahl fürs Ausrichten, Verteilen und Anordnen: Ein ausgewählter Rahmen zählt samt Inhalt
 * als ein Objekt, was in ihm liegt, wird nicht einzeln verschoben. Angedockte Linien folgen ihren Objekten von selbst.
 */
export function unitsOf(ids: string[], items: Record<string, Item>): Item[] {
  const list = [...new Set(ids)].map((id) => items[id]).filter((it) => it && !(it.type === 'line' && (it.data.from || it.data.to)));
  const frames = list.filter((it) => it.type === 'frame');
  return list.filter((it) => !frames.some((f) => inGroup(it, f)));
}

/** Rand, mit dem ein neuer Gruppen-Rahmen seinen Inhalt umschließt (oben Platz zum Atmen unter dem Titel). */
export const GROUP_PAD = 32;
export const GROUP_TOP = 40;

/** Lage eines Rahmens, der `list` mit Rand umschließt. */
export function wrapRect(list: Rect[]): Rect | null {
  if (!list.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of list) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: r1(x1 - GROUP_PAD), y: r1(y1 - GROUP_TOP), w: r1(x2 - x1 + 2 * GROUP_PAD), h: r1(y2 - y1 + GROUP_TOP + GROUP_PAD) };
}

// ───────── Linien zeichnen ─────────
// Board (items.tsx) und Export (server/export) zeichnen Linien aus derselben Rechnung – so sieht beides gleich aus.

/** Linienzug mit abgerundeten Ecken (für rechtwinklig geführte Pfeile) als SVG-Pfad. */
export function roundedPath(p: Pt[], radius: number): string {
  if (!p.length) return '';
  let d = `M${p[0].x},${p[0].y}`;
  for (let i = 1; i + 1 < p.length; i++) {
    const before = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
    const after = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y);
    const r = Math.min(radius, before / 2, after / 2);
    if (r < 1) {
      d += ` L${p[i].x},${p[i].y}`;
      continue;
    }
    const x1 = p[i].x - ((p[i].x - p[i - 1].x) / before) * r;
    const y1 = p[i].y - ((p[i].y - p[i - 1].y) / before) * r;
    const x2 = p[i].x + ((p[i + 1].x - p[i].x) / after) * r;
    const y2 = p[i].y + ((p[i + 1].y - p[i].y) / after) * r;
    d += ` L${x1},${y1} Q${p[i].x},${p[i].y} ${x2},${y2}`;
  }
  const last = p[p.length - 1];
  return `${d} L${last.x},${last.y}`;
}

export interface LineDrawing {
  /** Alle Eckpunkte, relativ zur linken oberen Ecke der Linie */
  pts: Pt[];
  /** Der gezeichnete Linienzug – bei einem Pfeil endet er in der Spitze, nicht an ihrem Ende */
  shown: Pt[];
  /** Die drei Ecken der Pfeilspitze – null bei einer Linie ohne Spitze */
  head: Pt[] | null;
  width: number;
}

const pair = (v: unknown, fallback: number[]): number[] => (Array.isArray(v) && v.length >= 2 ? v : fallback);

/** Was von einer Linie zu sehen ist: Linienzug, Pfeilspitze und Strichstärke. */
export function lineDrawing(item: Item): LineDrawing {
  // Eine gerade Linie hat nur Anfang und Ende; eine rechtwinklig geführte bringt ihre Eckpunkte mit
  const raw: unknown[] = Array.isArray(item.data.pts) && item.data.pts.length >= 4
    ? item.data.pts
    : [...pair(item.data.a, [0, 0]), ...pair(item.data.b, [item.w, item.h])];
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) pts.push({ x: Number(raw[i]) || 0, y: Number(raw[i + 1]) || 0 });
  const width = Number(item.data.width) || 3;
  if (!item.data.arrow || pts.length < 2) return { pts, shown: pts, head: null, width };
  const b = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const ang = Math.atan2(b.y - prev.y, b.x - prev.x);
  const len = Math.max(13, width * 4.5);
  const spread = 0.44;
  const head = [
    b,
    { x: b.x - len * Math.cos(ang - spread), y: b.y - len * Math.sin(ang - spread) },
    { x: b.x - len * Math.cos(ang + spread), y: b.y - len * Math.sin(ang + spread) },
  ];
  // Die Linie endet in der Pfeilspitze, nicht an ihrer Spitze
  const back = Math.min(len * 0.7, Math.hypot(b.x - prev.x, b.y - prev.y));
  return { pts, shown: [...pts.slice(0, -1), { x: b.x - back * Math.cos(ang), y: b.y - back * Math.sin(ang) }], head, width };
}
