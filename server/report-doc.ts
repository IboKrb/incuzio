// Berichte: aus den eingefrorenen Fakten (server/reports.ts) das Dokument in der Sprache des Lesers – Abschnitte aus
// Bausteinen (Kacheln, Tabellen, Listen, Texte, Linien). Dieselben Bausteine zeigen die App, Markdown und PDF.
//
// Aus reports.ts kommen hier nur Typen (Import-Kreis, § 5.14 der Bauanleitung). Ältere oder kaputte Fakten werfen nie:
// ein Abschnitt, der nicht gebaut werden kann, fehlt einfach; unbekannte Versionen zeigen nur einen Hinweis.
import { fmtDate, fmtNumber, fmtShortDate, tr } from './i18n.ts';
import { renderText, activityTextOf, t18 } from './activity.ts';
import type { I18nText } from './activity.ts';
import { monthName } from './stats.ts';
import { REPORT_KINDS, REPORT_LIMITS } from '../shared/types.ts';
import type { ReportBlock, ReportDoc, ReportSection } from '../shared/types.ts';
import type { Person, ProjectFacts, ReportFacts, ReportRow, ReportTask, SprintFacts, WeeklyFacts } from './reports.ts';
import enStructure from '../locales/en/structure.json' with { type: 'json' };

/** Kennungen der Status aus den Vorlagen (planned, wip, done …) – ihre Namen gibt es in jeder Sprache. */
const PRESET_STATUS_IDS = Object.keys(enStructure.statuses);
/** Die Arten der Vorlagen mit ihren englischen Namen; manche heißen je Vorlage anders (name, nameGame, nameProject). */
const PRESET_KINDS = enStructure.kinds as Record<string, Record<string, unknown>>;
const KIND_NAME_KEYS = ['name', 'nameGame', 'nameProject'] as const;

type Facts = ReportFacts | { v: number; kind?: string } | null;
type Body = Pick<ReportDoc, 'subtitle' | 'caveats' | 'sections'>;

/** JSON.parse geschützt; unbekannte Version oder Art → { v, kind } (das Dokument zeigt dann den Hinweis „neuere Version“). */
export function readFacts(row: { facts: string }): Facts {
  try {
    const f = JSON.parse(row.facts);
    if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
    if (f.v === 1 && REPORT_KINDS.includes(f.kind)) return f as ReportFacts;
    return { v: typeof f.v === 'number' ? f.v : 0, ...(typeof f.kind === 'string' ? { kind: f.kind } : {}) };
  } catch {
    return null;
  }
}

/**
 * Die Fakten, wie sie nach außen gehen (REST, MCP, App-Chat als JSON). Ist die Statistik pro Person im Team aus, fehlen
 * die Zahlen je Person auch in alten Berichten – genau wie die Abschnitte im Dokument (reportDoc mit perPerson).
 */
export function factsFor(row: { facts: string }, perPerson: boolean): Facts {
  const f = readFacts(row);
  return f && !perPerson && 'people' in f ? { ...f, people: null } as Facts : f;
}

/**
 * Automatischer Titel als übersetzbarer Wert – für reportOut und das Protokoll. Die Schlüssel liegen unter
 * server-content:activity.reportTitle.*, weil die App nur diesen Teil des Namensraums kennt: so erscheint der Titel auch im
 * Aktivitäts-Protokoll in der Sprache des Betrachters.
 */
export function titleText(row: Pick<ReportRow, 'kind' | 'subject' | 'period_from' | 'period_to'>): I18nText {
  if (row.kind === 'sprint') return t18('server-content:activity.reportTitle.sprint', { name: row.subject ?? '' });
  if (row.kind === 'weekly') return t18('server-content:activity.reportTitle.weekly', { range: { day: row.period_from ?? '', end: row.period_to } });
  return t18('server-content:activity.reportTitle.project', { date: { day: row.period_from ?? '' } });
}

/** Eigener Titel oder der automatische in `lang`. */
export const reportTitle = (row: Pick<ReportRow, 'title' | 'kind' | 'subject' | 'period_from' | 'period_to'>, lang: string) =>
  row.title ?? renderText(lang, titleText(row));

// ───────── Werkzeuge für Texte, Zahlen und Tage ─────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function tools(lang: string, tz: number) {
  const rx = (key: string, p?: Record<string, unknown>) => tr(lang, `server-content:reports.${key}`, p);
  const num = (n: number) => fmtNumber(lang, n);
  const local = (ms: number) => new Date(ms - tz * 60_000);
  /** Tag JJJJ-MM-TT im Datumsformat der Sprache */
  const day = (d: string | null | undefined) => (d && DAY_RE.test(d) ? fmtDate(lang, `${d}T00:00:00Z`, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '–');
  /** Tag kurz (ohne Jahr, mit den Trennzeichen des vollen Datums) – für die Achse und Tabelle der Abbau-Kurve */
  const short = (d: string) => fmtShortDate(lang, `${d}T00:00:00Z`, { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  /** Zeitpunkt (ms) → Ortstag im Datumsformat der Sprache */
  const dayOf = (ms: number | null) => (isNum(ms) ? day(local(ms).toISOString().slice(0, 10)) : '–');
  const stamp = (ms: number) => fmtDate(lang, local(ms), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const when = (ms: number) => fmtShortDate(lang, local(ms), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  const range = (from: string | null | undefined, to: string | null | undefined) =>
    from && DAY_RE.test(from) ? renderText(lang, { day: from, end: to ?? null }) : to && DAY_RE.test(to) ? day(to) : '';
  const days = (n: number | null) => (isNum(n) ? rx('value.days', { count: n, n: fmtNumber(lang, n, { maximumFractionDigits: 1 }) }) : '–');
  const percent = (part: number, whole: number) => fmtNumber(lang, whole ? part / whole : 0, { style: 'percent', maximumFractionDigits: 0 });
  const status = (s: string) => tr(lang, `server-content:activity.status.${s}`);
  const more = (n: number) => (n > 0 ? rx('more', { count: n }) : undefined);
  const muted = (text: string): ReportBlock => ({ type: 'text', text, tone: 'muted' });
  const person = (name: string | null) => name ?? rx('text.unassigned');
  // Feature-Status steht in den Fakten so, wie ihn die englische Vorlage nennt („in progress“). Ein Vorlagen-Name
  // wird in der Sprache des Lesers gezeigt, eigene Namen des Teams bleiben, wie sie sind.
  const featureState = (name: string | null) => {
    if (!name) return '–';
    const id = PRESET_STATUS_IDS.find((s) => tr('en', `structure:statuses.${s}`) === name);
    return id ? tr(lang, `structure:statuses.${id}`) : name;
  };
  // Arten (Bausteine) ebenso: Heißt die Art noch wie in der englischen Vorlage, kommt ihr Name in der Sprache des
  // Lesers; ein eigener Name des Teams bleibt. Ältere Fakten ohne Kennung werden über den englischen Namen erkannt.
  const kindName = (b: { id?: unknown; kind: string }) => {
    for (const id of typeof b.id === 'string' ? [b.id] : Object.keys(PRESET_KINDS)) {
      const key = KIND_NAME_KEYS.find((k) => Object.hasOwn(PRESET_KINDS, id) && PRESET_KINDS[id][k] === b.kind);
      if (key) return tr(lang, `structure:kinds.${id}.${key}`);
    }
    return b.kind;
  };
  // Features ohne Namen bekommen beim Erstellen den englischen Ersatznamen – der kommt in der Sprache des Lesers
  const fallbackFeature = tr('en', 'server-errors:stats.featureFallback');
  const featureName = (name: string) => (name === fallbackFeature ? tr(lang, 'server-errors:stats.featureFallback') : name);
  return { rx, num, day, short, dayOf, stamp, when, range, days, percent, status, more, muted, person, featureState, kindName, featureName };
}
type Tools = ReturnType<typeof tools>;

/** Zelle „Aufgabe“: gelöschte Aufgaben bekommen einen Zusatz. */
const taskTitle = (x: Tools, t: ReportTask) => (t.gone ? `${t.title} ${x.rx('text.gone')}` : t.title);
const numCell = (t: ReportTask) => (isNum(t.num) ? String(t.num) : '–');
const effortCell = (x: Tools, t: { effort: number | null }) => (isNum(t.effort) && t.effort ? x.num(t.effort) : '–');
const dueCell = (x: Tools, t: ReportTask) => (t.due ? (t.overdue ? x.rx('value.overdue', { date: x.day(t.due) }) : x.day(t.due)) : '–');
const doneCell = (x: Tools, t: ReportTask) => (isNum(t.doneAt) ? (t.guessed ? x.rx('value.approx', { date: x.dayOf(t.doneAt) }) : x.dayOf(t.doneAt)) : '–');

/** Tabelle „erledigt“ – im Sprint-Bericht und im Wochenstatus gleich. */
function doneTable(x: Tools, list: ReportTask[], cut: number, empty: string): ReportBlock {
  if (!list.length) return x.muted(empty);
  return {
    type: 'table',
    columns: [
      { label: x.rx('col.num'), align: 'right' }, { label: x.rx('col.task'), grow: true }, { label: x.rx('col.assignee') },
      { label: x.rx('col.effort'), align: 'right' }, { label: x.rx('col.doneAt') }, { label: x.rx('col.doneBy') },
    ],
    rows: list.map((t) => ({
      cells: [numCell(t), taskTitle(x, t), x.person(t.assignee), effortCell(x, t), doneCell(x, t), t.doneBy ?? '–'],
      ...(t.gone ? { tone: 'muted' as const } : {}),
    })),
    more: x.more(cut),
  };
}

/** Tabelle offener Aufgaben; `last` ist die letzte Spalte (fällig oder angefangen am). */
function openTable(x: Tools, list: ReportTask[], cut: number, empty: string, last: 'due' | 'started', effort = false): ReportBlock {
  if (!list.length) return x.muted(empty);
  return {
    type: 'table',
    columns: [
      { label: x.rx('col.num'), align: 'right' }, { label: x.rx('col.task'), grow: true }, { label: x.rx('col.status') },
      { label: x.rx('col.assignee') }, ...(effort ? [{ label: x.rx('col.effort'), align: 'right' as const }] : []),
      { label: x.rx(last === 'due' ? 'col.due' : 'col.startedAt') },
    ],
    rows: list.map((t) => ({
      cells: [
        numCell(t), taskTitle(x, t), x.status(t.status), x.person(t.assignee), ...(effort ? [effortCell(x, t)] : []),
        last === 'due' ? dueCell(x, t) : x.dayOf(t.startedAt),
      ],
      // Rot nur, wo die Spalte das Fälligkeitsdatum zeigt – sonst stünde ein Startdatum rot da
      ...(t.gone ? { tone: 'muted' as const } : t.overdue && last === 'due' ? { tone: 'alert' as const } : {}),
    })),
    more: x.more(cut),
  };
}

function peopleTable(x: Tools, people: Person[], cols: ('done' | 'open' | 'effortDone')[]): ReportBlock {
  if (!people.length) return x.muted(x.rx('text.noPeople'));
  return {
    type: 'table',
    columns: [{ label: x.rx('col.person'), grow: true }, ...cols.map((c) => ({ label: x.rx(`col.${c}`), align: 'right' as const }))],
    rows: people.map((p) => ({
      cells: [x.person(p.name), ...cols.map((c) => (c === 'effortDone' ? (p.effortDone ? x.num(p.effortDone) : '–') : x.num(p[c])))],
      ...(p.name === null ? { tone: 'muted' as const } : {}),
    })),
  };
}

/** Baut die Abschnitte einzeln: was an alten oder kaputten Fakten scheitert, fehlt – der Rest bleibt. */
function sectionsOf(builders: (() => ReportSection | null)[]): ReportSection[] {
  const out: ReportSection[] = [];
  for (const build of builders) {
    try {
      const s = build();
      if (s) out.push(s);
    } catch { /* Abschnitt weglassen */ }
  }
  return out;
}

/** Hinweise einzeln: was an alten oder kaputten Fakten scheitert, fehlt. */
function caveatsOf(checks: (() => string | null | false)[]): string[] {
  const out: string[] = [];
  for (const check of checks) {
    try {
      const c = check();
      if (c) out.push(c);
    } catch { /* Hinweis weglassen */ }
  }
  return out;
}

// ───────── Sprint-Bericht ─────────

function docSprint(f: SprintFacts, x: Tools, perPerson: boolean, parts: string[]): Body {
  const t = f.totals;
  const closed = f.sprint.status === 'done';
  // Ohne Start-Schnappschuss ist „Geplant“ die Ende-Menge: der Stand beim Abschluss (mit Ende-Schnappschuss) oder die
  // Zuordnung beim Erstellen des Berichts
  const caveats = caveatsOf([
    () => f.planBasis === 'now' && x.rx(f.endBasis === 'end' ? 'caveat.plannedEnd' : 'caveat.plannedNow'),
    () => closed && f.endBasis === 'now' && x.rx('caveat.noEndSnapshot'),
    () => f.guessed > 0 && x.rx('caveat.guessed', { count: f.guessed }),
    () => (f.cut.done > 0 || f.cut.open > 0 || f.cut.changes > 0) && x.rx('caveat.cut', { max: REPORT_LIMITS.tasksPerList }),
  ]);

  const sections = sectionsOf([
    () => {
      // Eine Grundmenge für „Erledigt“, „voriger Sprint“ und „Aufwand“: die Ende-Menge (erledigt + offen). „Geplant“ ist
      // die Start-Menge; was danach dazukam, steht in seiner Unterzeile. Ältere Fakten ohne effortTotal: aus den
      // Listen, solange sie vollständig sind, sonst wie damals der geplante Aufwand.
      const total = t.done + t.open;
      const effortTotal = isNum(t.effortTotal) ? t.effortTotal
        : !f.cut.done && !f.cut.open ? [...f.done, ...f.open].reduce((n, task) => n + (isNum(task.effort) ? task.effort : 0), 0) : t.effortPlanned;
      const prevTotal = f.prev ? (isNum(f.prev.total) ? f.prev.total : f.prev.planned) : 0;
      const items: Extract<ReportBlock, { type: 'kpis' }>['items'] = [
        { label: x.rx('kpi.planned'), value: x.num(t.planned), ...(f.planBasis === 'start' && (t.added || t.removed) ? { sub: x.rx('sub.changes', { added: x.num(t.added), removed: x.num(t.removed) }) } : {}) },
        {
          label: x.rx('kpi.done'), value: x.rx('value.ofPercent', { done: x.num(t.done), total: x.num(total), percent: x.percent(t.done, total) }),
          ...(f.prev ? { sub: x.rx('sub.prevSprint', { done: x.num(f.prev.done), total: x.num(prevTotal) }) } : {}),
          ...(closed && total && t.done === total ? { tone: 'ok' as const } : {}),
        },
        { label: x.rx(closed ? 'kpi.notDone' : 'kpi.open'), value: x.num(t.open) },
        {
          label: x.rx('kpi.effort'), value: effortTotal ? x.rx('value.of', { done: x.num(t.effortDone), total: x.num(effortTotal) }) : t.effortDone ? x.num(t.effortDone) : '–',
          ...(f.planBasis === 'start' && t.effortPlanned !== effortTotal ? { sub: x.rx('sub.effortPlanned', { n: x.num(t.effortPlanned) }) } : {}),
        },
        ...(!closed ? [{ label: x.rx('kpi.overdue'), value: x.num(t.overdue), ...(t.overdue ? { tone: 'alert' as const } : {}) }] : []),
        { label: x.rx('kpi.cycle'), value: x.days(t.avgCycleDays), ...(isNum(t.medianCycleDays) ? { sub: x.rx('sub.median', { value: x.days(t.medianCycleDays) }) } : {}) },
      ];
      return { id: 'overview', title: x.rx('section.overview'), blocks: [{ type: 'kpis', items }] };
    },
    () => (f.sprint.goal.trim() ? { id: 'goal', title: x.rx('section.goal'), blocks: [{ type: 'text', text: f.sprint.goal.trim() }] } : null),
    () => {
      if (f.burndown.length < 2) return null;
      const dates = f.burndown.map((p) => p.date);
      return {
        id: 'burndown', title: x.rx('section.burndown'),
        blocks: [{
          type: 'chart', label: x.rx('chart.burndown'), dayHead: x.rx('col.day'), dates, labels: dates.map(x.short),
          series: [
            { name: x.rx('series.open'), values: f.burndown.map((p) => p.remaining) },
            { name: x.rx('series.ideal'), values: f.burndown.map((p) => p.ideal), ref: true },
          ],
        }],
      };
    },
    () => ({ id: 'done', title: x.rx('section.done', { n: x.num(t.done) }), blocks: [doneTable(x, f.done, f.cut.done, x.rx('text.sprintNoneDone'))] }),
    () => ({
      id: 'open', title: x.rx(closed ? 'section.notDone' : 'section.open', { n: x.num(t.open) }),
      blocks: [openTable(x, f.open, f.cut.open, x.rx(t.done ? 'text.sprintAllDone' : 'text.sprintEmpty'), 'due', true)],
    }),
    () => {
      if (f.planBasis !== 'start' || !f.changes.length) return null;
      return {
        id: 'changes', title: x.rx('section.changes', { n: x.num(t.added + t.removed) }),
        blocks: [{
          type: 'table',
          columns: [{ label: x.rx('col.num'), align: 'right' }, { label: x.rx('col.task'), grow: true }, { label: x.rx('col.change') }, { label: x.rx('col.status') }],
          rows: f.changes.map((c) => ({
            cells: [numCell(c), taskTitle(x, c), x.rx(c.change === 'removed' ? 'change.removed' : 'change.added'), x.status(c.status)],
            ...(c.gone ? { tone: 'muted' as const } : {}),
          })),
          more: x.more(f.cut.changes),
        }],
      };
    },
    () => (perPerson && f.people ? { id: 'people', title: x.rx('section.people'), blocks: [peopleTable(x, f.people, ['done', 'open', 'effortDone'])] } : null),
    () => ({
      id: 'ai', title: x.rx('section.ai'),
      blocks: [f.ai.human + f.ai.ai ? { type: 'text', text: x.rx('text.ai', { human: x.num(f.ai.human), ai: x.num(f.ai.ai) }) } : x.muted(x.rx('text.aiNone'))],
    }),
  ]);
  return { subtitle: parts.join(' · '), caveats, sections };
}

// ───────── Wochenstatus ─────────

function docWeekly(f: WeeklyFacts, x: Tools, perPerson: boolean, parts: string[], lang: string): Body {
  const t = f.totals;
  const fromMs = Date.parse(`${f.from}T00:00:00Z`) + f.tz * 60_000;
  const caveats = caveatsOf([
    () => f.complete === false && x.rx('caveat.weekOpen'),
    () => isNum(f.activity.since) && f.activity.since > fromMs && x.rx('caveat.activityFrom', { date: x.stamp(f.activity.since) }),
    () => f.aiChanges === null && x.rx('caveat.aiChangesGone'),
    () => f.guessed > 0 && x.rx('caveat.guessed', { count: f.guessed }),
    () => (f.cut.done > 0 || f.cut.started > 0 || f.cut.overdue > 0 || f.cut.dueNext > 0) && x.rx('caveat.cut', { max: REPORT_LIMITS.tasksPerList }),
  ]);
  const prev = (n: number) => x.rx('sub.prevWeek', { n: x.num(n) });

  const sections = sectionsOf([
    () => ({
      id: 'overview', title: x.rx('section.overview'),
      blocks: [{
        type: 'kpis', items: [
          { label: x.rx('kpi.done'), value: x.num(t.done), sub: prev(f.prev.done) },
          { label: x.rx('kpi.effort'), value: t.effortDone ? x.num(t.effortDone) : '–', sub: prev(f.prev.effortDone) },
          { label: x.rx('kpi.started'), value: x.num(t.started), sub: prev(f.prev.started) },
          { label: x.rx('kpi.created'), value: x.num(t.created), sub: prev(f.prev.created) },
          { label: x.rx('kpi.overdue'), value: x.num(t.overdue), ...(t.overdue ? { tone: 'alert' as const } : {}) },
          { label: x.rx('kpi.dueNext'), value: x.num(t.dueNext) },
        ],
      }],
    }),
    () => ({ id: 'done', title: x.rx('section.done', { n: x.num(t.done) }), blocks: [doneTable(x, f.done, f.cut.done, x.rx('text.weekNoneDone'))] }),
    () => ({ id: 'started', title: x.rx('section.started', { n: x.num(f.started.length + f.cut.started) }), blocks: [openTable(x, f.started, f.cut.started, x.rx('text.weekNoneStarted'), 'started')] }),
    () => ({ id: 'overdue', title: x.rx('section.overdue', { n: x.num(t.overdue) }), blocks: [openTable(x, f.overdue, f.cut.overdue, x.rx('text.noneOverdue'), 'due')] }),
    () => ({ id: 'next', title: x.rx('section.next', { n: x.num(t.dueNext) }), blocks: [openTable(x, f.dueNext, f.cut.dueNext, x.rx('text.noneDueNext'), 'due')] }),
    () => {
      const s = f.sprint;
      const block: ReportBlock = s
        ? { type: 'text', text: x.rx(s.endDate ? 'text.sprint' : 'text.sprintNoEnd', { name: s.name, done: x.num(s.done), total: x.num(s.total), date: x.day(s.endDate) }) }
        : x.muted(x.rx('text.noSprint'));
      return { id: 'sprint', title: x.rx('section.sprint'), blocks: [block] };
    },
    () => {
      const m = f.milestone;
      const block: ReportBlock = !m
        ? x.muted(x.rx('text.noMilestone'))
        : m.dueByThen
          ? { type: 'text', text: x.rx('text.milestone', { title: m.title, date: x.day(m.date), count: m.dueByThen, open: x.num(m.openByThen) }) }
          : { type: 'text', text: x.rx('text.milestoneFree', { title: m.title, date: x.day(m.date) }) };
      return { id: 'milestone', title: x.rx('section.milestone'), blocks: [block] };
    },
    () => ({
      id: 'decisions', title: x.rx('section.decisions', { n: x.num(f.decisions.length) }),
      blocks: [f.decisions.length
        ? {
          type: 'table',
          columns: [{ label: x.rx('col.decision'), grow: true }, { label: x.rx('col.status') }, { label: x.rx('col.date') }, { label: x.rx('col.board') }],
          rows: f.decisions.map((d) => ({ cells: [d.name, decisionState(x, d.state), x.day(d.date), d.board] })),
        }
        : x.muted(x.rx('text.weekNoDecisions'))],
    }),
    () => {
      const a = f.activity;
      const blocks: ReportBlock[] = [{
        type: 'kpis', items: [
          { label: x.rx('kpi.boardHuman'), value: x.num(a.boardHuman) }, { label: x.rx('kpi.boardAi'), value: x.num(a.boardAi) },
          { label: x.rx('kpi.doneHuman'), value: x.num(a.doneHuman) }, { label: x.rx('kpi.doneAi'), value: x.num(a.doneAi) },
        ],
      }];
      // Die Kacheln zählen nur Board-Änderungen (Kategorie items), die Tabelle alle Einträge mit Bereich – daher die
      // eigene Spaltenüberschrift
      if (a.boards.length) {
        blocks.push({
          type: 'table', columns: [{ label: x.rx('col.board'), grow: true }, { label: x.rx('col.activityEntries'), align: 'right' }],
          rows: a.boards.map((b) => ({ cells: [b.name, x.num(b.count)] })),
        });
      }
      blocks.push(a.notable.length
        ? { type: 'list', items: a.notable.map((n) => x.rx('text.notableLine', { when: x.when(n.at), actor: n.actor, text: activityTextOf(lang, n.text, n.meta) })) }
        : x.muted(x.rx('text.noActivity')));
      return { id: 'activity', title: x.rx('section.activity'), blocks };
    },
    () => ({
      id: 'aiChanges', title: x.rx('section.aiChanges'),
      blocks: [f.aiChanges === null ? x.muted(x.rx('caveat.aiChangesGone')) : { type: 'text', text: x.rx('text.aiChanges', { count: f.aiChanges }) }],
    }),
    () => (perPerson && f.people ? { id: 'people', title: x.rx('section.people'), blocks: [peopleTable(x, f.people, ['done', 'effortDone', 'open'])] } : null),
  ]);
  return { subtitle: parts.join(' · '), caveats, sections };
}

const decisionState = (x: Tools, s: string) =>
  x.rx(`decision.${s === 'offen' || s === 'entschieden' || s === 'verworfen' ? s : 'none'}`);

// ───────── Projektstand ─────────

function docProject(f: ProjectFacts, x: Tools, perPerson: boolean, parts: string[], lang: string): Body {
  const caveats = caveatsOf([() => f.guessed > 0 && x.rx('caveat.guessed', { count: f.guessed })]);
  const k = f.tasks;
  const openTasks = (k.byStatus.backlog ?? 0) + (k.byStatus.todo ?? 0) + (k.byStatus.doing ?? 0) + (k.byStatus.review ?? 0);

  const sections = sectionsOf([
    () => ({
      id: 'overview', title: x.rx('section.overview'),
      blocks: [{
        type: 'kpis', items: [
          { label: x.rx('kpi.boards'), value: x.num(f.counts.boards) },
          { label: x.rx('kpi.items'), value: x.num(f.counts.items), sub: x.rx('sub.structured', { n: x.num(f.counts.structured) }) },
          { label: x.rx('kpi.openTasks'), value: x.num(openTasks) },
          { label: x.rx('kpi.doneTotal'), value: x.num(k.done) },
          { label: x.rx('kpi.overdue'), value: x.num(k.overdue), ...(k.overdue ? { tone: 'alert' as const } : {}) },
          { label: x.rx('kpi.openDecisions'), value: x.num(f.decisions.openTotal) },
        ],
      }],
    }),
    () => ({
      id: 'sprints', title: x.rx('section.sprints'),
      blocks: [f.sprints.length
        ? {
          type: 'table',
          columns: [{ label: x.rx('col.name') }, { label: x.rx('col.goal'), grow: true }, { label: x.rx('col.end') }, { label: x.rx('col.progress'), align: 'right' }],
          rows: f.sprints.map((s) => ({ cells: [s.name, s.goal || '–', x.day(s.endDate), x.rx('value.of', { done: x.num(s.done), total: x.num(s.total) })] })),
        }
        : x.muted(x.rx('text.noSprint'))],
    }),
    () => ({
      id: 'milestones', title: x.rx('section.milestones'),
      blocks: [f.milestones.length
        ? {
          type: 'table',
          columns: [{ label: x.rx('col.date') }, { label: x.rx('col.title'), grow: true }, { label: x.rx('col.type') }, { label: x.rx('col.byThen') }],
          rows: f.milestones.map((m) => ({
            cells: [
              m.endDate ? x.range(m.date, m.endDate) : x.day(m.date), m.title, x.rx(`eventKind.${m.kind === 'milestone' ? 'milestone' : 'event'}`),
              isNum(m.dueByThen) ? x.rx('value.byThen', { due: x.num(m.dueByThen), open: x.num(m.openByThen ?? 0) }) : '–',
            ],
            ...(isNum(m.openByThen) && m.openByThen > 0 ? { tone: 'alert' as const } : {}),
          })),
        }
        : x.muted(x.rx('text.noDates'))],
    }),
    () => ({
      id: 'tasks', title: x.rx('section.tasks'),
      blocks: [{
        type: 'kpis', items: [
          ...(['backlog', 'todo', 'doing', 'review'] as const).map((s) => ({ label: x.status(s), value: x.num(k.byStatus[s] ?? 0) })),
          { label: x.rx('kpi.unassigned'), value: x.num(k.unassignedOpen) },
          { label: x.rx('kpi.cycle'), value: x.days(k.avgCycleDays) },
        ],
      }],
    }),
    () => ({
      id: 'throughput', title: x.rx('section.throughput'),
      blocks: [{
        type: 'table',
        columns: [{ label: x.rx('col.month'), grow: true }, { label: x.rx('col.done'), align: 'right' }, { label: x.rx('col.effortDone'), align: 'right' }],
        rows: f.months.map((m) => ({ cells: [monthName(lang, m.period), x.num(m.done), m.effort ? x.num(m.effort) : '–'], ...(m.done ? {} : { tone: 'muted' as const }) })),
      }],
    }),
    () => ({
      id: 'features', title: x.rx('section.features'),
      blocks: [f.features.length
        ? {
          type: 'table',
          columns: [
            { label: x.rx('col.name'), grow: true }, { label: x.rx('col.status') }, { label: x.rx('col.progress'), align: 'right' },
            { label: x.rx('col.effort'), align: 'right' }, { label: x.rx('col.doneAt') },
          ],
          rows: f.features.map((g) => ({
            cells: [x.featureName(g.name), x.featureState(g.state), x.rx('value.of', { done: x.num(g.done), total: x.num(g.tasks) }), g.effort ? x.num(g.effort) : '–', x.day(g.doneAt)],
          })),
          more: x.more(f.featuresTotal - f.features.length),
        }
        : x.muted(x.rx('text.noFeatures'))],
    }),
    () => {
      const d = f.decisions;
      const blocks: ReportBlock[] = [d.open.length
        ? {
          type: 'table', columns: [{ label: x.rx('col.decision'), grow: true }, { label: x.rx('col.board') }],
          rows: d.open.map((o) => ({ cells: [o.name, o.board] })), more: x.more(d.openTotal - d.open.length),
        }
        : x.muted(x.rx('text.noOpenDecisions'))];
      blocks.push({ type: 'text', text: x.rx('text.decided', { count: d.decided }) });
      return { id: 'decisions', title: x.rx('section.openDecisions', { n: x.num(d.openTotal) }), blocks };
    },
    () => ({
      id: 'build', title: x.rx('section.build'),
      blocks: [f.build.length
        ? { type: 'table', columns: [{ label: x.rx('col.kind'), grow: true }, { label: x.rx('col.count'), align: 'right' }], rows: f.build.map((b) => ({ cells: [x.kindName(b), x.num(b.total)] })) }
        : x.muted(x.rx('text.noBuild'))],
    }),
    () => ({
      id: 'boards', title: x.rx('section.boards'),
      blocks: [f.boards.length
        ? {
          type: 'table',
          columns: [{ label: x.rx('col.board'), grow: true }, { label: x.rx('col.items'), align: 'right' }, { label: x.rx('col.frames'), align: 'right' }],
          rows: f.boards.map((b) => ({ cells: [b.name, x.num(b.items), x.num(b.frames)] })),
        }
        : x.muted(x.rx('text.noBoards'))],
    }),
    () => ({
      id: 'trust', title: x.rx('section.trust'),
      blocks: [{
        type: 'kpis', items: [
          { label: x.rx('kpi.verified'), value: x.num(f.trust.verified), ...(f.trust.verified ? { tone: 'ok' as const } : {}) },
          { label: x.rx('kpi.unverifiedAi'), value: x.num(f.trust.unverifiedAi), ...(f.trust.unverifiedAi ? { tone: 'alert' as const } : {}) },
          { label: x.rx('kpi.changedSinceVerification'), value: x.num(f.trust.changedSinceVerification) },
          { label: x.rx('kpi.verificationOutdated'), value: x.num(f.trust.verificationOutdated) },
          { label: x.rx('kpi.noVerification'), value: x.num(f.trust.noVerification) },
        ],
      }],
    }),
    () => (perPerson && f.people ? { id: 'people', title: x.rx('section.people'), blocks: [peopleTable(x, f.people, ['open', 'done', 'effortDone'])] } : null),
  ]);
  return { subtitle: parts.join(' · '), caveats, sections };
}

// ───────── Das Dokument ─────────

/** Zeitverschiebung des Berichts: aus den Fakten, sonst aus den gespeicherten Einstellungen. */
function tzOf(row: Pick<ReportRow, 'params'>, facts: Facts): number {
  if (facts && 'tz' in facts && isNum(facts.tz)) return facts.tz;
  try {
    const p = JSON.parse(row.params);
    return isNum(p?.tz) ? p.tz : 0;
  } catch {
    return 0;
  }
}

/** Fakten → Dokument in `lang`. perPerson = aktuelle Team-Einstellung (ist sie aus, fehlen Personen auch in alten Berichten). */
export function reportDoc(row: ReportRow, facts: Facts, lang: string, perPerson: boolean): ReportDoc {
  const tz = tzOf(row, facts);
  const x = tools(lang, tz);
  const known = !!facts && facts.v === 1 && 'at' in facts;
  const doc: ReportDoc = {
    title: reportTitle(row, lang),
    subtitle: '',
    asOf: x.stamp(known && isNum((facts as ReportFacts).at) ? (facts as ReportFacts).at : row.created_at),
    by: row.actor,
    caveats: [],
    note: { text: row.note ?? '', by: row.note_by, at: isNum(row.note_at) ? x.stamp(row.note_at) : null },
    sections: [],
  };
  if (!known) {
    doc.caveats = [x.rx('caveat.newerVersion')];
    return doc;
  }
  const f = facts as ReportFacts;
  try {
    // Unterzeile: Art (nur bei eigenem Titel) · Team · Zeitraum · Stand des Sprints
    const custom = row.title !== null;
    const parts: string[] = [];
    if (custom) parts.push(x.rx(`kind.${f.kind}`));
    if (f.team) parts.push(x.rx('head.team', { name: f.team }));
    let body: Body;
    if (f.kind === 'sprint') {
      const span = x.range(f.sprint.startDate, f.sprint.endDate);
      if (custom) parts.push(f.sprint.name);
      if (span) parts.push(span);
      parts.push(tr(lang, `server-content:taskExport.sprintStatus.${f.sprint.status}`));
      body = docSprint(f, x, perPerson, parts);
    } else if (f.kind === 'weekly') {
      if (custom) parts.push(x.range(f.from, f.to));
      body = docWeekly(f, x, perPerson, parts, lang);
    } else {
      if (custom) parts.push(x.dayOf(f.at));
      body = docProject(f, x, perPerson, parts, lang);
    }
    doc.subtitle = body.subtitle;
    doc.caveats = body.caveats;
    doc.sections = body.sections;
  } catch {
    doc.caveats = [x.rx('caveat.newerVersion')];
  }
  return doc;
}
