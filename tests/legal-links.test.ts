// Tests für die Links auf Datenschutzerklärung und Impressum (server/legal.ts, GET /api/config): `npm test`.
// PRIVACY_URL und IMPRINT_URL sind freiwillig; nur http/https-Adressen kommen bei der App an, alles andere wird zu null
// (dann zeigt die App keinen Link).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-legal-test-'));
process.env.DATA_DIR = DATA_DIR;
delete process.env.PRIVACY_URL;
delete process.env.IMPRINT_URL;
const { legalUrl, legalLinks, invalidLegalVars } = await import('../server/legal.ts');
const { api, finishApi } = await import('../server/routes.ts');
const { db } = await import('../server/db.ts');

finishApi();
const app = express();
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(async () => {
  delete process.env.PRIVACY_URL;
  delete process.env.IMPRINT_URL;
  await new Promise((r) => server.close(r));
  db.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

/** /api/config ohne Anmeldung, mit den gerade gesetzten Umgebungsvariablen */
async function config(env: { PRIVACY_URL?: string; IMPRINT_URL?: string }) {
  for (const name of ['PRIVACY_URL', 'IMPRINT_URL'] as const) {
    if (env[name] === undefined) delete process.env[name];
    else process.env[name] = env[name];
  }
  const res = await fetch(`${base}/config`);
  assert.equal(res.status, 200);
  return res.json() as Promise<{ privacyUrl: string | null; imprintUrl: string | null }>;
}

test('legalUrl nimmt nur http- und https-Adressen an', () => {
  assert.equal(legalUrl('https://incuzio.com/privacy'), 'https://incuzio.com/privacy');
  assert.equal(legalUrl('  https://ibrahimaldemir.de/impressum/  '), 'https://ibrahimaldemir.de/impressum/');
  assert.equal(legalUrl('http://localhost:4931/datenschutz'), 'http://localhost:4931/datenschutz');
  assert.equal(legalUrl('HTTPS://Incuzio.com'), 'https://incuzio.com/');
  for (const bad of [
    undefined, null, '', '   ', 'incuzio.com/privacy', '//incuzio.com/privacy', '/privacy', 'javascript:alert(1)',
    'JavaScript:alert(1)', 'data:text/html,<b>x</b>', 'mailto:datenschutz@example.com', 'ftp://example.com/privacy',
    'https://user:pass@example.com/privacy', 'https://', 'not a url', `https://example.com/${'x'.repeat(2100)}`,
  ]) {
    assert.equal(legalUrl(bad), null, `soll abgelehnt werden: ${String(bad).slice(0, 60)}`);
  }
});

test('legalLinks und invalidLegalVars lesen PRIVACY_URL und IMPRINT_URL', () => {
  assert.deepEqual(legalLinks({}), { privacyUrl: null, imprintUrl: null });
  assert.deepEqual(
    legalLinks({ PRIVACY_URL: 'https://incuzio.com/privacy', IMPRINT_URL: 'https://ibrahimaldemir.de/impressum/' }),
    { privacyUrl: 'https://incuzio.com/privacy', imprintUrl: 'https://ibrahimaldemir.de/impressum/' },
  );
  assert.deepEqual(invalidLegalVars({}), []);
  assert.deepEqual(invalidLegalVars({ PRIVACY_URL: '', IMPRINT_URL: '  ' }), []);
  assert.deepEqual(invalidLegalVars({ PRIVACY_URL: 'javascript:alert(1)', IMPRINT_URL: 'https://example.com/imprint' }), ['PRIVACY_URL']);
  assert.deepEqual(invalidLegalVars({ PRIVACY_URL: 'example.com', IMPRINT_URL: 'ftp://example.com' }), ['PRIVACY_URL', 'IMPRINT_URL']);
});

test('GET /api/config: nicht gesetzt → beide null (die App zeigt keine Links)', async () => {
  const cfg = await config({});
  assert.equal(cfg.privacyUrl, null);
  assert.equal(cfg.imprintUrl, null);
  assert.ok('privacyUrl' in cfg && 'imprintUrl' in cfg, 'die Felder sind immer da, notfalls null');
});

test('GET /api/config: gesetzt → die Adressen kommen ohne Anmeldung bei der App an', async () => {
  const cfg = await config({ PRIVACY_URL: 'https://incuzio.com/privacy', IMPRINT_URL: 'https://ibrahimaldemir.de/impressum/' });
  assert.equal(cfg.privacyUrl, 'https://incuzio.com/privacy');
  assert.equal(cfg.imprintUrl, 'https://ibrahimaldemir.de/impressum/');
});

test('GET /api/config: nur eine gesetzt → nur diese', async () => {
  const cfg = await config({ IMPRINT_URL: 'https://example.com/imprint' });
  assert.equal(cfg.privacyUrl, null);
  assert.equal(cfg.imprintUrl, 'https://example.com/imprint');
});

test('GET /api/config: ungültig → ignoriert (null)', async () => {
  const cfg = await config({ PRIVACY_URL: 'javascript:alert(document.cookie)', IMPRINT_URL: 'impressum.html' });
  assert.equal(cfg.privacyUrl, null);
  assert.equal(cfg.imprintUrl, null);
  const leer = await config({ PRIVACY_URL: '   ', IMPRINT_URL: '' });
  assert.deepEqual([leer.privacyUrl, leer.imprintUrl], [null, null]);
});
