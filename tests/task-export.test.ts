// Tests für den Aufgaben-Export (server/task-export.ts): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-task-export-test-'));
const { run } = await import('../server/db.ts');
const {
  buildTaskExport, defaultTz, renderTaskExport, taskExportCsv, taskExportFileName, taskExportFilter, taskExportJson, taskExportText,
} = await import('../server/task-export.ts');

const at = (d: string, h = 12) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00Z`);
const NOW = at('2026-12-05');
const ORIGIN = 'https://incuzio.example.com';

run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'mia', 'Mia', 'x', '#fff', 1)");
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user02', 'ben', 'Ben', 'x', '#fff', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Spiele: Studio', 'inv0001', 1)");
run("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES ('team01', 'user01', 'owner', 1), ('team01', 'user02', 'member', 1)");
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Technik', 1, 1)");
run("INSERT INTO sprints (id, team_id, name, goal, start_date, end_date, status, created_at) VALUES ('sprint0001', 'team01', 'Sprint 3', '', '2026-12-01', '2026-12-14', 'active', 1)");

const task = (id: string, num: number, title: string, o: Record<string, any>) => run(
  `INSERT INTO tasks (id, team_id, board_id, title, description, status, priority, label, assignee_id, sprint_id, due_date, created_by, created_at, updated_at, started_at, done_at, effort, num)
   VALUES (?, 'team01', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user01', ?, ?, ?, ?, ?, ?)`,
  id, o.board ?? null, title, o.text ?? '', o.status, o.priority ?? 'medium', o.label ?? '', o.who ?? null, o.sprint ?? null, o.due ?? null,
  at('2026-11-20'), o.done ?? at('2026-11-20'), o.started ?? null, o.done ?? null, o.effort ?? null, num,
);
task('task01', 1, 'Login-Seite', { status: 'done', who: 'user01', sprint: 'sprint0001', board: 'board01', started: at('2026-12-01'), done: at('2026-12-03'), effort: 5 });
task('task02', 2, 'Rangliste', { status: 'doing', who: 'user02', due: '2026-12-01', priority: 'high', effort: 3, started: at('2026-11-28') });
task('task03', 3, 'Sound einbauen', { status: 'todo', label: 'Audio', sprint: 'sprint0001' });
task('task04', 4, '=Ideen sammeln', { status: 'backlog', text: 'Zeile eins;\n"Zeile zwei"' });
task('task05', 5, 'Altes Menü entfernt', { status: 'done', done: at('2026-11-25') });
run("INSERT INTO task_history (team_id, task_id, from_status, to_status, user_id, actor, at) VALUES ('team01', 'task01', 'doing', 'done', 'user01', 'Claude von Mia', ?)", at('2026-12-03'));
run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at) VALUES ('board01', 'item000001', 'note', 0, 0, 200, 150, 0, ?, 1)", JSON.stringify({ title: 'Anmeldung' }));
run("INSERT INTO task_refs (task_id, board_id, item_id, created_at) VALUES ('task01', 'board01', 'item000001', 1)");

// Ohne Angabe gälte deutsche Zeit – die Tests rechnen in UTC, damit sie nicht von Sommer- und Winterzeit abhängen.
// Die Erwartungen sind deutsch, also bekommt der Export die Sprache de (ohne Angabe wäre er englisch).
const build = (q: Record<string, unknown> = {}, lang = 'de') => buildTaskExport('team01', taskExportFilter('team01', { tz: 0, ...q }, undefined, lang), 'Mia', ORIGIN, NOW);
const filterDe = (q: Record<string, unknown>) => taskExportFilter('team01', q, undefined, 'de');

test('Überblick: offen, fertig, niemandem zugewiesen, überfällig, je Person', () => {
  const x = build();
  assert.deepEqual(
    { total: x.summary.total, open: x.summary.open, done: x.summary.done, overdue: x.summary.overdue, unassigned: x.summary.unassigned },
    { total: 5, open: 3, done: 2, overdue: 1, unassigned: { total: 3, open: 2 } },
  );
  assert.deepEqual(x.summary.effort, { total: 8, open: 3, done: 5 });
  assert.deepEqual(x.summary.people?.map((p) => [p.name, p.open, p.done]), [['Ben', 1, 0], ['Mia', 0, 1], [null, 2, 1]]);
  // Reihenfolge: erst, woran gearbeitet wird, Fertiges zum Schluss
  assert.deepEqual(x.groups.map((g) => g.key), ['doing', 'todo', 'backlog', 'done']);
  const login = x.groups.at(-1)!.tasks.find((t) => t.number === 1)!;
  assert.equal(login.doneBy, 'Claude von Mia');
  assert.equal(login.area, 'Technik');
  assert.deepEqual(login.linked, [{ title: 'Anmeldung', area: 'Technik', url: `${ORIGIN}/t/team01/b/board01?item=item000001` }]);
  assert.equal(x.groups[0].tasks[0].overdue, true);
});

test('Filter und Ordnung', () => {
  assert.deepEqual(build({ assignee: 'none' }).groups.flatMap((g) => g.tasks.map((t) => t.number)), [3, 4, 5]);
  assert.equal(build({ status: 'open' }).summary.total, 3);
  assert.equal(build({ status: 'done', assignee: 'mia' }).summary.total, 1);
  assert.equal(build({ assignee: 'user02' }).summary.total, 1, 'auch die Nutzer-ID gilt');
  assert.deepEqual(build({ sprint: 'active' }).groups.flatMap((g) => g.tasks.map((t) => t.number)), [3, 1]);
  assert.equal(build({ sprint: 'none' }).summary.total, 3);

  const byPerson = build({ group: 'person' });
  assert.deepEqual(byPerson.groups.map((g) => g.title), ['Niemandem zugewiesen', 'Ben', 'Mia']);
  assert.deepEqual([byPerson.groups[0].open, byPerson.groups[0].done], [2, 1]);
  const bySprint = build({ group: 'sprint' });
  assert.deepEqual(bySprint.groups.map((g) => g.title), ['Sprint 3 (aktiv) · 01.12.2026 bis 14.12.2026', 'Ohne Sprint']);
  assert.match(build({ status: 'open', assignee: 'none', group: 'person' }).filter.text, /nur offene Aufgaben · niemandem zugewiesen · geordnet nach Person/);

  assert.throws(() => filterDe({ status: 'halb' }), /status/);
  assert.throws(() => filterDe({ assignee: 'niemand-da' }), /niemand im Team/);
  assert.throws(() => filterDe({ sprint: 'gibtsnicht' }), /Sprint/);
  assert.throws(() => filterDe({ group: 'farbe' }), /group/);
  // Ohne Sprache (KI-Werkzeug): englische Meldungen
  assert.throws(() => taskExportFilter('team01', { assignee: 'niemand-da' }), /isn't on the team/);
});

test('Text: Überblick oben, dann die Gruppen', () => {
  const text = taskExportText(build());
  assert.match(text, /^AUFGABEN – Spiele: Studio\nStand: 05\.12\.2026, 12:00 Uhr · erstellt von Mia\nAuswahl: alle Aufgaben · geordnet nach Status/);
  assert.match(text, /Niemandem zugewiesen\s+3 {3}\(davon offen: 2\)/);
  assert.match(text, /Überfällig\s+1/);
  assert.match(text, /IN ARBEIT \(1\)/);
  assert.match(text, /#2 {4}Rangliste\n {6}Status: In Arbeit · Zuständig: Ben · Priorität: Hoch · Fällig: 01\.12\.2026 \(ÜBERFÄLLIG\)/);
  assert.match(text, /Zuständig: niemand/);
  assert.match(text, /Erledigt: 03\.12\.2026 von Claude von Mia/);
  assert.match(text, /Verknüpft: „Anmeldung“ \(Technik\)/);
  assert.match(text, /Beschreibung:\n\s+Zeile eins;/);
  assert.ok(text.indexOf('IN ARBEIT') < text.indexOf('FERTIG'), 'Fertiges steht zum Schluss');
  assert.doesNotMatch(taskExportText(build({ details: 'false' })), /Beschreibung:/);
  // Zeitzone: in Berlin (UTC+1) ist es eine Stunde später
  assert.match(taskExportText(build({ tz: -60 })), /Stand: 05\.12\.2026, 13:00 Uhr/);
  // Ohne Angabe: deutsche Zeit – im Winter eine Stunde, im Sommer zwei Stunden vor UTC
  assert.equal(defaultTz(NOW), -60);
  assert.equal(defaultTz(Date.parse('2026-07-01T12:00:00Z')), -120);
  assert.equal(taskExportFilter('team01', {}).tz, defaultTz());
  assert.equal(taskExportFilter('team01', { tz: '' }).tz, defaultTz());
  assert.equal(taskExportFilter('team01', { tz: 0 }).tz, 0);
  assert.match(taskExportText(build({ assignee: 'mia', status: 'open' })), /Keine Aufgabe passt zu dieser Auswahl\./);
});

test('CSV: eine Zeile je Aufgabe, sicher für Excel', () => {
  const lines = taskExportCsv(build()).trimEnd().split('\r\n');
  assert.equal(lines[0], 'Nr.;Titel;Status;Zuständig;Priorität;Label;Sprint;Bereich;Fällig am;Überfällig;Aufwand (Punkte);Angelegt am;Angelegt von;Angefangen am;Erledigt am;Erledigt von;Verknüpfte Elemente;Beschreibung');
  assert.equal(lines[1], '2;Rangliste;In Arbeit;Ben;Hoch;;;;01.12.2026;ja;3;20.11.2026;Mia;28.11.2026;;;;');
  assert.match(lines[2], /^3;Sound einbauen;To-do;nicht zugewiesen;Mittel;Audio;Sprint 3;/);
  // Ein Titel, der wie eine Formel aussieht, bekommt ein Hochkomma; Semikolon, Umbruch und Anführungszeichen werden eingepackt
  const csv = taskExportCsv(build());
  assert.ok(csv.includes("4;'=Ideen sammeln;Backlog;nicht zugewiesen;"));
  assert.ok(csv.includes('"Zeile eins;\n""Zeile zwei"""'));
  assert.ok(csv.includes('1;Login-Seite;Fertig;Mia;Mittel;;Sprint 3;Technik;;;5;20.11.2026;Mia;01.12.2026;03.12.2026;Claude von Mia;Anmeldung (Technik);'));
});

test('JSON: Überblick und Gruppen zum Weiterverarbeiten', () => {
  const doc = JSON.parse(taskExportJson(build({ group: 'person' })));
  assert.deepEqual([doc.app, doc.kind, doc.version, doc.team.name], ['Incuzio', 'tasks', 1, 'Spiele: Studio']);
  assert.equal(doc.exportedAt, '2026-12-05T12:00:00.000Z');
  assert.equal(doc.filter.groupedBy, 'person');
  assert.equal(doc.summary.unassigned.open, 2);
  assert.equal(doc.groups[0].title, 'Niemandem zugewiesen');
  assert.equal(doc.groups[0].tasks[0].unassigned, true);
  const login = doc.groups.at(-1).tasks[0];
  assert.deepEqual([login.assignee, login.assigneeUsername, login.doneBy, login.doneAt], ['Mia', 'mia', 'Claude von Mia', '2026-12-03T12:00:00.000Z']);
});

test('Dateien: PDF, Kennung für Umlaute, Dateiname', async () => {
  const x = build();
  const pdf = await renderTaskExport(x, 'pdf');
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdf.length > 3000, 'das PDF hat Inhalt');
  for (const format of ['csv', 'txt'] as const) {
    const body = await renderTaskExport(x, format);
    assert.deepEqual([...body.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${format} beginnt mit der UTF-8-Kennung`);
  }
  assert.ok((await renderTaskExport(x, 'txt')).toString('utf8').includes('\r\nÜBERBLICK\r\n'));
  assert.equal((await renderTaskExport(x, 'json')).subarray(0, 1).toString(), '{');
  assert.equal(taskExportFileName(x, 'pdf'), 'Aufgaben – Spiele Studio – 2026-12-05.pdf');
  // Auch ohne Aufgaben und mit sehr vielen entsteht ein PDF
  assert.equal((await renderTaskExport(build({ assignee: 'mia', status: 'open' }), 'pdf')).subarray(0, 5).toString('latin1'), '%PDF-');
});

test('Statistik pro Person ausgeschaltet: keine Zahlen je Person, Zuständige bleiben an der Aufgabe', () => {
  run("UPDATE teams SET stats_per_person = 0 WHERE id = 'team01'");
  try {
    const x = build();
    assert.equal(x.summary.people, null);
    assert.doesNotMatch(taskExportText(x), /NACH PERSON/);
    assert.match(taskExportText(x), /Zuständig: Ben/);
  } finally {
    run("UPDATE teams SET stats_per_person = 1 WHERE id = 'team01'");
  }
});

test('Sprache: Beschriftungen, Datum und Mehrzahl folgen der Anfrage', async () => {
  const en = taskExportText(build({}, 'en'));
  assert.match(en, /^TASKS – Spiele: Studio\nAs of: 12\/05\/2026, 12:00\sPM · created by Mia\nSelection: all tasks · grouped by status/);
  assert.match(en, /IN PROGRESS \(1\)/);
  assert.match(en, /Status: In progress · Assignee: Ben · Priority: High · Due: 12\/01\/2026 \(OVERDUE\)/);
  assert.match(en, /Effort:\s+3 points/);
  assert.match(en, /Effort: 5 points/);
  assert.match(taskExportText(build({}, 'en-GB')), /As of: 05\/12\/2026, 12:00/);
  assert.equal(taskExportCsv(build({}, 'en')).split('\r\n')[0].split(';')[0], 'No.');
  assert.equal(taskExportFileName(build({}, 'en'), 'csv'), 'Tasks – Spiele Studio – 2026-12-05.csv');

  const trText = taskExportText(build({ group: 'person' }, 'tr'));
  assert.match(trText, /Durum: /);
  assert.match(trText, /KİMSEYE ATANMADI/, 'Großbuchstaben nach türkischen Regeln (i → İ)');
  assert.equal((await renderTaskExport(build({}, 'tr'), 'pdf')).subarray(0, 5).toString('latin1'), '%PDF-');
});
