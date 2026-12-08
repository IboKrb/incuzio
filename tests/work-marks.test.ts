// Tests für „Hier arbeite ich gerade“ (server/work-marks.ts): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-marks-test-'));
const { run } = await import('../server/db.ts');
const { activeMarks, endMarks, markLine, marksNotice, sameWho, setMark } = await import('../server/work-marks.ts');

const now = Date.now();
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Team', 'inv0001', ?)", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Projektkarte', ?, ?)", now, now);
run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at) VALUES ('board01', 'frame01', 'frame', 0, 0, 400, 300, 0, ?, ?)", JSON.stringify({ title: 'Login-Flow' }), now);
run("INSERT INTO tasks (id, team_id, title, status, created_at, updated_at) VALUES ('task01', 'team01', 'Login-Seite bauen', 'doing', ?, ?)", now, now);

const anna = { userId: 'user01', actor: 'Anna', ai: false };
const annasClaude = { userId: 'user01', actor: 'Claude von Anna', ai: true };
const bot = { userId: null, actor: 'Build-Bot (API)', ai: true };

test('Dieselbe Person: Anna und ihre KI gehören zusammen, Team-Schlüssel nach Namen', () => {
  assert.ok(sameWho(anna, annasClaude));
  assert.ok(!sameWho(anna, bot));
  assert.ok(sameWho(bot, { userId: null, actor: 'Build-Bot (API)' }));
  assert.ok(!sameWho(bot, { userId: null, actor: 'Anderer Bot (API)' }));
});

test('Markieren, verlängern statt verdoppeln, in Worten beschreiben', () => {
  const m = setMark('team01', annasClaude, { boardId: 'board01', itemId: 'frame01' }, 'baue den Login um', 30);
  assert.equal(m.actor, 'Claude von Anna');
  assert.ok(m.expiresAt > now + 29 * 60_000 && m.expiresAt < now + 31 * 60_000);
  const again = setMark('team01', annasClaude, { boardId: 'board01', itemId: 'frame01' }, 'baue weiter um', 90);
  assert.equal(again.id, m.id);
  assert.equal(activeMarks('team01').length, 1);
  assert.match(markLine(again, 'de'), /^Claude von Anna – Bereich „Projektkarte“ · Rahmen „Login-Flow“ \[frame01\]: baue weiter um \(bis \d\d:\d\d UTC\)$/);
  assert.match(markLine(again), /^Claude von Anna – board “Projektkarte” · frame “Login-Flow” \[frame01\]: baue weiter um \(until \d\d:\d\d UTC\)$/);
  // Minuten werden auf 10 bis 480 begrenzt
  const task = setMark('team01', bot, { taskId: 'task01' }, 'teste die Seite', 9999);
  assert.ok(task.expiresAt <= Date.now() + 480 * 60_000);
});

test('Ungültige Ziele und fehlender Satz werden abgelehnt', () => {
  assert.throws(() => setMark('team01', bot, {}, 'x', undefined, 'de'), /Bereich .* oder eine Aufgabe/);
  assert.throws(() => setMark('team01', bot, {}, 'x'), /Name a board .* or a task/);
  assert.throws(() => setMark('team01', bot, { itemId: 'frame01' }, 'x'), /board_id/);
  assert.throws(() => setMark('team01', bot, { boardId: 'gibtsnicht' }, 'x', undefined, 'de'), /gibt es in diesem Team nicht/);
  assert.throws(() => setMark('team01', bot, { boardId: 'board01' }, '  ', undefined, 'de'), /woran gearbeitet wird/);
});

test('Hinweis beim Schreiben: nur bei Markierungen anderer im selben Bereich', () => {
  assert.equal(marksNotice('team01', 'board01', anna), null); // Annas eigene KI zählt nicht als „jemand anderes“
  assert.match(marksNotice('team01', 'board01', bot, 'de')!, /arbeitet gerade jemand anderes – Claude von Anna/);
  assert.match(marksNotice('team01', 'board01', bot)!, /someone else is working on this board right now – Claude von Anna/);
  assert.equal(marksNotice('team01', 'board02', bot), null);
});

test('Beenden: nur eigene, abgelaufene verschwinden von selbst', () => {
  assert.equal(endMarks('team01', { userId: null, actor: 'Fremder Bot (API)' }), 0);
  assert.equal(endMarks('team01', anna), 1); // Anna beendet auch, was ihre KI gesetzt hat
  assert.equal(activeMarks('team01').length, 1);
  run("UPDATE work_marks SET expires_at = ? WHERE task_id = 'task01'", now - 1000);
  assert.equal(activeMarks('team01').length, 0);
});
