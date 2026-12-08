// Graph-Algorithmen für den Wissensgraphen – rein rechnend, ohne Datenbank und Browser (Muster shared/layout.ts).
// Der Server (server/graph.ts) rechnet damit Umgebung und Weg für KIs, die App dieselben Dinge für die Seite „Wissensgraph“.
// Deterministisch: Die Reihenfolge folgt der Reihenfolge der Kanten in der Eingabe; Warteschlangen mit Index-Zeiger.

export interface LinkLike { id: string; from: string; to: string; arrow: boolean; derived?: 'same_name' }
/** Ein Schritt über eine Kante. from/to = in Laufrichtung; forward = in Richtung from → to der Kante gegangen */
export interface Hop { from: string; to: string; edge: string; forward: boolean }
export type Adjacency = Map<string, Hop[]>;

/** Längster Weg, nach dem gesucht wird (in Kanten) */
export const PATH_MAX = 8;

/**
 * Nachbarschaft. derived=false lässt abgeleitete Kanten weg.
 * directed=true: from → to immer, to → from nur ohne Pfeilspitze (arrow false); abgeleitete gelten in beide Richtungen.
 */
export function adjacency(edges: LinkLike[], opt: { derived?: boolean; directed?: boolean } = {}): Adjacency {
  const withDerived = opt.derived !== false;
  const directed = opt.directed === true;
  const adj: Adjacency = new Map();
  const add = (at: string, hop: Hop) => {
    let list = adj.get(at);
    if (!list) adj.set(at, (list = []));
    list.push(hop);
  };
  for (const e of edges) {
    if (e.from === e.to) continue;
    if (e.derived && !withDerived) continue;
    add(e.from, { from: e.from, to: e.to, edge: e.id, forward: true });
    if (!directed || !e.arrow || e.derived) add(e.to, { from: e.to, to: e.from, edge: e.id, forward: false });
  }
  return adj;
}

/** Breitensuche bis `depth` Schritte über `adj`. Der Start hat hop 0 und kein via. */
export function neighborhood(adj: Adjacency, start: string, depth: number): Map<string, { hop: number; via?: Hop }> {
  const out = new Map<string, { hop: number; via?: Hop }>([[start, { hop: 0 }]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    const hop = out.get(cur)!.hop;
    if (hop >= depth) continue;
    for (const h of adj.get(cur) ?? []) {
      if (out.has(h.to)) continue;
      out.set(h.to, { hop: hop + 1, via: h });
      queue.push(h.to);
    }
  }
  return out;
}

/** Kürzester Weg (Breitensuche, alle Kanten gleich lang) mit höchstens `maxLength` Kanten; null, wenn es keinen gibt. */
export function shortestPath(adj: Adjacency, from: string, to: string, maxLength = PATH_MAX): { nodes: string[]; hops: Hop[] } | null {
  if (from === to) return { nodes: [from], hops: [] };
  const prev = new Map<string, Hop | null>([[from, null]]);
  const dist = new Map<string, number>([[from, 0]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    const d = dist.get(cur)!;
    if (d >= maxLength) continue;
    for (const h of adj.get(cur) ?? []) {
      if (prev.has(h.to)) continue;
      prev.set(h.to, h);
      dist.set(h.to, d + 1);
      if (h.to === to) {
        const hops: Hop[] = [];
        for (let step = prev.get(to); step; step = prev.get(step.from)) hops.push(step);
        hops.reverse();
        return { nodes: [from, ...hops.map((x) => x.to)], hops };
      }
      queue.push(h.to);
    }
  }
  return null;
}

/**
 * Ergebnis der Weg-Suche der App. Ohne Weg sind nodes die beiden Enden; apart = nichts verbindet sie (auch nicht länger
 * als PATH_MAX), against = mit Pfeilrichtung gibt es keinen Weg, ohne Pfeilrichtung schon.
 */
export interface Route { found: boolean; nodes: string[]; hops: Hop[]; apart: boolean; against: boolean }

/**
 * Weg zwischen zwei Knoten über die übergebenen Kanten (in der App: die gezeigten), höchstens PATH_MAX Schritte.
 * Findet „Pfeilrichtung beachten“ nichts, wird ohne Richtung nachgesehen – sonst klänge „kein Weg“ wie „hängen nicht
 * zusammen“, obwohl nur die Richtung nicht passt.
 */
export function findRoute(ids: string[], edges: LinkLike[], from: string, to: string, opt: { directed?: boolean } = {}): Route {
  const directed = opt.directed === true;
  const found = shortestPath(adjacency(edges, { directed }), from, to, PATH_MAX);
  if (found) return { found: true, nodes: found.nodes, hops: found.hops, apart: false, against: false };
  const against = directed && !!shortestPath(adjacency(edges), from, to, PATH_MAX);
  const isl = islands(ids, edges);
  return { found: false, nodes: [from, to], hops: [], apart: !against && isl.of.get(from) !== isl.of.get(to), against };
}

/**
 * Inseln (zusammenhängende Gruppen) über die übergebenen Kanten – gemeint sind die echten, ohne „gleicher Name“.
 * Ergebnis: Insel-Nummer je Knoten (in Reihenfolge des ersten Auftretens in `ids`) und Größe je Insel.
 * Einzelne Knoten sind eine Insel der Größe 1; Kanten mit einem Ende außerhalb von `ids` zählen nicht.
 */
export function islands(ids: string[], edges: LinkLike[]): { of: Map<string, number>; sizes: number[] } {
  const index = new Map<string, number>();
  for (const id of ids) if (!index.has(id)) index.set(id, index.size);
  const parent = Array.from({ length: index.size }, (_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (const e of edges) {
    const a = index.get(e.from);
    const b = index.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  }
  const numberOf = new Map<number, number>();
  const of = new Map<string, number>();
  const sizes: number[] = [];
  for (const [id, i] of index) {
    const root = find(i);
    let n = numberOf.get(root);
    if (n === undefined) {
      n = sizes.length;
      numberOf.set(root, n);
      sizes.push(0);
    }
    sizes[n]++;
    of.set(id, n);
  }
  return { of, sizes };
}
