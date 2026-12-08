// Tests für die Code-Landkarte (server/codemap.ts): `npm test`.
// Geprüft wird die Auswertung selbst (ohne GitHub): Abhängigkeiten, Funktionen, Schnittstellen, Tabellen, Archiv lesen, Bausteine.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-codemap-test-'));
const cm = await import('../server/codemap.ts');
// Den Ordner mit der Test-Datenbank wieder wegräumen (unter Windows erst die Datenbank schließen, sonst ist die Datei gesperrt)
const { db } = await import('../server/db.ts');
test.after(() => {
  db.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

const FILES = [
  { path: 'server/index.ts', text: "import express from 'express';\nimport fs from 'node:fs';\nimport { api } from './routes.ts';\nimport './extra.js';\nimport { helper } from '../shared/util';\nconst app = express();\napp.get('/healthz', (_req, res) => res.send('ok'));\n" },
  { path: 'server/routes.ts', text: "import { Router } from 'express';\nimport { db } from './db.ts';\nexport const api = Router();\nexport function fail(status: number): never { throw new Error(); }\napi.post('/teams/:teamId/tasks', auth, (req, res) => {});\napi.get('/teams', auth, listTeams);\nconst hidden = () => 1;\nexport interface Row { id: string }\n" },
  { path: 'server/extra.ts', text: "import { api } from './routes.ts';\nconst lazy = await import('./db.ts');\n" },
  { path: 'server/db.ts', text: "export const db = open();\ndb.exec(`\n  CREATE TABLE IF NOT EXISTS users (\n    id TEXT PRIMARY KEY,\n    name TEXT NOT NULL, -- Anzeigename\n    PRIMARY KEY (id)\n  );\n  CREATE TABLE tasks (id TEXT, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, points INTEGER DEFAULT (1));\n`);\n" },
  { path: 'shared/util/index.ts', text: 'export const helper = (a: number) => a;\nexport type Id = string;\n' },
  { path: 'src/App.tsx', text: "import { useState } from 'react';\nimport { api } from '@/lib/api';\nimport type { Id } from '../shared/util/index.ts';\nexport function App() { return null; }\nexport const Button = ({ x }: P) => null;\nfunction useThing() {}\napi.post('/teams', body);\n" },
  { path: 'src/lib/api.ts', text: "export const api = { get: (u: string) => fetch(u) };\n" },
  { path: 'tools/job.py', text: "import os\nfrom .helpers import run\nfrom tools.helpers import other\n\nclass Job:\n    pass\n\ndef main():\n    pass\n\n@app.get('/status')\nasync def status():\n    pass\n" },
  { path: 'tools/helpers.py', text: 'def run():\n    pass\n' },
  { path: 'game/player.gd', text: 'extends Node\nconst Bullet = preload("res://game/bullet.gd")\nfunc _ready():\n\tpass\nfunc shoot():\n\tpass\n' },
  { path: 'game/bullet.gd', text: 'class_name Bullet\nfunc fly():\n\tpass\n' },
];

test('Abhängigkeiten, Funktionen, Schnittstellen und Tabellen werden aus dem Code gelesen', () => {
  const g = cm.analyzeFiles(FILES);
  const f = (p: string) => g.files.find((x) => x.path === p)!;
  // .js im Import meint die .ts-Datei; Ordner meint index.ts; node:-Module und Pakete sind keine Dateien
  assert.deepEqual(f('server/index.ts').imports, ['server/extra.ts', 'server/routes.ts', 'shared/util/index.ts']);
  assert.deepEqual(f('server/index.ts').packages, ['express']);
  assert.deepEqual(f('server/extra.ts').imports, ['server/db.ts', 'server/routes.ts']); // auch await import(…)
  assert.deepEqual(f('src/App.tsx').imports, ['shared/util/index.ts', 'src/lib/api.ts']); // „@/“ meint src/; ../ führt aus src/ heraus
  assert.deepEqual(f('src/App.tsx').packages, ['react']);
  assert.deepEqual(f('server/routes.ts').symbols.map((s) => `${s.kind}:${s.name}:${s.exported}`), ['const:api:true', 'function:fail:true', 'function:hidden:false', 'type:Row:true']);
  assert.deepEqual(f('src/App.tsx').symbols.map((s) => `${s.kind}:${s.name}`), ['component:App', 'component:Button', 'function:useThing']);
  assert.equal(f('server/routes.ts').symbols.find((s) => s.name === 'fail')!.line, 4);
  // Schnittstellen: nur mit Behandlung dahinter, nicht die Aufrufe in der Oberfläche
  assert.deepEqual(f('server/routes.ts').routes.map((r) => `${r.method} ${r.path}`), ['POST /teams/:teamId/tasks', 'GET /teams']);
  assert.deepEqual(f('server/index.ts').routes.map((r) => `${r.method} ${r.path}`), ['GET /healthz']);
  assert.equal(f('src/App.tsx').routes.length, 0);
  // Python und Godot
  assert.deepEqual(f('tools/job.py').imports, ['tools/helpers.py']);
  assert.deepEqual(f('tools/job.py').packages, ['os']);
  assert.deepEqual(f('tools/job.py').symbols.map((s) => s.name), ['Job', 'main', 'status']);
  assert.deepEqual(f('tools/job.py').routes, [{ method: 'GET', path: '/status', line: 11 }]);
  assert.deepEqual(f('game/player.gd').imports, ['game/bullet.gd']);
  assert.deepEqual(f('game/player.gd').symbols.map((s) => `${s.name}:${s.exported}`), ['_ready:false', 'shoot:true']);
  // Tabellen mit Spalten und Verweisen, ohne die Schlüssel-Zeilen
  assert.deepEqual(g.tables.map((t) => [t.name, t.columns.map((c) => `${c.name} ${c.type}`).join(','), t.refs.join(',')]), [
    ['users', 'id TEXT,name TEXT', ''], ['tasks', 'id TEXT,user_id TEXT,points INTEGER', 'users'],
  ]);
  assert.equal(g.tables[0].file, 'server/db.ts');
});

test('Was nicht ausgewertet wird: Erzeugtes, Fremdes, Geheimnisse', () => {
  for (const p of ['node_modules/x/index.js', 'dist/app.js', 'src/app.min.js', 'types/x.d.ts', '.env', 'deploy/key.pem', 'README.md', 'bild.png']) assert.ok(!cm.analyzable(p), p);
  for (const p of ['server/auth.ts', 'src/App.tsx', 'tools/job.py', 'db/schema.sql', 'game/player.gd']) assert.ok(cm.analyzable(p), p);
});

test('Bausteine: ein Ordner je Baustein, große Ordner mit Unterordnern werden geteilt', () => {
  const big = Array.from({ length: 14 }, (_, i) => `src/pages/P${i}.tsx`);
  const m = cm.modulesOf(['README.ts', 'server/a.ts', 'server/export/b.ts', 'src/App.tsx', 'src/lib/x.ts', ...big]);
  assert.equal(m.get('README.ts'), '');
  assert.equal(m.get('server/a.ts'), 'server'); // kleiner Ordner bleibt ganz …
  assert.equal(m.get('server/export/b.ts'), 'server'); // … mit seinen Unterordnern
  assert.equal(m.get('src/App.tsx'), 'src'); // großer Ordner: Dateien direkt darin …
  assert.equal(m.get('src/pages/P3.tsx'), 'src/pages'); // … und je Unterordner ein Baustein
  assert.equal(m.get('src/lib/x.ts'), 'src/lib');
  assert.equal(cm.moduleName(''), '(root)'); // in Texten für KIs
});

test('Archiv lesen: Pfade aus Kopf, Präfix und langen Namen', () => {
  const block = (name: string, data: string, type = '0', prefix = '') => {
    const h = Buffer.alloc(512);
    h.write(name, 0, 100, 'utf8');
    h.write(Buffer.byteLength(data).toString(8).padStart(11, '0'), 124, 12, 'utf8');
    h.write(type, 156, 1, 'utf8');
    h.write(prefix, 345, 155, 'utf8');
    const body = Buffer.alloc(Math.ceil(Buffer.byteLength(data) / 512) * 512);
    body.write(data, 0, 'utf8');
    return Buffer.concat([h, body]);
  };
  const long = `repo-abc/${'sehr-langer-ordner/'.repeat(8)}datei.ts`;
  const pax = `${String(long.length + 9).padStart(2, '0')} path=${long}\n`;
  const tar = Buffer.concat([
    block('pax_global_header', '52 comment=abc\n', 'g'),
    block('repo-abc/', '', '5'),
    block('a.ts', 'export const a = 1;\n', '0', 'repo-abc/server'),
    block('x', pax, 'x'), block('gekuerzt.ts', 'lang', '0'),
    block('repo-abc/b.ts', 'zwei'),
    Buffer.alloc(1024),
  ]);
  const got = [...cm.untar(tar)].map((e) => [e.path, e.data.toString('utf8')]);
  assert.deepEqual(got, [['repo-abc/server/a.ts', 'export const a = 1;\n'], [long, 'lang'], ['repo-abc/b.ts', 'zwei']]);
});

test('Die Karte für App und KIs: Bausteine, wer wen benutzt, Abgleich, Datei von innen', async () => {
  const { run } = await import('../server/db.ts');
  const now = Date.now();
  const graph = cm.analyzeFiles(FILES);
  run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', 1)");
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Team', 'inv0001', 1)");
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team01', 77, 'studio', 'user01', ?)", now);
  run("INSERT INTO github_repos (team_id, repo_id, full_name, default_branch, private, head_sha, tree, tree_at) VALUES ('team01', 501, 'studio/spiel', 'main', 1, 'aaa111', ?, ?)", JSON.stringify(FILES.map((f) => [f.path, f.text.length])), now);
  run("INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, at) VALUES ('team01', 501, 'aaa111', ?, 'ready', ?)", JSON.stringify(graph), now);
  run("INSERT INTO github_file_changes (team_id, repo_id, path, sha, at) VALUES ('team01', 501, 'server/db.ts', 'c1', ?), ('team01', 501, 'server/db.ts', 'c2', ?)", now, now);

  const map = cm.codeMapOf('team01');
  assert.equal(map.status, 'ready');
  assert.equal(map.stale, false);
  assert.deepEqual(map.modules.map((m) => m.key), ['game', 'server', 'shared', 'src', 'tools']);
  const server = map.modules.find((m) => m.key === 'server')!;
  assert.deepEqual([server.files, server.heat], [4, 2]);
  assert.deepEqual(server.uses, [['shared', 1]]);
  assert.deepEqual(map.modules.find((m) => m.key === 'shared')!.usedBy.map(([k]) => k).sort(), ['server', 'src']);
  assert.deepEqual(map.unmapped, ['game', 'server', 'shared', 'src', 'tools']); // noch zeigt kein Board-Element in den Code
  assert.deepEqual(map.tables.map((t) => t.name), ['users', 'tasks']);
  assert.ok(map.routes.some((r) => r.file === 'server/routes.ts' && r.path === '/teams'));
  assert.deepEqual(map.packages.map(([n]) => n).sort(), ['express', 'os', 'react']);

  const info = cm.codeFileInfo('team01', 'server/routes.ts')!;
  assert.deepEqual(info.imports, ['server/db.ts']);
  assert.deepEqual(info.importedBy, ['server/extra.ts', 'server/index.ts']);
  assert.match(info.url ?? '', /studio\/spiel\/blob\/main\/server\/routes\.ts$/);
  assert.equal(cm.codeFileInfo('team01', 'gibt/es/nicht.ts'), null);

  const all = cm.aiCodeMap('team01', {});
  assert.match(all.text, /# Code map studio\/spiel/);
  assert.match(all.text, /- server: 4 files, .* → uses shared \| not on any board/);
  assert.match(all.text, /modules without an item on any board/);
  const dir = cm.aiCodeMap('team01', { path: 'server/' });
  assert.match(dir.text, /# server\/ – 4 files/);
  assert.match(dir.text, /- server\/routes\.ts \(\d+ lines, 4 functions\/types, 2 endpoints\)/);
  const file = cm.aiCodeMap('team01', { path: 'server/routes.ts' });
  assert.match(file.text, /- fail \(function, exported\) line 4/);
  assert.match(file.text, /- POST \/teams\/:teamId\/tasks/);
  assert.match(file.text, /Used by: server\/extra\.ts, server\/index\.ts/);
  assert.match(cm.aiCodeMap('team01', { path: 'nirgends' }).text, /is not on the code map/);
  // Das Team kann KIs das Lesen verbieten – dann gibt es auch keine Landkarte
  run("UPDATE github_installs SET ai_access = 0 WHERE team_id = 'team01'");
  assert.throws(() => cm.aiCodeMap('team01', {}), /turned off|ausgeschaltet/); // Meldung aus github.ts (für KIs englisch)
});

test('Suche in der Landkarte: Funktionen, Schnittstellen, Tabellen, Dateien', async () => {
  const { run } = await import('../server/db.ts');
  const hits = cm.searchCode('team01', 'fail');
  assert.deepEqual(hits.symbols, [{ name: 'fail', kind: 'function', file: 'server/routes.ts', line: 4 }]);
  assert.deepEqual(cm.searchCode('team01', '/teams').routes.map((r) => `${r.method} ${r.path} ${r.file}`), ['POST /teams/:teamId/tasks server/routes.ts', 'GET /teams server/routes.ts']);
  assert.deepEqual(cm.searchCode('team01', 'user').tables.map((t) => t.name), ['users']);
  assert.deepEqual(cm.searchCode('team01', 'api').files, ['src/lib/api.ts']);
  assert.equal(cm.searchCode('team01', 'api').symbols[0].name, 'api'); // genaue Treffer zuerst
  assert.deepEqual(cm.searchCode('team01', 'x'), { files: [], symbols: [], routes: [], tables: [] }); // zu kurz
  run("UPDATE github_installs SET ai_access = 1 WHERE team_id = 'team01'");
  assert.match(cm.aiCodeMap('team01', { search: 'hashPassword' }).text, /Nothing found/);
  assert.match(cm.aiCodeMap('team01', { search: 'helper' }).text, /- helper \(function\) – shared\/util\/index\.ts:1/);
});

test('Abgleich mit Groß- und Kleinschreibung: src/App.tsx wird gefunden, src/app.tsx zeigt ins Leere', async () => {
  const { run } = await import('../server/db.ts');
  const now = Date.now();
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', 'team01', 'Code', ?, ?)", now, now);
  const put = (id: string, type: string, data: Record<string, unknown>) =>
    run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, 0, 0, 200, 100, 0, ?, ?, ?)', 'board01', id, type, JSON.stringify(data), now, now);
  put('code01', 'code', { code: { path: 'src/App.tsx' } });
  put('code02', 'code', { code: { path: './src/app.tsx' } }); // falsch geschrieben – im Repo heißt die Datei App.tsx
  put('link01', 'link', { url: 'https://github.com/Studio/Spiel/blob/main/src/App.tsx' }); // Repo-Name in anderer Schreibweise zählt trotzdem

  const map = cm.codeMapOf('team01');
  assert.deepEqual(map.dead.map((d) => d.path), ['src/app.tsx']);
  assert.ok(!map.unmapped.includes('src'));
  assert.deepEqual(map.modules.find((m) => m.key === 'src')!.elements.map((e) => `${e.itemId} ${e.path}`), ['code01 src/App.tsx', 'link01 src/App.tsx']);
  assert.deepEqual(cm.codeFileInfo('team01', 'src/App.tsx')!.elements.map((e) => e.itemId), ['code01', 'link01']);
  run("DELETE FROM items WHERE board_id = 'board01'");
  run("DELETE FROM boards WHERE id = 'board01'");
});

test('Eingelesen, aber kein Code im Hauptzweig: Das wird gesagt, statt endlos „wird eingelesen“ zu zeigen', async () => {
  const { run } = await import('../server/db.ts');
  // So sieht es aus, wenn im Hauptzweig nur Dokumente liegen: fertig eingelesen, null Dateien
  run("UPDATE github_codemap SET graph = ?, at = at + 1 WHERE team_id = 'team01'", JSON.stringify({ v: cm.analyzeFiles([]).v, files: [], tables: [], skipped: 0 }));
  const map = cm.codeMapOf('team01');
  assert.deepEqual([map.status, map.files.length, map.repo?.defaultBranch, map.repo?.files], ['ready', 0, 'main', FILES.length]);
  const ai = cm.aiCodeMap('team01', {});
  assert.match(ai.text, /The main branch “main” of studio\/spiel contains no code/);
  assert.match(ai.text, /Incuzio knows no other branches of this repo/);
  assert.deepEqual(ai.data, { status: 'ready', files: 0, branch: 'main', branches: [] });
  // Gibt es Branches, nennt die Antwort sie: Mit branch = Name zeigt die Landkarte deren Stand
  run("INSERT INTO github_branches (team_id, repo_id, name, sha, created_at, updated_at) VALUES ('team01', 501, 'umbau/app', 'bbb222', 1, 2), ('team01', 501, 'alt', 'ccc333', 1, 1)");
  run("UPDATE github_branches SET deleted_at = 5 WHERE name = 'alt'");
  const withBranches = cm.aiCodeMap('team01', {});
  assert.match(withBranches.text, /Is the code in another branch\? With branch = name the code map reads it: umbau\/app\./);
  assert.deepEqual(withBranches.data, { status: 'ready', files: 0, branch: 'main', branches: ['umbau/app'] });
});

// ───────── Ordnung und Beschreibungen (Kommentare, README, Pakete, Methoden, Schnittstellen aus Dekoratoren) ─────────

const MONO = [
  { path: 'apps/api/src/main.ts', text: "import { NestFactory } from '@nestjs/core';\nasync function start() {\n  const app = await NestFactory.create(AppModule);\n  app.setGlobalPrefix('api/v1');\n}\n" },
  {
    path: 'apps/api/src/modules/vormerkungen/vormerkungen.controller.ts',
    text: [
      "import { Controller, Get, Post } from '@nestjs/common';",
      "import { PFADE } from '@lib-app/shared';",
      "import { VormerkungenService } from './vormerkungen.service';",
      '',
      '/** Nimmt Vormerkungen der Leser an. */',
      '@Controller()',
      'export class VormerkungenController {',
      '  constructor(private readonly vormerkungen: VormerkungenService) {}',
      '',
      '  /** Legt eine neue Vormerkung an. */',
      '  @Post(PFADE.vormerkungen)',
      '  anlegen() { return this.vormerkungen.legeAn(); }',
      '',
      '  @Get(`${PFADE.vormerkungen}/:id`)',
      '  ansehen() {}',
      '}',
      '',
    ].join('\n'),
  },
  {
    path: 'apps/api/src/modules/vormerkungen/vormerkungen.service.ts',
    text: [
      '/**',
      ' * Vormerkungen: anlegen, ansehen, abschließen.',
      ' * @see docs/PLAN.md',
      ' */',
      'export class VormerkungenService {',
      '  /** Speichert die Vormerkung und benachrichtigt das Personal. */',
      '  legeAn() {}',
      '  private pruefe() {}',
      '}',
      '',
    ].join('\n'),
  },
  { path: 'apps/api/src/modules/vormerkungen/vormerkungen.module.ts', text: '/** Vormerkungen der Leser: Liste, anlegen, ansehen. */\nexport class VormerkungenModule {}\n' },
  { path: 'apps/api/test/vormerkungen.test.ts', text: "import { VormerkungenService } from '../src/modules/vormerkungen/vormerkungen.service';\ntest('legt an', () => {});\n" },
  { path: 'apps/web/src/App.tsx', text: '// Die Oberfläche für Leser und Personal.\nexport function App() { return null; }\n' },
  { path: 'packages/shared/src/pfade.ts', text: "/** Alle Pfade der API an einer Stelle. */\nexport const PFADE = { vormerkungen: '/vormerkungen' } as const;\n" },
  { path: 'tools/aufraeumen.py', text: '"""Räumt alte Dateien weg."""\n\ndef main():\n    """Startet das Aufräumen."""\n    pass\n' },
];
// README und Paket-Dateien sind kein Code – sie sagen, wozu ein Ordner da ist
const MONO_EXTRAS = [
  { path: 'package.json', text: '{"name":"lib-app","description":"Plattform für Bibliotheken"}' },
  { path: 'apps/api/package.json', text: '{"name":"@lib-app/api","description":"Die API der Plattform"}' },
  { path: 'apps/web/package.json', text: '{"name":"@lib-app/web"}' },
  { path: 'apps/web/README.md', text: '# Web\n\nDie Oberfläche im Browser.\n\n## Starten\n\nnpm run dev\n' },
  { path: 'packages/shared/package.json', text: '{"name":"@lib-app/shared"}' },
  { path: 'apps/api/src/modules/README.md', text: '# Module\n\nEin Ordner je Fachbereich.\n' },
];
// Zehn weitere Fachmodule – erst mit so vielen Dateien wird „modules“ in einen Baustein je Fachordner geteilt
const FACH = ['ausleihen', 'ausweise', 'buecher', 'gebuehren', 'kataloge', 'leser', 'medien', 'personal', 'regale', 'veranstaltungen'];
const MONO_BIG = [
  ...MONO,
  ...FACH.flatMap((n) => [
    { path: `apps/api/src/modules/${n}/${n}.controller.ts`, text: `import { Controller, Get } from '@nestjs/common';\n@Controller('${n}')\nexport class C {\n  @Get()\n  liste() {}\n}\n` },
    { path: `apps/api/src/modules/${n}/${n}.service.ts`, text: 'export class S { tu() {} }\n' },
    { path: `apps/api/src/modules/${n}/${n}.module.ts`, text: 'export class M {}\n' },
    { path: `apps/api/src/modules/${n}/${n}.dto.ts`, text: 'export interface D { id: string }\n' },
  ]),
];

test('Beschreibungen aus dem Code: Kommentare an Dateien, Klassen, Methoden und Funktionen', () => {
  const g = cm.analyzeFiles(MONO, 0, MONO_EXTRAS);
  const f = (p: string) => g.files.find((x) => x.path === p)!;
  const service = f('apps/api/src/modules/vormerkungen/vormerkungen.service.ts');
  // Die Datei sagt über sich, was über ihrer Klasse steht – ohne die @-Zeilen des Kommentars
  assert.equal(service.doc, 'Vormerkungen: anlegen, ansehen, abschließen.');
  // Methoden stehen unter ihrer Klasse; „private“ heißt intern
  assert.deepEqual(service.symbols.map((s) => `${s.parent ?? ''}|${s.kind}:${s.name}:${s.exported}|${s.doc ?? ''}`), [
    '|class:VormerkungenService:true|Vormerkungen: anlegen, ansehen, abschließen.',
    'VormerkungenService|method:legeAn:true|Speichert die Vormerkung und benachrichtigt das Personal.',
    'VormerkungenService|method:pruefe:false|',
  ]);
  // Ein Zeilen-Kommentar zählt genauso wie ein Block (hier der über dem Bauteil App); Python liest den Docstring
  assert.equal(f('apps/web/src/App.tsx').doc, 'Die Oberfläche für Leser und Personal.');
  assert.equal(f('tools/aufraeumen.py').doc, 'Räumt alte Dateien weg.');
  assert.equal(f('tools/aufraeumen.py').symbols[0].doc, 'Startet das Aufräumen.');
  assert.equal(f('apps/api/src/main.ts').doc, undefined); // kein Kommentar, keine Beschreibung – nichts wird erfunden
  // Der Kommentar ganz oben in der Datei. Jede dieser Dateien exportiert zwei Funktionen – so kann der Text nur von oben
  // kommen, nicht von „ihrer einzigen Funktion“.
  const top = cm.analyzeFiles([
    { path: 'src/zeit.ts', text: "// Hilfen für Datum und Zeit.\nimport { x } from './x';\nexport function a() {}\nexport function b() {}\n" },
    { path: 'src/preise.ts', text: '/* Copyright (c) 2024 Firma. All rights reserved. */\n\n// Rechnet Preise aus.\n\nexport function netto() {}\nexport function brutto() {}\n' },
    { path: 'src/erste.ts', text: '/** Gehört zu a. */\nexport function a() {}\nexport function b() {}\n' },
  ]);
  const topOf = (p: string) => top.files.find((x) => x.path === p)!;
  assert.equal(topOf('src/zeit.ts').doc, 'Hilfen für Datum und Zeit.'); // auch direkt über den Importen
  assert.equal(topOf('src/preise.ts').doc, 'Rechnet Preise aus.'); // ein Lizenzhinweis zählt nicht – der Kommentar danach schon
  // Direkt über der ersten Deklaration gehört der Kommentar zu ihr, nicht zur Datei
  assert.deepEqual([topOf('src/erste.ts').doc, topOf('src/erste.ts').symbols[0].doc], [undefined, 'Gehört zu a.']);
  // Kommentare werden gesäubert und gekürzt
  assert.equal(cm.cleanDoc('*\n * Erste Zeile\n * zweite Zeile.\n * @param x egal\n '), 'Erste Zeile zweite Zeile.');
  assert.ok(cm.cleanDoc(`* ${'lang '.repeat(100)}`).length <= 280);
  assert.equal(cm.cleanDoc('eslint-disable-next-line no-console'), '');
  assert.equal(cm.cleanDoc('Medien: `GET/POST /medien`, siehe {@link MedienService}.'), 'Medien: GET/POST /medien, siehe MedienService.');
});

test('Schnittstellen aus Dekoratoren (NestJS): Pfad aus Konstanten, mit dem Präfix der App, mit Funktion und Kommentar', () => {
  const g = cm.analyzeFiles(MONO_BIG, 0, MONO_EXTRAS);
  const f = (p: string) => g.files.find((x) => x.path === p)!;
  // PFADE.vormerkungen steht in einem anderen Paket und wird aufgelöst; setGlobalPrefix('api/v1') gilt fürs ganze Paket
  assert.deepEqual(f('apps/api/src/modules/vormerkungen/vormerkungen.controller.ts').routes, [
    { method: 'POST', path: '/api/v1/vormerkungen', line: 11, name: 'anlegen', doc: 'Legt eine neue Vormerkung an.' },
    { method: 'GET', path: '/api/v1/vormerkungen/:id', line: 14, name: 'ansehen' },
  ]);
  assert.deepEqual(f('apps/api/src/modules/ausweise/ausweise.controller.ts').routes, [{ method: 'GET', path: '/api/v1/ausweise', line: 4, name: 'liste' }]);
  assert.equal(g.files.flatMap((x) => x.routes).length, 12);
});

test('Was Ordner über sich sagen: Paket-Beschreibung, README – und woran man ein Paket erkennt', () => {
  const g = cm.analyzeFiles(MONO, 0, MONO_EXTRAS);
  assert.equal(g.v, 3);
  assert.deepEqual(g.roots, ['apps/api', 'apps/web', 'packages/shared']); // Ordner mit eigener Paket-Datei; die Wurzel zählt nicht
  assert.deepEqual(g.dirs, {
    '': { pkg: 'lib-app', pd: 'Plattform für Bibliotheken' },
    'apps/api': { pkg: '@lib-app/api', pd: 'Die API der Plattform' },
    'apps/web': { pkg: '@lib-app/web', rd: 'Die Oberfläche im Browser.' },
    'packages/shared': { pkg: '@lib-app/shared' },
    'apps/api/src/modules': { rd: 'Ein Ordner je Fachbereich.' },
  });
  // README: der erste Absatz nach der Überschrift; eine Tabelle oder Liste beschreibt die Unterordner
  const readme = cm.readReadme('# Titel\n\n![Bild](x.png)\n\nDas ist der **erste** Absatz\nüber zwei Zeilen.\n\n| Ordner | Wozu |\n|---|---|\n| `api` | Die Schnittstellen |\n\n- `web/` – Die Oberfläche\n');
  assert.equal(readme.desc, 'Das ist der erste Absatz über zwei Zeilen.');
  assert.equal(readme.children.get('api'), 'Die Schnittstellen');
  assert.equal(readme.children.get('web'), 'Die Oberfläche');
});

test('Bereiche und Bausteine im Monorepo: Pakete werden Bereiche, darin ein Baustein je Fachordner', () => {
  const paths = MONO_BIG.map((f) => f.path);
  const { moduleOf, areaOf } = cm.layoutOf(paths, ['apps/api', 'apps/web', 'packages/shared']);
  assert.equal(moduleOf.get('apps/api/src/modules/ausweise/ausweise.service.ts'), 'apps/api/src/modules/ausweise'); // nicht mehr alles in „apps/api/src“
  assert.equal(moduleOf.get('apps/api/src/main.ts'), 'apps/api/src');
  assert.equal(moduleOf.get('apps/api/test/vormerkungen.test.ts'), 'apps/api/test');
  assert.equal(moduleOf.get('packages/shared/src/pfade.ts'), 'packages/shared'); // kleines Paket bleibt ganz
  assert.equal(areaOf.get('apps/api/src/modules/ausweise'), 'apps/api');
  assert.equal(areaOf.get('tools'), 'tools'); // kein Paket: der Ordner ganz oben
  assert.deepEqual([...new Set(areaOf.values())].sort(), ['apps/api', 'apps/web', 'packages/shared', 'tools']);
  // Ohne Wissen über Pakete (Karte aus einer älteren Fassung) bleibt es beim Ordner ganz oben
  assert.equal(cm.layoutOf(paths).areaOf.get('apps/api/src/modules/ausweise'), 'apps');
});

test('Rollen: Dateien eines Bausteins werden nach ihrer Aufgabe sortiert', () => {
  const g = cm.analyzeFiles(MONO_BIG, 0, MONO_EXTRAS);
  const role = (p: string) => cm.roleOfFile(g.files.find((x) => x.path === p)!);
  assert.equal(role('apps/api/src/modules/vormerkungen/vormerkungen.controller.ts'), 'api');
  assert.equal(role('apps/api/src/modules/vormerkungen/vormerkungen.service.ts'), 'logic');
  assert.equal(role('apps/api/src/modules/ausweise/ausweise.dto.ts'), 'data');
  assert.equal(role('apps/api/src/modules/vormerkungen/vormerkungen.module.ts'), 'setup');
  assert.equal(role('apps/api/test/vormerkungen.test.ts'), 'test');
  assert.equal(role('apps/web/src/App.tsx'), 'ui');
  assert.equal(role('tools/aufraeumen.py'), 'other');
});

test('Die geordnete Karte für App und KIs: Bereiche, Beschreibungen, Rollen, Methoden', async () => {
  const { run, get } = await import('../server/db.ts');
  const now = Date.now();
  const graph = cm.analyzeFiles(MONO_BIG, 0, MONO_EXTRAS);
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team02', 'Bibliothek', 'inv0002', 1)");
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team02', 78, 'bib', 'user01', ?)", now);
  run("INSERT INTO github_repos (team_id, repo_id, full_name, default_branch, private, head_sha, tree, tree_at) VALUES ('team02', 502, 'bib/plattform', 'main', 1, 'ddd444', ?, ?)", JSON.stringify(MONO_BIG.map((f) => [f.path, f.text.length])), now);
  run("INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, at) VALUES ('team02', 502, 'ddd444', ?, 'ready', ?)", JSON.stringify(graph), now);

  const map = cm.codeMapOf('team02');
  assert.equal(map.status, 'ready');
  assert.deepEqual(map.about, { desc: 'Plattform für Bibliotheken', descFrom: 'package' });
  // Bereiche: Pakete unter ihrem Sammelordner, mit dem, was Paket-Datei und README sagen
  assert.deepEqual(map.areas, [
    { key: 'apps/api', name: 'api', group: 'apps', pkg: '@lib-app/api', desc: 'Die API der Plattform', descFrom: 'package' },
    { key: 'apps/web', name: 'web', group: 'apps', pkg: '@lib-app/web', desc: 'Die Oberfläche im Browser.', descFrom: 'readme' },
    { key: 'packages/shared', name: 'shared', group: 'packages', pkg: '@lib-app/shared' },
    { key: 'tools', name: 'tools', group: '' },
  ]);
  // Bausteine: einer je Fachordner; ohne README spricht der Kommentar der wichtigsten Datei
  const vormerkungen = map.modules.find((m) => m.key === 'apps/api/src/modules/vormerkungen')!;
  assert.deepEqual([vormerkungen.area, vormerkungen.files, vormerkungen.desc, vormerkungen.descFrom], ['apps/api', 3, 'Vormerkungen der Leser: Liste, anlegen, ansehen.', 'file']);
  assert.equal(map.modules.filter((m) => m.area === 'apps/api').length, 13);
  // „modules“ ist selbst kein Baustein (keine Datei direkt darin), sagt aber trotzdem etwas über sich
  assert.deepEqual(map.folders, { 'apps/api/src/modules': { desc: 'Ein Ordner je Fachbereich.', descFrom: 'readme' } });
  // Reine Test-Ordner sind gekennzeichnet und fehlen im Abgleich „ohne Element auf einem Board“
  assert.equal(map.modules.find((m) => m.key === 'apps/api/test')!.tests, true);
  assert.ok(!map.unmapped.includes('apps/api/test'));
  assert.ok(map.unmapped.includes('apps/api/src/modules/vormerkungen'));
  // Dateien tragen Rolle und Beschreibung
  const controller = map.files.find((x) => x.path === 'apps/api/src/modules/vormerkungen/vormerkungen.controller.ts')!;
  assert.deepEqual([controller.role, controller.doc, controller.routes], ['api', 'Nimmt Vormerkungen der Leser an.', 2]);
  const info = cm.codeFileInfo('team02', 'apps/api/src/modules/vormerkungen/vormerkungen.service.ts')!;
  assert.deepEqual([info.role, info.doc, info.module], ['logic', 'Vormerkungen: anlegen, ansehen, abschließen.', 'apps/api/src/modules/vormerkungen']);

  // Dasselbe als Text für KIs
  const all = cm.aiCodeMap('team02', {}).text;
  assert.match(all, /What it is about \(from the package description\): Plattform für Bibliotheken/);
  assert.match(all, /- apps\/api \(package @lib-app\/api\): 13 modules – Die API der Plattform/);
  assert.match(all, /- apps\/api\/src\/modules\/vormerkungen: 3 files, .* \| says about itself: Vormerkungen der Leser: Liste, anlegen, ansehen\./);
  assert.match(all, /- apps\/api\/test: 1 file, .* \| tests only/);
  const dir = cm.aiCodeMap('team02', { path: 'apps/api/src/modules/vormerkungen' }).text;
  assert.match(dir, /Module apps\/api\/src\/modules\/vormerkungen says about itself \(from the code comment\): Vormerkungen der Leser/);
  assert.match(dir, /## Endpoints – .*\n- apps\/api\/src\/modules\/vormerkungen\/vormerkungen\.controller\.ts \(.*\) → uses 1 – Nimmt Vormerkungen der Leser an\./);
  assert.match(dir, /## Logic – .*\n- apps\/api\/src\/modules\/vormerkungen\/vormerkungen\.service\.ts/);
  const file = cm.aiCodeMap('team02', { path: 'apps/api/src/modules/vormerkungen/vormerkungen.controller.ts' }).text;
  assert.match(file, /module apps\/api\/src\/modules\/vormerkungen · Endpoints · /);
  assert.match(file, /Says about itself \(comment in the code\): Nimmt Vormerkungen der Leser an\./);
  assert.match(file, /\n- VormerkungenController \(class, exported\) line 7 – Nimmt Vormerkungen der Leser an\.\n {2}- anlegen \(method\) line 12 – Legt eine neue Vormerkung an\./);
  assert.match(file, /- POST \/api\/v1\/vormerkungen \(line 11\) → anlegen – Legt eine neue Vormerkung an\./);
  assert.match(cm.aiCodeMap('team02', { path: 'apps/api/src/modules/vormerkungen/vormerkungen.service.ts' }).text, /\n {2}- pruefe \(method, internal\) line 8/);
  // Suche: Methoden mit ihrer Klasse
  assert.deepEqual(cm.searchCode('team02', 'legeAn').symbols, [{ name: 'legeAn', kind: 'method', file: 'apps/api/src/modules/vormerkungen/vormerkungen.service.ts', line: 7, parent: 'VormerkungenService' }]);
  assert.match(cm.aiCodeMap('team02', { search: 'legeAn' }).text, /- VormerkungenService\.legeAn \(method\) – apps\/api\/src\/modules\/vormerkungen\/vormerkungen\.service\.ts:7/);

  // Eine Karte aus einer älteren Fassung (ohne Beschreibungen): Sie bleibt sichtbar und wird von selbst neu eingelesen
  const { v: _v, dirs: _dirs, roots: _roots, ...old } = graph;
  run("UPDATE github_codemap SET graph = ?, at = at + 1 WHERE team_id = 'team02'", JSON.stringify(old));
  const before = cm.codeMapOf('team02');
  assert.equal(before.status, 'building');
  assert.equal(before.files.length, MONO_BIG.length);
  assert.equal(get<{ status: string }>("SELECT status FROM github_codemap WHERE team_id = 'team02'")!.status, 'building');
});

// ───────── Reihenfolgen, die Handbuch und Werkzeug-Beschreibung zusagen ─────────

test('Zugesagte Reihenfolgen: woher ein Ordner seine Beschreibung nimmt, und wie die Dateien nach Rolle sortiert sind', async () => {
  const { run } = await import('../server/db.ts');
  const now = Date.now();
  // Die Hauptdatei eines Pakets mit Kommentar ganz oben – sie liegt in src/, wie bei Paketen üblich
  const main = (dir: string) => ({ path: `pakete/${dir}/src/index.ts`, text: `// Aus der Hauptdatei (${dir}).\n\nexport const a = 1;\nexport const b = 2;\n` });
  const pkg = (dir: string, more = '') => ({ path: `pakete/${dir}/package.json`, text: `{"name":"@p/${dir}"${more}}` });
  const files = [
    // Vier Pakete, jedes mit einer Quelle weniger als das vorige: Paket-Beschreibung, README, Hauptdatei, Zeile in der README darüber
    main('alles'), main('lies'), main('kern'),
    { path: 'pakete/rest/src/hilfe.ts', text: '// Nur eine Nebendatei.\n\nexport const a = 1;\nexport const b = 2;\n' }, // keine Hauptdatei: Sie spricht nicht für den Ordner
    // Ein Paket mit einer Datei je Rolle – nach Pfad sortiert stünden sie anders da
    { path: 'pakete/rollen/x.module.ts', text: 'export class M {}\n' },
    { path: 'pakete/rollen/x.test.ts', text: "test('x', () => {});\n" },
    { path: 'pakete/rollen/hilfe.ts', text: 'export function hilf() {}\n' },
    { path: 'pakete/rollen/Ansicht.tsx', text: 'export function Ansicht() { return null; }\n' },
    { path: 'pakete/rollen/x.dto.ts', text: 'export interface D { id: string }\n' },
    { path: 'pakete/rollen/x.service.ts', text: 'export class S { tu() {} }\n' },
    { path: 'pakete/rollen/x.controller.ts', text: "import { Controller, Get } from '@nestjs/common';\n@Controller('x')\nexport class C {\n  @Get()\n  liste() {}\n}\n" },
  ];
  const extras = [
    { path: 'pakete/README.md', text: `# Pakete\n\n${['alles', 'lies', 'kern', 'rest'].map((d) => `- \`${d}/\` – Aus der README darüber (${d})`).join('\n')}\n` },
    pkg('alles', ',"description":"Aus der Paket-Datei (alles)"'),
    { path: 'pakete/alles/README.md', text: '# Alles\n\nAus der README (alles).\n' },
    pkg('lies'),
    { path: 'pakete/lies/README.md', text: '# Lies\n\nAus der README (lies).\n' },
    pkg('kern'), pkg('rest'), pkg('rollen'),
  ];
  const graph = cm.analyzeFiles(files, 0, extras);
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team03', 'Pakete', 'inv0003', 1)");
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team03', 79, 'bib', 'user01', ?)", now);
  run("INSERT INTO github_repos (team_id, repo_id, full_name, default_branch, private, head_sha, tree, tree_at) VALUES ('team03', 503, 'bib/pakete', 'main', 1, 'eee555', ?, ?)", JSON.stringify(files.map((f) => [f.path, f.text.length])), now);
  run("INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, at) VALUES ('team03', 503, 'eee555', ?, 'ready', ?)", JSON.stringify(graph), now);

  // Was ein Ordner über sich sagt: Paket-Beschreibung → README → Kommentar der wichtigsten Datei → Zeile in der README darüber.
  // Es gilt für den Bereich (das Paket) wie für den Baustein (ein kleines Paket bleibt als Ganzes ein Baustein).
  const map = cm.codeMapOf('team03');
  assert.equal(map.status, 'ready');
  const said = (list: { key: string; desc?: string; descFrom?: string }[]) =>
    Object.fromEntries(list.filter((x) => x.key !== 'pakete/rollen').map((x) => [x.key, `${x.descFrom}: ${x.desc}`]));
  const expected = {
    'pakete/alles': 'package: Aus der Paket-Datei (alles)',
    'pakete/lies': 'readme: Aus der README (lies).',
    'pakete/kern': 'file: Aus der Hauptdatei (kern).', // die Hauptdatei liegt in src/ und geht trotzdem vor der README darüber
    'pakete/rest': 'list: Aus der README darüber (rest)',
  };
  assert.deepEqual(said(map.areas), expected);
  assert.deepEqual(said(map.modules), expected);

  // Die Dateien eines Ordners stehen nach Rolle: Schnittstellen, Logik, Daten, Oberfläche, Aufbau, Weiteres, Tests
  const dir = cm.aiCodeMap('team03', { path: 'pakete/rollen' }).text;
  assert.deepEqual([...dir.matchAll(/^## (\S+) – /gm)].map((m) => m[1]), ['Endpoints', 'Logic', 'Data', 'UI', 'Setup', 'Other', 'Tests']);
  assert.deepEqual([...dir.matchAll(/^- pakete\/rollen\/(\S+) \(/gm)].map((m) => m[1]), ['x.controller.ts', 'x.service.ts', 'x.dto.ts', 'Ansicht.tsx', 'x.module.ts', 'hilfe.ts', 'x.test.ts']);
});
