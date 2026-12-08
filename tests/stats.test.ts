// Tests für die Statistik (server/stats.ts): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-stats-test-'));
const { run } = await import('../server/db.ts');
const { computeStats, statsText, monthDe, teamFeatures, checkStatsFilter } = await import('../server/stats.ts');

const DAY = 86_400_000;
const at = (d: string, h = 12) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00Z`);
const today = new Date().toISOString().slice(0, 10);

run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'mia', 'Mia', 'x', '#fff', 1)");
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user02', 'ben', 'Ben', 'x', '#fff', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Team', 'inv0001', 1)");
run("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES ('team01', 'user01', 'owner', 1), ('team01', 'user02', 'member', 1)");
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Karte', 1, 1)");
run("INSERT INTO sprints (id, team_id, name, goal, start_date, end_date, status, created_at) VALUES ('sprint01', 'team01', 'Sprint 1', 'Login fertig', '2026-10-05', '2026-10-09', 'done', 1)");

const task = (id: string, title: string, o: Record<string, any>) => run(
  `INSERT INTO tasks (id, team_id, title, status, priority, label, assignee_id, sprint_id, due_date, created_at, updated_at, started_at, done_at, effort)
   VALUES (?, 'team01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  id, title, o.status ?? 'done', o.priority ?? 'medium', o.label ?? '', o.who ?? null, o.sprint ?? null, o.due ?? null,
  o.created ?? at('2026-10-01'), o.done ?? o.created ?? at('2026-10-01'), o.started ?? null, o.done ?? null, o.effort ?? null,
);
task('task01', 'Login-Seite', { who: 'user01', sprint: 'sprint01', started: at('2026-10-05'), done: at('2026-10-07'), effort: 5, label: 'web' });
task('task02', 'Passwort-Prüfung', { who: 'user01', sprint: 'sprint01', started: at('2026-10-06'), done: at('2026-10-08'), effort: 3 });
task('task03', 'Sitzungen', { who: 'user02', sprint: 'sprint01', started: at('2026-10-06'), done: at('2026-10-16'), effort: 8 });
task('task04', 'Rangliste', { who: 'user02', started: at('2026-11-02'), done: at('2026-11-03'), effort: 2 });
task('task05', 'Offen und zu spät', { status: 'todo', who: 'user02', due: '2026-01-01', priority: 'high', label: 'web' });
task('task06', 'Offen im Sprint', { status: 'doing', sprint: 'sprint01' });
const hist = (taskId: string, from: string | null, to: string, user: string | null, actor: string, when: number) =>
  run("INSERT INTO task_history (team_id, task_id, from_status, to_status, user_id, actor, at) VALUES ('team01', ?, ?, ?, ?, ?, ?)", taskId, from, to, user, actor, when);
hist('task01', null, 'todo', 'user01', 'Mia', at('2026-10-01'));
hist('task01', 'doing', 'done', 'user01', 'Mia', at('2026-10-07'));
hist('task02', 'doing', 'done', 'user01', 'Claude von Mia', at('2026-10-08'));
hist('task04', null, 'todo', null, 'Bot (API)', at('2026-11-02'));
// Ein Feature mit zwei verknüpften, erledigten Aufgaben
run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at) VALUES ('board01', 'goal01', 'note', 0, 0, 200, 150, 0, ?, 1)", JSON.stringify({ text: 'Login mit Konto', role: 'goal', state: 'done' }));
run("INSERT INTO task_refs (task_id, board_id, item_id, created_at) VALUES ('task01', 'board01', 'goal01', 1), ('task02', 'board01', 'goal01', 1)");
// Aktivität: Mittwoch 14 Uhr UTC, einmal Mensch, einmal KI
const act = (user: string | null, actor: string, when: number) =>
  run("INSERT INTO activity (team_id, board_id, user_id, actor, category, kind, text, created_at) VALUES ('team01', 'board01', ?, ?, 'items', 'items.changed', 'x', ?)", user, actor, when);
act('user01', 'Mia', at('2026-10-07', 14));
act('user01', 'Claude von Mia', at('2026-10-07', 14));

test('Erledigt je Monat und Woche, Aufwand, Durchlaufzeit', () => {
  const s = computeStats('team01');
  assert.equal(s.totals.done, 4);
  assert.equal(s.totals.effortDone, 18);
  assert.equal(s.totals.open, 2);
  assert.equal(s.totals.overdue, 1);
  assert.deepEqual(s.doneByMonth.map((p) => [p.period, p.total, p.effort]), [['2026-10', 3, 16], ['2026-11', 1, 2]]);
  assert.deepEqual(s.doneByMonth[0].byPerson, { Mia: 2, Ben: 1 });
  // Wochen beginnen am Montag
  assert.deepEqual(s.doneByWeek.map((p) => p.period), ['2026-10-05', '2026-10-12', '2026-11-02']);
  // Durchlaufzeiten: 2, 2, 10, 1 Tage → Schnitt 3,8, Median 2
  assert.equal(s.totals.avgCycleDays, 3.8);
  assert.equal(s.totals.medianCycleDays, 2);
  assert.equal(s.slowest[0].title, 'Sitzungen');
});

test('Filter: Zeitraum, Person, Label', () => {
  const oct = computeStats('team01', { from: '2026-10-01', to: '2026-10-31' });
  assert.equal(oct.totals.done, 3);
  assert.equal(oct.doneByMonth.length, 1);
  assert.equal(computeStats('team01', { assignee: 'user02' }).totals.done, 2);
  assert.equal(computeStats('team01', { label: 'web' }).totals.done, 1);
  assert.equal(computeStats('team01', { sprint: 'none' }).totals.done, 1);
});

test('Zeitzone: 23:30 UTC ist in Berlin schon der nächste Tag', () => {
  task('task07', 'Spät abends', { who: 'user01', started: at('2026-11-30', 20), done: Date.parse('2026-11-30T23:30:00Z'), effort: 1 });
  assert.ok(computeStats('team01', { tz: 0 }).doneByMonth.some((p) => p.period === '2026-11' && p.total === 2));
  assert.ok(computeStats('team01', { tz: -60 }).doneByMonth.some((p) => p.period === '2026-12' && p.total === 1));
});

test('Sprints, Abbau-Kurve und Rückblick', () => {
  const s = computeStats('team01', {}, 'de');
  assert.deepEqual([s.sprints[0].planned, s.sprints[0].done, s.sprints[0].effortPlanned, s.sprints[0].effortDone], [4, 3, 16, 16]);
  assert.equal(s.burndown!.days.length, 5);
  assert.deepEqual(s.burndown!.days.map((d) => d.remaining), [4, 4, 3, 2, 2]);
  assert.deepEqual([s.burndown!.days[0].ideal, s.burndown!.days[4].ideal], [4, 0]);
  assert.equal(s.sprintReview!.goalReached, false);
  assert.match(s.sprintReview!.text, /3 von 4 Aufgaben erledigt\. Liegen geblieben: „Offen im Sprint“\. Geschafft haben: Mia 2, Ben 1\./);
  // Ohne Sprache: Englisch
  assert.match(computeStats('team01').sprintReview!.text, /3 of 4 tasks done\. Left over: “Offen im Sprint”\. Done by: Mia 2, Ben 1\./);
});

test('Personen, Menschen und KI, Features, Wärmebild', () => {
  const s = computeStats('team01', { to: '2026-11-15' }, 'de');
  assert.deepEqual(s.people.find((p) => p.name === 'Mia'), { userId: 'user01', name: 'Mia', done: 2, effort: 8, open: 0 });
  assert.deepEqual(s.humansVsAi.tasksDone, { human: 1, ai: 1 });
  assert.deepEqual(s.humansVsAi.tasksCreated, { human: 1, ai: 1 });
  assert.deepEqual(s.humansVsAi.boardChanges, { human: 1, ai: 1 });
  const f = s.features[0];
  assert.deepEqual([f.name, f.state, f.tasks, f.done, f.effort, f.doneAt, f.days], ['Login mit Konto', 'fertig', 2, 2, 8, '2026-10-08', 3]);
  // Mit GitHub: Branches und Pull Requests, die an den Aufgaben des Features hängen
  assert.deepEqual([f.branches, f.prs, f.merged], [0, 0, 0]);
  run("INSERT INTO github_branches (team_id, repo_id, name, pr_number, pr_state, task_id, created_at, updated_at) VALUES ('team01', 1, 'qb-1-login', 5, 'merged', 'task01', 1, 1), ('team01', 1, 'qb-2-konto', NULL, NULL, 'task02', 1, 1), ('team01', 1, 'fremd', 9, 'open', 'task99', 1, 1)");
  const withCode = computeStats('team01', { to: '2026-11-15' }).features[0];
  assert.deepEqual([withCode.branches, withCode.prs, withCode.merged], [2, 1, 1]);
  assert.deepEqual(s.bestMonths, { features: { month: '2026-10', count: 1 }, effort: { month: '2026-10', effort: 16 } });
  assert.equal(s.heatmap[2][14], 2); // Mittwoch, 14 Uhr
  assert.deepEqual(s.activeBoards, [{ id: 'board01', name: 'Karte', count: 2 }]);
  assert.equal(s.overdue.byPriority.high, 1);
});

test('Text für KIs nennt die Kernzahlen', () => {
  const text = statsText(computeStats('team01', { from: '2026-10-01', to: '2026-10-31' }, 'de'), 'de');
  assert.match(text, /# Statistik \(2026-10-01 bis 2026-10-31\)/);
  assert.match(text, /Erledigt: 3 Aufgaben, Aufwand 16 Punkte/);
  assert.match(text, /- Oktober 2026: 3 \(Aufwand 16\) – Mia 2, Ben 1/);
  assert.match(text, /Monat mit dem meisten Aufwand: Oktober 2026 \(16 Punkte\)/);
  assert.equal(monthDe('2026-03'), 'März 2026');
  const en = statsText(computeStats('team01', { from: '2026-10-01', to: '2026-10-31' }));
  assert.match(en, /# Statistics \(2026-10-01 to 2026-10-31\)/);
  assert.match(en, /- October 2026: 3 \(effort 16\) – Mia 2, Ben 1/);
  assert.match(statsText(computeStats('team01', {}, 'tr'), 'tr'), /Ekim 2026/);
  assert.ok(today);
  assert.ok(DAY);
});

test('Features für den Zeitstrahl: angefangen und fertig', () => {
  const f = teamFeatures('team01').find((x) => x.id === 'goal01')!;
  assert.deepEqual([f.name, f.startedAt, f.doneAt, f.boardId], ['Login mit Konto', '2026-10-05', '2026-10-08', 'board01']);
  // Ein Feature, an dem noch gearbeitet wird: Start ja, Fertig-Datum nein
  run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at) VALUES ('board01', 'goal02', 'note', 0, 0, 200, 150, 0, ?, 1)", JSON.stringify({ text: 'Rangliste', role: 'goal' }));
  run("INSERT INTO task_refs (task_id, board_id, item_id, created_at) VALUES ('task04', 'board01', 'goal02', 1), ('task05', 'board01', 'goal02', 1)");
  const open = teamFeatures('team01').find((x) => x.id === 'goal02')!;
  assert.deepEqual([open.startedAt, open.doneAt, open.done, open.tasks], ['2026-11-02', null, 1, 2]);
  assert.equal(teamFeatures('team01', 0, 'gibtsnicht').length, 0);
});

test('Statistik pro Person ausgeschaltet: nur Team-Zahlen, keine Namen', () => {
  const before = computeStats('team01');
  assert.equal(before.perPerson, true);
  assert.equal(checkStatsFilter('team01', { assignee: 'user02' }), null);
  run("UPDATE teams SET stats_per_person = 0 WHERE id = 'team01'");
  try {
    const s = computeStats('team01');
    assert.equal(s.perPerson, false);
    // Die Team-Zahlen bleiben dieselben
    assert.deepEqual(s.totals, before.totals);
    assert.deepEqual(s.doneByMonth.map((p) => [p.period, p.total, p.effort]), before.doneByMonth.map((p) => [p.period, p.total, p.effort]));
    // … aber nichts mehr je Person
    assert.ok(s.doneByMonth.every((p) => Object.keys(p.byPerson).length === 0));
    assert.ok(s.doneByWeek.every((p) => Object.keys(p.byPerson).length === 0));
    assert.deepEqual(s.people, []);
    assert.ok(s.slowest.length > 0 && s.slowest.every((t) => t.assignee === null));
    assert.ok(s.overdue.list.length > 0 && s.overdue.list.every((t) => t.assignee === null));
    assert.deepEqual(s.sprintReview!.byPerson, []);
    assert.doesNotMatch(s.sprintReview!.text, /Geschafft haben/);
    // Der Filter nach Person greift nicht mehr (sonst ließen sich die Zahlen einzeln abfragen) und wird abgelehnt
    assert.equal(computeStats('team01', { assignee: 'user02' }).totals.done, before.totals.done);
    assert.match(checkStatsFilter('team01', { assignee: 'user02' }, 'de')!, /ausgeschaltet/);
    assert.match(checkStatsFilter('team01', { assignee: 'user02' })!, /turned off/);
    const text = statsText(s, 'de');
    assert.match(text, /Statistik pro Person ist in diesem Team ausgeschaltet/);
    assert.doesNotMatch(text, /Mia|Ben/);
    assert.doesNotMatch(text, /## Personen/);
  } finally {
    run("UPDATE teams SET stats_per_person = 1 WHERE id = 'team01'");
  }
  assert.deepEqual(computeStats('team01').doneByMonth[0].byPerson, { Mia: 2, Ben: 1 });
});
