// Sprint-Schnappschüsse: welche Aufgaben beim Start und beim Abschluss eines Sprints darin lagen. Daraus macht der
// Sprint-Bericht (server/reports.ts) ein echtes „geplant / dazugekommen / herausgenommen“ und den Stand beim Abschluss.
// Hängt nur an db.ts – routes.ts und ai-tools.ts dürfen es deshalb ohne Import-Kreis laden.
import { all, get, run } from './db.ts';
import type { TaskStatus } from '../shared/types.ts';

export interface SnapTask {
  id: string;
  num: number | null;
  title: string;
  status: TaskStatus;
  effort: number | null;
  assigneeId: string | null;
  doneAt: number | null;
}
export interface SprintSnapshot { phase: 'start' | 'end'; at: number; tasks: SnapTask[] }

function sprintTasks(teamId: string, sprintId: string): SnapTask[] {
  return all<{ id: string; num: number | null; title: string; status: TaskStatus; effort: number | null; assignee_id: string | null; done_at: number | null }>(
    'SELECT id, num, title, status, effort, assignee_id, done_at FROM tasks WHERE team_id = ? AND sprint_id = ? ORDER BY position, created_at',
    teamId, sprintId,
  ).map((t) => ({
    id: t.id, num: t.num ?? null, title: t.title, status: t.status, effort: t.effort ?? null, assigneeId: t.assignee_id ?? null, doneAt: t.done_at ?? null,
  }));
}

/**
 * Hält beim Statuswechsel fest, welche Aufgaben im Sprint liegen. Wirft nie – ein Fehler hier darf das Speichern eines
 * Sprints nicht verhindern.
 *  - nach 'active' (vorher nicht active): Start festhalten, falls noch keiner da ist UND der Sprint ≥ 1 Aufgabe hat
 *    (ein leerer Start – Sprint direkt als „aktiv“ angelegt – wäre wertlos)
 *  - nach 'done' (vorher nicht done): Ende festhalten (erneutes Abschließen überschreibt). Liegt keine Aufgabe im
 *    Sprint, gibt es kein Ende – ein leeres würde den Sprint auf 0 Aufgaben einfrieren, auch wenn sie erst danach
 *    zugeordnet werden (Sprint direkt als „abgeschlossen“ nachgetragen). Ein älteres Ende aus einem früheren Abschluss
 *    fällt dabei weg, denn es zeigt nicht mehr den letzten Abschluss.
 *  - nach 'planned' (vorher nicht planned): beide löschen – der Sprint wird neu geplant
 */
export function onSprintStatus(teamId: string, sprintId: string, from: string | null, to: string, now = Date.now()): void {
  if (from === to) return;
  try {
    if (to === 'active') {
      const tasks = sprintTasks(teamId, sprintId);
      if (!tasks.length) return;
      run("INSERT OR IGNORE INTO sprint_snapshots (sprint_id, team_id, phase, tasks, at) VALUES (?, ?, 'start', ?, ?)", sprintId, teamId, JSON.stringify(tasks), now);
    } else if (to === 'done') {
      const tasks = sprintTasks(teamId, sprintId);
      if (!tasks.length) {
        run("DELETE FROM sprint_snapshots WHERE sprint_id = ? AND phase = 'end'", sprintId);
        return;
      }
      run("INSERT OR REPLACE INTO sprint_snapshots (sprint_id, team_id, phase, tasks, at) VALUES (?, ?, 'end', ?, ?)", sprintId, teamId, JSON.stringify(tasks), now);
    } else if (to === 'planned') {
      run('DELETE FROM sprint_snapshots WHERE sprint_id = ?', sprintId);
    }
  } catch (err) {
    console.error('[sprint-snapshots] could not record the sprint status:', err);
  }
}

const STATUSES = new Set(['backlog', 'todo', 'doing', 'review', 'done']);

/** Liest einen gespeicherten Schnappschuss geschützt – kaputtes JSON oder fremde Form ergibt null. */
function readSnapshot(phase: 'start' | 'end', row: { tasks: string; at: number } | undefined): SprintSnapshot | null {
  if (!row) return null;
  try {
    const list: unknown = JSON.parse(row.tasks);
    if (!Array.isArray(list)) return null;
    const tasks: SnapTask[] = [];
    for (const t of list) {
      if (!t || typeof t !== 'object' || typeof t.id !== 'string') continue;
      tasks.push({
        id: t.id,
        num: typeof t.num === 'number' ? t.num : null,
        title: typeof t.title === 'string' ? t.title : '',
        status: STATUSES.has(t.status) ? t.status : 'backlog',
        effort: typeof t.effort === 'number' ? t.effort : null,
        assigneeId: typeof t.assigneeId === 'string' ? t.assigneeId : null,
        doneAt: typeof t.doneAt === 'number' ? t.doneAt : null,
      });
    }
    return { phase, at: row.at, tasks };
  } catch {
    return null;
  }
}

/** Beide Schnappschüsse eines Sprints (kaputt = null). */
export function sprintSnapshots(sprintId: string): { start: SprintSnapshot | null; end: SprintSnapshot | null } {
  const row = (phase: string) => get<{ tasks: string; at: number }>('SELECT tasks, at FROM sprint_snapshots WHERE sprint_id = ? AND phase = ?', sprintId, phase);
  return { start: readSnapshot('start', row('start')), end: readSnapshot('end', row('end')) };
}
