// Tests für die Bausteine der KI-Anmeldung (server/oauth.ts), ohne Server: `npm test`.
// Der ganze Ablauf (registrieren, erlauben, Code tauschen, MCP aufrufen) wird beim Entwickeln im Browser durchgespielt.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Die Datenbank landet in einem frischen Ordner – die echten Daten werden nie berührt
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-oauth-test-'));
const { checkRedirect, labelOf, pkceOk, redirectMatches } = await import('../server/oauth.ts');

test('Rücksprung-Adressen: https und localhost ja, fremdes http und gefährliche Schemata nein', () => {
  assert.ok(checkRedirect('https://claude.ai/api/mcp/auth_callback'));
  assert.ok(checkRedirect('http://localhost:53682/callback'));
  assert.ok(checkRedirect('http://127.0.0.1:9000/cb'));
  assert.ok(checkRedirect('cursor://anysphere.cursor-retrieval/oauth/callback'));
  assert.equal(checkRedirect('http://evil.example/cb'), null);
  assert.equal(checkRedirect('javascript:alert(1)'), null);
  assert.equal(checkRedirect('data:text/html,hi'), null);
  assert.equal(checkRedirect('https://claude.ai/cb#frag'), null);
  assert.equal(checkRedirect(''), null);
  assert.equal(checkRedirect(42), null);
});

test('Rücksprung-Adressen: genau gleich – nur auf localhost darf der Port wechseln', () => {
  const reg = ['http://localhost:5000/callback', 'https://claude.ai/api/mcp/auth_callback'];
  assert.ok(redirectMatches(reg, 'https://claude.ai/api/mcp/auth_callback'));
  assert.ok(redirectMatches(reg, 'http://localhost:61234/callback'));
  assert.equal(redirectMatches(reg, 'http://localhost:61234/other'), false);
  assert.equal(redirectMatches(reg, 'https://claude.ai/api/mcp/other'), false);
  assert.equal(redirectMatches(reg, 'http://127.0.0.1:5000/callback'), false);
});

test('PKCE: nur der passende Prüfwert öffnet den Code', () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  assert.ok(pkceOk(verifier, challenge));
  assert.equal(pkceOk(verifier + 'x', challenge), false);
  assert.equal(pkceOk('kurz', challenge), false);
  assert.equal(pkceOk(undefined, challenge), false);
});

test('Kurzname der KI für die Aktivität', () => {
  assert.equal(labelOf('Claude Code (incuzio)'), 'Claude');
  assert.equal(labelOf('claude.ai'), 'Claude');
  assert.equal(labelOf('Cursor'), 'Cursor');
  assert.equal(labelOf('Mein eigener Agent mit sehr langem Namen'), 'Mein eigener Agent mit s');
  assert.equal(labelOf('  '), 'AI');
  assert.equal(labelOf('  ', 'de'), 'KI');
  assert.equal(labelOf('  ', 'tr'), 'Yapay zekâ');
});
