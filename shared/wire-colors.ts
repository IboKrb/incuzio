// Farben für Pfeile beim „Aufräumen mit Farben“: Pfeile, die vom selben Element ausgehen, gehören zusammen und bekommen
// dieselbe Farbe. Pfeile, die sich kreuzen, aufeinander oder dicht nebeneinander laufen oder am selben Element ankommen,
// bekommen möglichst verschiedene Farben – so lässt sich jeder Weg mit dem Auge verfolgen.
import type { Item } from './types.ts';
import { linePath } from './geometry.ts';
import type { Pt } from './route.ts';

/** Kräftige Farben, die auf hellem und dunklem Grund gut zu unterscheiden sind (Grau bleibt für „neutral“). */
export const WIRE_COLORS = ['blue', 'orange', 'green', 'purple', 'red', 'teal', 'pink', 'yellow'] as const;

interface Seg { x1: number; y1: number; x2: number; y2: number; h: boolean; p: Pt; q: Pt }

function segments(path: Pt[]): Seg[] {
  const out: Seg[] = [];
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1], q = path[i];
    if (Math.hypot(q.x - p.x, q.y - p.y) < 1) continue;
    out.push({ x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y), h: Math.abs(q.y - p.y) < Math.abs(q.x - p.x), p, q });
  }
  return out;
}

/** Kreuzen sich zwei Strecken (nicht nur an den Enden)? Allgemein, damit auch gerade, schräge Pfeile zählen. */
function crosses(a: Seg, b: Seg): boolean {
  const d = (u: Pt, v: Pt, w: Pt) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  const d1 = d(a.p, a.q, b.p), d2 = d(a.p, a.q, b.q), d3 = d(b.p, b.q, a.p), d4 = d(b.p, b.q, a.q);
  return ((d1 > 1 && d2 < -1) || (d1 < -1 && d2 > 1)) && ((d3 > 1 && d4 < -1) || (d3 < -1 && d4 > 1));
}

/** Laufen zwei gleich ausgerichtete Strecken ein Stück weit dicht nebeneinander oder aufeinander? */
function alongside(a: Seg, b: Seg): boolean {
  if (a.h !== b.h) return false;
  if (a.h) return Math.abs(a.y1 - b.y1) < 12 && Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 16;
  return Math.abs(a.x1 - b.x1) < 12 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 16;
}

/**
 * Ordnet jedem Pfeil eine Farbe aus WIRE_COLORS zu. `lines` sind die Pfeile mit ihrer endgültigen Lage.
 * Feste Reihenfolge (nach ID), damit App und Server dasselbe ausrechnen.
 */
export function wireColors(lines: Item[]): Map<string, string> {
  const list = [...lines].filter((l) => l.type === 'line').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Ein „Thema“ sind alle Pfeile, die vom selben Element ausgehen
  const unitOf = (l: Item) => (l.data.from ? `f:${l.data.from}` : l.data.to ? `t:${l.data.to}` : `l:${l.id}`);
  const units = [...new Set(list.map(unitOf))];
  const index = new Map(units.map((u, i) => [u, i]));
  const segs = list.map((l) => segments(linePath(l)));
  // Konflikte zwischen Themen, gewichtet
  const weight: Map<number, number>[] = units.map(() => new Map());
  const add = (i: number, j: number, w: number) => {
    if (i === j) return;
    weight[i].set(j, (weight[i].get(j) ?? 0) + w);
    weight[j].set(i, (weight[j].get(i) ?? 0) + w);
  };
  for (let a = 0; a < list.length; a++) {
    for (let b = a + 1; b < list.length; b++) {
      const ua = index.get(unitOf(list[a]))!, ub = index.get(unitOf(list[b]))!;
      if (ua === ub) continue;
      let w = 0;
      for (const s of segs[a]) for (const t of segs[b]) {
        if (alongside(s, t)) w += 4;
        else if (crosses(s, t)) w += 3;
      }
      if (list[a].data.to && list[a].data.to === list[b].data.to) w += 2;
      if (w) add(ua, ub, w);
    }
  }
  // Färben: das am stärksten eingeschränkte Thema zuerst, jeweils die Farbe mit den wenigsten Konflikten
  const color = new Array<number>(units.length).fill(-1);
  const used = new Array<number>(WIRE_COLORS.length).fill(0);
  for (let n = 0; n < units.length; n++) {
    let pick = -1, bestSat = -1, bestDeg = -1;
    for (let u = 0; u < units.length; u++) {
      if (color[u] >= 0) continue;
      const seen = new Set<number>();
      let deg = 0;
      for (const [v, w] of weight[u]) {
        deg += w;
        if (color[v] >= 0) seen.add(color[v]);
      }
      if (seen.size > bestSat || (seen.size === bestSat && deg > bestDeg)) {
        pick = u;
        bestSat = seen.size;
        bestDeg = deg;
      }
    }
    const cost = new Array<number>(WIRE_COLORS.length).fill(0);
    for (const [v, w] of weight[pick]) if (color[v] >= 0) cost[color[v]] += w;
    let c = 0;
    for (let k = 1; k < WIRE_COLORS.length; k++) {
      if (cost[k] < cost[c] || (cost[k] === cost[c] && used[k] < used[c])) c = k;
    }
    color[pick] = c;
    used[c]++;
  }
  const out = new Map<string, string>();
  for (const l of list) out.set(l.id, WIRE_COLORS[color[index.get(unitOf(l))!]]);
  return out;
}
