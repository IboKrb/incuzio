// Tests für die AGENTS.md-Vorlage (shared/agents-md.ts): `npm test`.
// Die Vorlage landet in fremden Repos – nennt sie ein Werkzeug, das es nicht (mehr) gibt, merkt es dort niemand.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-agents-md-test-'));
const { mcpToolDocs } = await import('../server/mcp.ts');
const { agentsMd, codexSetup } = await import('../shared/agents-md.ts');

const URL_ = 'https://incuzio.example.com/mcp';

test('Vorlage nennt nur Werkzeuge, die es gibt', () => {
  const known = new Set(mcpToolDocs().map((t: { name: string }) => t.name));
  const named = [...new Set(agentsMd(URL_).match(/incuzio_[a-z_]+[a-z]/g) ?? [])];
  assert.ok(named.length >= 5, 'die Vorlage nennt die wichtigsten Werkzeuge beim Namen');
  for (const name of named) assert.ok(known.has(name), `${name} gibt es nicht als MCP-Werkzeug`);
  for (const must of ['incuzio_get_briefing', 'incuzio_lookup_file', 'incuzio_mark_working', 'incuzio_end_working']) {
    assert.ok(named.includes(must), `${must} fehlt in der Vorlage`);
  }
});

test('Vorlage nennt Adresse und Befehle, aber keinen Schlüssel', () => {
  const text = agentsMd(URL_);
  assert.deepEqual(codexSetup(URL_), [`codex mcp add incuzio --url ${URL_}`, 'codex mcp login incuzio']);
  for (const cmd of codexSetup(URL_)) assert.ok(text.includes(cmd), cmd);
  assert.ok(text.startsWith('## Incuzio\n'), 'beginnt als Abschnitt – lässt sich an eine vorhandene AGENTS.md anhängen');
  assert.ok(!/qb_[A-Za-z0-9]/.test(text) && !/Bearer/.test(text), 'kein Schlüssel in der Vorlage');
  assert.ok(Buffer.byteLength(text) < 6 * 1024, 'bleibt klein – Codex liest höchstens 32 KiB an AGENTS.md');
});

test('codex/AGENTS.md ist auf dem Stand der Vorlage (`npm run docs`)', () => {
  const file = fs.readFileSync(new URL('../codex/AGENTS.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(file, agentsMd(URL_));
});
