// Tests für den Export einzelner Notizbuch-Seiten und ganzer Notizbücher als Markdown und PDF: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-nb-export-test-'));
process.env.DATA_DIR = DATA_DIR;

const { api, finishApi } = await import('../server/routes.ts');
await import('../server/notebooks.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { db } = await import('../server/db.ts');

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

function client(lang = 'de') {
  let cookie = '';
  return async (method: string, url: string, body?: unknown) => {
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
    const buf = Buffer.from(await res.arrayBuffer());
    const ct = res.headers.get('content-type') || '';
    return {
      status: res.status,
      headers: res.headers,
      buf,
      text: buf.toString('utf8'),
      json: ct.includes('application/json') ? JSON.parse(buf.toString('utf8')) : null,
    };
  };
}

test('Einzelne Seite und ganzes Notizbuch als Markdown und PDF exportieren (inkl. Zugriffsrecht)', async () => {
  const anna = client('de');
  assert.equal((await anna('POST', '/auth/register', { username: 'anna', password: 'geheim-geheim-1' })).status, 200);
  const team = await anna('POST', '/teams', { name: 'Produktteam' });
  assert.equal(team.status, 200);
  const teamId = team.json.id as string;

  const nb = await anna('POST', `/teams/${teamId}/boards`, { name: 'Architektur & Notizen', kind: 'notebook' });
  assert.equal(nb.status, 200);
  const boardId = nb.json.id as string;

  const richBody = [
    '## Überblick',
    '',
    'Ein Absatz mit **Fett**, `Code` und [[Detailseite]].',
    '',
    '- [x] Erledigter Punkt',
    '- [ ] Offener Punkt',
    '',
    '> Wichtiger Hinweis im Zitat.',
    '',
    '```ts',
    'const ok = true;',
    '```',
    '',
    '| Spalte A | Spalte B |',
    '| --- | --- |',
    '| Wert 1 | Wert 2 |',
    '',
    '---',
  ].join('\n');

  const p1 = await anna('POST', `/boards/${boardId}/pages`, { title: 'Startseite', body: richBody });
  assert.equal(p1.status, 201);
  const p1Id = p1.json.page.id as string;

  const p2 = await anna('POST', `/boards/${boardId}/pages`, {
    title: 'Detailseite',
    body: '# Unterkapitel\n\nText auf der Unterseite.',
    parent: p1Id,
  });
  assert.equal(p2.status, 201);

  // 1. Einzelne Seite als Markdown
  const pageMd = await anna('GET', `/pages/${p1Id}/export?format=md`);
  assert.equal(pageMd.status, 200);
  assert.match(pageMd.headers.get('content-type') || '', /text\/markdown/);
  assert.match(pageMd.headers.get('content-disposition') || '', /Startseite\.md/);
  assert.match(pageMd.text, /^# Startseite\n\n## Überblick/);
  assert.match(pageMd.text, /\| Wert 1 \| Wert 2 \|/);

  // 2. Einzelne Seite als PDF
  const pagePdf = await anna('GET', `/pages/${p1Id}/export?format=pdf`);
  assert.equal(pagePdf.status, 200);
  assert.equal(pagePdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pagePdf.buf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pagePdf.buf.length > 1000);

  // 3. Ganzes Notizbuch als Markdown (Inhaltsverzeichnis + Baumreihenfolge + verschobene Überschriften)
  const nbMd = await anna('GET', `/boards/${boardId}/pages/export?format=md`);
  assert.equal(nbMd.status, 200);
  assert.match(nbMd.headers.get('content-type') || '', /text\/markdown/);
  assert.match(nbMd.text, /^# Architektur & Notizen/);
  assert.match(nbMd.text, /3 Seiten/);
  assert.match(nbMd.text, /- Startseite\n  - Detailseite/);
  assert.match(nbMd.text, /## Startseite[\s\S]*### Detailseite/);
  assert.match(nbMd.text, /#### Unterkapitel/);

  // 4. Ganzes Notizbuch als PDF
  const nbPdf = await anna('GET', `/boards/${boardId}/pages/export?format=pdf`);
  assert.equal(nbPdf.status, 200);
  assert.equal(nbPdf.headers.get('content-type'), 'application/pdf');
  assert.equal(nbPdf.buf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(nbPdf.buf.length > 1500);

  // 5. Ungültiges Format -> 400
  assert.equal((await anna('GET', `/pages/${p1Id}/export?format=docx`)).status, 400);
  assert.equal((await anna('GET', `/boards/${boardId}/pages/export?format=zip`)).status, 400);

  // 6. Fremde Person außerhalb des Teams -> 404
  const fremd = client('de');
  assert.equal((await fremd('POST', '/auth/register', { username: 'fremd', password: 'geheim-geheim-2' })).status, 200);
  assert.equal((await fremd('GET', `/pages/${p1Id}/export?format=md`)).status, 404);
  assert.equal((await fremd('GET', `/boards/${boardId}/pages/export?format=pdf`)).status, 404);
});

test('inlinePlain bleibt bei vielen offenen Klammern schnell (kein Ausbremsen des Servers)', async () => {
  const { inlinePlain } = await import('../server/notebook-export.ts');
  // Gewöhnliche Fälle bleiben gleich
  assert.equal(inlinePlain('Siehe [[Plan|den Plan]] und [Doku](https://x.test/a) mit **fett**'), 'Siehe den Plan und Doku mit fett');
  assert.equal(inlinePlain('[[Startseite]]'), 'Startseite');
  // Böswillige Eingaben: früher quadratisch (60.000 Zeichen „[[“ = 7 s)
  for (const evil of ['[['.repeat(50_000), '['.repeat(100_000), '[a]('.repeat(25_000), '[[a|'.repeat(25_000)]) {
    const t0 = performance.now();
    inlinePlain(evil);
    const ms = performance.now() - t0;
    assert.ok(ms < 500, `${evil.slice(0, 4)}… brauchte ${Math.round(ms)} ms`);
  }
});
