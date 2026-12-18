// Öffentliche, rein lesende Tool-Katalog-Prüfung (tools/list) bei striktem OAuth-Schutz auf initialize und tools/call: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-mcp-discovery-test-'));
const { langMiddleware } = await import('../server/i18n.ts');
const { mcp } = await import('../server/mcp.ts');

const app = express();
app.set('trust proxy', 1); // wie in server/index.ts
app.use(langMiddleware);
app.use('/mcp', mcp);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function postMcp(body: unknown, query = '', headers: Record<string, string> = {}) {
  const res = await fetch(`${origin}/mcp${query}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

function parseRpcPayload(text: string): any {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return JSON.parse(trimmed);
  for (const line of trimmed.split(/\r?\n/)) {
    if (line.startsWith('data:')) return JSON.parse(line.slice(5).trim());
  }
  assert.fail(`Unerwartete MCP-Antwort: ${text.slice(0, 200)}`);
}

test('initialize, ping, GET und tools/call bleiben ohne Token mit 401 + OAuth-Discovery geschützt', async () => {
  for (const body of [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'probe', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'ping' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'incuzio_get_overview', arguments: {} } },
    [
      { jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'incuzio_get_overview', arguments: {} } },
    ],
  ]) {
    const res = await postMcp(body);
    assert.equal(res.status, 401);
    const www = res.headers.get('www-authenticate') ?? '';
    assert.match(www, /Bearer realm="Incuzio"/);
    assert.match(www, /resource_metadata=/);
  }

  const getRes = await fetch(`${origin}/mcp`, { headers: { Accept: 'text/event-stream' } });
  assert.equal(getRes.status, 401);
  assert.match(getRes.headers.get('www-authenticate') ?? '', /resource_metadata=/);

  const badAuth = await postMcp({ jsonrpc: '2.0', id: 6, method: 'tools/list', params: {} }, '', { Authorization: 'Bearer qb_invalid' });
  assert.equal(badAuth.status, 401);
  assert.match(badAuth.headers.get('www-authenticate') ?? '', /error="invalid_token"/);
});

test('standalone tools/list ohne Token liefert vollständigen, vollständig beschriebenen Katalog pro Profil', async () => {
  const fullRes = await postMcp({ jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} });
  assert.equal(fullRes.status, 200, fullRes.text);
  const fullPayload = parseRpcPayload(fullRes.text);
  const tools = fullPayload.result.tools as any[];
  assert.equal(tools.length, 56);

  const missingTopArgDesc: string[] = [];
  for (const t of tools) {
    assert.ok(typeof t.description === 'string' && t.description.trim().length >= 20, `Beschreibung zu kurz bei ${t.name}`);
    assert.equal(typeof t.annotations?.readOnlyHint, 'boolean', `readOnlyHint fehlt bei ${t.name}`);
    assert.equal(typeof t.annotations?.destructiveHint, 'boolean', `destructiveHint fehlt bei ${t.name}`);
    const props = t.inputSchema?.properties ?? {};
    for (const [k, v] of Object.entries<any>(props)) {
      if (!v || typeof v.description !== 'string' || !v.description.trim()) {
        missingTopArgDesc.push(`${t.name}.${k}`);
      }
    }
  }
  assert.deepEqual(missingTopArgDesc, []);

  const coreRes = await postMcp({ jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} }, '?profile=core');
  assert.equal(coreRes.status, 200);
  const coreTools = parseRpcPayload(coreRes.text).result.tools as any[];
  assert.equal(coreTools.length, 23);
  assert.ok(coreTools.some((t) => t.name === 'incuzio_get_briefing'));
  assert.ok(!coreTools.some((t) => t.name === 'incuzio_list_pages'));

  const planRes = await postMcp({ jsonrpc: '2.0', id: 12, method: 'tools/list', params: {} }, '?profile=planning');
  assert.equal(planRes.status, 200);
  const planTools = parseRpcPayload(planRes.text).result.tools as any[];
  assert.equal(planTools.length, 36);
});

test('ohne Token: kein Stapel aus tools/list und höchstens DISCOVERY_PER_MINUTE Abrufe pro Minute', async () => {
  const { DISCOVERY_PER_MINUTE } = await import('../server/mcp.ts');
  // Ein Stapel vervielfacht die Antwort – er braucht wie jeder andere Aufruf eine Anmeldung
  const batch = await postMcp(Array.from({ length: 5 }, (_, i) => ({ jsonrpc: '2.0', id: 100 + i, method: 'tools/list', params: {} })));
  assert.equal(batch.status, 401);
  assert.match(batch.headers.get('www-authenticate') ?? '', /resource_metadata=/);

  // Eigene Adresse für diesen Test, damit die Abrufe aus dem Test davor nicht mitzählen
  const from = { 'X-Forwarded-For': '203.0.113.9' };
  const statuses: number[] = [];
  for (let i = 0; i <= DISCOVERY_PER_MINUTE; i++) statuses.push((await postMcp({ jsonrpc: '2.0', id: 200 + i, method: 'tools/list', params: {} }, '', from)).status);
  assert.deepEqual(statuses.slice(0, DISCOVERY_PER_MINUTE), Array(DISCOVERY_PER_MINUTE).fill(200));
  const limited = await postMcp({ jsonrpc: '2.0', id: 999, method: 'tools/list', params: {} }, '', from);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.match(parseRpcPayload(limited.text).error.message, /30/);
});
