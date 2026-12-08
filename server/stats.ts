// Statistiken: im Nachhinein sehen, was wann von wem mit wie viel Aufwand geschafft wurde.
// Grundlage sind die Aufgaben mit angefangen/erledigt/Aufwand, der Aufgaben-Verlauf, Sprints, die Aktivität und die
// Ziele/Features der Struktur mit ihren verknüpften Aufgaben. Dieselben Zahlen sehen Menschen in der Ansicht „Statistik“
// und KIs über get_stats.
import { all, get } from './db.ts';
import { api, auth, fail, param, requireMember } from './routes.ts';
import { getStructure } from './structure.ts';
import { findKind, findStatus } from '../shared/structure.ts';
import { fmtDate, tr } from './i18n.ts';
import type { StatsFeature, StatsFilter, StatsPeriod, TeamStats } from '../shared/types.ts';

const DAY = 86_400_000;
const STATUS_DONE = 'done';

/** Ortszeit der Person: Millisekunden → Kalendertag, Woche (Montag), Monat. */
function clock(tz: number) {
  const local = (ms: number) => new Date(ms - tz * 60_000);
  const day = (ms: number) => local(ms).toISOString().slice(0, 10);
  const week = (ms: number) => {
    const d = local(ms);
    const wd = (d.getUTCDay() + 6) % 7; // Montag = 0
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - wd)).toISOString().slice(0, 10);
  };
  const month = (ms: number) => local(ms).toISOString().slice(0, 7);
  /** Beginn (00:00) bzw. Ende (23:59) eines Kalendertags in Millisekunden */
  const start = (d: string) => Date.parse(`${d}T00:00:00Z`) + tz * 60_000;
  const end = (d: string) => Date.parse(`${d}T23:59:59.999Z`) + tz * 60_000;
  return { local, day, week, month, start, end };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

interface TaskRow {
  id: string; title: string; status: string; priority: string; label: string; assignee_id: string | null; sprint_id: string | null; board_id: string | null;
  due_date: string | null; created_at: number; started_at: number | null; done_at: number | null; effort: number | null; created_by: string | null;
}

/** Ist dieser Eintrag (Verlauf oder Aktivität) von einer KI oder einem Bot? Mensch = Name gleich dem Konto. */
export const isAi = (actor: string, userId: string | null, names: Map<string, string>) => !userId || actor !== names.get(userId);

/** Zeigt das Team Zahlen pro Person? (Team-Einstellung, standardmäßig an) */
export const statsPerPerson = (teamId: string) => (get<{ v: number }>('SELECT stats_per_person AS v FROM teams WHERE id = ?', teamId)?.v ?? 1) !== 0;

const tzOf = (tz: unknown) => (Number.isFinite(tz) ? Math.max(-840, Math.min(840, Number(tz))) : 0);

/**
 * Features: Elemente der Art Ziel/Feature mit ihren verknüpften Aufgaben (Statistik und Zeitstrahl).
 * `lang`: Sprache für Status-Namen der Vorlage und den Ersatznamen „Feature“.
 */
export function teamFeatures(teamId: string, tz = 0, board?: string | null, lang = 'en'): StatsFeature[] {
  const c = clock(tzOf(tz));
  const st = getStructure(teamId, lang).structure;
  const goal = findKind(st, 'goal');
  const features: StatsFeature[] = [];
  if (!goal) return features;
  const items = all<{ board_id: string; id: string; data: string; board_name: string }>(
    `SELECT i.board_id, i.id, i.data, b.name AS board_name FROM items i JOIN boards b ON b.id = i.board_id
     WHERE b.team_id = ? AND json_extract(i.data, '$.role') = ?`, teamId, goal.id,
  ).filter((r) => !board || r.board_id === board);
  for (const r of items) {
    const d = JSON.parse(r.data);
    const linked = all<TaskRow>('SELECT t.* FROM task_refs x JOIN tasks t ON t.id = x.task_id WHERE x.board_id = ? AND x.item_id = ?', r.board_id, r.id);
    const fin = linked.filter((t) => t.status === STATUS_DONE);
    const startMs = Math.min(...linked.map((t) => t.started_at ?? Infinity));
    const doneMs = linked.length && fin.length === linked.length ? Math.max(...fin.map((t) => t.done_at ?? 0)) : 0;
    // Code-Arbeit am Feature: Branches und Pull Requests, die an seinen Aufgaben hängen (nur mit verbundenem GitHub)
    const branches = linked.length
      ? all<{ pr_number: number | null; pr_state: string | null }>(`SELECT pr_number, pr_state FROM github_branches WHERE team_id = ? AND task_id IN (${linked.map(() => '?').join(',')})`, teamId, ...linked.map((t) => t.id))
      : [];
    const name = String([d.title, d.text, d.name].find((v) => typeof v === 'string' && v.trim()) ?? tr(lang, 'server-errors:stats.featureFallback')).trim().split('\n')[0].slice(0, 80);
    features.push({
      id: r.id, boardId: r.board_id, name, state: findStatus(st, d.state)?.name ?? null, tasks: linked.length, done: fin.length,
      effort: linked.reduce((n, t) => n + (t.effort ?? 0), 0),
      startedAt: Number.isFinite(startMs) ? c.day(startMs) : null, doneAt: doneMs ? c.day(doneMs) : null,
      days: doneMs && Number.isFinite(startMs) ? round1((doneMs - startMs) / DAY) : null,
      branches: branches.length, prs: branches.filter((b) => b.pr_number).length, merged: branches.filter((b) => b.pr_state === 'merged').length,
    });
  }
  return features;
}

/**
 * Die Statistik eines Teams. `lang`: Sprache für Namen wie „Niemand“, „ohne Label“ und den Sprint-Rückblick.
 * `now`: Zeitpunkt, auf den sich „heute“ und „überfällig“ beziehen (für Berichte und Tests; sonst jetzt).
 */
export function computeStats(teamId: string, f: StatsFilter = {}, lang = 'en', now = Date.now()): TeamStats {
  // Statistik pro Person ausgeschaltet: kein Filter nach Person, keine Namen, keine Zahlen je Person
  const perPerson = statsPerPerson(teamId);
  if (!perPerson) f = { ...f, assignee: null };
  const tz = tzOf(f.tz);
  const c = clock(tz);
  const today = c.day(now);
  const fromMs = isDay(f.from) ? c.start(f.from) : 0;
  const toMs = isDay(f.to) ? c.end(f.to) : Number.MAX_SAFE_INTEGER;
  const inRange = (ms: number | null) => ms !== null && ms >= fromMs && ms <= toMs;

  const names = new Map(all<{ id: string; display_name: string }>(
    'SELECT u.id, u.display_name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?', teamId,
  ).map((u) => [u.id, u.display_name]));
  const formerMember = tr(lang, 'server-errors:stats.formerMember');
  const nobody = tr(lang, 'server-errors:stats.nobody');
  const nameOf = (id: string | null) => (id ? names.get(id) ?? formerMember : nobody);

  // Aufgaben mit den Filtern Person, Sprint, Label, Bereich
  const tasks = all<TaskRow>('SELECT * FROM tasks WHERE team_id = ?', teamId).filter((t) =>
    (!f.assignee || (f.assignee === 'none' ? !t.assignee_id : t.assignee_id === f.assignee))
    && (!f.sprint || (f.sprint === 'none' ? !t.sprint_id : t.sprint_id === f.sprint))
    && (!f.label || t.label === f.label)
    && (!f.board || t.board_id === f.board));
  const ids = new Set(tasks.map((t) => t.id));
  const done = tasks.filter((t) => t.status === STATUS_DONE && inRange(t.done_at));
  const open = tasks.filter((t) => t.status !== STATUS_DONE);

  // ── Erledigt je Woche und Monat, nach Person gestapelt
  const periods = (key: (ms: number) => string) => {
    const map = new Map<string, StatsPeriod>();
    for (const t of done) {
      const k = key(t.done_at!);
      if (!map.has(k)) map.set(k, { period: k, total: 0, effort: 0, byPerson: {} });
      const p = map.get(k)!;
      p.total++;
      p.effort += t.effort ?? 0;
      if (perPerson) {
        const who = nameOf(t.assignee_id);
        p.byPerson[who] = (p.byPerson[who] ?? 0) + 1;
      }
    }
    return [...map.values()].sort((a, b) => a.period.localeCompare(b.period));
  };
  const doneByWeek = periods(c.week);
  const doneByMonth = periods(c.month);

  // ── Offen und erledigt über die Zeit (je Woche: offen am Wochenende, erledigt bis dahin)
  const firstMs = Math.max(fromMs, Math.min(now, ...tasks.map((t) => t.created_at)));
  const flow: TeamStats['flow'] = [];
  if (tasks.length) {
    let w = Date.parse(`${c.week(firstMs)}T00:00:00Z`);
    const last = Math.min(toMs, now);
    for (let guard = 0; guard < 260; guard++) {
      const weekEnd = w + 7 * DAY - 1 + tz * 60_000;
      const at = Math.min(weekEnd, last);
      flow.push({
        date: c.day(at),
        open: tasks.filter((t) => t.created_at <= at && !(t.status === STATUS_DONE && t.done_at !== null && t.done_at <= at)).length,
        done: tasks.filter((t) => t.status === STATUS_DONE && t.done_at !== null && t.done_at <= at && t.done_at >= fromMs).length,
      });
      if (weekEnd >= last) break;
      w += 7 * DAY;
    }
  }

  // ── Durchlaufzeit von „angefangen“ bis „erledigt“
  const cycles = done.filter((t) => t.started_at && t.done_at && t.done_at >= t.started_at).map((t) => ({ t, days: (t.done_at! - t.started_at!) / DAY }));
  const avg = cycles.length ? cycles.reduce((s, x) => s + x.days, 0) / cycles.length : null;
  const slowest = cycles.sort((a, b) => b.days - a.days).slice(0, 8)
    .map(({ t, days }) => ({ id: t.id, title: t.title, days: round1(days)!, assignee: perPerson && t.assignee_id ? nameOf(t.assignee_id) : null }));

  // ── Überfällig, nach Label und Priorität
  const late = open.filter((t) => t.due_date && t.due_date < today);
  const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {});
  const overdue = {
    byLabel: count(late.map((t) => t.label || tr(lang, 'server-errors:stats.noLabel'))),
    byPriority: count(late.map((t) => t.priority)),
    list: late.sort((a, b) => a.due_date!.localeCompare(b.due_date!)).slice(0, 20)
      .map((t) => ({ id: t.id, title: t.title, dueDate: t.due_date!, assignee: perPerson && t.assignee_id ? nameOf(t.assignee_id) : null })),
  };

  // ── Sprints: geplant und erledigt, Abbau-Kurve, Rückblick
  const sprintRows = all<{ id: string; name: string; goal: string; status: string; start_date: string | null; end_date: string | null; created_at: number }>(
    'SELECT * FROM sprints WHERE team_id = ? ORDER BY COALESCE(start_date, \'\'), created_at', teamId,
  ).filter((s) => !f.sprint || f.sprint === 'none' || s.id === f.sprint);
  const allTasks = all<TaskRow>('SELECT * FROM tasks WHERE team_id = ?', teamId).filter((t) => (!f.assignee || t.assignee_id === f.assignee) && (!f.label || t.label === f.label) && (!f.board || t.board_id === f.board));
  const sprints = sprintRows.map((s) => {
    const list = allTasks.filter((t) => t.sprint_id === s.id);
    const fin = list.filter((t) => t.status === STATUS_DONE);
    return {
      id: s.id, name: s.name, status: s.status, startDate: s.start_date, endDate: s.end_date, planned: list.length, done: fin.length,
      effortPlanned: list.reduce((n, t) => n + (t.effort ?? 0), 0), effortDone: fin.reduce((n, t) => n + (t.effort ?? 0), 0),
    };
  });
  const focus = (f.sprint && f.sprint !== 'none' ? sprintRows.find((s) => s.id === f.sprint) : undefined)
    ?? sprintRows.find((s) => s.status === 'active') ?? [...sprintRows].reverse().find((s) => s.status === 'done');
  let burndown: TeamStats['burndown'] = null;
  let sprintReview: TeamStats['sprintReview'] = null;
  if (focus) {
    const list = allTasks.filter((t) => t.sprint_id === focus.id);
    const startDay = isDay(focus.start_date) ? focus.start_date : c.day(focus.created_at);
    const endDay = isDay(focus.end_date) ? focus.end_date : today;
    const days: { date: string; remaining: number; ideal: number }[] = [];
    const total = list.length;
    const span = Math.max(1, Math.round((Date.parse(endDay) - Date.parse(startDay)) / DAY));
    for (let i = 0; i <= Math.min(span, 120); i++) {
      const d = new Date(Date.parse(startDay) + i * DAY).toISOString().slice(0, 10);
      if (d > today) break;
      const at = c.end(d);
      days.push({ date: d, remaining: list.filter((t) => !(t.status === STATUS_DONE && t.done_at !== null && t.done_at <= at)).length, ideal: round1(total - (total * i) / span)! });
    }
    burndown = { sprintId: focus.id, name: focus.name, days };
    const fin = list.filter((t) => t.status === STATUS_DONE);
    const left = list.filter((t) => t.status !== STATUS_DONE).map((t) => t.title);
    const per = count(fin.map((t) => nameOf(t.assignee_id)));
    const byPerson = perPerson ? Object.entries(per).map(([name, n]) => ({ name, done: n })).sort((a, b) => b.done - a.done) : [];
    const goalReached = total > 0 && left.length === 0;
    const quoted = (text: string) => tr(lang, 'server-errors:format.quoted', { text });
    const text = tr(lang, 'server-errors:stats.review.head', {
      name: focus.name, goal: focus.goal ? tr(lang, 'server-errors:stats.review.goal', { goal: focus.goal }) : '', done: fin.length, count: total,
    }) +
      (goalReached
        ? tr(lang, 'server-errors:stats.review.reached')
        : tr(lang, 'server-errors:stats.review.left', { tasks: `${left.slice(0, 6).map(quoted).join(', ')}${left.length > 6 ? ' …' : ''}` })) +
      (byPerson.length ? tr(lang, 'server-errors:stats.review.people', { people: byPerson.map((p) => `${p.name} ${p.done}`).join(', ') }) : '');
    sprintReview = { sprintId: focus.id, name: focus.name, goal: focus.goal, status: focus.status, done: fin.length, total, goalReached, left, byPerson, text };
  }

  // ── Personen: erledigt, Aufwand, offen
  const people = new Map<string, TeamStats['people'][number]>();
  const person = (id: string | null) => {
    const key = id ?? '';
    if (!people.has(key)) people.set(key, { userId: id, name: nameOf(id), done: 0, effort: 0, open: 0 });
    return people.get(key)!;
  };
  if (perPerson) {
    for (const t of done) { const p = person(t.assignee_id); p.done++; p.effort += t.effort ?? 0; }
    for (const t of open) person(t.assignee_id).open++;
  }

  // ── Menschen und KI: wer hat erledigt, wer angelegt, wer auf den Boards geändert
  const history = all<{ task_id: string; from_status: string | null; to_status: string; user_id: string | null; actor: string; at: number }>(
    'SELECT task_id, from_status, to_status, user_id, actor, at FROM task_history WHERE team_id = ?', teamId,
  ).filter((h) => ids.has(h.task_id) && inRange(h.at));
  const humansVsAi = { tasksDone: { human: 0, ai: 0 }, tasksCreated: { human: 0, ai: 0 }, boardChanges: { human: 0, ai: 0 } };
  for (const h of history) {
    const side = isAi(h.actor, h.user_id, names) ? 'ai' : 'human';
    if (h.to_status === STATUS_DONE && h.from_status !== STATUS_DONE) humansVsAi.tasksDone[side]++;
    if (h.from_status === null) humansVsAi.tasksCreated[side]++;
  }
  const activity = all<{ board_id: string | null; user_id: string | null; actor: string; category: string; created_at: number }>(
    'SELECT board_id, user_id, actor, category, created_at FROM activity WHERE team_id = ? AND created_at >= ? AND created_at <= ?', teamId, fromMs, Math.min(toMs, now),
  ).filter((a) => !f.board || a.board_id === f.board);
  for (const a of activity) if (a.category === 'items') humansVsAi.boardChanges[isAi(a.actor, a.user_id, names) ? 'ai' : 'human']++;

  // ── Features: Elemente der Art Ziel/Feature mit verknüpften Aufgaben
  const features = teamFeatures(teamId, tz, f.board, lang);
  const fm = new Map<string, { month: string; done: number; effort: number }>();
  for (const x of features) if (x.doneAt && inRange(c.start(x.doneAt))) {
    const m = x.doneAt.slice(0, 7);
    if (!fm.has(m)) fm.set(m, { month: m, done: 0, effort: 0 });
    fm.get(m)!.done++;
    fm.get(m)!.effort += x.effort;
  }
  const featuresByMonth = [...fm.values()].sort((a, b) => a.month.localeCompare(b.month));
  const bestFeatures = [...featuresByMonth].sort((a, b) => b.done - a.done)[0];
  const bestEffort = [...doneByMonth].sort((a, b) => b.effort - a.effort)[0];

  // ── Aktivität: Wochentag × Uhrzeit (Ortszeit), aktivste Bereiche
  const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  const boardCount = new Map<string, number>();
  for (const a of activity) {
    const d = c.local(a.created_at);
    heatmap[(d.getUTCDay() + 6) % 7][d.getUTCHours()]++;
    if (a.board_id) boardCount.set(a.board_id, (boardCount.get(a.board_id) ?? 0) + 1);
  }
  const boardNames = new Map(all<{ id: string; name: string }>('SELECT id, name FROM boards WHERE team_id = ?', teamId).map((b) => [b.id, b.name]));
  const activeBoards = [...boardCount].filter(([id]) => boardNames.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([id, n]) => ({ id, name: boardNames.get(id)!, count: n }));

  return {
    perPerson,
    range: { from: isDay(f.from) ? f.from : null, to: isDay(f.to) ? f.to : null },
    totals: {
      created: tasks.filter((t) => inRange(t.created_at)).length, done: done.length, open: open.length, overdue: late.length,
      effortDone: done.reduce((n, t) => n + (t.effort ?? 0), 0), avgCycleDays: round1(avg), medianCycleDays: round1(median(cycles.map((x) => x.days))),
    },
    doneByWeek, doneByMonth, flow, slowest, overdue, sprints, burndown, sprintReview,
    people: [...people.values()].sort((a, b) => b.done - a.done || b.open - a.open),
    humansVsAi, features, featuresByMonth,
    bestMonths: {
      features: bestFeatures && bestFeatures.done ? { month: bestFeatures.month, count: bestFeatures.done } : null,
      effort: bestEffort && bestEffort.effort ? { month: bestEffort.period, effort: bestEffort.effort } : null,
    },
    heatmap, activeBoards,
  };
}

/** Monat (JJJJ-MM) in Worten in der Sprache `lang`: „März 2026“, „March 2026“, „Mart 2026“. */
export function monthName(lang: string | null | undefined, m: string): string {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  if (!y || !mo) return m;
  return fmtDate(lang, Date.UTC(y, mo - 1, 1), { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** Wie monthName, auf Deutsch (für bisherige Aufrufer). */
export const monthDe = (m: string) => monthName('de', m);
/** Wochentag in Worten: 0 = Montag … 6 = Sonntag (der 1. Januar 2024 war ein Montag). */
const weekdayName = (lang: string, d: number) => fmtDate(lang, Date.UTC(2024, 0, 1 + d), { weekday: 'long', timeZone: 'UTC' });

/** Die Statistik als knapper Text für KIs (get_stats), in der Sprache `lang`. */
export function statsText(s: TeamStats, lang = 'en'): string {
  const t = (key: string, params?: Record<string, unknown>) => tr(lang, `server-errors:stats.text.${key}`, params);
  const quoted = (text: string) => tr(lang, 'server-errors:format.quoted', { text });
  const month = (m: string) => monthName(lang, m);
  const range = s.range.from || s.range.to
    ? t('range', { from: s.range.from ?? t('start'), to: s.range.to ?? t('today') })
    : t('allTime');
  const out = [t('title', { range }),
    t('totals', { done: s.totals.done, effort: s.totals.effortDone, created: s.totals.created, open: s.totals.open, overdue: s.totals.overdue }),
    t('cycle', { avg: s.totals.avgCycleDays ?? '–', median: s.totals.medianCycleDays ?? '–' })];
  if (!s.perPerson) out.push(t('perPersonOff'));
  if (s.doneByMonth.length) {
    out.push('', t('doneByMonth'), ...s.doneByMonth.map((p) => t('monthLine', {
      month: month(p.period), total: p.total, effort: p.effort,
      people: s.perPerson ? ` – ${Object.entries(p.byPerson).map(([n, v]) => `${n} ${v}`).join(', ')}` : '',
    })));
  }
  if (s.people.length) out.push('', t('people'), ...s.people.map((p) => t('personLine', { name: p.name, done: p.done, effort: p.effort, open: p.open })));
  const h = s.humansVsAi;
  out.push('', t('humansVsAi'), t('humansVsAiLine', {
    doneHuman: h.tasksDone.human, doneAi: h.tasksDone.ai, createdHuman: h.tasksCreated.human, createdAi: h.tasksCreated.ai,
    boardHuman: h.boardChanges.human, boardAi: h.boardChanges.ai,
  }));
  if (s.sprints.length) {
    out.push('', t('sprints'), ...s.sprints.map((x) => t('sprintLine', {
      name: x.name, status: x.status, done: x.done, planned: x.planned, effortDone: x.effortDone, effortPlanned: x.effortPlanned,
    })));
  }
  if (s.sprintReview) out.push('', t('sprintReview'), s.sprintReview.text);
  if (s.features.length) {
    out.push('', t('features'), ...[...s.features].sort((a, b) => b.effort - a.effort).slice(0, 15).map((x) => t('featureLine', {
      name: x.name,
      state: x.state ? ` (${x.state})` : '',
      done: x.done,
      tasks: x.tasks,
      effort: x.effort,
      finished: x.doneAt
        ? (x.days !== null ? t('featureFinishedAfter', { date: x.doneAt, days: x.days }) : t('featureFinished', { date: x.doneAt }))
        : '',
      code: x.branches ? t('featureCode', { count: x.branches, prs: x.prs, merged: x.merged }) : '',
    })));
  }
  if (s.bestMonths.features) out.push(t('bestFeatures', { month: month(s.bestMonths.features.month), count: s.bestMonths.features.count }));
  if (s.bestMonths.effort) out.push(t('bestEffort', { month: month(s.bestMonths.effort.month), effort: s.bestMonths.effort.effort }));
  if (s.overdue.list.length) {
    out.push('', t('overdue'), ...s.overdue.list.slice(0, 10).map((x) => t('overdueLine', { title: x.title, due: x.dueDate, assignee: x.assignee ? ` (${x.assignee})` : '' })));
  }
  if (s.slowest.length) out.push('', t('slowest'), ...s.slowest.slice(0, 5).map((x) => t('slowLine', { title: x.title, days: x.days })));
  let peak = { d: 0, h: 0, n: 0 };
  s.heatmap.forEach((row, d) => row.forEach((n, hr) => { if (n > peak.n) peak = { d, h: hr, n }; }));
  if (peak.n) {
    out.push('', t('peak', {
      weekday: weekdayName(lang, peak.d), from: peak.h, to: peak.h + 1,
      boards: s.activeBoards.slice(0, 3).map((b) => `${quoted(b.name)} (${b.count})`).join(', '),
    }));
  }
  return out.join('\n');
}

/** Gibt es dieses Mitglied, diesen Sprint, diesen Bereich im Team? (für Filter aus Werkzeugen und der API; Satz in `lang`) */
export function checkStatsFilter(teamId: string, f: StatsFilter, lang = 'en'): string | null {
  if (f.assignee && !statsPerPerson(teamId)) return tr(lang, 'server-errors:stats.filter.perPersonOff');
  if (f.assignee && f.assignee !== 'none' && !get('SELECT 1 AS ok FROM team_members WHERE team_id = ? AND user_id = ?', teamId, f.assignee)) return tr(lang, 'server-errors:stats.filter.personUnknown');
  if (f.sprint && f.sprint !== 'none' && !get('SELECT 1 AS ok FROM sprints WHERE team_id = ? AND id = ?', teamId, f.sprint)) return tr(lang, 'server-errors:stats.filter.sprintUnknown');
  if (f.board && !get('SELECT 1 AS ok FROM boards WHERE team_id = ? AND id = ?', teamId, f.board)) return tr(lang, 'server-errors:stats.filter.boardUnknown');
  return null;
}

// ───────── In der App ─────────

/** Filter aus der Adresszeile lesen (from, to, assignee, sprint, label, board, tz). */
export function statsFilterOf(q: Record<string, unknown>): StatsFilter {
  const s = (k: string) => (typeof q[k] === 'string' && (q[k] as string).trim() ? (q[k] as string).trim().slice(0, 60) : null);
  return { from: s('from'), to: s('to'), assignee: s('assignee'), sprint: s('sprint'), label: s('label'), board: s('board'), tz: Number(q.tz) || 0 };
}

api.get('/teams/:teamId/stats', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const f = statsFilterOf(req.query as Record<string, unknown>);
  const problem = checkStatsFilter(teamId, f, req.lang);
  if (problem) fail(400, problem);
  res.json(computeStats(teamId, f, req.lang));
});

// Features für die Spur im Zeitstrahl: wann angefangen, wann fertig
api.get('/teams/:teamId/features', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ features: teamFeatures(teamId, Number(req.query.tz) || 0, null, req.lang) });
});
