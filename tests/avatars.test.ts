// Tests für Bilder von Personen und Teams und für Icon und Farbe eines Teams (server/routes.ts): `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-avatar-test-'));
process.env.SIGNUP_MODE = 'open';
const { api, finishApi, readAvatar } = await import('../server/routes.ts');
const { all, get } = await import('../server/db.ts');

finishApi();
const app = express();
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(() => server.close());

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
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, type, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
}

// Ein echtes kleines PNG (2×2 Pixel), von Hand zusammengesetzt
function png(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(head) >>> 0);
    return Buffer.concat([len, head, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png();
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString('base64')}`;

const anna = client();
const ben = client();
let teamId = '';

test('Nur echte Bilder: Der Inhalt zählt, nicht die Angabe davor', () => {
  assert.equal(readAvatar(dataUrl('image/png', PNG)).mime, 'image/png');
  // Als JPEG ausgegeben, ist aber ein PNG – gespeichert wird, was es wirklich ist
  assert.equal(readAvatar(dataUrl('image/jpeg', PNG)).mime, 'image/png');
  assert.equal(readAvatar(dataUrl('image/webp', Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(8)]))).mime, 'image/webp');
  for (const bad of [undefined, '', 'kein bild', dataUrl('image/svg+xml', Buffer.from('<svg onload="alert(1)"/>')), dataUrl('image/png', Buffer.from('<html><script>alert(1)</script>')), dataUrl('text/html', PNG)]) {
    assert.throws(() => readAvatar(bad), /image/, String(bad).slice(0, 40));
  }
  // err.message ist Englisch; in der Antwort steht die Meldung in der Sprache der Person (textIn)
  assert.throws(() => readAvatar(dataUrl('image/png', Buffer.concat([PNG, Buffer.alloc(401 * 1024)]))), (err: any) => /too large/.test(err.message) && /zu groß/.test(err.textIn('de')));
});

test('Profilbild: setzen, abrufen, ersetzen, entfernen – das alte Bild wird weggeräumt', async () => {
  const reg = await anna('POST', '/auth/register', { username: 'anna', password: 'geheim-geheim-1', displayName: 'Anna' });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.user.avatar, null);

  const set = await anna('PUT', '/me/avatar', { image: dataUrl('image/png', PNG) });
  assert.equal(set.status, 200);
  assert.match(set.body.user.avatar, /^\/api\/avatars\/[\w-]{21}$/);
  const first = set.body.user.avatar.slice(4);

  const img = await anna('GET', first);
  assert.deepEqual([img.status, img.type], [200, 'image/png']);
  assert.ok(PNG.equals(img.body));
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  assert.match(img.headers.get('content-security-policy') ?? '', /sandbox/);
  assert.match(img.headers.get('cache-control') ?? '', /immutable/);
  // Ohne Anmeldung gibt es kein Bild
  assert.equal((await client()('GET', first)).status, 401);

  // Name ändern lässt das Bild stehen
  const renamed = await anna('PATCH', '/me', { displayName: 'Anna B.' });
  assert.deepEqual([renamed.body.user.displayName, renamed.body.user.avatar], ['Anna B.', '/api' + first]);

  // Neues Bild: neue Adresse, das alte ist weg
  const again = await anna('PUT', '/me/avatar', { image: dataUrl('image/png', PNG) });
  assert.notEqual(again.body.user.avatar, '/api' + first);
  assert.equal((await anna('GET', first)).status, 404);
  assert.equal(all('SELECT 1 FROM avatars').length, 1);

  assert.equal((await anna('PUT', '/me/avatar', { image: 'data:image/png;base64,AAAA' })).status, 400);
  assert.equal((await anna('GET', '/me')).body.user.avatar, again.body.user.avatar); // ein abgelehntes Bild ändert nichts

  const gone = await anna('DELETE', '/me/avatar');
  assert.equal(gone.body.user.avatar, null);
  assert.equal(all('SELECT 1 FROM avatars').length, 0);
});

test('Team: Name, Icon, Farbe und Bild – nur Besitzer und Admins; Mitglieder sehen es', async () => {
  teamId = (await anna('POST', '/teams', { name: 'Sternenstaub' })).body.id;
  const fresh = (await anna('GET', `/teams/${teamId}`)).body.team;
  assert.deepEqual([fresh.name, fresh.icon, fresh.color, fresh.avatar], ['Sternenstaub', '', '', null]);

  assert.equal((await anna('PATCH', `/teams/${teamId}`, { name: 'Sternenstaub 2', icon: 'rocket', color: 'purple' })).status, 200);
  assert.equal((await anna('PATCH', `/teams/${teamId}`, { icon: '<script>' })).status, 400);
  assert.equal((await anna('PATCH', `/teams/${teamId}`, { color: 'neon' })).status, 400);
  const pic = await anna('PUT', `/teams/${teamId}/avatar`, { image: dataUrl('image/png', PNG) });
  assert.match(pic.body.avatar, /^\/api\/avatars\//);
  await anna('PUT', '/me/avatar', { image: dataUrl('image/png', PNG) });

  // Ben tritt bei: Er sieht Name, Aussehen und Annas Bild, darf am Team aber nichts ändern
  await ben('POST', '/auth/register', { username: 'ben', password: 'geheim-geheim-2' });
  const code = get<{ invite_code: string }>('SELECT invite_code FROM teams WHERE id = ?', teamId)!.invite_code;
  await ben('POST', '/join', { code });
  const seen = (await ben('GET', `/teams/${teamId}`)).body;
  assert.deepEqual([seen.team.name, seen.team.icon, seen.team.color, seen.team.avatar], ['Sternenstaub 2', 'rocket', 'purple', pic.body.avatar]);
  assert.match(seen.members.find((m: { username: string }) => m.username === 'anna').avatar, /^\/api\/avatars\//);
  assert.equal(seen.members.find((m: { username: string }) => m.username === 'ben').avatar, null);
  const list = (await ben('GET', '/teams')).body.teams[0];
  assert.deepEqual([list.icon, list.color, list.avatar], ['rocket', 'purple', pic.body.avatar]);
  assert.equal((await ben('GET', pic.body.avatar.slice(4))).status, 200);
  assert.equal((await ben('PUT', `/teams/${teamId}/avatar`, { image: dataUrl('image/png', PNG) })).status, 403);
  assert.equal((await ben('DELETE', `/teams/${teamId}/avatar`)).status, 403);
  assert.equal((await ben('PATCH', `/teams/${teamId}`, { icon: 'ghost' })).status, 403);

  // Umbenennen steht im Protokoll, Icon und Farbe nicht (gespeichert in der Sprache der Anfrage – hier ohne X-Lang: Englisch)
  const log = all<{ kind: string; text: string }>('SELECT kind, text FROM activity WHERE team_id = ?', teamId).filter((a) => a.kind === 'team.renamed');
  assert.deepEqual(log.map((a) => a.text), ['renamed the team to “Sternenstaub 2”']);

  // Icon und Farbe wieder leer: dann stehen die Anfangsbuchstaben da
  await anna('PATCH', `/teams/${teamId}`, { icon: '', color: '' });
  assert.equal((await anna('DELETE', `/teams/${teamId}/avatar`)).body.avatar, null);
  const back = (await anna('GET', `/teams/${teamId}`)).body.team;
  assert.deepEqual([back.icon, back.color, back.avatar], ['', '', null]);
});

test('Team löschen räumt sein Bild mit weg', async () => {
  await anna('PUT', `/teams/${teamId}/avatar`, { image: dataUrl('image/png', PNG) });
  assert.equal(all('SELECT 1 FROM avatars').length, 2); // Annas Bild und das des Teams
  assert.equal((await anna('DELETE', `/teams/${teamId}`)).status, 200);
  assert.equal(all('SELECT 1 FROM avatars').length, 1);
});
