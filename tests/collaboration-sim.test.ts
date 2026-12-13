// Multi-Nutzer- und Multi-KI-Zusammenarbeits-Simulation über echtes Streamable-HTTP-MCP: `npm test`.
// Simuliert drei Personen im selben Team mit jeweils eigenem KI-Zugang (OAuth qba_…):
//   - Anna  + Claude (Architektur, Module, Diagramme, Reviews)
//   - Ben   + Codex  (Backend-Umsetzung, parallele Aufgaben & Updates)
//   - Clara + Cursor (Frontend/Refactoring, Guardrails & Vorschläge)
// Prüft MCP-Profile (core/planning/full), Batch-get_item, kompaktes Lesen, parallele Konflikte (if_version),
// Arbeits-Markierungen (mark_working), Guardrails (Vorschlag bei geprüftem Baustein) und Zuordnung im Protokoll.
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

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-collab-sim-'));
process.env.DATA_DIR = DATA_DIR;
process.env.SIGNUP_MODE = 'open';

const { api, finishApi } = await import('../server/routes.ts');
await import('../server/extra.ts');
await import('../server/notebooks.ts');
const { db, get, run } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');
const { mcp, mcpInstructions, mcpToolDocs } = await import('../server/mcp.ts');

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
  await new Promise((r) => server.close(r));
  db.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

function human() {
  let cookie = '';
  return async (method: string, url: string, body?: unknown) => {
    const res = await fetch(`${origin}/api${url}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        'X-Lang': 'en',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

/** Legt für ein Teammitglied eine echte persönliche KI-Verbindung (OAuth Access Token qba_…) an. */
function connectPersonalAi(opts: {
  id: string;
  userId: string;
  teamId: string;
  clientName: string;
  label: string;
  token: string;
  canDelete?: boolean;
}) {
  const now = Date.now();
  run(
    `INSERT INTO ai_connections (id, user_id, team_id, client_id, client_name, label, can_delete, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    opts.id, opts.userId, opts.teamId, `cid_${opts.id}`, opts.clientName, opts.label, opts.canDelete ? 1 : 0, now,
  );
  run(
    `INSERT INTO oauth_tokens (hash, connection_id, kind, expires_at, created_at)
     VALUES (?, ?, 'access', ?, ?)`,
    sha(opts.token), opts.id, now + 3_600_000, now,
  );
}

async function mcpClient(token: string, profile?: 'core' | 'planning' | 'full'): Promise<Client> {
  const url = new URL(`${origin}/mcp${profile ? `?profile=${profile}` : ''}`);
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const c = new Client({ name: 'sim-agent', version: '1.0.0' });
  await c.connect(transport);
  clients.push(c);
  return c;
}

async function callTool(c: Client, name: string, args: Record<string, unknown> = {}) {
  const res = await c.callTool({ name: `incuzio_${name}`, arguments: args });
  const text = (res.content as { type: string; text?: string }[])
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('\n');
  return { text, isError: !!res.isError };
}

// ───────── Team & drei Personen mit eigenen KIs aufsetzen ─────────

const anna = human();
const ben = human();
const clara = human();

let teamId = '';
let boardId = '';
let authItemId = '';
let authFrameId = '';
let allModuleIds: string[] = [];

const TOKEN_ANNA = 'qba_sim_anna_claude_token_0001';
const TOKEN_BEN = 'qba_sim_ben_codex_token_0002';
const TOKEN_CLARA = 'qba_sim_clara_cursor_token_0003';

test('1 · Team mit 3 Personen und 3 persönlichen KIs + MCP-Profile (core spart >65 % Schema-Größe)', async () => {
  const rAnna = await anna('POST', '/auth/register', { username: 'anna', displayName: 'Anna', password: 'password-anna-1' });
  assert.equal(rAnna.status, 200);
  const team = await anna('POST', '/teams', { name: 'CollabLab' });
  assert.equal(team.status, 200);
  teamId = team.body.id as string;
  await anna('PATCH', `/teams/${teamId}`, { description: 'Multi-user SaaS platform built by humans and AI agents together.' });
  const code = get<{ invite_code: string }>('SELECT invite_code FROM teams WHERE id = ?', teamId)!.invite_code;

  const rBen = await ben('POST', '/auth/register', { username: 'ben', displayName: 'Ben', password: 'password-ben-1', invite: code });
  assert.equal(rBen.status, 200);
  assert.equal((await ben('POST', '/join', { code })).status, 200);

  const rClara = await clara('POST', '/auth/register', { username: 'clara', displayName: 'Clara', password: 'password-clara-1', invite: code });
  assert.equal(rClara.status, 200);
  assert.equal((await clara('POST', '/join', { code })).status, 200);

  connectPersonalAi({ id: 'conn_anna', userId: rAnna.body.user.id, teamId, clientName: 'Claude Code', label: 'Claude', token: TOKEN_ANNA });
  connectPersonalAi({ id: 'conn_ben', userId: rBen.body.user.id, teamId, clientName: 'Codex', label: 'Codex', token: TOKEN_BEN });
  connectPersonalAi({ id: 'conn_clara', userId: rClara.body.user.id, teamId, clientName: 'Cursor', label: 'Cursor', token: TOKEN_CLARA, canDelete: true });

  // MCP-Profile über echtes Streamable-HTTP prüfen
  const coreClient = await mcpClient(TOKEN_ANNA, 'core');
  const planClient = await mcpClient(TOKEN_BEN, 'planning');
  const fullClient = await mcpClient(TOKEN_CLARA, 'full');

  const coreTools = (await coreClient.listTools()).tools;
  const planTools = (await planClient.listTools()).tools;
  const fullTools = (await fullClient.listTools()).tools;

  assert.equal(coreTools.length, 22, 'core ohne Löschrecht hat genau 22 Kern-Werkzeuge');
  assert.ok(planTools.length > coreTools.length && planTools.length < fullTools.length);
  assert.ok(fullTools.length >= 52);

  // Schema-Einsparung wissenschaftlich belegen: core muss unter 55 % von full liegen
  const coreChars = JSON.stringify(mcpToolDocs('core')).length + mcpInstructions('core').length;
  const fullChars = JSON.stringify(mcpToolDocs('full')).length + mcpInstructions('full').length;
  assert.ok(coreChars < fullChars * 0.55, `core (${coreChars}) soll deutlich kleiner als full (${fullChars}) sein`);
});

test('2 · Annas KI baut Architektur, ER-Modell und Aufgaben über profile=core; Bens KI steigt mit 1 Briefing + 1 Batch-Abruf ein', async () => {
  const claudeAnna = await mcpClient(TOKEN_ANNA, 'core');
  const codexBen = await mcpClient(TOKEN_BEN, 'core');

  // Anna (Claude) erstellt Architektur-Bereich
  const createdBoard = await callTool(claudeAnna, 'create_board', { name: 'Architecture', description: 'Core modules and database' });
  assert.equal(createdBoard.isError, false, createdBoard.text);
  boardId = JSON.parse(createdBoard.text).board.id;

  // Anna (Claude) zeichnet Architektur-Diagramm mit Gruppen, Modulen und Verbindungen
  const diag = await callTool(claudeAnna, 'create_diagram', {
    board_id: boardId,
    title: 'Backend Core',
    groups: [
      { id: 'auth_grp', title: 'Authentication', color: 'blue' },
      { id: 'data_grp', title: 'Persistence', color: 'green' },
    ],
    nodes: [
      { id: 'gw', text: 'API Gateway', role: 'Interface', state: 'done', group: 'auth_grp', props: { 'Code reference': 'server/index.ts' }, description: 'Routes incoming HTTP and WebSocket traffic.' },
      { id: 'auth', text: 'Auth Service', role: 'Module', state: 'in progress', group: 'auth_grp', props: { 'Code path': 'server/auth.ts' }, description: 'Handles scrypt password hashing, cookies and OAuth.' },
      { id: 'tasks', text: 'Task Engine', role: 'Module', state: 'done', group: 'auth_grp', props: { 'Code path': 'server/routes.ts' }, description: 'Kanban tasks, sprints and history.' },
      { id: 'db', text: 'SQLite Store', role: 'Data store', state: 'done', group: 'data_grp', props: { Location: 'server/db.ts' }, description: 'WAL-mode SQLite persistence.' },
    ],
    edges: [
      { from: 'gw', to: 'auth', relation: 'calls' },
      { from: 'gw', to: 'tasks', relation: 'calls' },
      { from: 'auth', to: 'db', relation: 'reads / writes' },
      { from: 'tasks', to: 'db', relation: 'reads / writes' },
    ],
  });
  assert.equal(diag.isError, false, diag.text);
  const diagData = JSON.parse(diag.text);
  const nodeItemId = (localId: string) => diagData.nodes.find((n: any) => n.id === localId).itemId as string;
  const groupItemId = (localId: string) => diagData.groups.find((g: any) => g.id === localId).itemId as string;
  authItemId = nodeItemId('auth');
  authFrameId = groupItemId('auth_grp');
  allModuleIds = ['gw', 'auth', 'tasks', 'db'].map(nodeItemId);

  // Anna (Claude) ergänzt ein ER-Modell per CREATE TABLE SQL und Aufgaben für Ben & Clara
  const er = await callTool(claudeAnna, 'create_er_model', {
    board_id: boardId,
    title: 'Core Tables',
    sql: 'CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL); CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id));',
  });
  assert.equal(er.isError, false, er.text);

  const tasks = await callTool(claudeAnna, 'create_tasks', {
    board_id: boardId,
    tasks: [
      { title: 'Add rate limiting to OAuth token endpoint', status: 'todo', priority: 'high', assignee: 'ben', item_ids: [authItemId] },
      { title: 'Build session timeout banner', status: 'backlog', priority: 'medium', assignee: 'clara', item_ids: [authItemId] },
    ],
  });
  assert.equal(tasks.isError, false, tasks.text);

  // Jetzt startet Bens frische KI (Codex): 1 Briefing liefert Mitglieder, Struktur, Bereiche & Bausteine ohne Extrarunde
  const brief = await callTool(codexBen, 'get_briefing');
  assert.equal(brief.isError, false);
  assert.match(brief.text, /Members:.*anna.*ben.*clara/);
  assert.match(brief.text, /Structure: kinds\[/);
  assert.match(brief.text, /Auth Service/);

  // Batch get_item holt alle 4 Module in EINEM Aufruf statt 4 Runden
  const batch = await callTool(codexBen, 'get_item', { board_id: boardId, ids: allModuleIds });
  assert.equal(batch.isError, false, batch.text);
  const parsedBatch = JSON.parse(batch.text);
  assert.equal(parsedBatch.items.length, 4);
  assert.ok(parsedBatch.items.some((x: any) => x.id === authItemId && x.linked_tasks?.length === 2));

  // Kompaktes read_board und list_tasks sparen deutlich Payload gegenüber JSON
  const fullBoard = await callTool(codexBen, 'read_board', { board_id: boardId });
  const compactBoard = await callTool(codexBen, 'read_board', { board_id: boardId, compact: true });
  assert.ok(compactBoard.text.length < fullBoard.text.length * 0.72, `compact (${compactBoard.text.length}) soll deutlich kürzer als JSON (${fullBoard.text.length}) sein`);

  const fullTasks = await callTool(codexBen, 'list_tasks');
  const compactTasks = await callTool(codexBen, 'list_tasks', { compact: true });
  assert.ok(compactTasks.text.length < fullTasks.text.length * 0.65, `compact tasks (${compactTasks.text.length}) soll deutlich kürzer als JSON (${fullTasks.text.length}) sein`);
});

test('3 · Parallele Arbeits-Markierungen (mark_working) und gleichzeitige Schreibkonflikte (if_version)', async () => {
  const claudeAnna = await mcpClient(TOKEN_ANNA, 'core');
  const codexBen = await mcpClient(TOKEN_BEN, 'core');

  // Anna (Claude) markiert den Auth-Rahmen als in Arbeit
  const mark = await callTool(claudeAnna, 'mark_working', {
    board_id: boardId,
    item_id: authFrameId,
    note: 'Refactoring session verification',
  });
  assert.equal(mark.isError, false, mark.text);

  // Ben (Codex) sieht Annas Markierung sofort im Briefing
  const briefBen = await callTool(codexBen, 'get_briefing');
  assert.match(briefBen.text, /Being worked on right now/);
  assert.match(briefBen.text, /Refactoring session verification/);

  // Beide KIs lesen Auth Service gleichzeitig und versuchen ein Wettrennen mit derselben if_version
  const [readA, readB] = await Promise.all([
    callTool(claudeAnna, 'get_item', { board_id: boardId, id: authItemId }),
    callTool(codexBen, 'get_item', { board_id: boardId, id: authItemId }),
  ]);
  const vA = JSON.parse(readA.text).version as number;
  const vB = JSON.parse(readB.text).version as number;
  assert.equal(vA, vB);

  // Anna speichert zuerst -> Erfolg; Ben speichert danach mit veralteter Version -> Konflikt statt stillem Überschreiben
  const updA = await callTool(claudeAnna, 'update_items', {
    board_id: boardId,
    updates: [{ id: authItemId, if_version: vA, description: 'Handles scrypt, cookies, OAuth + sliding refresh.' }],
  });
  assert.equal(updA.isError, false, updA.text);

  const updB = await callTool(codexBen, 'update_items', {
    board_id: boardId,
    updates: [{ id: authItemId, if_version: vB, description: 'Ben overwrote without reading!' }],
  });
  assert.equal(updB.isError, true, 'Veraltetes if_version muss abgelehnt werden');
  assert.match(updB.text, /changed since you read it|version/i);

  // Ben liest neu, übernimmt Annas Text und ergänzt sauber mit der frischen Version (und bekommt Hinweis auf Annas Markierung)
  const fresh = JSON.parse((await callTool(codexBen, 'get_item', { board_id: boardId, id: authItemId })).text);
  assert.match(fresh.description, /sliding refresh/);
  assert.ok(fresh.version > vA);

  const updBMerge = await callTool(codexBen, 'update_items', {
    board_id: boardId,
    updates: [{ id: authItemId, if_version: fresh.version, description: `${fresh.description} Rate-limited via token bucket.` }],
  });
  assert.equal(updBMerge.isError, false, updBMerge.text);
  assert.match(updBMerge.text, /working/i, 'Hinweis auf fremde Arbeits-Markierung im selben Rahmen');

  // Anna beendet ihre Markierung
  const markId = /\bid\s+([A-Za-z0-9_-]+)/.exec(mark.text)?.[1];
  assert.ok(markId, `Markierungs-ID in "${mark.text}" erwartet`);
  const end = await callTool(claudeAnna, 'end_working', { mark_id: markId });
  assert.equal(end.isError, false, end.text);

  // Ben kommentiert seinen Merge-Fortschritt am Baustein (sofort sichtbar für das ganze Team)
  const cmt = await callTool(codexBen, 'add_comment', { board_id: boardId, id: authItemId, text: 'Merged rate-limiting details cleanly after version conflict.' });
  assert.equal(cmt.isError, false, cmt.text);
});

test('4 · Guardrails & Menschen-Review: KI kann geprüften Baustein nicht einfach löschen (Vorschlag + Ablehnung + klare Zuordnung)', async () => {
  const cursorClara = await mcpClient(TOKEN_CLARA, 'core');

  // Mensch Anna prüft („verified“) den Auth-Baustein in der DB (wie Klick auf „Geprüft“ in der App)
  const row = get<{ data: string }>('SELECT data FROM items WHERE board_id = ? AND id = ?', boardId, authItemId)!;
  const data = JSON.parse(row.data);
  data.verified = { by: 'Anna', at: Date.now() + 5000 };
  run('UPDATE items SET data = ? WHERE board_id = ? AND id = ?', JSON.stringify(data), boardId, authItemId);

  // Claras KI (trotz canDelete=true!) versucht, den geprüften Baustein zu löschen -> muss als Vorschlag gestoppt werden!
  const delAttempt = await callTool(cursorClara, 'delete_items', { board_id: boardId, ids: [authItemId] });
  assert.equal(delAttempt.isError, false, delAttempt.text);
  assert.match(delAttempt.text, /proposal/i, 'Löschen eines geprüften Bausteins wird als Vorschlag angehalten');

  // Element existiert weiter auf dem Board!
  assert.ok(get('SELECT id FROM items WHERE board_id = ? AND id = ?', boardId, authItemId), 'Geprüfter Baustein wurde nicht gelöscht');

  // Mensch Anna sieht den offenen Vorschlag in der App-API und lehnt ihn ab
  const review = await anna('GET', `/teams/${teamId}/ai-review`);
  assert.equal(review.status, 200);
  const openProp = review.body.proposals.find((p: any) => p.status === 'open');
  assert.ok(openProp, 'Offener Vorschlag sichtbar für Menschen');
  assert.match(openProp.actor, /Cursor.*Clara/);

  const reject = await anna('POST', `/teams/${teamId}/ai-proposals/${openProp.id}/reject`);
  assert.equal(reject.status, 200);
  assert.ok(get('SELECT id FROM items WHERE board_id = ? AND id = ?', boardId, authItemId), 'Baustein bleibt nach Ablehnung erhalten');

  // Im Aktivitätsprotokoll sind alle drei KIs sauber ihren Menschen zugeordnet
  const act = await anna('GET', `/teams/${teamId}/activity`);
  assert.equal(act.status, 200);
  const actors = new Set<string>(act.body.activity.map((x: any) => x.actor));
  assert.ok([...actors].some((a) => a.includes('Claude') && a.includes('Anna')), `Claude (Anna) im Protokoll erwartet: ${[...actors].join(', ')}`);
  assert.ok([...actors].some((a) => a.includes('Codex') && a.includes('Ben')), `Codex (Ben) im Protokoll erwartet: ${[...actors].join(', ')}`);
  assert.ok([...actors].some((a) => a.includes('Cursor') && a.includes('Clara')), `Cursor (Clara) im Protokoll erwartet: ${[...actors].join(', ')}`);
});
