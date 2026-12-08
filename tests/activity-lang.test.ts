// Sprache von Protokoll und Vorlagen (server/routes.ts, server/extra.ts, server/activity.ts): `npm test`.
// Sätze im Aktivitäts-Protokoll entstehen aus dem Katalog server-content:activity.* – gespeichert in der Sprache der
// handelnden Person, ausgeliefert in der Sprache dessen, der liest. Neue Bereiche aus Vorlagen bekommen ihren Startinhalt in
// der Sprache der Anfrage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-activity-lang-test-'));
process.env.DATA_DIR = DATA_DIR;
const { api, finishApi } = await import('../server/routes.ts');
await import('../server/extra.ts');
const { db, all } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');

finishApi();
const app = express();
app.use(langMiddleware);
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(async () => {
  await new Promise((r) => server.close(r));
  db.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

/** Eine Person mit eigener Sitzung (Cookie); jede Anfrage mit X-Lang. */
function client() {
  let cookie = '';
  return async (lang: string, method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: {
        'X-Lang': lang,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

const anna = client();
let teamId = '';

test('Neuer Bereich aus einer Vorlage: Startinhalt in der Sprache der Anfrage', async () => {
  assert.equal((await anna('de', 'POST', '/auth/register', { username: 'anna', password: 'geheim-geheim-1' })).status, 200);
  teamId = (await anna('de', 'POST', '/teams', { name: 'Studio' })).body.id;
  const texts = (boardId: string) => all<{ data: string }>('SELECT data FROM items WHERE board_id = ?', boardId)
    .map((r) => JSON.parse(r.data))
    .flatMap((d) => [d.title, d.text].filter((v): v is string => typeof v === 'string'));

  const de = (await anna('de', 'POST', `/teams/${teamId}/boards`, { name: 'Projektplan', template: 'project' })).body.id;
  assert.ok(texts(de).includes('Ziel & Umfang'), texts(de).join(' | '));
  assert.ok(!texts(de).includes('Goal & scope'));

  const en = (await anna('en', 'POST', `/teams/${teamId}/boards`, { name: 'Plan', template: 'project' })).body.id;
  assert.ok(texts(en).includes('Goal & scope'), texts(en).join(' | '));
});

test('Aktivität: Sätze aus dem Katalog, gelesen in der Sprache des Betrachters', async () => {
  await anna('de', 'POST', `/teams/${teamId}/tasks`, { title: 'Logo abstimmen', status: 'done' });
  await anna('de', 'POST', `/teams/${teamId}/events`, { title: 'Beta-Release', date: '2026-12-14', kind: 'milestone' });

  const read = async (lang: string) => (await anna(lang, 'GET', `/teams/${teamId}/activity`)).body.activity as { kind: string; text: string; meta: any }[];
  const de = await read('de');
  const en = await read('en');
  const tr = await read('tr');
  const of = (list: typeof de, kind: string) => list.find((a) => a.kind === kind)!;

  // Gespeichert mit Schlüssel und Werten – die App baut den Satz daraus in ihrer Sprache neu
  assert.equal(of(de, 'board.created').meta.i18n.key, 'server-content:activity.boardCreated');
  assert.equal(of(de, 'board.created').text, 'hat den Bereich „Plan“ angelegt');
  assert.equal(of(en, 'board.created').text, 'created the board “Plan”');
  assert.equal(of(de, 'task.created').text, 'hat die Aufgabe „Logo abstimmen“ angelegt (Fertig)');
  assert.equal(of(en, 'task.created').text, 'created the task “Logo abstimmen” (Done)');
  assert.equal(of(de, 'event.created').text, 'hat den Meilenstein „Beta-Release“ am 14.12.2026 eingetragen');
  assert.match(of(en, 'event.created').text, /^added the milestone “Beta-Release” on 12\/14\/2026$/);
  assert.equal(of(tr, 'board.created').text, '“Plan” panosunu oluşturdu');
  // Kein deutscher Satz mehr in der englischen oder türkischen Ansicht
  for (const a of [...en, ...tr]) assert.doesNotMatch(a.text, /\bhat (den|die|das)\b|angelegt|eingetragen/, a.text);
});

test('Board-Änderungen: der gesammelte Satz folgt der Sprache der Person, gelesen wird in der eigenen', async () => {
  const { trackItems, flushAllItems } = await import('../server/activity.ts');
  const boardId = all<{ id: string }>('SELECT id FROM boards WHERE team_id = ? ORDER BY created_at LIMIT 1', teamId)[0].id;
  trackItems(teamId, boardId, null, 'Anna', { added: [{ id: 'n1', type: 'note' }, { id: 'n2', type: 'note' }], edited: [], deleted: [] }, 'de');
  flushAllItems();
  const stored = all<{ text: string }>("SELECT text FROM activity WHERE kind = 'items.changed'")[0].text;
  assert.equal(stored, 'hat im Bereich „Projektplan“ 2 Notizen hinzugefügt');
  const en = (await anna('en', 'GET', `/teams/${teamId}/activity`)).body.activity.find((a: any) => a.kind === 'items.changed');
  assert.equal(en.text, 'added 2 notes in “Projektplan”');
});
