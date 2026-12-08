// Kanban-Gleiten – reine Planung (ohne DOM, läuft so auch in den Tests unter Node).
// Aus den Lagen der Karten vorher und nachher: welche Karte gleitet wie weit (FLIP), welche blendet neu ein?
// Bei Masse (Sprintwechsel, Filter, Neuladen) kommt ein leerer Plan zurück – dann springt alles.

/** Lage einer Karte auf dem Bildschirm; `col` = Index der Spalte; `visible` = im Fenster und in ihrer Liste zu sehen */
export type CardBox = { x: number; y: number; col: number; visible?: boolean };
export type FlipMove = { id: string; dx: number; dy: number; cross: boolean };
export type FlipPlan = { moves: FlipMove[]; enters: string[] };

export const FLIP_MAX_MOVES = 60;
export const FLIP_MAX_ENTERS = 30;
export const FLIP_MAX_ENTER_SHARE = 0.5;

const empty = (): FlipPlan => ({ moves: [], enters: [] });

/**
 * `dx`/`dy` = alt − neu (der Versatz, von dem aus die Karte an ihren neuen Platz gleitet); `cross` = Spaltenwechsel.
 * `skip` ist die eben selbst gezogene Karte: Sie liegt schon da, wo man sie losließ.
 */
export function planFlip(
  before: Map<string, CardBox>,
  after: Map<string, CardBox>,
  opts: { skip?: string; maxMoves?: number; maxEnters?: number; maxEnterShare?: number } = {},
): FlipPlan {
  if (!before.size || !after.size) return empty();
  const moves: FlipMove[] = [];
  const enters: string[] = [];
  let fresh = 0;
  for (const [id, now] of after) {
    const was = before.get(id);
    if (!was) {
      fresh++;
      if (now.visible !== false) enters.push(id);
      continue;
    }
    if (id === opts.skip || now.visible === false || was.visible === false) continue;
    const dx = was.x - now.x;
    const dy = was.y - now.y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    moves.push({ id, dx, dy, cross: was.col !== now.col });
  }
  if (fresh > (opts.maxEnters ?? FLIP_MAX_ENTERS)) return empty();
  if (fresh / after.size > (opts.maxEnterShare ?? FLIP_MAX_ENTER_SHARE)) return empty();
  if (moves.length > (opts.maxMoves ?? FLIP_MAX_MOVES)) return empty();
  return { moves, enters };
}
