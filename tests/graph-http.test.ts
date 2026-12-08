// Tests für die Route des Wissensgraphen in der App (server/graph-route.ts): Rechte, Bereich, gzip. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-graph-http-test-'));
process.env.SIGNUP_MODE = 'open';
const { api, finishApi } = await import('../server/routes.ts');
const { run, tx } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
await import('../server/graph-route.ts');

finishApi();
const app = express();
// Wie in server/index.ts: Sprache der Anfrage als req.lang
app.use(langMiddleware);
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(() => server.close());

/** Eine Person mit eigener Sitzung (Cookie). */
function client() {
  let cookie = '';
  return async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : await res.text() };
  };
}

const anna = client();
const ben = client();
let teamId = '';
const now = Date.now();
const put = (id: string, type: string, x: number, data: Record<string, unknown>) =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, 0, 160, 80, 0, ?, ?, ?)', 'gboard1', id, type, x, JSON.stringify(data), now, now);

test('26 Anna legt ein Team an, ein Bereich bekommt Elemente', async () => {
  assert.equal((await anna('POST', '/auth/register', { username: 'anna', password: 'geheim-geheim-1', displayName: 'Anna' })).status, 200);
  teamId = (await anna('POST', '/teams', { name: 'Sternenstaub' })).body.id;
  assert.ok(teamId);
  run('INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', 'gboard1', teamId, 'Projektkarte', now, now);
  put('mod001', 'shape', 0, { text: 'Anmeldung', role: 'module' });
  put('api001', 'shape', 300, { text: 'POST /auth/login', role: 'api' });
  put('note01', 'note', 600, { text: 'Lose Notiz' });
  put('line01', 'line', 0, { from: 'api001', to: 'mod001', rel: 'calls', arrow: true });
});

test('27 Wer nicht im Team ist, bekommt 404', async () => {
  assert.equal((await ben('POST', '/auth/register', { username: 'ben', password: 'geheim-geheim-2' })).status, 200);
  const res = await ben('GET', `/teams/${teamId}/graph`);
  assert.equal(res.status, 404);
  assert.equal(res.body.nodes, undefined);
});

test('28 Ohne Sitzung: 401', async () => {
  assert.equal((await client()('GET', `/teams/${teamId}/graph`)).status, 401);
});

test('29 Anna sieht den Graphen ihres Teams – Bausteine oder alles, ohne Adressen an den Knoten', async () => {
  const core = await anna('GET', `/teams/${teamId}/graph`);
  assert.equal(core.status, 200);
  assert.equal(core.body.scope, 'core');
  assert.ok(Array.isArray(core.body.nodes));
  assert.deepEqual(core.body.nodes.map((n: any) => n.id), ['gboard1:api001', 'gboard1:mod001']);
  assert.ok(core.body.nodes.every((n: any) => n.url === undefined));
  assert.equal(core.body.edges[0].id, 'gboard1:line01');
  assert.equal(core.body.team, 'Sternenstaub');
  const everything = await anna('GET', `/teams/${teamId}/graph?scope=all`);
  assert.equal(everything.body.scope, 'all');
  assert.ok(everything.body.nodes.some((n: any) => n.id === 'gboard1:note01'));
  // Legenden in der Sprache der Anfrage
  const de = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'X-Lang': 'de' });
  assert.equal(de.body.kinds.find((k: any) => k.id === 'module').name, 'Modul');
});

test('30 Große Antworten kommen gzip-komprimiert, wenn der Aufrufer das annimmt', async () => {
  tx(() => {
    for (let i = 0; i < 260; i++) put(`m${String(i).padStart(5, '0')}`, 'shape', 1000 + i * 200, { text: `Baustein Nummer ${i}`, role: 'module', desc: 'Ein Baustein mit etwas Beschreibung, damit die Antwort groß wird.' });
  });
  const zipped = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'gzip' });
  assert.equal(zipped.status, 200);
  assert.equal(zipped.headers.get('content-encoding'), 'gzip');
  assert.match(zipped.headers.get('vary') ?? '', /Accept-Encoding/);
  assert.equal(zipped.body.nodes.length, 262); // fetch entpackt selbst
  const plain = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'identity' });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal(plain.body.nodes.length, 262);
});

test('30b gzip nur, wenn erlaubt (q-Werte zählen); Vary bei großen Antworten immer', async () => {
  const refused = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'gzip;q=0, identity' });
  assert.equal(refused.status, 200);
  assert.equal(refused.headers.get('content-encoding'), null);
  assert.match(refused.headers.get('vary') ?? '', /Accept-Encoding/);
  assert.equal(refused.body.nodes.length, 262);
  const plain = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'identity' });
  assert.match(plain.headers.get('vary') ?? '', /Accept-Encoding/);
});

test('30c Unveränderter Graph: dasselbe ETag trotz neuem Zeitpunkt, mit If-None-Match 304; nach einer Änderung neu', async () => {
  const first = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'identity' });
  const tag = first.headers.get('etag');
  assert.ok(tag);
  const second = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'identity' });
  assert.equal(second.headers.get('etag'), tag);
  // Wie ein Browser beim Nachfragen (max-age=0) – fetch setzt sonst bei eigenem If-None-Match „no-cache“, und dann gibt es nie 304
  const fresh = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'gzip', 'If-None-Match': tag!, 'Cache-Control': 'max-age=0' });
  assert.equal(fresh.status, 304);
  assert.equal(fresh.body, '');
  put('mod999', 'shape', 99_999, { text: 'Ganz neu', role: 'module' });
  const changed = await anna('GET', `/teams/${teamId}/graph`, undefined, { 'Accept-Encoding': 'identity', 'If-None-Match': tag!, 'Cache-Control': 'max-age=0' });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('etag'), tag);
  assert.ok(changed.body.nodes.some((n: any) => n.id === 'gboard1:mod999'));
});

test('30d ?node=: fehlt der Knoten, sagt missing warum – gelöscht, kein Teil des Graphen oder nur unter „Alles“', async () => {
  put('frame1', 'frame', 5000, { title: 'Rahmen ohne Pfeil' });
  const url = (node: string, scope = 'core') => `/teams/${teamId}/graph?scope=${scope}&node=${encodeURIComponent(node)}`;
  assert.equal((await anna('GET', url('gboard1:mod001'))).body.missing, undefined);
  assert.equal((await anna('GET', url('gboard1:note01'))).body.missing, 'hidden');
  const all = (await anna('GET', url('gboard1:note01', 'all'))).body;
  assert.equal(all.missing, undefined);
  assert.ok(all.nodes.some((n: any) => n.id === 'gboard1:note01'));
  assert.equal((await anna('GET', url('gboard1:frame1', 'all'))).body.missing, 'notInGraph');
  assert.equal((await anna('GET', url('gboard1:line01'))).body.missing, 'notInGraph');
  assert.equal((await anna('GET', url('gboard1:weg001'))).body.missing, 'gone');
  assert.equal((await anna('GET', url('fremd1:mod001'))).body.missing, 'gone');
});
