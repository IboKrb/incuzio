// Tests für das Projekt-Briefing und die Suche (server/briefing.ts): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-briefing-test-'));
const { run } = await import('../server/db.ts');
const { buildBriefing, checkOf, checkText, searchItems } = await import('../server/briefing.ts');
const { presetCopy } = await import('../shared/structure.ts');

const DAY = 86_400_000;
const now = Date.now();
run("INSERT INTO teams (id, name, invite_code, created_at, description) VALUES ('team01', 'Spielestudio', 'inv0001', ?, 'Ein Plattformer für Handys.')", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Projektkarte', ?, ?)", now, now);
const put = (id: string, type: string, x: number, y: number, w: number, h: number, data: Record<string, unknown>, contentAt = now) =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', 'board01', id, type, x, y, w, h, JSON.stringify(data), now, contentAt);

put('frame01', 'frame', 0, 0, 800, 600, { title: 'Login-Flow', desc: 'Wie man sich anmeldet.' }, now - 3600_000);
put('auth01', 'shape', 50, 80, 160, 80, { text: 'Anmeldung', role: 'module', state: 'done', desc: 'Konten und Sitzungen', verified: { name: 'Mia', at: now } }, now - 5000);
put('api01', 'shape', 300, 80, 160, 80, { text: 'POST /auth/login', role: 'api', aiEdit: now });
put('dec01', 'note', 1000, 0, 200, 150, { text: 'Cloud-Speicherstände?', role: 'decision', props: { state: 'offen', reason: 'Kosten unklar' } });
put('dec02', 'note', 1000, 200, 200, 150, { text: 'SQLite statt Postgres', role: 'decision', props: { state: 'entschieden' } });
put('term01', 'note', 1300, 0, 200, 150, { text: 'Quest', role: 'term', props: { meaning: 'Aufgabe mit Belohnung' } });
put('hint01', 'note', 1300, 200, 200, 150, { text: 'Nie Volumes prunen', role: 'hint', props: { weight: 'Kritisch' }, verified: { name: 'Mia', at: now - 200 * DAY } }, now - 300 * DAY);
put('loose01', 'note', 1600, 0, 200, 150, { text: 'Lose Idee über Sprünge' });
put('line01', 'line', 0, 0, 1, 1, { from: 'api01', to: 'auth01', rel: 'calls' });

test('Prüfstand: geprüft, ungeprüft (KI), seit Prüfung geändert, Prüfung veraltet', () => {
  const st = presetCopy('software');
  const item = (data: Record<string, unknown>) => ({ id: 'x', type: 'note' as const, x: 0, y: 0, w: 1, h: 1, z: 0, data });
  assert.equal(checkOf(item({ verified: { at: now } }), { version: now - 10_000, actor: null, at: now - 10_000 }, st, now), 'geprüft');
  assert.equal(checkOf(item({ verified: { at: now - 10_000 }, aiEdit: now }), undefined, st, now), 'ungeprüft (KI)');
  assert.equal(checkOf(item({ verified: { at: now - 10_000 } }), { version: now, actor: 'Ben', at: now }, st, now), 'seit Prüfung geändert');
  assert.equal(checkOf(item({ verified: { at: now - 100 * DAY } }), undefined, st, now), 'Prüfung veraltet');
  assert.equal(checkOf(item({}), undefined, st, now), null);
  // KIs und die API lesen den Prüfstand auf Englisch
  assert.equal(checkText('ungeprüft (KI)'), 'unverified (AI)');
  assert.equal(checkText(null), undefined);
});

test('Briefing: Beschreibung, Aufbau, Entscheidungen, Begriffe, Hinweise, Rahmen – mit Prüfstand', () => {
  const { text, data } = buildBriefing('team01');
  // Der Text ist englisch (für KIs); Namen aus Board und Struktur (hier die englische Vorlage) bleiben, wie sie sind
  assert.match(text, /^# Project briefing: Spielestudio\n/);
  assert.match(text, /## What this is about\nEin Plattformer für Handys\./);
  assert.match(text, /### Module \(1\)\n- Anmeldung \[auth01 · Projektkarte\] · done – Konten und Sitzungen · verified/);
  assert.match(text, /### Interface \(1\)\n- POST \/auth\/login \[api01 · Projektkarte\] · unverified \(AI\)/);
  assert.match(text, /## Open decisions \(1\)\n- Cloud-Speicherstände\? \[dec01/);
  assert.match(text, /Decided \(1\): SQLite statt Postgres \[dec02\]/);
  assert.match(text, /- Quest: Aufgabe mit Belohnung/);
  // Auswahl-Werte der Vorlage (gespeichert „Kritisch“) stehen im englischen Text als englischer Text
  assert.match(text, /Nie Volumes prunen .*Importance: Critical · verification outdated/);
  assert.match(text, /Frame “Login-Flow” \[frame01\], 2 items: Wie man sich anmeldet\. \(content changed since the summary\)/);
  // Lose Notizen ohne Art erscheinen nicht einzeln, Pfeile nie
  assert.doesNotMatch(text, /Lose Idee/);
  assert.equal((data.counts as any).structured, 6);
  assert.equal((data.trust as any).verified, 1);
  assert.equal((data.trust as any).verificationOutdated, 1);
});

test('Briefing: Woran gerade gearbeitet wird, Aktivität zusammengefasst, kein Null-Prüfstand ohne Arten', () => {
  run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'mia', 'Mia', 'x', '#fff', ?)", now);
  run("INSERT INTO tasks (id, team_id, title, status, assignee_id, created_at, updated_at) VALUES ('task01', 'team01', 'Login-Seite bauen', 'doing', 'user01', ?, ?)", now, now);
  run("INSERT INTO tasks (id, team_id, title, status, created_at, updated_at) VALUES ('task02', 'team01', 'Texte prüfen', 'review', ?, ?)", now, now);
  const act = (kind: string, text: string, at: number) =>
    run("INSERT INTO activity (team_id, board_id, user_id, actor, category, kind, text, created_at) VALUES ('team01', 'board01', 'user01', 'Mia', 'items', ?, ?, ?)", kind, text, at);
  act('items.changed', 'hat im Bereich „Projektkarte“ 1 Element bearbeitet', now - 300_000);
  act('items.changed', 'hat im Bereich „Projektkarte“ 2 Elemente bearbeitet', now - 200_000);
  act('items.changed', 'hat im Bereich „Projektkarte“ 1 Element bearbeitet', now - 100_000);
  act('board.created', 'hat den Bereich „Ideen“ angelegt', now);
  // Übersetzbar gespeicherte Einträge erscheinen auf Englisch, ältere fertige Texte so, wie sie sind
  run("INSERT INTO activity (team_id, board_id, user_id, actor, category, kind, text, meta, created_at) VALUES ('team01', 'board01', 'user01', 'Ben', 'boards', 'board.created', 'hat den Bereich „Skizzen“ angelegt', ?, ?)",
    JSON.stringify({ i18n: { key: 'server-content:activity.boardCreated', params: { board: 'Skizzen' } } }), now + 1);
  const { text } = buildBriefing('team01');
  assert.match(text, /- In progress \(1\): Login-Seite bauen \(Mia\)/);
  assert.match(text, /- In review \(1\): Texte prüfen/);
  assert.match(text, /Ben created the board “Skizzen”\n/);
  assert.match(text, /Mia hat den Bereich „Ideen“ angelegt\n- .* Mia changed items several times on the board “Projektkarte” \(3×, /);

  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team02', 'Ohne Struktur', 'inv0002', ?)", now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board02', 'team02', 'Skizzen', ?, ?)", now, now);
  const empty = buildBriefing('team02').text;
  assert.match(empty, /Verification: No items with a kind yet\./);
  assert.match(empty, /No project description yet/);

  // Bereich ohne Rahmen: die ersten Einträge in Leserichtung; Rahmen mit nichtssagender Beschreibung: ihr Inhalt
  const put2 = (id: string, type: string, x: number, y: number, w: number, h: number, data: Record<string, unknown>) =>
    run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', 'board02', id, type, x, y, w, h, JSON.stringify(data), now, now);
  put2('w2', 'note', 0, 300, 200, 100, { text: 'Rollen: Leser, Personal' });
  put2('w1', 'text', 0, 0, 400, 60, { text: 'Hier anfangen' });
  assert.match(buildBriefing('team02').text, /- Content: Hier anfangen · Rollen: Leser, Personal/);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board03', 'team02', 'Technik', ?, ?)", now, now);
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', 'board03', 'lane1', 'frame', 0, 0, 600, 300,
    JSON.stringify({ title: 'Fach-Module', desc: 'Bahn „Fach-Module“ im Ablauf „Backend“: alle Schritte, die hier liegen, gehören zu Fach-Module.' }), now, now);
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', 'board03', 'mod1', 'shape', 20, 40, 160, 80, JSON.stringify({ text: 'Ausleihen' }), now, now);
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', 'board03', 'mod2', 'shape', 220, 40, 160, 80, JSON.stringify({ text: 'Mahnungen' }), now, now);
  assert.match(buildBriefing('team02').text, /Frame “Fach-Module” \[lane1\], 2 items: no summary, contains: Ausleihen, Mahnungen/);
});

test('Datei → Baustein: Pfade lesen, genau vor Ordner, absolute Pfade, Regeln und Aufgaben dazu', async () => {
  const { codePaths, pathScore, lookupFiles, buildProjectMap } = await import('../server/briefing.ts');
  const { connectionsOf } = await import('../server/ai-tools.ts');
  assert.deepEqual(codePaths('server/auth.ts:59, `server/routes.ts` ./src/state/'), ['server/auth.ts', 'server/routes.ts', 'src/state/']);
  assert.deepEqual(codePaths('https://example.com/x.ts siehe Doku'), []);
  assert.equal(pathScore('server/auth.ts', 'server/auth.ts'), 1000);
  assert.equal(pathScore('C:\\work\\projekte\\app\\server\\auth.ts', 'server/auth.ts'), 1000);
  assert.ok(pathScore('server/export/pdf.ts', 'server/export/') > 100);
  assert.ok(pathScore('server/export/pdf.ts', 'server/export/') > pathScore('server/export/pdf.ts', 'server/'));
  assert.equal(pathScore('server', 'server/auth.ts'), 10);
  assert.equal(pathScore('server/authx.ts', 'server/auth.ts'), 0);

  // Modul „Anmeldung“ mit Code-Pfad, ein Hinweis im selben Rahmen, eine offene Aufgabe am Modul
  run('UPDATE items SET data = json_set(data, \'$.props\', json(?)) WHERE id = ?', JSON.stringify({ code: 'server/auth.ts, server/session/' }), 'auth01');
  run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at) VALUES ('board01', 'hint02', 'note', 400, 300, 200, 150, 0, ?, ?)",
    JSON.stringify({ text: 'Nie Passwörter loggen', role: 'hint', props: { weight: 'Kritisch' } }), now);
  run("INSERT INTO task_refs (task_id, board_id, item_id, created_at) VALUES ('task01', 'board01', 'auth01', ?)", now);
  const found = lookupFiles('team01', ['D:\\repo\\server\\auth.ts', 'server/session/store.ts', 'gibt/es/nicht.ts'], connectionsOf);
  assert.match(found.text, /## D:\\repo\\server\\auth\.ts\nBelongs to: Module Anmeldung \[auth01 · Projektkarte\]/);
  assert.match(found.text, /Frame: “Login-Flow”/);
  assert.match(found.text, /Connections: ← calls “POST \/auth\/login” \(Interface\)/);
  assert.match(found.text, /Rules and decisions: Hint “Nie Passwörter loggen” \[hint02\]/);
  assert.match(found.text, /Open tasks: “Login-Seite bauen” \(doing\)/);
  assert.match(found.text, /## server\/session\/store\.ts\nInside the building block: Module Anmeldung/);
  assert.match(found.text, /## gibt\/es\/nicht\.ts\nNo building block on the board refers to this file/);

  const map = buildProjectMap('team01');
  assert.match(map, /^<!-- Generated by Incuzio on /);
  assert.match(map, /# Project map: Spielestudio/);
  assert.match(map, /## File → building block \(2\)/);
  assert.match(map, /\| `server\/auth\.ts` \| Anmeldung \| Module \| Projektkarte \| verified \|/);
});

test('MCP: Briefing und Suche gehen ohne board_id, Werkzeuge für einen Bereich verlangen ihn', async () => {
  const { mcpToolDocs } = await import('../server/mcp.ts');
  const req = (name: string) => mcpToolDocs().find((t) => t.name === name)!.schema.required ?? [];
  assert.ok(!req('incuzio_get_briefing').includes('board_id'));
  assert.ok(!req('incuzio_search_items').includes('board_id'));
  assert.ok(req('incuzio_read_board').includes('board_id'));
  assert.ok(req('incuzio_get_item').includes('board_id'));
});

test('Suche: Text in Originalschreibweise, Art, Status, Fehler bei unbekannter Art', () => {
  const byText = searchItems('team01', { text: 'SPRÜNGE' });
  assert.equal(byText.data.total, 1);
  assert.equal((byText.data.items as any[])[0].snippet, 'Lose Idee über Sprünge');
  const byRole = searchItems('team01', { roles: ['Decision'] });
  assert.deepEqual((byRole.data.items as any[]).map((i) => i.id).sort(), ['dec01', 'dec02']);
  const byState = searchItems('team01', { state: 'done' });
  assert.deepEqual((byState.data.items as any[]).map((i) => i.id), ['auth01']);
  assert.equal((byState.data.items as any[])[0].frame.title, 'Login-Flow');
  assert.equal((byState.data.items as any[])[0].check, 'verified');
  assert.throws(() => searchItems('team01', { roles: ['Gibtsnicht'] }), /is not a kind/);
  assert.throws(() => searchItems('team01', {}), /text, roles or state/);
});
