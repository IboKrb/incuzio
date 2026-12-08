// Notizbücher (server/notebooks.ts, server/pages.ts): Seiten anlegen, bearbeiten, suchen, verschieben, löschen und
// wiederherstellen – in der App (Sitzung), über MCP und REST v1 mit Team-Schlüsseln. `npm test`.
// Die Datenbank liegt in einem frischen Ordner, der Server hört nur auf 127.0.0.1.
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

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-notebooks-test-'));
process.env.SIGNUP_MODE = 'open';
const { api, finishApi } = await import('../server/routes.ts');
await import('../server/notebooks.ts');
const { get, run } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');
const { mcp } = await import('../server/mcp.ts');
const { joinMd } = await import('../server/pages.ts');
const { mdToHtml, parseBlocks } = await import('../shared/notes-md.ts');

finishApi();
const app = express();
app.use(langMiddleware);
app.use('/api/v1', v1);
app.use('/api', api);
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

// ───────── Helfer ─────────

/** Eine Person mit eigener Sitzung (Cookie) in der App. */
function person() {
  let cookie = '';
  return async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${origin}/api${url}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), 'X-Lang': 'de', ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
  };
}

async function rest(method: string, url: string, { token = 'qb_nb_read', body }: { token?: string; body?: unknown } = {}) {
  const res = await fetch(`${origin}/api/v1${url}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Lang': 'en', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const type = res.headers.get('content-type') ?? '';
  const raw = await res.text();
  return { status: res.status, type, body: type.includes('json') ? JSON.parse(raw) : raw };
}

async function mcpClient(token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
  const client = new Client({ name: 'notebooks-test', version: '1.0.0' });
  await client.connect(transport);
  clients.push(client);
  return client;
}
type CallResult = { content?: { type: string; text?: string }[]; isError?: boolean };
const textOf = (r: unknown) => ((r as CallResult).content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const tool = async (client: Client, name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name: `incuzio_${name}`, arguments: args });
  return { text: textOf(r), isError: !!(r as CallResult).isError };
};
const bodyOf = (id: string) => get<{ body: string }>('SELECT body FROM pages WHERE id = ?', id)!.body;

const anna = person();
const ben = person();
let teamId = '';
let nb = '';
let canvas = '';
let plan = '';
let child = '';
let tables = '';

// ───────── Bausteine ohne Server ─────────

test('joinMd: Listenpunkte bleiben eine Liste, sonst eine Leerzeile dazwischen', () => {
  assert.equal(joinMd('- eins', '- zwei'), '- eins\n- zwei');
  assert.equal(joinMd('1. eins\n', '2. zwei'), '1. eins\n2. zwei');
  assert.equal(joinMd('- [ ] offen', '- [x] fertig'), '- [ ] offen\n- [x] fertig');
  assert.equal(joinMd('Absatz', '- Punkt'), 'Absatz\n\n- Punkt');
  assert.equal(joinMd('- Punkt', 'Absatz'), '- Punkt\n\nAbsatz');
  assert.equal(joinMd('', '  neu  '), 'neu');
  assert.equal(joinMd('alt\n\n', ''), 'alt');
  // Tabellenzeilen an eine Tabelle am Ende: neue Zeilen derselben Tabelle
  assert.equal(joinMd('| A | B |\n| --- | --- |\n| 1 | 2 |', '| 3 | 4 |'), '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
  assert.equal(joinMd('| A |\n| --- |', 'Text'), '| A |\n| --- |\n\nText');
});

test('Ein leerer Punkt einer Checkliste bleibt leer und wird nicht zum Text „[ ]“', () => {
  const blocks = parseBlocks('- [ ]');
  assert.equal(blocks[0].t, 'list');
  assert.deepEqual(blocks[0].t === 'list' && blocks[0].items.map((i) => [i.text, i.checked]), [['', false]]);
  assert.ok(!mdToHtml('- [ ] a\n- [ ]').includes('[ ]'));
});

// ───────── App: Notizbuch anlegen ─────────

test('Anna legt ein Team und ein Notizbuch mit der Vorlage „Ideen“ an', async () => {
  assert.equal((await anna('POST', '/auth/register', { username: 'anna', password: 'geheim-geheim-1', displayName: 'Anna' })).status, 200);
  teamId = (await anna('POST', '/teams', { name: 'Sternenstaub' })).body.id;
  assert.ok(teamId);
  const made = await anna('POST', `/teams/${teamId}/boards`, { name: 'Ideen', kind: 'notebook', template: 'ideas' });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  nb = made.body.id;
  canvas = (await anna('POST', `/teams/${teamId}/boards`, { name: 'Fläche' })).body.id;

  const list = await anna('GET', `/boards/${nb}/pages`);
  assert.equal(list.status, 200);
  assert.equal(list.body.pages.length, 3, 'drei Seiten aus der Vorlage');
  assert.equal(list.body.trash, 0);
  assert.ok(list.body.pages.every((p: any) => p.title && p.parentId === null && p.version === 1));

  // Die Bereichsliste zeigt die Art, die Zahl der Seiten und die ersten Titel
  const team = await anna('GET', `/teams/${teamId}`);
  const card = team.body.boards.find((b: any) => b.id === nb);
  assert.deepEqual([card.kind, card.pageCount, card.pageTitles.length], ['notebook', 3, 3]);
  assert.equal(team.body.boards.find((b: any) => b.id === canvas).kind, 'canvas');
});

test('Seiten anlegen: leer und als Besprechung mit Datum', async () => {
  const blank = await anna('POST', `/boards/${nb}/pages`, { title: 'Plan', body: 'Erste Fassung' });
  assert.equal(blank.status, 201);
  plan = blank.body.page.id;
  assert.deepEqual([blank.body.page.title, blank.body.page.body, blank.body.page.version, blank.body.page.changedBy, blank.body.page.changedByAi], ['Plan', 'Erste Fassung', 1, 'Anna', false]);

  const meeting = await anna('POST', `/boards/${nb}/pages`, { template: 'meeting', day: '2026-12-09' });
  assert.equal(meeting.status, 201);
  assert.match(meeting.body.page.title, /09\.12\.2026/);
  assert.match(meeting.body.page.body, /- \[ \]/);

  const sub = await anna('POST', `/boards/${nb}/pages`, { title: 'Unterseite', parent: plan });
  assert.equal(sub.status, 201);
  child = sub.body.page.id;
  assert.equal(sub.body.page.parentId, plan);

  const bad = await anna('POST', `/boards/${nb}/pages`, { title: 'x'.repeat(201) });
  assert.equal(bad.status, 400);
  const lost = await anna('POST', `/boards/${nb}/pages`, { title: 'Waise', parent: 'gibtesnicht1' });
  assert.equal(lost.status, 400);
});

test('Seite „Tabelle“: vier Spalten, drei leere Zeilen – in der Sprache der Person', async () => {
  // Ein eigenes Notizbuch für Tabellen – die Zählungen im ersten bleiben, wie sie sind
  tables = (await anna('POST', `/teams/${teamId}/boards`, { name: 'Listen', kind: 'notebook' })).body.id;
  const made = await anna('POST', `/boards/${tables}/pages`, { template: 'table' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.page.title, 'Tabelle');
  assert.equal(made.body.page.body, '| Eintrag | Wer | Bis wann | Notiz |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n|  |  |  |  |');
  assert.deepEqual(parseBlocks(made.body.page.body).map((b) => b.t), ['table']);
  const english = await anna('POST', `/boards/${tables}/pages`, { template: 'table' }, { 'X-Lang': 'en' });
  assert.match(english.body.page.body, /^\| Item \| Who \| Due \| Note \|/);
});

test('Speichern mit Stand: wer später mit altem Stand speichert, bekommt 409 und den aktuellen Stand', async () => {
  const ok = await anna('PATCH', `/pages/${plan}`, { body: 'Zweite Fassung', baseVersion: 1 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.page.version, 2);

  const stale = await anna('PATCH', `/pages/${plan}`, { body: 'Veraltet', baseVersion: 1 });
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /Anna/);
  assert.deepEqual([stale.body.page.version, stale.body.page.body], [2, 'Zweite Fassung']);
  assert.equal(bodyOf(plan), 'Zweite Fassung', 'nichts überschrieben');

  // Ohne Änderung keine neue Version
  const same = await anna('PATCH', `/pages/${plan}`, { body: 'Zweite Fassung', baseVersion: 2 });
  assert.equal(same.body.page.version, 2);
});

test('Frühere Fassungen: ansehen und zurückholen', async () => {
  const list = await anna('GET', `/pages/${plan}/versions`);
  assert.equal(list.status, 200);
  assert.equal(list.body.versions.length, 1);
  const v = list.body.versions[0];
  const one = await anna('GET', `/pages/${plan}/versions/${v.id}`);
  assert.equal(one.body.version.body, 'Erste Fassung');
  assert.equal((await anna('GET', `/pages/${plan}/versions/999999`)).status, 404);

  const back = await anna('POST', `/pages/${plan}/versions/${v.id}/restore`);
  assert.equal(back.status, 200);
  assert.deepEqual([back.body.page.body, back.body.page.version], ['Erste Fassung', 3]);
  // Der Stand davor ist selbst zur Fassung geworden
  const after = await anna('GET', `/pages/${plan}/versions`);
  assert.equal(after.body.versions.length, 2);
  assert.equal((await anna('GET', `/pages/${plan}/versions/${after.body.versions[0].id}`)).body.version.body, 'Zweite Fassung');
});

test('Verschieben: nicht unter sich selbst, nach oben und an den Anfang', async () => {
  const loop = await anna('POST', `/pages/${plan}/move`, { parent: child });
  assert.equal(loop.status, 400);
  assert.match(loop.body.error, /Unterseite/);

  const top = await anna('POST', `/pages/${child}/move`, { parent: null, after: 'first' });
  assert.equal(top.status, 200);
  assert.equal(top.body.page.parentId, null);
  const list = await anna('GET', `/boards/${nb}/pages`);
  assert.equal(list.body.pages[0].id, child, 'ganz vorn');

  const back = await anna('POST', `/pages/${child}/move`, { parent: plan });
  assert.equal(back.body.page.parentId, plan);
});

test('Suchen im Notizbuch und im ganzen Team; [[Titel]] wird zum Rückverweis', async () => {
  const link = await anna('POST', `/boards/${nb}/pages`, { title: 'Verweise', body: 'Siehe [[Plan]] für Details.' });
  assert.equal(link.status, 201);
  const doc = await anna('GET', `/pages/${plan}`);
  assert.deepEqual(doc.body.page.backlinks.map((b: any) => [b.kind, b.id]), [['page', link.body.page.id]]);

  const here = await anna('GET', `/boards/${nb}/pages/search?q=${encodeURIComponent('erste fassung')}`);
  assert.equal(here.status, 200);
  assert.deepEqual(here.body.hits.map((h: any) => h.id), [plan]);
  assert.match(here.body.hits[0].snippet, /Erste Fassung/);

  const team = await anna('GET', `/teams/${teamId}/pages/search?q=details`);
  assert.deepEqual(team.body.hits.map((h: any) => h.id), [link.body.page.id]);
  assert.equal((await anna('GET', `/teams/${teamId}/pages/search?q=nirgendwo`)).body.hits.length, 0);
});

test('Aufgaben an Seiten: verknüpfen, in der Aufgabenliste sehen, lösen', async () => {
  const task = await anna('POST', `/teams/${teamId}/tasks`, { title: 'Plan verschicken' });
  assert.equal(task.status, 200);
  const taskId = task.body.task.id;
  const linked = await anna('POST', `/pages/${plan}/tasks`, { taskId });
  assert.equal(linked.status, 200);
  assert.deepEqual(linked.body.page.tasks.map((t: any) => t.id), [taskId]);

  // Die Aufgabenliste lädt mit Seiten als Verweis (früher scheiterte die Abfrage an ORDER BY in der UNION)
  const tasks = await anna('GET', `/teams/${teamId}/tasks`);
  assert.equal(tasks.status, 200, JSON.stringify(tasks.body).slice(0, 200));
  const refs = tasks.body.tasks.find((t: any) => t.id === taskId).refs;
  assert.deepEqual(refs.map((r: any) => [r.type, r.itemId, r.title, r.boardId]), [['page', plan, 'Plan', nb]]);

  assert.equal((await anna('POST', `/pages/${plan}/tasks`, { taskId: 'gibtesnicht1' })).status, 404);
  const gone = await anna('DELETE', `/pages/${plan}/tasks/${taskId}`);
  assert.equal(gone.body.page.tasks.length, 0);
});

test('Löschen mit Unterseiten, Papierkorb und Wiederherstellen', async () => {
  const del = await anna('DELETE', `/pages/${plan}`);
  assert.deepEqual(del.body, { ok: true, deleted: 2 });
  assert.equal((await anna('GET', `/pages/${child}`)).status, 404);
  const list = await anna('GET', `/boards/${nb}/pages`);
  assert.equal(list.body.trash, 1);
  assert.ok(!list.body.pages.some((p: any) => p.id === plan || p.id === child));
  const trash = await anna('GET', `/boards/${nb}/pages/trash`);
  assert.deepEqual(trash.body.trash.map((t: any) => [t.id, t.children, t.deletedBy]), [[plan, 1, 'Anna']]);
  // Gelöschte Seiten tauchen in der Suche nicht auf
  assert.equal((await anna('GET', `/teams/${teamId}/pages/search?q=unterseite`)).body.hits.length, 0);

  const back = await anna('POST', `/pages/${plan}/restore`);
  assert.equal(back.status, 200);
  assert.equal((await anna('GET', `/pages/${child}`)).body.page.parentId, plan);
  assert.equal((await anna('GET', `/boards/${nb}/pages`)).body.trash, 0);
  assert.equal((await anna('POST', `/pages/${plan}/restore`)).status, 400, 'nicht mehr im Papierkorb');
});

test('Freie Fläche: 400 – wer nicht im Team ist: 404', async () => {
  assert.equal((await anna('GET', `/boards/${canvas}/pages`)).status, 400);
  assert.equal((await anna('POST', `/boards/${canvas}/pages`, { title: 'x' })).status, 400);

  assert.equal((await ben('POST', '/auth/register', { username: 'ben', password: 'geheim-geheim-2' })).status, 200);
  assert.equal((await ben('GET', `/boards/${nb}/pages`)).status, 404);
  assert.equal((await ben('GET', `/pages/${plan}`)).status, 404);
  assert.equal((await ben('PATCH', `/pages/${plan}`, { body: 'Fremd' })).status, 404);
  assert.equal((await ben('GET', `/teams/${teamId}/pages/search?q=plan`)).status, 404);
  assert.equal(bodyOf(plan), 'Erste Fassung');
  assert.equal((await person()('GET', `/boards/${nb}/pages`)).status, 401);
});

// ───────── MCP mit Team-Schlüsseln ─────────

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const key = (id: string, name: string, token: string, canDelete: boolean) =>
  run('INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_at, can_delete) VALUES (?, ?, ?, ?, ?, ?, ?)', id, teamId, name, sha(token), 'qb_nb', Date.now(), canDelete ? 1 : 0);

let aiPage = '';
let aiChild = '';

test('MCP: Werkzeuge für Seiten – Löschen nur mit Lösch-Erlaubnis', async () => {
  key('nbkey1', 'Schreib-Bot', 'qb_nb_read', false);
  key('nbkey2', 'Putz-Bot', 'qb_nb_delete', true);
  const pageTools = ['create_pages', 'delete_pages', 'list_pages', 'read_page', 'restore_page', 'search_pages', 'update_page'].map((n) => `incuzio_${n}`);
  const names = async (token: string) => (await (await mcpClient(token)).listTools()).tools.map((t) => t.name).filter((n) => pageTools.includes(n)).sort();
  assert.deepEqual(await names('qb_nb_read'), pageTools.filter((n) => n !== 'incuzio_delete_pages'));
  assert.deepEqual(await names('qb_nb_delete'), pageTools);
});

test('MCP: Seiten mit Unterseite in einem Zug anlegen, lesen, anhängen', async () => {
  const ai = await mcpClient('qb_nb_read');
  const made = await tool(ai, 'create_pages', {
    board_id: nb,
    pages: [{ title: 'KI-Sammlung', body: '- erster Punkt' }, { title: 'Details', body: 'Mehr dazu.', parent_index: 0 }],
  });
  assert.equal(made.isError, false, made.text);
  const ids = [...made.text.matchAll(/^\[(\S+)\]/gm)].map((m) => m[1]);
  assert.equal(ids.length, 2, made.text);
  [aiPage, aiChild] = ids;
  assert.equal(get<{ parent_id: string }>('SELECT parent_id FROM pages WHERE id = ?', aiChild)!.parent_id, aiPage);
  const row = get<{ content_actor: string; content_ai: number }>('SELECT content_actor, content_ai FROM pages WHERE id = ?', aiPage)!;
  assert.deepEqual([row.content_actor, row.content_ai], ['Schreib-Bot (API)', 1]);
  // Ein Eintrag im Protokoll für beide Seiten, unter dem Namen des Schlüssels
  const logged = get<{ actor: string; n: number }>("SELECT actor, COUNT(*) AS n FROM activity WHERE team_id = ? AND kind = 'pages.created'", teamId)!;
  assert.deepEqual([logged.actor, logged.n], ['Schreib-Bot (API)', 1]);

  const read = await tool(ai, 'read_page', { id: aiPage });
  assert.equal(read.isError, false, read.text);
  assert.match(read.text, /version 1 · changed by Schreib-Bot \(API\) \(AI\)/);
  assert.match(read.text, /Subpages: \[\S+\] Details/);
  assert.match(read.text, /- erster Punkt/);

  const appended = await tool(ai, 'update_page', { id: aiPage, append: '- zweiter Punkt', if_version: 1 });
  assert.equal(appended.isError, false, appended.text);
  assert.match(appended.text, /now version 2/);
  assert.equal(bodyOf(aiPage), '- erster Punkt\n- zweiter Punkt', 'eine Liste, keine zwei');

  const stale = await tool(ai, 'update_page', { id: aiPage, append: 'zu spät', if_version: 1 });
  assert.equal(stale.isError, true);
  assert.match(stale.text, /changed since you read it .*version 2\. Nothing was saved/);
  assert.equal(bodyOf(aiPage), '- erster Punkt\n- zweiter Punkt');

  const both = await tool(ai, 'update_page', { id: aiPage, body: 'neu', append: 'auch' });
  assert.equal(both.isError, true);
});

test('MCP: eine Tabelle anlegen, Zeilen anhängen, lesen und finden', async () => {
  const ai = await mcpClient('qb_nb_read');
  const start = 'Für das Treffen:\n\n| Was | Wer | Preis |\n| --- | --- | ---: |\n| Brot | Mia | 2,50 € |';
  const made = await tool(ai, 'create_pages', { board_id: tables, pages: [{ title: 'Einkauf', body: start }] });
  assert.equal(made.isError, false, made.text);
  const id = /^\[(\S+)\]/m.exec(made.text)![1];
  const rows = String.raw`| Saft | Jonas | 3 € |
| Becher \| Teller | Ali |  |`;
  const added = await tool(ai, 'update_page', { id, append: rows, if_version: 1 });
  assert.equal(added.isError, false, added.text);
  assert.equal(bodyOf(id), `${start}\n${rows}`, 'angehängte Zeilen gehören zur Tabelle');
  const blocks = parseBlocks(bodyOf(id));
  assert.deepEqual(blocks.map((b) => b.t), ['p', 'table']);
  if (blocks[1].t === 'table') assert.deepEqual(blocks[1].rows.map((r) => r[0]), ['Brot', 'Saft', 'Becher | Teller']);

  const read = await tool(ai, 'read_page', { id });
  assert.match(read.text, /\| Saft \| Jonas \| 3 € \|/);
  const hits = await tool(ai, 'search_pages', { query: 'jonas' });
  assert.match(hits.text, new RegExp(`^\\[${id}\\] “Einkauf”`, 'm'));
});

test('MCP: Liste, Suche und Hinweis auf Seiten bei Werkzeugen für Elemente', async () => {
  const ai = await mcpClient('qb_nb_read');
  const all = await tool(ai, 'list_pages', {});
  assert.match(all.text, /## Ideen \(notebook \S+\)/);
  assert.match(all.text, new RegExp(`\\[${aiPage}\\] KI-Sammlung · v2`));
  assert.match(all.text, new RegExp(`\\n  - \\[${aiChild}\\] Details`), 'Unterseite eingerückt');

  const hits = await tool(ai, 'search_pages', { query: 'zweiter punkt' });
  assert.match(hits.text, new RegExp(`^\\[${aiPage}\\] “KI-Sammlung”`, 'm'));
  const none = await tool(ai, 'search_pages', { query: 'gibtesnirgends' });
  assert.equal(none.text, 'No page matches.');

  const wrong = await tool(ai, 'read_board', { board_id: nb });
  assert.equal(wrong.isError, true);
  assert.match(wrong.text, /is a notebook.*incuzio_list_pages/);
  const notNb = await tool(ai, 'create_pages', { board_id: canvas, pages: [{ title: 'x' }] });
  assert.equal(notNb.isError, true);
  assert.match(notNb.text, /canvas board, not a notebook/);
});

test('MCP: Aufgabe anlegen und mit einer Seite verknüpfen', async () => {
  const ai = await mcpClient('qb_nb_read');
  const made = await tool(ai, 'create_tasks', { board_id: nb, tasks: [{ title: 'Punkte prüfen', item_ids: [aiPage] }] });
  assert.equal(made.isError, false, made.text);
  const out = JSON.parse(made.text);
  assert.equal(out.notes, undefined, made.text);
  const read = await tool(ai, 'read_page', { id: aiPage });
  assert.match(read.text, /Linked tasks: #\d+ “Punkte prüfen” \(backlog, /);
});

test('MCP: löschen (mit Erlaubnis) und wiederherstellen', async () => {
  const cleaner = await mcpClient('qb_nb_delete');
  const del = await tool(cleaner, 'delete_pages', { ids: [aiPage] });
  assert.equal(del.isError, false, del.text);
  assert.match(del.text, /Moved 2 pages/);
  const read = await tool(cleaner, 'read_page', { id: aiChild });
  assert.equal(read.isError, true);

  const back = await tool(cleaner, 'restore_page', { id: aiPage });
  assert.equal(back.isError, false, back.text);
  assert.match(back.text, /Restored page “KI-Sammlung”/);
  assert.equal(get<{ deleted_at: number | null }>('SELECT deleted_at FROM pages WHERE id = ?', aiChild)!.deleted_at, null);
});

// ───────── REST v1 ─────────

test('REST: Liste, anlegen, als Markdown lesen, mit Stand ändern', async () => {
  const list = await rest('GET', `/boards/${nb}/pages`);
  assert.equal(list.status, 200);
  assert.equal(list.body.notebook.id, nb);
  assert.ok(list.body.pages.some((p: any) => p.id === aiPage));
  assert.deepEqual(list.body.trash, []);

  const made = await rest('POST', `/boards/${nb}/pages`, { body: { title: 'Per REST', body: 'Hallo' } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.pages[0].id;
  assert.equal(made.body.pages[0].title, 'Per REST');

  const md = await rest('GET', `/boards/${nb}/pages/${id}?format=md`);
  assert.match(md.type, /text\/markdown/);
  assert.equal(md.body, '# Per REST\n\nHallo\n');

  const stale = await rest('PATCH', `/boards/${nb}/pages/${id}`, { body: { body: 'neu', ifVersion: 99 } });
  assert.equal(stale.status, 409);
  assert.deepEqual([stale.body.page.version, stale.body.page.body], [1, 'Hallo']);
  assert.match(stale.body.error, /Schreib-Bot \(API\)/);
  const ok = await rest('PATCH', `/boards/${nb}/pages/${id}`, { body: { body: 'neu', ifVersion: 1 } });
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.page.version, ok.body.page.body, ok.body.page.changedByAi], [2, 'neu', true]);

  assert.equal((await rest('PATCH', `/boards/${nb}/pages/${id}`, { body: { unbekannt: 1 } })).status, 400);
  assert.equal((await rest('GET', `/boards/${canvas}/pages`)).status, 400);
  assert.equal((await rest('GET', `/boards/${nb}/pages/gibtesnicht1`)).status, 404);

  const found = await rest('GET', `/pages/search?q=${encodeURIComponent('per rest')}`);
  assert.equal(found.status, 200);
  assert.ok(found.body.hits.some((h: any) => h.id === id));
});

test('REST: Tabelle anlegen, Zeile anhängen, als Markdown lesen', async () => {
  const made = await rest('POST', `/boards/${tables}/pages`, { body: { title: 'Termine', body: '| Tag | Was |\n| --- | --- |\n| Mo | Planung |' } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.pages[0].id;
  const ok = await rest('PATCH', `/boards/${tables}/pages/${id}`, { body: { append: '| Di | Bauen |', ifVersion: 1 } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const md = await rest('GET', `/boards/${tables}/pages/${id}?format=md`);
  assert.equal(md.body, '# Termine\n\n| Tag | Was |\n| --- | --- |\n| Mo | Planung |\n| Di | Bauen |\n');
});

test('REST: löschen nur mit Lösch-Erlaubnis, dann wiederherstellen', async () => {
  const id = (await rest('GET', `/boards/${nb}/pages`)).body.pages.find((p: any) => p.title === 'Per REST').id;
  const denied = await rest('DELETE', `/boards/${nb}/pages/${id}`);
  assert.equal(denied.status, 403);
  assert.equal(get<{ deleted_at: number | null }>('SELECT deleted_at FROM pages WHERE id = ?', id)!.deleted_at, null);

  const del = await rest('DELETE', `/boards/${nb}/pages/${id}`, { token: 'qb_nb_delete' });
  assert.equal(del.status, 200);
  assert.deepEqual(del.body.deleted.map((d: any) => d.id), [id]);
  assert.equal((await rest('GET', `/boards/${nb}/pages`)).body.trash.length, 1);

  const back = await rest('POST', `/boards/${nb}/pages/${id}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.body.page.id, id);
  assert.equal((await rest('POST', `/boards/${nb}/pages/${id}/restore`)).status, 404);
});
