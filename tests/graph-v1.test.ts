// Tests für GET /api/v1/graph (server/v1.ts) – der erste HTTP-Test der REST-API v1: Schlüssel, Team-Grenze,
// Formen, Fehler und das eigene Ratenlimit. `npm test`. Die Datenbank liegt in einem frischen Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-graph-v1-test-'));
const { run } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');

const app = express();
app.use(langMiddleware);
app.use('/api/v1', v1);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => server.close());

const now = Date.now();
const sha256hex = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Spielestudio', 'inv0001', ?)", now);
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team02', 'Fremdes Team', 'inv0002', ?)", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Projektkarte', ?, ?)", now, now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board99', 'team02', 'Geheim', ?, ?)", now, now);
const key = (id: string, team: string, token: string) =>
  run('INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, team, 'Bot', sha256hex(token), 'qb_test', now);
key('key001', 'team01', 'qb_test_team01');
key('key002', 'team02', 'qb_test_team02');
key('key003', 'team01', 'qb_test_limit01');
const put = (board: string, id: string, type: string, x: number, data: Record<string, unknown>) =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, 0, 160, 80, 0, ?, ?, ?)', board, id, type, x, JSON.stringify(data), now, now);
put('board01', 'auth01', 'shape', 0, { text: 'Anmeldung', role: 'module' });
put('board01', 'api01', 'shape', 300, { text: 'POST /auth/login', role: 'api' });
put('board01', 'login01', 'shape', 600, { text: 'Login-Seite', role: 'flow' });
put('board01', 'users01', 'entity', 900, { name: 'users' });
put('board01', 'line01', 'line', 0, { from: 'login01', to: 'api01', rel: 'calls', arrow: true });
put('board01', 'line02', 'line', 0, { from: 'api01', to: 'auth01', rel: 'calls', arrow: true });
put('board01', 'line03', 'line', 0, { from: 'auth01', to: 'users01', cardA: 'one', cardB: 'many' });
put('board99', 'sec01', 'shape', 0, { text: 'Geheimprojekt', role: 'module' });

async function get(url: string, token: string | null = 'qb_test_team01') {
  const res = await fetch(`${origin}/api/v1${url}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, type, body: type.includes('json') ? await res.json() : await res.text() };
}

test('31 Überblick als JSON: Knoten mit Adresse, Zahlen, zentrale Bausteine – ohne Markdown', async () => {
  const res = await get('/graph');
  assert.equal(res.status, 200);
  assert.equal(res.body.markdown, undefined);
  assert.deepEqual(res.body.nodes.map((n: any) => n.id), ['board01:api01', 'board01:auth01', 'board01:login01', 'board01:users01']);
  assert.equal(res.body.nodes[0].url, `${origin}/t/team01/b/board01?item=api01`);
  assert.equal(res.body.graphUrl, `${origin}/t/team01/graph`);
  assert.deepEqual([res.body.counts.nodes, res.body.counts.edges, res.body.counts.islands], [4, 3, 1]);
  // Gleich viele Pfeile: nach Name
  assert.deepEqual(res.body.hubs.slice(0, 2), ['board01:auth01', 'board01:api01']);
  assert.equal(res.body.team, 'Spielestudio');
});

test('32 format=text: derselbe Inhalt als Markdown', async () => {
  const res = await get('/graph?format=text');
  assert.equal(res.status, 200);
  assert.match(res.type, /^text\/markdown/);
  assert.match(res.body, /^Knowledge graph of “Spielestudio”: 4 items, 3 connections on 1 board\./);
  assert.match(res.body, /\n## Projektkarte \[board01\]\n/);
});

test('33 Umgebung per Name, Weg zwischen zweien, Filter nach Art', async () => {
  const around = await get(`/graph?focus=${encodeURIComponent('Anmeldung')}&depth=2`);
  assert.equal(around.status, 200);
  assert.deepEqual(around.body.focus, { id: 'board01:auth01', depth: 2 });
  assert.deepEqual(around.body.nodes.map((n: any) => [n.id, n.hop]), [['board01:api01', 1], ['board01:auth01', 0], ['board01:login01', 2], ['board01:users01', 1]]);
  const way = await get('/graph?focus=login01&to=users01');
  assert.equal(way.body.path.found, true);
  assert.equal(way.body.path.steps.length, 4);
  const directed = await get('/graph?focus=users01&to=login01&directed=true');
  assert.equal(directed.body.path.found, false);
  const modules = await get('/graph?roles=Module');
  assert.deepEqual(modules.body.nodes.map((n: any) => n.id), ['board01:auth01']);
  const limited = await get('/graph?limit=1');
  assert.equal(limited.body.counts.truncated, true);
});

test('34 Ohne Schlüssel 401; ein Schlüssel eines anderen Teams sieht nichts davon', async () => {
  assert.equal((await get('/graph', null)).status, 401);
  assert.equal((await get('/graph', 'qb_wrong')).status, 401);
  const foreign = await get('/graph?focus=board01:api01', 'qb_test_team02');
  assert.equal(foreign.status, 400);
  assert.match(foreign.body.error, /No item “board01:api01”/);
  const own = await get('/graph', 'qb_test_team02');
  assert.deepEqual(own.body.nodes.map((n: any) => n.id), ['board99:sec01']);
  assert.equal((await get('/graph?boardId=board99')).status, 400);
});

test('35 Unbekannter Bereich-Umfang (scope): 400', async () => {
  const res = await get('/graph?scope=xyz');
  assert.equal(res.status, 400);
  assert.match(res.body.error, /scope/);
  assert.equal((await get('/graph?to=api01')).status, 400);
});

test('36 Höchstens 30 Abrufe pro Minute und Schlüssel', async () => {
  for (let i = 0; i < 30; i++) assert.equal((await get('/graph?limit=1', 'qb_test_limit01')).status, 200, `Abruf ${i + 1}`);
  const blocked = await get('/graph?limit=1', 'qb_test_limit01');
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /at most 30 per minute/);
  // Andere Endpunkte und andere Schlüssel sind davon nicht betroffen
  assert.equal((await get('/graph', 'qb_test_team01')).status, 200);
});
