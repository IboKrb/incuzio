// Tests für die Datei der Datenbank (server/db.ts): `npm test`.
// Neu heißt sie incuzio.db; eine Installation aus der Questboard-Zeit behält ihre questboard.db.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `incuzio-db-${name}-`));

// Eine bestehende Installation: nur die alte Datei, mit etwas darin, woran man sie wiedererkennt
const existing = tmp('alt');
const legacyFile = path.join(existing, 'questboard.db');
const old = new DatabaseSync(legacyFile);
old.exec("CREATE TABLE marker (x TEXT); INSERT INTO marker VALUES ('von früher');");
old.close();

process.env.DATA_DIR = existing;
const { db, DB_FILE, dbFileIn, ignoredLegacyDb, get } = await import('../server/db.ts');

const dirs = [existing];
test.after(() => {
  db.close();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test('Bestehende Installation: Liegt nur questboard.db da, arbeitet der Server damit weiter', () => {
  assert.equal(DB_FILE, legacyFile);
  assert.equal(get<{ x: string }>('SELECT x FROM marker')!.x, 'von früher');
  assert.ok(!fs.existsSync(path.join(existing, 'incuzio.db')), 'keine zweite, leere Datenbank daneben');
});

test('Neue Installation: incuzio.db – und die gewinnt, sobald es sie gibt', () => {
  const fresh = tmp('neu');
  dirs.push(fresh);
  assert.equal(dbFileIn(fresh), path.join(fresh, 'incuzio.db'));
  fs.writeFileSync(path.join(fresh, 'questboard.db'), '');
  assert.equal(dbFileIn(fresh), path.join(fresh, 'questboard.db'));
  fs.writeFileSync(path.join(fresh, 'incuzio.db'), '');
  assert.equal(dbFileIn(fresh), path.join(fresh, 'incuzio.db'));
});

test('Liegen beide Dateien da, meldet der Server die übergangene questboard.db', () => {
  assert.equal(ignoredLegacyDb(existing), null, 'nur die alte Datei: die wird benutzt, nichts zu melden');
  const both = tmp('beide');
  dirs.push(both);
  assert.equal(ignoredLegacyDb(both), null);
  fs.writeFileSync(path.join(both, 'incuzio.db'), '');
  assert.equal(ignoredLegacyDb(both), null, 'nur die neue Datei: nichts zu melden');
  fs.writeFileSync(path.join(both, 'questboard.db'), '');
  assert.equal(ignoredLegacyDb(both), path.join(both, 'questboard.db'));
});
