// Ereignisse auf dem Zeitstrahl des Teams: Meilensteine (Firmengründung, Game-Release, Produktstart …) und Termine mit
// Zeitraum (Messe, Urlaub, Testphase). Für App, REST, MCP und Claude dieselbe Prüfung und Speicherung.
import { nanoid } from 'nanoid';
import { all, get, run } from './db.ts';
import { EVENT_KINDS } from '../shared/types.ts';
import type { EventKind, TeamEvent } from '../shared/types.ts';
import { DEFAULT_LANG } from '../shared/i18n-config.ts';
import { tr } from './i18n.ts';

export const EVENT_COLORS = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'] as const;

export const toEvent = (r: any): TeamEvent => ({
  id: r.id, teamId: r.team_id, title: r.title, description: r.description, date: r.date, endDate: r.end_date ?? null,
  kind: r.kind, color: r.color, createdBy: r.created_by ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
});

/** Ein echtes Kalenderdatum als JJJJ-MM-TT (nicht nur die Form – der 31.02. fällt durch). */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Ereignisse eines Teams, optional nur die, die einen Zeitraum berühren. Nach Datum sortiert. */
export function listEvents(teamId: string, from?: string | null, to?: string | null): TeamEvent[] {
  const where = ['team_id = ?'];
  const args: string[] = [teamId];
  if (from) { where.push('COALESCE(end_date, date) >= ?'); args.push(from); }
  if (to) { where.push('date <= ?'); args.push(to); }
  return all<any>(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY date, created_at`, ...args).map(toEvent);
}

export interface EventInput { title?: unknown; description?: unknown; date?: unknown; endDate?: unknown; kind?: unknown; color?: unknown }

/**
 * Prüft eine Eingabe gegen den bisherigen Stand; gibt den neuen Stand oder eine verständliche Meldung zurück
 * (in der Sprache `lang`).
 */
export function checkEvent(input: EventInput, old?: TeamEvent, lang: string = DEFAULT_LANG): { value?: Omit<TeamEvent, 'id' | 'teamId' | 'createdBy' | 'createdAt' | 'updatedAt'>; error?: string } {
  const has = (k: keyof EventInput) => input[k] !== undefined;
  const title = has('title') ? String(input.title ?? '').trim().slice(0, 120) : old?.title ?? '';
  if (!title) return { error: tr(lang, 'server-errors:event.titleRequired') };
  const date = has('date') ? input.date : old?.date;
  if (!isDay(date)) return { error: tr(lang, 'server-errors:event.dateInvalid', { value: String(date ?? '') }) };
  let endDate: string | null = has('endDate') ? (input.endDate === null || input.endDate === '' ? null : (input.endDate as string)) : old?.endDate ?? null;
  if (endDate !== null && !isDay(endDate)) return { error: tr(lang, 'server-errors:event.endDateInvalid', { value: String(endDate) }) };
  if (endDate !== null && endDate < date) return { error: tr(lang, 'server-errors:event.endBeforeStart') };
  if (endDate === date) endDate = null;
  const kind: EventKind = has('kind') ? ((EVENT_KINDS as readonly string[]).includes(String(input.kind)) ? (input.kind as EventKind) : 'milestone') : old?.kind ?? (endDate ? 'event' : 'milestone');
  const color = has('color') ? ((EVENT_COLORS as readonly string[]).includes(String(input.color)) ? String(input.color) : 'purple') : old?.color ?? (kind === 'milestone' ? 'purple' : 'teal');
  const description = has('description') ? String(input.description ?? '').trim().slice(0, 2000) : old?.description ?? '';
  return { value: { title, description, date, endDate, kind, color } };
}

export function getEvent(id: string): TeamEvent | null {
  const r = get<any>('SELECT * FROM events WHERE id = ?', id);
  return r ? toEvent(r) : null;
}

export function insertEvent(teamId: string, value: NonNullable<ReturnType<typeof checkEvent>['value']>, userId: string | null): TeamEvent {
  const id = nanoid(12);
  const now = Date.now();
  run(
    'INSERT INTO events (id, team_id, title, description, date, end_date, kind, color, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, teamId, value.title, value.description, value.date, value.endDate, value.kind, value.color, userId, now, now,
  );
  return getEvent(id)!;
}

export function saveEvent(id: string, value: NonNullable<ReturnType<typeof checkEvent>['value']>): TeamEvent {
  run(
    'UPDATE events SET title = ?, description = ?, date = ?, end_date = ?, kind = ?, color = ?, updated_at = ? WHERE id = ?',
    value.title, value.description, value.date, value.endDate, value.kind, value.color, Date.now(), id,
  );
  return getEvent(id)!;
}

export const removeEvent = (id: string) => run('DELETE FROM events WHERE id = ?', id);

/** Datum für Menschen: 15.03.2027 bzw. 15.03.–18.03.2027 */
export function dayDe(date: string, end?: string | null): string {
  const f = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  return end ? `${f(date).slice(0, 6)}–${f(end)}` : f(date);
}
