// Verknüpfungen zwischen Aufgaben und Board-Elementen („Referenzen“): für REST, MCP und Claude im Chat dieselbe Logik.
// Seiten in Notizbüchern hängen genauso an Aufgaben – mit ihrer ID als Element-ID (server/pages.ts).
import { all, get, run, tx } from './db.ts';
import { syncCounters } from './extra.ts';
import { tr } from './i18n.ts';

export interface ItemRef { boardId: string; itemId: string }

/**
 * Hängt Elemente an eine Aufgabe (`unlink` löst sie). Elemente müssen in einem Bereich des Teams liegen; was es nicht
 * gibt, wird übersprungen und in `notes` genannt (Sprache `lang`). Zähler an den Elementen (Aufgaben-Symbol) werden nachgezogen.
 */
export function linkItems(teamId: string, taskId: string, refs: ItemRef[], userId: string | null, unlink = false, lang = 'en'): { changed: number; notes: string[] } {
  const notes: string[] = [];
  const touched: ItemRef[] = [];
  const now = Date.now();
  tx(() => {
    for (const r of refs) {
      if (unlink) {
        // Lösen geht auch, wenn das Element inzwischen woanders hängt oder sein Bereich unbekannt ist
        const rows = all<{ board_id: string }>(
          'SELECT board_id FROM task_refs WHERE task_id = ? AND item_id = ?' + (r.boardId ? ' AND board_id = ?' : ''),
          ...(r.boardId ? [taskId, r.itemId, r.boardId] : [taskId, r.itemId]),
        );
        if (!rows.length) {
          notes.push(tr(lang, 'server-errors:taskLinks.notLinked', { item: r.itemId }));
          continue;
        }
        for (const row of rows) {
          run('DELETE FROM task_refs WHERE task_id = ? AND board_id = ? AND item_id = ?', taskId, row.board_id, r.itemId);
          touched.push({ boardId: row.board_id, itemId: r.itemId });
        }
        continue;
      }
      if (!r.boardId || !get('SELECT 1 AS ok FROM boards WHERE id = ? AND team_id = ?', r.boardId, teamId)) {
        notes.push(r.boardId
          ? tr(lang, 'server-errors:taskLinks.boardUnknown', { item: r.itemId, board: r.boardId })
          : tr(lang, 'server-errors:taskLinks.boardMissing', { item: r.itemId }));
        continue;
      }
      // Ein Element auf dem Board – oder eine Seite, wenn der Bereich ein Notizbuch ist
      const isItem = !!get('SELECT 1 AS ok FROM items WHERE board_id = ? AND id = ?', r.boardId, r.itemId);
      if (!isItem && !get('SELECT 1 AS ok FROM pages WHERE board_id = ? AND id = ? AND deleted_at IS NULL', r.boardId, r.itemId)) {
        notes.push(tr(lang, 'server-errors:taskLinks.itemUnknown', { item: r.itemId }));
        continue;
      }
      const done = run('INSERT OR IGNORE INTO task_refs (task_id, board_id, item_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)', taskId, r.boardId, r.itemId, userId, now);
      if (Number(done.changes) > 0) touched.push(r);
    }
  });
  for (const r of touched) syncCounters(r.boardId, r.itemId);
  return { changed: touched.length, notes };
}
