// Reine Geometrie fürs automatische Platzieren – ohne Datenbank und ohne Browser, damit Server und App
// dasselbe rechnen und sie sich einzeln prüfen lässt:
//   • placeBeside: freier Platz neben einem Element („rechts von X“, „unter Y“)
//   • layered:     Knoten und Kanten als Diagramm in Ebenen anordnen (Abläufe, Architekturen)

export interface Rect { x: number; y: number; w: number; h: number }
export const SIDES = ['rightOf', 'leftOf', 'above', 'below'] as const;
export type Side = (typeof SIDES)[number];
export type Align = 'start' | 'center' | 'end';
export type Dir = 'right' | 'down';

export const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/**
 * Linke obere Ecke für ein Rechteck der Größe `size` neben `anchor`.
 * Ist der Platz belegt, rückt es quer zur Richtung weiter (bei rechts/links nach unten, bei oben/unten nach rechts) –
 * so entstehen aus mehreren „rechts von A“ von selbst Spalten und aus mehreren „unter A“ Reihen.
 */
export function placeBeside(anchor: Rect, size: { w: number; h: number }, side: Side, gap: number, align: Align, obstacles: Rect[]) {
  const horizontal = side === 'rightOf' || side === 'leftOf';
  const cross = (start: number, len: number, own: number) => (align === 'start' ? start : align === 'end' ? start + len - own : start + (len - own) / 2);
  let x = horizontal ? (side === 'rightOf' ? anchor.x + anchor.w + gap : anchor.x - gap - size.w) : cross(anchor.x, anchor.w, size.w);
  let y = horizontal ? cross(anchor.y, anchor.h, size.h) : side === 'below' ? anchor.y + anchor.h + gap : anchor.y - gap - size.h;
  const step = Math.min(Math.max(gap, 8), 24);
  for (let i = 0; i < 300; i++) {
    const hit = obstacles.find((o) => overlaps({ x, y, w: size.w, h: size.h }, o, step - 0.5));
    if (!hit) break;
    if (horizontal) y = hit.y + hit.h + step;
    else x = hit.x + hit.w + step;
  }
  return { x, y };
}

export interface LNode { id: string; w: number; h: number }
export interface LEdge { from: string; to: string }

/** Platz, den ein durchlaufender Pfeil zwischen zwei Knoten einer Ebene bekommt. */
const LANE = 16;

/**
 * Macht aus Knoten und Kanten einen Fluss ohne Schleifen und gibt jedem Knoten seine Ebene:
 * Kanten, die in der Tiefensuche auf einen noch offenen Knoten zeigen, zählen rückwärts; die Ebene ist der
 * längste Weg von einem Anfang. Doppelte Kanten und Kanten auf sich selbst fallen weg.
 * `dag` enthält die Kanten in Flussrichtung als Index-Paare, `rank[i]` die Ebene von `ids[i]`.
 */
export function rankGraph(ids: string[], edges: LEdge[]) {
  const n = ids.length;
  const index = new Map(ids.map((id, i) => [id, i]));
  const pairs: [number, number][] = [];
  const seen = new Set<string>();
  for (const e of edges) {
    const a = index.get(e.from);
    const b = index.get(e.to);
    if (a === undefined || b === undefined || a === b || seen.has(`${a}>${b}`) || seen.has(`${b}>${a}`)) continue;
    seen.add(`${a}>${b}`);
    pairs.push([a, b]);
  }
  const adj: number[][] = ids.map(() => []);
  for (const [a, b] of pairs) adj[a].push(b);
  const state = new Int8Array(n);
  const back = new Set<string>();
  const hasIn = new Set(pairs.map(([, b]) => b));
  const all = [...ids.keys()];
  const roots = all.filter((i) => !hasIn.has(i)).concat(all.filter((i) => hasIn.has(i)));
  for (const root of roots) {
    if (state[root]) continue;
    const stack: [number, number][] = [[root, 0]];
    state[root] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = adj[top[0]][top[1]++];
      if (next === undefined) {
        state[top[0]] = 2;
        stack.pop();
      } else if (state[next] === 0) {
        state[next] = 1;
        stack.push([next, 0]);
      } else if (state[next] === 1) {
        back.add(`${top[0]}>${next}`);
      }
    }
  }
  const dag = pairs.map(([a, b]): [number, number] => (back.has(`${a}>${b}`) ? [b, a] : [a, b]));

  const rank = new Array<number>(n).fill(0);
  const before: number[][] = ids.map(() => []);
  const after: number[][] = ids.map(() => []);
  for (const [u, v] of dag) {
    after[u].push(v);
    before[v].push(u);
  }
  const indeg = before.map((p) => p.length);
  const queue = all.filter((i) => !indeg[i]);
  const topo: number[] = [];
  while (queue.length) {
    const v = queue.shift()!;
    topo.push(v);
    for (const w of after[v]) {
      rank[w] = Math.max(rank[w], rank[v] + 1);
      if (--indeg[w] === 0) queue.push(w);
    }
  }
  // Anfänge direkt vor ihren ersten Nachfolger rücken – sonst entstehen unnötig lange Pfeile
  for (const v of topo) if (!before[v].length && after[v].length) rank[v] = Math.min(...after[v].map((w) => rank[w])) - 1;
  return { dag, rank };
}

export interface LayeredOptions {
  /**
   * Wunsch-Reihenfolge quer zur Flussrichtung (kleiner = weiter oben bzw. links). Entscheidet, wo die Nachbarn
   * im Diagramm nichts vorgeben – etwa bei Knoten, deren Pfeile alle nach außen in andere Gruppen führen.
   */
  bias?: Map<string, number>;
  /**
   * Die Pfeile laufen als gerade Linien von Mitte zu Mitte: Knoten, durch die ein langer Pfeil schneiden würde,
   * rücken zur Seite. Für rechtwinklig geführte Pfeile unnötig – die suchen sich ihren Weg selbst.
   */
  straight?: boolean;
}

/**
 * Ordnet Knoten in Ebenen an: Jede Kante zeigt in Flussrichtung zur nächsten Ebene, Schleifen werden dafür
 * rückwärts gelesen. Innerhalb einer Ebene sortiert der Schwerpunkt der Nachbarn (weniger Kreuzungen),
 * danach rücken die Knoten auf die Höhe ihrer Vorgänger – eine Kette wird so zur geraden Linie.
 * Pfeile, die Ebenen überspringen, bekommen in jeder übersprungenen Ebene eine eigene Spur, damit sie
 * nicht quer durch die Knoten dort laufen.
 */
export function layered(nodes: LNode[], edges: LEdge[], dir: Dir, rankGap: number, nodeGap: number, opts: LayeredOptions = {}) {
  const n = nodes.length;
  const pos = new Map<string, { x: number; y: number }>();
  if (!n) return { pos, w: 0, h: 0 };

  // 1. + 2. Schleifen auflösen, Ebenen bestimmen
  const { dag, rank } = rankGraph(nodes.map((v) => v.id), edges);

  // 3. Lange Kanten in Stücke teilen: je übersprungener Ebene ein unsichtbarer Platzhalter (Spur für den Pfeil)
  const main = nodes.map((v) => (dir === 'right' ? v.w : v.h));
  const cross = nodes.map((v) => (dir === 'right' ? v.h : v.w));
  const preds: number[][] = nodes.map(() => []);
  const succs: number[][] = nodes.map(() => []);
  for (const [u, v] of dag) {
    let prev = u;
    for (let r = rank[u] + 1; r < rank[v]; r++) {
      const lane = main.length;
      main.push(0);
      cross.push(LANE);
      rank.push(r);
      preds.push([prev]);
      succs.push([]);
      succs[prev].push(lane);
      prev = lane;
    }
    succs[prev].push(v);
    preds[v].push(prev);
  }
  const all = main.length;
  const layers: number[][] = [];
  for (let v = 0; v < all; v++) (layers[rank[v]] ??= []).push(v);
  for (let r = 0; r < layers.length; r++) layers[r] ??= [];

  // 4. Reihenfolge in den Ebenen: Schwerpunkt der Nachbarn, abwechselnd vorwärts und rückwärts
  const bias = opts.bias;
  if (bias) {
    const want = (v: number) => (v < n ? bias.get(nodes[v].id) : undefined);
    for (const layer of layers) {
      // Knoten ohne Wunsch (und die Spuren langer Pfeile) behalten ihren Platz zwischen den anderen
      const fixed = layer.map((v, i) => ({ v, i, key: want(v) }));
      const sorted = fixed.filter((x) => x.key !== undefined).sort((a, b) => a.key! - b.key! || a.i - b.i);
      let k = 0;
      layer.forEach((_, i) => {
        if (fixed[i].key !== undefined) layer[i] = sorted[k++].v;
      });
    }
  }
  const order = new Array<number>(all).fill(0);
  const renumber = () => layers.forEach((l) => l.forEach((v, i) => (order[v] = i)));
  renumber();
  for (let sweep = 0; sweep < 8; sweep++) {
    const forward = sweep % 2 === 0;
    for (let k = 1; k < layers.length; k++) {
      const r = forward ? k : layers.length - 1 - k;
      const keyed = layers[r].map((v, i) => {
        const near = forward ? preds[v] : succs[v];
        return { v, key: near.length ? near.reduce((s, u) => s + order[u], 0) / near.length : i, i };
      });
      keyed.sort((a, b) => a.key - b.key || a.i - b.i);
      layers[r] = keyed.map((x) => x.v);
      renumber();
    }
  }

  // 5. Koordinaten. „main“ läuft in Flussrichtung, „cross“ quer dazu.
  const center = new Array<number>(all).fill(0);
  for (const layer of layers) {
    const total = layer.reduce((s, v) => s + cross[v], 0) + nodeGap * Math.max(0, layer.length - 1);
    let at = -total / 2;
    for (const v of layer) {
      center[v] = at + cross[v] / 2;
      at += cross[v] + nodeGap;
    }
  }
  const settle = (layer: number[], near: number[][]) => {
    if (!layer.length) return;
    const want = layer.map((v) => (near[v].length ? near[v].reduce((s, u) => s + center[u], 0) / near[v].length : center[v]));
    const got: number[] = [];
    layer.forEach((v, i) => {
      got[i] = i ? Math.max(want[i], got[i - 1] + (cross[layer[i - 1]] + cross[v]) / 2 + nodeGap) : want[i];
    });
    // Das Wegschieben gleichmäßig auf beide Seiten verteilen
    const shift = want.reduce((s, w, i) => s + (w - got[i]), 0) / layer.length;
    layer.forEach((v, i) => (center[v] = got[i] + shift));
  };
  for (let r = 1; r < layers.length; r++) settle(layers[r], preds);
  for (let r = layers.length - 2; r >= 0; r--) settle(layers[r], succs);
  for (let r = 1; r < layers.length; r++) settle(layers[r], preds);

  let offset = 0;
  const bandStart: number[] = [];
  const bandSize: number[] = [];
  layers.forEach((layer, r) => {
    bandStart[r] = offset;
    bandSize[r] = layer.length ? Math.max(...layer.map((v) => main[v])) : 0;
    offset += bandSize[r] + rankGap;
  });

  // 6. Bei geraden Pfeilen von Mitte zu Mitte: Läuft ein langer Pfeil trotz eigener Spur durch einen Knoten
  //    dazwischen, rückt dieser Knoten (samt allem, was in seiner Ebene auf derselben Seite liegt) zur Seite.
  const mainMid = (v: number) => bandStart[rank[v]] + bandSize[rank[v]] / 2;
  const long = opts.straight === false ? [] : dag.filter(([u, v]) => rank[v] - rank[u] > 1);
  for (let round = 0; round < 6 && long.length; round++) {
    let moved = false;
    for (const [u, v] of long) {
      for (let r = rank[u] + 1; r < rank[v]; r++) {
        const layer = layers[r];
        for (let i = 0; i < layer.length; i++) {
          const k = layer[i];
          if (k >= n) continue;
          const lineAt = (m: number) => center[u] + ((center[v] - center[u]) * (m - mainMid(u))) / (mainMid(v) - mainMid(u));
          const c0 = lineAt(mainMid(k) - main[k] / 2);
          const c1 = lineAt(mainMid(k) + main[k] / 2);
          const lo = Math.min(c0, c1);
          const hi = Math.max(c0, c1);
          const half = cross[k] / 2 + LANE;
          if (center[k] + half <= lo || center[k] - half >= hi) continue;
          if (center[k] <= (lo + hi) / 2) {
            const shift = center[k] + half - lo;
            for (let j = 0; j <= i; j++) center[layer[j]] -= shift;
          } else {
            const shift = hi - (center[k] - half);
            for (let j = i; j < layer.length; j++) center[layer[j]] += shift;
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  const minCross = Math.min(...[...nodes.keys()].map((v) => center[v] - cross[v] / 2));
  let w = 0;
  let h = 0;
  for (const v of nodes.keys()) {
    const m = bandStart[rank[v]] + (bandSize[rank[v]] - main[v]) / 2;
    const c = center[v] - cross[v] / 2 - minCross;
    const p = dir === 'right' ? { x: Math.round(m), y: Math.round(c) } : { x: Math.round(c), y: Math.round(m) };
    pos.set(nodes[v].id, p);
    w = Math.max(w, p.x + nodes[v].w);
    h = Math.max(h, p.y + nodes[v].h);
  }
  return { pos, w, h };
}
