// Tests für „Neu seit deinem letzten Besuch“ (server/news.ts): `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-news-test-'));
const { run } = await import('../server/db.ts');
const news = await import('../server/news.ts');

const T0 = Date.now() - 10 * 86_400_000;
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('anna01', 'anna', 'Anna', 'x', '#f00', 1), ('ben001', 'ben', 'Ben', 'x', '#0f0', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Team', 'inv0001', 1)");
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board1', 'team01', 'Technik', 1, 1)");
const act = (userId: string | null, actor: string, category: string, at: number, boardId: string | null = null) =>
  run("INSERT INTO activity (team_id, board_id, user_id, actor, category, kind, text, meta, created_at) VALUES ('team01', ?, ?, ?, ?, 'x', 'hat etwas getan', '{}', ?)", boardId, userId, actor, category, at);

test('Erster Besuch: nichts Neues, ab jetzt wird gezählt', () => {
  act('ben001', 'Ben', 'tasks', T0 - 1000);
  const first = news.teamNews('team01', 'anna01', 'Anna', T0);
  assert.deepEqual([first.since, first.total], [null, 0]);
  assert.equal(news.teamNews('team01', 'anna01', 'Anna', T0 + 5).since, T0);
});

test('Gezählt wird, was andere seither getan haben – nicht das Eigene und nichts von früher', () => {
  act('ben001', 'Ben', 'tasks', T0 + 1000);
  act('ben001', 'Ben', 'items', T0 + 2000, 'board1');
  act(null, 'Claude von Ben', 'items', T0 + 3000, 'board1');
  act('anna01', 'Anna', 'items', T0 + 4000, 'board1'); // die eigene Änderung zählt nicht …
  act('anna01', 'Claude von Anna', 'comments', T0 + 5000, 'board1'); // … die der eigenen KI schon
  run("INSERT INTO github_file_changes (team_id, repo_id, path, sha, at) VALUES ('team01', 1, 'server/auth.ts', 'c1', ?), ('team01', 1, 'server/auth.ts', 'c2', ?), ('team01', 1, 'README.md', 'c2', ?), ('team01', 1, 'alt.ts', 'c0', ?)", T0 + 1, T0 + 2, T0 + 2, T0 - 5);
  const n = news.teamNews('team01', 'anna01', 'Anna');
  assert.equal(n.total, 4);
  assert.deepEqual(n.categories.map((c) => `${c.category}:${c.count}`).sort(), ['comments:1', 'items:2', 'tasks:1']);
  assert.deepEqual(n.boards, [{ id: 'board1', name: 'Technik', count: 3 }]);
  assert.deepEqual(n.people.map((p) => `${p.name}:${p.count}`).sort(), ['Ben:2', 'Claude von Anna:1', 'Claude von Ben:1']);
  assert.deepEqual(n.latest.map((a) => a.actor), ['Claude von Anna', 'Claude von Ben', 'Ben', 'Ben']);
  assert.deepEqual(n.code, { commits: 2, files: ['server/auth.ts', 'README.md'] });
  // Ben sieht Annas Änderung – aber erst nach seinem ersten Besuch
  assert.equal(news.teamNews('team01', 'ben001', 'Ben', T0 + 3500).since, null);
  assert.equal(news.teamNews('team01', 'ben001', 'Ben').total, 2); // Annas Änderung und die ihrer KI
});

test('„Gelesen“ setzt den Zähler zurück', () => {
  news.markSeen('team01', 'anna01');
  const n = news.teamNews('team01', 'anna01', 'Anna');
  assert.deepEqual([n.total, n.code, n.latest.length], [0, null, 0]);
});
