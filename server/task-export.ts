// Aufgaben als Datei (PDF, CSV, TXT, JSON): oben ein Überblick – offen, fertig, niemandem zugewiesen, überfällig, je
// Person –, darunter die Aufgaben in Gruppen. Gerechnet wird einmal (buildTaskExport); jede Ausgabe zeigt dieselben
// Daten. Drei Zugänge führen hierher: die Web-App (GET /api/teams/:teamId/tasks/export), die öffentliche API
// (GET /api/v1/tasks/export) und das Werkzeug export_tasks für KIs.
import PDFDocument from 'pdfkit';
import type { Request, Response } from 'express';
import { all, get } from './db.ts';
import { rateLimit } from './auth.ts';
import { compareText, fmtDate, localeOf, tr } from './i18n.ts';
import { matchLang } from '../shared/i18n-config.ts';
import { api, auth, fail, me, originOf, param, refsByTask, requireMember, toTask } from './routes.ts';
import { memberByUsername, sprintRef } from './lookup.ts';
import { statsPerPerson } from './stats.ts';
import { clamp, FEATURES, fit, shape } from './export/fonts.ts';
import type { FontRole, Line, TextStyle } from './export/fonts.ts';
import type { Priority, Task, TaskStatus } from '../shared/types.ts';

export const TASK_EXPORT_FORMATS = ['pdf', 'csv', 'txt', 'json'] as const;
export type TaskExportFormat = (typeof TASK_EXPORT_FORMATS)[number];
export const TASK_EXPORT_GROUPS = ['status', 'person', 'sprint'] as const;
export type TaskExportGroup = (typeof TASK_EXPORT_GROUPS)[number];

/** Was eine Anfrage angeben kann (alles freiwillig außer dem Format). */
export interface TaskExportQuery {
  format?: unknown;
  /** all (Standard), open oder done */
  status?: unknown;
  /** none = niemandem zugewiesen, sonst Nutzername oder Nutzer-ID */
  assignee?: unknown;
  /** active, none oder die ID eines Sprints */
  sprint?: unknown;
  /** status (Standard), person oder sprint */
  group?: unknown;
  /** false = ohne Beschreibungen (nur PDF und TXT) */
  details?: unknown;
  /** Zeitverschiebung in Minuten wie `new Date().getTimezoneOffset()` */
  tz?: unknown;
}

export interface TaskExportFilter {
  status: 'all' | 'open' | 'done';
  /** null = alle, 'none' = niemandem zugewiesen, sonst Nutzer-ID */
  assignee: string | null;
  /** null = alle, 'none' = ohne Sprint, sonst Sprint-ID */
  sprint: string | null;
  group: TaskExportGroup;
  details: boolean;
  tz: number;
  /** Sprache der Beschriftungen und Datumsangaben: Code ('de') oder Locale ('en-GB', von localeOf) */
  lang: string;
}

export interface ExportTask {
  number: number | null;
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  statusLabel: string;
  priority: Priority;
  priorityLabel: string;
  label: string;
  /** Anzeigename der zuständigen Person, null = niemandem zugewiesen */
  assignee: string | null;
  assigneeUsername: string | null;
  sprint: string | null;
  /** Bereich (Board), zu dem die Aufgabe gehört */
  area: string | null;
  dueDate: string | null;
  overdue: boolean;
  effort: number | null;
  createdAt: number;
  createdBy: string | null;
  startedAt: number | null;
  doneAt: number | null;
  doneAtGuessed: boolean;
  /** Wer die Aufgabe auf „Fertig“ gesetzt hat (Mensch oder „Claude (…)“), soweit der Verlauf es weiß */
  doneBy: string | null;
  linked: { title: string; area: string; url: string }[];
}

export interface TaskExportPerson { name: string | null; open: number; done: number; total: number; effortOpen: number; effortDone: number }
export interface TaskExportGroupOut { key: string; title: string; count: number; open: number; done: number; tasks: ExportTask[] }

export interface TaskExport {
  team: { id: string; name: string };
  exportedAt: number;
  exportedBy: string;
  url: string;
  filter: TaskExportFilter & { text: string };
  summary: {
    total: number;
    open: number;
    done: number;
    byStatus: Record<TaskStatus, number>;
    unassigned: { total: number; open: number };
    overdue: number;
    effort: { total: number; open: number; done: number };
    /** null, wenn das Team die Statistik pro Person ausgeschaltet hat */
    people: TaskExportPerson[] | null;
  };
  groups: TaskExportGroupOut[];
}

// ───────── Namen und Reihenfolgen ─────────

/** Reihenfolge im Export: erst, woran gearbeitet wird, dann was ansteht, Fertiges zum Schluss. */
const STATUS_ORDER: TaskStatus[] = ['doing', 'review', 'todo', 'backlog', 'done'];
const STATUS_RANK = new Map<string, number>(STATUS_ORDER.map((s, i) => [s, i]));
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Text aus server-content:taskExport.* in der Sprache des Exports */
const tx = (lang: string, key: string, params?: Record<string, unknown>) => tr(lang, `server-content:taskExport.${key}`, params);
const statusName = (lang: string, s: string) => (STATUS_RANK.has(s) ? tx(lang, `status.${s}`) : s);
const priorityName = (lang: string, p: string) => (p in PRIORITY_RANK ? tx(lang, `priority.${p}`) : p);
/** JJJJ-MM-TT → Datum in der Sprache (de: TT.MM.JJJJ) */
const dayLabel = (lang: string, d: string) => fmtDate(lang, `${d.slice(0, 10)}T00:00:00Z`, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
/** Großbuchstaben nach den Regeln der Sprache (Türkisch: i → İ) */
const upper = (lang: string, s: string) => s.toLocaleUpperCase(matchLang(lang) ?? 'en');

function clock(tz: number, lang: string) {
  const local = (ms: number) => new Date(ms - tz * 60_000);
  const iso = (ms: number) => local(ms).toISOString().slice(0, 10);
  const dmy = (ms: number) => dayLabel(lang, iso(ms));
  const stamp = (ms: number) => tx(lang, 'stamp', { date: dmy(ms), time: fmtDate(lang, local(ms), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) });
  return { iso, dmy, stamp };
}

/**
 * Zeitverschiebung, wenn die Anfrage keine nennt (KIs, Skripte): deutsche Zeit, wie im Board-Chat (server/ai.ts) –
 * sonst stünde „Stand“ in UTC und „überfällig“ kippte erst eine oder zwei Stunden nach Mitternacht.
 */
export function defaultTz(now = Date.now()): number {
  const local = Date.parse(`${new Date(now).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).replace(' ', 'T')}Z`);
  return Number.isFinite(local) ? Math.round((now - local) / 60_000) : 0;
}

// ───────── Anfrage prüfen ─────────

const isOff = (v: unknown) => v === false || v === 'false' || v === '0' || v === 0;

/**
 * Liest die Angaben einer Anfrage. `bad` meldet einen Fehler – über HTTP als 400, bei einem KI-Werkzeug als Antwort
 * an die KI. `lang`: Sprache von Meldungen und Export (Code oder Locale; ohne Angabe Englisch, etwa für KIs).
 */
export function taskExportFilter(
  teamId: string, q: TaskExportQuery, bad: (message: string) => never = (m) => fail(400, m), lang?: string | null,
): TaskExportFilter {
  const l = lang || 'en';
  const status = q.status === undefined || q.status === '' ? 'all' : q.status;
  if (status !== 'all' && status !== 'open' && status !== 'done') bad(tx(l, 'errors.status'));

  let assignee: string | null = null;
  if (q.assignee !== undefined && q.assignee !== '' && q.assignee !== 'all') {
    if (typeof q.assignee !== 'string') bad(tx(l, 'errors.assigneeType'));
    if (q.assignee === 'none') assignee = 'none';
    else {
      const byId = get<{ user_id: string }>('SELECT user_id FROM team_members WHERE team_id = ? AND user_id = ?', teamId, q.assignee as string)?.user_id;
      assignee = byId ?? memberByUsername(teamId, q.assignee);
      if (!assignee) bad(tx(l, 'errors.assigneeUnknown', { name: q.assignee }));
    }
  }

  let sprint: string | null = null;
  if (q.sprint !== undefined && q.sprint !== '' && q.sprint !== 'all') {
    if (q.sprint === 'none') sprint = 'none';
    else {
      sprint = sprintRef(teamId, q.sprint);
      if (!sprint) bad(tx(l, q.sprint === 'active' ? 'errors.noActiveSprint' : 'errors.sprintUnknown'));
    }
  }

  const group = q.group === undefined || q.group === '' ? 'status' : q.group;
  if (!TASK_EXPORT_GROUPS.includes(group as TaskExportGroup)) bad(tx(l, 'errors.group', { values: TASK_EXPORT_GROUPS.join(', ') }));

  const tz = q.tz === undefined || q.tz === '' ? NaN : Number(q.tz);
  return {
    status: status as TaskExportFilter['status'], assignee, sprint, group: group as TaskExportGroup, details: !isOff(q.details),
    tz: Number.isFinite(tz) ? Math.max(-840, Math.min(840, tz)) : defaultTz(), lang: l,
  };
}

// ───────── Daten sammeln ─────────

/** Stellt den Export zusammen: Auswahl, Überblick und die Aufgaben in Gruppen. */
export function buildTaskExport(teamId: string, f: TaskExportFilter, by: string, origin: string, now = Date.now()): TaskExport {
  const lang = f.lang;
  const c = clock(f.tz, lang);
  const today = c.iso(now);
  const team = get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId);

  const users = new Map<string, { username: string; display_name: string | null } | null>();
  const user = (id: string | null) => {
    if (!id) return null;
    if (!users.has(id)) users.set(id, get<{ username: string; display_name: string | null }>('SELECT username, display_name FROM users WHERE id = ?', id) ?? null);
    return users.get(id) ?? null;
  };
  const nameOf = (id: string | null) => {
    const u = user(id);
    return u ? u.display_name || u.username : null;
  };

  const sprints = new Map(all<any>('SELECT id, name, status, start_date, end_date, created_at FROM sprints WHERE team_id = ?', teamId).map((s) => [s.id as string, s]));
  const boards = new Map(all<{ id: string; name: string }>('SELECT id, name FROM boards WHERE team_id = ?', teamId).map((b) => [b.id, b.name]));
  // Wer erledigt hat: der letzte Wechsel nach „Fertig“ je Aufgabe
  const doneBy = new Map<string, string>();
  for (const h of all<{ task_id: string; actor: string }>("SELECT task_id, actor FROM task_history WHERE team_id = ? AND to_status = 'done' ORDER BY at, id", teamId)) {
    if (h.actor) doneBy.set(h.task_id, h.actor);
  }

  const refs = refsByTask(teamId);
  let tasks: Task[] = all<any>('SELECT * FROM tasks WHERE team_id = ? ORDER BY position, created_at', teamId).map((r) => toTask(r, refs.get(r.id)));
  if (f.status === 'open') tasks = tasks.filter((t) => t.status !== 'done');
  if (f.status === 'done') tasks = tasks.filter((t) => t.status === 'done');
  if (f.assignee) tasks = tasks.filter((t) => (f.assignee === 'none' ? !t.assigneeId : t.assigneeId === f.assignee));
  if (f.sprint) tasks = tasks.filter((t) => (f.sprint === 'none' ? !t.sprintId : t.sprintId === f.sprint));

  const row = (t: Task): ExportTask => ({
    number: t.num, id: t.id, title: t.title, description: t.description,
    status: t.status, statusLabel: statusName(lang, t.status),
    priority: t.priority, priorityLabel: priorityName(lang, t.priority), label: t.label,
    assignee: nameOf(t.assigneeId), assigneeUsername: user(t.assigneeId)?.username ?? null,
    sprint: t.sprintId ? sprints.get(t.sprintId)?.name ?? null : null,
    area: t.boardId ? boards.get(t.boardId) ?? null : null,
    dueDate: t.dueDate, overdue: !!t.dueDate && t.status !== 'done' && t.dueDate < today,
    effort: t.effort, createdAt: t.createdAt, createdBy: nameOf(t.createdBy),
    startedAt: t.startedAt, doneAt: t.doneAt, doneAtGuessed: t.doneGuess,
    doneBy: t.status === 'done' ? doneBy.get(t.id) ?? null : null,
    linked: t.refs.map((r) => ({ title: r.title || tx(lang, 'item'), area: r.boardName, url: `${origin}/t/${teamId}/b/${r.boardId}?item=${r.itemId}` })),
  });

  const order = (a: ExportTask, b: ExportTask) =>
    STATUS_RANK.get(a.status)! - STATUS_RANK.get(b.status)!
    || (a.status === 'done'
      ? (b.doneAt ?? 0) - (a.doneAt ?? 0)
      : PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    || (a.number ?? 1e9) - (b.number ?? 1e9)
    || compareText(lang, a.title, b.title);

  // Gruppen: Schlüssel, Titel und Reihenfolge hängen an der gewählten Ordnung
  const keyOf = new Map<ExportTask, string>();
  const rows = tasks.map((t) => {
    const r = row(t);
    keyOf.set(r, f.group === 'status' ? t.status : f.group === 'person' ? t.assigneeId ?? '' : t.sprintId ?? '');
    return r;
  });
  const buckets = new Map<string, ExportTask[]>();
  for (const r of rows) {
    const k = keyOf.get(r)!;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(r);
  }
  const sprintTitle = (id: string) => {
    const s = sprints.get(id);
    if (!s) return tx(lang, 'sprint');
    const status = ['planned', 'active', 'done'].includes(s.status) ? tx(lang, `sprintStatus.${s.status}`) : s.status;
    return s.start_date && s.end_date
      ? tx(lang, 'sprintTitleSpan', { name: s.name, status, from: dayLabel(lang, s.start_date), to: dayLabel(lang, s.end_date) })
      : tx(lang, 'sprintTitle', { name: s.name, status });
  };
  const SPRINT_RANK: Record<string, number> = { active: 0, planned: 1, done: 2 };
  const keys = [...buckets.keys()].sort((a, b) => {
    if (f.group === 'status') return STATUS_RANK.get(a)! - STATUS_RANK.get(b)!;
    if (f.group === 'person') return a === '' ? -1 : b === '' ? 1 : compareText(lang, nameOf(a) ?? '', nameOf(b) ?? ''); // „niemand“ zuerst – das fällt sonst unter den Tisch
    if (a === '' || b === '') return a === '' ? 1 : -1; // „ohne Sprint“ zuletzt
    const sa = sprints.get(a);
    const sb = sprints.get(b);
    return (SPRINT_RANK[sa?.status] ?? 3) - (SPRINT_RANK[sb?.status] ?? 3)
      || String(sb?.start_date ?? '').localeCompare(String(sa?.start_date ?? ''))
      || (sb?.created_at ?? 0) - (sa?.created_at ?? 0);
  });
  const groups: TaskExportGroupOut[] = keys.map((k) => {
    const list = buckets.get(k)!.sort(order);
    const done = list.filter((t) => t.status === 'done').length;
    return {
      key: k || 'none',
      title: f.group === 'status' ? statusName(lang, k) : f.group === 'person' ? nameOf(k) ?? tx(lang, 'nobody') : k ? sprintTitle(k) : tx(lang, 'noSprint'),
      count: list.length, open: list.length - done, done, tasks: list,
    };
  });

  // Überblick
  const byStatus = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<TaskStatus, number>;
  const effort = { total: 0, open: 0, done: 0 };
  const persons = new Map<string, TaskExportPerson>();
  let overdue = 0;
  let unassigned = 0;
  let unassignedOpen = 0;
  for (const t of rows) {
    const isDone = t.status === 'done';
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    const e = t.effort ?? 0;
    effort.total += e;
    effort[isDone ? 'done' : 'open'] += e;
    if (t.overdue) overdue++;
    if (!t.assignee) {
      unassigned++;
      if (!isDone) unassignedOpen++;
    }
    const pk = t.assignee ?? '';
    if (!persons.has(pk)) persons.set(pk, { name: t.assignee, open: 0, done: 0, total: 0, effortOpen: 0, effortDone: 0 });
    const p = persons.get(pk)!;
    p.total++;
    p[isDone ? 'done' : 'open']++;
    p[isDone ? 'effortDone' : 'effortOpen'] += e;
  }
  const done = byStatus.done;
  const people = statsPerPerson(teamId)
    ? [...persons.values()].sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : compareText(lang, a.name, b.name)))
    : null;

  const parts = [tx(lang, `filter.${f.status}`)];
  if (f.assignee) parts.push(f.assignee === 'none' ? tx(lang, 'filter.unassigned') : tx(lang, 'filter.assignee', { name: nameOf(f.assignee) ?? '?' }));
  if (f.sprint) parts.push(f.sprint === 'none' ? tx(lang, 'filter.noSprint') : tx(lang, 'filter.sprint', { name: sprints.get(f.sprint)?.name ?? '?' }));
  parts.push(tx(lang, f.group === 'status' ? 'filter.byStatus' : f.group === 'person' ? 'filter.byPerson' : 'filter.bySprint'));

  return {
    team: { id: teamId, name: team?.name ?? tx(lang, 'team') },
    exportedAt: now, exportedBy: by, url: `${origin}/t/${teamId}/tasks`,
    filter: { ...f, text: parts.join(' · ') },
    summary: {
      total: rows.length, open: rows.length - done, done, byStatus,
      unassigned: { total: unassigned, open: unassignedOpen }, overdue, effort, people,
    },
    groups,
  };
}

// ───────── JSON ─────────

const isoTime = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);

export function taskExportJson(x: TaskExport): string {
  const task = (t: ExportTask) => ({
    number: t.number, id: t.id, title: t.title, description: t.description,
    status: t.status, statusLabel: t.statusLabel, priority: t.priority, priorityLabel: t.priorityLabel, label: t.label,
    assignee: t.assignee, assigneeUsername: t.assigneeUsername, unassigned: !t.assignee,
    sprint: t.sprint, area: t.area, dueDate: t.dueDate, overdue: t.overdue, effort: t.effort,
    createdAt: isoTime(t.createdAt), createdBy: t.createdBy, startedAt: isoTime(t.startedAt),
    doneAt: isoTime(t.doneAt), ...(t.doneAtGuessed ? { doneAtGuessed: true } : {}), doneBy: t.doneBy,
    linked: t.linked,
  });
  return JSON.stringify({
    app: 'Incuzio', kind: 'tasks', version: 1,
    team: x.team, exportedAt: isoTime(x.exportedAt), exportedBy: x.exportedBy, url: x.url,
    filter: { status: x.filter.status, assignee: x.filter.assignee, sprint: x.filter.sprint, groupedBy: x.filter.group, text: x.filter.text },
    summary: x.summary,
    groups: x.groups.map((g) => ({ key: g.key, title: g.title, count: g.count, open: g.open, done: g.done, tasks: g.tasks.map(task) })),
  }, null, 2);
}

// ───────── CSV ─────────

/** Eine Tabelle für Excel und Co.: eine Zeile je Aufgabe, Semikolon als Trenner, Datum in der Sprache (de: TT.MM.JJJJ). */
export function taskExportCsv(x: TaskExport): string {
  const lang = x.filter.lang;
  const c = clock(x.filter.tz, lang);
  const cell = (v: string | number | null | undefined) => {
    let t = typeof v === 'number' ? String(v) : String(v ?? '');
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`; // kein Text darf in Excel als Formel laufen
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const head = [
    'number', 'title', 'status', 'assignee', 'priority', 'label', 'sprint', 'area', 'dueDate', 'overdue', 'effort',
    'createdAt', 'createdBy', 'startedAt', 'doneAt', 'doneBy', 'linked', 'description',
  ].map((key) => tx(lang, `csv.${key}`));
  const lines = [head.map(cell).join(';')];
  for (const g of x.groups) {
    for (const t of g.tasks) {
      lines.push([
        t.number, t.title, t.statusLabel, t.assignee ?? tx(lang, 'csv.unassigned'), t.priorityLabel, t.label, t.sprint, t.area,
        t.dueDate ? dayLabel(lang, t.dueDate) : '', t.overdue ? tx(lang, 'csv.yes') : '', t.effort,
        c.dmy(t.createdAt), t.createdBy, t.startedAt ? c.dmy(t.startedAt) : '', t.doneAt ? c.dmy(t.doneAt) : '', t.doneBy,
        t.linked.map((l) => `${l.title} (${l.area})`).join(', '), t.description,
      ].map(cell).join(';'));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

// ───────── Text ─────────

/** Bricht einen Absatz auf `width` Zeichen um; jede Zeile bekommt die Einrückung davor. */
function wrapText(text: string, width: number, indent: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r\n|\r|\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > width) {
        out.push(indent + line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    out.push(line ? indent + line : '');
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

const statusLine = (x: TaskExport) =>
  STATUS_ORDER.filter((s) => x.summary.byStatus[s]).map((s) => `${statusName(x.filter.lang, s)} ${x.summary.byStatus[s]}`).join(' · ');

/** Die Übersicht als einfacher Text – zum Lesen, Einfügen in eine Nachricht oder für eine KI. */
export function taskExportText(x: TaskExport): string {
  const lang = x.filter.lang;
  const c = clock(x.filter.tz, lang);
  const s = x.summary;
  const W = 96;
  const rule = (ch: string) => ch.repeat(W);
  const out: string[] = [
    tx(lang, 'text.title', { team: x.team.name }),
    tx(lang, 'text.stand', { stamp: c.stamp(x.exportedAt), name: x.exportedBy }),
    tx(lang, 'selection', { filter: x.filter.text }),
    '',
    tx(lang, 'text.overview'),
  ];
  const kv = (k: string, v: string | number, note = '') => out.push(`  ${k.padEnd(22)}${String(v).padStart(5)}${note ? `   ${note}` : ''}`);
  kv(tx(lang, 'label.total'), s.total);
  kv(tx(lang, 'label.open'), s.open, s.open ? `(${STATUS_ORDER.filter((st) => st !== 'done' && s.byStatus[st]).map((st) => `${statusName(lang, st)} ${s.byStatus[st]}`).join(' · ')})` : '');
  kv(tx(lang, 'label.done'), s.done);
  kv(tx(lang, 'label.unassigned'), s.unassigned.total, s.unassigned.total ? tx(lang, 'text.unassignedOpen', { n: s.unassigned.open }) : '');
  kv(tx(lang, 'label.overdue'), s.overdue);
  if (s.effort.total) kv(tx(lang, 'label.effort'), s.effort.total, tx(lang, 'text.effortNote', { open: s.effort.open, done: s.effort.done }));

  if (s.people?.length) {
    const names = s.people.map((p) => p.name ?? tx(lang, 'nobody'));
    const w = Math.min(40, Math.max(6, ...names.map((n) => n.length)));
    const col = (key: string) => tx(lang, `label.${key}`).padStart(6);
    out.push('', tx(lang, 'text.byPerson'), `  ${tx(lang, 'label.person').padEnd(w)}  ${col('open')}  ${col('done')}  ${col('all')}`);
    s.people.forEach((p, i) => out.push(`  ${names[i].slice(0, w).padEnd(w)}  ${String(p.open).padStart(6)}  ${String(p.done).padStart(6)}  ${String(p.total).padStart(6)}`));
  }

  if (!x.groups.length) out.push('', tx(lang, 'empty'));
  for (const g of x.groups) {
    const tail = x.filter.group === 'status' ? `${g.count}` : tx(lang, 'text.groupTail', { n: g.count, open: g.open, done: g.done });
    out.push('', rule('═'), `${upper(lang, g.title)} (${tail})`, rule('═'));
    for (const t of g.tasks) {
      const nr = t.number != null ? `#${t.number}` : '–';
      const lead = `${nr.padEnd(5)} `;
      const pad = ' '.repeat(lead.length);
      const title = wrapText(t.title, W - lead.length, '');
      out.push('', lead + (title[0] ?? ''), ...title.slice(1).map((l) => pad + l));
      const facts = [
        tx(lang, 'text.status', { value: t.statusLabel }),
        tx(lang, 'text.assignee', { value: t.assignee ?? tx(lang, 'text.nobody') }),
        tx(lang, 'text.priority', { value: t.priorityLabel }),
      ];
      if (t.dueDate) facts.push(tx(lang, t.overdue ? 'text.dueOverdue' : 'text.due', { date: dayLabel(lang, t.dueDate) }));
      if (t.effort) facts.push(tx(lang, 'text.effort', { count: t.effort }));
      if (t.sprint) facts.push(tx(lang, 'text.sprint', { value: t.sprint }));
      if (t.label) facts.push(tx(lang, 'text.label', { value: t.label }));
      if (t.area) facts.push(tx(lang, 'text.area', { value: t.area }));
      if (t.startedAt) facts.push(tx(lang, 'text.started', { date: c.dmy(t.startedAt) }));
      if (t.doneAt) {
        const date = t.doneAtGuessed ? tx(lang, 'text.approx', { date: c.dmy(t.doneAt) }) : c.dmy(t.doneAt);
        facts.push(t.doneBy ? tx(lang, 'text.finishedBy', { date, name: t.doneBy }) : tx(lang, 'text.finished', { date }));
      }
      out.push(...wrapText(facts.join(' · '), W - pad.length, pad));
      if (t.linked.length) {
        const list = t.linked.map((l) => tx(lang, 'text.linkedItem', { title: l.title, area: l.area })).join(', ');
        out.push(...wrapText(tx(lang, 'text.linked', { list }), W - pad.length, pad));
      }
      if (x.filter.details && t.description.trim()) out.push(`${pad}${tx(lang, 'text.description')}`, ...wrapText(t.description.trim(), W - pad.length - 2, `${pad}  `));
    }
  }
  out.push('', rule('─'), `Incuzio · ${x.url}`);
  return out.join('\n') + '\n';
}

// ───────── PDF ─────────

const INK = '#1c1d21';
const MUTED = '#6b7280';
const HAIR = '#e3e5ea';
const SOFT = '#f3f4f7';
const RED = '#b42318';
const GREEN = '#17803d';

interface Col { key: string; title: string; w: number; right?: boolean }
interface RowLayout { title: Line[]; meta: Line | null; desc: Line[]; h: number }

/** Querformat A4: Kopf mit Überblick, dann je Gruppe eine Tabelle. Der Text bleibt Text (markierbar, durchsuchbar). */
export function taskExportPdf(x: TaskExport): Promise<Buffer> {
  const lang = x.filter.lang;
  const c = clock(x.filter.tz, lang);
  const s = x.summary;
  const PW = 841.89;
  const PH = 595.28;
  const M = 36;
  const W = PW - 2 * M;
  const BOTTOM = PH - M - 14; // darunter steht die Fußzeile

  const doc = new PDFDocument({
    size: [PW, PH], margin: 0, compress: true, bufferPages: true,
    info: { Title: tx(lang, 'pdf.title', { team: x.team.name }), Creator: 'Incuzio', Producer: 'Incuzio' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const fonts = new Set<string>();
  const st = (size: number, weight = 400, role: FontRole = 'sans'): TextStyle => ({ role, weight, size });
  /** Zeichnet eine fertig ausgemessene Zeile; `y` ist die Grundlinie. */
  const put = (line: Line, px: number, y: number, style: TextStyle, color: string) => {
    doc.fillColor(color);
    for (const run of line.runs) {
      if (!fonts.has(run.face.id)) {
        doc.registerFont(run.face.id, run.face.data);
        fonts.add(run.face.id);
      }
      doc.font(run.face.id).fontSize(style.size);
      doc.text(run.text, px + run.x, y, { lineBreak: false, baseline: 'alphabetic', features: FEATURES as any });
    }
  };
  /** Einzeiliger Text, bei Bedarf mit „…“ gekürzt; `right` richtet ihn an der rechten Kante von `maxW` aus. */
  const text = (value: string, px: number, y: number, style: TextStyle, color = INK, maxW = 0, right = false) => {
    const line = maxW ? fit(value, style, maxW) : shape(value, style);
    put(line, right && maxW ? px + maxW - line.width : px, y, style, color);
    return line.width;
  };
  const hair = (y: number, x0 = M, x1 = M + W) => doc.moveTo(x0, y).lineTo(x1, y).lineWidth(0.6).strokeColor(HAIR).stroke();

  let y = M;
  const page = () => {
    doc.addPage();
    y = M;
  };

  // Kopf
  text(tx(lang, 'pdf.title', { team: x.team.name }), M, y + 20, st(21, 700, 'display'), INK, W - 230);
  text(tx(lang, 'pdf.stand', { stamp: c.stamp(x.exportedAt) }), M + W - 220, y + 10, st(9), MUTED, 220, true);
  text(tx(lang, 'pdf.createdBy', { name: x.exportedBy }), M + W - 220, y + 22, st(9), MUTED, 220, true);
  y += 36;
  text(tx(lang, 'selection', { filter: x.filter.text }), M, y, st(9.5), MUTED, W);
  y += 14;

  // Kennzahlen
  // `note` steht klein rechts neben der Zahl – so bleibt die Beschriftung kurz genug für die Kachel
  const tiles: { value: string; label: string; color?: string; note?: string }[] = [
    { value: String(s.total), label: tx(lang, 'label.total') },
    { value: String(s.open), label: tx(lang, 'label.open') },
    { value: String(s.done), label: tx(lang, 'label.done'), color: s.done ? GREEN : undefined },
    { value: String(s.unassigned.total), label: tx(lang, 'pdf.unassignedTile'), note: s.unassigned.total && s.unassigned.open !== s.unassigned.total ? tx(lang, 'pdf.openOf', { n: s.unassigned.open }) : undefined },
    { value: String(s.overdue), label: tx(lang, 'label.overdue'), color: s.overdue ? RED : undefined },
    { value: s.effort.total ? String(s.effort.total) : '–', label: tx(lang, 'label.effort'), note: s.effort.total && s.effort.open !== s.effort.total ? tx(lang, 'pdf.openOf', { n: s.effort.open }) : undefined },
  ];
  const gap = 8;
  const tw = (W - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach((t, i) => {
    const tx = M + i * (tw + gap);
    doc.roundedRect(tx, y, tw, 44, 6).fill(SOFT);
    const vw = text(t.value, tx + 10, y + 22, st(17, 700), t.color ?? INK, tw - 20);
    if (t.note) text(t.note, tx + 10 + vw + 6, y + 22, st(8.5), MUTED, tw - 26 - vw);
    text(t.label, tx + 10, y + 36, st(8.5), MUTED, tw - 20);
  });
  y += 44 + 12;
  if (s.total) {
    text(statusLine(x), M, y, st(9.5), MUTED, W);
    y += 16;
  }

  // Nach Person
  if (s.people?.length) {
    y += 4;
    text(tx(lang, 'pdf.byPerson'), M, y + 9, st(11, 600), INK);
    y += 16;
    const pc = [
      { t: tx(lang, 'label.person'), w: 220 }, { t: tx(lang, 'label.open'), w: 60 }, { t: tx(lang, 'label.done'), w: 60 },
      { t: tx(lang, 'label.all'), w: 60 }, { t: tx(lang, 'label.effortOpen'), w: 90 }, { t: tx(lang, 'label.effortDone'), w: 90 },
    ];
    const head = () => {
      let px = M;
      pc.forEach((col, i) => {
        text(col.t, px + (i ? 0 : 6), y + 10, st(8.5, 600), MUTED, col.w - 6, i > 0);
        px += col.w;
      });
      y += 14;
      hair(y, M, M + pc.reduce((a, col) => a + col.w, 0));
    };
    head();
    for (const p of s.people) {
      if (y + 16 > BOTTOM) {
        page();
        head();
      }
      let px = M;
      const cells = [p.name ?? tx(lang, 'nobody'), String(p.open), String(p.done), String(p.total), p.effortOpen ? String(p.effortOpen) : '–', p.effortDone ? String(p.effortDone) : '–'];
      cells.forEach((v, i) => {
        text(v, px + (i ? 0 : 6), y + 11, st(9.5, i ? 400 : 500), i === 0 && p.name === null ? MUTED : INK, pc[i].w - 6, i > 0);
        px += pc[i].w;
      });
      y += 16;
      hair(y, M, M + pc.reduce((a, col) => a + col.w, 0));
    }
    y += 10;
  }

  // Tabellen je Gruppe
  const fixed: Col[] = [
    { key: 'nr', title: tx(lang, 'pdf.number'), w: 34 },
    ...(x.filter.group !== 'status' ? [{ key: 'status', title: tx(lang, 'pdf.status'), w: 64 }] : []),
    ...(x.filter.group !== 'person' ? [{ key: 'who', title: tx(lang, 'pdf.assignee'), w: 112 }] : []),
    { key: 'prio', title: tx(lang, 'pdf.priority'), w: 54 },
    { key: 'due', title: tx(lang, 'pdf.due'), w: 70 },
    { key: 'effort', title: tx(lang, 'pdf.effort'), w: 58, right: true },
    { key: 'done', title: tx(lang, 'pdf.done'), w: 134 },
  ];
  const titleW = W - fixed.reduce((a, col) => a + col.w, 0);
  const cols: Col[] = [fixed[0], { key: 'title', title: tx(lang, 'pdf.task'), w: titleW }, ...fixed.slice(1)];
  const PADX = 6;
  const TITLE = st(10, 500);
  const SMALL = st(8.5);

  const layout = (t: ExportTask): RowLayout => {
    const w = titleW - 2 * PADX;
    const title = clamp(t.title, TITLE, w, 2);
    const metaParts = [t.label, x.filter.group !== 'sprint' ? t.sprint : null, t.area, t.linked.length ? tx(lang, 'pdf.linked', { count: t.linked.length }) : null].filter(Boolean);
    const meta = metaParts.length ? fit(metaParts.join(' · '), SMALL, w) : null;
    const desc = x.filter.details && t.description.trim() ? clamp(t.description.trim().replace(/\s*\n\s*/g, ' '), SMALL, w, 2) : [];
    // „überfällig“ und „von …“ stehen als zweite Zeile in ihrer Spalte – dafür braucht die Zeile Platz
    const twoLines = t.overdue || (!!t.doneAt && !!t.doneBy);
    return { title, meta, desc, h: Math.max(twoLines ? 35 : 24, 7 + title.length * 13 + (meta ? 11 : 0) + desc.length * 11 + 5) };
  };

  const groupHead = (g: TaskExportGroupOut, again: boolean) => {
    const w = text(g.title, M, y + 12, st(12.5, 700), INK, W - 220);
    const tasks = tx(lang, 'tasks', { count: g.count });
    const note = x.filter.group === 'status' ? tasks : tx(lang, 'pdf.groupNote', { tasks, open: g.open, done: g.done });
    text(again ? tx(lang, 'pdf.continued', { note }) : note, M + w + 8, y + 12, st(9.5), MUTED, 210);
    y += 20;
  };
  const tableHead = () => {
    doc.rect(M, y, W, 17).fill(SOFT);
    let px = M;
    for (const col of cols) {
      text(col.title, px + PADX, y + 11.5, st(8.5, 600), MUTED, col.w - 2 * PADX, col.right);
      px += col.w;
    }
    y += 17;
  };
  const drawRow = (t: ExportTask, r: RowLayout) => {
    let px = M;
    const base = y + 7 + 9.5; // Grundlinie der ersten Zeile
    for (const col of cols) {
      const cx = px + PADX;
      const cw = col.w - 2 * PADX;
      switch (col.key) {
        case 'nr':
          text(t.number != null ? `#${t.number}` : '–', cx, base, st(9.5), MUTED, cw);
          break;
        case 'title': {
          let ly = base;
          for (const line of r.title) {
            put(line, cx, ly, TITLE, INK);
            ly += 13;
          }
          if (r.meta) {
            put(r.meta, cx, ly - 2, SMALL, MUTED);
            ly += 11;
          }
          for (const line of r.desc) {
            put(line, cx, ly - 2, SMALL, MUTED);
            ly += 11;
          }
          break;
        }
        case 'status':
          text(t.statusLabel, cx, base, st(9.5), t.status === 'done' ? GREEN : INK, cw);
          break;
        case 'who':
          text(t.assignee ?? tx(lang, 'pdf.unassigned'), cx, base, st(9.5), t.assignee ? INK : MUTED, cw);
          break;
        case 'prio':
          text(t.priorityLabel, cx, base, st(9.5, t.priority === 'high' ? 600 : 400), t.priority === 'low' ? MUTED : INK, cw);
          break;
        case 'due':
          if (t.dueDate) {
            text(dayLabel(lang, t.dueDate), cx, base, st(9.5, t.overdue ? 600 : 400), t.overdue ? RED : INK, cw);
            if (t.overdue) text(tx(lang, 'pdf.overdue'), cx, base + 11, SMALL, RED, cw);
          } else {
            text('–', cx, base, st(9.5), MUTED, cw);
          }
          break;
        case 'effort':
          text(t.effort ? String(t.effort) : '–', cx, base, st(9.5), t.effort ? INK : MUTED, cw, true);
          break;
        case 'done':
          if (t.doneAt) {
            text(t.doneAtGuessed ? tx(lang, 'text.approx', { date: c.dmy(t.doneAt) }) : c.dmy(t.doneAt), cx, base, st(9.5), INK, cw);
            if (t.doneBy) text(tx(lang, 'pdf.doneBy', { name: t.doneBy }), cx, base + 11, SMALL, MUTED, cw);
          } else if (t.startedAt) {
            text(tx(lang, 'pdf.inProgressSince', { date: c.dmy(t.startedAt) }), cx, base, SMALL, MUTED, cw);
          } else {
            text('–', cx, base, st(9.5), MUTED, cw);
          }
          break;
      }
      px += col.w;
    }
    y += r.h;
    hair(y);
  };

  if (!x.groups.length) text(tx(lang, 'empty'), M, y + 14, st(11), MUTED, W);
  for (const g of x.groups) {
    const first = layout(g.tasks[0]);
    // Überschrift, Tabellenkopf und die erste Zeile gehören zusammen auf eine Seite
    if (y + 20 + 17 + first.h > BOTTOM) page();
    groupHead(g, false);
    tableHead();
    g.tasks.forEach((t, i) => {
      const r = i === 0 ? first : layout(t);
      if (y + r.h > BOTTOM) {
        page();
        groupHead(g, true);
        tableHead();
      }
      drawRow(t, r);
    });
    y += 14;
  }

  // Fußzeile auf jeder Seite
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    text(tx(lang, 'pdf.footer', { team: x.team.name }), M, PH - M + 6, st(8.5), MUTED, W - 120);
    text(tx(lang, 'pdf.page', { page: i + 1, pages: range.count }), M + W - 120, PH - M + 6, st(8.5), MUTED, 120, true);
  }
  doc.flushPages();
  doc.end();
  return done;
}

// ───────── Ausliefern ─────────

export const TASK_EXPORT_MIME: Record<TaskExportFormat, string> = {
  pdf: 'application/pdf', csv: 'text/csv; charset=utf-8', txt: 'text/plain; charset=utf-8', json: 'application/json; charset=utf-8',
};
/** Kennung am Dateianfang, an der Excel und der Windows-Editor UTF-8 erkennen (sonst werden aus Umlauten Zeichensalat). */
const BOM = '﻿';

export function taskExportFileName(x: TaskExport, format: TaskExportFormat): string {
  // eslint-disable-next-line no-control-regex
  const team = x.team.name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60) || tx(x.filter.lang, 'team');
  return `${tx(x.filter.lang, 'fileName', { team, date: clock(x.filter.tz, x.filter.lang).iso(x.exportedAt) })}.${format}`;
}

/** Der Export als Bytes, so wie er heruntergeladen wird. */
export async function renderTaskExport(x: TaskExport, format: TaskExportFormat): Promise<Buffer> {
  if (format === 'pdf') return taskExportPdf(x);
  if (format === 'json') return Buffer.from(taskExportJson(x), 'utf8');
  return Buffer.from(BOM + (format === 'csv' ? taskExportCsv(x) : taskExportText(x).replace(/\n/g, '\r\n')), 'utf8');
}

/** Baut den Export und schickt ihn als Datei. Ob die anfragende Seite das Team sehen darf, hat der Aufrufer geprüft. */
export async function sendTaskExport(res: Response, teamId: string, q: TaskExportQuery, by: string, origin: string): Promise<void> {
  // Sprache der Anfrage (mit regionalem Englisch, z. B. en-GB für das Datum); ohne Anfrage Englisch
  const req = res.req as Request | undefined;
  const lang = req ? localeOf(req) : 'en';
  const format = TASK_EXPORT_FORMATS.find((f) => f === q.format);
  if (!format) fail(400, tr(lang, 'server-content:export.errors.format', { values: TASK_EXPORT_FORMATS.join(', ') }));
  const x = buildTaskExport(teamId, taskExportFilter(teamId, q, undefined, lang), by, origin);
  const body = await renderTaskExport(x, format!);
  res.setHeader('Content-Type', TASK_EXPORT_MIME[format!]);
  res.setHeader('Content-Disposition', `attachment; filename="${tx(lang, 'fileAscii')}.${format}"; filename*=UTF-8''${encodeURIComponent(taskExportFileName(x, format!))}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Export-Tasks', String(x.summary.total));
  res.end(body);
}

// ───────── Zugang der Web-App ─────────

api.get('/teams/:teamId/tasks/export', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  if (!rateLimit(`taskexport:${me(res).id}`, 30, 60_000)) fail(429, tr(req.lang, 'server-content:export.errors.rateLimit'));
  await sendTaskExport(res, teamId, req.query, me(res).display_name || me(res).username, originOf(req));
});
