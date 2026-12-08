// Berichte in der App (Web-Routen in server/reports.ts): Rechte-Tabelle (401, 404, 403), can.delete, Ratenbremse,
// Locale der Anfrage – dazu die Schnappschüsse, die die Sprint-Routen der App (routes.ts POST/PATCH /sprints) schreiben.
// `npm test`. Die Datenbank liegt in einem frischen Ordner, der Server hört nur auf 127.0.0.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-reports-web-test-'));
process.env.SIGNUP_MODE = 'open';
const { api, finishApi } = await import('../server/routes.ts');
const { all, get, run } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
// Wie in server/index.ts: die Berichte hängen ihre Routen an `api`, bevor finishApi die Fehlerbehandlung anhängt
await import('../server/reports.ts');

finishApi();
const app = express();
app.use(langMiddleware);
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(() => {
  server.closeAllConnections();
  server.close();
});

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

const mia = client(); // legt das Team an (owner)
const ben = client(); // Mitglied
const cem = client(); // Mitglied, für die Ratenbremse
const eve = client(); // nicht im Team
let teamId = '';
let miaId = '';
type Summary = { id: string; title: string; periodFrom: string; can: { delete: boolean } };

test('Anmelden: Mia legt das Team an, Ben und Cem treten bei, Eve nicht', async () => {
  for (const [c, username, displayName] of [[mia, 'mia', 'Mia'], [ben, 'ben', 'Ben'], [cem, 'cem', 'Cem'], [eve, 'eve', 'Eve']] as const) {
    assert.equal((await c('POST', '/auth/register', { username, password: `geheim-geheim-${username}`, displayName })).status, 200, username);
  }
  teamId = (await mia('POST', '/teams', { name: 'Studio' })).body.id;
  assert.ok(teamId);
  miaId = get<{ id: string }>("SELECT id FROM users WHERE username = 'mia'")!.id;
  const code = get<{ invite_code: string }>('SELECT invite_code FROM teams WHERE id = ?', teamId)!.invite_code;
  for (const c of [ben, cem]) assert.equal((await c('POST', '/join', { code })).status, 200);
});

// ───────── Sprint-Routen der App → Schnappschüsse ─────────

const phases = (sprintId: string) => all<{ phase: string; n: number }>(
  'SELECT phase, json_array_length(tasks) AS n FROM sprint_snapshots WHERE sprint_id = ? ORDER BY phase DESC', sprintId,
).map((r) => `${r.phase}:${r.n}`);
let num = 0;
const taskIn = (sprintId: string, title: string) => {
  num++;
  run(
    `INSERT INTO tasks (id, team_id, title, description, status, priority, label, sprint_id, created_by, created_at, updated_at, num, position)
     VALUES (?, ?, ?, '', 'todo', 'medium', '', ?, ?, ?, ?, ?, ?)`,
    `wtask${String(num).padStart(4, '0')}`, teamId, title, sprintId, miaId, Date.now(), Date.now(), num, num,
  );
};

test('Sprint-Routen: Start, Ende und zurück auf geplant schreiben bzw. räumen die Schnappschüsse', async () => {
  const created = await mia('POST', `/teams/${teamId}/sprints`, { name: 'Sprint 1', startDate: '2026-11-30', endDate: '2026-12-11' });
  assert.equal(created.status, 200);
  const id: string = created.body.sprint.id;
  assert.deepEqual(phases(id), [], 'geplant: noch nichts');
  taskIn(id, 'Login');
  taskIn(id, 'Rangliste');

  assert.equal((await ben('PATCH', `/sprints/${id}`, { status: 'active' })).status, 200, 'auch ein Mitglied darf starten');
  assert.deepEqual(phases(id), ['start:2']);
  taskIn(id, 'Sound');
  await mia('PATCH', `/sprints/${id}`, { name: 'Sprint 1 – umbenannt' });
  assert.deepEqual(phases(id), ['start:2'], 'ohne Statuswechsel kein neuer Schnappschuss');
  await mia('PATCH', `/sprints/${id}`, { status: 'done' });
  assert.deepEqual(phases(id), ['start:2', 'end:3']);

  // Eine fremde Person ändert nichts – auch keine Schnappschüsse
  assert.equal((await eve('PATCH', `/sprints/${id}`, { status: 'planned' })).status, 404);
  assert.deepEqual(phases(id), ['start:2', 'end:3']);

  await mia('PATCH', `/sprints/${id}`, { status: 'planned' });
  assert.deepEqual(phases(id), [], 'zurück auf geplant räumt beide weg');
});

test('Sprint-Routen: gleich als „abgeschlossen“ angelegt, ohne Aufgaben – kein (leerer) Ende-Schnappschuss', async () => {
  const late = await mia('POST', `/teams/${teamId}/sprints`, { name: 'Nachgetragen', status: 'done', startDate: '2026-11-02', endDate: '2026-11-13' });
  assert.equal(late.status, 200);
  const id: string = late.body.sprint.id;
  assert.deepEqual(phases(id), []);
  taskIn(id, 'Später zugeordnet');
  const report = await mia('POST', `/teams/${teamId}/reports`, { kind: 'sprint', sprint: id });
  assert.equal(report.status, 201);
  const overview = report.body.doc.sections.find((s: { id: string }) => s.id === 'overview');
  const planned = overview.blocks[0].items.find((k: { label: string }) => k.label === 'Planned');
  assert.equal(planned.value, '1', 'die später zugeordnete Aufgabe zählt');
  const active = await mia('POST', `/teams/${teamId}/sprints`, { name: 'Sofort aktiv', status: 'active' });
  assert.deepEqual(phases(active.body.sprint.id), [], 'leerer Start wäre wertlos');
});

// ───────── Berichte: Rechte ─────────

let miaReport = '';
let benReport = '';

test('Ohne Sitzung: 401 auf allen Wegen', async () => {
  miaReport = (await mia('POST', `/teams/${teamId}/reports`, { kind: 'project' })).body.report.id;
  assert.ok(miaReport);
  const anon = client();
  for (const [method, url] of [
    ['GET', `/teams/${teamId}/reports`], ['POST', `/teams/${teamId}/reports`], ['GET', `/reports/${miaReport}`],
    ['GET', `/reports/${miaReport}/export?format=md`], ['PATCH', `/reports/${miaReport}`], ['DELETE', `/reports/${miaReport}`],
  ] as const) {
    assert.equal((await anon(method, url, method === 'POST' || method === 'PATCH' ? { kind: 'project', note: 'x' } : undefined)).status, 401, `${method} ${url}`);
  }
});

test('Nicht im Team: 404 für Liste, Erstellen, Lesen, Datei, Ändern und Löschen – nichts verrät den Bericht', async () => {
  const cases: [string, string, unknown][] = [
    ['GET', `/teams/${teamId}/reports`, undefined],
    ['POST', `/teams/${teamId}/reports`, { kind: 'project' }],
    ['GET', `/reports/${miaReport}`, undefined],
    ['GET', `/reports/${miaReport}/export?format=pdf`, undefined],
    ['PATCH', `/reports/${miaReport}`, { note: 'Von Eve' }],
    ['DELETE', `/reports/${miaReport}`, undefined],
  ];
  for (const [method, url, body] of cases) {
    const res = await eve(method, url, body);
    assert.equal(res.status, 404, `${method} ${url}`);
    assert.equal(res.body.report, undefined);
    assert.equal(res.body.doc, undefined);
  }
  const unknown = await eve('GET', '/reports/gibtesnicht1', undefined, { 'X-Lang': 'de' });
  const foreign = await eve('GET', `/reports/${miaReport}`, undefined, { 'X-Lang': 'de' });
  assert.deepEqual([unknown.status, unknown.body], [foreign.status, foreign.body], 'fremd und unbekannt sehen gleich aus');
  assert.equal(foreign.body.error, 'Diesen Bericht gibt es nicht.');
  const row = get<{ note: string; note_by: string | null }>('SELECT note, note_by FROM reports WHERE id = ?', miaReport)!;
  assert.deepEqual([row.note, row.note_by], ['', null], 'Eves Fazit kam nicht an');
});

test('Mitglied: eigene Berichte löschen, fremde nicht (403) – can.delete passt dazu; owner darf jeden', async () => {
  const created = await ben('POST', `/teams/${teamId}/reports`, { kind: 'weekly' });
  assert.equal(created.status, 201);
  benReport = created.body.report.id;
  assert.deepEqual(created.body.report.can, { delete: true });

  const benList: Summary[] = (await ben('GET', `/teams/${teamId}/reports`)).body.reports;
  assert.equal(benList.find((r) => r.id === benReport)!.can.delete, true);
  assert.equal(benList.find((r) => r.id === miaReport)!.can.delete, false);
  assert.deepEqual((await ben('GET', `/reports/${miaReport}`)).body.report.can, { delete: false });
  const miaList: Summary[] = (await mia('GET', `/teams/${teamId}/reports`)).body.reports;
  assert.ok(miaList.length >= 3 && miaList.every((r) => r.can.delete), 'owner: alle löschbar');

  // Fazit darf jedes Mitglied schreiben – can.delete bleibt dabei, wie es ist
  const noted = await ben('PATCH', `/reports/${miaReport}`, { note: 'Von Ben ergänzt.' });
  assert.equal(noted.status, 200);
  assert.deepEqual([noted.body.report.note, noted.body.report.noteBy, noted.body.report.can], ['Von Ben ergänzt.', 'Ben', { delete: false }]);

  const denied = await ben('DELETE', `/reports/${miaReport}`, undefined, { 'X-Lang': 'de' });
  assert.equal(denied.status, 403);
  assert.match(denied.body.error, /Bericht|löschen/);
  assert.ok(get('SELECT id FROM reports WHERE id = ?', miaReport), 'Mias Bericht bleibt');

  assert.equal((await ben('DELETE', `/reports/${benReport}`)).status, 200);
  assert.equal(get('SELECT id FROM reports WHERE id = ?', benReport), undefined);
  assert.equal((await ben('GET', `/reports/${benReport}`)).status, 404);

  const another = (await ben('POST', `/teams/${teamId}/reports`, { kind: 'project' })).body.report.id;
  assert.equal((await mia('DELETE', `/reports/${another}`)).status, 200, 'owner löscht den Bericht eines Mitglieds');
  assert.equal(get('SELECT id FROM reports WHERE id = ?', another), undefined);
});

test('Ratenbremse: 20 Berichte pro Minute und Person – andere Personen bremst das nicht', async () => {
  for (let i = 0; i < 20; i++) assert.equal((await cem('POST', `/teams/${teamId}/reports`, { kind: 'project' })).status, 201, `Bericht ${i + 1}`);
  const blocked = await cem('POST', `/teams/${teamId}/reports`, { kind: 'project' }, { 'X-Lang': 'de' });
  assert.deepEqual([blocked.status, blocked.body.error], [429, 'Zu viele Berichte in kurzer Zeit – warte einen Moment.']);
  assert.equal((await cem('GET', `/teams/${teamId}/reports`)).status, 200, 'Lesen geht weiter');
  assert.equal((await ben('POST', `/teams/${teamId}/reports`, { kind: 'project' })).status, 201, 'Ben hat seinen eigenen Topf');
  assert.equal((await mia('POST', `/teams/${teamId}/reports`, { kind: 'project' })).status, 201);
});

// ───────── Locale der Anfrage ─────────

test('Locale: regionales Englisch aus Accept-Language – Liste, Ansicht und Datei mit demselben Datum', async () => {
  const gb = { 'Accept-Language': 'en-GB,en;q=0.9' };
  const us = { 'Accept-Language': 'en-US,en;q=0.9' };
  const pick = async (headers: Record<string, string>) =>
    ((await mia('GET', `/teams/${teamId}/reports`, undefined, headers)).body.reports as Summary[]).find((r) => r.id === miaReport)!;
  const ukRow = await pick(gb);
  const [y, m, d] = ukRow.periodFrom.split('-');
  assert.equal(ukRow.title, `Project status ${d}/${m}/${y}`);
  assert.equal((await pick(us)).title, `Project status ${m}/${d}/${y}`);
  assert.equal((await pick({ 'X-Lang': 'de' })).title, `Projektstand ${d}.${m}.${y}`);

  const view = await mia('GET', `/reports/${miaReport}`, undefined, gb);
  assert.deepEqual([view.body.report.title, view.body.doc.title], [ukRow.title, ukRow.title], 'Kopf und Liste gleich');
  const file = await mia('GET', `/reports/${miaReport}/export?format=md`, undefined, gb);
  assert.equal(file.status, 200);
  assert.ok(String(file.body).startsWith(`# ${ukRow.title}\n`), String(file.body).slice(0, 60));
  assert.match(file.headers.get('content-disposition') ?? '', new RegExp(`${d}-${m}-${y}|${y}-${m}-${d}`));
});
