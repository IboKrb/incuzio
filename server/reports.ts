// Berichte: Sprint-Bericht, Wochenstatus und Projektstand als eingefrorene Momentaufnahmen. Beim Erstellen werden
// die Fakten (nur Daten – Zahlen, Tage, Titel, Namen, Kennungen –, keine fertigen Sätze) einmal gerechnet und als JSON
// gespeichert; danach ändern sie sich nie mehr. Das Dokument in der Sprache des Lesers baut server/report-doc.ts, die
// Dateien (Markdown, PDF) server/report-render.ts.
//
// Import-Reihenfolge (Fallstrick): reports.ts → briefing.ts → ai-tools.ts → reports.ts ist ein Kreis. Auf oberster
// Ebene benutzt diese Datei deshalb nur `api` und `auth` aus routes.ts (das immer zuerst fertig ist); die Konstanten
// REPORT_KINDS/REPORT_LIMITS liegen in shared/types.ts.
import { nanoid } from 'nanoid';
import { all, get, run } from './db.ts';
import { api, auth, fail, ID_RE, me, param, requireMember, roleIn } from './routes.ts';
import { rateLimit } from './auth.ts';
import { compareText, localeOf, tr } from './i18n.ts';
import { appUrl, COLORS, logActivity, t18 } from './activity.ts';
import { notifyTeam } from './ws.ts';
import { sprintRef } from './lookup.ts';
import { buildTaskExport, defaultTz } from './task-export.ts';
import type { ExportTask } from './task-export.ts';
import { computeStats, isAi, statsPerPerson, teamFeatures } from './stats.ts';
import { buildBriefing, teamDecisions } from './briefing.ts';
import { getStructure } from './structure.ts';
import { isDay, listEvents } from './events.ts';
import { sprintSnapshots } from './sprint-snapshots.ts';
import type { SnapTask } from './sprint-snapshots.ts';
import { readFacts, reportDoc, reportTitle, titleText } from './report-doc.ts';
import { REPORT_FORMATS, sendReportFile } from './report-render.ts';
import { REPORT_KINDS, REPORT_LIMITS, TASK_STATUSES } from '../shared/types.ts';
import type { EventKind, Priority, ReportKind, ReportSummary, ReportVia, SprintStatus, TaskStatus, TeamRole } from '../shared/types.ts';

const DAY = 86_400_000;

/** Meldet einen Fehler: über HTTP als 400, bei einem Werkzeug als Antwort an die KI. */
type Bad = (message: string) => never;

/** Wer handelt: Person in der App, Claude im Chat oder ein Schlüssel über die API. */
export interface Who { userId: string | null; actor: string; via: ReportVia; lang?: string | null }
export interface CreateInput { kind?: unknown; sprint?: unknown; week?: unknown; title?: unknown; note?: unknown; tz?: unknown }
export interface ReportRow {
  id: string; team_id: string; kind: ReportKind; title: string | null; subject: string | null; note: string;
  note_by: string | null; note_at: number | null; params: string; facts: string; period_from: string | null; period_to: string | null;
  sprint_id: string | null; created_by: string | null; actor: string; via: ReportVia; created_at: number; updated_at: number;
}
export interface Resolved {
  kind: ReportKind;
  tz: number;
  sprintId: string | null;
  week: { from: string; to: string; fromMs: number; toMs: number; complete: boolean } | null;
}

// ───────── Fakten (JSON-Form, Version 1) ─────────

/** Eine Aufgabe im Bericht. Nie mit übersetzten Namen (Status, Priorität) – die kommen erst im Dokument dazu. */
export interface ReportTask {
  id: string; num: number | null; title: string; status: TaskStatus; priority: Priority | null;
  assignee: string | null; effort: number | null; due: string | null; overdue: boolean;
  startedAt: number | null; doneAt: number | null; guessed: boolean; doneBy: string | null;
  change?: 'added' | 'removed';
  /** Die Aufgabe ist inzwischen gelöscht – Titel, Nummer, Aufwand und Status stammen aus dem Schnappschuss */
  gone?: true;
}
/** name: null = niemandem zugewiesen bzw. ein ehemaliges Mitglied */
export interface Person { name: string | null; done: number; open: number; effortDone: number }

export interface SprintFacts {
  v: 1; kind: 'sprint'; team: string; tz: number; at: number;
  sprint: { id: string; name: string; goal: string; status: SprintStatus; startDate: string | null; endDate: string | null; startedAt: number | null; endedAt: number | null };
  planBasis: 'start' | 'now'; endBasis: 'end' | 'now';
  totals: {
    planned: number; added: number; removed: number; done: number; open: number; effortPlanned: number; effortDone: number;
    /** Aufwand der Ende-Menge – die Grundmenge der Kachel „Aufwand“ (fehlt in Berichten, die vor dieser Zahl entstanden) */
    effortTotal?: number;
    overdue: number; avgCycleDays: number | null; medianCycleDays: number | null;
  };
  /** total = Aufgaben der Ende-Menge, die Grundmenge von „erledigt“ (fehlt in älteren Berichten – dann gilt planned) */
  prev: { name: string; planned: number; done: number; total?: number; effortDone: number } | null;
  burndown: { date: string; remaining: number; ideal: number }[];
  done: ReportTask[]; open: ReportTask[]; changes: ReportTask[]; cut: { done: number; open: number; changes: number };
  people: Person[] | null; ai: { human: number; ai: number }; guessed: number;
}

export interface WeeklyFacts {
  v: 1; kind: 'weekly'; team: string; tz: number; at: number; from: string; to: string; complete: boolean;
  totals: { done: number; effortDone: number; started: number; created: number; overdue: number; dueNext: number };
  prev: { done: number; effortDone: number; started: number; created: number };
  done: ReportTask[]; started: ReportTask[]; overdue: ReportTask[]; dueNext: ReportTask[];
  cut: { done: number; started: number; overdue: number; dueNext: number };
  sprint: { name: string; done: number; total: number; endDate: string | null } | null;
  milestone: { title: string; date: string; dueByThen: number; openByThen: number } | null;
  decisions: { name: string; state: string; date: string | null; board: string }[];
  activity: {
    boardHuman: number; boardAi: number; doneHuman: number; doneAi: number; boards: { name: string; count: number }[];
    notable: { at: number; actor: string; text: string; meta: Record<string, unknown> }[]; since: number | null;
  };
  aiChanges: number | null; people: Person[] | null; guessed: number;
}

export interface ProjectFacts {
  v: 1; kind: 'project'; team: string; tz: number; at: number;
  counts: { boards: number; items: number; structured: number; unverifiedAi: number };
  trust: { verified: number; unverifiedAi: number; changedSinceVerification: number; verificationOutdated: number; noVerification: number };
  sprints: { name: string; goal: string; endDate: string | null; done: number; total: number }[];
  milestones: { title: string; kind: EventKind; date: string; endDate: string | null; dueByThen: number | null; openByThen: number | null }[];
  tasks: { byStatus: Record<TaskStatus, number>; done: number; overdue: number; unassignedOpen: number; avgCycleDays: number | null };
  /** die letzten 6 Monate, 'JJJJ-MM', ältester zuerst */
  months: { period: string; done: number; effort: number }[];
  features: { name: string; state: string | null; done: number; tasks: number; effort: number; doneAt: string | null }[]; featuresTotal: number;
  decisions: { open: { name: string; board: string }[]; openTotal: number; decided: number };
  /** kind = Name der Art, wie ihn die englische Vorlage bzw. das Team nennt; id = Kennung der Art (fehlt in älteren Berichten) */
  build: { id?: string; kind: string; total: number }[]; boards: { name: string; items: number; frames: number }[];
  people: Person[] | null; guessed: number;
}
export type ReportFacts = SprintFacts | WeeklyFacts | ProjectFacts;

// ───────── Ortszeit ─────────
// tz = Minuten wie getTimezoneOffset(): Ortszeit = UTC − tz. Gerechnet wird mit UTC-Datumsfunktionen auf der Ortszeit.

const localDay = (ms: number, tz: number) => new Date(ms - tz * 60_000).toISOString().slice(0, 10);
const dayStart = (d: string, tz: number) => Date.parse(`${d}T00:00:00Z`) + tz * 60_000;
const dayEnd = (d: string, tz: number) => Date.parse(`${d}T00:00:00Z`) + DAY - 1 + tz * 60_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** Montag = 0 … Sonntag = 6 */
const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const mondayOf = (d: string) => addDays(d, -weekday(d));
const round1 = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ───────── Parameter ─────────

/**
 * Woche (Mo–So) in Ortszeit tz. week: 'current' | 'last' | JJJJ-MM-TT | undefined (= current, montags last).
 * null = ungültig, 'future' = Datum nach heute, 'old' = älter als zwei Jahre.
 */
export function weekRange(week: unknown, tz: number, now: number): Resolved['week'] | 'future' | 'old' | null {
  const today = localDay(now, tz);
  const w = week === undefined || week === null || week === '' ? (weekday(today) === 0 ? 'last' : 'current') : week;
  let monday: string;
  if (w === 'current') monday = mondayOf(today);
  else if (w === 'last') monday = addDays(mondayOf(today), -7);
  else if (isDay(w)) {
    if (w > today) return 'future';
    if (w < addDays(today, -730)) return 'old';
    monday = mondayOf(w);
  } else return null;
  const to = addDays(monday, 6);
  const fromMs = dayStart(monday, tz);
  const toMs = dayEnd(to, tz);
  return { from: monday, to, fromMs, toMs, complete: toMs < now };
}

const lastDoneSprint = (teamId: string) =>
  get<{ id: string }>("SELECT id FROM sprints WHERE team_id = ? AND status = 'done' ORDER BY COALESCE(end_date, '') DESC, created_at DESC LIMIT 1", teamId)?.id ?? null;

/** Sprint zu undefined | 'active' | 'last' | ID (nur eigenes Team). undefined = laufender, sonst zuletzt abgeschlossener. */
export function reportSprint(teamId: string, ref: unknown): { id: string } | { error: 'noSprint' | 'noActiveSprint' | 'sprintUnknown' } {
  if (ref === undefined || ref === null || ref === '') {
    const id = sprintRef(teamId, 'active') ?? lastDoneSprint(teamId);
    return id ? { id } : { error: 'noSprint' };
  }
  if (ref === 'active') {
    const id = sprintRef(teamId, 'active');
    return id ? { id } : { error: 'noActiveSprint' };
  }
  if (ref === 'last') {
    const id = lastDoneSprint(teamId);
    return id ? { id } : { error: 'noSprint' };
  }
  const id = sprintRef(teamId, ref);
  return id ? { id } : { error: 'sprintUnknown' };
}

/** Prüft Art, Sprint, Woche und Zeitzone und löst sie auf. Meldungen in `lang` (server-errors:report.*). */
export function reportParams(teamId: string, q: CreateInput, bad: Bad, lang: string, now = Date.now()): Resolved {
  const kind = REPORT_KINDS.find((k) => k === q.kind);
  if (!kind) return bad(tr(lang, 'server-errors:report.kind', { values: REPORT_KINDS.join(', ') }));
  const rawTz = q.tz === undefined || q.tz === null || q.tz === '' ? NaN : Number(q.tz);
  const tz = Number.isFinite(rawTz) ? Math.max(-840, Math.min(840, Math.round(rawTz))) : defaultTz(now);
  let sprintId: string | null = null;
  let week: Resolved['week'] = null;
  if (kind === 'sprint') {
    const s = reportSprint(teamId, q.sprint);
    if ('error' in s) {
      if (s.error === 'noActiveSprint') return bad(tr(lang, 'server-errors:report.noActiveSprint'));
      if (s.error === 'sprintUnknown') return bad(tr(lang, 'server-errors:report.sprintUnknown'));
      return bad(tr(lang, 'server-errors:report.noSprint'));
    }
    sprintId = s.id;
  }
  if (kind === 'weekly') {
    const w = weekRange(q.week, tz, now);
    if (w === null) return bad(tr(lang, 'server-errors:report.week'));
    if (w === 'future') return bad(tr(lang, 'server-errors:report.weekFuture'));
    if (w === 'old') return bad(tr(lang, 'server-errors:report.weekTooOld'));
    week = w;
  }
  return { kind, tz, sprintId, week };
}

// ───────── Bausteine der Fakten ─────────

const teamName = (teamId: string) => get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId)?.name ?? '';

/** Alle Aufgaben des Teams aus dem Aufgaben-Export – dieselben Regeln für „überfällig“, „erledigt von“ und Namen. */
function exportList(teamId: string, tz: number, now: number): ExportTask[] {
  const x = buildTaskExport(teamId, { status: 'all', assignee: null, sprint: null, group: 'status', details: false, tz, lang: 'en' }, 'Incuzio', '', now);
  return x.groups.flatMap((g) => g.tasks);
}

/** Nur die Felder, die sprachneutral sind – nie statusLabel oder priorityLabel. */
const reportTask = (t: ExportTask): ReportTask => ({
  id: t.id, num: t.number, title: t.title, status: t.status, priority: t.priority, assignee: t.assignee, effort: t.effort,
  due: t.dueDate, overdue: t.overdue, startedAt: t.startedAt, doneAt: t.doneAt, guessed: t.doneAtGuessed, doneBy: t.doneBy,
});

function cap<T>(list: T[], max: number): { list: T[]; cut: number } {
  return list.length > max ? { list: list.slice(0, max), cut: list.length - max } : { list, cut: 0 };
}

const effortOf = (list: { effort: number | null }[]) => list.reduce((n, t) => n + (t.effort ?? 0), 0);

function cycle(list: { startedAt: number | null; doneAt: number | null }[]): { avg: number | null; median: number | null } {
  const days = list.filter((t) => t.startedAt && t.doneAt && t.doneAt >= t.startedAt).map((t) => (t.doneAt! - t.startedAt!) / DAY);
  if (!days.length) return { avg: null, median: null };
  return { avg: round1(days.reduce((a, b) => a + b, 0) / days.length), median: round1(median(days)) };
}

/** Zählt je Person selbst aus der Aufgabenliste – ohne die übersetzten Namen der Statistik. */
function tally(done: { assignee: string | null; effort: number | null }[], open: { assignee: string | null }[]): Person[] {
  const map = new Map<string, Person>();
  const of = (name: string | null) => {
    const key = name ?? '\u0000';
    if (!map.has(key)) map.set(key, { name, done: 0, open: 0, effortDone: 0 });
    return map.get(key)!;
  };
  for (const t of done) {
    const p = of(t.assignee);
    p.done++;
    p.effortDone += t.effort ?? 0;
  }
  for (const t of open) of(t.assignee).open++;
  return [...map.values()].sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : compareText('en', a.name, b.name)));
}

/** Konten der Mitglieder: ID → Anzeigename (für die Regel „Mensch oder KI“, wie in stats.ts). */
const memberNames = (teamId: string) => new Map(all<{ id: string; display_name: string }>(
  'SELECT u.id, u.display_name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?', teamId,
).map((u) => [u.id, u.display_name]));

interface DoneEntry { actor: string; userId: string | null; at: number }
/** Alle Wechsel nach „Fertig“ je Aufgabe, ältester zuerst. */
function doneHistory(teamId: string): Map<string, DoneEntry[]> {
  const out = new Map<string, DoneEntry[]>();
  for (const h of all<{ task_id: string; actor: string; user_id: string | null; at: number }>(
    "SELECT task_id, actor, user_id, at FROM task_history WHERE team_id = ? AND to_status = 'done' ORDER BY at, id", teamId,
  )) {
    if (!out.has(h.task_id)) out.set(h.task_id, []);
    out.get(h.task_id)!.push({ actor: h.actor ?? '', userId: h.user_id ?? null, at: h.at });
  }
  return out;
}
const lastBefore = (list: DoneEntry[] | undefined, limit: number) => {
  if (!list) return null;
  for (let i = list.length - 1; i >= 0; i--) if (list[i].at <= limit) return list[i];
  return null;
};

const STATUS_RANK: Record<string, number> = { doing: 0, review: 1, todo: 2, backlog: 3, done: 4 };
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };
/** Offenes wie im Aufgaben-Export: woran gearbeitet wird zuerst, dann Priorität und Fälligkeit. */
const openOrder = (a: ReportTask, b: ReportTask) =>
  (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)
  || (PRIORITY_RANK[a.priority ?? 'medium'] ?? 1) - (PRIORITY_RANK[b.priority ?? 'medium'] ?? 1)
  || (a.due ?? '9999').localeCompare(b.due ?? '9999')
  || (a.num ?? 1e9) - (b.num ?? 1e9);
/** Erledigtes in der Reihenfolge, in der es fertig wurde. */
const doneOrder = (a: ReportTask, b: ReportTask) => (a.doneAt ?? Infinity) - (b.doneAt ?? Infinity) || (a.num ?? 1e9) - (b.num ?? 1e9);
const by = <T>(key: (t: T) => string | number | null) => (a: T, b: T) => {
  const x = key(a) ?? '￿';
  const y = key(b) ?? '￿';
  return x < y ? -1 : x > y ? 1 : 0;
};

// ───────── Sprint-Bericht ─────────

interface SprintRow { id: string; team_id: string; name: string; goal: string; status: SprintStatus; start_date: string | null; end_date: string | null; created_at: number }

/**
 * Zahlen eines anderen Sprints nach denselben Regeln, ohne Export (für den Vergleich mit dem vorigen Sprint). Erledigt
 * und total stammen aus derselben Menge (der Ende-Menge) wie die Kachel „Erledigt“ – sonst stünde dort „6 von 4“, sobald
 * im vorigen Sprint Aufgaben dazukamen.
 */
function sprintNumbers(teamId: string, s: SprintRow): { planned: number; done: number; total: number; effortDone: number } {
  const snaps = sprintSnapshots(s.id);
  // Ein leerer Ende-Schnappschuss (aus der Zeit, bevor es ihn nicht mehr gab) zählt wie keiner
  const end: { id: string; status: string; effort: number | null }[] = s.status === 'done' && snaps.end?.tasks.length
    ? snaps.end.tasks
    : all('SELECT id, status, effort FROM tasks WHERE team_id = ? AND sprint_id = ?', teamId, s.id);
  const start = snaps.start?.tasks.length ? snaps.start.tasks : end;
  const fin = end.filter((t) => t.status === 'done');
  return { planned: start.length, done: fin.length, total: end.length, effortDone: effortOf(fin) };
}

function sprintFacts(teamId: string, sprintId: string, tz: number, now: number): SprintFacts {
  const s = get<SprintRow>('SELECT * FROM sprints WHERE id = ? AND team_id = ?', sprintId, teamId)!;
  const today = localDay(now, tz);
  const closed = s.status === 'done';
  const snaps = sprintSnapshots(s.id);
  const rows = exportList(teamId, tz, now);
  const current = new Map(rows.map((t) => [t.id, t]));
  const history = doneHistory(teamId);
  const users = new Map<string, string | null>();
  const userName = (id: string | null) => {
    if (!id) return null;
    if (!users.has(id)) {
      const u = get<{ username: string; display_name: string | null }>('SELECT username, display_name FROM users WHERE id = ?', id);
      users.set(id, u ? u.display_name || u.username : null);
    }
    return users.get(id) ?? null;
  };
  /** Aufgabe aus einem Schnappschuss: Stand (Status, Aufwand, erledigt am) von damals, Zuständige und Fälligkeit von jetzt. */
  const fromSnap = (st: SnapTask, at: number): ReportTask => {
    const cur = current.get(st.id);
    const doneEntry = st.status === 'done' ? lastBefore(history.get(st.id), at) : null;
    return {
      id: st.id, num: cur?.number ?? st.num, title: cur?.title ?? st.title, status: st.status, priority: cur?.priority ?? null,
      assignee: cur ? cur.assignee : userName(st.assigneeId), effort: st.effort, due: cur?.dueDate ?? null, overdue: false,
      startedAt: cur?.startedAt ?? null, doneAt: st.doneAt,
      guessed: !!cur?.doneAtGuessed && st.doneAt !== null && cur.doneAt === st.doneAt,
      doneBy: doneEntry?.actor || null,
      ...(cur ? {} : { gone: true as const }),
    };
  };

  // Ende-Menge: der Stand beim Abschluss, sonst die Aufgaben, die heute im Sprint liegen. Ein leerer Ende-Schnappschuss
  // (ältere Daten: Sprint leer abgeschlossen oder gleich als „abgeschlossen“ angelegt) zählt wie keiner.
  const endBasis: SprintFacts['endBasis'] = closed && snaps.end?.tasks.length ? 'end' : 'now';
  let end: ReportTask[];
  if (endBasis === 'end') end = snaps.end!.tasks.map((t) => fromSnap(t, snaps.end!.at));
  else {
    const ids = new Set(all<{ id: string }>('SELECT id FROM tasks WHERE team_id = ? AND sprint_id = ?', teamId, s.id).map((r) => r.id));
    end = rows.filter((t) => ids.has(t.id)).map(reportTask);
  }
  for (const t of end) t.overdue = !closed && t.status !== 'done' && !!t.due && t.due < today;

  // Start-Menge: der Schnappschuss vom Start (mit mindestens einer Aufgabe), sonst die Ende-Menge
  const planBasis: SprintFacts['planBasis'] = snaps.start && snaps.start.tasks.length ? 'start' : 'now';
  const start: { id: string; effort: number | null }[] = planBasis === 'start' ? snaps.start!.tasks : end;
  const startIds = new Set(start.map((t) => t.id));
  const endIds = new Set(end.map((t) => t.id));
  const added = planBasis === 'start' ? end.filter((t) => !startIds.has(t.id)) : [];
  const removed: ReportTask[] = planBasis === 'start'
    ? snaps.start!.tasks.filter((t) => !endIds.has(t.id)).map((st) => {
      const cur = current.get(st.id);
      return cur ? { ...reportTask(cur), overdue: false } : fromSnap(st, now);
    })
    : [];
  const changes = [
    ...added.map((t) => ({ ...t, change: 'added' as const })).sort(by((t) => t.num)),
    ...removed.map((t) => ({ ...t, change: 'removed' as const })).sort(by((t) => t.num)),
  ];

  const done = end.filter((t) => t.status === 'done').sort(doneOrder);
  const open = end.filter((t) => t.status !== 'done').sort(openOrder);
  const cyc = cycle(done);

  // Voriger Sprint: der zuletzt abgeschlossene, der vor diesem endete. Fehlt eines der beiden Daten (sie sind
  // freiwillig), zählt nur ein Sprint, der vor diesem angelegt wurde – sonst wäre bei Teams ohne Daten der neueste
  // abgeschlossene Sprint der „vorige“, auch wenn er nach diesem kam.
  const p = get<SprintRow>(
    `SELECT * FROM sprints WHERE team_id = ? AND id != ? AND status = 'done'
       AND (CASE WHEN ? IS NOT NULL AND end_date IS NOT NULL THEN end_date <= ? ELSE created_at < ? END)
     ORDER BY COALESCE(end_date, '') DESC, created_at DESC LIMIT 1`,
    teamId, s.id, s.start_date, s.start_date, s.created_at,
  );

  // Abbau-Kurve: offene Aufgaben der Ende-Menge am Ende jedes Tages. Die Ideallinie läuft wie in stats.ts über den
  // ganzen Sprint (bei einem laufenden Sprint endet die Kurve heute, die Ideallinie erreicht 0 erst am Sprintende).
  // Höchstens 121 Punkte – bei längeren Sprints die letzten.
  const startDay = (isDay(s.start_date) ? s.start_date : null) ?? (snaps.start ? localDay(snaps.start.at, tz) : null) ?? localDay(s.created_at, tz);
  const endDay = isDay(s.end_date) ? s.end_date : closed && snaps.end ? localDay(snaps.end.at, tz) : today;
  const span = Math.max(1, Math.round((Date.parse(endDay) - Date.parse(startDay)) / DAY));
  const last = Math.min(span, closed ? span : Math.round((Date.parse(today) - Date.parse(startDay)) / DAY));
  const points: { date: string; i: number }[] = [];
  for (let i = Math.max(0, last - 120); i <= last; i++) points.push({ date: addDays(startDay, i), i });
  const burndown = points.length >= 2
    ? points.map(({ date, i }) => {
      const at = dayEnd(date, tz);
      return {
        date,
        remaining: end.filter((t) => !(t.status === 'done' && t.doneAt !== null && t.doneAt <= at)).length,
        ideal: round1(start.length * (1 - i / span)),
      };
    })
    : [];

  // Menschen und KIs: wer jede erledigte Aufgabe zuletzt auf „Fertig“ gesetzt hat
  const names = memberNames(teamId);
  const ai = { human: 0, ai: 0 };
  for (const t of done) {
    const h = lastBefore(history.get(t.id), endBasis === 'end' ? snaps.end!.at : Infinity);
    if (h) ai[isAi(h.actor, h.userId, names) ? 'ai' : 'human']++;
  }

  const doneCap = cap(done, REPORT_LIMITS.tasksPerList);
  const openCap = cap(open, REPORT_LIMITS.tasksPerList);
  const changesCap = cap(changes, REPORT_LIMITS.removedPerList);
  return {
    v: 1, kind: 'sprint', team: teamName(teamId), tz, at: now,
    sprint: {
      id: s.id, name: s.name, goal: s.goal ?? '', status: s.status, startDate: s.start_date ?? null, endDate: s.end_date ?? null,
      startedAt: snaps.start?.at ?? null, endedAt: snaps.end?.at ?? null,
    },
    planBasis, endBasis,
    totals: {
      planned: start.length, added: added.length, removed: removed.length, done: done.length, open: open.length,
      effortPlanned: effortOf(start), effortDone: effortOf(done), effortTotal: effortOf(end),
      overdue: closed ? 0 : open.filter((t) => t.overdue).length, avgCycleDays: cyc.avg, medianCycleDays: cyc.median,
    },
    prev: p ? { name: p.name, ...sprintNumbers(teamId, p) } : null,
    burndown,
    done: doneCap.list, open: openCap.list, changes: changesCap.list,
    cut: { done: doneCap.cut, open: openCap.cut, changes: changesCap.cut },
    people: statsPerPerson(teamId) ? tally(done, open) : null,
    ai,
    guessed: done.filter((t) => t.guessed).length,
  };
}

// ───────── Wochenstatus ─────────

function weeklyFacts(teamId: string, w: NonNullable<Resolved['week']>, tz: number, now: number): WeeklyFacts {
  const today = localDay(now, tz);
  const rows = exportList(teamId, tz, now);
  const within = (ms: number | null, from: number, to: number) => ms !== null && ms >= from && ms <= to;
  const week = (from: number, to: number) => ({
    done: rows.filter((t) => t.status === 'done' && within(t.doneAt, from, to)),
    started: rows.filter((t) => within(t.startedAt, from, to)),
    created: rows.filter((t) => within(t.createdAt, from, to)),
  });
  const cur = week(w.fromMs, w.toMs);
  const prev = week(dayStart(addDays(w.from, -7), tz), dayEnd(addDays(w.to, -7), tz));
  const open = rows.filter((t) => t.status !== 'done');
  const nextFrom = addDays(w.to, 1);
  const nextTo = addDays(w.to, 7);

  const done = cur.done.map(reportTask).sort(doneOrder);
  const started = cur.started.filter((t) => t.status !== 'done').map(reportTask).sort(by((t) => t.startedAt));
  const overdue = open.filter((t) => t.overdue).map(reportTask).sort(by((t) => t.due));
  const dueNext = open.filter((t) => !!t.dueDate && t.dueDate >= nextFrom && t.dueDate <= nextTo).map(reportTask).sort(by((t) => t.due));

  // Laufender Sprint und nächster Meilenstein (wie im Briefing und in list_timeline)
  const sp = get<{ id: string; name: string; end_date: string | null }>("SELECT id, name, end_date FROM sprints WHERE team_id = ? AND status = 'active' ORDER BY created_at LIMIT 1", teamId);
  const spCount = sp ? get<{ total: number; done: number | null }>("SELECT COUNT(*) AS total, SUM(status = 'done') AS done FROM tasks WHERE team_id = ? AND sprint_id = ?", teamId, sp.id)! : null;
  const ms = listEvents(teamId, today).find((e) => e.kind === 'milestone');
  const byThen = ms ? rows.filter((t) => !!t.dueDate && t.dueDate <= ms.date) : [];

  // Entscheidungen, deren Datum in der Woche liegt oder die in der Woche geändert wurden
  const decisions = teamDecisions(teamId)
    .filter((d) => (!!d.date && d.date >= w.from && d.date <= w.to) || (d.updatedAt !== null && d.updatedAt >= w.fromMs && d.updatedAt <= w.toMs))
    .slice(0, REPORT_LIMITS.weekDecisions)
    .map((d) => ({ name: d.name, state: d.state, date: d.date || null, board: d.boardName }));

  // Aktivität: Menschen und KIs, aktivste Bereiche, bemerkenswerte Einträge (ohne die gebündelten Board-Änderungen)
  const stats = computeStats(teamId, { from: w.from, to: w.to, tz }, 'en', now);
  const notable = all<{ actor: string; text: string; meta: string; created_at: number }>(
    "SELECT actor, text, meta, created_at FROM activity WHERE team_id = ? AND created_at BETWEEN ? AND ? AND kind != 'items.changed' ORDER BY created_at DESC LIMIT ?",
    teamId, w.fromMs, w.toMs, REPORT_LIMITS.notable,
  ).map((a) => {
    let meta: Record<string, unknown> = {};
    try {
      const m = JSON.parse(a.meta);
      if (m && typeof m === 'object' && !Array.isArray(m)) meta = m;
    } catch { /* kaputt – ohne meta */ }
    return { at: a.created_at, actor: a.actor, text: a.text, meta };
  });
  const since = get<{ m: number | null }>('SELECT MIN(created_at) AS m FROM activity WHERE team_id = ?', teamId)?.m ?? null;
  // KI-Änderungen werden nur 30 Tage aufbewahrt (db.ts) – für ältere Wochen gibt es keine Zahl mehr
  const aiChanges = w.fromMs < now - 30 * DAY
    ? null
    : get<{ n: number }>('SELECT COUNT(*) AS n FROM ai_changes WHERE team_id = ? AND created_at BETWEEN ? AND ?', teamId, w.fromMs, w.toMs)!.n;

  const doneCap = cap(done, REPORT_LIMITS.tasksPerList);
  const startedCap = cap(started, REPORT_LIMITS.tasksPerList);
  const overdueCap = cap(overdue, REPORT_LIMITS.tasksPerList);
  const nextCap = cap(dueNext, REPORT_LIMITS.tasksPerList);
  return {
    v: 1, kind: 'weekly', team: teamName(teamId), tz, at: now, from: w.from, to: w.to, complete: w.complete,
    totals: {
      done: cur.done.length, effortDone: effortOf(cur.done), started: cur.started.length, created: cur.created.length,
      overdue: overdue.length, dueNext: dueNext.length,
    },
    prev: { done: prev.done.length, effortDone: effortOf(prev.done), started: prev.started.length, created: prev.created.length },
    done: doneCap.list, started: startedCap.list, overdue: overdueCap.list, dueNext: nextCap.list,
    cut: { done: doneCap.cut, started: startedCap.cut, overdue: overdueCap.cut, dueNext: nextCap.cut },
    sprint: sp ? { name: sp.name, done: spCount!.done ?? 0, total: spCount!.total, endDate: sp.end_date ?? null } : null,
    milestone: ms ? { title: ms.title, date: ms.date, dueByThen: byThen.length, openByThen: byThen.filter((t) => t.status !== 'done').length } : null,
    decisions,
    activity: {
      boardHuman: stats.humansVsAi.boardChanges.human, boardAi: stats.humansVsAi.boardChanges.ai,
      doneHuman: stats.humansVsAi.tasksDone.human, doneAi: stats.humansVsAi.tasksDone.ai,
      boards: stats.activeBoards.slice(0, 5).map((b) => ({ name: b.name, count: b.count })),
      notable, since,
    },
    aiChanges,
    people: statsPerPerson(teamId) ? tally(cur.done, open) : null,
    guessed: cur.done.filter((t) => t.doneAtGuessed).length,
  };
}

// ───────── Projektstand ─────────

function projectFacts(teamId: string, tz: number, now: number): ProjectFacts {
  const today = localDay(now, tz);
  const rows = exportList(teamId, tz, now);
  const data = buildBriefing(teamId).data as Record<string, any>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  const sprints = all<{ id: string; name: string; goal: string; end_date: string | null }>(
    "SELECT id, name, goal, end_date FROM sprints WHERE team_id = ? AND status = 'active' ORDER BY created_at", teamId,
  ).map((s) => {
    const c = get<{ total: number; done: number | null }>("SELECT COUNT(*) AS total, SUM(status = 'done') AS done FROM tasks WHERE team_id = ? AND sprint_id = ?", teamId, s.id)!;
    return { name: s.name, goal: s.goal ?? '', endDate: s.end_date ?? null, done: c.done ?? 0, total: c.total };
  });

  const milestones = listEvents(teamId, today).slice(0, REPORT_LIMITS.milestones).map((e) => {
    const before = e.kind === 'milestone' ? rows.filter((t) => !!t.dueDate && t.dueDate <= e.date) : null;
    return {
      title: e.title, kind: e.kind, date: e.date, endDate: e.endDate ?? null,
      dueByThen: before ? before.length : null, openByThen: before ? before.filter((t) => t.status !== 'done').length : null,
    };
  });

  const byStatus = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>;
  for (const t of rows) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  const doneRows = rows.filter((t) => t.status === 'done');
  const openRows = rows.filter((t) => t.status !== 'done');

  // Durchsatz der letzten 6 Monate (Ortszeit), ältester zuerst
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 1 - (5 - i), 1));
    const period = d.toISOString().slice(0, 7);
    const list = doneRows.filter((t) => t.doneAt !== null && localDay(t.doneAt, tz).slice(0, 7) === period);
    return { period, done: list.length, effort: effortOf(list) };
  });

  const allFeatures = teamFeatures(teamId, tz, null, 'en').sort((a, b) => b.effort - a.effort);
  const decisions = teamDecisions(teamId);
  const openDecisions = decisions.filter((d) => d.state === 'offen');
  // Das Briefing nennt die Arten nur beim Namen (englische Vorlage oder der Name des Teams). Die Kennung dazu braucht
  // das Dokument, um Vorlagen-Arten in der Sprache des Lesers zu zeigen – gleiche Struktur, gleiche Namen.
  const kindIds = new Map(getStructure(teamId).structure.kinds.map((k) => [k.name, k.id]));

  return {
    v: 1, kind: 'project', team: teamName(teamId), tz, at: now,
    counts: { boards: num(data.counts?.boards), items: num(data.counts?.items), structured: num(data.counts?.structured), unverifiedAi: num(data.counts?.unverifiedAi) },
    trust: {
      verified: num(data.trust?.verified), unverifiedAi: num(data.trust?.unverifiedAi), changedSinceVerification: num(data.trust?.changedSinceVerification),
      verificationOutdated: num(data.trust?.verificationOutdated), noVerification: num(data.trust?.noVerification),
    },
    sprints,
    milestones,
    tasks: {
      byStatus, done: doneRows.length, overdue: rows.filter((t) => t.overdue).length,
      unassignedOpen: openRows.filter((t) => !t.assignee).length, avgCycleDays: cycle(doneRows).avg,
    },
    months,
    features: allFeatures.slice(0, REPORT_LIMITS.features).map((f) => ({ name: f.name, state: f.state, done: f.done, tasks: f.tasks, effort: f.effort, doneAt: f.doneAt })),
    featuresTotal: allFeatures.length,
    decisions: {
      open: openDecisions.slice(0, REPORT_LIMITS.openDecisions).map((d) => ({ name: d.name, board: d.boardName })),
      openTotal: openDecisions.length,
      decided: decisions.filter((d) => d.state === 'entschieden').length,
    },
    build: (Array.isArray(data.build) ? data.build : []).map((b: any) => {
      const kind = String(b.kind ?? '');
      const id = kindIds.get(kind);
      return { ...(id ? { id } : {}), kind, total: num(b.total) };
    }),
    boards: (Array.isArray(data.boards) ? data.boards : []).map((b: any) => ({ name: String(b.name ?? ''), items: num(b.items), frames: num(b.frameCount) })),
    people: statsPerPerson(teamId) ? tally(doneRows, openRows) : null,
    guessed: doneRows.filter((t) => t.doneAtGuessed).length,
  };
}

/** Rechnet die Fakten einer Art. Sie werden danach nie neu gerechnet. */
export function buildFacts(teamId: string, r: Resolved, now = Date.now()): ReportFacts {
  if (r.kind === 'sprint') return sprintFacts(teamId, r.sprintId!, r.tz, now);
  if (r.kind === 'weekly') return weeklyFacts(teamId, r.week!, r.tz, now);
  return projectFacts(teamId, r.tz, now);
}

// ───────── Speichern, lesen, ändern, löschen ─────────

/** Text aus einer Anfrage: getrimmt, null/undefined = leer. */
const textIn = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());

export function reportById(id: string): ReportRow | null {
  return get<ReportRow>('SELECT * FROM reports WHERE id = ?', id) ?? null;
}

/** Ein Bericht des Teams (fremde und unbekannte IDs ergeben null). */
export function reportRow(teamId: string, id: unknown): ReportRow | null {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  return get<ReportRow>('SELECT * FROM reports WHERE id = ? AND team_id = ?', id, teamId) ?? null;
}

/** Prüft Grenzen, speichert, protokolliert (report.created) und meldet es live (notifyTeam 'reports'). */
export function createReport(teamId: string, input: CreateInput, who: Who, bad: Bad, lang: string, now = Date.now()): ReportRow {
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM reports WHERE team_id = ?', teamId)!.n;
  if (count >= REPORT_LIMITS.perTeam) return bad(tr(lang, 'server-errors:report.limit', { max: REPORT_LIMITS.perTeam }));
  const title = textIn(input.title);
  if (title.length > REPORT_LIMITS.title) return bad(tr(lang, 'server-errors:report.titleTooLong', { max: REPORT_LIMITS.title }));
  const note = textIn(input.note);
  if (note.length > REPORT_LIMITS.note) return bad(tr(lang, 'server-errors:report.noteTooLong', { max: REPORT_LIMITS.note }));
  const r = reportParams(teamId, input, bad, lang, now);
  const facts = buildFacts(teamId, r, now);
  const json = JSON.stringify(facts);
  if (Buffer.byteLength(json, 'utf8') > REPORT_LIMITS.factsBytes) return bad(tr(lang, 'server-errors:report.tooBig'));

  const id = nanoid(12);
  const params = { ...(r.sprintId ? { sprint: r.sprintId } : {}), ...(r.week ? { week: r.week.from } : {}), tz: r.tz };
  const day = localDay(now, r.tz);
  const period = facts.kind === 'sprint' ? [facts.sprint.startDate, facts.sprint.endDate]
    : facts.kind === 'weekly' ? [facts.from, facts.to] : [day, day];
  run(
    `INSERT INTO reports (id, team_id, kind, title, subject, note, note_by, note_at, params, facts, period_from, period_to, sprint_id,
       created_by, actor, via, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, teamId, r.kind, title || null, facts.kind === 'sprint' ? facts.sprint.name : null, note, note ? who.actor : null, note ? now : null,
    JSON.stringify(params), json, period[0] ?? null, period[1] ?? null, r.sprintId, who.userId, who.actor.slice(0, 80), who.via, now, now,
  );
  const row = reportById(id)!;
  logActivity({
    teamId, category: 'tasks', kind: 'report.created', actor: who.actor, userId: who.userId, lang: who.lang,
    i18n: t18('server-content:activity.reportCreated', { title: row.title ?? titleText(row) }), path: `/t/${teamId}/reports/${id}`,
  });
  notifyTeam(teamId, 'reports');
  return row;
}

/** Spalten für Listen – ohne die Fakten (die können groß sein). */
const LIST_COLUMNS = "id, team_id, kind, title, subject, note, note_by, note_at, params, '' AS facts, period_from, period_to, sprint_id, created_by, actor, via, created_at, updated_at";

/** Neueste zuerst. limit 1–100 (Standard 30), before = createdAt des letzten Berichts der vorigen Seite. */
export function listReports(teamId: string, o: { kind?: unknown; limit?: unknown; before?: unknown }): { rows: ReportRow[]; more: boolean } {
  const kind = REPORT_KINDS.find((k) => k === o.kind) ?? null;
  const n = Number(o.limit);
  const limit = o.limit !== undefined && o.limit !== null && o.limit !== '' && Number.isFinite(n) ? Math.max(1, Math.min(REPORT_LIMITS.page, Math.floor(n))) : 30;
  const b = Number(o.before);
  const before = o.before !== undefined && o.before !== null && o.before !== '' && Number.isFinite(b) ? b : null;
  const rows = all<ReportRow>(
    `SELECT ${LIST_COLUMNS} FROM reports WHERE team_id = ? AND (? IS NULL OR kind = ?) AND (? IS NULL OR created_at < ?)
     ORDER BY created_at DESC, id DESC LIMIT ?`,
    teamId, kind, kind, before, before, limit + 1,
  );
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}

/** title: '' = automatischer Titel; note: '' = Fazit entfernen. Mindestens eins. Fazit leer → Text protokolliert report.noted. */
export function updateReport(row: ReportRow, b: { title?: unknown; note?: unknown }, who: Who, bad: Bad, lang: string, now = Date.now()): ReportRow {
  const hasTitle = b.title !== undefined;
  const hasNote = b.note !== undefined;
  if (!hasTitle && !hasNote) return bad(tr(lang, 'server-errors:report.nothingToChange'));
  let title = row.title;
  if (hasTitle) {
    const t = textIn(b.title);
    if (t.length > REPORT_LIMITS.title) return bad(tr(lang, 'server-errors:report.titleTooLong', { max: REPORT_LIMITS.title }));
    title = t || null;
  }
  let note = row.note;
  let noteBy = row.note_by;
  let noteAt = row.note_at;
  if (hasNote) {
    const n = textIn(b.note);
    if (n.length > REPORT_LIMITS.note) return bad(tr(lang, 'server-errors:report.noteTooLong', { max: REPORT_LIMITS.note }));
    if (n !== row.note) {
      note = n;
      noteBy = n ? who.actor.slice(0, 80) : null;
      noteAt = n ? now : null;
    }
  }
  run('UPDATE reports SET title = ?, note = ?, note_by = ?, note_at = ?, updated_at = ? WHERE id = ?', title, note, noteBy, noteAt, now, row.id);
  const next = reportById(row.id)!;
  // Nur das erste Fazit kommt ins Protokoll – Titeländerungen und weitere Fassungen wären Rauschen
  if (!row.note && note) {
    logActivity({
      teamId: row.team_id, category: 'tasks', kind: 'report.noted', actor: who.actor, userId: who.userId, lang: who.lang,
      i18n: t18('server-content:activity.reportNoted', { title: next.title ?? titleText(next) }), path: `/t/${row.team_id}/reports/${row.id}`, color: COLORS.info,
    });
  }
  notifyTeam(row.team_id, 'reports');
  return next;
}

/** Löscht endgültig, protokolliert je Bericht report.deleted und meldet es live. Gibt die gelöschten Zeilen zurück. */
export function deleteReports(teamId: string, rows: ReportRow[], who: Who): ReportRow[] {
  for (const r of rows) {
    run('DELETE FROM reports WHERE id = ? AND team_id = ?', r.id, teamId);
    logActivity({
      teamId, category: 'tasks', kind: 'report.deleted', actor: who.actor, userId: who.userId, lang: who.lang,
      i18n: t18('server-content:activity.reportDeleted', { title: r.title ?? titleText(r) }), path: `/t/${teamId}/reports`, color: COLORS.danger,
    });
  }
  if (rows.length) notifyTeam(teamId, 'reports');
  return rows;
}

/** Die gespeicherten Einstellungen geschützt gelesen. */
export function reportParamsOf(row: Pick<ReportRow, 'params'>): ReportSummary['params'] {
  try {
    const p = JSON.parse(row.params);
    return {
      ...(typeof p?.sprint === 'string' ? { sprint: p.sprint } : {}),
      ...(typeof p?.week === 'string' ? { week: p.week } : {}),
      tz: typeof p?.tz === 'number' && Number.isFinite(p.tz) ? p.tz : 0,
    };
  } catch {
    return { tz: 0 };
  }
}

/** Ein Bericht für Listen und Antworten – Titel in `lang`, ohne Fakten. `can` nur für Web und REST. */
export function reportOut(row: ReportRow, lang: string, can?: { delete: boolean }): ReportSummary {
  return {
    id: row.id, kind: row.kind, title: reportTitle(row, lang), customTitle: row.title !== null,
    periodFrom: row.period_from, periodTo: row.period_to, sprintId: row.sprint_id, params: reportParamsOf(row),
    note: row.note, noteBy: row.note_by, noteAt: row.note_at, createdBy: row.created_by, actor: row.actor, via: row.via,
    createdAt: row.created_at, updatedAt: row.updated_at, url: appUrl(`/t/${row.team_id}/reports/${row.id}`) || null,
    ...(can ? { can } : {}),
  };
}

/** Darf diese Person den Bericht löschen? Owner und Admins jeden, Mitglieder ihre eigenen (auch die ihrer eigenen KI). */
export const mayDeleteReport = (row: Pick<ReportRow, 'created_by'>, userId: string, role: TeamRole | null) =>
  role === 'owner' || role === 'admin' || (!!role && row.created_by === userId);

// ───────── Zugang der Web-App ─────────

const webWho = (res: Parameters<typeof me>[0], lang: string): Who => {
  const u = me(res);
  return { userId: u.id, actor: u.display_name || u.username, via: 'app', lang };
};
const webBad = (message: string): never => fail(400, message);

/** Ein Bericht, den die angemeldete Person sehen darf – sonst 404 (auch bei fremden, damit nichts über sie verrät). */
function visibleReport(req: Parameters<typeof param>[0], res: Parameters<typeof me>[0]): { row: ReportRow; role: TeamRole } {
  const row = reportById(param(req, 'reportId'));
  const role = row ? roleIn(row.team_id, me(res).id) : null;
  if (!row || !role) fail(404, 'server-errors:report.notFound');
  return { row: row!, role: role! };
}

api.get('/teams/:teamId/reports', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  const role = requireMember(teamId, res);
  const { rows, more } = listReports(teamId, req.query as Record<string, unknown>);
  // Titel mit derselben Locale wie die Ansicht (regionales Englisch: 07/12 statt 12/07), damit Liste, Kopf und Datei passen
  const lang = localeOf(req);
  res.json({ reports: rows.map((r) => reportOut(r, lang, { delete: mayDeleteReport(r, me(res).id, role) })), more });
});

api.post('/teams/:teamId/reports', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  if (!rateLimit(`report:${teamId}:${me(res).id}`, REPORT_LIMITS.createPerMinute, 60_000)) fail(429, 'server-errors:report.rateLimit');
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const row = createReport(teamId, body, webWho(res, req.lang), webBad, req.lang);
  res.status(201).json({ report: reportOut(row, localeOf(req), { delete: true }), doc: reportDoc(row, readFacts(row), localeOf(req), statsPerPerson(teamId)) });
});

api.get('/reports/:reportId', auth, (req, res) => {
  const { row, role } = visibleReport(req, res);
  res.json({
    report: reportOut(row, localeOf(req), { delete: mayDeleteReport(row, me(res).id, role) }),
    doc: reportDoc(row, readFacts(row), localeOf(req), statsPerPerson(row.team_id)),
  });
});

api.get('/reports/:reportId/export', auth, async (req, res) => {
  const { row } = visibleReport(req, res);
  const lang = localeOf(req);
  const format = REPORT_FORMATS.find((f) => f === req.query.format);
  if (!format) fail(400, tr(lang, 'server-content:export.errors.format', { values: REPORT_FORMATS.join(', ') }));
  if (!rateLimit(`reportexport:${me(res).id}`, 30, 60_000)) fail(429, 'server-content:export.errors.rateLimit');
  await sendReportFile(res, row, format!, lang, teamName(row.team_id));
});

api.patch('/reports/:reportId', auth, (req, res) => {
  const { row, role } = visibleReport(req, res);
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const next = updateReport(row, body, webWho(res, req.lang), webBad, req.lang);
  res.json({ report: reportOut(next, localeOf(req), { delete: mayDeleteReport(next, me(res).id, role) }) });
});

api.delete('/reports/:reportId', auth, (req, res) => {
  const { row, role } = visibleReport(req, res);
  if (!mayDeleteReport(row, me(res).id, role)) fail(403, 'server-errors:report.deleteNotAllowed');
  deleteReports(row.team_id, [row], webWho(res, req.lang));
  res.json({ ok: true });
});
