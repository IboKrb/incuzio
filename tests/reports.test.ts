// Tests für die Berichte (server/reports.ts, report-doc.ts, report-render.ts, sprint-snapshots.ts): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt. Gerechnet wird in UTC (tz 0) mit
// festem „jetzt“ (Samstag, 05.12.2026, 12:00), damit nichts von Sommer- und Winterzeit oder dem Tag abhängt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-reports-test-'));
const { all, get, run, tx } = await import('../server/db.ts');
const {
  buildFacts, createReport, listReports, mayDeleteReport, reportParams, reportRow, reportSprint, updateReport, weekRange,
} = await import('../server/reports.ts');
const { factsFor, readFacts, reportDoc, reportTitle, titleText } = await import('../server/report-doc.ts');
const { axisStep, columnWidths, reportFileName, reportMarkdown, reportPdf, sendReportFile } = await import('../server/report-render.ts');
const { onSprintStatus, sprintSnapshots } = await import('../server/sprint-snapshots.ts');
const { renderText } = await import('../server/activity.ts');
const { statsPerPerson } = await import('../server/stats.ts');
// Nach reports.ts geladen – so zeigt sich ein Fehler in der Import-Reihenfolge (§ 5.14) schon beim Laden
const { runTool, TOOL_DEFS, toolLabel } = await import('../server/ai-tools.ts');
const { mcpInstructions, mcpToolDocs } = await import('../server/mcp.ts');
import type { ToolCtx } from '../server/ai-tools.ts';
import type { ProjectFacts, ReportFacts, ReportRow, SprintFacts, WeeklyFacts, Who } from '../server/reports.ts';
import type { ReportDoc } from '../shared/types.ts';

const at = (d: string, h = 12, m = 0) => Date.parse(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
const NOW = Date.UTC(2026, 11, 5, 12); // Samstag
const bad = (message: string): never => {
  throw new Error(message);
};
const mia: Who = { userId: 'user01', actor: 'Mia', via: 'app', lang: 'en' };
const round1 = (n: number) => Math.round(n * 10) / 10;

// ───────── Daten ─────────

run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'mia', 'Mia', 'x', '#fff', 1)");
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user02', 'ben', 'Ben', 'x', '#fff', 1)");
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user03', 'eve', 'Eve', 'x', '#fff', 1)");
const team = (id: string, name: string, members: [string, string][]) => {
  run('INSERT INTO teams (id, name, invite_code, created_at) VALUES (?, ?, ?, 1)', id, name, `inv-${id}`);
  for (const [user, role] of members) run('INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, ?, 1)', id, user, role);
};
team('team01', 'Studio', [['user01', 'owner'], ['user02', 'member']]);
team('team02', 'Leer', [['user03', 'owner']]);
team('team03', 'Schnappschuss', [['user01', 'owner']]);
team('team04', 'Viel', [['user01', 'owner']]);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Technik', 1, 1)");

const sprint = (id: string, teamId: string, name: string, status: string, from: string | null, to: string | null, created: number, goal = '') =>
  run('INSERT INTO sprints (id, team_id, name, goal, start_date, end_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, teamId, name, goal, from, to, status, created);
sprint('sprint0003', 'team01', 'Sprint 3', 'active', '2026-12-01', '2026-12-14', at('2026-11-30'), 'Erste spielbare Fassung');
sprint('sprint0002', 'team01', 'Sprint 2', 'done', '2026-11-17', '2026-11-30', at('2026-11-16'));
sprint('sprint0099', 'team02', 'Fremd', 'planned', null, null, at('2026-11-30'));

let pos = 0;
const task = (id: string, teamId: string, num: number, title: string, o: Record<string, any>) => run(
  `INSERT INTO tasks (id, team_id, board_id, title, description, status, priority, label, assignee_id, sprint_id, due_date, created_by, created_at, updated_at,
     started_at, done_at, done_guess, effort, num, position)
   VALUES (?, ?, NULL, ?, '', ?, ?, '', ?, ?, ?, 'user01', ?, ?, ?, ?, ?, ?, ?, ?)`,
  id, teamId, title, o.status, o.priority ?? 'medium', o.who ?? null, o.sprint ?? null, o.due ?? null,
  o.created ?? at('2026-11-20'), o.done ?? at('2026-11-20'), o.started ?? null, o.done ?? null, o.guess ? 1 : 0, o.effort ?? null, num, pos++,
);
task('task01', 'team01', 1, 'Login-Seite', { status: 'done', who: 'user01', sprint: 'sprint0003', started: at('2026-12-01', 10), done: at('2026-12-02'), effort: 5 });
task('task02', 'team01', 2, 'Rangliste', { status: 'done', who: 'user02', sprint: 'sprint0003', started: at('2026-12-01'), done: at('2026-12-03'), effort: 3, guess: true });
task('task03', 'team01', 3, 'a|b <script>\nzweite Zeile', { status: 'doing', who: 'user02', sprint: 'sprint0003', started: at('2026-12-04'), due: '2026-12-04', effort: 2, priority: 'high', created: at('2026-12-02') });
task('task04', 'team01', 4, 'Sound einbauen', { status: 'todo', sprint: 'sprint0003', due: '2026-12-08', effort: 8 });
task('task05', 'team01', 5, 'Menü', { status: 'done', who: 'user01', sprint: 'sprint0002', started: at('2026-11-24'), done: at('2026-11-27'), effort: 2 });
task('task06', 'team01', 6, 'Altlast', { status: 'done', done: at('2026-11-29', 23, 30) });
task('task07', 'team01', 7, 'Backlog-Idee', { status: 'backlog', created: at('2026-12-01') });
task('task08', 'team01', 8, 'Später', { status: 'todo', sprint: 'sprint0002', created: at('2026-11-24') });
const hist = (taskId: string, actor: string, userId: string | null, when: number) =>
  run("INSERT INTO task_history (team_id, task_id, from_status, to_status, user_id, actor, at) VALUES ('team01', ?, 'doing', 'done', ?, ?, ?)", taskId, userId, actor, when);
hist('task01', 'Claude (Mia)', 'user01', at('2026-12-02'));
hist('task02', 'Mia', 'user01', at('2026-12-03'));
hist('task05', 'Mia', 'user01', at('2026-11-27'));

const item = (id: string, data: Record<string, unknown>, contentAt: number, type = 'note') =>
  run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES ('board01', ?, ?, 0, 0, 200, 150, 0, ?, ?, ?)", id, type, JSON.stringify(data), contentAt, contentAt);
item('item000001', { title: 'Engine wählen', role: 'decision', props: { state: 'offen', date: '2026-12-02' } }, at('2026-10-01'));
item('item000002', { title: 'Pixel-Stil', role: 'decision', props: { state: 'entschieden', date: '2026-10-01' } }, at('2026-12-03'));
item('item000003', { title: 'Alter Plan', role: 'decision', props: { state: 'verworfen', date: '2026-09-01' } }, at('2026-09-01'));
item('frame00001', { title: 'Grundlagen' }, at('2026-09-01'), 'frame');
run("INSERT INTO events (id, team_id, title, date, kind, created_at, updated_at) VALUES ('event00001', 'team01', 'Release', '2026-12-20', 'milestone', 1, 1)");

const act = (kind: string, text: string, when: number) =>
  run("INSERT INTO activity (team_id, actor, category, kind, text, meta, created_at) VALUES ('team01', 'Mia', 'tasks', ?, ?, '{}', ?)", kind, text, when);
for (let i = 0; i < 14; i++) act('task.done', `hat Aufgabe ${i} erledigt`, at('2026-12-01', 8) + i * 3_600_000);
act('items.changed', 'hat 3 Elemente geändert', at('2026-12-04'));
act('items.changed', 'hat 5 Elemente geändert', at('2026-12-04', 13));
for (let i = 0; i < 3; i++) run("INSERT INTO ai_changes (team_id, batch, kind, target_id, actor, created_at) VALUES ('team01', 'b1', 'update', ?, 'Claude', ?)", `x${i}`, at('2026-12-02'));

const resolved = (teamId: string, q: Record<string, unknown>, now = NOW) => reportParams(teamId, { tz: 0, ...q }, bad, 'en', now);
const facts = <T>(teamId: string, q: Record<string, unknown>, now = NOW) => buildFacts(teamId, resolved(teamId, q, now), now) as T;
const sprintFacts = (teamId: string, sprint?: string) => facts<SprintFacts>(teamId, { kind: 'sprint', ...(sprint ? { sprint } : {}) });
const sectionIds = (doc: ReportDoc) => doc.sections.map((s) => s.id);
const section = (doc: ReportDoc, id: string) => doc.sections.find((s) => s.id === id);
/** Ein Schlüssel ohne Text käme roh heraus („reports.section.x“) – das darf in keinem Dokument stehen. */
const noRawKeys = (text: string) => assert.doesNotMatch(text, /server-(content|errors):|\breports\.[a-z]+\.|\bactivity\.report/);
const REPORT_KIND_LIST = ['sprint', 'weekly', 'project'] as const;

// ───────── 1–3: Parameter ─────────

test('reportSprint: laufender, letzter, fremder, keiner', () => {
  assert.deepEqual(reportSprint('team01', undefined), { id: 'sprint0003' });
  assert.deepEqual(reportSprint('team01', 'last'), { id: 'sprint0002' });
  assert.deepEqual(reportSprint('team01', 'active'), { id: 'sprint0003' });
  assert.deepEqual(reportSprint('team01', 'sprint0002'), { id: 'sprint0002' });
  assert.deepEqual(reportSprint('team01', 'sprint0099'), { error: 'sprintUnknown' }, 'Sprint eines anderen Teams');
  assert.deepEqual(reportSprint('team02', undefined), { error: 'noSprint' });
  assert.deepEqual(reportSprint('team02', 'last'), { error: 'noSprint' });
  assert.deepEqual(reportSprint('team02', 'active'), { error: 'noActiveSprint' });
  assert.throws(() => resolved('team02', { kind: 'sprint', sprint: 'active' }), /No sprint is running/);
  assert.throws(() => resolved('team01', { kind: 'sprint', sprint: 'sprint0099' }), /doesn't exist in this team/);
});

test('weekRange: aktuelle, letzte, Datum, montags, Zukunft, zu alt', () => {
  assert.deepEqual(weekRange('current', 0, NOW), {
    from: '2026-11-30', to: '2026-12-06', fromMs: at('2026-11-30', 0), toMs: at('2026-12-06', 0) + 86_400_000 - 1, complete: false,
  });
  const last = weekRange('last', 0, NOW);
  assert.ok(last && typeof last === 'object');
  assert.deepEqual([last.from, last.to, last.complete], ['2026-11-23', '2026-11-29', true]);
  assert.deepEqual(weekRange('2026-12-02', 0, NOW), weekRange('current', 0, NOW));
  assert.deepEqual(weekRange(undefined, 0, NOW), weekRange('current', 0, NOW), 'samstags ohne Angabe: diese Woche');
  const monday = Date.UTC(2026, 11, 7, 9);
  const mon = weekRange(undefined, 0, monday);
  assert.ok(mon && typeof mon === 'object');
  assert.equal(mon.from, '2026-11-30', 'montags ohne Angabe: die letzte Woche');
  assert.equal(weekRange('2026-12-20', 0, NOW), 'future');
  assert.equal(weekRange('2024-01-01', 0, NOW), 'old');
  assert.equal(weekRange('Montag', 0, NOW), null);
  assert.throws(() => resolved('team01', { kind: 'weekly', week: '2026-12-20' }), /hasn't started yet/);
  assert.throws(() => resolved('team01', { kind: 'weekly', week: 'nächste' }), /current, last/);
  assert.throws(() => resolved('team01', { kind: 'weekly', week: '2024-01-01' }), /two years/);
  // tz wie getTimezoneOffset: fehlt sie, gilt deutsche Zeit; Werte außerhalb werden begrenzt
  assert.equal(reportParams('team01', { kind: 'project', tz: 5000 }, bad, 'en', NOW).tz, 840);
  assert.equal(reportParams('team01', { kind: 'project' }, bad, 'en', NOW).tz, -60, 'Dezember in Berlin: UTC+1');
});

test('Zeitzonen-Grenze: 29.11. 23:30 UTC gehört bei UTC+1 in die Woche ab 30.11.', () => {
  const berlin = facts<WeeklyFacts>('team01', { kind: 'weekly', week: 'current', tz: -60 });
  const utc = facts<WeeklyFacts>('team01', { kind: 'weekly', week: 'current', tz: 0 });
  assert.ok(berlin.done.some((t) => t.id === 'task06'));
  assert.ok(!utc.done.some((t) => t.id === 'task06'));
  const utcLast = facts<WeeklyFacts>('team01', { kind: 'weekly', week: 'last', tz: 0 });
  assert.ok(utcLast.done.some((t) => t.id === 'task06'));
});

// ───────── 4–8: Sprint-Bericht ─────────

test('Sprint ohne Schnappschuss: heutige Zuordnung mit Hinweis', () => {
  const f = sprintFacts('team01');
  assert.equal(f.planBasis, 'now');
  assert.equal(f.endBasis, 'now');
  assert.deepEqual(
    { planned: f.totals.planned, done: f.totals.done, open: f.totals.open, effortPlanned: f.totals.effortPlanned, effortDone: f.totals.effortDone, overdue: f.totals.overdue },
    { planned: 4, done: 2, open: 2, effortPlanned: 18, effortDone: 8, overdue: 1 },
  );
  assert.deepEqual(f.done.map((t) => t.id), ['task01', 'task02'], 'in der Reihenfolge, in der sie fertig wurden');
  assert.equal(f.done[0].doneBy, 'Claude (Mia)');
  assert.equal(f.guessed, 1);
  assert.deepEqual(f.ai, { human: 1, ai: 1 });
  assert.deepEqual(f.open.map((t) => t.id), ['task03', 'task04'], 'woran gearbeitet wird zuerst');
  assert.equal(f.open[0].overdue, true);
  assert.equal(f.totals.avgCycleDays, 1.5);
  assert.equal(f.burndown.length, 5, '01.–05.12., heute ist der letzte Punkt');
  assert.deepEqual(f.burndown.map((p) => p.remaining), [4, 3, 2, 2, 2]);
  assert.equal(f.burndown[0].ideal, 4);
  assert.equal(f.burndown[4].ideal, round1(4 * (1 - 4 / 13)), 'die Ideallinie läuft bis zum Sprintende am 14.12.');
  // Keine übersetzten Namen in den Fakten
  assert.doesNotMatch(JSON.stringify(f), /statusLabel|priorityLabel|In progress/);

  const row = createReport('team01', { kind: 'sprint', tz: 0 }, mia, bad, 'en', NOW);
  const doc = reportDoc(row, readFacts(row), 'en', true);
  assert.ok(doc.caveats.some((c) => c.includes('there is no record from the sprint start')));
  assert.ok(doc.caveats.some((c) => c === '1 completion date is estimated (~).'));
  assert.deepEqual(sectionIds(doc), ['overview', 'goal', 'burndown', 'done', 'open', 'people', 'ai']);
  const done = section(doc, 'done')!.blocks[0];
  assert.equal(done.type, 'table');
  if (done.type === 'table') {
    assert.equal(done.rows[0].cells[5], 'Claude (Mia)');
    assert.match(done.rows[1].cells[4], /^~/, 'geschätztes Datum mit ~');
  }
  const open = section(doc, 'open')!.blocks[0];
  if (open.type === 'table') assert.equal(open.rows[0].tone, 'alert');
  assert.equal((section(doc, 'ai')!.blocks[0] as { text: string }).text, '1 done by people, 1 by AIs.');
  noRawKeys(JSON.stringify(doc));
});

test('Schnappschuss vom Start: geplant, dazugekommen, herausgenommen', () => {
  sprint('sprint0501', 'team03', 'Sprint 5', 'planned', '2026-12-01', '2026-12-14', at('2026-11-30'));
  for (let i = 1; i <= 4; i++) task(`task05${i}0`, 'team03', 50 + i, `Plan ${i}`, { status: 'todo', sprint: 'sprint0501', effort: i });
  onSprintStatus('team03', 'sprint0501', 'planned', 'active', at('2026-12-01', 9));
  run("UPDATE sprints SET status = 'active' WHERE id = 'sprint0501'");
  task('task0550', 'team03', 55, 'Nachgeschoben', { status: 'todo', sprint: 'sprint0501' });
  task('task0560', 'team03', 56, 'Auch nachgeschoben', { status: 'todo', sprint: 'sprint0501', effort: 5 });
  run("UPDATE tasks SET sprint_id = NULL WHERE id = 'task0540'");

  // Ungleiche Mengen: 4 geplant, 2 dazu, 1 raus – Start-Menge 4, Ende-Menge 5
  const f = sprintFacts('team03', 'sprint0501');
  assert.equal(f.planBasis, 'start');
  assert.deepEqual([f.totals.planned, f.totals.added, f.totals.removed, f.totals.effortPlanned], [4, 2, 1, 10]);
  assert.equal(f.totals.done + f.totals.open, 5, 'Ende-Menge');
  assert.equal(f.totals.effortTotal, 1 + 2 + 3 + 5, 'Aufwand der Ende-Menge');
  assert.equal(f.burndown[0].ideal, 4, 'die Ideallinie beginnt bei der Start-Menge');
  assert.equal(f.burndown[0].remaining, 5, 'die Kurve zählt die Ende-Menge');
  assert.deepEqual(f.changes.map((t) => [t.id, t.change]), [['task0550', 'added'], ['task0560', 'added'], ['task0540', 'removed']]);
  const row = createReport('team03', { kind: 'sprint', tz: 0 }, mia, bad, 'en', NOW);
  assert.equal(row.sprint_id, 'sprint0501', 'ohne Angabe: der laufende Sprint');
  assert.deepEqual(JSON.parse(row.params), { sprint: 'sprint0501', tz: 0 });
  assert.deepEqual([row.subject, row.period_from, row.period_to], ['Sprint 5', '2026-12-01', '2026-12-14']);
  const real = reportDoc(row, readFacts(row), 'en', true);
  assert.ok(sectionIds(real).includes('changes'));
  assert.ok(!real.caveats.some((c) => c.includes('no record from the sprint start')));
  const kpi = section(real, 'overview')!.blocks[0];
  assert.equal(kpi.type, 'kpis');
  if (kpi.type === 'kpis') {
    assert.deepEqual([kpi.items[0].label, kpi.items[0].value, kpi.items[0].sub], ['Planned', '4', '+2 added · −1 removed']);
    assert.deepEqual([kpi.items[1].label, kpi.items[1].value], ['Done', '0 of 5 (0%)'], 'Grundmenge: die Ende-Menge');
    assert.deepEqual([kpi.items[3].label, kpi.items[3].value, kpi.items[3].sub], ['Effort done', '0 of 11', 'planned: 10']);
  }
});

test('Schnappschuss-Regeln: Start bleibt, Ende wird ersetzt, planned und Löschen räumen auf', () => {
  sprint('sprint0601', 'team03', 'Sprint 6', 'planned', null, null, at('2026-11-30'));
  task('task0610', 'team03', 61, 'A', { status: 'todo', sprint: 'sprint0601' });
  task('task0620', 'team03', 62, 'B', { status: 'todo', sprint: 'sprint0601' });
  onSprintStatus('team03', 'sprint0601', 'planned', 'active', 1000);
  task('task0630', 'team03', 63, 'C', { status: 'todo', sprint: 'sprint0601' });
  onSprintStatus('team03', 'sprint0601', 'done', 'active', 2000);
  assert.equal(sprintSnapshots('sprint0601').start?.tasks.length, 2, 'erneutes Starten überschreibt den Start nicht');
  assert.equal(sprintSnapshots('sprint0601').start?.at, 1000);
  onSprintStatus('team03', 'sprint0601', 'active', 'active', 2500);
  assert.equal(sprintSnapshots('sprint0601').end, null, 'gleicher Status: nichts');

  sprint('sprint0602', 'team03', 'Leer', 'planned', null, null, at('2026-11-30'));
  onSprintStatus('team03', 'sprint0602', 'planned', 'active', 1000);
  assert.equal(sprintSnapshots('sprint0602').start, null, 'ohne Aufgaben kein Start');

  onSprintStatus('team03', 'sprint0601', 'active', 'done', 3000);
  assert.deepEqual([sprintSnapshots('sprint0601').end?.at, sprintSnapshots('sprint0601').end?.tasks.length], [3000, 3]);
  run("UPDATE tasks SET sprint_id = NULL WHERE id = 'task0630'");
  onSprintStatus('team03', 'sprint0601', 'active', 'done', 4000);
  assert.deepEqual([sprintSnapshots('sprint0601').end?.at, sprintSnapshots('sprint0601').end?.tasks.length], [4000, 2], 'zweites Abschließen ersetzt');

  onSprintStatus('team03', 'sprint0601', 'done', 'planned', 5000);
  assert.deepEqual(sprintSnapshots('sprint0601'), { start: null, end: null });

  onSprintStatus('team03', 'sprint0601', 'planned', 'active', 6000);
  onSprintStatus('team03', 'sprint0601', 'active', 'done', 7000);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM sprint_snapshots WHERE sprint_id = 'sprint0601'")!.n, 2);
  run("DELETE FROM sprints WHERE id = 'sprint0601'");
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM sprint_snapshots WHERE sprint_id = 'sprint0601'")!.n, 0, 'Fremdschlüssel löscht mit');

  // Kaputter Schnappschuss → wie keiner
  run("INSERT INTO sprint_snapshots (sprint_id, team_id, phase, tasks, at) VALUES ('sprint0602', 'team03', 'start', '{kaputt', 1)");
  assert.equal(sprintSnapshots('sprint0602').start, null);
});

test('Schnappschüsse über das Werkzeug save_sprint (REST v1, MCP, App-Chat): Start, Ende, zurück auf geplant', async () => {
  const ctx: ToolCtx = { teamId: 'team03', boardId: '', userId: null, actor: 'Build-Bot (API)', via: 'api', images: { count: 0, bytes: 0 }, lang: 'en' };
  const phases = (id: string) => all<{ phase: string; n: number }>(
    "SELECT phase, json_array_length(tasks) AS n FROM sprint_snapshots WHERE sprint_id = ? ORDER BY phase DESC", id,
  ).map((r) => `${r.phase}:${r.n}`);
  const save = async (input: Record<string, unknown>) => {
    const out = await runTool('save_sprint', input, ctx);
    assert.equal(out.error, undefined, String(out.content));
    return out;
  };
  const id = ((await save({ name: 'Über das Werkzeug' })).data as { id: string }).id;
  assert.deepEqual(phases(id), [], 'geplant: noch nichts');
  task('task0640', 'team03', 64, 'W1', { status: 'todo', sprint: id });
  task('task0650', 'team03', 65, 'W2', { status: 'todo', sprint: id });
  await save({ id, status: 'active' });
  assert.deepEqual(phases(id), ['start:2']);
  task('task0660', 'team03', 66, 'W3', { status: 'todo', sprint: id });
  await save({ id, name: 'Nur umbenannt' });
  assert.deepEqual(phases(id), ['start:2'], 'ohne Statuswechsel kein neuer Schnappschuss');
  await save({ id, status: 'done' });
  assert.deepEqual(phases(id), ['start:2', 'end:3']);
  await save({ id, status: 'planned' });
  assert.deepEqual(phases(id), [], 'zurück auf geplant räumt beide weg');

  // Gleich als „aktiv“ angelegt: der Start wird beim Anlegen geschrieben, sobald es Aufgaben gibt – hier keine
  const direct = ((await save({ name: 'Sofort aktiv', status: 'active' })).data as { id: string }).id;
  assert.deepEqual(phases(direct), []);
});

test('Abgeschlossener Sprint: Stand beim Abschluss, gelöschte Aufgabe bleibt sichtbar', () => {
  sprint('sprint0701', 'team03', 'Sprint 7', 'planned', '2026-11-16', '2026-11-27', at('2026-11-15'));
  sprint('sprint0702', 'team03', 'Sprint 8', 'planned', '2026-11-30', '2026-12-11', at('2026-11-29'));
  task('task0710', 'team03', 71, 'Fertig vor Ende', { status: 'todo', sprint: 'sprint0701', effort: 3 });
  task('task0720', 'team03', 72, 'Verschoben', { status: 'todo', sprint: 'sprint0701', effort: 2 });
  task('task0730', 'team03', 73, 'Wird gelöscht', { status: 'doing', sprint: 'sprint0701', effort: 1 });
  onSprintStatus('team03', 'sprint0701', 'planned', 'active', at('2026-11-16', 8));
  run("UPDATE tasks SET status = 'done', done_at = ? WHERE id = 'task0710'", at('2026-11-20'));
  onSprintStatus('team03', 'sprint0701', 'active', 'done', at('2026-11-27', 18));
  run("UPDATE sprints SET status = 'done' WHERE id = 'sprint0701'");
  // Danach: verschoben und erledigt, die dritte gelöscht
  run("UPDATE tasks SET sprint_id = 'sprint0702', status = 'done', done_at = ? WHERE id = 'task0720'", at('2026-12-02'));
  run("DELETE FROM tasks WHERE id = 'task0730'");

  const f = sprintFacts('team03', 'sprint0701');
  assert.equal(f.endBasis, 'end');
  assert.equal(f.planBasis, 'start');
  assert.deepEqual([f.totals.planned, f.totals.done, f.totals.open, f.totals.added, f.totals.removed], [3, 1, 2, 0, 0]);
  assert.deepEqual(f.done.map((t) => t.id), ['task0710']);
  const moved = f.open.find((t) => t.id === 'task0720')!;
  assert.equal(moved.status, 'todo', 'Stand beim Abschluss, nicht heute');
  const gone = f.open.find((t) => t.id === 'task0730')!;
  assert.deepEqual([gone.gone, gone.title, gone.status, gone.effort], [true, 'Wird gelöscht', 'doing', 1]);
  assert.equal(f.totals.overdue, 0, 'abgeschlossene Sprints haben kein „überfällig“');
  assert.equal(f.burndown.length, 12, '16.–27.11.');

  const row = createReport('team03', { kind: 'sprint', sprint: 'sprint0701', tz: 0 }, mia, bad, 'de', NOW);
  const doc = reportDoc(row, readFacts(row), 'de', true);
  assert.equal(section(doc, 'open')!.title, 'Nicht geschafft (2)');
  const table = section(doc, 'open')!.blocks[0];
  assert.ok(table.type === 'table' && table.rows.some((r) => r.cells[1] === 'Wird gelöscht (gelöscht)' && r.tone === 'muted'));
  assert.ok(!sectionIds(doc).includes('changes'), 'keine Änderungen → kein Abschnitt');
  assert.match(doc.subtitle, /abgeschlossen$/);
});

test('Vergleich mit dem vorigen Sprint und der Vorwoche', () => {
  const f = sprintFacts('team01');
  assert.deepEqual(f.prev, { name: 'Sprint 2', planned: 2, done: 1, total: 2, effortDone: 2 });
  const w = facts<WeeklyFacts>('team01', { kind: 'weekly', week: 'current' });
  assert.deepEqual(w.prev, { done: 2, effortDone: 2, started: 1, created: 1 });
  assert.deepEqual(
    { done: w.totals.done, effortDone: w.totals.effortDone, started: w.totals.started, created: w.totals.created },
    { done: 2, effortDone: 8, started: 3, created: 2 },
  );
});

// ───────── Nachbesserungen: Grundmengen, leere Schnappschüsse, voriger Sprint, Hinweise ─────────

/** Kacheln des Überblicks als [Beschriftung, Wert, Unterzeile] */
const kpisOf = (doc: ReportDoc) => {
  const b = section(doc, 'overview')!.blocks[0];
  assert.equal(b.type, 'kpis');
  return b.type === 'kpis' ? b.items.map((k) => [k.label, k.value, k.sub ?? null]) : [];
};
const kpi = (doc: ReportDoc, label: string) => kpisOf(doc).find((k) => k[0] === label) ?? assert.fail(`keine Kachel ${label}`);

test('Voriger Sprint mit dazugekommenen Aufgaben: Erledigt, Unterzeile und Aufwand aus derselben Grundmenge', () => {
  team('team06', 'Grundmenge', [['user01', 'owner']]);
  sprint('sprint0801', 'team06', 'Alt', 'planned', '2026-11-16', '2026-11-27', at('2026-11-15'));
  for (let i = 1; i <= 4; i++) task(`task08${i}0`, 'team06', 80 + i, `Geplant ${i}`, { status: 'todo', sprint: 'sprint0801', effort: 2 });
  onSprintStatus('team06', 'sprint0801', 'planned', 'active', at('2026-11-16', 8));
  run("UPDATE sprints SET status = 'active' WHERE id = 'sprint0801'");
  task('task0850', 'team06', 85, 'Dazu 1', { status: 'todo', sprint: 'sprint0801', effort: 5 });
  task('task0860', 'team06', 86, 'Dazu 2', { status: 'todo', sprint: 'sprint0801', effort: 5 });
  run("UPDATE tasks SET status = 'done', done_at = ? WHERE sprint_id = 'sprint0801'", at('2026-11-25'));
  onSprintStatus('team06', 'sprint0801', 'active', 'done', at('2026-11-27', 18));
  run("UPDATE sprints SET status = 'done' WHERE id = 'sprint0801'");
  sprint('sprint0802', 'team06', 'Neu', 'active', '2026-11-30', '2026-12-11', at('2026-11-29'));
  task('task0870', 'team06', 87, 'Neu erledigt', { status: 'done', sprint: 'sprint0802', done: at('2026-12-02'), effort: 3 });
  task('task0880', 'team06', 88, 'Neu offen', { status: 'todo', sprint: 'sprint0802', effort: 2 });

  // Der Bericht über „Alt“ selbst: 6 von 6, Aufwand 18 von 18 (geplant waren 8)
  const old = createReport('team06', { kind: 'sprint', sprint: 'sprint0801', tz: 0 }, mia, bad, 'de', NOW);
  const oldDoc = reportDoc(old, readFacts(old), 'de', true);
  assert.deepEqual(kpi(oldDoc, 'Geplant'), ['Geplant', '4', '+2 dazu · −0 raus']);
  assert.match(kpi(oldDoc, 'Erledigt')[1] as string, /^6 von 6 \(100\s%\)$/);
  assert.deepEqual(kpi(oldDoc, 'Aufwand erledigt'), ['Aufwand erledigt', '18 von 18', 'geplant: 8'], 'nicht „18 von 8“');

  // Der Folgesprint nennt „Alt“ mit derselben Grundmenge: 6 von 6, nicht 6 von 4
  const next = createReport('team06', { kind: 'sprint', sprint: 'sprint0802', tz: 0 }, mia, bad, 'de', NOW);
  const f = readFacts(next) as SprintFacts;
  assert.deepEqual(f.prev, { name: 'Alt', planned: 4, done: 6, total: 6, effortDone: 18 });
  const doc = reportDoc(next, f, 'de', true);
  assert.match(kpi(doc, 'Erledigt')[1] as string, /^1 von 2 \(50\s%\)$/);
  assert.equal(kpi(doc, 'Erledigt')[2], 'voriger Sprint: 6 von 6');
  assert.deepEqual(kpi(doc, 'Aufwand erledigt'), ['Aufwand erledigt', '3 von 5', null], 'ohne Start-Schnappschuss keine Unterzeile');

  // Ältere Fakten ohne total und effortTotal: Unterzeile wie damals, Aufwand aus den vollständigen Listen
  const legacy = JSON.parse(old.facts);
  delete legacy.totals.effortTotal;
  const legacyDoc = reportDoc({ ...old, facts: JSON.stringify(legacy) }, legacy, 'de', true);
  assert.deepEqual(kpi(legacyDoc, 'Aufwand erledigt'), ['Aufwand erledigt', '18 von 18', 'geplant: 8']);
  const legacyNext = { ...f, prev: { name: 'Alt', planned: 4, done: 6, effortDone: 18 } };
  assert.equal(kpi(reportDoc(next, legacyNext, 'de', true), 'Erledigt')[2], 'voriger Sprint: 6 von 4');
});

test('Leerer Abschluss: kein Ende-Schnappschuss, der Bericht zeigt die später zugeordneten Aufgaben', async () => {
  // Nachgetragener Sprint: gleich als „abgeschlossen“ angelegt, Aufgaben kommen erst danach
  const ctx: ToolCtx = { teamId: 'team06', boardId: '', userId: null, actor: 'Build-Bot (API)', via: 'api', images: { count: 0, bytes: 0 }, lang: 'en' };
  const out = await runTool('save_sprint', { name: 'Nachgetragen', status: 'done', start_date: '2026-11-02', end_date: '2026-11-13' }, ctx);
  assert.equal(out.error, undefined, String(out.content));
  const id = (out.data as { id: string }).id;
  assert.deepEqual(sprintSnapshots(id), { start: null, end: null }, 'ohne Aufgaben kein Ende');
  task('task0890', 'team06', 89, 'Später zugeordnet 1', { status: 'done', sprint: id, done: at('2026-11-10'), effort: 1 });
  task('task0891', 'team06', 90, 'Später zugeordnet 2', { status: 'done', sprint: id, done: at('2026-11-11'), effort: 2 });
  const row = createReport('team06', { kind: 'sprint', sprint: id, tz: 0 }, mia, bad, 'en', NOW);
  const f = readFacts(row) as SprintFacts;
  assert.equal(f.endBasis, 'now');
  assert.deepEqual([f.totals.planned, f.totals.done, f.totals.open], [2, 2, 0]);
  const doc = reportDoc(row, f, 'en', true);
  assert.ok(doc.caveats.some((c) => c.startsWith('There is no record from the sprint\'s completion')), doc.caveats.join(' | '));
  assert.ok(doc.caveats.some((c) => c.startsWith('“Planned” is the sprint\'s assignment when this report was created')));

  // Ältere Daten mit einem leeren Ende-Schnappschuss zählen wie keiner – im Bericht und als voriger Sprint
  run("INSERT INTO sprint_snapshots (sprint_id, team_id, phase, tasks, at) VALUES (?, 'team06', 'end', '[]', ?)", id, at('2026-11-13', 18));
  assert.equal(sprintSnapshots(id).end?.tasks.length, 0);
  const again = readFacts(createReport('team06', { kind: 'sprint', sprint: id, tz: 0 }, mia, bad, 'en', NOW)) as SprintFacts;
  assert.deepEqual([again.endBasis, again.totals.done], ['now', 2]);
  sprint('sprint0803', 'team06', 'Danach', 'active', '2026-11-16', '2026-11-20', at('2026-11-14'));
  task('task0892', 'team06', 91, 'Danach offen', { status: 'todo', sprint: 'sprint0803' });
  const after = readFacts(createReport('team06', { kind: 'sprint', sprint: 'sprint0803', tz: 0 }, mia, bad, 'en', NOW)) as SprintFacts;
  assert.deepEqual(after.prev, { name: 'Nachgetragen', planned: 2, done: 2, total: 2, effortDone: 3 });

  // Abgeschlossen mit Aufgaben, wieder geöffnet, leer erneut abgeschlossen: das alte Ende fällt weg
  onSprintStatus('team06', 'sprint0803', 'active', 'done', 1000);
  assert.equal(sprintSnapshots('sprint0803').end?.tasks.length, 1);
  onSprintStatus('team06', 'sprint0803', 'done', 'active', 2000);
  run("UPDATE tasks SET sprint_id = NULL WHERE id = 'task0892'");
  onSprintStatus('team06', 'sprint0803', 'active', 'done', 3000);
  assert.equal(sprintSnapshots('sprint0803').end, null);
});

test('Voriger Sprint ohne Daten: nur einer, der vorher angelegt wurde', () => {
  team('team07', 'Ohne Daten', [['user01', 'owner']]);
  for (const [id, name, created] of [['sprint0901', 'Sprint 1', 1000], ['sprint0902', 'Sprint 2', 2000], ['sprint0903', 'Sprint 3', 3000]] as const) {
    sprint(id, 'team07', name, 'done', null, null, created);
    task(`task${id.slice(-4)}`, 'team07', Number(id.slice(-1)), `Aufgabe in ${name}`, { status: 'done', sprint: id, done: at('2026-11-20') });
  }
  assert.equal((sprintFacts('team07', 'sprint0902')).prev?.name, 'Sprint 1', 'nicht der neueste abgeschlossene');
  assert.equal((sprintFacts('team07', 'sprint0903')).prev?.name, 'Sprint 2');
  assert.equal((sprintFacts('team07', 'sprint0901')).prev, null);
  // Mit Daten zählen die Daten, auch wenn der Sprint später angelegt wurde (nachgetragen)
  sprint('sprint0904', 'team07', 'Nachgetragen', 'done', '2026-10-01', '2026-10-14', 4000);
  sprint('sprint0905', 'team07', 'Mit Daten', 'active', '2026-10-15', '2026-10-28', 5000);
  assert.equal((sprintFacts('team07', 'sprint0905')).prev?.name, 'Nachgetragen');
});

test('Hinweis „Geplant“: Stand beim Abschluss, wenn es nur den Ende-Schnappschuss gibt', () => {
  sprint('sprint0906', 'team06', 'Direkt fertig', 'planned', '2026-11-02', '2026-11-06', at('2026-11-01'));
  task('task0893', 'team06', 92, 'A', { status: 'done', sprint: 'sprint0906', done: at('2026-11-05') });
  task('task0894', 'team06', 93, 'B', { status: 'todo', sprint: 'sprint0906' });
  onSprintStatus('team06', 'sprint0906', 'planned', 'done', at('2026-11-06', 18));
  run("UPDATE sprints SET status = 'done' WHERE id = 'sprint0906'");
  task('task0895', 'team06', 94, 'Danach dazu', { status: 'todo', sprint: 'sprint0906' });
  const row = createReport('team06', { kind: 'sprint', sprint: 'sprint0906', tz: 0 }, mia, bad, 'de', NOW);
  const f = readFacts(row) as SprintFacts;
  assert.deepEqual([f.planBasis, f.endBasis, f.totals.planned], ['now', 'end', 2]);
  const doc = reportDoc(row, f, 'de', true);
  assert.ok(doc.caveats.includes('„Geplant“ ist der Stand beim Abschluss – vom Sprintstart gibt es keinen Schnappschuss. Verschiebungen während des Sprints sind nicht sichtbar.'), doc.caveats.join(' | '));
  assert.ok(!doc.caveats.some((c) => c.includes('beim Erstellen dieses Berichts')), 'nicht der Zeitpunkt des Erstellens');
  noRawKeys(JSON.stringify(reportDoc(row, f, 'tr', true)));
});

// ───────── 9–11: Woche und Projekt ─────────

test('Wochen-Fakten: Zeitraum, nächste Woche, Protokoll, Entscheidungen', () => {
  const w = facts<WeeklyFacts>('team01', { kind: 'weekly', week: 'current' });
  assert.deepEqual([w.from, w.to, w.complete], ['2026-11-30', '2026-12-06', false]);
  assert.deepEqual(w.done.map((t) => t.id), ['task01', 'task02']);
  assert.deepEqual(w.started.map((t) => t.id), ['task03'], 'angefangen und noch offen');
  assert.deepEqual(w.overdue.map((t) => t.id), ['task03']);
  assert.deepEqual(w.dueNext.map((t) => t.id), ['task04'], 'fällig 07.–13.12.');
  assert.equal(w.activity.notable.length, 12);
  assert.ok(w.activity.notable.every((n) => !n.text.includes('Elemente geändert')), 'ohne items.changed');
  assert.deepEqual(w.decisions.map((d) => d.name).sort(), ['Engine wählen', 'Pixel-Stil'], 'nach Datum oder Änderung in der Woche');
  assert.equal(w.decisions.find((d) => d.name === 'Engine wählen')?.board, 'Technik');
  assert.equal(w.aiChanges, 3);
  assert.deepEqual(w.sprint, { name: 'Sprint 3', done: 2, total: 4, endDate: '2026-12-14' });
  assert.deepEqual(w.milestone, { title: 'Release', date: '2026-12-20', dueByThen: 2, openByThen: 2 });
  assert.equal(w.guessed, 1);

  const row = createReport('team01', { kind: 'weekly', week: 'current', tz: 0 }, mia, bad, 'en', NOW);
  const doc = reportDoc(row, readFacts(row), 'en', true);
  assert.deepEqual(sectionIds(doc), ['overview', 'done', 'started', 'overdue', 'next', 'sprint', 'milestone', 'decisions', 'activity', 'aiChanges', 'people']);
  assert.ok(doc.caveats.includes('The week was not over yet when this report was created.'));
  assert.equal((section(doc, 'milestone')!.blocks[0] as { text: string }).text.startsWith('Release on '), true);
  assert.equal((section(doc, 'aiChanges')!.blocks[0] as { text: string }).text, '3 changes to items and tasks by AIs this week.');
  // Kacheln zählen nur Board-Änderungen, die Tabelle alle Einträge mit Bereich – beides steht so in der Beschriftung
  const activity = section(doc, 'activity')!.blocks;
  assert.deepEqual((activity[0] as { items: { label: string }[] }).items.slice(0, 2).map((k) => k.label), ['Board changes by people', 'Board changes by AIs']);
  noRawKeys(JSON.stringify(doc));
});

test('Alte Woche: keine KI-Änderungen mehr, Protokoll reicht nicht zurück', () => {
  const w = facts<WeeklyFacts>('team01', { kind: 'weekly', week: '2026-10-26' });
  assert.equal(w.aiChanges, null);
  assert.equal(w.complete, true);
  const row = createReport('team01', { kind: 'weekly', week: '2026-10-26', tz: 0 }, mia, bad, 'en', NOW);
  const doc = reportDoc(row, readFacts(row), 'en', true);
  assert.ok(doc.caveats.some((c) => c.startsWith('AI changes are only kept for 30 days')));
  assert.ok(doc.caveats.some((c) => c.startsWith('The activity log only goes back to')));
  assert.ok(!doc.caveats.some((c) => c.startsWith('The week was not over')));
  assert.equal((section(doc, 'done')!.blocks[0] as { text: string; tone?: string }).tone, 'muted', 'leerer Abschnitt bleibt mit Satz stehen');
});

test('Projekt-Fakten: Zählungen, Entscheidungen, Meilensteine, Bereiche', () => {
  const p = facts<ProjectFacts>('team01', { kind: 'project' });
  assert.equal(p.counts.boards, 1);
  assert.ok(p.counts.items >= 3);
  assert.deepEqual(p.decisions.open, [{ name: 'Engine wählen', board: 'Technik' }]);
  assert.deepEqual([p.decisions.openTotal, p.decisions.decided], [1, 1]);
  assert.deepEqual(p.milestones[0], { title: 'Release', kind: 'milestone', date: '2026-12-20', endDate: null, dueByThen: 2, openByThen: 2 });
  assert.equal(typeof p.boards[0].frames, 'number');
  assert.equal(p.boards[0].name, 'Technik');
  assert.deepEqual(p.sprints, [{ name: 'Sprint 3', goal: 'Erste spielbare Fassung', endDate: '2026-12-14', done: 2, total: 4 }]);
  assert.deepEqual(p.tasks.byStatus, { backlog: 1, todo: 2, doing: 1, review: 0, done: 4 });
  assert.equal(p.tasks.overdue, 1);
  assert.deepEqual(p.months.map((m) => m.period), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(p.months.slice(-2).map((m) => m.done), [2, 2]);

  const row = createReport('team01', { kind: 'project', tz: 0 }, mia, bad, 'en', NOW);
  assert.deepEqual([row.period_from, row.period_to], ['2026-12-05', '2026-12-05']);
  const doc = reportDoc(row, readFacts(row), 'en', true);
  assert.deepEqual(sectionIds(doc), ['overview', 'sprints', 'milestones', 'tasks', 'throughput', 'features', 'decisions', 'build', 'boards', 'trust', 'people']);
  assert.equal(doc.title, 'Project status 12/05/2026');
  noRawKeys(JSON.stringify(doc));

  // Feature-Status: Vorlagen-Namen in der Sprache des Lesers, eigene Namen unverändert
  const withFeatures = {
    ...readFacts(row),
    features: [
      { name: 'Demo', state: 'in progress', done: 1, tasks: 2, effort: 3, doneAt: null },
      { name: 'Eigenes', state: 'Warten auf Kunde', done: 0, tasks: 0, effort: 0, doneAt: null },
    ],
    featuresTotal: 2,
  } as ReportFacts;
  for (const [lang, wip] of [['de', 'in Arbeit'], ['tr', 'devam ediyor'], ['en', 'in progress']] as const) {
    const table = section(reportDoc(row, withFeatures, lang, true), 'features')!.blocks.find((b) => b.type === 'table') as { rows: { cells: string[] }[] };
    assert.deepEqual(table.rows.map((r) => r.cells[1]), [wip, 'Warten auf Kunde'], lang);
  }
  // Feature ohne Namen: der englische Ersatzname erscheint in der Sprache des Lesers
  const unnamed = { ...withFeatures, features: [{ name: 'Feature', state: null, done: 0, tasks: 1, effort: 0, doneAt: null }], featuresTotal: 1 } as ReportFacts;
  const featureCell = (lang: string) => (section(reportDoc(row, unnamed, lang, true), 'features')!.blocks[0] as { rows: { cells: string[] }[] }).rows[0].cells[0];
  assert.deepEqual([featureCell('tr'), featureCell('de'), featureCell('en')], ['Özellik', 'Feature', 'Feature']);
});

test('Projektstand: Bausteine mit Kennung, Vorlagen-Arten in der Sprache des Lesers', () => {
  team('team08', 'Bausteine', [['user01', 'owner']]);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board08', 'team08', 'Karte', 1, 1)");
  const put = (id: string, data: Record<string, unknown>) =>
    run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES ('board08', ?, 'shape', 0, 0, 200, 150, 0, ?, 1, 1)", id, JSON.stringify(data));
  put('item0801', { text: 'Anmeldung', role: 'module' });
  put('item0802', { text: 'Speicher', role: 'module' });
  put('item0803', { text: 'POST /login', role: 'api' });
  const row = createReport('team08', { kind: 'project', tz: 0 }, mia, bad, 'en', NOW);
  const f = readFacts(row) as ProjectFacts;
  assert.deepEqual(f.build, [{ id: 'module', kind: 'Module', total: 2 }, { id: 'api', kind: 'Interface', total: 1 }], 'Fakten bleiben englisch, mit Kennung');
  const cells = (facts: ProjectFacts, lang: string) =>
    (section(reportDoc(row, facts, lang, true), 'build')!.blocks[0] as { rows: { cells: string[] }[] }).rows.map((r) => r.cells[0]);
  assert.deepEqual(cells(f, 'de'), ['Modul', 'Schnittstelle']);
  assert.deepEqual(cells(f, 'tr'), ['Modül', 'Arayüz']);
  assert.deepEqual(cells(f, 'en'), ['Module', 'Interface']);
  // Ältere Fakten ohne Kennung (über den englischen Namen), eigene Namen des Teams und je Vorlage andere Namen
  const mixed = {
    ...f,
    build: [{ kind: 'Module', total: 1 }, { id: 'module', kind: 'Spielsystem', total: 3 }, { id: 'goal', kind: 'Goal', total: 1 }, { kind: 'Eigene Art', total: 2 }],
  } as ProjectFacts;
  assert.deepEqual(cells(mixed, 'de'), ['Modul', 'Spielsystem', 'Ziel', 'Eigene Art']);
  assert.deepEqual(cells(mixed, 'tr'), ['Modül', 'Spielsystem', 'Hedef', 'Eigene Art']);
});

// ───────── 12–14: eingefroren, Sprache, Personen ─────────

test('Eingefroren: spätere Änderungen ändern den Bericht nicht', () => {
  const row = createReport('team01', { kind: 'sprint', tz: 0 }, mia, bad, 'en', NOW);
  const before = JSON.stringify(reportDoc(row, readFacts(row), 'en', true));
  run("UPDATE tasks SET status = 'done', done_at = ? WHERE id = 'task04'", NOW);
  run("UPDATE sprints SET name = 'Sprint Drei' WHERE id = 'sprint0003'");
  try {
    const again = reportRow('team01', row.id)!;
    const doc = reportDoc(again, readFacts(again), 'en', true);
    assert.equal(JSON.stringify(doc), before);
    assert.equal(doc.title, 'Sprint report: Sprint 3');
    assert.equal(reportTitle(again, 'en'), 'Sprint report: Sprint 3');
  } finally {
    run("UPDATE tasks SET status = 'todo', done_at = NULL WHERE id = 'task04'");
    run("UPDATE sprints SET name = 'Sprint 3' WHERE id = 'sprint0003'");
  }
});

test('Sprache: derselbe Bericht auf en, de und tr', () => {
  const row = createReport('team01', { kind: 'sprint', tz: 0 }, mia, bad, 'en', NOW);
  const f = readFacts(row);
  const en = reportDoc(row, f, 'en', true);
  const de = reportDoc(row, f, 'de', true);
  const trk = reportDoc(row, f, 'tr', true);
  assert.deepEqual(sectionIds(de), sectionIds(en));
  assert.notEqual(section(de, 'done')!.title, section(en, 'done')!.title);
  assert.equal(section(de, 'done')!.title, 'Erledigt (2)');
  assert.equal(section(trk, 'done')!.title, 'Tamamlanan (2)');
  const cells = (d: ReportDoc) => (section(d, 'done')!.blocks[0] as { rows: { cells: string[] }[] }).rows.map((r) => [r.cells[0], r.cells[3]]);
  assert.deepEqual(cells(de), cells(en), 'gleiche Zahlen');
  assert.equal(de.title, 'Sprint-Bericht: Sprint 3');
  assert.equal(trk.title, 'Sprint raporu: Sprint 3');
  assert.ok(de.caveats.includes('1 Erledigt-Datum ist geschätzt (~).'));
  assert.ok(trk.caveats.includes('1 tamamlanma tarihi tahminidir (~).'));
  assert.equal(renderText('de', titleText(row)), 'Sprint-Bericht: Sprint 3');
  const weekly = { kind: 'weekly' as const, subject: null, period_from: '2026-11-30', period_to: '2026-12-06' };
  assert.equal(renderText('de', titleText(weekly)), 'Wochenstatus 30.11.–06.12.2026');
  assert.match(renderText('tr', titleText(weekly)), /^Haftalık durum /);
  for (const d of [en, de, trk]) noRawKeys(JSON.stringify(d));
  // Die Kurzform in tr wählt die Mehrzahl nicht falsch – beide Formen sind vorhanden
  assert.equal(reportDoc(row, f, 'tr', true).caveats.length, en.caveats.length);
});

test('Personen-Schalter: beim Erstellen und beim Anzeigen', async () => {
  run("UPDATE teams SET stats_per_person = 0 WHERE id = 'team01'");
  try {
    const off = createReport('team01', { kind: 'sprint', tz: 0 }, mia, bad, 'en', NOW);
    assert.equal((readFacts(off) as SprintFacts).people, null);
    assert.ok(!sectionIds(reportDoc(off, readFacts(off), 'en', true)).includes('people'));
  } finally {
    run("UPDATE teams SET stats_per_person = 1 WHERE id = 'team01'");
  }
  const on = createReport('team01', { kind: 'weekly', week: 'current', tz: 0 }, mia, bad, 'en', NOW);
  const people = (readFacts(on) as WeeklyFacts).people!;
  assert.deepEqual(people.map((p) => [p.name, p.done, p.open]), [['Ben', 1, 1], ['Mia', 1, 0], [null, 0, 3]]);
  run("UPDATE teams SET stats_per_person = 0 WHERE id = 'team01'");
  try {
    assert.equal(statsPerPerson('team01'), false);
    assert.ok(!sectionIds(reportDoc(on, readFacts(on), 'en', statsPerPerson('team01'))).includes('people'), 'Schalter aus: auch alte Berichte ohne Personen');
    // … und auch nicht in den Rohdaten, die KIs als JSON lesen (get_report über MCP und App-Chat)
    assert.equal((factsFor(on, false) as WeeklyFacts).people, null);
    assert.ok((factsFor(on, true) as WeeklyFacts).people?.length, 'Schalter an: Rohdaten unverändert');
    const ctx: ToolCtx = { teamId: 'team01', boardId: '', userId: 'user01', actor: 'Claude (Mia)', via: 'claude', images: { count: 0, bytes: 0 }, lang: 'en' };
    const json = await runTool('get_report', { id: on.id, format: 'json' }, ctx);
    assert.equal(json.error, undefined, String(json.content));
    assert.equal(JSON.parse(String(json.content)).people, null);
    assert.equal((json.data as { facts: WeeklyFacts }).facts.people, null);
    assert.doesNotMatch(String(json.content), /"name":"(Ben|Mia)","done"/, 'keine Zeilen je Person im Text');
    const md = await runTool('get_report', { id: on.id }, ctx);
    assert.doesNotMatch(String(md.content), /## By person/);
  } finally {
    run("UPDATE teams SET stats_per_person = 1 WHERE id = 'team01'");
  }
});

// ───────── 15–17: Dateien ─────────

test('Markdown: maskierte Nutzertexte, Fazit als Zitat, Hinweise', () => {
  const row = createReport('team01', { kind: 'sprint', tz: 0, note: 'Fertig <b>bald</b>\nZweite **Zeile**' }, mia, bad, 'en', NOW);
  const md = reportMarkdown(reportDoc(row, readFacts(row), 'en', true), 'Studio', 'en');
  assert.ok(md.includes('a\\|b \\<script\\> zweite Zeile'), 'Steuerzeichen maskiert, Umbruch wird Leerzeichen');
  for (const line of md.split('\n').filter((l) => l.startsWith('| ') && l.includes('script'))) {
    assert.equal(line.split(/(?<!\\)\|/).length - 2, 6, 'die Zeile hat genau sechs Zellen');
  }
  assert.ok(md.includes('> **Conclusion** (Mia, '));
  assert.ok(md.includes('> Fertig &lt;b>bald&lt;/b>'));
  assert.ok(md.includes('> Zweite **Zeile**'), 'das Fazit bleibt Markdown');
  assert.ok(md.includes('**Good to know**\n- '));
  assert.ok(md.startsWith('# Sprint report: Sprint 3\n'));
  assert.ok(md.includes('## Done (2)\n| # | Task | Assignee | Effort | Done on | By |\n|---:|---|---|---:|---|---|\n'));
  assert.ok(md.includes('## Burndown\n| Day | Open | Ideal |'));
  assert.ok(md.trimEnd().endsWith(`Created with Incuzio · ${reportDoc(row, readFacts(row), 'en', true).asOf}`));
  assert.ok(!md.includes('\r'));
  assert.notEqual(md.charCodeAt(0), 0xfeff);
  noRawKeys(md);
});

test('Kurze Daten mit den Trennzeichen des vollen Datums: Zeiträume in tr, de, en und en-GB', async () => {
  const { fmtShortDate } = await import('../server/i18n.ts');
  const weekly = (from: string, to: string) => ({ kind: 'weekly' as const, subject: null, period_from: from, period_to: to });
  const titles = (from: string, to: string) => ['tr', 'de', 'en', 'en-GB'].map((l) => renderText(l, titleText(weekly(from, to))));
  assert.deepEqual(titles('2026-11-30', '2026-12-06'), [
    'Haftalık durum 30.11–06.12.2026', 'Wochenstatus 30.11.–06.12.2026', 'Weekly status 11/30–12/06/2026', 'Weekly status 30/11–06/12/2026',
  ], 'tr ohne den Punkt nach dem Monat, en-GB mit Schrägstrich statt Punkt');
  assert.deepEqual(titles('2026-12-28', '2027-01-03'), [
    'Haftalık durum 28.12.2026–03.01.2027', 'Wochenstatus 28.12.2026–03.01.2027', 'Weekly status 12/28/2026–01/03/2027', 'Weekly status 28/12/2026–03/01/2027',
  ], 'über den Jahreswechsel: beide Tage mit Jahr');
  const short = (l: string) => fmtShortDate(l, '2026-12-08T00:00:00Z', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  assert.deepEqual(['tr', 'de', 'en', 'en-GB'].map(short), ['08.12', '08.12.', '12/08', '08/12']);
});

test('Markdown: Zahlen der Verlaufstabelle im Format der Sprache', () => {
  const row = createReport('team01', { kind: 'sprint', tz: 0 }, mia, bad, 'de', NOW);
  const de = reportMarkdown(reportDoc(row, readFacts(row), 'de', true), 'Studio', 'de');
  const table = de.slice(de.indexOf('## Verlauf'), de.indexOf('## Erledigt'));
  // Ideallinie über 13 Tage: 4 · (1 − 1/13) = 3,7
  assert.ok(table.includes('| 02.12. | 3 | 3,7 |'), table);
  assert.doesNotMatch(table, /\d\.\d \|/, 'kein Dezimalpunkt');
  const en = reportMarkdown(reportDoc(row, readFacts(row), 'en', true), 'Studio', 'en');
  assert.ok(en.includes('| 12/02 | 3 | 3.7 |'));
});

test('PDF: beginnt mit %PDF-, mehrere Seiten bei 300 Aufgaben, schnell (Ziel unter 1 s)', async (t) => {
  sprint('sprint0401', 'team04', 'Großer Sprint', 'active', '2026-11-02', '2026-12-31', at('2026-11-01'));
  for (let i = 1; i <= 301; i++) {
    task(`task4${String(i).padStart(4, '0')}`, 'team04', i, `Aufgabe Nummer ${i} mit Umlauten äöü und Türkisch ğ ş ı İ`, {
      status: i % 3 ? 'todo' : 'doing', sprint: 'sprint0401', who: i % 2 ? 'user01' : null, effort: (i % 5) + 1, due: i % 7 ? null : '2026-12-01',
    });
  }
  const row = createReport('team04', { kind: 'sprint', tz: 0 }, mia, bad, 'de', NOW);
  const f = readFacts(row) as SprintFacts;
  assert.equal(f.open.length, 300);
  assert.equal(f.cut.open, 1);
  const doc = reportDoc(row, f, 'de', true);
  const open = section(doc, 'open')!.blocks[0];
  assert.ok(open.type === 'table' && open.more === '… und 1 weitere');
  assert.ok(doc.caveats.includes('Lange Listen enden nach 300 Einträgen.'));

  // Erster Aufruf lädt die Schriften – gemessen wird der zweite
  const small = createReport('team01', { kind: 'sprint', tz: 0 }, mia, bad, 'en', NOW);
  const first = await reportPdf(reportDoc(small, readFacts(small), 'en', true), 'Studio', 'en');
  assert.equal(first.subarray(0, 5).toString('latin1'), '%PDF-');
  // Das Beste aus 3 Läufen (wie die Zeitmessung der Berichte unten): `npm test` lässt die Dateien parallel laufen, ein
  // einzelner Lauf schwankt dann mit der Last des Rechners. Ziel sind < 1 s (so steht es in der Diagnose); als Fehler gilt erst,
  // was auch unter Last klar zu langsam ist. Mit STRICT_TIMING=1 gilt die Grenze von 1 s.
  let best = Infinity;
  let pdf: Buffer = Buffer.alloc(0);
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    pdf = await reportPdf(doc, 'Viel', 'de');
    best = Math.min(best, performance.now() - t0);
  }
  t.diagnostic(`PDF mit 300 Aufgaben: ${Math.round(best)} ms (das Beste aus 3, Ziel < 1000 ms)`);
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  const pages = pdf.toString('latin1').match(/\/Type \/Page[^s]/g)?.length ?? 0;
  assert.ok(pages > 1, `mehr als eine Seite (${pages})`);
  assert.ok(best < (process.env.STRICT_TIMING ? 1000 : 3000), `PDF in ${Math.round(best)} ms`);
});

test('PDF: die Aufgaben-Spalte behält mindestens 35 % der Breite, auch bei langen Namen', () => {
  const W = 595.28 - 2 * 42;
  const columns = [
    { label: '#', align: 'right' as const }, { label: 'Aufgabe', grow: true }, { label: 'Zuständig' },
    { label: 'Aufwand', align: 'right' as const }, { label: 'Erledigt am' }, { label: 'Durch' },
  ];
  const long = { cells: ['12', 'Spielstand speichern und beim nächsten Start wieder laden', 'Maximiliane Mustermann-Schmidt', '8', '~02.12.2026', 'Claude (Maximiliane Mustermann-Schmidt)'] };
  const squeezed = columnWidths({ columns, rows: [long] }, W);
  assert.equal(squeezed.growAt, 1);
  assert.ok(squeezed.widths[1] >= W * 0.35, `Aufgabe ${squeezed.widths[1].toFixed(0)} pt von ${W.toFixed(0)}`);
  assert.ok(Math.abs(squeezed.widths.reduce((a, w) => a + w, 0) - W) < 0.01, 'zusammen genau die Seitenbreite');
  assert.ok(squeezed.widths.every((w) => w > 0));
  // Kurze Inhalte: nichts schrumpft, die Aufgabe bekommt den ganzen Rest
  const short = columnWidths({ columns, rows: [{ cells: ['1', 'Menü', 'Mia', '2', '02.12.2026', 'Mia'] }] }, W);
  assert.ok(short.widths[1] > W * 0.5);
  assert.ok(short.widths[1] > squeezed.widths[1], 'kurze Nachbarn lassen der Aufgabe mehr Platz');
});

test('PDF-Diagramm: glatte Gitterlinien knapp über dem Spitzenwert', () => {
  const top3 = (n: number) => 3 * axisStep(n);
  // 162 Aufgaben: 60/120/180 statt 100/200/300 – sonst bliebe fast die halbe Höhe leer
  assert.equal(axisStep(162), 60);
  assert.deepEqual([0, 1, 3, 4, 7, 10, 16, 20, 25, 30, 31, 45, 60, 100, 162, 300, 301, 1000].map(top3), [3, 3, 3, 6, 9, 12, 18, 24, 30, 30, 45, 45, 60, 120, 180, 300, 450, 1200]);
  for (let n = 1; n <= 5000; n++) {
    const step = axisStep(n);
    assert.ok(Number.isInteger(step) && step >= 1, `ganze Schritte (${n} → ${step})`);
    assert.ok(3 * step >= n, `oberste Linie über dem Spitzenwert (${n} → ${3 * step})`);
    assert.ok(n < 4 || 3 * step <= n * 1.6, `höchstens 60 % Luft (${n} → ${3 * step})`);
  }
});

test('Dateiname und Kopfzeilen der Datei', async () => {
  const name = reportFileName('a/b:c*?', NOW, 0, 'pdf');
  assert.doesNotMatch(name, /[<>:"/\\|?*\u0000-\u001f]/);
  assert.equal(name, 'a-b c – 2026-12-05.pdf');
  // Automatische Titel in en und tr enthalten Schrägstriche als Datums-Trenner – sie werden Bindestriche, nicht Lücken
  assert.equal(reportFileName('Weekly status 12/07–12/13/2026', NOW, 0, 'md'), 'Weekly status 12-07–12-13-2026 – 2026-12-05.md');
  assert.equal(reportFileName('Project status 08\\12\\2026', NOW, 0, 'pdf'), 'Project status 08-12-2026 – 2026-12-05.pdf');
  assert.ok(reportFileName('x'.repeat(300), NOW, 0, 'md').length <= 100);
  assert.equal(reportFileName('Bericht', at('2026-12-05', 23, 30), -60, 'md'), 'Bericht – 2026-12-06.md', 'Ortstag');

  const row = createReport('team01', { kind: 'weekly', week: 'current', tz: 0, title: 'Woche „Ölquelle“ / Ende' }, mia, bad, 'de', NOW);
  const headers: Record<string, string> = {};
  let body: Buffer | null = null;
  const res = { setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; }, end: (b: Buffer) => { body = b; } };
  await sendReportFile(res as never, row, 'md', 'de', 'Studio');
  assert.match(headers['content-disposition'], /^attachment; filename="bericht\.md"; filename\*=UTF-8''/);
  assert.match(headers['content-disposition'], /^[\x20-\x7e]+$/, 'nur ASCII im Kopf');
  assert.equal(decodeURIComponent(headers['content-disposition'].split("UTF-8''")[1]), 'Woche „Ölquelle“ - Ende – 2026-12-05.md');
  assert.equal(headers['content-type'], 'text/markdown; charset=utf-8');
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(headers['x-report-kind'], 'weekly');
  assert.ok(body && (body as Buffer).toString('utf8').startsWith('# Woche „Ölquelle“ / Ende\nWochenstatus · Team „Studio“ · 30.11.–06.12.2026'));

  await sendReportFile(res as never, row, 'pdf', 'tr', 'Studio');
  assert.match(headers['content-disposition'], /^attachment; filename="rapor\.pdf"/);
  assert.equal(headers['content-type'], 'application/pdf');
  assert.equal((body as unknown as Buffer).subarray(0, 5).toString('latin1'), '%PDF-');
});

// ───────── 18 und 23: Grenzen, unbekannte Version ─────────

test('Grenzen: Titel, Fazit, Anzahl, Art', () => {
  assert.throws(() => createReport('team01', { kind: 'project', title: 'x'.repeat(121) }, mia, bad, 'en', NOW), /at most 120 characters/);
  assert.throws(() => createReport('team01', { kind: 'project', note: 'x'.repeat(4001) }, mia, bad, 'en', NOW), /at most 4000 characters/);
  assert.throws(() => createReport('team01', { kind: 'halb' }, mia, bad, 'en', NOW), /Choose the kind of report: sprint, weekly, project/);
  assert.throws(() => createReport('team01', {}, mia, bad, 'de', NOW), /Wähle die Art des Berichts/);
  const ok = createReport('team01', { kind: 'project', title: 'x'.repeat(120), note: 'y'.repeat(4000) }, mia, bad, 'en', NOW);
  assert.deepEqual([ok.title?.length, ok.note.length, ok.note_by, ok.note_at], [120, 4000, 'Mia', NOW]);

  const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM reports WHERE team_id = 'team02'")!.n;
  for (let i = n; i < 500; i++) {
    run("INSERT INTO reports (id, team_id, kind, facts, actor, created_at, updated_at) VALUES (?, 'team02', 'project', '{}', 'Eve', ?, ?)", `fill${String(i).padStart(4, '0')}`, i, i);
  }
  assert.throws(() => createReport('team02', { kind: 'project' }, mia, bad, 'en', NOW), /already has 500 reports/);
  run("DELETE FROM reports WHERE team_id = 'team02' AND id LIKE 'fill%'");

  // Ändern: Titel leer = automatisch, Fazit leer = entfernt
  const row = createReport('team01', { kind: 'project', title: 'Eigener Titel' }, mia, bad, 'en', NOW);
  assert.throws(() => updateReport(row, {}, mia, bad, 'en', NOW), /new title or a conclusion/);
  const renamed = updateReport(row, { title: '' }, mia, bad, 'en', NOW + 1);
  assert.equal(renamed.title, null);
  assert.equal(reportTitle(renamed, 'en'), 'Project status 12/05/2026');
  const noted = updateReport(renamed, { note: 'Läuft.' }, { ...mia, actor: 'Claude (Mia)' }, bad, 'en', NOW + 2);
  assert.deepEqual([noted.note, noted.note_by, noted.note_at], ['Läuft.', 'Claude (Mia)', NOW + 2]);
  const cleared = updateReport(noted, { note: '' }, mia, bad, 'en', NOW + 3);
  assert.deepEqual([cleared.note, cleared.note_by, cleared.note_at], ['', null, null]);
  assert.equal(all<{ kind: string }>("SELECT kind FROM activity WHERE team_id = 'team01' AND kind = 'report.noted'").length, 1, 'nur das erste Fazit kommt ins Protokoll');

  // Liste: neueste zuerst, ohne Fakten, mit Weiterblättern
  const page1 = listReports('team01', { limit: 2 });
  assert.equal(page1.rows.length, 2);
  assert.equal(page1.more, true);
  assert.equal(page1.rows[0].facts, '');
  const page2 = listReports('team01', { limit: 2, before: page1.rows[1].created_at });
  assert.ok(page2.rows.every((r) => r.created_at < page1.rows[1].created_at));
  assert.ok(listReports('team01', { kind: 'weekly' }).rows.every((r) => r.kind === 'weekly'));
  assert.equal(reportRow('team02', row.id), null, 'Bericht eines anderen Teams');
  assert.equal(reportRow('team01', '../x'), null);
});

test('Unbekannte Version und kaputte Fakten: Hinweis statt Absturz', () => {
  const base = reportRow('team01', listReports('team01', { kind: 'project' }).rows[0].id)! as ReportRow;
  for (const facts of ['{"v":99,"kind":"sprint"}', '{"v":99}', '{kaputt', '"text"', '{"v":1,"kind":"sprint"}']) {
    const row = { ...base, facts };
    const doc = reportDoc(row, readFacts(row), 'de', true);
    assert.equal(doc.sections.length, 0, facts);
    assert.deepEqual(doc.caveats, ['Dieser Bericht stammt aus einer neueren Version von Incuzio und kann hier nicht angezeigt werden.'], facts);
    assert.equal(doc.title, base.title ?? reportTitle(base, 'de'));
    assert.ok(reportMarkdown(doc, 'Studio', 'de').startsWith('# '));
  }
  // Teilweise kaputt: fehlende Listen lassen nur ihren Abschnitt weg
  const good = JSON.parse(reportRow('team01', listReports('team01', { kind: 'weekly' }).rows[0].id)!.facts);
  delete good.done;
  delete good.activity;
  const partial = reportDoc({ ...base, kind: 'weekly', facts: JSON.stringify(good) }, readFacts({ facts: JSON.stringify(good) }), 'en', true);
  assert.ok(!sectionIds(partial).includes('done'));
  assert.ok(!sectionIds(partial).includes('activity'));
  assert.ok(sectionIds(partial).includes('overview'));
});

test('Protokoll: erstellt, mit übersetzbarem Titel', () => {
  const row = createReport('team01', { kind: 'sprint', tz: 0 }, { ...mia, lang: 'de' }, bad, 'de', NOW);
  const a = get<{ category: string; kind: string; text: string; meta: string }>("SELECT category, kind, text, meta FROM activity WHERE kind = 'report.created' ORDER BY id DESC LIMIT 1")!;
  const meta = JSON.parse(a.meta);
  assert.equal(a.category, 'tasks');
  assert.equal(meta.i18n.key, 'server-content:activity.reportCreated');
  assert.deepEqual(meta.i18n.params.title, { key: 'server-content:activity.reportTitle.sprint', params: { name: 'Sprint 3' } });
  assert.equal(meta.path, `/t/team01/reports/${row.id}`);
  assert.equal(a.text, 'hat den Bericht „Sprint-Bericht: Sprint 3“ erstellt', 'gespeichert in der Sprache der handelnden Person');
});

// ───────── 19–22: Rechte, Werkzeuge, Protokoll, MCP ─────────

/** Ein Aufruf wie über die API mit einem Team-Schlüssel; persönliche Verbindungen setzen userId, der App-Chat via 'claude'. */
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx =>
  ({ teamId: 'team01', boardId: '', userId: null, actor: 'Build-Bot (API)', via: 'api', images: { count: 0, bytes: 0 }, lang: 'en', ...o });
const asMia = { userId: 'user01', actor: 'Claude (Mia)' };
const asBen = { userId: 'user02', actor: 'Claude (Ben)' };
const textOf = (out: { content: unknown }) => String(out.content);
const idOf = (out: { data?: unknown }) => (out.data as { report: { id: string } }).report.id;
const lastActivity = (kind: string) => {
  const a = get<{ actor: string; category: string; text: string; meta: string }>(
    'SELECT actor, category, text, meta FROM activity WHERE kind = ? ORDER BY id DESC LIMIT 1', kind,
  )!;
  return { ...a, meta: JSON.parse(a.meta) };
};

test('Rechte: mayDeleteReport', () => {
  assert.equal(mayDeleteReport({ created_by: 'user02' }, 'user02', 'member'), true, 'member, eigener Bericht');
  assert.equal(mayDeleteReport({ created_by: 'user01' }, 'user02', 'member'), false, 'member, fremder Bericht');
  assert.equal(mayDeleteReport({ created_by: 'user01' }, 'user02', 'admin'), true, 'admin, fremder Bericht');
  assert.equal(mayDeleteReport({ created_by: 'user02' }, 'user01', 'owner'), true, 'owner, fremder Bericht');
  assert.equal(mayDeleteReport({ created_by: 'user02' }, 'user02', null), false, 'nicht (mehr) im Team');
  // Erstellt über einen Team-Schlüssel: gehört niemandem – nur admin und owner
  assert.equal(mayDeleteReport({ created_by: null }, 'user02', 'member'), false);
  assert.equal(mayDeleteReport({ created_by: null }, 'user02', 'admin'), true);
  assert.equal(mayDeleteReport({ created_by: null }, 'user01', 'owner'), true);
});

test('Werkzeuge: erstellen, Fazit, Liste, lesen, löschen mit Rechten, Ratenbremse', async () => {
  // Team-Schlüssel über die API
  const api = await runTool('create_report', { kind: 'sprint' }, ctxOf());
  assert.equal(api.error, undefined, textOf(api));
  const apiId = idOf(api);
  assert.ok(textOf(api).startsWith(`Saved as report ${apiId}`));
  assert.match(textOf(api), /Add your conclusion with update_report\.\n\n# Sprint report: Sprint 3\n/);
  assert.equal(api.summary, 'Created the report “Sprint report: Sprint 3”');
  const apiRow = reportRow('team01', apiId)!;
  assert.deepEqual([apiRow.via, apiRow.created_by, apiRow.actor, apiRow.kind], ['api', null, 'Build-Bot (API)', 'sprint']);
  assert.equal((api.data as { doc: ReportDoc }).doc.title, 'Sprint report: Sprint 3');

  // Claude im App-Chat: darf erstellen, zählt als die Person
  const chat = await runTool('create_report', { kind: 'weekly', language: 'de' }, ctxOf({ ...asMia, via: 'claude', lang: 'de' }));
  assert.equal(chat.error, undefined, textOf(chat));
  const chatRow = reportRow('team01', idOf(chat))!;
  assert.deepEqual([chatRow.via, chatRow.created_by, chatRow.actor], ['chat', 'user01', 'Claude (Mia)']);
  assert.match(textOf(chat), /\n# Wochenstatus /, 'Text in der gewünschten Sprache');
  assert.match(chat.summary, /^Bericht „Wochenstatus .+“ erstellt$/, 'Kurzmeldung in der Sprache der Person');
  assert.match(textOf(await runTool('create_report', { kind: 'sprint', sprint: 'sprint0099' }, ctxOf())), /^This sprint doesn't exist in this team\.$/);

  // Fazit: genau ein Protokolleintrag, auch wenn es danach noch einmal geändert wird
  const notedBefore = all("SELECT id FROM activity WHERE kind = 'report.noted'").length;
  const upd = await runTool('update_report', { id: apiId, note: 'Läuft nach Plan.' }, ctxOf());
  assert.equal(upd.error, undefined, textOf(upd));
  assert.ok(textOf(upd).startsWith(`Updated report ${apiId}`));
  assert.deepEqual([reportRow('team01', apiId)!.note, reportRow('team01', apiId)!.note_by], ['Läuft nach Plan.', 'Build-Bot (API)']);
  await runTool('update_report', { id: apiId, note: 'Doch etwas später.' }, ctxOf());
  assert.equal(reportRow('team01', apiId)!.note, 'Doch etwas später.');
  assert.equal(all("SELECT id FROM activity WHERE kind = 'report.noted'").length, notedBefore + 1);
  assert.match(textOf(await runTool('update_report', { id: apiId }, ctxOf())), /new title or a conclusion/);
  assert.match(textOf(await runTool('update_report', { id: 'gibtesnicht', note: 'x' }, ctxOf())), /^The report “gibtesnicht” does not exist\. list_reports lists the reports\.$/);

  // Liste: eine Zeile je Bericht, Filter nach Art, Weiterblättern
  const list = await runTool('list_reports', {}, ctxOf());
  assert.match(textOf(list), new RegExp(`^\\[${apiId}\\] \\d{4}-\\d{2}-\\d{2} · sprint · “Sprint report: Sprint 3” · 2026-12-01 – 2026-12-14 · by Build-Bot \\(API\\) · has a conclusion$`, 'm'));
  assert.equal(list.summary, `Listed ${(list.data as { reports: unknown[] }).reports.length} reports`);
  const weekly = await runTool('list_reports', { kind: 'weekly' }, ctxOf());
  assert.ok((weekly.data as { reports: { kind: string }[] }).reports.every((r) => r.kind === 'weekly'));
  assert.ok(textOf(weekly).includes(chatRow.id) && !textOf(weekly).includes(apiId));
  assert.match(textOf(await runTool('list_reports', { limit: 1 }, ctxOf())), /\nMore: before=\d+$/);
  team('team05', 'Neu', [['user03', 'owner']]);
  assert.equal(textOf(await runTool('list_reports', {}, ctxOf({ teamId: 'team05' }))), 'There are no reports yet. create_report creates one.');
  assert.equal(textOf(await runTool('list_reports', { kind: 'project' }, ctxOf({ teamId: 'team05' }))), 'No matching reports.');
  assert.equal((await runTool('list_reports', { limit: 'viele' }, ctxOf())).error, true, 'Eingabe wird geprüft');

  // Lesen: Markdown in der gewünschten Sprache, Fakten als JSON – nur im eigenen Team
  const md = await runTool('get_report', { id: apiId, language: 'de' }, ctxOf());
  assert.ok(textOf(md).startsWith('# Sprint-Bericht: Sprint 3\n'), textOf(md).slice(0, 80));
  assert.match(textOf(md), /> Doch etwas später\./, 'Fazit als Zitat');
  const json = await runTool('get_report', { id: apiId, format: 'json' }, ctxOf());
  const f = JSON.parse(textOf(json)) as SprintFacts;
  assert.deepEqual([f.v, f.kind, f.sprint.name], [1, 'sprint', 'Sprint 3']);
  assert.deepEqual((json.data as { facts: unknown }).facts, f);
  assert.equal(json.summary, 'Read the report “Sprint report: Sprint 3”');
  assert.match(textOf(await runTool('get_report', { id: apiId }, ctxOf({ teamId: 'team02' }))), /does not exist/, 'fremdes Team');

  // Löschen: im App-Chat gibt es das Werkzeug nicht
  const viaChat = await runTool('delete_reports', { ids: [apiId] }, ctxOf({ ...asMia, via: 'claude' }));
  assert.deepEqual([viaChat.error, viaChat.content], [true, 'The tool “delete_reports” does not exist.']);
  assert.ok(reportRow('team01', apiId));

  // Persönliche Verbindung (MCP qba_): nur, was die Person auch in der App darf
  const benForeign = await runTool('delete_reports', { ids: [chatRow.id] }, ctxOf(asBen));
  assert.equal(benForeign.error, true);
  assert.match(textOf(benForeign), /^Only whoever created the report or an admin may delete “Weekly status .+”\.$/);
  assert.ok(reportRow('team01', chatRow.id), 'Bericht von Mia bleibt');
  assert.equal((await runTool('delete_reports', { ids: [apiId] }, ctxOf(asBen))).error, true, 'Bericht eines Team-Schlüssels gehört Ben nicht');
  const benOwn = idOf(await runTool('create_report', { kind: 'project' }, ctxOf({ ...asBen, via: 'claude' })));
  assert.equal(reportRow('team01', benOwn)!.created_by, 'user02');
  const benDel = await runTool('delete_reports', { ids: [benOwn] }, ctxOf(asBen));
  assert.equal(benDel.error, undefined, textOf(benDel));
  assert.equal(reportRow('team01', benOwn), null, 'eigener Bericht – Ben darf');
  const miaOwnConn = await runTool('delete_reports', { ids: [chatRow.id] }, ctxOf(asMia));
  assert.equal(miaOwnConn.error, undefined, 'owner darf alles');
  assert.equal(reportRow('team01', chatRow.id), null);

  // Erst alles prüfen, dann löschen: eine unbekannte ID löscht nichts
  const mixed = await runTool('delete_reports', { ids: [apiId, 'gibtesnicht'] }, ctxOf());
  assert.match(textOf(mixed), /^The report “gibtesnicht” does not exist/);
  assert.ok(reportRow('team01', apiId), 'nichts halb gelöscht');
  const ids21 = Array.from({ length: 21 }, (_, i) => `report${String(i).padStart(6, '0')}`);
  assert.equal(textOf(await runTool('delete_reports', { ids: ids21 }, ctxOf())), 'At most 20 reports per call.');
  assert.equal(textOf(await runTool('delete_reports', { ids: [] }, ctxOf())), '`ids` is empty.');

  // Team-Schlüssel: gelöscht und vollständig zurückgegeben (Titel, Zeitraum, Fazit)
  const del = await runTool('delete_reports', { ids: [apiId, apiId] }, ctxOf());
  assert.equal(del.error, undefined, textOf(del));
  const result = JSON.parse(textOf(del)) as { deleted: { id: string; kind: string; title: string; note: string; periodFrom: string; createdBy: string | null }[] };
  assert.equal(result.deleted.length, 1, 'doppelte IDs zählen einmal');
  assert.deepEqual(
    [result.deleted[0].id, result.deleted[0].kind, result.deleted[0].title, result.deleted[0].note, result.deleted[0].periodFrom, result.deleted[0].createdBy],
    [apiId, 'sprint', 'Sprint report: Sprint 3', 'Doch etwas später.', '2026-12-01', null],
  );
  assert.deepEqual(del.data, result);
  assert.equal(del.summary, 'Deleted 1 report');
  assert.equal(reportRow('team01', apiId), null);

  // Ratenbremse: 20 pro Minute und Schlüssel bzw. Person – andere sind nicht betroffen
  for (let i = 0; i < 20; i++) {
    const out = await runTool('create_report', { kind: 'project' }, ctxOf({ actor: 'Flut-Bot (API)' }));
    assert.equal(out.error, undefined, `Bericht ${i + 1}: ${textOf(out)}`);
  }
  const blocked = await runTool('create_report', { kind: 'project' }, ctxOf({ actor: 'Flut-Bot (API)' }));
  assert.deepEqual([blocked.error, blocked.content], [true, 'Too many reports: at most 20 per minute. Wait a moment.']);
  assert.equal((await runTool('create_report', { kind: 'project' }, ctxOf({ actor: 'Anderer-Bot (API)' }))).error, undefined);

  // Chat-Werkzeugliste: vier Berichts-Werkzeuge, kein Löschen; Anzeige in der Sprache der Person
  const names = TOOL_DEFS.map((d) => d.name);
  for (const n of ['create_report', 'get_report', 'list_reports', 'update_report']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('delete_reports'));
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)), 'feste Reihenfolge');
  assert.equal(toolLabel('create_report', 'de'), 'Erstellt einen Bericht');
  assert.equal(toolLabel('get_report', 'en'), 'Reading a report');
  assert.equal(toolLabel('delete_reports', 'tr'), 'Raporları siliyor');
});

test('Protokoll: Fazit und Löschen mit übersetzbarem Titel, Farbe und Weg', async () => {
  const row = createReport('team01', { kind: 'weekly', tz: 0 }, mia, bad, 'en', NOW);
  updateReport(row, { note: 'Gute Woche.' }, { ...mia, lang: 'de' }, bad, 'de', NOW + 1);
  const noted = lastActivity('report.noted');
  assert.equal(noted.category, 'tasks');
  assert.equal(noted.meta.i18n.key, 'server-content:activity.reportNoted');
  assert.deepEqual(noted.meta.i18n.params.title, { key: 'server-content:activity.reportTitle.weekly', params: { range: { day: '2026-11-30', end: '2026-12-06' } } });
  assert.equal(noted.meta.path, `/t/team01/reports/${row.id}`);
  assert.equal(noted.text, 'hat ein Fazit zum Bericht „Wochenstatus 30.11.–06.12.2026“ geschrieben');
  assert.equal(renderText('tr', noted.meta.i18n.params.title), renderText('tr', titleText(row)), 'Titel in der Sprache des Betrachters');

  // Eigener Titel bleibt Text; gelöscht über einen Team-Schlüssel
  const own = createReport('team01', { kind: 'project', title: 'Stand Dezember', tz: 0 }, mia, bad, 'en', NOW);
  const del = await runTool('delete_reports', { ids: [own.id] }, ctxOf({ lang: 'de' }));
  assert.equal(del.error, undefined, textOf(del));
  assert.equal(del.summary, '1 Bericht gelöscht');
  const deleted = lastActivity('report.deleted');
  assert.equal(deleted.category, 'tasks');
  assert.equal(deleted.actor, 'Build-Bot (API)');
  assert.equal(deleted.meta.i18n.key, 'server-content:activity.reportDeleted');
  assert.equal(deleted.meta.i18n.params.title, 'Stand Dezember');
  assert.equal(deleted.meta.path, '/t/team01/reports', 'der Bericht selbst ist weg – der Weg führt zur Liste');
  assert.equal(deleted.text, 'hat den Bericht „Stand Dezember“ gelöscht');
});

test('MCP: fünf Werkzeuge mit Präfix, Lösch-Erlaubnis, Hinweise und Anleitung', () => {
  const docs = new Map(mcpToolDocs().map((d) => [d.name, d]));
  const expected = {
    incuzio_list_reports: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, needsDelete: false },
    incuzio_get_report: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, needsDelete: false },
    incuzio_create_report: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, needsDelete: false },
    incuzio_update_report: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, needsDelete: false },
    incuzio_delete_reports: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, needsDelete: true },
  };
  for (const [name, want] of Object.entries(expected)) {
    const d = docs.get(name);
    assert.ok(d, name);
    assert.deepEqual(
      { readOnlyHint: d.annotations.readOnlyHint, destructiveHint: d.annotations.destructiveHint, idempotentHint: d.annotations.idempotentHint, needsDelete: d.needsDelete },
      want, name,
    );
    assert.equal(d.annotations.openWorldHint, false, name);
    // Berichte gehören dem Team, nicht einem Bereich
    assert.equal(d.schema.properties.board_id, undefined, name);
    assert.ok(!(d.schema.required ?? []).includes('board_id'), name);
    assert.equal(d.schema.additionalProperties, false, name);
    // Werkzeug-Namen in den Beschreibungen tragen das Präfix
    assert.doesNotMatch(JSON.stringify([d.description, d.schema]), /(?<!incuzio_)\b(list_reports|get_report|create_report|update_report|delete_reports)\b/, name);
  }
  assert.match(docs.get('incuzio_create_report')!.description, /with incuzio_update_report \(note\)/);
  assert.match(docs.get('incuzio_list_reports')!.description, /Use incuzio_get_report to read one/);
  assert.deepEqual(docs.get('incuzio_create_report')!.schema.required, ['kind']);
  assert.deepEqual(docs.get('incuzio_delete_reports')!.schema.required, ['ids']);
  assert.deepEqual(docs.get('incuzio_get_report')!.schema.properties.language.enum, ['en', 'de', 'tr']);

  const instructions = mcpInstructions();
  assert.match(instructions, /\n14\. Reports: incuzio_create_report saves a sprint report, a weekly status or a project status as a frozen snapshot\./);
  assert.match(instructions, /incuzio_update_report \(note\)/);
  assert.ok(instructions.indexOf('\n13. ') < instructions.indexOf('\n14. Reports'), 'nach Punkt 13');
});

// ───────── 24: Leistung ─────────

test('Leistung: alle drei Arten mit 162 Aufgaben und 3 400 Elementen je unter 150 ms', (t) => {
  const teamId = 'team09';
  const day = 86_400_000;
  team(teamId, 'Groß', [['user01', 'owner'], ['user02', 'member'], ['user03', 'admin']]);
  tx(() => {
    for (let b = 0; b < 15; b++) {
      const boardId = `bigb${String(b).padStart(4, '0')}`;
      run('INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', boardId, teamId, `Bereich ${b + 1}`);
    }
    for (let i = 0; i < 3400; i++) {
      const boardId = `bigb${String(i % 15).padStart(4, '0')}`;
      const kind = i % 17;
      const type = kind === 0 ? 'frame' : kind === 1 ? 'line' : 'note';
      const data: Record<string, unknown> = kind === 2
        ? { title: `Entscheidung ${i}`, role: 'decision', props: { state: i % 3 ? 'entschieden' : 'offen', date: '2026-11-20' } }
        : kind === 3 ? { title: `Modul ${i}`, role: 'module' }
          : kind === 4 ? { title: `Ziel ${i}`, role: 'goal' }
            : kind === 1 ? { from: `bigi${i - 1}`, to: `bigi${i + 1}`, rel: 'calls' }
              : { text: `Notiz ${i} `.repeat(8) };
      const when = NOW - (i % 90) * day;
      run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, 200, 150, 0, ?, ?, ?)',
        boardId, `bigi${i}`, type, (i % 40) * 240, Math.floor(i / 40) * 180, JSON.stringify(data), when, when);
    }
    const sprints = [
      ['bigs0001', 'S1', 'done', '2026-09-07', '2026-09-20'], ['bigs0002', 'S2', 'done', '2026-09-21', '2026-10-04'],
      ['bigs0003', 'S3', 'done', '2026-10-05', '2026-10-18'], ['bigs0004', 'S4', 'done', '2026-11-16', '2026-11-29'],
      ['bigs0005', 'S5', 'active', '2026-11-30', '2026-12-13'], ['bigs0006', 'S6', 'planned', null, null],
    ] as const;
    for (const [id, name, status, from, to] of sprints) sprint(id, teamId, name, status, from, to, at('2026-09-01'), `Ziel von ${name}`);
    const statuses = ['done', 'done', 'done', 'doing', 'todo', 'review', 'backlog'];
    for (let i = 0; i < 162; i++) {
      const status = statuses[i % statuses.length];
      const done = status === 'done' ? NOW - (i % 60) * day : null;
      task(`bigt${String(i).padStart(4, '0')}`, teamId, 1000 + i, `Aufgabe ${i}`, {
        status, who: ['user01', 'user02', 'user03', null][i % 4], sprint: status === 'backlog' ? null : sprints[i % 6][0],
        created: NOW - 80 * day, started: status === 'todo' || status === 'backlog' ? null : NOW - ((i % 60) + 2) * day,
        done: done ?? NOW - day, effort: [1, 2, 3, 5, 8][i % 5], due: i % 9 === 0 ? '2026-12-09' : null, priority: i % 11 === 0 ? 'high' : 'medium',
      });
      if (done) {
        run("INSERT INTO task_history (team_id, task_id, from_status, to_status, user_id, actor, at) VALUES (?, ?, 'doing', 'done', ?, ?, ?)",
          teamId, `bigt${String(i).padStart(4, '0')}`, i % 2 ? 'user01' : null, i % 2 ? 'Mia' : 'Build-Bot (API)', done);
      }
    }
    for (let i = 0; i < 5; i++) {
      run("INSERT INTO events (id, team_id, title, date, kind, created_at, updated_at) VALUES (?, ?, ?, ?, 'milestone', 1, 1)", `bige${String(i).padStart(4, '0')}`, teamId, `Meilenstein ${i + 1}`, `2026-12-${String(10 + i * 4).padStart(2, '0')}`);
    }
    for (let i = 0; i < 1500; i++) {
      run("INSERT INTO activity (team_id, actor, category, kind, text, meta, created_at) VALUES (?, 'Mia', 'tasks', ?, ?, '{}', ?)",
        teamId, i % 3 ? 'task.done' : 'items.changed', `Eintrag ${i}`, NOW - (i % 40) * day - i * 1000);
    }
  });

  for (const kind of REPORT_KIND_LIST) {
    let best = Infinity;
    let row: ReportRow | null = null;
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      row = createReport(teamId, { kind, tz: 0 }, mia, bad, 'en', NOW);
      best = Math.min(best, performance.now() - start);
    }
    t.diagnostic(`${kind}: ${best.toFixed(1)} ms (das Beste aus 3)`);
    assert.ok(best < 150, `${kind}: ${best.toFixed(1)} ms`);
    // Plausibel gefüllt – nicht aus Versehen ein leerer Bericht
    const f = readFacts(row!) as ReportFacts;
    if (f.kind === 'project') assert.deepEqual([f.counts.boards, f.counts.items >= 3000], [15, true]);
    if (f.kind === 'sprint') assert.equal(f.sprint.name, 'S5');
    if (f.kind === 'weekly') assert.ok(f.done.length > 0);
  }
});
