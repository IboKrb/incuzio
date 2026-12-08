// Diagramme anordnen und aufräumen: Was mit Pfeilen zusammenhängt, kommt in Ebenen in Leserichtung, Rahmen werden
// zu Gruppen oder Bahnen, Pfeile laufen rechtwinklig. Was nicht verbunden ist, bleibt, wie es ist, und rückt
// höchstens als Ganzes nach, damit Abstände erhalten bleiben und nichts übereinanderliegt.
// Reine Geometrie – die App nutzt sie für den Knopf „Aufräumen“, der Server für API, MCP und Claude.
import type { Item, Op } from './types.ts';
import { canConnect, inGroup, insideFrame, r1, routeLines } from './geometry.ts';
import { wireColors } from './wire-colors.ts';
import { layered, rankGraph } from './layout.ts';
import type { Dir, Rect } from './layout.ts';

const PAD = 32;
/** Platz für den Titel oben in einem Rahmen */
const HEAD = 56;
const NODE_GAP = 40;
const LANE_GAP = 20;

const area = (r: Rect) => r.w * r.h;
const boxOf = (list: Rect[]): Rect | null => {
  if (!list.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of list) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
};
const hit = (a: Rect, b: Rect, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

// ───────────────────────── Ein Diagramm anordnen ─────────────────────────

export interface DNode {
  id: string;
  w: number;
  h: number;
  /** Gruppe (Rahmen), in der der Knoten liegt */
  group?: string;
  /** Bisherige Lage – entscheidet die Reihenfolge, wo die Pfeile sie offen lassen */
  at?: { x: number; y: number };
}
export interface DEdge { from: string; to: string; /** Länge der Beschriftung in Zeichen */ label?: number }
export interface DGroup { id: string; at?: { x: number; y: number } }
export interface Arranged {
  nodes: Map<string, Rect>;
  /** Rahmen der Gruppen */
  groups: Map<string, Rect>;
  w: number;
  h: number;
  dir: Dir;
  /** Die Gruppen sind Bahnen quer zur Leserichtung geworden */
  lanes: boolean;
}

/** Ordnet lose Kästen als Reihe mit Umbruch an und gibt die belegte Fläche zurück. */
function shelf(list: { id: string; w: number; h: number }[], maxW: number, out: Map<string, Rect>, y0: number) {
  let x = 0;
  let y = 0;
  let rowH = 0;
  let w = 0;
  for (const b of list) {
    if (x > 0 && x + b.w > maxW) {
      x = 0;
      y += rowH + 24;
      rowH = 0;
    }
    out.set(b.id, { x, y: y0 + y, w: b.w, h: b.h });
    x += b.w + 24;
    rowH = Math.max(rowH, b.h);
    w = Math.max(w, x - 24);
  }
  return { w, h: list.length ? y + rowH : 0 };
}

/** Abstand zwischen zwei Ebenen: genug Platz für den Knick und die längste Beschriftung auf den Pfeilen. */
const rankGapFor = (edges: DEdge[], dir: Dir) => {
  const longest = Math.max(0, ...edges.map((e) => e.label ?? 0));
  return dir === 'right' ? Math.min(240, Math.max(76, longest * 6.6 + 40)) : longest ? 88 : 72;
};

/** Hat der gerichtete Graph einen Kreis? */
function cyclic(count: number, pairs: [number, number][]): boolean {
  const indeg = new Array<number>(count).fill(0);
  const out: number[][] = Array.from({ length: count }, () => []);
  for (const [u, v] of pairs) {
    out[u].push(v);
    indeg[v]++;
  }
  const queue = indeg.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0);
  let seen = 0;
  while (queue.length) {
    const v = queue.pop()!;
    seen++;
    for (const w of out[v]) if (--indeg[w] === 0) queue.push(w);
  }
  return seen < count;
}

/** Alle Reihenfolgen von 0…n−1, die ursprüngliche zuerst. */
function* permutations(n: number): Generator<number[]> {
  const a = Array.from({ length: n }, (_, i) => i);
  const c = new Array<number>(n).fill(0);
  yield [...a];
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const k = i % 2 ? c[i] : 0;
      [a[k], a[i]] = [a[i], a[k]];
      yield [...a];
      c[i]++;
      i = 0;
    } else {
      c[i] = 0;
      i++;
    }
  }
}

/**
 * Ordnet ein Diagramm aus Knoten, Pfeilen und (optional) Gruppen an. Das Ergebnis beginnt bei (0, 0).
 *   • ohne Gruppen: Ebenen in Leserichtung
 *   • Gruppen, die der Fluss der Reihe nach durchläuft (Client → Server → Datenbank): jede Gruppe für sich in
 *     Ebenen, dann die Gruppen untereinander
 *   • Gruppen, zwischen denen der Ablauf hin- und herwechselt (wer macht wann was): Die Gruppen werden zu Bahnen
 *     quer zur Leserichtung, die Schritte stehen in der Reihenfolge des Ablaufs – jeder in seiner Bahn.
 * `straight` sagt, dass die Pfeile gerade von Mitte zu Mitte laufen werden: Dann rücken Knoten zur Seite, durch die
 * sonst ein langer Pfeil schneiden würde. Rechtwinklig geführte Pfeile suchen sich ihren Weg selbst.
 */
export function arrangeDiagram(nodes: DNode[], edges: DEdge[], groups: DGroup[], dir: Dir, straight = false): Arranged {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = edges.filter((e) => byId.has(e.from) && byId.has(e.to) && e.from !== e.to);
  const used = groups.filter((g) => nodes.some((n) => n.group === g.id));
  const usedIds = new Set(used.map((g) => g.id));
  const groupOf = (id: string) => {
    const g = byId.get(id)!.group;
    return g !== undefined && usedIds.has(g) ? g : undefined;
  };
  const size = (n: DNode) => ({ id: n.id, w: n.w, h: n.h });
  const gap = rankGapFor(links, dir);
  const linked = new Set(links.flatMap((e) => [e.from, e.to]));
  const out: Arranged = { nodes: new Map(), groups: new Map(), w: 0, h: 0, dir, lanes: false };

  if (!used.length) {
    const res = layered(nodes.map(size), links, dir, gap, NODE_GAP, { straight });
    for (const [id, p] of res.pos) out.nodes.set(id, { ...p, w: byId.get(id)!.w, h: byId.get(id)!.h });
    out.w = res.w;
    out.h = res.h;
    return out;
  }

  // Wechselt der Ablauf zwischen den Gruppen hin und her? Dann helfen nur Bahnen.
  const ids = nodes.map((n) => n.id);
  const blockOf = (id: string) => (groupOf(id) !== undefined ? `g:${groupOf(id)}` : `n:${id}`);
  const blocks = [...new Set(ids.map(blockOf))];
  const blockAt = new Map(blocks.map((b, i) => [b, i]));
  const { dag } = rankGraph(ids, links);
  const weave = cyclic(blocks.length, dag
    .map(([u, v]): [number, number] => [blockAt.get(blockOf(ids[u]))!, blockAt.get(blockOf(ids[v]))!])
    .filter(([u, v]) => u !== v));

  if (!weave) {
    const inner = (g: string, bias?: Map<string, number>) => {
      const mine = nodes.filter((n) => groupOf(n.id) === g);
      const own = mine.filter((n) => linked.has(n.id));
      const loose = mine.filter((n) => !linked.has(n.id));
      const sub = layered(own.map(size), links.filter((e) => groupOf(e.from) === g && groupOf(e.to) === g), dir, gap, NODE_GAP, { straight, bias });
      const rects = new Map<string, Rect>();
      for (const [id, p] of sub.pos) rects.set(id, { ...p, w: byId.get(id)!.w, h: byId.get(id)!.h });
      // Was in der Gruppe liegt, aber an keinem Pfeil hängt (Notizen, Erläuterungen), kommt geordnet darunter
      const extra = shelf(loose.map(size), Math.max(sub.w, 560), rects, own.length ? sub.h + 32 : 0);
      const w = Math.max(sub.w, extra.w);
      const h = (own.length ? sub.h : 0) + (loose.length ? (own.length ? 32 : 0) + extra.h : 0);
      return { rects, w: Math.max(240, w + 2 * PAD), h: h + HEAD + PAD, slack: Math.max(0, 240 - (w + 2 * PAD)) / 2 };
    };
    const between = links.map((e) => ({ from: blockOf(e.from), to: blockOf(e.to) })).filter((e) => e.from !== e.to);
    const compose = (boxes: Map<string, ReturnType<typeof inner>>) => {
      const outer = layered(
        blocks.map((b) => (b[0] === 'g' ? { id: b, w: boxes.get(b.slice(2))!.w, h: boxes.get(b.slice(2))!.h } : { ...size(byId.get(b.slice(2))!), id: b })),
        between, dir, gap + 48, 56, { straight },
      );
      const res: Arranged = { nodes: new Map(), groups: new Map(), w: outer.w, h: outer.h, dir, lanes: false };
      for (const b of blocks) {
        const at = outer.pos.get(b)!;
        const id = b.slice(2);
        if (b[0] === 'n') {
          res.nodes.set(id, { ...at, w: byId.get(id)!.w, h: byId.get(id)!.h });
          continue;
        }
        const box = boxes.get(id)!;
        res.groups.set(id, { ...at, w: box.w, h: box.h });
        for (const [n, r] of box.rects) res.nodes.set(n, { x: at.x + PAD + box.slack + r.x, y: at.y + HEAD + r.y, w: r.w, h: r.h });
      }
      return res;
    };
    // Erster Durchgang ohne Vorgabe; im zweiten richten sich die Knoten jeder Gruppe nach ihren Nachbarn außerhalb
    let boxes = new Map(used.map((g) => [g.id, inner(g.id)]));
    const first = compose(boxes);
    const cross = (id: string) => {
      const r = first.nodes.get(id)!;
      return dir === 'right' ? r.y + r.h / 2 : r.x + r.w / 2;
    };
    const outside = new Map<string, number[]>();
    for (const e of links) {
      if (blockOf(e.from) === blockOf(e.to)) continue;
      for (const [me, other] of [[e.from, e.to], [e.to, e.from]]) {
        if (groupOf(me) === undefined) continue;
        if (!outside.has(me)) outside.set(me, []);
        outside.get(me)!.push(cross(other));
      }
    }
    if (!outside.size) return first;
    const bias = new Map([...outside].map(([id, list]) => [id, list.reduce((s, v) => s + v, 0) / list.length]));
    boxes = new Map(used.map((g) => [g.id, inner(g.id, bias)]));
    return compose(boxes);
  }

  // ── Bahnen ──
  out.lanes = true;
  const own = nodes.filter((n) => linked.has(n.id));
  const { rank } = rankGraph(own.map((n) => n.id), links);
  const main = (n: DNode) => (dir === 'right' ? n.w : n.h);
  const cross = (n: DNode) => (dir === 'right' ? n.h : n.w);
  const was = (v: { at?: { x: number; y: number } }, i: number) => (v.at ? (dir === 'right' ? v.at.y : v.at.x) : i);
  // Je Gruppe eine Bahn; freie Knoten teilen sich eine ohne Rahmen
  const laneIds: (string | null)[] = used.map((g, i) => ({ g, key: was(g, i) })).sort((a, b) => a.key - b.key).map((x) => x.g.id);
  if (own.some((n) => groupOf(n.id) === undefined)) laneIds.push(null);
  const laneOf = (id: string) => laneIds.indexOf(groupOf(id) ?? null);
  // Reihenfolge der Bahnen: so, dass die Pfeile zwischen ihnen möglichst kurz bleiben
  const hops = links.map((e) => [laneOf(e.from), laneOf(e.to)]).filter(([a, b]) => a !== b);
  let order = laneIds.map((_, i) => i);
  if (laneIds.length > 2 && laneIds.length <= 7) {
    let best = Infinity;
    for (const perm of permutations(laneIds.length)) {
      const place = new Array<number>(perm.length);
      perm.forEach((lane, i) => (place[lane] = i));
      const cost = hops.reduce((s, [a, b]) => s + Math.abs(place[a] - place[b]), 0);
      if (cost < best) {
        best = cost;
        order = perm;
      }
    }
  }
  // Zellen: Bahn × Ebene
  const ranks = [...new Set(rank)].sort((a, b) => a - b);
  const col = new Map(ranks.map((r, i) => [r, i]));
  const cells = new Map<string, DNode[]>();
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  own.forEach((n, i) => {
    const k = `${laneOf(n.id)}:${col.get(rank[i])}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(n);
  });
  for (const list of cells.values()) list.sort((a, b) => was(a, index.get(a.id)!) - was(b, index.get(b.id)!));
  const stack = (list: DNode[]) => list.reduce((s, n) => s + cross(n), 0) + NODE_GAP * Math.max(0, list.length - 1);
  const band = ranks.map((_, c) => Math.max(0, ...own.filter((_n, i) => col.get(rank[i]) === c).map(main)));
  const bandAt: number[] = [];
  let at = 0;
  band.forEach((s, c) => {
    bandAt[c] = at;
    at += s + gap;
  });
  let length = Math.max(0, at - gap);
  // Was in einer Gruppe liegt, aber an keinem Pfeil hängt, kommt ans Ende seiner Bahn
  const loose = new Map<string, DNode[]>();
  for (const n of nodes) {
    const g = groupOf(n.id);
    if (linked.has(n.id) || g === undefined) continue;
    if (!loose.has(g)) loose.set(g, []);
    loose.get(g)!.push(n);
  }
  const looseAt = length + (loose.size ? gap : 0);
  if (loose.size) length = looseAt + Math.max(...[...loose.values()].flatMap((l) => l.map(main)));

  const put = (n: DNode, m: number, c: number) => out.nodes.set(n.id, dir === 'right' ? { x: m, y: c, w: n.w, h: n.h } : { x: c, y: m, w: n.w, h: n.h });
  const before = dir === 'right' ? HEAD : PAD; // Rand der Bahn vor ihrem Inhalt, quer zur Leserichtung
  const lead = dir === 'right' ? PAD : HEAD; // Rand in Leserichtung
  let offset = 0;
  for (const lane of order) {
    const g = laneIds[lane];
    const extra = g !== null ? loose.get(g) ?? [] : [];
    const innerSize = Math.max(48, stack(extra), ...ranks.map((_, c) => stack(cells.get(`${lane}:${c}`) ?? [])));
    const start = offset + (g !== null ? before : 0);
    ranks.forEach((_, c) => {
      const list = cells.get(`${lane}:${c}`) ?? [];
      let p = start + (innerSize - stack(list)) / 2;
      for (const n of list) {
        put(n, bandAt[c] + (band[c] - main(n)) / 2, p);
        p += cross(n) + NODE_GAP;
      }
    });
    let p = start + (innerSize - stack(extra)) / 2;
    for (const n of extra) {
      put(n, looseAt, p);
      p += cross(n) + NODE_GAP;
    }
    const total = innerSize + (g !== null ? before + PAD : 0);
    if (g !== null) {
      out.groups.set(g, dir === 'right'
        ? { x: -lead, y: offset, w: length + lead + PAD, h: total }
        : { x: offset, y: -lead, w: total, h: length + lead + PAD });
    }
    offset += total + LANE_GAP;
  }
  // Auf den Nullpunkt rücken
  const box = boxOf([...out.nodes.values(), ...out.groups.values()])!;
  for (const r of [...out.nodes.values(), ...out.groups.values()]) {
    r.x = Math.round(r.x - box.x);
    r.y = Math.round(r.y - box.y);
  }
  out.w = box.w;
  out.h = box.h;
  return out;
}

// ───────────────────────── Ein Board aufräumen ─────────────────────────

export interface TidyOptions {
  /** Nur diese Elemente aufräumen (Rahmen zählen samt Inhalt). Ohne Angabe: der ganze Bereich. */
  ids?: string[];
  /** Leserichtung der Diagramme. 'auto' nimmt links nach rechts und weicht nur bei sehr großen Diagrammen ab. */
  direction?: 'auto' | Dir;
  /** Führung der Pfeile in den aufgeräumten Diagrammen. 'keep' lässt sie, wie sie sind. */
  route?: 'elbow' | 'straight' | 'keep';
  /** Pfeile einfärben: vom selben Element ausgehend gleiche Farbe, sich kreuzende oder nebeneinander laufende verschieden. */
  colors?: boolean;
}

export interface TidyResult {
  ops: Op[];
  /** Zahl der neu angeordneten Diagramme */
  diagrams: number;
  /** Elemente, die verschoben oder in der Größe angepasst wurden */
  moved: string[];
  /** Verbindungen der aufgeräumten Diagramme */
  lines: string[];
  /** Fläche, die die aufgeräumten Diagramme jetzt einnehmen */
  bounds: Rect | null;
  /** Mit `colors`: Zahl der verwendeten Pfeilfarben */
  colors: number;
}

interface Diagram { frames: string[]; nodes: string[]; edges: DEdge[]; lines: string[] }

export function tidy(items: Record<string, Item>, opts: TidyOptions = {}): TidyResult {
  // Feste Reihenfolge: So kommen App und Server zum selben Ergebnis, egal in welcher Reihenfolge sie die Elemente gerade
  // halten – und weil sie nicht von der Lage abhängt, ändert ein zweiter Lauf nichts mehr
  const all = Object.values(items).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const frames = all.filter((it) => it.type === 'frame');
  // Rahmen, in denen andere Rahmen liegen, sind Hintergrund für mehrere Diagramme – keine Gruppe eines einzelnen
  const containers = frames.filter((f) => frames.some((g) => g !== f && area(g) < area(f) && insideFrame(g, f)));
  const containerIds = new Set(containers.map((f) => f.id));
  const groups = frames.filter((f) => !containerIds.has(f.id)).sort((a, b) => area(a) - area(b));
  /** Kleinster Rahmen, in dem ein Element liegt */
  const host = new Map<string, string>();
  for (const it of all) {
    if (it.type === 'frame') continue;
    // Angedockte Linien gehören zu ihren Elementen, nicht zu einem Rahmen
    if (it.type === 'line' && (it.data.from || it.data.to)) continue;
    const f = groups.find((g) => insideFrame(it, g));
    if (f) host.set(it.id, f.id);
  }

  // ── 1. Was gehört zusammen? ──
  let scope: Set<string> | null = null;
  if (opts.ids) {
    scope = new Set<string>();
    for (const id of opts.ids) {
      const it = items[id];
      if (!it) continue;
      // Rahmen werden immer als Ganzes aufgeräumt – ein Rahmen um mehrere Rahmen samt allem, was darin liegt
      scope.add(it.type === 'frame' ? id : host.get(id) ?? id);
      if (it.type === 'frame') for (const o of all) if (inGroup(o, it)) scope.add(o.type === 'frame' ? o.id : host.get(o.id) ?? o.id);
    }
  }
  const sup = (id: string) => host.get(id) ?? id;
  const nodes = all.filter((it) => canConnect(it) && (!scope || scope.has(sup(it.id))));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const links = all.filter((l) => l.type === 'line' && nodeIds.has(l.data.from) && nodeIds.has(l.data.to) && l.data.from !== l.data.to);

  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (parent.get(x) !== r) {
      const next = parent.get(x)!;
      parent.set(x, r);
      x = next;
    }
    return r;
  };
  for (const n of nodes) parent.set(sup(n.id), sup(n.id));
  for (const l of links) parent.set(find(sup(l.data.from)), find(sup(l.data.to)));
  const byRoot = new Map<string, Diagram>();
  for (const l of links) {
    const root = find(sup(l.data.from));
    if (!byRoot.has(root)) byRoot.set(root, { frames: [], nodes: [], edges: [], lines: [] });
    const d = byRoot.get(root)!;
    d.lines.push(l.id);
    d.edges.push({ from: l.data.from, to: l.data.to, label: typeof l.data.title === 'string' ? l.data.title.trim().length : 0 });
  }
  for (const n of nodes) {
    const d = byRoot.get(find(sup(n.id)));
    if (!d) continue;
    d.nodes.push(n.id);
    const f = host.get(n.id);
    if (f && !d.frames.includes(f)) d.frames.push(f);
  }
  const diagrams = [...byRoot.values()];
  if (!diagrams.length) return { ops: [], diagrams: 0, moved: [], lines: [], bounds: null, colors: 0 };

  // ── 2. Jedes Diagramm anordnen ──
  const placed = diagrams.map((d) => {
    // Bleiben die Pfeile gerade, muss die Anordnung ihnen den Weg frei halten
    const straight = opts.route === 'straight' || (opts.route === 'keep' && d.lines.some((id) => items[id].data.route !== 'elbow'));
    const run = (dir: Dir) => arrangeDiagram(
      d.nodes.map((id) => ({ id, w: items[id].w, h: items[id].h, group: host.get(id), at: items[id] })),
      d.edges, d.frames.map((id) => ({ id, at: items[id] })), dir, straight,
    );
    if (opts.direction === 'right' || opts.direction === 'down') return run(opts.direction);
    // Von selbst: von links nach rechts, solange das Diagramm dabei handlich bleibt – von oben nach unten nur,
    // wenn es so deutlich besser auf einen Bildschirm passt
    const right = run('right');
    if (right.w <= 1600 && right.h <= 1400) return right;
    const down = run('down');
    // Wie stark müsste man verkleinern, um das Diagramm auf einem Bildschirm im Querformat ganz zu sehen?
    const cost = (p: Arranged) => Math.max(p.w / 1.6, p.h);
    return cost(down) * 1.3 < cost(right) ? down : right;
  });

  // ── 3. Blöcke: aufgeräumte Diagramme und alles Übrige, das als Ganzes nachrücken kann ──
  interface Block { ids: string[]; old: Rect; w: number; h: number; x: number; y: number; diagram: number }
  const blocks: Block[] = [];
  const taken = new Set<string>();
  diagrams.forEach((d, i) => {
    const ids = [...d.frames, ...d.nodes];
    for (const id of ids) taken.add(id);
    // Zeichnungen und lose Linien in einem Rahmen reisen mit ihm
    for (const [id, f] of host) if (d.frames.includes(f)) taken.add(id);
    const old = boxOf(ids.map((id) => items[id]))!;
    blocks.push({ ids, old, w: placed[i].w, h: placed[i].h, x: old.x, y: old.y, diagram: i });
  });
  const rest = new Map<string, string[]>();
  for (const it of all) {
    if (taken.has(it.id) || containerIds.has(it.id)) continue;
    if (it.type === 'line' && (it.data.from || it.data.to)) continue;
    const key = it.type === 'frame' ? it.id : host.get(it.id) ?? it.id;
    if (!rest.has(key)) rest.set(key, []);
    rest.get(key)!.push(it.id);
  }
  for (const ids of rest.values()) {
    const old = boxOf(ids.map((id) => items[id]))!;
    blocks.push({ ids, old, w: old.w, h: old.h, x: old.x, y: old.y, diagram: -1 });
  }

  // ── 4. Nachrücken: Wer vorher unter oder rechts von etwas lag, behält seinen Abstand dazu ──
  if (blocks.length <= 700) {
    const TOL = 6;
    /** Bis zu diesem Abstand gehört etwas „dazu“ und behält ihn genau; was weiter weg liegt, weicht nur aus, wenn es eng wird */
    const NEAR = 480;
    const solve = (axis: 'x' | 'y') => {
      const len = axis === 'x' ? 'w' : 'h';
      const other = axis === 'x' ? 'y' : 'x';
      const otherLen = axis === 'x' ? 'h' : 'w';
      const sorted = [...blocks].sort((a, b) => a.old[axis] - b.old[axis] || a.old[axis] + a.old[len] - (b.old[axis] + b.old[len]));
      const ahead = (i: Block, j: Block) =>
        i.old[axis] + i.old[len] <= j.old[axis] + TOL && i.old[other] < j.old[other] + j.old[otherLen] && i.old[other] + i.old[otherLen] > j.old[other];
      for (let k = 0; k < sorted.length; k++) {
        const j = sorted[k];
        const preds = sorted.slice(0, k).filter((i) => ahead(i, j));
        if (!preds.length) continue;
        // Nur die direkten Vorgänger zählen – sonst hielte eine Überschrift ganz oben alles darunter fest
        const direct = preds.filter((i) => !preds.some((m) => m !== i && ahead(i, m)));
        const space = (i: Block) => j.old[axis] - (i.old[axis] + i.old[len]);
        const near = direct.filter((i) => space(i) <= NEAR);
        j[axis] = Math.max(
          near.length ? -Infinity : j.old[axis],
          ...near.map((i) => i[axis] + i[len] + space(i)),
          ...direct.filter((i) => space(i) > NEAR).map((i) => i[axis] + i[len] + NEAR),
        );
      }
    };
    solve('x');
    solve('y');
  }
  // Was sich danach noch überlagert (weil ein Diagramm größer wurde), weicht nach unten aus
  const settled: Block[] = [];
  const rectOf = (b: Block): Rect => ({ x: b.x, y: b.y, w: b.w, h: b.h });
  const differs = (b: Block) => b.x !== b.old.x || b.y !== b.old.y || b.w !== b.old.w || b.h !== b.old.h;
  for (const b of [...blocks].sort((p, q) => p.old.y - q.old.y || p.old.x - q.old.x)) {
    for (let round = 0; round < 60; round++) {
      // Was schon vorher übereinanderlag und sich nicht verändert hat, bleibt unangetastet
      const other = settled.find((s) => (differs(b) || differs(s)) && (b.diagram >= 0 || s.diagram >= 0 || !hit(b.old, s.old)) && hit(rectOf(b), rectOf(s), 16));
      if (!other) break;
      b.y = other.y + other.h + 32;
    }
    settled.push(b);
  }

  // ── 5. Neue Lage jedes Elements ──
  const now = new Map<string, Rect>();
  for (const b of blocks) {
    if (b.diagram < 0) {
      const dx = b.x - b.old.x;
      const dy = b.y - b.old.y;
      if (dx || dy) for (const id of b.ids) now.set(id, { x: items[id].x + dx, y: items[id].y + dy, w: items[id].w, h: items[id].h });
      continue;
    }
    const d = diagrams[b.diagram];
    const res = placed[b.diagram];
    for (const [id, r] of [...res.nodes, ...res.groups]) now.set(id, { x: b.x + r.x, y: b.y + r.y, w: r.w, h: r.h });
    for (const [id, f] of host) {
      if (!d.frames.includes(f) || now.has(id)) continue;
      const frame = now.get(f)!;
      now.set(id, { x: items[id].x + frame.x - items[f].x, y: items[id].y + frame.y - items[f].y, w: items[id].w, h: items[id].h });
    }
  }
  // Rahmen um mehrere Diagramme wachsen oder schrumpfen mit ihrem Inhalt und behalten ihren Rand
  for (const f of [...containers].sort((a, b) => area(a) - area(b))) {
    const members = all.filter((it) => it.id !== f.id && insideFrame(it, f) && !(it.type === 'line' && (it.data.from || it.data.to)) && !(it.type === 'frame' && area(it) >= area(f)));
    if (!members.some((m) => now.has(m.id))) continue;
    const before = boxOf(members)!;
    const after = boxOf(members.map((m) => now.get(m.id) ?? m))!;
    const left = Math.max(16, before.x - f.x);
    const top = Math.max(16, before.y - f.y);
    const right = Math.max(16, f.x + f.w - (before.x + before.w));
    const bottom = Math.max(16, f.y + f.h - (before.y + before.h));
    now.set(f.id, { x: after.x - left, y: after.y - top, w: after.w + left + right, h: after.h + top + bottom });
  }

  // ── 6. Änderungen ──
  const ops: Op[] = [];
  const moved: string[] = [];
  const after: Record<string, Item> = { ...items };
  for (const [id, r] of now) {
    const it = items[id];
    const patch: { x?: number; y?: number; w?: number; h?: number } = {};
    if (r1(r.x) !== it.x) patch.x = r1(r.x);
    if (r1(r.y) !== it.y) patch.y = r1(r.y);
    if (it.type === 'frame' && r1(r.w) !== it.w) patch.w = r1(r.w);
    if (it.type === 'frame' && r1(r.h) !== it.h) patch.h = r1(r.h);
    if (!Object.keys(patch).length) continue;
    ops.push({ op: 'patch', id, patch });
    after[id] = { ...it, ...patch };
    moved.push(id);
  }
  // Die Pfeile der Diagramme: Führung setzen und alle zusammen neu legen, damit sie sich nicht überdecken
  const route = opts.route ?? 'elbow';
  const lines = diagrams.flatMap((d) => d.lines);
  const style = new Map<string, Record<string, any>>();
  diagrams.forEach((d, i) => {
    for (const id of d.lines) {
      const l = items[id];
      const data: Record<string, any> = {};
      if (route !== 'keep') {
        const want = route === 'elbow' ? 'elbow' : null;
        if ((l.data.route ?? null) !== want) data.route = want;
        if (l.data.bend != null) data.bend = null;
      }
      // Aufräumen führt alle Pfeile neu – selbst gesetzte Knicke passen danach nicht mehr
      if (l.data.bends) data.bends = null;
      // Die Leserichtung gehört zum Diagramm – auch dann, wenn die Pfeile gerade bleiben
      const elbow = (data.route !== undefined ? data.route : l.data.route) === 'elbow';
      const flow = elbow ? placed[i].dir : null;
      if ((l.data.flow ?? null) !== flow) data.flow = flow;
      style.set(id, data);
      after[id] = { ...l, data: { ...l.data, ...data } };
    }
  });
  const geo = routeLines(after, lines);
  const same = (p: unknown, q: unknown) => JSON.stringify(p ?? null) === JSON.stringify(q ?? null);
  // Farben nach der endgültigen Führung, damit Kreuzungen und Nachbarschaften stimmen
  const colors = opts.colors
    ? wireColors(lines.map((id) => {
      const g = geo.get(id)!;
      return { ...after[id], x: g.x, y: g.y, w: g.w, h: g.h, data: { ...after[id].data, a: g.a, b: g.b, pts: g.pts } };
    }))
    : null;
  for (const id of lines) {
    const l = items[id];
    const g = geo.get(id)!;
    const data = style.get(id)!;
    const color = colors?.get(id);
    if (color && l.data.color !== color) data.color = color;
    if (!same(l.data.a, g.a)) data.a = g.a;
    if (!same(l.data.b, g.b)) data.b = g.b;
    if (!same(Array.isArray(l.data.pts) && l.data.pts.length ? l.data.pts : null, g.pts)) data.pts = g.pts;
    const patch: Record<string, any> = {};
    for (const k of ['x', 'y', 'w', 'h'] as const) if (l[k] !== g[k]) patch[k] = g[k];
    if (Object.keys(data).length) {
      // Der Weg gilt als Ganzes: wer ihn ändert, gibt die Eckpunkte immer mit an
      if (g.pts && data.pts === undefined) data.pts = g.pts;
      patch.data = data;
    } else if (Object.keys(patch).length && g.pts) {
      patch.data = { pts: g.pts };
    }
    if (Object.keys(patch).length) ops.push({ op: 'patch', id, patch });
  }
  const bounds = boxOf(blocks.filter((b) => b.diagram >= 0).map(rectOf));
  return {
    ops, diagrams: diagrams.length, moved, lines,
    bounds: bounds && { x: r1(bounds.x), y: r1(bounds.y), w: r1(bounds.w), h: r1(bounds.h) },
    colors: colors ? new Set(colors.values()).size : 0,
  };
}
