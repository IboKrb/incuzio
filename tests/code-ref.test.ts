// Tests für die Schreibweise von Code-Verweisen mit Repo (shared/code-ref.ts): `npm test`. Rein, ohne Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { itemCodeRefs, pinToken, qualifyRef, splitRepoRef, stripLine, ALIAS_RX } from '../shared/code-ref.ts';
import { codePaths, presetCopy } from '../shared/structure.ts';

test('splitRepoRef: Kurzname oder owner/name vor dem Pfad, Zeilenangaben fallen weg', () => {
  assert.deepEqual(splitRepoRef('web:src/a.ts'), { repo: 'web', path: 'src/a.ts' });
  assert.deepEqual(splitRepoRef('studio/web:src/a.ts'), { repo: 'studio/web', path: 'src/a.ts' });
  assert.deepEqual(splitRepoRef('api:server/auth.ts:59'), { repo: 'api', path: 'server/auth.ts' });
  assert.deepEqual(splitRepoRef('api:server/auth.ts#L5-L9'), { repo: 'api', path: 'server/auth.ts' });
  assert.deepEqual(splitRepoRef('infra:./Dockerfile'), { repo: 'infra', path: 'Dockerfile' });
  assert.deepEqual(splitRepoRef('web:/src/a.ts'), { repo: 'web', path: 'src/a.ts' });
  assert.deepEqual(splitRepoRef('infra:2024/notes.md'), { repo: 'infra', path: '2024/notes.md' }); // Pfad darf mit einer Ziffer beginnen
  assert.deepEqual(splitRepoRef('API:src/index.ts'), { repo: 'API', path: 'src/index.ts' }); // Groß/Klein entscheidet der Server
  // Keine Vorsilbe: Laufwerk, Adresse, ein Zeichen, nur Zeilenangabe, mehr als eine „/“-Ebene
  for (const t of ['C:/x/y.ts', 'C:\\x\\y.ts', 'https://x/y', 'a:b.ts', 'src/a.ts:12', 'a/b/c:d.ts', 'ab/cd/ef:x.ts']) assert.equal(splitRepoRef(t).repo, null, t);
  assert.equal(splitRepoRef('src/a.ts:12').path, 'src/a.ts');
  assert.equal(splitRepoRef('C:\\x\\y.ts').path, 'C:/x/y.ts');
  assert.equal(stripLine(' src\\a.ts#L3 '), 'src/a.ts');
});

test('qualifyRef und Kurznamen', () => {
  assert.equal(qualifyRef(null, 'x'), 'x');
  assert.equal(qualifyRef(undefined, 'x'), 'x');
  assert.equal(qualifyRef('api', 'x'), 'api:x');
  for (const ok of ['web', 'api-2', 'my_lib', '9x']) assert.ok(ALIAS_RX.test(ok), ok);
  for (const bad of ['w', 'Web', '-web', 'web!', 'a'.repeat(31), '']) assert.ok(!ALIAS_RX.test(bad), bad);
});

test('pinToken: Kurzname vor das erste passende Token schreiben', () => {
  assert.equal(pinToken('src/index.ts:59, README.md', 'src/index.ts', 'api'), 'api:src/index.ts:59, README.md');
  assert.equal(pinToken('`src/a.ts`', 'src/a.ts', 'web'), '`web:src/a.ts`');
  assert.equal(pinToken('docs/plan.md', 'src/a.ts', 'web'), 'docs/plan.md'); // ohne Treffer unverändert
  assert.equal(pinToken('src/a.ts src/a.ts', 'src/a.ts', 'web'), 'web:src/a.ts src/a.ts'); // nur das erste Vorkommen
  assert.equal(pinToken('./src/a.ts; README.md', 'src/a.ts', 'web'), 'web:./src/a.ts; README.md');
  assert.deepEqual(codePaths(pinToken('./src/a.ts; README.md', 'src/a.ts', 'web')), ['web:./src/a.ts', 'README.md']);
});

test('itemCodeRefs: Felder mit Feld-ID, Code-Karte mit Repo als Hinweis, Doppelte nur einmal', () => {
  const st = presetCopy('software');
  assert.deepEqual(itemCodeRefs(st, { role: 'module', props: { code: 'api:server/auth.ts:59, src/index.ts src/index.ts' } }), [
    { raw: 'api:server/auth.ts', repo: null, field: 'code' },
    { raw: 'src/index.ts', repo: null, field: 'code' },
  ]);
  assert.deepEqual(itemCodeRefs(st, { code: { repo: 'studio/api', path: ' src/index.ts ' } }), [{ raw: 'src/index.ts', repo: 'studio/api', field: null }]);
  assert.deepEqual(itemCodeRefs(st, { code: { repo: '', path: 'src/index.ts' } }), [{ raw: 'src/index.ts', repo: null, field: null }]);
  // Code-Karte mit demselben Pfad wie ein Feld: nur einmal (wie itemCodePaths)
  assert.deepEqual(itemCodeRefs(st, { role: 'module', props: { code: 'src/a.ts' }, code: { repo: 'studio/web', path: 'src/a.ts' } }), [{ raw: 'src/a.ts', repo: null, field: 'code' }]);
  assert.deepEqual(itemCodeRefs(st, { text: 'nichts' }), []);
});

test('codePaths bleibt, wie es ist: das Repo bleibt Teil des Tokens', () => {
  assert.deepEqual(codePaths('web:src/a.ts:59, TODO:'), ['web:src/a.ts']);
  assert.deepEqual(codePaths('infra:./Dockerfile'), ['infra:./Dockerfile']);
});
