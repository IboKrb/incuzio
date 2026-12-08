// Bewegung auf dem Board – reine Planung, ohne DOM und ohne Store (läuft so auch in den Tests direkt unter Node).
// Was blendet ein, was gleitet von wo nach wo, was ist überhaupt zu sehen? Abgespielt wird in motion.ts.
import type { Item, ItemPatch, ItemType, Op } from '../../shared/types.ts';
import type { Rect } from '../../shared/geometry.ts';

/** Ansicht wie in store.ts (ohne den Store zu importieren) */
export type View = { x: number; y: number; k: number };
export type Viewport = { w: number; h: number };
/** Woher Änderungen kommen: eigene (local), live von anderen (remote), Rückgängig/Wiederholen (history), still (quiet). */
export type Source = 'local' | 'remote' | 'history' | 'quiet';
/** move: von der alten Lage gleiten · soft: Rahmen mit neuer Größe blendet weich · line: Pfeil blendet aus und ein */
export type Glide = { kind: 'move'; fromX: number; fromY: number } | { kind: 'soft' } | { kind: 'line' };

/** Mehr neue Elemente in einem Schub: keine Animation (große Importe springen) */
export const ENTER_BATCH_MAX = 60;
/** Höchstens so viele Einblend-Animationen gleichzeitig */
export const ENTER_RUNNING_MAX = 48;
/** Gleiten nur, wenn höchstens so viele sichtbare Elemente betroffen sind – sonst springt alles */
export const GLIDE_VISIBLE_MAX = 150;
/** Fremde Lageänderungen gleiten erst ab diesem Abstand … */
export const REMOTE_GLIDE_MIN_PX = 24;
/** … und nur, wenn das Element so lange keine fremde Lageänderung bekam (fremdes Ziehen schickt alle ~40 ms) */
export const REMOTE_GLIDE_QUIET_MS = 250;
/** IDs, die in dieser Sitzung vor kürzerer Zeit verschwanden, blenden bei Rückkehr nicht ein (Rückgängig anderer) */
export const GONE_MS = 5 * 60_000;
/** Rand um die Ansicht, der noch als sichtbar zählt (Bildschirm-Pixel) */
export const VISIBLE_MARGIN = 80;

/** IDs aus `put`-Ops, die es noch nicht gibt und die einblenden sollen. Leer bei history/quiet und bei Masse. */
export function pickEntering(ops: Op[], items: Record<string, Item>, source: Source, gone: ReadonlyMap<string, number>, now: number): string[] {
  if (source !== 'local' && source !== 'remote') return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const op of ops) {
    if (op.op !== 'put') continue;
    const id = op.item.id;
    if (items[id] || seen.has(id)) continue;
    seen.add(id);
    if (source === 'remote') {
      const at = gone.get(id);
      if (at !== undefined && now - at < GONE_MS) continue;
    }
    out.push(id);
    if (out.length > ENTER_BATCH_MAX) return [];
  }
  return out;
}

/** Flächen und Linien blenden nur, alles andere kommt mit einem Hauch Größe (0,97 → 1). */
export function enterStyle(type: ItemType): 'pop' | 'fade' {
  return type === 'frame' || type === 'line' || type === 'draw' || type === 'text' ? 'fade' : 'pop';
}

/** Rechteck in Board-Koordinaten → Bildschirm (innerhalb der Zeichenfläche). */
export function screenRect(r: Rect, v: View): Rect {
  return { x: r.x * v.k + v.x, y: r.y * v.k + v.y, w: r.w * v.k, h: r.h * v.k };
}

/** Liegt das Rechteck (Board-Koordinaten) in der Ansicht – mit `margin` Bildschirm-Pixeln Rand? */
export function visibleIn(r: Rect, v: View, vp: Viewport, margin = VISIBLE_MARGIN): boolean {
  const s = screenRect(r, v);
  return s.x + s.w > -margin && s.y + s.h > -margin && s.x < vp.w + margin && s.y < vp.h + margin;
}

function patchesById(ops: Op[]): Map<string, ItemPatch> {
  const out = new Map<string, ItemPatch>();
  for (const op of ops) if (op.op === 'patch') out.set(op.id, { ...out.get(op.id), ...op.patch });
  return out;
}

const resized = (it: Item, p: ItemPatch) => it.type === 'frame' && ((p.w !== undefined && p.w !== it.w) || (p.h !== undefined && p.h !== it.h));

/**
 * Gleitplan für das eigene Aufräumen (vor dem Commit, aus TidyResult): bewegte Elemente gleiten von der alten Lage,
 * Rahmen mit neuer Größe blenden weich, Pfeile der Diagramme und an Bewegtem angedockte Linien blenden aus und ein.
 */
export function planTidyGlides(before: Record<string, Item>, ops: Op[], moved: string[], lines: string[]): Map<string, Glide> {
  const plan = new Map<string, Glide>();
  const patches = patchesById(ops);
  const shifted = new Set<string>();
  for (const id of moved) {
    const it = before[id];
    const p = patches.get(id);
    if (!it || !p || it.type === 'line') continue;
    if (resized(it, p)) {
      plan.set(id, { kind: 'soft' });
      shifted.add(id);
      continue;
    }
    const nx = p.x ?? it.x;
    const ny = p.y ?? it.y;
    if (Math.abs(nx - it.x) + Math.abs(ny - it.y) < 1) continue;
    plan.set(id, { kind: 'move', fromX: it.x, fromY: it.y });
    shifted.add(id);
  }
  // Pfeile der Diagramme, die das Aufräumen neu legt (unveränderte bleiben stehen)
  for (const id of lines) if (before[id] && patches.has(id)) plan.set(id, { kind: 'line' });
  // Angedockte Linien an bewegten Elementen – reconnect() zieht sie nach dem Commit nach
  if (shifted.size) {
    for (const id in before) {
      const it = before[id];
      if (it.type === 'line' && !plan.has(id) && (shifted.has(it.data.from) || shifted.has(it.data.to))) plan.set(id, { kind: 'line' });
    }
  }
  return plan;
}

/**
 * Fremdes Aufräumen (KI, REST, anderer Mensch) – ohne Absender-Angabe per Faustregel erkannt: Lageänderung ≥ 24 px und
 * seit ≥ 250 ms keine fremde Lageänderung am Element. Fremdes Ziehen schickt kleine Schritte und springt deshalb.
 * Setzt `lastMove` für jede fremde Lageänderung. Linien der Nachricht blenden nur mit, wenn etwas gleitet.
 */
export function planRemoteGlides(ops: Op[], items: Record<string, Item>, lastMove: Map<string, number>, now: number): Map<string, Glide> {
  const plan = new Map<string, Glide>();
  const lineIds: string[] = [];
  for (const op of ops) {
    if (op.op !== 'patch') continue;
    const it = items[op.id];
    if (!it) continue;
    const p = op.patch;
    if (it.type === 'line') {
      lineIds.push(op.id);
      continue;
    }
    if (p.x === undefined && p.y === undefined) continue;
    const last = lastMove.get(op.id);
    lastMove.set(op.id, now);
    if (plan.has(op.id)) continue;
    if (Math.hypot((p.x ?? it.x) - it.x, (p.y ?? it.y) - it.y) < REMOTE_GLIDE_MIN_PX) continue;
    if (last !== undefined && now - last < REMOTE_GLIDE_QUIET_MS) continue;
    plan.set(op.id, resized(it, p) ? { kind: 'soft' } : { kind: 'move', fromX: it.x, fromY: it.y });
  }
  if (plan.size) for (const id of lineIds) plan.set(id, { kind: 'line' });
  return plan;
}

/**
 * Behält nur, was mit alter oder neuer Lage in einer der Ansichten liegt (jetzige Ansicht, Ziel eines Flugs).
 * Sind es mehr als `max`, gleitet nichts – dann springt alles.
 */
export function trimToVisible(
  plan: Map<string, Glide>,
  before: (id: string) => Rect | undefined,
  now: (id: string) => Rect | undefined,
  views: View[],
  vp: Viewport,
  max = GLIDE_VISIBLE_MAX,
): Map<string, Glide> {
  const out = new Map<string, Glide>();
  for (const [id, glide] of plan) {
    const a = before(id);
    const b = now(id);
    if (!views.some((v) => (a && visibleIn(a, v, vp)) || (b && visibleIn(b, v, vp)))) continue;
    out.set(id, glide);
    if (out.size > max) return new Map();
  }
  return out;
}
