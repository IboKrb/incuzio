// Abspielen: in welcher Reihenfolge ein Ablauf oder eine Tour durchgegangen wird.
// Rein gerechnet, ohne Browser – die Oberfläche dazu steht in src/board/player.tsx.
import type { Item } from './types.ts';
import { inGroup } from './geometry.ts';

export const firstLine = (v: unknown) => (typeof v === 'string' ? v.trim().split('\n')[0].trim() : '');
export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Kurzer Name eines Elements für die Schritt-Karte; '' ohne Namen (der Aufrufer setzt den Ersatztext seiner Sprache) */
export function stepLabel(it: Item): string {
  const d = it.data;
  const s = it.type === 'link' || it.type === 'embed' ? firstLine(d.title) || firstLine(d.url).replace(/^https?:\/\/(www\.)?/, '')
    : it.type === 'image' || it.type === 'video' || it.type === 'file' ? firstLine(d.title) || firstLine(d.name)
    : firstLine(d.title) || firstLine(d.text) || firstLine(d.name);
  return clip(s, 90);
}

export interface PlayStep { id: string; next: { to: string; label: string }[] }

/** Lesereihenfolge: Zeile für Zeile von oben links nach unten rechts */
const reading = (a: Item, b: Item) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x);

/**
 * Die Schritte zum Abspielen. Auswahl bestimmt den Umfang:
 * ein Rahmen → alles darin; ein Element → von dort den Pfeilen nach; mehrere → genau diese; nichts → das ganze Board.
 */
export function playOrder(items: Record<string, Item>, selection: string[], relationName: (line: Item) => string = () => ''): PlayStep[] {
  const playable = (it: Item | undefined): it is Item => !!it && it.type !== 'line' && it.type !== 'frame' && it.type !== 'draw';
  const lines = Object.values(items).filter((l) => l.type === 'line' && l.data.from && l.data.to && l.data.from !== l.data.to && playable(items[l.data.from]) && playable(items[l.data.to]));
  const sel = selection.map((id) => items[id]).filter(Boolean);
  let start: Item | undefined;
  let scope: Item[];
  if (sel.length === 1 && sel[0].type === 'frame') scope = Object.values(items).filter((it) => playable(it) && inGroup(it, sel[0]));
  else if (sel.length === 1 && playable(sel[0])) {
    start = sel[0];
    // Von hier den Pfeilen nach; führt kein Pfeil weg, gilt der engste Rahmen um das Element (oder das ganze Board)
    const reach = new Set<string>([start.id]);
    for (const queue = [start.id]; queue.length;) {
      const id = queue.shift()!;
      for (const l of lines) if (l.data.from === id && !reach.has(l.data.to)) { reach.add(l.data.to); queue.push(l.data.to); }
    }
    if (reach.size > 1) scope = [...reach].map((id) => items[id]);
    else {
      const frame = Object.values(items).filter((f) => f.type === 'frame' && inGroup(start!, f)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      scope = Object.values(items).filter((it) => playable(it) && (!frame || inGroup(it, frame)));
    }
  } else if (sel.length > 1) scope = sel.filter(playable);
  else scope = Object.values(items).filter(playable);

  const inScope = new Set(scope.map((it) => it.id));
  const edges = lines.filter((l) => inScope.has(l.data.from) && inScope.has(l.data.to));
  // Gibt es Pfeile, zählen nur verbundene Elemente (lose Notizen am Rand gehören nicht zum Ablauf)
  const connected = new Set(edges.flatMap((l) => [l.data.from as string, l.data.to as string]));
  const nodes = (edges.length ? scope.filter((it) => connected.has(it.id) || it.id === start?.id) : scope).sort(reading).slice(0, 300);
  const out = new Map<string, { to: string; label: string }[]>();
  const incoming = new Set<string>();
  for (const l of edges) {
    const list = out.get(l.data.from) ?? [];
    if (!list.some((e) => e.to === l.data.to)) list.push({ to: l.data.to, label: firstLine(l.data.title) || relationName(l) });
    out.set(l.data.from, list);
    incoming.add(l.data.to);
  }
  for (const list of out.values()) list.sort((a, b) => reading(items[a.to], items[b.to]));
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    order.push(id);
    for (const e of out.get(id) ?? []) visit(e.to);
  };
  if (start) visit(start.id);
  for (const n of nodes) if (!incoming.has(n.id)) visit(n.id); // Anfänge: Elemente, auf die kein Pfeil zeigt
  for (const n of nodes) visit(n.id); // Rest (Kreise ohne Anfang)
  return order.map((id) => ({ id, next: out.get(id) ?? [] }));
}
