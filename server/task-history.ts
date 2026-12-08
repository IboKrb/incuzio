// Aufgaben-Verlauf: jeder Statuswechsel mit Zeit und Person, dazu „angefangen am“ und „erledigt am“ an der Aufgabe.
// Grundlage für die Statistiken. Wer den Status einer Aufgabe ändert, ruft trackStatus auf.
import { all, get, run } from './db.ts';
import { EFFORTS } from '../shared/types.ts';

/** Status, ab denen eine Aufgabe als angefangen gilt. */
const STARTED = new Set(['doing', 'review', 'done']);

export interface Who {
  userId: string | null;
  /** Anzeigename, z. B. „Anna“ oder „Kartograf (API)“ */
  actor: string;
}

/**
 * Hält einen Statuswechsel fest (auch das Anlegen: `from` = null). Setzt „angefangen am“ beim ersten Wechsel nach
 * In Arbeit, Review oder Erledigt und „erledigt am“ beim Wechsel nach Erledigt; wer eine erledigte Aufgabe wieder öffnet,
 * nimmt das Erledigt-Datum weg. Muss nach dem Speichern des neuen Status laufen.
 */
export function trackStatus(teamId: string, taskId: string, from: string | null, to: string, who: Who, at = Date.now()) {
  if (from === to) return;
  run(
    'INSERT INTO task_history (team_id, task_id, from_status, to_status, user_id, actor, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    teamId, taskId, from, to, who.userId, who.actor.slice(0, 120), at,
  );
  run(
    `UPDATE tasks SET started_at = CASE WHEN ? = 1 AND started_at IS NULL THEN ? ELSE started_at END,
       done_at = CASE WHEN ? = 1 THEN ? ELSE NULL END, done_guess = 0 WHERE id = ?`,
    STARTED.has(to) ? 1 : 0, at, to === 'done' ? 1 : 0, at, taskId,
  );
}

/** Aufwand aus einer Eingabe: 1, 2, 3, 5 oder 8 Punkte; 0, null oder leer entfernt ihn. undefined = unverändert. */
export function effortOf(v: unknown, old: number | null = null): number | null {
  if (v === undefined) return old;
  if (v === null || v === '' || v === 0 || v === '0') return null;
  const n = Number(v);
  return (EFFORTS as readonly number[]).includes(n) ? n : old;
}

/** Ist der Aufwand gültig (für Fehlermeldungen)? */
export const validEffort = (v: unknown) => v === undefined || v === null || v === '' || v === 0 || (EFFORTS as readonly number[]).includes(Number(v));

/**
 * Erledigt-Daten für Aufgaben aus der Zeit vor der Aufzeichnung: aus dem Aktivitätsprotokoll, sonst die letzte Änderung
 * der Aufgabe (dann als geschätzt markiert). Läuft bei jedem Start, fasst aber nur erledigte Aufgaben ohne Datum an.
 */
export function backfillTaskDates(): number {
  const rows = all<{ id: string; team_id: string; updated_at: number }>(
    "SELECT id, team_id, updated_at FROM tasks WHERE status = 'done' AND done_at IS NULL",
  );
  for (const t of rows) {
    const log = get<{ at: number | null }>(
      "SELECT MAX(created_at) AS at FROM activity WHERE team_id = ? AND kind = 'task.done' AND json_extract(meta, '$.taskId') = ?",
      t.team_id, t.id,
    );
    if (log?.at) run('UPDATE tasks SET done_at = ?, done_guess = 0 WHERE id = ?', log.at, t.id);
    else run('UPDATE tasks SET done_at = ?, done_guess = 1 WHERE id = ?', t.updated_at, t.id);
  }
  return rows.length;
}

/** Datum (JJJJ-MM-TT, Ortszeit des Servers) eines Zeitpunkts – für Ausgaben an KIs. */
export const dayOf = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : undefined);
