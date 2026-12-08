// Tests für die Registrierung mit SIGNUP_MODE=invite (server/routes.ts): `npm test`.
// Die Anmeldeseite zeigt dann keinen Reiter „Registrieren“ – hier wird geprüft, dass auch der Server ohne Einladung ablehnt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-signup-test-'));
process.env.DATA_DIR = DATA_DIR;
process.env.SIGNUP_MODE = 'invite';
const { api, finishApi } = await import('../server/routes.ts');
const { db, get } = await import('../server/db.ts');

finishApi();
const app = express();
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(async () => {
  await new Promise((r) => server.close(r));
  db.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

/** Eine Person mit eigener Sitzung (Cookie). */
function client() {
  let cookie = '';
  return async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}
const users = () => get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n;

test('Nur mit Einladung: Das erste Konto ist frei, danach lehnt der Server ohne gültigen Einladungslink ab', async () => {
  const anna = client();
  const cfg = (await anna('GET', '/config')).body;
  assert.deepEqual([cfg.signupMode, cfg.firstUser], ['invite', true]);

  // Das allererste Konto braucht keine Einladung – sonst käme niemand hinein
  const first = await anna('POST', '/auth/register', { username: 'anna', password: 'geheim-geheim-1' });
  assert.equal(first.status, 200);
  assert.equal((await anna('GET', '/config')).body.firstUser, false);

  // Ohne Einladung, mit leerer oder falscher: abgelehnt, und es entsteht kein Konto
  for (const invite of [undefined, '', 'gibtesnicht1']) {
    const res = await client()('POST', '/auth/register', { username: 'ben', password: 'geheim-geheim-2', invite });
    assert.equal(res.status, 403, `Einladung: ${JSON.stringify(invite)}`);
    assert.match(res.body.error, /invite link/);
  }
  assert.equal(users(), 1);

  // Mit dem Einladungslink eines Teams klappt es
  const team = await anna('POST', '/teams', { name: 'Leseclub' });
  assert.equal(team.status, 200);
  const code = get<{ invite_code: string }>('SELECT invite_code FROM teams WHERE id = ?', team.body.id)!.invite_code;
  const ben = await client()('POST', '/auth/register', { username: 'ben', password: 'geheim-geheim-2', invite: code });
  assert.equal(ben.status, 200);
  assert.equal(ben.body.user.username, 'ben');
  assert.equal(users(), 2);
});
