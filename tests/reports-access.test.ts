// Berichte über die Zugänge von außen: REST v1 (/api/v1/reports) und MCP (/mcp) mit Team-Schlüsseln (qb_…) und
// persönlichen KI-Verbindungen (qba_…) – die Rechte-Tabelle der Berichte für jeden Zugang, Sprache, Formate und
// Ratenbremsen. `npm test`. Die Datenbank liegt in einem frischen Ordner, der Server hört nur auf 127.0.0.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-reports-access-test-'));
const { get, run } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');
const { mcp } = await import('../server/mcp.ts');

const app = express();
app.use(langMiddleware);
app.use('/api/v1', v1);
app.use('/mcp', mcp);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const clients: Client[] = [];
test.after(async () => {
  for (const c of clients) await c.close().catch(() => {});
  server.closeAllConnections();
  server.close();
});

// ───────── Daten ─────────

const now = Date.now();
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
for (const [id, name] of [['user01', 'Mia'], ['user02', 'Ben'], ['user03', 'Eve']]) {
  run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES (?, ?, ?, 'x', '#fff', 1)", id, name.toLowerCase(), name);
}
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Studio', 'inv0001', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team02', 'Fremd', 'inv0002', 1)");
for (const [team, user, role] of [['team01', 'user01', 'owner'], ['team01', 'user02', 'member'], ['team02', 'user03', 'owner']]) {
  run('INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, ?, 1)', team, user, role);
}
run("INSERT INTO sprints (id, team_id, name, goal, start_date, end_date, status, created_at) VALUES ('sprint0001', 'team01', 'Sprint 1', '', '2026-12-01', '2026-12-14', 'active', 1)");
for (let i = 0; i < 4; i++) {
  run(
    `INSERT INTO tasks (id, team_id, title, description, status, priority, label, sprint_id, created_by, created_at, updated_at, done_at, num, position)
     VALUES (?, 'team01', ?, '', ?, 'medium', '', 'sprint0001', 'user01', ?, ?, ?, ?, ?)`,
    `task0${i}`, `Aufgabe ${i}`, i < 2 ? 'done' : 'todo', now - 86_400_000, now, i < 2 ? now - 3_600_000 : null, i + 1, i,
  );
}

// Team-Schlüssel: mit und ohne Lösch-Erlaubnis, einer im fremden Team, je einer für die beiden Ratenbremsen
const key = (id: string, team: string, name: string, token: string, canDelete: boolean) =>
  run('INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_at, can_delete) VALUES (?, ?, ?, ?, ?, ?, ?)', id, team, name, sha(token), 'qb_test', now, canDelete ? 1 : 0);
key('key001', 'team01', 'Lese-Bot', 'qb_test_read', false);
key('key002', 'team01', 'Putz-Bot', 'qb_test_delete', true);
key('key003', 'team02', 'Fremd-Bot', 'qb_test_foreign', true);
key('key004', 'team01', 'Flut-Bot', 'qb_test_flood', false);
key('key005', 'team01', 'Datei-Bot', 'qb_test_files', false);
// Persönliche KI-Verbindungen (wie nach der OAuth-Anmeldung): Mia (owner) und Ben (member) mit Lösch-Erlaubnis, Ben auch ohne
const connection = (id: string, user: string, canDelete: boolean, token: string) => {
  run("INSERT INTO ai_connections (id, user_id, team_id, client_id, client_name, label, can_delete, created_at) VALUES (?, ?, 'team01', 'client01', 'Claude', 'Claude', ?, ?)", id, user, canDelete ? 1 : 0, now);
  run("INSERT INTO oauth_tokens (hash, connection_id, kind, expires_at, created_at) VALUES (?, ?, 'access', ?, ?)", sha(token), id, now + 3_600_000, now);
};
connection('conn01', 'user01', true, 'qba_test_mia');
connection('conn02', 'user02', true, 'qba_test_ben');
connection('conn03', 'user02', false, 'qba_test_ben_readonly');

// ───────── Helfer ─────────

async function call(method: string, url: string, { token = 'qb_test_read', lang = 'en', body }: { token?: string; lang?: string; body?: unknown } = {}) {
  const res = await fetch(`${origin}/api/v1${url}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Lang': lang, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const type = res.headers.get('content-type') ?? '';
  const raw = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type, headers: res.headers, raw, body: type.includes('json') ? JSON.parse(raw.toString('utf8')) : raw.toString('utf8') };
}

async function mcpClient(token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
  const client = new Client({ name: 'reports-access-test', version: '1.0.0' });
  await client.connect(transport);
  clients.push(client);
  return client;
}
type CallResult = { content?: { type: string; text?: string }[]; isError?: boolean };
const textOf = (r: unknown) => ((r as CallResult).content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const savedId = (text: string) => /^Saved as report (\S+)/.exec(text)?.[1] ?? assert.fail(`keine ID in: ${text.slice(0, 120)}`);
const reportCount = () => get<{ n: number }>("SELECT COUNT(*) AS n FROM reports WHERE team_id = 'team01'")!.n;

// ───────── REST v1 ─────────

test('REST: erstellen mit Dokument in der Sprache der Anfrage, Team-Schlüssel ohne Person', async () => {
  const res = await call('POST', '/reports', { lang: 'de', body: { kind: 'sprint' } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const r = res.body.report;
  assert.deepEqual([r.kind, r.title, r.customTitle, r.via, r.createdBy, r.actor, r.can], ['sprint', 'Sprint-Bericht: Sprint 1', false, 'api', null, 'Lese-Bot (API)', { delete: false }]);
  assert.equal(r.url, `${origin}/t/team01/reports/${r.id}`);
  assert.equal(res.body.doc.title, 'Sprint-Bericht: Sprint 1');
  assert.ok(res.body.doc.sections.length > 0);
  const row = get<{ created_by: string | null; via: string }>('SELECT created_by, via FROM reports WHERE id = ?', r.id)!;
  assert.deepEqual([row.created_by, row.via], [null, 'api']);

  // Mit Lösch-Erlaubnis darf der Schlüssel jeden Bericht seines Teams löschen
  const own = await call('POST', '/reports', { token: 'qb_test_delete', body: { kind: 'weekly', title: 'Woche „mit“ Titel', note: 'Fazit gleich dabei.' } });
  assert.equal(own.status, 201);
  assert.deepEqual([own.body.report.title, own.body.report.customTitle, own.body.report.note, own.body.report.noteBy, own.body.report.can], ['Woche „mit“ Titel', true, 'Fazit gleich dabei.', 'Putz-Bot (API)', { delete: true }]);
});

test('REST: Fehler 400 in der Sprache der Anfrage', async () => {
  const before = reportCount();
  const cases: [unknown, string, RegExp][] = [
    [{}, 'en', /kind/],
    [{ kind: 'halb' }, 'en', /kind/],
    [{ kind: 'sprint', extra: 1 }, 'en', /extra/],
    [{ kind: 'project', title: 'x'.repeat(121) }, 'de', /^Der Titel darf höchstens 120 Zeichen lang sein\.$/],
    [{ kind: 'project', note: 'x'.repeat(4001) }, 'tr', /4000/],
    [{ kind: 'sprint', sprint: 'unbekannt01' }, 'de', /^Diesen Sprint gibt es in diesem Team nicht\.$/],
    [{ kind: 'weekly', week: 'gestern' }, 'en', /^Give the week as current, last or a date \(YYYY-MM-DD\)\.$/],
  ];
  for (const [body, lang, error] of cases) {
    const res = await call('POST', '/reports', { lang, body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(res.body.error, error, JSON.stringify(body));
  }
  assert.equal(reportCount(), before, 'nichts gespeichert');
});

test('REST: Liste mit Filter, Weiterblättern und Rechten je Bericht', async () => {
  const all = await call('GET', '/reports', { token: 'qb_test_delete' });
  assert.equal(all.status, 200);
  assert.ok(all.body.reports.length >= 2);
  assert.ok(all.body.reports.every((r: { can: { delete: boolean }; facts?: unknown }) => r.can.delete === true && r.facts === undefined));
  assert.ok((await call('GET', '/reports')).body.reports.every((r: { can: { delete: boolean } }) => r.can.delete === false), 'ohne Lösch-Erlaubnis');
  const weekly = await call('GET', '/reports?kind=weekly');
  assert.deepEqual(weekly.body.reports.map((r: { kind: string }) => r.kind), ['weekly']);
  const page = await call('GET', '/reports?limit=1');
  assert.deepEqual([page.body.reports.length, page.body.more], [1, true]);
  const next = await call('GET', `/reports?limit=1&before=${page.body.reports[0].createdAt}`);
  assert.notEqual(next.body.reports[0]?.id, page.body.reports[0].id);
  const wrong = await call('GET', '/reports?kind=halb', { lang: 'de' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /^Wähle die Art des Berichts: sprint, weekly, project\.$/);
  assert.deepEqual((await call('GET', '/reports', { token: 'qb_test_foreign' })).body.reports, [], 'fremdes Team sieht nichts');
});

test('REST: lesen als JSON, Markdown und PDF – fremde und unbekannte Berichte 404', async () => {
  const id = (await call('GET', '/reports?kind=sprint')).body.reports[0].id;
  const json = await call('GET', `/reports/${id}`, { lang: 'tr' });
  assert.equal(json.status, 200);
  assert.deepEqual([json.body.report.id, json.body.facts.v, json.body.facts.kind, json.body.facts.sprint.name], [id, 1, 'sprint', 'Sprint 1']);
  assert.equal(json.body.doc.title, json.body.report.title, 'Dokument und Titel in derselben Sprache');
  assert.notEqual(json.body.doc.title, (await call('GET', `/reports/${id}`, { lang: 'en' })).body.doc.title);

  const md = await call('GET', `/reports/${id}?format=md`, { lang: 'de' });
  assert.equal(md.status, 200);
  assert.equal(md.type, 'text/markdown; charset=utf-8');
  assert.equal(md.headers.get('x-report-kind'), 'sprint');
  assert.equal(md.headers.get('cache-control'), 'no-store');
  assert.match(md.headers.get('content-disposition') ?? '', /^attachment; filename="[\x20-\x7e]+\.md"; filename\*=UTF-8''/);
  assert.ok(md.body.startsWith('# Sprint-Bericht: Sprint 1\n'), md.body.slice(0, 80));

  const pdf = await call('GET', `/reports/${id}?format=pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.raw.subarray(0, 5).toString('latin1'), '%PDF-');

  const xml = await call('GET', `/reports/${id}?format=xml`);
  assert.equal(xml.status, 400);
  assert.match(xml.body.error, /json, md, pdf/);
  for (const [token, lang, text] of [['qb_test_foreign', 'en', 'Report not found'], ['qb_test_read', 'de', 'Bericht nicht gefunden']] as const) {
    const missing = await call('GET', `/reports/${token === 'qb_test_read' ? 'gibtesnicht1' : id}`, { token, lang });
    assert.deepEqual([missing.status, missing.body.error], [404, text]);
  }
  assert.equal((await call('GET', '/reports/..%2Fx')).status, 404);
});

test('REST: Titel in derselben Locale wie das Dokument – regionales Englisch (en-GB 07/12 statt 12/07)', async () => {
  const gb = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(`${origin}/api/v1${url}`, {
      method,
      headers: { Authorization: 'Bearer qb_test_delete', 'X-Lang': 'en', 'Accept-Language': 'en-GB,en;q=0.9', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  };
  const created = await gb('POST', '/reports', { kind: 'weekly', week: 'current' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { report, doc } = created.body;
  assert.equal(report.title, doc.title, 'Titel und Dokument gleich');
  const us = (await call('GET', `/reports/${report.id}`, { token: 'qb_test_delete' })).body.report.title;
  assert.notEqual(report.title, us, `en-GB „${report.title}“ und en-US „${us}“`);
  const listed = (await gb('GET', '/reports?kind=weekly')).body.reports.find((r: { id: string }) => r.id === report.id);
  const read = (await gb('GET', `/reports/${report.id}`)).body;
  const patched = (await gb('PATCH', `/reports/${report.id}`, { note: 'Passt.' })).body.report;
  const deleted = (await gb('DELETE', `/reports/${report.id}`)).body.deleted[0];
  assert.deepEqual([listed.title, read.report.title, read.doc.title, patched.title, deleted.title], Array(5).fill(report.title));
});

test('REST: Titel und Fazit ändern', async () => {
  const id = (await call('GET', '/reports?kind=sprint')).body.reports[0].id;
  const res = await call('PATCH', `/reports/${id}`, { body: { note: 'Gut gelaufen.', title: 'Mein Sprint' } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.report.note, res.body.report.noteBy, res.body.report.title, res.body.report.customTitle], ['Gut gelaufen.', 'Lese-Bot (API)', 'Mein Sprint', true]);
  const back = await call('PATCH', `/reports/${id}`, { lang: 'de', body: { title: '' } });
  assert.deepEqual([back.body.report.title, back.body.report.customTitle], ['Sprint-Bericht: Sprint 1', false]);
  const nothing = await call('PATCH', `/reports/${id}`, { lang: 'de', body: {} });
  assert.deepEqual([nothing.status, nothing.body.error], [400, 'Gib einen neuen Titel oder ein Fazit an.']);
  assert.equal((await call('PATCH', `/reports/${id}`, { body: { kind: 'weekly' } })).status, 400, 'Art lässt sich nicht ändern');
  assert.equal((await call('PATCH', `/reports/${id}`, { token: 'qb_test_foreign', body: { note: 'x' } })).status, 404);
});

test('REST: löschen nur mit Lösch-Erlaubnis und im eigenen Team', async () => {
  const id = (await call('POST', '/reports', { body: { kind: 'project' } })).body.report.id;
  const denied = await call('DELETE', `/reports/${id}`, { lang: 'de' });
  assert.equal(denied.status, 403);
  assert.ok(get('SELECT id FROM reports WHERE id = ?', id));
  assert.equal((await call('DELETE', `/reports/${id}`, { token: 'qb_test_foreign' })).status, 404);
  const ok = await call('DELETE', `/reports/${id}`, { token: 'qb_test_delete', lang: 'de' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.deleted.length, 1);
  assert.deepEqual([ok.body.deleted[0].id, ok.body.deleted[0].kind], [id, 'project']);
  assert.match(ok.body.deleted[0].title, /^Projektstand /, 'Titel in der Sprache der Anfrage');
  assert.equal(get('SELECT id FROM reports WHERE id = ?', id), undefined);
  assert.equal((await call('GET', `/reports/${id}`)).status, 404);
  const act = get<{ actor: string; meta: string }>("SELECT actor, meta FROM activity WHERE kind = 'report.deleted' ORDER BY id DESC LIMIT 1")!;
  assert.equal(act.actor, 'Putz-Bot (API)');
  assert.equal(JSON.parse(act.meta).path, '/t/team01/reports');
});

test('REST: Ratenbremsen – 20 Berichte und 20 Dateien pro Minute und Schlüssel', async () => {
  for (let i = 0; i < 20; i++) assert.equal((await call('POST', '/reports', { token: 'qb_test_flood', body: { kind: 'project' } })).status, 201, `Bericht ${i + 1}`);
  const blocked = await call('POST', '/reports', { token: 'qb_test_flood', lang: 'de', body: { kind: 'project' } });
  assert.deepEqual([blocked.status, blocked.body.error], [429, 'Zu viele Berichte in kurzer Zeit – warte einen Moment.']);
  assert.equal((await call('GET', '/reports', { token: 'qb_test_flood' })).status, 200, 'Lesen geht weiter');

  const id = (await call('GET', '/reports?kind=project&limit=1')).body.reports[0].id;
  for (let i = 0; i < 20; i++) assert.equal((await call('GET', `/reports/${id}?format=md`, { token: 'qb_test_files' })).status, 200, `Datei ${i + 1}`);
  const files = await call('GET', `/reports/${id}?format=pdf`, { token: 'qb_test_files' });
  assert.equal(files.status, 429);
  assert.match(files.body.error, /20/);
  assert.equal((await call('GET', `/reports/${id}`, { token: 'qb_test_files' })).status, 200, 'JSON zählt nicht als Datei');
});

test('Ratenbremse nach Kennung des Schlüssels: gleichnamige Schlüssel bremsen sich nicht, REST und MCP teilen einen Topf', async () => {
  key('key006', 'team01', 'CI', 'qb_test_ci_a', false);
  key('key007', 'team01', 'CI', 'qb_test_ci_b', false);
  for (let i = 0; i < 20; i++) assert.equal((await call('POST', '/reports', { token: 'qb_test_ci_a', body: { kind: 'project' } })).status, 201, `Bericht ${i + 1}`);
  assert.equal((await call('POST', '/reports', { token: 'qb_test_ci_a', body: { kind: 'project' } })).status, 429);
  const twin = await call('POST', '/reports', { token: 'qb_test_ci_b', body: { kind: 'project' } });
  assert.equal(twin.status, 201, 'der zweite „CI“ hat seinen eigenen Topf');
  assert.equal(twin.body.report.actor, 'CI (API)');
  const viaMcp = await (await mcpClient('qb_test_ci_a')).callTool({ name: 'incuzio_create_report', arguments: { kind: 'project' } }) as CallResult;
  assert.equal(viaMcp.isError, true, 'über MCP derselbe, schon volle Topf');
  assert.match(textOf(viaMcp), /^Too many reports: at most 20 per minute/);

  // Gemischt: 10 über MCP, 10 über REST – der 21. ist auf beiden Wegen zu viel
  key('key008', 'team01', 'Topf-Bot', 'qb_test_pot', false);
  const pot = await mcpClient('qb_test_pot');
  for (let i = 0; i < 10; i++) savedId(textOf(await pot.callTool({ name: 'incuzio_create_report', arguments: { kind: 'project' } })));
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/reports', { token: 'qb_test_pot', body: { kind: 'project' } })).status, 201, `REST ${i + 1}`);
  assert.equal((await call('POST', '/reports', { token: 'qb_test_pot', body: { kind: 'project' } })).status, 429);
  assert.equal((await pot.callTool({ name: 'incuzio_create_report', arguments: { kind: 'project' } }) as CallResult).isError, true);
});

test('Statistik pro Person aus: keine Zahlen je Person in den Rohdaten – REST-JSON und MCP get_report', async () => {
  run("UPDATE tasks SET assignee_id = 'user02' WHERE id IN ('task00', 'task02')");
  run("UPDATE tasks SET assignee_id = 'user01' WHERE id = 'task01'");
  const id = (await call('POST', '/reports', { token: 'qb_test_delete', body: { kind: 'sprint' } })).body.report.id;
  try {
    const on = await call('GET', `/reports/${id}`);
    assert.ok(Array.isArray(on.body.facts.people) && on.body.facts.people.some((p: { name: string }) => p.name === 'Ben'), 'eingeschaltet: mit Personen');
    assert.ok(on.body.doc.sections.some((s: { id: string }) => s.id === 'people'));

    run("UPDATE teams SET stats_per_person = 0 WHERE id = 'team01'");
    const off = await call('GET', `/reports/${id}`);
    assert.equal(off.status, 200);
    assert.equal(off.body.facts.people, null, 'auch in alten Berichten ausgeblendet');
    assert.ok(!off.body.doc.sections.some((s: { id: string }) => s.id === 'people'));
    assert.doesNotMatch(JSON.stringify(off.body), /"name":"Ben","done"/);
    const md = await call('GET', `/reports/${id}?format=md`, { token: 'qb_test_delete' });
    assert.doesNotMatch(md.body, /^## By person/m);

    const client = await mcpClient('qb_test_delete');
    const json = textOf(await client.callTool({ name: 'incuzio_get_report', arguments: { id, format: 'json' } }));
    assert.equal(JSON.parse(json).people, null);
    assert.doesNotMatch(textOf(await client.callTool({ name: 'incuzio_get_report', arguments: { id } })), /^## By person/m);
  } finally {
    run("UPDATE teams SET stats_per_person = 1 WHERE id = 'team01'");
  }
  assert.ok(Array.isArray((await call('GET', `/reports/${id}`)).body.facts.people), 'wieder an: wieder da');
});

// ───────── MCP ─────────

test('MCP: Werkzeuge je nach Lösch-Erlaubnis – Team-Schlüssel und persönliche Verbindungen', async () => {
  const names = async (token: string) => (await (await mcpClient(token)).listTools()).tools.map((t) => t.name);
  const reading = ['incuzio_create_report', 'incuzio_get_report', 'incuzio_list_reports', 'incuzio_update_report'];
  for (const [token, canDelete] of [['qb_test_read', false], ['qb_test_delete', true], ['qba_test_ben', true], ['qba_test_ben_readonly', false]] as const) {
    const list = await names(token);
    for (const n of reading) assert.ok(list.includes(n), `${token}: ${n}`);
    assert.equal(list.includes('incuzio_delete_reports'), canDelete, token);
  }
});

test('MCP: persönliche Verbindung erstellt als die Person und löscht nur, was die Person darf', async () => {
  const ben = await mcpClient('qba_test_ben');
  const mia = await mcpClient('qba_test_mia');
  const key = await mcpClient('qb_test_delete');

  const benText = textOf(await ben.callTool({ name: 'incuzio_create_report', arguments: { kind: 'project', title: 'Bens Stand' } }));
  const benId = savedId(benText);
  assert.ok(benText.startsWith(`Saved as report ${benId} (${origin}/t/team01/reports/${benId}).`), benText.slice(0, 120));
  assert.match(benText, /\n\n# Bens Stand\nProject status · Team “Studio” · /);
  const benRow = get<{ created_by: string; actor: string; via: string }>('SELECT created_by, actor, via FROM reports WHERE id = ?', benId)!;
  assert.deepEqual([benRow.created_by, benRow.actor, benRow.via], ['user02', 'Claude (Ben)', 'api']);
  const miaId = savedId(textOf(await mia.callTool({ name: 'incuzio_create_report', arguments: { kind: 'weekly' } })));
  const keyId = savedId(textOf(await key.callTool({ name: 'incuzio_create_report', arguments: { kind: 'sprint' } })));
  assert.equal(get<{ created_by: string | null }>('SELECT created_by FROM reports WHERE id = ?', keyId)!.created_by, null);

  // Ben (member): fremde Berichte nicht – weder Mias noch die eines Team-Schlüssels
  for (const id of [miaId, keyId]) {
    const res = await ben.callTool({ name: 'incuzio_delete_reports', arguments: { ids: [id] } }) as CallResult;
    assert.equal(res.isError, true, id);
    assert.match(textOf(res), /^Only whoever created the report or an admin may delete “.+”\.$/);
    assert.ok(get('SELECT id FROM reports WHERE id = ?', id), `${id} bleibt`);
  }
  // … den eigenen schon, auch das Fazit darf er schreiben
  assert.equal((await ben.callTool({ name: 'incuzio_update_report', arguments: { id: miaId, note: 'Von Ben ergänzt.' } }) as CallResult).isError, undefined);
  const benDel = await ben.callTool({ name: 'incuzio_delete_reports', arguments: { ids: [benId] } }) as CallResult;
  assert.equal(benDel.isError, undefined, textOf(benDel));
  assert.deepEqual(JSON.parse(textOf(benDel)).deleted.map((r: { id: string; title: string }) => [r.id, r.title]), [[benId, 'Bens Stand']]);

  // Mia (owner) darf alles im Team – auch den Bericht des Team-Schlüssels
  const miaDel = await mia.callTool({ name: 'incuzio_delete_reports', arguments: { ids: [keyId, miaId] } }) as CallResult;
  assert.equal(miaDel.isError, undefined, textOf(miaDel));
  assert.equal(JSON.parse(textOf(miaDel)).deleted.length, 2);
  for (const id of [benId, keyId, miaId]) assert.equal(get('SELECT id FROM reports WHERE id = ?', id), undefined);
  const act = get<{ actor: string; user_id: string | null }>("SELECT actor, user_id FROM activity WHERE kind = 'report.deleted' ORDER BY id DESC LIMIT 1")!;
  assert.deepEqual([act.actor, act.user_id], ['Claude (Mia)', 'user01']);
});

test('MCP: lesen, Liste und Fehler mit Präfix', async () => {
  const client = await mcpClient('qb_test_read');
  const id = savedId(textOf(await client.callTool({ name: 'incuzio_create_report', arguments: { kind: 'sprint', language: 'tr' } })));
  const list = textOf(await client.callTool({ name: 'incuzio_list_reports', arguments: { kind: 'sprint', limit: 5 } }));
  assert.match(list, new RegExp(`^\\[${id}\\] \\d{4}-\\d{2}-\\d{2} · sprint · “Sprint report: Sprint 1” · `, 'm'));
  const md = textOf(await client.callTool({ name: 'incuzio_get_report', arguments: { id, language: 'de' } }));
  assert.ok(md.startsWith('# Sprint-Bericht: Sprint 1\n'), md.slice(0, 80));
  const facts = JSON.parse(textOf(await client.callTool({ name: 'incuzio_get_report', arguments: { id, format: 'json' } })));
  assert.deepEqual([facts.kind, facts.sprint.name, facts.team], ['sprint', 'Sprint 1', 'Studio']);
  const missing = await client.callTool({ name: 'incuzio_get_report', arguments: { id: 'gibtesnicht1' } }) as CallResult;
  assert.equal(missing.isError, true);
  assert.equal(textOf(missing), 'The report “gibtesnicht1” does not exist. incuzio_list_reports lists the reports.');
  const badKind = await client.callTool({ name: 'incuzio_create_report', arguments: { kind: 'halb' } }) as CallResult;
  assert.equal(badKind.isError, true);
});
