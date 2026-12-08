// Tests für Auswahl-Werte der Vorlagen in Texten für KIs und die REST-API (Bewegung, Stufe C): `npm test`.
// Gespeichert sind die Werte als deutsche Kennungen („entschieden“, „Kritisch“). get_structure und GET /api/v1/structure
// liefern dazu `labels`, Briefing, „Datei nachschlagen“ und Code-Landkarte schreiben den englischen Text – die Daten
// (props) bleiben roh. Eigene Datenbank in einem frischen Ordner, GitHub ist nicht eingerichtet, nichts geht ins Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-option-text-test-'));
for (const k of Object.keys(process.env)) if (k.startsWith('GITHUB_')) delete process.env[k];
const realFetch = globalThis.fetch;
// Sicherheitsnetz: Kein Test fragt draußen an (die eigenen Anfragen an den Test-Server gehen an 127.0.0.1)
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url).startsWith('http://127.0.0.1:')) return realFetch(url, init);
  throw new Error('kein Netz im Test');
}) as typeof fetch;

const { db, get, run } = await import('../server/db.ts');
const { optionText, optionLabels, withOptionLabels } = await import('../server/option-text.ts');
const { buildBriefing, lookupFiles } = await import('../server/briefing.ts');
const { connectionsOf, runTool } = await import('../server/ai-tools.ts');
const cm = await import('../server/codemap.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');
const { presetCopy, structureBrief } = await import('../shared/structure.ts');

const app = express();
app.use(langMiddleware);
app.use('/api/v1', v1);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => {
  server.close();
  db.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

const now = Date.now();
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Spielestudio', 'inv0001', ?)", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Projektkarte', ?, ?)", now, now);
const put = (id: string, type: string, x: number, y: number, w: number, h: number, data: Record<string, unknown>) =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', 'board01', id, type, x, y, w, h, JSON.stringify(data), now, now);
put('frame01', 'frame', 0, 0, 800, 600, { title: 'Anmeldung' });
put('mod01', 'shape', 50, 80, 160, 80, { text: 'Sitzungen', role: 'module', props: { code: 'server/auth.ts' } });
put('dec01', 'note', 300, 80, 200, 150, { text: 'Sitzungen im Speicher', role: 'decision', props: { state: 'entschieden', reason: 'Einfach' } });
put('hint01', 'note', 1000, 0, 200, 150, { text: 'Steht im Wiki', role: 'hint', props: { weight: 'Info' } });
put('hint02', 'note', 1000, 200, 200, 150, { text: 'Nie Passwörter loggen', role: 'hint', props: { weight: 'Kritisch' } });
put('hint03', 'note', 1000, 400, 200, 150, { text: 'Tests vor dem Merge', role: 'hint', props: { weight: 'Wichtig' } });
put('goal01', 'note', 1300, 0, 200, 150, { text: 'Anmelden mit Konto', role: 'goal', props: { priority: 'hoch' } });

const sha256hex = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
run('INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)', 'key001', 'team01', 'Bot', sha256hex('qb_test_team01'), 'qb_test', now);
async function rest(url: string, lang: string) {
  const res = await fetch(`${origin}/api/v1${url}`, { headers: { Authorization: 'Bearer qb_test_team01', 'X-Lang': lang } });
  return { status: res.status, body: await res.json() };
}
type Field = { name: string; type: string; options?: string[]; labels?: Record<string, string>; required?: boolean };
const fieldsOf = (body: { kinds: { id: string; fields: Field[] }[] }, kind: string) => body.kinds.find((k) => k.id === kind)!.fields;

test('optionText und optionLabels: Text der Vorlage, sonst unverändert', () => {
  assert.equal(optionText('en', 'Kritisch'), 'Critical');
  assert.equal(optionText('tr', 'entschieden'), 'karar verildi');
  assert.equal(optionText('de', 'Datei-Ablage'), 'Datei-Ablage');
  assert.equal(optionText('xx', 'offen'), 'open', 'unbekannte Sprache → Englisch');
  assert.equal(optionText('en', 'Prio A'), 'Prio A', 'eigener Wert eines Teams bleibt');
  // Nur Auswahl-Felder, nur Werte mit eigenem Text
  assert.deepEqual(optionLabels('en', { type: 'select', options: ['Prio A', 'offen', 'Info'] }), { offen: 'open' });
  assert.equal(optionLabels('en', { type: 'select', options: ['Info', 'REST'] }), undefined, 'gleicher Text → keine Beschriftung');
  assert.equal(optionLabels('en', { type: 'text', options: ['offen'] }), undefined);
  assert.equal(optionLabels('de', { type: 'select', options: ['offen', 'entschieden'] }), undefined);
  // structureBrief bleibt unverändert, die Kurzfassung bekommt labels hinter options
  const brief = structureBrief(presetCopy('software', 'en'));
  const before = JSON.stringify(brief);
  const out = withOptionLabels(brief, 'en');
  assert.equal(JSON.stringify(brief), before, 'Eingabe nicht verändert');
  const state = fieldsOf(out, 'decision')[0] as Field;
  assert.deepEqual(Object.keys(state), ['name', 'type', 'options', 'labels', 'required']);
  assert.deepEqual(state.options, ['offen', 'entschieden', 'verworfen']);
});

test('get_structure: labels auf Englisch, options roh, nur an Auswahl-Feldern', async () => {
  const out = await runTool('get_structure', {}, { teamId: 'team01', boardId: 'board01', userId: null, actor: 'Bot (API)', via: 'api', images: { count: 0, bytes: 0 }, lang: 'tr' });
  assert.ok(!out.error, String(out.content));
  const data = JSON.parse(String(out.content));
  assert.deepEqual(fieldsOf(data, 'decision')[0], {
    name: 'State', type: 'select', options: ['offen', 'entschieden', 'verworfen'], labels: { offen: 'open', entschieden: 'decided', verworfen: 'rejected' }, required: true,
  });
  assert.deepEqual(fieldsOf(data, 'hint')[0].labels, { Wichtig: 'Important', Kritisch: 'Critical' });
  assert.deepEqual(fieldsOf(data, 'api')[0].labels, { Funktion: 'Function', Datei: 'File', Sonstiges: 'Other' });
  assert.deepEqual(fieldsOf(data, 'goal')[0].labels, { hoch: 'high', mittel: 'medium', niedrig: 'low' });
  for (const k of data.kinds) for (const f of k.fields) if (f.type !== 'select') assert.equal(f.labels, undefined, `${k.id}.${f.name}`);
  assert.equal(fieldsOf(data, 'decision')[0].name, 'State', 'Namen bleiben englisch wie bisher');
});

test('GET /api/v1/structure: labels in der Sprache der Anfrage – auf Deutsch keine', async () => {
  const tr = await rest('/structure', 'tr');
  assert.equal(tr.status, 200);
  assert.deepEqual(fieldsOf(tr.body, 'decision')[0].labels, { offen: 'açık', entschieden: 'karar verildi', verworfen: 'reddedildi' });
  assert.deepEqual(fieldsOf(tr.body, 'decision')[0].options, ['offen', 'entschieden', 'verworfen']);
  assert.deepEqual(fieldsOf(tr.body, 'store')[0].labels, { Datenbank: 'Veritabanı', Tabelle: 'Tablo', 'Datei-Ablage': 'Dosya deposu', Cache: 'Önbellek', Sonstiges: 'Diğer' });
  const en = await rest('/structure', 'en');
  assert.deepEqual(fieldsOf(en.body, 'hint')[0].labels, { Wichtig: 'Important', Kritisch: 'Critical' });
  assert.equal(typeof en.body.reviewAfterDays, 'number');
  const de = await rest('/structure', 'de');
  for (const k of de.body.kinds) for (const f of k.fields) assert.equal(f.labels, undefined, `${k.id}.${f.name}`);
});

test('Briefing: Auswahl-Werte als englischer Text, Sortierung und gespeicherte Werte roh', () => {
  const { text, data } = buildBriefing('team01');
  assert.match(text, /- Nie Passwörter loggen \[hint02 · Projektkarte\] · Importance: Critical/);
  assert.match(text, /- Tests vor dem Merge \[hint03 · Projektkarte\] · Importance: Important/);
  assert.match(text, /- Anmelden mit Konto \[goal01 · Projektkarte\] · Priority: high/);
  assert.doesNotMatch(text, /Kritisch|Wichtig|Priority: hoch/);
  // Wichtigkeit sortiert weiter nach dem gespeicherten Wert: Kritisch, Wichtig, Info
  assert.deepEqual((data.hints as { id: string }[]).map((h) => h.id), ['hint02', 'hint03', 'hint01']);
  assert.deepEqual((data.hints as { props?: Record<string, string> }[])[0].props, { Importance: 'Critical' });
  // Gespeichert bleibt der Rohwert, get_item liest ihn so
  const stored = JSON.parse(get<{ data: string }>("SELECT data FROM items WHERE id = 'hint02'")!.data);
  assert.equal(stored.props.weight, 'Kritisch');
});

test('Datei nachschlagen: Stand einer Entscheidung als englischer Text', () => {
  const found = lookupFiles('team01', ['server/auth.ts'], connectionsOf);
  assert.match(found.text, /Rules and decisions: Decision “Sitzungen im Speicher” \[dec01\] \(decided\) – Einfach/);
  assert.doesNotMatch(found.text, /entschieden/);
});

test('Code-Landkarte: Entscheidungen zur Datei mit englischem Stand, in den Daten roh', async () => {
  const graph = cm.analyzeFiles([{ path: 'server/auth.ts', text: 'export function login() {\n  return true;\n}\n' }]);
  run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', 1)");
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team01', 77, 'studio', 'user01', ?)", now);
  run("INSERT INTO github_repos (team_id, repo_id, full_name, default_branch, private, head_sha, tree, tree_at) VALUES ('team01', 501, 'studio/spiel', 'main', 1, 'aaa111', ?, ?)", JSON.stringify([['server/auth.ts', 40]]), now);
  run("INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, at) VALUES ('team01', 501, 'aaa111', ?, 'ready', ?)", JSON.stringify(graph), now);
  const info = cm.codeFileInfo('team01', 'server/auth.ts')!;
  assert.deepEqual(info.decisions.map((d) => [d.id, d.state]), [['dec01', 'entschieden']]);
  const file = cm.aiCodeMap('team01', { path: 'server/auth.ts' });
  assert.match(file.text, /Decisions about it: “Sitzungen im Speicher” \(decided\) \[dec01\]/);
  assert.doesNotMatch(file.text, /entschieden/);
});
