// Tests für die Regeln für KI-Änderungen (server/ai-review.ts): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-review-test-'));
const { all, get, run } = await import('../server/db.ts');
const { commitOps, itemsOf } = await import('../server/ai-tools.ts');
const review = await import('../server/ai-review.ts');
const { userOps } = await import('../server/ws.ts');

const now = Date.now();
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', ?)", now);
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Team', 'inv0001', ?)", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Karte', ?, ?)", now, now);
const put = (id: string, type: string, x: number, data: Record<string, unknown>, by: string | null = 'user01') =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, created_by, updated_at, content_at, content_by) VALUES (?, ?, ?, ?, 0, 160, 80, 0, ?, ?, ?, ?, ?)',
    'board01', id, type, x, JSON.stringify(data), by, now - 60_000, now - 60_000, by);
put('mod001', 'shape', 0, { text: 'Anmeldung', role: 'module' });
put('store01', 'shape', 300, { text: 'Datenbank', role: 'store' });
put('line01', 'line', 0, { from: 'mod001', to: 'store01', rel: 'reads' });
put('note01', 'note', 600, { text: 'Geprüfte Regel', verified: { by: 'user01', name: 'Anna', at: now - 30_000 } });
put('note02', 'note', 900, { text: 'Alte Notiz von Anna' });
for (let i = 0; i < 22; i++) put(`free${String(i).padStart(2, '0')}`, 'note', 1200 + i * 10, { text: `Notiz ${i}` });

const bot = () => ({ teamId: 'team01', boardId: 'board01', userId: null, actor: 'Bot (API)', via: 'api' as const, images: { count: 0, bytes: 0 }, batch: `b${Math.random()}`, tool: 'test' });
const reasons = (ops: any[], lang = 'de') => review.bigReasons(bot(), 'board01', itemsOf('board01'), ops, lang);
const anna = { id: 'user01', name: 'Anna' };

test('Große Umbauten erkennen – so, wie das Team es entschieden hat', () => {
  assert.match(reasons([{ op: 'del', id: 'mod001' }])[0], /^Baustein löschen: Modul „Anmeldung“/);
  assert.match(reasons([{ op: 'del', id: 'mod001' }], 'en')[0], /^Delete building block: Module “Anmeldung”/); // ohne Sprache englisch
  assert.match(reasons([{ op: 'del', id: 'note01' }])[0], /^geprüftes Element löschen/);
  assert.match(reasons([{ op: 'del', id: 'line01' }])[0], /^Verbindung zwischen Bausteinen löschen/);
  assert.match(reasons([{ op: 'patch', id: 'mod001', patch: { data: { role: 'api' } } }])[0], /^Art ändern: „Anmeldung“ \(Modul → Schnittstelle\)/);
  assert.match(reasons([{ op: 'patch', id: 'line01', patch: { data: { to: 'note02' } } }])[0], /^Verbindung umhängen/);
  assert.match(reasons(Array.from({ length: 21 }, (_, i) => ({ op: 'patch', id: `free${String(i).padStart(2, '0')}`, patch: { x: 5000 } })))[0], /21 fremde Elemente/);
  // Klein und direkt: Text einer Notiz ändern, ein paar Elemente verschieben, eine lose Notiz löschen
  assert.deepEqual(reasons([{ op: 'patch', id: 'note02', patch: { data: { text: 'neu' } } }]), []);
  assert.deepEqual(reasons(Array.from({ length: 20 }, (_, i) => ({ op: 'patch', id: `free${String(i).padStart(2, '0')}`, patch: { x: 5000 } }))), []);
  assert.deepEqual(reasons([{ op: 'del', id: 'free00' }]), []);
});

test('Was die KI selbst angelegt hat, darf sie frei ändern und löschen; alles landet im Protokoll', () => {
  const ctx = bot();
  commitOps(ctx, 'board01', itemsOf('board01'), [{ op: 'put', item: { id: 'own001', type: 'shape', x: 0, y: 500, w: 160, h: 80, z: 0, data: { text: 'Eigener Baustein', role: 'module', via: 'api' } } }]);
  const rows = all<any>("SELECT * FROM ai_changes WHERE target_id = 'own001'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].before, null);
  assert.equal(rows[0].actor, 'Bot (API)');
  assert.deepEqual(reasons([{ op: 'del', id: 'own001' }]), []);
  // Eine andere KI darf den Baustein nicht einfach löschen
  const other = { ...bot(), actor: 'Anderer Bot (API)' };
  assert.equal(review.bigReasons(other, 'board01', itemsOf('board01'), [{ op: 'del', id: 'own001' }]).length, 1);
});

test('commitOps hält große Umbauten an; der angenommene Vorschlag wird ausgeführt und gilt als geprüft', () => {
  const ctx = bot();
  assert.throws(() => commitOps(ctx, 'board01', itemsOf('board01'), [{ op: 'patch', id: 'mod001', patch: { data: { role: 'api' } } }]), review.ProposalNeeded);
  assert.equal(itemsOf('board01').mod001.data.role, 'module'); // nichts passiert
  let err: InstanceType<typeof review.ProposalNeeded> | null = null;
  try { commitOps(ctx, 'board01', itemsOf('board01'), [{ op: 'patch', id: 'mod001', patch: { data: { role: 'api' } } }]); } catch (e) { err = e as never; }
  const p = review.saveProposal(ctx, err!);
  assert.equal(p.status, 'open');
  assert.equal(review.openProposals('team01'), 1);
  const out = review.acceptProposal('team01', anna, p.id);
  assert.equal(out.applied, 1);
  const m1 = itemsOf('board01').mod001;
  assert.equal(m1.data.role, 'api');
  assert.equal(m1.data.verified.name, 'Anna');
  assert.equal(review.openProposals('team01'), 0);
  assert.throws(() => review.acceptProposal('team01', anna, p.id, 'de'), /schon entschieden/);
  assert.throws(() => review.acceptProposal('team01', anna, p.id), /already been decided/);
});

test('Übernehmen setzt den Prüfvermerk, Rückgängig stellt den alten Stand her', () => {
  const ctx = bot();
  commitOps(ctx, 'board01', itemsOf('board01'), [{ op: 'patch', id: 'note02', patch: { data: { text: 'Von der KI umgeschrieben' } } }]);
  assert.equal(itemsOf('board01').note02.data.text, 'Von der KI umgeschrieben');
  const rows = all<any>('SELECT * FROM ai_changes WHERE batch = ?', ctx.batch);
  const r = review.revertChanges('team01', anna, rows);
  assert.equal(r.reverted, 1);
  assert.equal(itemsOf('board01').note02.data.text, 'Alte Notiz von Anna');

  const ctx2 = bot();
  commitOps(ctx2, 'board01', itemsOf('board01'), [{ op: 'put', item: { id: 'new001', type: 'note', x: 0, y: 900, w: 200, h: 150, z: 0, data: { text: 'Neu von der KI' } } }]);
  const accepted = review.acceptChanges('team01', anna, all<any>('SELECT * FROM ai_changes WHERE batch = ?', ctx2.batch));
  assert.equal(accepted, 1);
  assert.equal(itemsOf('board01').new001.data.verified.name, 'Anna');
});

test('Rückgängig lässt die Finger von dem, was ein Mensch danach geändert hat – und legt Neues in den Papierkorb', async () => {
  const ctx = bot();
  commitOps(ctx, 'board01', itemsOf('board01'), [
    { op: 'patch', id: 'free05', patch: { data: { text: 'KI-Text' } } },
    { op: 'put', item: { id: 'new002', type: 'note', x: 0, y: 1200, w: 200, h: 150, z: 0, data: { text: 'Wieder weg' } } },
  ]);
  await new Promise((r) => setTimeout(r, 2100)); // „danach“ heißt: später als die KI-Änderung
  userOps('board01', [{ op: 'patch', id: 'free05', patch: { data: { text: 'Anna hat weitergeschrieben' } } }], 'user01');
  const r = review.revertChanges('team01', anna, all<any>('SELECT * FROM ai_changes WHERE batch = ?', ctx.batch), 'de');
  assert.equal(r.reverted, 1);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].reason, /danach von Anna geändert/);
  assert.equal(itemsOf('board01').free05.data.text, 'Anna hat weitergeschrieben');
  assert.equal(itemsOf('board01').new002, undefined);
  assert.ok(get("SELECT 1 AS ok FROM trash WHERE board_id = 'board01' AND item LIKE '%Wieder weg%'"));
});

test('Aufgaben: angelegte verschwinden beim Rückgängig nur, wenn niemand sie danach geändert hat', () => {
  const who = { teamId: 'team01', userId: null, actor: 'Bot (API)', batch: 'tb1' };
  run("INSERT INTO tasks (id, team_id, title, status, created_at, updated_at) VALUES ('task01', 'team01', 'Von der KI', 'todo', ?, ?)", now, now);
  review.recordTaskChange(who, 'task01', null);
  run("INSERT INTO tasks (id, team_id, title, status, created_at, updated_at) VALUES ('task02', 'team01', 'Auch von der KI', 'todo', ?, ?)", now, now);
  review.recordTaskChange({ ...who, batch: 'tb2' }, 'task02', null);
  run("UPDATE tasks SET title = 'Von Anna umbenannt', updated_at = ? WHERE id = 'task02'", now + 5000);
  const r1 = review.revertChanges('team01', anna, all<any>("SELECT * FROM ai_changes WHERE batch = 'tb1'"));
  assert.equal(r1.reverted, 1);
  assert.equal(get("SELECT 1 AS ok FROM tasks WHERE id = 'task01'"), undefined);
  const r2 = review.revertChanges('team01', anna, all<any>("SELECT * FROM ai_changes WHERE batch = 'tb2'"), 'de');
  assert.equal(r2.reverted, 0);
  assert.match(r2.skipped[0].reason, /danach geändert/);
  // Die Tagesübersicht bündelt je Aufruf und fasst zusammen
  const batches = review.reviewBatches('team01', now - 3600_000, 'de');
  assert.ok(batches.some((b) => b.summary === '1 Aufgabe angelegt' && b.status === 'reverted'));
  assert.ok(review.reviewBatches('team01', now - 3600_000, 'en').some((b) => b.summary === '1 task created'));
  assert.ok(review.reviewBatches('team01', now - 3600_000, 'tr').some((b) => b.summary === '1 görev oluşturuldu'));
});
