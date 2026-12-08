// Papierkorb für Board-Elemente, die über die API gelöscht werden: 30 Tage aufbewahren, auf Wunsch zurückholen.
import { nanoid } from 'nanoid';
import { all, run, tx } from './db.ts';
import type { Item } from '../shared/types.ts';

export const TRASH_DAYS = 30;
const KEEP_MS = TRASH_DAYS * 24 * 3600_000;

export interface TrashInfo { id: string; items: number; restoreUntil: number }

/** Merkt sich die Elemente, bevor sie vom Board verschwinden. Gibt die Kennung zurück, mit der sie sich zurückholen lassen. */
export function moveToTrash(teamId: string, boardId: string, items: Item[], actor: string): TrashInfo {
  const batch = nanoid(12);
  const now = Date.now();
  tx(() => {
    for (const it of items) {
      run('INSERT INTO trash (team_id, board_id, batch, item, actor, deleted_at) VALUES (?, ?, ?, ?, ?, ?)', teamId, boardId, batch, JSON.stringify(it), actor, now);
    }
  });
  return { id: batch, items: items.length, restoreUntil: now + KEEP_MS };
}

const parse = (rows: { item: string }[]): Item[] => rows.map((r) => JSON.parse(r.item) as Item);

/** Was im Papierkorb eines Bereichs liegt – je Löschvorgang ein Eintrag, neueste zuerst. */
export function trashOf(boardId: string) {
  const rows = all<any>('SELECT batch, item, actor, deleted_at FROM trash WHERE board_id = ? AND deleted_at > ? ORDER BY deleted_at DESC, id', boardId, Date.now() - KEEP_MS);
  const batches = new Map<string, { id: string; deletedBy: string; deletedAt: number; restoreUntil: number; items: Item[] }>();
  for (const r of rows) {
    if (!batches.has(r.batch)) batches.set(r.batch, { id: r.batch, deletedBy: r.actor, deletedAt: r.deleted_at, restoreUntil: r.deleted_at + KEEP_MS, items: [] });
    batches.get(r.batch)!.items.push(...parse([r]));
  }
  return [...batches.values()];
}

/** Die Elemente eines Löschvorgangs (leer, wenn es ihn nicht gibt oder er abgelaufen ist). */
export function trashBatch(boardId: string, batch: string): Item[] {
  return parse(all<any>('SELECT item FROM trash WHERE board_id = ? AND batch = ? AND deleted_at > ? ORDER BY id', boardId, batch, Date.now() - KEEP_MS));
}

export function dropBatch(boardId: string, batch: string) {
  run('DELETE FROM trash WHERE board_id = ? AND batch = ?', boardId, batch);
}

function purge() {
  try {
    run('DELETE FROM trash WHERE deleted_at <= ?', Date.now() - KEEP_MS);
  } catch (err) {
    console.error('[trash] Aufräumen fehlgeschlagen:', err);
  }
}
purge();
setInterval(purge, 6 * 3600_000).unref();
