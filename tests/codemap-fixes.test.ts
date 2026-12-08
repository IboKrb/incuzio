// Tests zu den Funden aus der Durchsicht der Code-Landkarte (server/codemap.ts): `npm test`.
// Aufbau wie in codemap.test.ts: eigene Datenbank in einem frischen Ordner, die Graphen kommen direkt in die Tabelle.
// GitHub ist hier nicht eingerichtet. Ein angestoßenes Einlesen scheitert deshalb sofort (Status „error“) – daran ist zu
// erkennen, ob eingelesen wurde, ohne dass etwas ins Netz geht.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-codemap-fixes-test-'));
for (const k of Object.keys(process.env)) if (k.startsWith('GITHUB_')) delete process.env[k];
// Sicherheitsnetz: Kein Test fragt draußen an
let fetched = 0;
globalThis.fetch = (async () => { fetched++; throw new Error('kein Netz im Test'); }) as typeof fetch;

const cm = await import('../server/codemap.ts');
const { db, get, run } = await import('../server/db.ts');
// Den Ordner mit der Test-Datenbank wieder wegräumen (unter Windows erst die Datenbank schließen, sonst ist die Datei gesperrt)
test.after(() => {
  db.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
const { repoOf } = await import('../server/github.ts');

const now = Date.now();
const MIN = 60_000;
const V = cm.analyzeFiles([]).v;
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', 1)");

interface Graph { files: { path: string }[]; v?: number; rough?: number }
interface Row { status: string; error: string | null; at: number; sha: string | null }
let count = 0;
/**
 * Ein Team mit verbundenem Repo (Stand „head01“). Mit `graph` liegt schon eine Landkarte in der Datenbank – ohne weitere
 * Angaben fertig eingelesen und auf dem Stand des Repos.
 */
function setup(graph?: Graph | string, row: { status?: string; sha?: string; at?: number; error?: string } = {}) {
  count++;
  const teamId = `fix${String(count).padStart(2, '0')}`;
  const repoId = 600 + count;
  const text = graph === undefined ? null : typeof graph === 'string' ? graph : JSON.stringify(graph);
  const files = text ? (JSON.parse(text) as Graph).files : [];
  run('INSERT INTO teams (id, name, invite_code, created_at) VALUES (?, ?, ?, 1)', teamId, `Team ${count}`, `inv${teamId}`);
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES (?, ?, 'bib', 'user01', ?)", teamId, 900 + count, now);
  run("INSERT INTO github_repos (team_id, repo_id, full_name, default_branch, private, head_sha, tree, tree_at) VALUES (?, ?, ?, 'main', 1, 'head01', ?, ?)", teamId, repoId, `bib/repo${count}`, JSON.stringify(files.map((f) => [f.path, 1])), now);
  if (text) run('INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, error, at) VALUES (?, ?, ?, ?, ?, ?, ?)', teamId, repoId, row.sha ?? 'head01', text, row.status ?? 'ready', row.error ?? null, row.at ?? now);
  return { teamId, repoId };
}
const plain = (r: Row | undefined): Row | undefined => r && { ...r };
const rowOf = (teamId: string) => plain(get<Row>('SELECT status, error, at, sha FROM github_codemap WHERE team_id = ?', teamId));
/** Lässt ein angestoßenes Einlesen zu Ende laufen (es scheitert ohne GitHub nach wenigen Schritten) */
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const file = (p: string) => ({ path: p, lang: 'ts', lines: 3, imports: [], packages: [], symbols: [], routes: [] });

// ───────── Suche: Methoden so finden, wie die Treffer sie zeigen ─────────

test('Suche findet Methoden auch in der Schreibweise „Klasse.methode“', () => {
  const service = 'apps/api/src/vormerkungen/vormerkungen.service.ts';
  const graph = cm.analyzeFiles([
    { path: service, text: '/** Vormerkungen der Leser. */\nexport class VormerkungenService {\n  legeAn() {}\n  private pruefe() {}\n}\n' },
    { path: 'apps/api/src/jobs/jobs.ts', text: 'export class CronJob {\n  run() {}\n}\nexport class Job {\n  run() {}\n}\n' },
  ]);
  const { teamId } = setup(graph);
  const names = (q: string) => cm.searchCode(teamId, q).symbols.map((s) => `${s.parent ? `${s.parent}.` : ''}${s.name}`);

  // Genau so stehen Methoden in den Treffern – wer das eintippt oder aus einer Antwort übernimmt, muss sie finden
  assert.deepEqual(cm.searchCode(teamId, 'VormerkungenService.legeAn').symbols, [{ name: 'legeAn', kind: 'method', file: service, line: 3, parent: 'VormerkungenService' }]);
  assert.deepEqual(names('vormerkungenservice.lege'), ['VormerkungenService.legeAn']); // Groß und klein egal, Anfang reicht
  assert.deepEqual(names('VormerkungenService.'), ['VormerkungenService.legeAn', 'VormerkungenService.pruefe']);
  assert.deepEqual(names('.pruefe'), ['VormerkungenService.pruefe']);
  assert.deepEqual(names('Job.run'), ['Job.run', 'CronJob.run']); // der genaue Treffer zuerst
  const ai = cm.aiCodeMap(teamId, { search: 'VormerkungenService.legeAn' }).text;
  assert.match(ai, /- VormerkungenService\.legeAn \(method\) – apps\/api\/src\/vormerkungen\/vormerkungen\.service\.ts:3/);
  assert.doesNotMatch(ai, /Nothing found/);

  // Ohne Punkt bleibt alles wie bisher: der nackte Name zählt, die Klasse bringt ihre Methoden nicht mit
  assert.deepEqual(names('legeAn'), ['VormerkungenService.legeAn']);
  assert.deepEqual(names('VormerkungenService'), ['VormerkungenService']);
  assert.deepEqual(names('run'), ['CronJob.run', 'Job.run']);
  // Ein Punkt im Dateinamen macht aus der Datei keinen Methoden-Treffer
  assert.deepEqual([cm.searchCode(teamId, 'vormerkungen.service').files, names('vormerkungen.service')], [[service], []]);
});

test('Suche mit Punkt: Methoden, deren Name selbst Punkte hat, bleiben nach ihrem Namen geordnet', () => {
  // Methoden mit einer Zeichenkette als Namen ('user.created'() {}) – üblich für Ereignisse
  const graph = cm.analyzeFiles([{ path: 'src/handlers.ts', text: "export class Handlers {\n  'on.user.created'() {}\n  'user.created.v2'() {}\n  'user.created'() {}\n}\n" }]);
  const { teamId } = setup(graph);
  const names = (q: string) => cm.searchCode(teamId, q).symbols.map((s) => `${s.parent}.${s.name}`);
  // genau, beginnt mit, enthält – gemessen am Namen selbst, wie vor der Schreibweise „Klasse.methode“
  assert.deepEqual(names('user.created'), ['Handlers.user.created', 'Handlers.user.created.v2', 'Handlers.on.user.created']);
  assert.deepEqual(names('on.user'), ['Handlers.on.user.created']);
  // … und die Schreibweise mit Klasse findet sie weiter
  assert.deepEqual(names('Handlers.user.created'), ['Handlers.user.created', 'Handlers.user.created.v2']);
});

// ───────── Was ein Ordner über sich sagt: die Hauptdatei darf in src/ liegen ─────────

test('Kommentar der wichtigsten Datei: bei Paketen zählt auch src/, direkt im Ordner geht vor', () => {
  const fach = ['ausleihen', 'ausweise', 'kataloge', 'regale', 'gebuehren', 'leser', 'veranstaltungen'];
  // Eine Datei mit Kommentar ganz oben (Leerzeile vor dem Code: Er gehört zur Datei, nicht zur ersten Deklaration)
  const withDoc = (p: string, doc: string) => ({ path: p, text: `// ${doc}\n\nexport const wert = 1;\n` });
  const graph = cm.analyzeFiles([
    // Ein großes Paket, das in mehrere Bausteine geteilt wird; seine Hauptdatei liegt in src/
    withDoc('apps/api/src/main.ts', 'Startet die API: Datenbank, Module, Port.'),
    ...fach.flatMap((n) => [
      { path: `apps/api/src/modules/${n}/${n}.service.ts`, text: 'export const a = 1;\n' },
      { path: `apps/api/src/modules/${n}/${n}.dto.ts`, text: 'export interface D { id: string }\n' },
    ]),
    // Ein kleines Paket, das als Ganzes ein Baustein bleibt
    withDoc('packages/shared/src/index.ts', 'Gemeinsame Typen und Pfade für API und Oberfläche.'),
    { path: 'packages/shared/src/pfade.ts', text: "export const PFADE = { a: '/a' };\n" },
    // Hauptdatei direkt im Ordner und eine in src/: die direkt im Ordner spricht
    withDoc('packages/config/index.ts', 'Einstellungen, die alle Pakete teilen.'),
    withDoc('packages/config/src/index.ts', 'Innenleben der Einstellungen.'),
    // … auch wenn in src/ die „wichtigere“ Datei läge (index vor ….service)
    withDoc('packages/mail/mail.service.ts', 'Verschickt E-Mails.'),
    withDoc('packages/mail/src/index.ts', 'Innenleben der Post.'),
    // Kein Paket: Der Kommentar der Hauptdatei geht vor der Zeile in der README darüber; ohne ihn spricht die README-Zeile
    withDoc('tools/index.ts', 'Werkzeuge für den Betrieb.'),
    { path: 'skripte/a.ts', text: 'export const s = 1;\n' },
    // In src/ liegt nur eine Nebendatei: nichts wird erfunden
    withDoc('packages/leer/src/hilfe.ts', 'Nur eine Hilfsdatei.'),
  ], 0, [
    { path: 'README.md', text: '# Bibliothek\n\nDas ganze Projekt.\n\n- `tools/` – Hilfsprogramme laut README\n- `skripte/` – Kleine Skripte laut README\n' },
    ...['apps/api', 'packages/shared', 'packages/config', 'packages/mail', 'packages/leer'].map((d) => ({ path: `${d}/package.json`, text: JSON.stringify({ name: `@lib-app/${d.slice(d.lastIndexOf('/') + 1)}` }) })),
  ]);
  const { teamId } = setup(graph);
  const map = cm.codeMapOf(teamId);
  const area = (key: string) => { const a = map.areas.find((x) => x.key === key)!; return [a.desc, a.descFrom]; };
  const mod = (key: string) => { const m = map.modules.find((x) => x.key === key)!; return [m.desc, m.descFrom]; };

  // apps/api ist geteilt – der Bereich bekommt trotzdem den Kommentar von src/main.ts, genauso wie der Baustein …/src
  assert.deepEqual(map.modules.filter((m) => m.area === 'apps/api').map((m) => m.key), ['apps/api/src', 'apps/api/src/modules']);
  assert.deepEqual(area('apps/api'), ['Startet die API: Datenbank, Module, Port.', 'file']);
  assert.deepEqual(mod('apps/api/src'), ['Startet die API: Datenbank, Module, Port.', 'file']);
  assert.deepEqual(area('packages/shared'), ['Gemeinsame Typen und Pfade für API und Oberfläche.', 'file']);
  assert.deepEqual(mod('packages/shared'), ['Gemeinsame Typen und Pfade für API und Oberfläche.', 'file']);
  assert.deepEqual(area('packages/config'), ['Einstellungen, die alle Pakete teilen.', 'file']);
  assert.deepEqual(mod('packages/config'), ['Einstellungen, die alle Pakete teilen.', 'file']);
  assert.deepEqual(area('packages/mail'), ['Verschickt E-Mails.', 'file']);
  assert.deepEqual(area('packages/leer'), [undefined, undefined]);
  assert.deepEqual(mod('packages/leer'), [undefined, undefined]);
  // Reihenfolge: Paket-Beschreibung, README, Kommentar der wichtigsten Datei, zuletzt die Zeile in der README darüber
  assert.deepEqual(area('tools'), ['Werkzeuge für den Betrieb.', 'file']);
  assert.deepEqual(area('skripte'), ['Kleine Skripte laut README', 'list']);

  const ai = cm.aiCodeMap(teamId, {}).text;
  assert.match(ai, /- apps\/api \(package @lib-app\/api\): 2 modules – Startet die API: Datenbank, Module, Port\./);
  assert.match(ai, /- packages\/shared: 2 files, .* \| says about itself: Gemeinsame Typen und Pfade für API und Oberfläche\./);
});

/** Eine Datei mit Kommentar ganz oben */
const said = (p: string, doc: string) => ({ path: p, text: `// ${doc}\n\nexport const wert = 1;\n` });

test('Die wichtigste Datei: index vor main vor lib vor der gleichnamigen, dann …module, …service, …controller', () => {
  // Je Ordner zwei Dateien mit Kommentar. Mal steht die wichtigere im Alphabet vorn, mal hinten – entscheiden darf nur die zugesagte Reihenfolge.
  const pairs: [string, string, string][] = [
    ['eins', 'index', 'main'], ['zwei', 'main', 'mod'], ['drei', 'main', 'lib'], ['vier', 'lib', 'vier'],
    ['fuenf', 'fuenf', 'fuenf.module'], ['sechs', 'sechs.module', 'sechs.service'], ['sieben', 'sieben.service', 'sieben.controller'],
  ];
  const graph = cm.analyzeFiles(pairs.flatMap(([dir, first, second]) => [said(`${dir}/${second}.ts`, `${second} spricht.`), said(`${dir}/${first}.ts`, `${first} spricht.`)]));
  const map = cm.codeMapOf(setup(graph).teamId);
  for (const [dir, first] of pairs) {
    assert.deepEqual([map.areas.find((a) => a.key === dir)?.desc, map.modules.find((m) => m.key === dir)?.desc], [`${first} spricht.`, `${first} spricht.`], dir);
  }
});

test('Ein Bereich beschreibt sich nur mit Dateien, die zu ihm gehören – ein eigenes Paket in <Bereich>/src spricht für sich', () => {
  const plainFile = (p: string) => ({ path: p, text: 'export const a = 1;\n' });
  // „apps“ ist ein Ordner ganz oben mit einer eigenen Datei; „apps/src“ ist ein eigenes Paket
  const foreign = cm.analyzeFiles(
    [plainFile('apps/tool.ts'), said('apps/src/index.ts', 'Die Rechnungs-App.'), plainFile('apps/src/x.ts')], 0,
    [{ path: 'apps/src/package.json', text: '{"name":"rechnung"}' }],
  );
  const map = cm.codeMapOf(setup(foreign).teamId);
  assert.deepEqual(map.areas.map((a) => [a.key, a.pkg, a.desc]), [['apps', undefined, undefined], ['apps/src', 'rechnung', 'Die Rechnungs-App.']]);
  assert.match(cm.aiCodeMap(setup(foreign).teamId, {}).text, /\n- apps: 1 module\n/); // ohne den Text des fremden Pakets

  // Der Preis dafür, bewusst so: Hat src/ eine eigene Paket-Datei (hier nur {"type":"module"}), bleibt das Paket darüber ohne diesen Text
  const nested = cm.analyzeFiles(
    [plainFile('packages/ui/button.ts'), said('packages/ui/src/index.ts', 'Einstieg der Oberflächen-Bibliothek.'), plainFile('packages/ui/src/y.ts')], 0,
    [{ path: 'packages/ui/package.json', text: '{"name":"@x/ui"}' }, { path: 'packages/ui/src/package.json', text: '{"type":"module"}' }],
  );
  assert.deepEqual(cm.codeMapOf(setup(nested).teamId).areas.map((a) => [a.key, a.desc]), [['packages/ui', undefined], ['packages/ui/src', 'Einstieg der Oberflächen-Bibliothek.']]);
});

test('Viele Bereiche: Die Karte sieht nicht für jeden Bereich alle Dateien durch', () => {
  // 3000 Dateien in 3000 Ordnern ganz oben gegen 3000 Dateien in 10 Ordnern: gleich viel Arbeit – vorher das Zwanzigfache
  const graphOf = (dirs: number) => JSON.stringify({ v: V, files: Array.from({ length: 3000 }, (_, i) => file(`d${i % dirs}/f${i}.ts`)), tables: [], skipped: 0 });
  const time = (teamId: string) => {
    cm.codeMapOf(teamId); // der erste Aufruf liest den Graphen aus der Datenbank
    const runs = [0, 1, 2, 3, 4].map(() => { const t = performance.now(); cm.codeMapOf(teamId); return performance.now() - t; });
    return runs.sort((a, b) => a - b)[2];
  };
  const few = time(setup(graphOf(10)).teamId);
  const wide = setup(graphOf(3000));
  const many = time(wide.teamId);
  assert.equal(cm.codeMapOf(wide.teamId).areas.length, 3000);
  assert.ok(many < 6 * few + 30, `3000 Bereiche: ${Math.round(many)} ms, 10 Bereiche: ${Math.round(few)} ms`);
});

// ───────── Für KIs: Eine ältere Karte wird als solche benannt ─────────

const SMALL = [
  { path: 'server/a.ts', text: "// Der Anfang.\nimport { b } from './b.ts';\nexport function a() { return b; }\n" },
  { path: 'server/b.ts', text: 'export const b = 1;\n' },
];
const NOTHING_SAID = /where it is missing, the code says nothing about it/;
/** So steht eine Meldung in der Datenbank: als übersetzbarer Wert (server/activity.ts, encodeText) */
const stored = (key: string) => JSON.stringify({ key: `server-content:codemap.errors.${key}` });

test('Karte für KIs: Wird neu eingelesen oder ist das Einlesen gescheitert, steht das dabei – ohne „im Code steht nichts dazu“', async () => {
  // Fertig eingelesen und aktuell: kein Zusatz am Stand, und der Satz über fehlende Beschreibungen stimmt
  const ready = cm.aiCodeMap(setup(cm.analyzeFiles(SMALL)).teamId, {}).text;
  assert.match(ready, /As of: \d{4}-\d\d-\d\d \d\d:\d\d UTC\n/);
  assert.match(ready, /is as current as the code; where it is missing, the code says nothing about it\.$/);

  // Eine Karte aus einer älteren Fassung (ohne Beschreibungen) bleibt sichtbar, während neu eingelesen wird
  const { v: _v, dirs: _dirs, roots: _roots, ...old } = cm.analyzeFiles(SMALL);
  for (const f of old.files) delete f.doc;
  const building = setup(old);
  const during = cm.aiCodeMap(building.teamId, {}).text;
  assert.equal(rowOf(building.teamId)!.status, 'building');
  assert.match(during, /As of: [\d: -]+ UTC \(the map is being read again – descriptions may still be missing; ask again in a minute\)/);
  assert.doesNotMatch(during, NOTHING_SAID);
  assert.match(during, /is as current as the code\.$/);
  await settle();

  // Das Einlesen ist gescheitert: Die ältere Karte bleibt, der Grund steht dabei – in der Übersicht, im Ordner, in der Datei, in der Suche.
  // Die Zeit ist die des Fehlversuchs und heißt auch so: „Stand:“ stünde für eine Karte, die beliebig viel älter sein kann.
  const failed = setup(old, { status: 'error', error: stored('repoTooBig') });
  const note = /· Reading failed at \d{4}-\d\d-\d\d \d\d:\d\d UTC \(The repo is too big for the automatic code map – this is the older map from before, descriptions may be missing\)/;
  // Die App bekommt die gespeicherte Meldung in der Sprache der Anfrage
  assert.equal(cm.codeMapOf(failed.teamId, undefined, undefined, 'de').error, 'Das Repo ist zu groß für die automatische Landkarte.');
  const after = cm.aiCodeMap(failed.teamId, {}).text;
  assert.match(after, note);
  assert.doesNotMatch(after, NOTHING_SAID);
  for (const input of [{}, { path: 'server' }, { path: 'server/a.ts' }, { search: 'server' }]) {
    const text = cm.aiCodeMap(failed.teamId, input).text;
    assert.match(text, note);
    assert.doesNotMatch(text, /As of:/);
  }
  assert.equal(rowOf(failed.teamId)!.status, 'error'); // kein neuer Versuch innerhalb der Wartezeit

  // Gescheitert und der Code ist inzwischen neuer: Es wird nicht behauptet, die Karte werde gerade aktualisiert
  const behind = cm.aiCodeMap(setup(cm.analyzeFiles(SMALL), { status: 'error', error: 'GitHub antwortet mit 500.', sha: 'alt00' }).teamId, {}).text;
  assert.match(behind, /· Reading failed at [\d: -]+ UTC \(GitHub antwortet mit 500 – /); // fertiger Text (ältere Zeile) bleibt, wie er ist
  assert.doesNotMatch(behind, /is being updated/);
  assert.doesNotMatch(behind, NOTHING_SAID);

  // Neuer Code, Einlesen läuft: wie bisher
  const pushed = setup(cm.analyzeFiles(SMALL), { sha: 'alt00' });
  const stale = cm.aiCodeMap(pushed.teamId, {}).text;
  assert.match(stale, /UTC \(the code is newer by now, the map is being updated\)/);
  assert.doesNotMatch(stale, NOTHING_SAID);
  await settle();
});

test('Karte für KIs: Hat der Leser seine Zeitgrenze erreicht, steht dabei, dass Dateien nur grob gelesen sind', () => {
  const graph = cm.analyzeFiles(SMALL);
  assert.equal(graph.rough, undefined); // gewöhnlich steht nichts im Graphen
  const rough = cm.aiCodeMap(setup({ ...graph, rough: 1 }).teamId, {}).text;
  assert.match(rough, /Note: 1 of 2 files were only read roughly .* methods, comments and endpoints may be missing there/);
  // … und der Satz, im Code stehe nichts dazu, gilt dann nicht
  assert.doesNotMatch(rough, NOTHING_SAID);
  assert.doesNotMatch(cm.aiCodeMap(setup(graph).teamId, {}).text, /read roughly/);
});

// ───────── Fassung der Karte: Liest der Leser anders, werden gespeicherte Karten neu eingelesen ─────────

test('Eine Karte der vorigen Fassung (v = 2) wird beim nächsten Ansehen neu eingelesen', async () => {
  // Die Korrekturen am Leser (Präfix je App, gekürzte Namen) ändern, was in der Karte steht – also zählt die Fassung weiter
  assert.ok((V ?? 0) >= 3, `Fassung ${V}`);
  const graph = cm.analyzeFiles(SMALL);
  const before = setup({ ...graph, v: 2 });
  assert.deepEqual([cm.codeMapOf(before.teamId).status, rowOf(before.teamId)!.status], ['building', 'building']);
  const current = setup(graph);
  assert.deepEqual([cm.codeMapOf(current.teamId).status, rowOf(current.teamId)!.status], ['ready', 'ready']);
  await settle();
  assert.equal(rowOf(before.teamId)!.status, 'error'); // der Versuch lief (und scheitert hier ohne GitHub)
  assert.equal(fetched, 0);
});

// ───────── Ordner, die wie Mitglieder von Object heißen ─────────

test('Ordner namens __proto__, constructor, toString: eigene Beschreibung bleibt, nichts Geerbtes rutscht hinein', () => {
  // So kommt der Graph aus der Datenbank: Nach JSON.parse ist „__proto__“ ein gewöhnlicher eigener Schlüssel
  const text = JSON.stringify({ v: V, files: ['__proto__/index.ts', 'constructor/a.ts', 'toString/b.ts', 'lib/x.ts'].map(file), tables: [], skipped: 0, dirs: { lib: { rd: 'Die Bibliothek.' } }, roots: ['__proto__'] })
    .replace('"dirs":{', '"dirs":{"__proto__":{"pkg":"proto-paket","pd":"Der Ordner heißt wirklich so."},');
  assert.ok(Object.hasOwn(JSON.parse(text).dirs, '__proto__'));
  const { teamId } = setup(text);

  const map = cm.codeMapOf(teamId);
  assert.deepEqual(map.areas, [
    { key: '__proto__', name: '__proto__', group: '', pkg: 'proto-paket', desc: 'Der Ordner heißt wirklich so.', descFrom: 'package' },
    { key: 'constructor', name: 'constructor', group: '' },
    { key: 'lib', name: 'lib', group: '', desc: 'Die Bibliothek.', descFrom: 'readme' },
    { key: 'toString', name: 'toString', group: '' },
  ]);
  assert.deepEqual(map.modules.map((m) => [m.key, m.desc]), [['__proto__', 'Der Ordner heißt wirklich so.'], ['constructor', undefined], ['lib', 'Die Bibliothek.'], ['toString', undefined]]);
  // Nichts ist an Object hängen geblieben, und die Antwort übersteht den Weg als JSON
  assert.deepEqual([Object.keys(Object.prototype), ({} as { pd?: string }).pd], [[], undefined]);
  const sent = JSON.parse(JSON.stringify(map)) as typeof map;
  assert.deepEqual(sent.areas.map((a) => a.key), ['__proto__', 'constructor', 'lib', 'toString']);
  assert.equal(sent.areas[0].desc, 'Der Ordner heißt wirklich so.');
  assert.match(cm.aiCodeMap(teamId, {}).text, /- __proto__ \(package proto-paket\): 1 module – Der Ordner heißt wirklich so\./);

  // Hängt an einem geerbten Mitglied doch einmal etwas (so geschehen durch den Fehler beim Einlesen: Object.pd und Object.pkg
  // aus dem Repo eines anderen Teams), darf die Karte es nicht als Beschreibung des Ordners „constructor“ ausgeben
  const leak = Object as unknown as { pd?: string; pkg?: string; rd?: string };
  const fn = Object.prototype.toString as unknown as { rd?: string };
  try {
    leak.pd = 'Text aus einem fremden Repo';
    leak.pkg = 'fremdes-paket';
    fn.rd = 'README aus einem fremden Repo';
    const again = cm.codeMapOf(teamId);
    assert.deepEqual(again.areas.filter((a) => a.key !== '__proto__' && a.key !== 'lib'), [{ key: 'constructor', name: 'constructor', group: '' }, { key: 'toString', name: 'toString', group: '' }]);
    assert.deepEqual(again.modules.filter((m) => m.desc).map((m) => m.key), ['__proto__', 'lib']);
    assert.doesNotMatch(cm.aiCodeMap(teamId, {}).text, /fremd/);
  } finally {
    delete leak.pd;
    delete leak.pkg;
    delete fn.rd;
  }
});

test('Ordner zwischen Bereich und Baustein: Die Liste ist ein Objekt mit eigenen Schlüsseln und übersteht JSON', () => {
  // „pkg/__proto__“ ist selbst kein Baustein (keine Datei direkt darin), sagt aber etwas über sich
  const many = (dir: string) => Array.from({ length: 7 }, (_, i) => file(`${dir}/f${i}.ts`));
  const text = JSON.stringify({ v: V, files: [...many('pkg/__proto__/a'), ...many('pkg/__proto__/b')], tables: [], skipped: 0, dirs: { 'pkg/__proto__': { rd: 'Zwei Hälften.' } }, roots: ['pkg'] });
  const map = cm.codeMapOf(setup(text).teamId);
  assert.deepEqual(map.modules.map((m) => m.key), ['pkg/__proto__/a', 'pkg/__proto__/b']);
  assert.deepEqual(map.folders, { 'pkg/__proto__': { desc: 'Zwei Hälften.', descFrom: 'readme' } });
  assert.deepEqual(Object.keys(JSON.parse(JSON.stringify(map)).folders), ['pkg/__proto__']);
});

// ───────── Was gespeichert wird ─────────

test('Der Kopfkommentar von codemap.ts sagt, was gespeichert wird: kurze wörtliche Auszüge, nicht der Code selbst', () => {
  // Tatsache: Kommentare und README-Text stehen wörtlich im Graphen, der in die Datenbank geht
  const stored = JSON.stringify(cm.analyzeFiles([{ path: 'server/a.ts', text: '/** Rechnet die Gebühren ab. */\nexport function rechne() { return 42 * 12; }\n' }], 0, [{ path: 'README.md', text: '# Bibliothek\n\nAbrechnung der Mahngebühren.\n' }]));
  assert.match(stored, /Rechnet die Gebühren ab\./);
  assert.match(stored, /Abrechnung der Mahngebühren\./);
  assert.doesNotMatch(stored, /42 \* 12/); // der Code selbst nicht
  // … also darf der Kopfkommentar nicht mehr sagen, es würden keine Datei-Inhalte gespeichert
  const head = fs.readFileSync(new URL('../server/codemap.ts', import.meta.url), 'utf8').split('\n').slice(0, 8).join(' ').replace(/\s*\/\/\s*/g, ' ');
  assert.doesNotMatch(head, /Datei-Inhalte werden nicht gespeichert/);
  assert.match(head, /wörtliche Auszüge/);
  assert.match(head, /Der Code selbst wird nicht gespeichert/);
});

// ───────── Abgebrochenes Einlesen: nicht bei jedem Ansehen sofort wieder ─────────

test('Verwaistes „building“ (Neustart mitten im Einlesen) wartet wie ein Fehler und wird als Fehler gemeldet – das Übliche bleibt sofort', async (t) => {
  const graph = cm.analyzeFiles(SMALL);

  // Die Zeile steht auf „building“, aber niemand liest ein: Der Server wurde währenddessen neu gestartet (hier: eben erst)
  const orphan = setup(graph, { status: 'building', at: now - 60 * MIN });
  const seen = cm.codeMapOf(orphan.teamId, undefined, undefined, 'de');
  // Die alte Karte bleibt sichtbar. Gemeldet wird aber kein laufendes Einlesen (es läuft keins), sondern der Abbruch – mit dem
  // Start des Servers als Zeitpunkt. So ist „Neu einlesen“ auf der Seite frei, und niemand wartet auf etwas, das nicht kommt.
  assert.deepEqual([seen.status, seen.files.length], ['error', 2]);
  assert.match(seen.error ?? '', /^Das Einlesen wurde unterbrochen, weil der Server neu gestartet ist\..*„Neu einlesen“/);
  assert.ok(seen.at! > now - MIN && seen.at! <= now, `Zeitpunkt ist der Start des Servers, nicht ${seen.at}`);
  await settle();
  // Kein neuer Versuch – sonst risse ein Einlesen, das den Server abstürzen oder hängen lässt, ihn nach jedem Neustart wieder mit.
  // Die Zeile selbst bleibt, wie sie ist.
  assert.deepEqual(rowOf(orphan.teamId), { status: 'building', error: null, at: now - 60 * MIN, sha: 'head01' });
  cm.codeMapOf(orphan.teamId);
  // KIs lesen dasselbe: kein „wird gerade eingelesen … frag in einer Minute noch einmal“, solange nichts läuft
  for (const input of [{}, { path: 'server' }, { path: 'server/a.ts' }, { search: 'server' }]) {
    const told = cm.aiCodeMap(orphan.teamId, input).text;
    assert.match(told, /· Reading failed at [\d: -]+ UTC \(Reading was interrupted because the server restarted\. .* – this is the older map from before/);
    assert.doesNotMatch(told, /is being read|in a minute/i);
  }
  await settle();
  assert.equal(rowOf(orphan.teamId)!.status, 'building');

  // Dasselbe beim allerersten Einlesen, das abgebrochen wurde (noch keine Karte), und bei einem Branch
  const first = setup();
  run("INSERT INTO github_codemap (team_id, repo_id, status, at) VALUES (?, ?, 'building', ?)", first.teamId, first.repoId, now - MIN);
  const firstSeen = cm.codeMapOf(first.teamId);
  assert.deepEqual([firstSeen.status, firstSeen.files.length], ['error', 0]);
  assert.match(firstSeen.error ?? '', /^Reading was interrupted/);
  const firstTold = cm.aiCodeMap(first.teamId, {}).text;
  assert.match(firstTold, /^Reading was interrupted/);
  assert.doesNotMatch(firstTold, /for the first time|in a minute/i);
  const branchRow = () => plain(get<Row>("SELECT status, error, at, sha FROM github_codemap_branches WHERE team_id = ? AND branch = 'umbau'", orphan.teamId));
  run("INSERT INTO github_branches (team_id, repo_id, name, sha, created_at, updated_at) VALUES (?, ?, 'umbau', 'zweig1', 1, 2)", orphan.teamId, orphan.repoId);
  run("INSERT INTO github_codemap_branches (team_id, repo_id, branch, sha, graph, tree, status, at, used_at) VALUES (?, ?, 'umbau', 'zweig1', ?, '[]', 'building', ?, ?)", orphan.teamId, orphan.repoId, JSON.stringify(graph), now - MIN, now);
  assert.equal(cm.codeMapOf(orphan.teamId, orphan.repoId, 'umbau').status, 'error');
  assert.match(cm.aiCodeMap(orphan.teamId, { branch: 'umbau' }).text, /Branch umbau · Reading failed at [\d: -]+ UTC \(Reading was interrupted/);
  await settle();
  assert.deepEqual([rowOf(first.teamId)!.status, branchRow()!.status], ['building', 'building']);
  // Gibt es den Branch nicht mehr, wird die halbfertige Karte wie bisher sofort zum Fehler (dafür wird nichts geholt)
  run("INSERT INTO github_codemap_branches (team_id, repo_id, branch, sha, graph, tree, status, at, used_at) VALUES (?, ?, 'weg', 'x', ?, '[]', 'building', ?, ?)", orphan.teamId, orphan.repoId, JSON.stringify(graph), now - MIN, now);
  assert.match(cm.codeMapOf(orphan.teamId, orphan.repoId, 'weg', 'de').error ?? '', /Den Branch „weg“ gibt es auf GitHub nicht/);
  assert.match(cm.codeMapOf(orphan.teamId, orphan.repoId, 'weg').error ?? '', /The branch “weg” doesn't exist on GitHub/);

  // „Neu einlesen“ geht an der Wartezeit vorbei: Der Knopf ruft buildCodeMap selbst – es läuft sofort (und scheitert hier ohne GitHub)
  const forced = setup(graph, { status: 'building', at: now - 60 * MIN });
  await cm.buildCodeMap(forced.teamId, repoOf(forced.teamId, forced.repoId)!);
  assert.equal(rowOf(forced.teamId)!.status, 'error');

  // Das Übliche bleibt sofort: frisch verbundenes Repo, neuer Stand nach einem Push, Karte aus einer älteren Fassung
  const fresh = setup();
  assert.equal(cm.codeMapOf(fresh.teamId).status, 'building');
  assert.equal(rowOf(fresh.teamId)?.status, 'building');
  const pushed = setup(graph, { sha: 'alt00' });
  assert.deepEqual([cm.codeMapOf(pushed.teamId).status, rowOf(pushed.teamId)!.status], ['building', 'building']);
  const { v: _v, ...old } = graph;
  const oldFormat = setup(old);
  assert.deepEqual([cm.codeMapOf(oldFormat.teamId).status, rowOf(oldFormat.teamId)!.status], ['building', 'building']);
  // Ein Fehler wartet wie bisher fünf Minuten; danach der nächste Versuch
  const justFailed = setup(graph, { status: 'error', error: 'GitHub antwortet mit 500.', sha: 'alt00', at: now - 4 * MIN });
  const longFailed = setup(graph, { status: 'error', error: 'GitHub antwortet mit 500.', sha: 'alt00', at: now - 6 * MIN });
  assert.deepEqual([cm.codeMapOf(justFailed.teamId).status, cm.codeMapOf(longFailed.teamId).status], ['error', 'building']);
  await settle();
  // Alle angestoßenen Versuche sind ohne GitHub gescheitert – die wartenden Zeilen stehen unverändert da
  assert.deepEqual([fresh, pushed, oldFormat, longFailed].map((x) => rowOf(x.teamId)!.status), ['error', 'error', 'error', 'error']);
  assert.deepEqual([rowOf(orphan.teamId)!.status, rowOf(first.teamId)!.status, branchRow()!.status], ['building', 'building', 'building']);

  // Fünf Minuten nach dem Neustart: Jetzt wird beim Ansehen wieder eingelesen – Hauptzweig, erstes Einlesen, Branch
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5 * MIN + 1000 });
  assert.equal(cm.codeMapOf(orphan.teamId).status, 'building');
  cm.codeMapOf(first.teamId);
  cm.codeMapOf(orphan.teamId, orphan.repoId, 'umbau');
  await settle();
  assert.deepEqual([rowOf(orphan.teamId)!.status, rowOf(first.teamId)!.status, branchRow()!.status], ['error', 'error', 'error']);
  assert.match(rowOf(orphan.teamId)!.error ?? '', /GitHub/); // der Versuch lief bis zu GitHub – das es im Test nicht gibt
  assert.equal(fetched, 0);
});

// ───────── Runde 3: tiefe Pfade, Schnittstellen sammeln, ohne Installation ─────────

/** Ein Archiv, wie GitHub es liefert (alles in „bib-repo-sha/“). Lange Namen stehen wie bei GNU-tar in einem eigenen Eintrag „L“. */
function tarball(files: Record<string, string>): Buffer {
  const blocks: Buffer[] = [];
  const entry = (name: string, body: Buffer, type: string) => {
    const h = Buffer.alloc(512);
    h.write(name.slice(0, 100), 0, 100, 'utf8');
    h.write(body.length.toString(8).padStart(11, '0'), 124, 12, 'utf8');
    h.write(type, 156, 1, 'utf8');
    blocks.push(h, Buffer.concat([body, Buffer.alloc(Math.ceil(body.length / 512) * 512 - body.length)]));
  };
  for (const [name, text] of Object.entries(files)) {
    const full = `bib-repo-abc/${name}`;
    if (Buffer.byteLength(full) > 100) entry('././@LongLink', Buffer.from(`${full}\0`), 'L');
    entry(full, Buffer.from(text), '0');
  }
  return zlib.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

/** Lässt GitHub für die Dauer von `fn` so tun, als gäbe es das Archiv – ohne Netz: fetch antwortet selbst. */
async function withFakeGitHub(archive: Buffer, fn: () => Promise<void>) {
  const before = { fetch: globalThis.fetch, key: process.env.GITHUB_APP_PRIVATE_KEY, id: process.env.GITHUB_APP_ID };
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.GITHUB_APP_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  process.env.GITHUB_APP_ID = '4711';
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.includes('/access_tokens')) return new Response(JSON.stringify({ token: 't', expires_at: new Date(Date.now() + 3600_000).toISOString() }), { status: 201 });
    if (u.includes('/tarball/')) return new Response(new Uint8Array(archive), { status: 200 });
    return new Response('nicht da', { status: 404 });
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = before.fetch;
    if (before.key === undefined) delete process.env.GITHUB_APP_PRIVATE_KEY; else process.env.GITHUB_APP_PRIVATE_KEY = before.key;
    if (before.id === undefined) delete process.env.GITHUB_APP_ID; else process.env.GITHUB_APP_ID = before.id;
  }
}

const DEEP = `${Array.from({ length: 41 }, () => 'd').join('/')}/tief.ts`; // 42 Ebenen – mehr als die erlaubten 40
const LONG = `lang/${'x'.repeat(420)}.ts`; // über 400 Zeichen

test('Einlesen: Zu tiefe oder zu lange Pfade werden weder gelesen noch gemerkt und zählen als übersprungen', async () => {
  const { teamId, repoId } = setup();
  run("INSERT INTO github_branches (team_id, repo_id, name, sha, created_at, updated_at) VALUES (?, ?, 'tief', 'zweig9', 1, 2)", teamId, repoId);
  const archive = tarball({
    'app/main.ts': 'export function start() { return 1; }\n',
    [DEEP]: 'export const tief = 1;\n',
    [LONG]: 'export const lang = 1;\n',
    [`${Array.from({ length: 41 }, () => 'r').join('/')}/README.md`]: '# tief\n', // kein Code: wird nicht gezählt, aber auch nicht gemerkt
  });
  await withFakeGitHub(archive, () => cm.buildCodeMap(teamId, repoOf(teamId, repoId)!, 'tief'));
  const row = get<{ status: string; error: string | null; graph: string; tree: string }>("SELECT status, error, graph, tree FROM github_codemap_branches WHERE team_id = ? AND branch = 'tief'", teamId)!;
  assert.equal(row.status, 'ready', row.error ?? '');
  const graph = JSON.parse(row.graph) as { files: { path: string }[]; skipped: number };
  assert.deepEqual(graph.files.map((f) => f.path), ['app/main.ts']);
  assert.equal(graph.skipped, 2);
  assert.deepEqual(JSON.parse(row.tree), ['app/main.ts']);
  assert.equal(cm.codeMapOf(teamId, repoId, 'tief').skipped, 2);
  assert.equal(fetched, 0);
});

test('Einlesen: Eine zu große Landkarte wird nicht gespeichert – das Einlesen gilt als gescheitert, die ältere Karte bleibt', async () => {
  assert.equal(cm.GRAPH_MAX, 40 * 1024 * 1024); // so steht es im Handbuch
  const { teamId, repoId } = setup();
  run("INSERT INTO github_branches (team_id, repo_id, name, sha, created_at, updated_at) VALUES (?, ?, 'gross', 'zweig7', 1, 2)", teamId, repoId);
  const archive = tarball({ 'app/main.ts': 'export function start() { return 1; }\n', 'app/b.ts': "import { start } from './main';\nexport const b = start();\n" });
  const graphRow = () => get<{ status: string; error: string | null; graph: string | null }>('SELECT status, error, graph FROM github_codemap WHERE team_id = ?', teamId)!;
  const branchRow = () => get<{ status: string; error: string | null; graph: string | null }>("SELECT status, error, graph FROM github_codemap_branches WHERE team_id = ? AND branch = 'gross'", teamId)!;
  // Die Meldung sagt nicht, es bleibe eine ältere Karte stehen: Beim ersten Einlesen gibt es keine. Ob eine zu sehen ist,
  // sagen Seite und KI-Text selbst.
  // Gespeichert wird der Schlüssel; App und KI lesen die Meldung in ihrer Sprache
  const TOO_BIG_STORED = stored('tooBig');
  const TOO_BIG = 'The code map of this repo would be too big to store (too many files or connections).';
  const TOO_BIG_DE = 'Die Landkarte dieses Repos wäre zu groß, um sie zu speichern (zu viele Dateien oder Verbindungen).';
  /** Liest ein, während die Grenze (sonst 40 MB) für den Test klein gestellt ist */
  const buildSmall = async (branch?: string) => {
    process.env.CODEMAP_GRAPH_MAX = '100';
    try {
      await withFakeGitHub(archive, () => cm.buildCodeMap(teamId, repoOf(teamId, repoId)!, branch));
    } finally {
      delete process.env.CODEMAP_GRAPH_MAX;
    }
  };

  // Ein Branch, zum ersten Mal angesehen und gleich zu groß: Fehler, keine Karte – auch hier gilt die Grenze
  await buildSmall('gross');
  assert.deepEqual([branchRow().status, branchRow().error, branchRow().graph], ['error', TOO_BIG_STORED, null]);
  const seenBranch = cm.codeMapOf(teamId, repoId, 'gross');
  assert.deepEqual([seenBranch.status, seenBranch.error, seenBranch.files.length], ['error', TOO_BIG, 0]);
  assert.equal(cm.codeMapOf(teamId, repoId, 'gross', 'de').error, TOO_BIG_DE);

  await withFakeGitHub(archive, () => cm.buildCodeMap(teamId, repoOf(teamId, repoId)!));
  const first = graphRow();
  assert.equal(first.status, 'ready', first.error ?? '');
  await buildSmall();
  const second = graphRow();
  assert.deepEqual([second.status, second.error], ['error', TOO_BIG_STORED]);
  assert.equal(second.graph, first.graph); // die ältere Karte bleibt
  assert.equal(cm.codeMapOf(teamId).files.length, 2);
  // Der Branch, wieder eingelesen mit gewöhnlicher Grenze: fertig
  await withFakeGitHub(archive, () => cm.buildCodeMap(teamId, repoOf(teamId, repoId)!, 'gross'));
  assert.equal(branchRow().status, 'ready');
  // Scheitert schon JSON.stringify am Graphen („Invalid string length“), kommt dieselbe Meldung
  const stringify = JSON.stringify;
  JSON.stringify = ((value: unknown, ...rest: unknown[]) => {
    if (value && typeof value === 'object' && 'files' in value && 'tables' in value) throw new RangeError('Invalid string length');
    return stringify(value, ...(rest as []));
  }) as typeof JSON.stringify;
  try {
    await withFakeGitHub(archive, () => cm.buildCodeMap(teamId, repoOf(teamId, repoId)!));
  } finally {
    JSON.stringify = stringify;
  }
  assert.equal(graphRow().error, TOO_BIG_STORED);
  assert.equal(graphRow().graph, first.graph);
  assert.equal(fetched, 0);
});

test('Einlesen: Ein Archiv mit vielen Einträgen lässt zwischendurch anderes drankommen', async () => {
  // 12.000 Einträge (keine Code-Dateien): Alle 5000 gibt das Auslesen die Kontrolle ab. Gemessen wird ohne Uhr: Beim Auslesen
  // liest untar je Eintrag den Kopf (über Buffer.indexOf). Jeder Durchgang der Ereignisschleife merkt sich, wie viele Köpfe
  // bis dahin gelesen waren – ohne die Abgabe sähe er nur „noch keiner“ oder „alle“.
  const { teamId, repoId } = setup();
  const entries: Record<string, string> = {};
  for (let i = 0; i < 12_000; i++) entries[`docs/n${i}.txt`] = '';
  const archive = tarball(entries);
  const tarLength = zlib.gunzipSync(archive).length;
  const indexOf = Buffer.prototype.indexOf;
  let heads = 0;
  Buffer.prototype.indexOf = function (this: Buffer, ...args: Parameters<Buffer['indexOf']>) {
    if (this.buffer.byteLength === tarLength) heads++;
    return indexOf.apply(this, args);
  };
  const seen: number[] = [];
  let stop = false;
  const tick = () => { seen.push(heads); if (!stop) setImmediate(tick); };
  setImmediate(tick);
  try {
    await withFakeGitHub(archive, () => cm.buildCodeMap(teamId, repoOf(teamId, repoId)!));
  } finally {
    stop = true;
    Buffer.prototype.indexOf = indexOf;
  }
  assert.equal(rowOf(teamId)!.status, 'ready');
  assert.ok(heads >= 12_000, `${heads} Köpfe gelesen`);
  // nach 5000 und nach 10.000 Einträgen
  const between = [...new Set(seen.filter((n) => n > 0 && n < heads))];
  assert.ok(between.length >= 2, `Durchgänge mitten im Auslesen bei ${JSON.stringify(between)} von ${heads} Köpfen`);
  assert.equal(fetched, 0);
});

test('Branch-Abgleich: Ein zu tiefer Pfad in einer älteren gespeicherten Dateiliste bringt keine Ordner mit', () => {
  const graph = cm.analyzeFiles(SMALL);
  const { teamId, repoId } = setup(graph);
  run("INSERT INTO github_branches (team_id, repo_id, name, sha, created_at, updated_at) VALUES (?, ?, 'alt', 'zweig8', 1, 2)", teamId, repoId);
  run("INSERT INTO github_codemap_branches (team_id, repo_id, branch, sha, graph, tree, status, at, used_at) VALUES (?, ?, 'alt', 'zweig8', ?, ?, 'ready', ?, ?)",
    teamId, repoId, JSON.stringify(graph), JSON.stringify(['server/a.ts', DEEP]), now, now);
  const board = `brd${teamId}`;
  run('INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', board, teamId, 'Code', now, now);
  const put = (id: string, p: string) => run("INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, 'code', 0, 0, 200, 100, 0, ?, ?, ?)", board, id, JSON.stringify({ code: { path: p } }), now, now);
  put(`${teamId}a`, 'server');
  put(`${teamId}b`, 'd/d'); // nur ein Ober-Ordner des zu tiefen Pfads
  assert.deepEqual(cm.codeMapOf(teamId, repoId, 'alt').dead.map((d) => d.path), ['d/d']);
});

test('Schnittstellen: Die Karte hört nach 1500 auf, statt erst alle zu bauen', () => {
  const route = (i: number) => ({ method: 'GET', path: `/r${i}`, line: i + 1 });
  const graph = {
    ...cm.analyzeFiles([]),
    files: [
      { ...file('server/a.ts'), routes: Array.from({ length: 1500 }, (_, i) => route(i)) },
      { ...file('server/b.ts'), routes: Array.from({ length: 50 }, (_, i) => route(i)) },
    ],
  };
  const text = JSON.stringify(graph);
  const { teamId } = setup(text);
  // Die Schnittstellen der zweiten Datei zählen mit, sobald jemand sie anfasst
  let touched = 0;
  const parse = JSON.parse;
  JSON.parse = ((s: string, ...rest: unknown[]) => {
    const out = parse(s, ...(rest as []));
    if (s === text) {
      out.files[1].routes = out.files[1].routes.map((r: Record<string, unknown>) => {
        const o: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) Object.defineProperty(o, k, { enumerable: true, get: () => { touched++; return v; } });
        return o;
      });
    }
    return out;
  }) as typeof JSON.parse;
  let map: ReturnType<typeof cm.codeMapOf>;
  try {
    map = cm.codeMapOf(teamId);
  } finally {
    JSON.parse = parse;
  }
  assert.equal(map.routes.length, 1500);
  assert.deepEqual([map.routes[0], map.routes[1499]], [{ ...route(0), file: 'server/a.ts' }, { ...route(1499), file: 'server/a.ts' }]);
  assert.equal(touched, 0);
});

test('Ohne Installation bleibt nichts in „building“ hängen: Kommt sie zurück, wird wieder eingelesen', async () => {
  const { teamId, repoId } = setup();
  const inst = get<Record<string, unknown>>('SELECT * FROM github_installs WHERE team_id = ?', teamId)!;
  run('DELETE FROM github_installs WHERE team_id = ?', teamId);
  await cm.buildCodeMap(teamId, repoOf(teamId, repoId)!);
  assert.equal(rowOf(teamId), undefined);
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES (?, ?, 'bib', 'user01', ?)", teamId, inst.installation_id as number, now);
  // Jetzt läuft das Einlesen wirklich (und scheitert hier ohne GitHub) – nicht die alte, längst erledigte Arbeit
  await cm.buildCodeMap(teamId, repoOf(teamId, repoId)!);
  assert.equal(rowOf(teamId)?.status, 'error');
});
