// Tests für die Härtung des Code-Lesers (server/code-read.ts): `npm test`.
// Der Leser bekommt Code aus fremden Repos. Geprüft wird, dass ihn keine Datei aufhält, abstürzen lässt oder fremde Daten verändert.
// Die Eingaben sind klein; die Zeitprüfung macht aus einem Rückfall einen roten Test statt einer hängenden Suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-code-read-test-'));
const cr = await import('../server/code-read.ts');
// Den Ordner wieder wegräumen. Über github.ts öffnet der Leser die Datenbank – unter Windows erst schließen, sonst ist die Datei gesperrt.
const { db } = await import('../server/db.ts');
test.after(() => {
  db.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

type Graph = ReturnType<typeof cr.analyzeFiles>;

/** Führt fn aus und verlangt, dass es schnell geht – ohne die Härtung brauchte jede dieser Eingaben mehrere Sekunden */
function quick<T>(what: string, fn: () => T, limit = 2000): T {
  const start = performance.now();
  const out = fn();
  const took = performance.now() - start;
  assert.ok(took < limit, `${what}: ${Math.round(took)} ms, erlaubt sind ${limit} ms`);
  return out;
}
/**
 * Wie quick, aber gemessen wird die Rechenzeit des Haupt-Threads (mainCpu, siehe unten): Teilt sich der Prozess den Rechner
 * mit anderen oder räumt die Speicherbereinigung nebenher auf, reißt die Schranke nicht.
 */
function cpuQuick<T>(what: string, fn: () => T, limit: number): T {
  const start = mainCpu();
  const out = fn();
  const took = mainCpu() - start;
  assert.ok(took < limit, `${what}: ${Math.round(took)} ms Rechenzeit, erlaubt sind ${limit} ms`);
  return out;
}
/**
 * Die Rechenzeit des Haupt-Threads (ms) – dort läuft der Leser. Anders als die Uhrzeit wächst sie nicht, wenn der Rechner
 * nebenher ausgelastet ist, und anders als process.cpuUsage() zählt sie nicht mit, was die Speicherbereinigung nebenher in
 * eigenen Threads rechnet. Fehlt sie (ältere Node-Fassung), zählt die Uhr.
 */
const mainCpu = (): number => {
  if (typeof process.threadCpuUsage !== 'function') return performance.now();
  const u = process.threadCpuUsage();
  return (u.user + u.system) / 1000;
};
/** Führt fn aus und gibt das Ergebnis mit der Rechenzeit des Haupt-Threads (ms) zurück – für Vergleiche, die nicht an fremder Last hängen sollen */
function cpuTimed<T>(fn: () => T): { ms: number; out: T } {
  const start = mainCpu();
  const out = fn();
  return { ms: mainCpu() - start, out };
}
const symbols = (g: Graph, p: string) => g.files.find((f) => f.path === p)?.symbols.map((s) => `${s.kind}:${s.name}`);
const routesOf = (g: Graph, p: string) => g.files.find((f) => f.path === p)?.routes.map((r) => `${r.method} ${r.path}`);
const allPaths = (g: Graph) => g.files.flatMap((f) => f.routes.map((r) => r.path));
/** `export const f = …` mit einem Ausdruck, der `depth`-mal in sich selbst steckt */
const nest = (depth: number, wrap: (inner: string) => string) => {
  let s = 'x';
  for (let i = 0; i < depth; i++) s = wrap(s);
  return `export const f = ${s};\n`;
};
const NEST = "import { Controller, Get, Post } from '@nestjs/common';";
/** Ein Controller mit `count` Schnittstellen r0, r1, … */
const controller = (head: string[], decorator: string, count: number, arg = (i: number) => `'r${i}'`) =>
  [...head, NEST, decorator, 'export class X {', ...Array.from({ length: count }, (_, i) => `  @Get(${arg(i)}) m${i}() {}`), '}'].join('\n');

// ───────── Parser mit Zeitgrenze ─────────

// Jede Stufe verdoppelt die Arbeit des Parsers: 16 Stufen (371 Zeichen) kosten ohne Grenze Sekunden, 30 Stufen Stunden
const genericArrows = (depth: number) => nest(depth, (s) => `<T extends U>(a) => {${s}}`);
/**
 * Führt fn aus, während die Rechenzeit so viel ist wie die Uhr (der Prozess hat scheinbar die ganze Zeit gerechnet). Unter
 * fremder Last bekäme eine Datei, die über die Zeit läuft, sonst einen zweiten Versuch – Ergebnis und Dauer hingen an der Last.
 */
async function asIfBusy<T>(fn: () => T | Promise<T>): Promise<T> {
  const real = process.cpuUsage;
  process.cpuUsage = ((prev?: NodeJS.CpuUsage) => (prev ? { user: 1e12, system: 0 } : { user: 0, system: 0 })) as typeof process.cpuUsage;
  try {
    return await fn();
  } finally {
    process.cpuUsage = real;
  }
}

test('Parser: eine Datei, an der er sich festbeißt, kostet nur die Zeitgrenze und wird mit Suchmustern gelesen', async () => {
  const g = await asIfBusy(() => quick('verschachtelte generische Pfeilfunktionen (.tsx)', () => cr.analyzeFiles([{ path: 'src/a.tsx', text: genericArrows(16) }, { path: 'src/b.ts', text: 'export function b() {}\n' }], 0, [], 100)));
  assert.deepEqual(symbols(g, 'src/a.tsx'), ['const:f']); // nicht verloren: die Suchmuster finden die Konstante
  assert.deepEqual(symbols(g, 'src/b.ts'), ['function:b']);
  const h = await asIfBusy(() => quick('verschachtelte Typ-Umwandlungen (.ts)', () => cr.analyzeFiles([{ path: 'src/a.ts', text: nest(21, (s) => `<T>(${s})`) }], 0, [], 100)));
  assert.deepEqual(symbols(h, 'src/a.ts'), ['const:f']);
});

test('Parser: nach drei Zeitüberschreitungen liest ein Lauf den Rest mit Suchmustern – der nächste Lauf fängt neu an', async () => {
  const last = { path: 'src/zuletzt.ts', text: 'export class K { m() { return 1; } }\n' };
  const files = [...[0, 1, 2].map((i) => ({ path: `src/fest${i}.tsx`, text: genericArrows(15) })), last];
  const g = await asIfBusy(() => quick('drei festgefahrene Dateien', () => cr.analyzeFiles(files, 0, [], 50)));
  assert.deepEqual(g.files.map((f) => f.path), files.map((f) => f.path));
  assert.deepEqual(symbols(g, 'src/zuletzt.ts'), ['class:K']); // Suchmuster kennen keine Methoden: der Parser war nicht mehr dran
  assert.equal(g.rough, 4); // der Graph sagt es: vier Dateien sind nur mit Suchmustern gelesen (die drei festgefahrenen und die danach)
  // Das Zeitkonto gilt je Lauf: Allein gelesen kommt dieselbe Datei wieder durch den Parser
  assert.deepEqual(symbols(cr.analyzeFiles([last]), 'src/zuletzt.ts'), ['class:K', 'method:m']);
  // Der schonende Weg (so liest der Server) hat dieselbe Grenze und dasselbe Ergebnis
  const start = performance.now();
  const gently = await asIfBusy(() => cr.analyzeFilesGently(files, 0, [], 50));
  assert.ok(performance.now() - start < 2000, 'schonend gelesen');
  assert.deepEqual(gently, g);
});

test('Parser: die Zeitgrenze ist eine Sekunde, auch ohne eigene Angabe', async () => {
  assert.equal(cr.PARSE_MS, 1000);
  // 17 Stufen: ohne Grenze rechnete der Parser daran mehrere Sekunden
  const start = performance.now();
  const g = await asIfBusy(() => cr.analyzeFiles([{ path: 'src/a.tsx', text: genericArrows(17) }, { path: 'src/b.ts', text: 'export class K { m() {} }\n' }]));
  const took = performance.now() - start;
  // Die Sekunde wurde abgewartet; dass danach Schluss war, zeigt das Ergebnis (nur mit Suchmustern gelesen) – eine obere
  // Schranke auf der Uhr risse unter fremder Last
  assert.ok(took > 800, `${Math.round(took)} ms`);
  assert.deepEqual(symbols(g, 'src/a.tsx'), ['const:f']);
  assert.deepEqual(symbols(g, 'src/b.ts'), ['class:K', 'method:m']); // eine einzelne Zeitüberschreitung schaltet den Parser nicht ab
  assert.equal(g.rough, 1);
});

test('Parser: viele kleine Dateien, die weit unter der Zeitgrenze bleiben, aber für ihre Größe auffällig lange brauchen, schalten ihn ab', () => {
  const last = { path: 'src/zuletzt.ts', text: 'export class K { m() { return 1; } }\n' };
  const tough = (count: number) => [...Array.from({ length: count }, (_, i) => ({ path: `src/zaeh${i}.tsx`, text: genericArrows(8) })), last];
  // Die Zeit wird vorgegeben, damit das Ergebnis nicht vom Tempo und der Last des Rechners abhängt: Jede Datei braucht
  // (Uhr und Rechenzeit) ein Achtel der Grenze – keine Zeitüberschreitung und weit unter einem Viertel, aber ein Vielfaches
  // dessen, was ihre Größe erklärt. Nach 41 solchen Dateien ist das Zeitkonto voll.
  const limit = 1000;
  const real = { now: performance.now, cpu: process.cpuUsage };
  let clock = 0;
  performance.now = () => (clock += limit / 8); // je Versuch zweimal gefragt: ein Achtel der Grenze dazwischen
  process.cpuUsage = ((prev?: NodeJS.CpuUsage) => (prev ? { user: (limit / 8) * 1000, system: 0 } : { user: 0, system: 0 })) as typeof process.cpuUsage;
  let g: Graph;
  try {
    g = cr.analyzeFiles(tough(200), 0, [], limit);
  } finally {
    performance.now = real.now;
    process.cpuUsage = real.cpu;
  }
  assert.deepEqual(symbols(g, 'src/zaeh40.tsx'), ['function:f']); // die 41. Datei liest er noch
  assert.deepEqual(symbols(g, 'src/zaeh41.tsx'), ['const:f']);
  assert.deepEqual(symbols(g, 'src/zaeh199.tsx'), ['const:f']);
  assert.deepEqual(symbols(g, 'src/zuletzt.ts'), ['class:K']); // ohne Methode: Der Parser war abgeschaltet
  assert.equal(g.rough, 160);
  // Gegenprobe mit echter Zeit: 80 gewöhnliche Dateien stören ihn nicht
  const plain = Array.from({ length: 80 }, (_, i) => ({ path: `src/glatt${i}.ts`, text: `export function f${i}() { return ${i}; }\n` }));
  const h = cr.analyzeFiles([...plain, last], 0, [], limit);
  assert.deepEqual([symbols(h, 'src/zuletzt.ts'), h.rough], [['class:K', 'method:m'], undefined]);
});

// ───────── Konstanten in Pfaden ─────────

test('Schnittstellen: Konstanten, die einander vielfach einsetzen, blähen keinen Pfad auf', () => {
  // D → C → B → A, jede Stufe nennt die vorige 100-mal: ausgeschrieben wären das 10 Millionen Zeichen je Pfad
  const chain = controller(["const D = 'dddddddddd';", `const C = \`${'${D}'.repeat(100)}\`;`, `const B = \`${'${C}'.repeat(100)}\`;`, `const A = \`${'${B}'.repeat(100)}\`;`], '@Controller(`${A}`)', 10);
  const g = quick('Kette D→C→B→A', () => cr.analyzeFiles([{ path: 'src/x.controller.ts', text: chain }]));
  assert.equal(allPaths(g).length, 10);
  for (const p of allPaths(g)) assert.ok(p.length <= 301, `Pfad mit ${p.length} Zeichen`);
  assert.ok(allPaths(g)[0].startsWith('/dddddddddd') && allPaths(g)[0].endsWith('…'));
  assert.ok(JSON.stringify(g).length < 10_000);

  // eine Konstante, die sich selbst 30-mal nennt
  const self = controller([`const A = \`${'${A}'.repeat(30)}\`;`], "@Controller('x')", 20, () => 'A');
  const h = quick('Konstante nennt sich selbst', () => cr.analyzeFiles([{ path: 'src/x.controller.ts', text: self }]));
  assert.equal(allPaths(h).length, 20);
  for (const p of allPaths(h)) assert.ok(p.startsWith('/x/{A}{A}') && p.length <= 301, `Pfad mit ${p.length} Zeichen`);

  // ein Pfad, der schon im Dekorator aus 5000 Verweisen besteht
  const long = controller([], `@Controller(\`${'${Q}'.repeat(5000)}\`)`, 20);
  const k = quick('Dekorator mit 5000 Verweisen', () => cr.analyzeFiles([{ path: 'src/x.controller.ts', text: long }]));
  assert.equal(allPaths(k).length, 20);
  for (const p of allPaths(k)) assert.ok(p.startsWith('/{Q}{Q}') && p.length <= 301, `Pfad mit ${p.length} Zeichen`);

  // ein Enum-Wert, der kein Pfadstück sein kann, bleibt Platzhalter; der kurze daneben wird eingesetzt
  const longEnum = [`enum E { A = '${'e'.repeat(5000)}', B = 'kurz' }`, NEST, '@Controller(E.A)', 'export class K {', '  @Get(E.A) a() {}', '  @Get(E.B) b() {}', '}'].join('\n');
  assert.deepEqual(routesOf(cr.analyzeFiles([{ path: 'src/x.controller.ts', text: longEnum }]), 'src/x.controller.ts'), ['GET /{E.A}/{E.A}', 'GET /{E.A}/kurz']);
});

test('Schnittstellen: fünf Konstanten, die einander je 75-mal nennen, lassen den Leser nicht abbrechen', () => {
  // E ← D ← C ← B ← A und ein Dekorator mit 75 Verweisen auf A: 1674 Zeichen Quelltext. Werden die Zwischenergebnisse beim
  // Einsetzen nicht gekürzt, wächst der Text auf über 2 Milliarden Zeichen – der Leser bräche ab oder risse den Server mit.
  const refs = (name: string) => `\`${`\${${name}}`.repeat(75)}\``;
  const text = ["const E = 'e';", `const D = ${refs('E')};`, `const C = ${refs('D')};`, `const B = ${refs('C')};`, `const A = ${refs('B')};`, NEST, `@Controller(${refs('A')})`, 'export class X {', "  @Get('r') m() {}", '}'].join('\n');
  const g = quick('Kette E←D←C←B←A mit je 75 Verweisen', () => cr.analyzeFiles([{ path: 'src/x.controller.ts', text }]), 1000);
  assert.equal(allPaths(g).length, 1);
  // eingesetzt wird vier Stufen tief, die fünfte bleibt als Name stehen
  assert.ok(allPaths(g)[0].startsWith('/{E}{E}{E}') && allPaths(g)[0].length <= 301, `Pfad mit ${allPaths(g)[0].length} Zeichen: ${allPaths(g)[0].slice(0, 40)}`);
});

test('Schnittstellen: eine Datei löst höchstens 4000 Namen auf – der Rest bleibt als {Name} stehen', () => {
  // 4400 Konstanten in zwei Dateien; ein Controller nennt jede einmal (400 Schnittstellen mit je elf Namen)
  const names = Array.from({ length: 4400 }, (_, i) => `c${i}`);
  const consts = [0, 1].map((k) => ({ path: `src/pfade${k}.ts`, text: names.slice(k * 2200, k * 2200 + 2200).map((n) => `export const ${n} = 'a';`).join('\n') }));
  const wide = { path: 'src/w.controller.ts', text: [NEST, "@Controller('w')", 'export class W {', ...Array.from({ length: 400 }, (_, r) => `  @Get(\`${names.slice(r * 11, r * 11 + 11).map((n) => `\${${n}}`).join('')}\`) m${r}() {}`), '}'].join('\n') };
  const routes = routesOf(quick('ein Controller mit 4400 Namen', () => cr.analyzeFiles([...consts, wide])), 'src/w.controller.ts')!;
  assert.equal(routes.length, 400);
  assert.equal(routes[0], 'GET /w/aaaaaaaaaaa');
  assert.equal(routes[363], 'GET /w/aaaaaaa{c4000}{c4001}{c4002}{c4003}'); // c3993 … c4003: Nach dem 4000. Namen ist Schluss
  assert.equal(routes[399], `GET /w/${names.slice(4389).map((n) => `{${n}}`).join('')}`);
});

test('Schnittstellen: ein Enum mit tausenden Mitgliedern bringt nur die ersten rund 4000 Werte mit – spätere bleiben als {Name} stehen', () => {
  const members = { path: 'src/e.ts', text: `export enum E {\n${Array.from({ length: 4100 }, (_, i) => `  k${i} = 'w${i}',`).join('\n')}\n}\n` };
  const user = { path: 'src/e.controller.ts', text: ["import { E } from './e';", NEST, "@Controller('c')", 'export class X {', '  @Get(E.k10) a() {}', '  @Get(E.k3999) b() {}', '  @Get(E.k4099) c() {}', '}'].join('\n') };
  const g = quick('ein Enum mit 4100 Mitgliedern', () => cr.analyzeFiles([members, user]));
  assert.deepEqual(routesOf(g, 'src/e.controller.ts'), ['GET /c/w10', 'GET /c/w3999', 'GET /c/{E.k4099}']);
});

test('Schnittstellen: ein überlanger @Controller-Pfad wird gleich beim Lesen gekürzt – nicht jede Schnittstelle trägt ihn im Speicher mit', () => {
  // Sechs Dateien, je ein @Controller-Pfad aus 280.000 Zeichen und 400 Schnittstellen. Ungekürzt hinge der lange Pfad an jeder
  // Schnittstelle, bis alle Dateien gelesen sind: 112 MB je Datei – 30 solche Dateien (8 MB Quelltext) belegten über 3 GB.
  // Verglichen wird mit denselben Dateien, in denen der lange Text in einer gewöhnlichen Konstante steht (Rechenzeit, nicht Uhrzeit).
  const long = 'c'.repeat(280000);
  const six = (ctrlPath: string, before: string) =>
    Array.from({ length: 6 }, (_, k) => ({ path: `src/a${k}.controller.ts`, text: [NEST, before, `@Controller('${ctrlPath}')`, 'export class A {', ...Array.from({ length: 400 }, (_, i) => `  @Get('g${i}') m${i}() {}`), '}'].join('\n') }));
  const timed = (files: { path: string; text: string }[]) => {
    const { ms, out: g } = cpuTimed(() => cr.analyzeFiles(files));
    return { ms, g };
  };
  const plain = six('c', `const lang = '${long}';`);
  const wide = six(long, '');
  const control = Math.min(timed(plain).ms, timed(plain).ms);
  const heap = process.memoryUsage().heapUsed;
  const first = timed(wide);
  const grown = (process.memoryUsage().heapUsed - heap) / 1e6;
  const ms = Math.min(first.ms, timed(wide).ms);
  assert.ok(ms < 4 * control + 100, `${Math.round(ms)} ms mit dem langen Pfad am Controller, ${Math.round(control)} ms mit demselben Text in einer Konstante`);
  assert.ok(grown < 300, `der Lauf hat ${Math.round(grown)} MB im Speicher hinterlassen`);
  assert.equal(allPaths(first.g).length, 2400);
  assert.ok(allPaths(first.g).every((p) => p.startsWith('/cccc') && p.length <= 301), allPaths(first.g)[0].slice(0, 20));
});

test('Schnittstellen: ein Lauf löst höchstens 100.000 Namen auf – was danach kommt, bleibt als {Name} stehen', () => {
  // 4000 Konstanten; 26 Controller nennen jede einmal (mehr als 4000 Namen löst eine Datei ohnehin nicht auf): zusammen 104.000
  const names = Array.from({ length: 4000 }, (_, i) => `c${i}`);
  const consts = { path: 'src/pfade.ts', text: names.map((n) => `export const ${n} = 'a';`).join('\n') };
  const big = (k: number) => ({
    path: `src/k${String(k).padStart(2, '0')}.controller.ts`,
    text: [NEST, `@Controller('k${k}')`, 'export class K {', ...Array.from({ length: 400 }, (_, r) => `  @Get(\`${names.slice(r * 10, r * 10 + 10).map((n) => `\${${n}}`).join('')}\`) m${r}() {}`), '}'].join('\n'),
  });
  const last = { path: 'src/z.controller.ts', text: `${NEST}\n@Controller('z')\nexport class Z { @Get(c0) a() {} }\n` };
  const g = cpuQuick('26 Controller mit je 4000 Namen', () => cr.analyzeFiles([consts, ...Array.from({ length: 26 }, (_, k) => big(k)), last]), 5000);
  assert.deepEqual(routesOf(g, 'src/k00.controller.ts')!.slice(0, 1), ['GET /k0/aaaaaaaaaa']);
  assert.deepEqual(routesOf(g, 'src/k24.controller.ts')!.slice(-1), ['GET /k24/aaaaaaaaaa']); // 25 × 4000 = 100.000: bis hierhin reicht es
  assert.deepEqual(routesOf(g, 'src/k25.controller.ts')!.slice(0, 1), ['GET /k25/{c0}{c1}{c2}{c3}{c4}{c5}{c6}{c7}{c8}{c9}']);
  assert.deepEqual(routesOf(g, 'src/z.controller.ts'), ['GET /z/{c0}']);
});

test('Schnittstellen: ein Lauf merkt sich höchstens 200.000 Konstanten – was danach kommt, bleibt als {Name} stehen', () => {
  // 51 Dateien mit je 4001 Konstanten (mehr merkt sich eine Datei nicht): Die ersten 50 füllen das Konto
  const file = (k: number) => ({ path: `src/c${String(k).padStart(2, '0')}.ts`, text: `export const O${k} = {a0:'w${k}',${Array.from({ length: 4000 }, (_, i) => `a${i + 1}:''`).join(',')}};` });
  // Auch die eigenen Konstanten einer Datei danach merkt sich der Lauf nicht (Schutz des Speichers): EIGEN bleibt als {EIGEN} stehen
  const last = { path: 'src/z.controller.ts', text: `${NEST}\nconst EIGEN = 'eigen';\n@Controller('z')\nexport class Z { @Get(O0.a0) a() {} @Get(O49.a0) b() {} @Get(O50.a0) c() {} @Get(EIGEN) d() {} }\n` };
  const g = cpuQuick('51 Dateien mit je 4001 Konstanten', () => cr.analyzeFiles([...Array.from({ length: 51 }, (_, k) => file(k)), last]), 5000);
  assert.deepEqual(routesOf(g, 'src/z.controller.ts'), ['GET /z/w0', 'GET /z/w49', 'GET /z/{O50.a0}', 'GET /z/{EIGEN}']);
  // Gegenprobe: ohne die vielen Konstanten davor setzt die Datei ihren eigenen Namen ein
  assert.deepEqual(routesOf(cr.analyzeFiles([last]), 'src/z.controller.ts')!.at(-1), 'GET /z/eigen');
});

test('Namen: überlange Namen von Klassen, Methoden und Funktionen werden gekürzt – überall, wo sie im Graphen stehen', () => {
  const long = 'n'.repeat(5000);
  // Der Name der Methode steht an jeder ihrer Schnittstellen, der Name der Klasse an jeder Methode: ungekürzt wüchse der Graph auf das Hundertfache des Quelltexts
  const text = [NEST, "@Controller('k')", `export class K${long} {`, `  ${"@Get('r') ".repeat(50)}`, `  m${long}() {}`, '  kurz() {}', '}', `function f${long}() {}`, `const c${long} = 1;`, `export { c${long}, f${long} };`].join('\n');
  const g = cr.analyzeFiles([
    { path: 'src/k.controller.ts', text },
    { path: 'a.py', text: `def p${long}():\n    pass\nclass Q${long}:\n    pass\n` },
    { path: 'a.go', text: `func G${long}() {}\n` },
    { path: 'src/a.vue', text: `export function v${long}() {}\n` },
  ]);
  const k = g.files.find((f) => f.path === 'src/k.controller.ts')!;
  assert.deepEqual(k.symbols.map((s) => `${s.kind}:${s.name.length}:${(s.parent ?? '').length}`), ['class:121:0', 'method:121:121', 'method:4:121', 'function:121:0', 'const:121:0']);
  assert.deepEqual([k.routes.length, new Set(k.routes.map((r) => r.name)).size, k.routes[0].name!.length], [50, 1, 121]);
  assert.ok(k.symbols[0].name.startsWith('Knnn') && k.symbols[0].name.endsWith('n…'));
  assert.deepEqual(k.symbols.slice(3).map((s) => s.exported), [true, true]); // „export { c…, f… }“ findet die gekürzten Namen wieder
  assert.deepEqual(symbols(g, 'a.py')!.map((s) => s.length), ['function:'.length + 121, 'class:'.length + 121]);
  for (const f of g.files) for (const s of f.symbols) assert.ok(s.name.length <= 121 && (s.parent ?? '').length <= 121, `${f.path}: ${s.name.length}`);
  assert.ok(JSON.stringify(g).length < 15_000, `Graph mit ${JSON.stringify(g).length} Zeichen aus ${text.length} Zeichen Quelltext`);
  // gewöhnliche Namen bleiben, wie sie sind
  assert.deepEqual(symbols(cr.analyzeFiles([{ path: 'src/a.ts', text: `export class ${'A'.repeat(120)} { ${'m'.repeat(120)}() {} }\n` }]), 'src/a.ts'), [`class:${'A'.repeat(120)}`, `method:${'m'.repeat(120)}`]);
});

test('Importe: lange Lücken hinter „import“ halten nicht auf, gefunden wird dasselbe wie mit dem bisherigen Suchmuster', () => {
  // „import“ und 100 Leerzeichen, wiederholt: Das bisherige Muster lief von jedem „import“ bis ans Dateiende (Länge zum Quadrat) –
  // 60.000 Zeichen kosteten 2 Sekunden, 300.000 zwei Minuten. Es stand außerhalb der Zeitgrenze des Parsers.
  const gaps = `\nimport${' '.repeat(100)}`.repeat(560);
  assert.deepEqual(quick('560-mal „import“ mit langer Lücke', () => cr.importSpecs(gaps), 500), []);
  const g = quick('dieselbe Datei als .ts und als .vue', () => cr.analyzeFiles([{ path: 'src/a.ts', text: gaps }, { path: 'src/b.vue', text: gaps }]), 1000);
  assert.deepEqual(g.files.map((f) => f.imports.length + f.packages.length), [0, 0]);
  assert.deepEqual(quick('30.000-mal „import“ ohne Ziel', () => cr.importSpecs('\nimport'.repeat(30_000)), 500), []);

  // Was als Import zählt, ist unverändert – auch über mehrere Zeilen, mit „type“, mit Text dazwischen
  const usual = "import {\n  a,\n  b,\n} from './ab';\nexport * from \"./c\";\nimport type { T } from './t';\nimport './side';\nexport { x } from './x'; import d from './d';\nimport type './nur-typ';\n  export   type   { U }   from\n'./u';\nconst s = `\nimport x from './im-text'`;\nexport const y = 1;\nimport z from './z'";
  assert.deepEqual(cr.importSpecs(usual), ['./ab', './c', './t', './side', './x', './d', './nur-typ', './u', './im-text', './z']);
  const before = /(?:^|[\n;])[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"\n]+)['"]/g;
  const old = (text: string) => [...text.matchAll(before)].map((m) => m[1]);
  const tricky = [
    usual, "import a from './a'", "import a from'./a'", "import a from './a\n'", "import type from './t'", "import typex './t'", "import type\n'./t'", "export const a = 'from'; import './b'",
    "import { a } from `./a`; import './b'", "import a, { b } fromx './a'", "import a xfrom './a'", "\texport * from './a';export * from './b'", "import\u00a0a\u00a0from\u00a0'./a'", "import a from\r\n'./a'",
    "import 'a' import 'b'", "import ''", "import from 'x'", "import type type from './t'", "  import './a';\n;import \"./b\"", "export default 'x'", "import a from './a' from './b'", "x import './a'",
    // U+2028 und U+2029 zählen für die Suchmuster als Leerraum, aber nicht als Zeilenende – je ein fester Fall
    "import\u2028a from './a'\u2028import './b'", "import a from\u2029'./a'\u2029import './b'",
  ];
  for (const text of tricky) assert.deepEqual(cr.importSpecs(text), old(text), JSON.stringify(text));
  // … und auf 20.000 zufällig zusammengesetzten Texten aus den Bausteinen, auf die es ankommt (fester Startwert)
  const parts = ['import', 'export', ' ', ' ', '\n', ';', "'", '"', '`', 'from', 'type', 'x', '{', '}', '\t', '*', ',', './a', '\u00a0', '\r\n', 'fromx', 'xfrom', ' from ', "'./b'", ' type ', '\u2028', 'import ', "\nimport '", '  '];
  let seed = 12345;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let i = 0; i < 20_000; i++) {
    let text = '';
    for (let k = 1 + rnd(14); k > 0; k--) text += parts[rnd(parts.length)];
    assert.deepEqual(cr.importSpecs(text), old(text), JSON.stringify(text));
  }
});

test('Schnittstellen: ein Kreis aus Konstanten kostet nichts, gewöhnliche Pfade bleiben, wie sie waren', () => {
  const circle = controller(['const X = `a/${Y}`;', 'const Y = `b/${X}`;'], '@Controller(X)', 400, () => 'Y');
  const g = quick('Kreis X→Y→X mit 400 Schnittstellen', () => cr.analyzeFiles([{ path: 'src/x.controller.ts', text: circle }]), 1000);
  assert.equal(allPaths(g).length, 400);
  for (const p of allPaths(g)) assert.equal(p, '/a/b/a/b/{X}/b/a/b/a/{Y}');

  const h = cr.analyzeFiles([
    { path: 'src/main.ts', text: "import { NestFactory } from '@nestjs/core';\nasync function start() {\n  const app = await NestFactory.create(AppModule);\n  app.setGlobalPrefix('api/v1');\n}\n" },
    { path: 'src/pfade.ts', text: "export const BASIS = 'vormerkungen';\nexport enum Teil { Eins = 'eins' }\n" },
    { path: 'src/m.controller.ts', text: `${NEST}\nimport { BASIS, Teil } from './pfade';\n@Controller(BASIS)\nexport class M {\n  @Get(':id') one() {}\n  @Post(\`\${Teil.Eins}/neu\`) neu() {}\n  @Get(UNBEKANNT) u() {}\n}\n` },
  ]);
  assert.deepEqual(routesOf(h, 'src/m.controller.ts'), ['GET /api/v1/vormerkungen/:id', 'POST /api/v1/vormerkungen/eins/neu', 'GET /api/v1/vormerkungen/{UNBEKANNT}']);
});

// ───────── Suchmuster für Kommentare, README und Paket-Dateien ─────────

test('Kommentare: lange Linien, offene {@link, <see und Sternketten halten nicht auf', () => {
  assert.equal(quick('Linie aus 3000 Zeichen', () => cr.cleanDoc(`${'='.repeat(3000)} Abschnitt`)).length, 280);
  assert.ok(quick('30.000 offene {@link', () => cr.cleanDoc('{@link a '.repeat(30000))).length <= 280);
  const go = (comment: string) => cr.analyzeFiles([{ path: 'a.go', text: `${comment}\nfunc A() {}\n` }]);
  assert.deepEqual(symbols(quick('Go: Kommentarzeile aus 2500 Bindestrichen', () => go(`// ${'-'.repeat(2500)} x`)), 'a.go'), ['function:A']);
  assert.deepEqual(symbols(quick('Go: 30.000 offene <see', () => go(`// ${'<see '.repeat(30000)}`)), 'a.go'), ['function:A']);
  assert.deepEqual(symbols(quick('Go: 60.000 Sterne im Kommentar', () => go(`/*\n${'*'.repeat(60000)} x\n*/`)), 'a.go'), ['function:A']);
  const ts = quick('TypeScript: Kommentar aus 30.000 offenen {@link', () => cr.analyzeFiles([{ path: 'src/b.ts', text: `/** ${'{@link a '.repeat(30000)} */\nexport const b = 1;\n` }]));
  assert.deepEqual(symbols(ts, 'src/b.ts'), ['const:b']);
  // 12.000 Kommentare hinter 250.000 Leerzeichen auf einer Zeile: „steht der Kommentar auf eigener Zeile?“ darf nicht jedes Mal die ganze Zeile ablaufen
  assert.equal(quick('viele Kommentare auf einer langen Zeile', () => cr.analyzeFiles([{ path: 'src/a.ts', text: `${' '.repeat(250000)}${'/**/'.repeat(12000)}` }])).files.length, 1);
});

test('Kommentare: zehntausende Kommentarzeilen direkt über einer Deklaration kosten kaum mehr als dieselben Zeilen mit einer Leerzeile dazwischen', () => {
  // Gesammelt wird von der Deklaration aus nach oben. Wer dabei jede Zeile vorn in die Liste einfügt, verschiebt jedes Mal alle
  // bisherigen: Eine Datei aus 95.000 Kommentarzeilen kostete so eine knappe Sekunde statt 30 ms. Verglichen wird mit derselben
  // Datei, in der eine Leerzeile den Kommentar von der Deklaration trennt (dann wird nichts gesammelt) – so hängt die Prüfung
  // nicht am Tempo des Rechners. Gemessen wird die Rechenzeit: Sie wächst nicht, wenn der Rechner nebenher ausgelastet ist.
  const read = (file: { path: string; text: string }) => {
    let ms = Infinity;
    let doc: string | undefined;
    for (let i = 0; i < 3; i++) {
      const run = cpuTimed(() => cr.analyzeFiles([file]));
      ms = Math.min(ms, run.ms);
      doc = run.out.files[0].symbols[0]?.doc;
    }
    return { ms, doc };
  };
  const kinds: [string, (gap: string) => { path: string; text: string }][] = [
    ['Python', (gap) => ({ path: 'src/a.py', text: `${'#a\n'.repeat(95000)}${gap}def f():\n    pass\n` })],
    ['Go', (gap) => ({ path: 'src/b.go', text: `package b\n${'//a\n'.repeat(70000)}${gap}func F() {}\n` })],
    ['TypeScript', (gap) => ({ path: 'src/c.ts', text: `${'//a\n'.repeat(70000)}${gap}export function f() {}\n` })],
  ];
  for (const [kind, make] of kinds) {
    const apart = read(make('\n'));
    const close = read(make(''));
    assert.ok(close.ms < 4 * apart.ms + 100, `${kind}: ${Math.round(close.ms)} ms mit dem Kommentar direkt darüber, ${Math.round(apart.ms)} ms mit Leerzeile`);
    assert.equal(apart.doc, undefined, kind);
    assert.ok(close.doc?.startsWith('a a a a') && close.doc.length <= 280, `${kind}: ${close.doc?.slice(0, 20)}`);
  }
});

test('Sprachen ohne Parser: C#-Zeilen mit langen Lücken, Sternketten und offene <see vor jeder Deklaration halten nicht auf', () => {
  // Für diese Sprachen gibt es keine Zeitgrenze – also darf kein Suchmuster an einer Zeile oder einem Kommentar lange rechnen
  const gap = quick('C#: 750 Zeilen „public“ + 392 Leerzeichen', () => cr.analyzeFiles([{ path: 'src/A.cs', text: `public${' '.repeat(392)}a\n`.repeat(750) }]));
  assert.deepEqual(symbols(gap, 'src/A.cs'), []);
  const words = quick('C#: 750 Zeilen „public a a a …“', () => cr.analyzeFiles([{ path: 'src/B.cs', text: `public ${'a '.repeat(196)}\n`.repeat(750) }]));
  assert.deepEqual(symbols(words, 'src/B.cs'), []);
  // gewöhnliches C# liest sich wie zuvor – auch mit mehreren Leerzeichen und Tabs zwischen den Wörtern
  const usual = cr.analyzeFiles([{ path: 'Haus.cs', text: 'namespace X {\n  public   sealed class Haus {\n    /// <summary>Liest <see cref="Datei"/> ein.</summary>\n    public   static  async\tTask<List<string>>   Lies ( int a ) {}\n    private Dictionary<string, int> Zaehle() {}\n    internal void   Leer() {}\n  }\n}\n' }]);
  assert.deepEqual(usual.files[0].symbols.map((s) => `${s.kind}:${s.name}:${s.exported}:${s.doc ?? '–'}`), ['class:Haus:true:–', 'function:Lies:true:Liest ein.', 'function:Zaehle:false:–', 'function:Leer:false:–']);

  // Kommentar aus 4000 Sternen bzw. 800 offenen <see über jeder von 70 Deklarationen, in je drei Dateien
  const three = (ext: string, unit: string) => [0, 1, 2].map((i) => ({ path: `src/s${i}.${ext}`, text: unit.repeat(70) }));
  const stars = cpuQuick('Go: 210 Kommentare aus je 4000 Sternen', () => cr.analyzeFiles(three('go', `/* ${'*'.repeat(3990)} x */\nfunc A() {}\n`)), 700);
  assert.deepEqual(stars.files.map((f) => f.symbols.length), [70, 70, 70]);
  const see = quick('C#: 210 Kommentare aus je 800 offenen <see', () => cr.analyzeFiles(three('cs', `/// ${'<see '.repeat(798)}\npublic class A {}\n`)), 500);
  assert.deepEqual(see.files.map((f) => f.symbols.length), [70, 70, 70]);
  // … und ein gewöhnlicher Block-Kommentar endet weiter an seinen Sternen
  const go = cr.analyzeFiles([{ path: 'a.go', text: '/* A startet. **/\nfunc A() {}\n\n/**\n * B hält an.\n ***/  \nfunc B() {}\n\n/* C */ // dahinter\nfunc C() {}\n' }]);
  assert.deepEqual(go.files[0].symbols.map((s) => `${s.name}: ${s.doc ?? '–'}`), ['A: A startet.', 'B: B hält an.', 'C: –']);
});

test('Tabellen: offene Klammern und tausende Modelle halten nicht auf – je Datei und je Lauf gibt es eine Obergrenze', () => {
  // Prisma: „model a{“ ohne schließende Klammer, 30.000-mal – das bisherige Muster lief jedes Mal bis ans Dateiende
  assert.deepEqual(quick('Prisma: 30.000 offene Modelle', () => cr.tablesIn('db/schema.prisma', 'model a{\n'.repeat(30_000)), 1000), []);
  // 20.000 Modelle in einer Datei: höchstens 500 je Datei, mit richtiger Zeile
  const many = quick('Prisma: 20.000 Modelle', () => cr.tablesIn('db/schema.prisma', Array.from({ length: 20_000 }, (_, i) => `model m${i}{}`).join('\n')), 1000);
  assert.deepEqual([many.length, many[0].name, many[499].name, many[499].line], [500, 'm0', 'm499', 500]);
  // fünf solche Dateien: höchstens 2000 je Lauf (ohne Grenze glich jede Tabelle sich mit allen bisherigen ab)
  const files = Array.from({ length: 5 }, (_, k) => ({ path: `db/s${k}.prisma`, text: Array.from({ length: 18_000 }, (_, i) => `model m${k}x${i}{}`).join('\n') }));
  const g = quick('Prisma: 5 Dateien mit je 18.000 Modellen', () => cr.analyzeFiles(files), 1500);
  assert.deepEqual([g.tables.length, g.tables[1999].name], [2000, 'm3x499']);
  // die Grenze je Lauf gilt auch mitten in einer Datei: fünf Dateien mit je 450 Modellen
  const part = cr.analyzeFiles(Array.from({ length: 5 }, (_, k) => ({ path: `db/s${k}.prisma`, text: Array.from({ length: 450 }, (_, i) => `model m${k}x${i}{}`).join('\n') })));
  assert.deepEqual([part.tables.length, part.tables[1999].name], [2000, 'm4x199']);
  // CREATE TABLE ohne schließende Klammer, 18.000-mal (in SQL und als Text im Code)
  const sql = 'CREATE TABLE x ('.repeat(18_000);
  quick('18.000 offene CREATE TABLE', () => cr.analyzeFiles([{ path: 'db/a.sql', text: sql }, { path: 'src/a.ts', text: sql }]), 1000);

  // gewöhnliche Schemata lesen sich wie zuvor
  const prisma = cr.tablesIn('db/schema.prisma', '// Kopf\nmodel User {\n  id Int @id\n  name String\n  posts Post[]\n  @@index([name])\n}\n\nmodel Post {\n  id Int @id\n  authorId Int?\n}\n\nmodel Offen {\n  id Int\n');
  assert.deepEqual(prisma.map((t) => [t.name, t.line, t.columns.map((c) => `${c.name} ${c.type}`)]), [['User', 2, ['id Int', 'name String', 'posts Post[]']], ['Post', 9, ['id Int', 'authorId Int?']]]);
  const tables = cr.tablesIn('db/a.sql', 'CREATE TABLE users (\n  id INTEGER PRIMARY KEY,\n  name TEXT\n);\n\n\nCREATE TABLE IF NOT EXISTS posts (\n  id INTEGER PRIMARY KEY,\n  user_id INTEGER REFERENCES users(id),\n  FOREIGN KEY (user_id) REFERENCES users (id)\n);\n');
  assert.deepEqual(tables.map((t) => [t.name, t.line, t.columns.map((c) => c.name), t.refs]), [['users', 1, ['id', 'name'], []], ['posts', 7, ['id', 'user_id'], ['users']]]);
});

test('Kommentare: gewöhnliche Banner, Linien und Verweise lesen sich wie zuvor', () => {
  assert.equal(cr.cleanDoc('─── Titel ───\nLiest die Datei.'), 'Liest die Datei.');
  assert.equal(cr.cleanDoc('=== Abschnitt ===\n-----\nZweite Zeile.'), 'Zweite Zeile.');
  assert.equal(cr.cleanDoc('*** x ***'), '');
  assert.equal(cr.cleanDoc('--- nur vorn\nText'), '--- nur vorn Text'); // kein Banner: hinten fehlt die Linie
  assert.equal(cr.cleanDoc('Siehe {@link Foo} und {@link Bar|den Balken}.'), 'Siehe Foo und Bar.');
  const g = cr.analyzeFiles([
    { path: 'src/a.ts', text: '// ─── Hilfen ───\n// Rechnet die Punkte eines Teams zusammen.\n\n/**\n * Zählt die Punkte.\n * ------\n * Siehe {@link Team}.\n */\nexport function count() {}\n\n// === Abschnitt ===\n// Hilft beim Runden.\nexport const round = (n: number) => n;\n' },
    { path: 'src/b.ts', text: '/* eins */ /* zwei */ export const a = 1;\n  /** Eigene Zeile. */\nexport const b = 2;\n' },
    { path: 'a.go', text: '// ---- Start ----\n// A startet den Server.\nfunc A() {}\n\n/*\n * B hält ihn an.\n */\nfunc B() {}\n' },
    { path: 'A.cs', text: 'public class A {\n  /// <summary>Liest <see cref="Datei"/> ein.</summary>\n  public void Lies() {}\n}\n' },
  ]);
  const docs = (p: string) => g.files.find((f) => f.path === p)!.symbols.map((s) => `${s.name}: ${s.doc ?? '–'}`);
  assert.equal(g.files.find((f) => f.path === 'src/a.ts')!.doc, 'Rechnet die Punkte eines Teams zusammen.');
  assert.deepEqual(docs('src/a.ts'), ['count: Zählt die Punkte. Siehe Team.', 'round: Hilft beim Runden.']);
  assert.deepEqual(docs('src/b.ts'), ['a: –', 'b: Eigene Zeile.']); // ein Kommentar vor Code auf derselben Zeile beschreibt nichts
  assert.deepEqual(docs('a.go'), ['A: A startet den Server.', 'B: B hält ihn an.']);
  assert.deepEqual(docs('A.cs'), ['A: –', 'Lies: Liest ein.']);
});

test('README und Paket-Dateien: entartete Zeilen halten nicht auf, gewöhnliche lesen sich wie zuvor', () => {
  const dirs = Array.from({ length: 6 }, (_, i) => `d${i}`);
  const code = (dir: string) => ({ path: `${dir}/a.ts`, text: 'export const a = 1;\n' });
  quick('sechs README aus je 40.000 eckigen Klammern', () => cr.analyzeFiles(dirs.map(code), 0, dirs.map((d) => ({ path: `${d}/README.md`, text: '['.repeat(40000) }))));
  assert.equal(quick('Listenpunkt mit 3000 Leerzeichen', () => cr.readReadme(`# T\n\n- ${' '.repeat(3000)}x`)).children.size, 0);
  const g = quick('pubspec.yaml: Beschreibung mit 40.000 Leerzeichen', () => cr.analyzeFiles([code('app')], 0, [{ path: 'app/pubspec.yaml', text: `name: app\ndescription: a${' '.repeat(40000)}b c\n` }]));
  assert.equal(g.dirs?.app?.pkg, 'app');
  // offene „<!--“ ohne Ende: Die Suche nach HTML-Kommentaren darf nicht von jedem aus bis ans Textende laufen (60 solche README kosteten sonst über sechs Sekunden)
  const open = quick('60 README mit je 10.000 offenen <!--', () => Array.from({ length: 60 }, (_, i) => cr.readReadme(`# T\n\nText ${i}.\n\n${'<!--'.repeat(9990)}`).desc));
  assert.equal(open[59], 'Text 59.');
  assert.equal(cr.readReadme('# T\n\n<!-- weg -->Das bleibt <!-- offen.\n').desc, 'Das bleibt <!-- offen.');

  const readme = cr.readReadme('<!-- Kopf -->\n# Projekt\n\n<!-- mehr\nzeilig -->\nDas ist die Beschreibung.\n\n## Aufbau\n\n- auth/ – Anmeldung\n* `web` - Oberfläche\n- api -> Server\n- **docs**: Handbuch\n');
  assert.equal(readme.desc, 'Das ist die Beschreibung.');
  assert.deepEqual([...readme.children], [['auth', 'Anmeldung'], ['web', 'Oberfläche'], ['api', 'Server'], ['docs', 'Handbuch']]);
  assert.deepEqual(cr.analyzeFiles([code('app')], 0, [{ path: 'app/pubspec.yaml', text: 'name: app\ndescription: "Eine kleine App"\nversion: 1.0.0\n' }]).dirs, { app: { pkg: 'app', pd: 'Eine kleine App' } });
});

test('README: Link-Definitionen und unterstrichene Überschriften sind keine Beschreibung', () => {
  // der Anfang der README, die jedes neue NestJS-Projekt mitbringt
  const nestStarter = '<p align="center">\n  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>\n</p>\n\n[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master\n[circleci-url]: https://circleci.com/gh/nestjs/nest\n\n  <p align="center">A progressive framework.</p>\n\n## Description\n\n[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.\n';
  assert.equal(cr.readReadme(nestStarter).desc, 'Nest framework TypeScript starter repository.');
  assert.equal(cr.readReadme('# Titel\n\n[npm]: https://www.npmjs.com/package/x\n[ci]: https://ci.example.com/x "CI"\n\nDer eigentliche Absatz.\n').desc, 'Der eigentliche Absatz.');
  assert.equal(cr.readReadme('Mein Projekt\n============\n\nDas Projekt verwaltet Bücher.\n').desc, 'Das Projekt verwaltet Bücher.');
  assert.equal(cr.readReadme('Mein Projekt\n------------\n\nDas Projekt verwaltet Bücher.\n').desc, 'Das Projekt verwaltet Bücher.');
  assert.equal(cr.readReadme('=======\nProjekt\n=======\n\nDas Projekt verwaltet Bücher.\n').desc, 'Das Projekt verwaltet Bücher.');
  // unverändert: Ein Absatz aus mehreren Zeilen ist keine Überschrift, eine Klammer ohne Doppelpunkt keine Link-Definition
  assert.equal(cr.readReadme('# T\n\nErste Zeile\nzweite Zeile.\n---\nDanach.\n').desc, 'Erste Zeile zweite Zeile.');
  assert.equal(cr.readReadme('# T\n\n[x] erledigt: die Liste\n').desc, '[x] erledigt: die Liste');
  assert.equal(cr.readReadme('# Projekt\n\nDas ist die [Beschreibung][doku].\n\n[doku]: https://example.com/doku\n').desc, 'Das ist die [Beschreibung][doku].');
});

test('README: Nur echte Link-Definitionen fallen weg – „[Hinweis]: …“ mit Fließtext dahinter bleibt Beschreibung', () => {
  assert.equal(cr.readReadme('# T\n\n[Hinweis]: Dieses Paket wird nicht mehr gepflegt,\nbitte auf v2 umsteigen.\n').desc, '[Hinweis]: Dieses Paket wird nicht mehr gepflegt, bitte auf v2 umsteigen.');
  assert.equal(cr.readReadme('# T\n\n[WIP]: Diese Bibliothek ist noch nicht fertig.\n\nSie liest JSON.\n').desc, '[WIP]: Diese Bibliothek ist noch nicht fertig.');
  // Link-Definition: ein Ziel ohne Leerzeichen (auch in spitzen Klammern, auch ohne Leerzeichen nach dem Doppelpunkt), dahinter höchstens ein Titel
  const defs = ['[npm-url]:https://npmjs.org/package/x', '[ci]: <https://ci.example.com/a b> (CI läuft)', "[doku]: https://example.com/doku 'Die Doku'", '[leer]:', '[^1]: Eine Fußnote mit mehreren Wörtern.'];
  for (const def of defs) assert.equal(cr.readReadme(`# T\n\n${def}\n\nDer eigentliche Absatz.\n`).desc, 'Der eigentliche Absatz.', def);
  assert.equal(quick('Link-Definition mit 5000 Leerzeichen', () => cr.readReadme(`# T\n\n[a]:${' '.repeat(5000)}x y\n\nDanach.\n`)).desc, '[a]: x y');
});

test('README: Ein langer Absatz wird nicht mitten in einem Link gekappt – kein rohes Markdown als Beschreibung', () => {
  // 30 Bild-Links (2100 Zeichen) ohne Leerzeile vor dem eigentlichen Text: Der Text dahinter ist die Beschreibung
  const badges = Array.from({ length: 30 }, (_, i) => `[<img src="https://example.com/sponsor/${i}/logo-mit-langem-namen.png" width="80">](https://example.com/s/${i})`).join('\n');
  assert.equal(cr.readReadme(`# T\n\n${badges}\nUnd hier steht der eigentliche Text der Beschreibung.\n`).desc, 'Und hier steht der eigentliche Text der Beschreibung.');
  // ein Absatz aus zwölf langen Links (2500 Zeichen roh): bereinigt passt er ganz in die Beschreibung
  const links = `${Array.from({ length: 12 }, (_, i) => `Siehe [Teil ${i}](https://example.com/${'pfad/'.repeat(38)}${i})`).join(' und ')}.`;
  assert.equal(cr.readReadme(`# T\n\n${links}\n`).desc, `${Array.from({ length: 12 }, (_, i) => `Siehe Teil ${i}`).join(' und ')}.`);
  // dasselbe in einer Tabellenzelle und einem Listenpunkt über einen Ordner
  const long = `${'[x](https://example.com/sehr/langer/pfad) '.repeat(60)}Der Server.`;
  const children = cr.readReadme(`# T\n\nText.\n\n- api – ${long}\n\n| Ordner | Wozu |\n|---|---|\n| web | ${long} |\n`).children;
  for (const key of ['api', 'web']) assert.doesNotMatch(children.get(key) ?? '(fehlt)', /\]\(|https:|\(fehlt\)/, key);
  // entartete Absätze kosten weiter nichts
  for (const unit of ['[', '[a](', '<a ', '![', '[a](b) [', '<!-- ']) {
    const desc = quick(`README: 40.000-mal ${unit}`, () => cr.readReadme(`# T\n\n${unit.repeat(40_000)}\n`)).desc;
    assert.ok(desc.length <= 301, `${unit}: ${desc.length} Zeichen`);
  }
});

// ───────── Namen aus Object.prototype ─────────

test('Ordner namens __proto__ und constructor: nichts landet in Object.prototype, beide behalten ihre Beschreibung', async () => {
  const keys = ['pd', 'rd', 'pkg', 'ld'];
  const anyone = () => ({}) as Record<string, unknown>;
  const files = [{ path: '__proto__/x.ts', text: 'export const x = 1;\n' }, { path: 'constructor/y.ts', text: 'export const y = 1;\n' }, { path: 'lib/z.ts', text: 'export const z = 1;\n' }];
  const extras = [
    { path: '__proto__/package.json', text: '{"name":"proto-paket","description":"Text aus dem Ordner __proto__"}' },
    { path: '__proto__/README.md', text: '# P\n\nREADME des ersten Ordners.\n' },
    { path: 'constructor/package.json', text: '{"name":"ctor-paket","description":"Text aus dem Ordner constructor"}' },
    { path: 'README.md', text: '# R\n\n- lib – Die Bibliothek\n- constructor – Zeile aus der Liste\n' },
  ];
  try {
    const g = cr.analyzeFiles(files, 0, extras);
    for (const k of keys) assert.equal(anyone()[k], undefined, `({}).${k}`);
    for (const k of keys) assert.equal((Object as unknown as Record<string, unknown>)[k], undefined, `Object.${k}`);
    const inherited: string[] = [];
    for (const k in anyone()) inherited.push(k);
    assert.deepEqual(inherited, []);

    // beide Ordner stehen als eigene Einträge im Graphen – auch nach dem Weg durch die Datenbank (JSON)
    const stored = JSON.parse(JSON.stringify(g)) as Graph;
    const own = (dir: string) => (stored.dirs && Object.hasOwn(stored.dirs, dir) ? stored.dirs[dir] : undefined);
    assert.deepEqual(own('__proto__'), { pkg: 'proto-paket', pd: 'Text aus dem Ordner __proto__', rd: 'README des ersten Ordners.' });
    assert.deepEqual(own('constructor'), { pkg: 'ctor-paket', pd: 'Text aus dem Ordner constructor', ld: 'Zeile aus der Liste' });
    assert.deepEqual(own('lib'), { ld: 'Die Bibliothek' });
    assert.deepEqual(stored.roots, ['__proto__', 'constructor']);
    assert.deepEqual(cr.dirDesc(stored, '__proto__'), { desc: 'Text aus dem Ordner __proto__', from: 'package' });
    assert.deepEqual(cr.dirDesc(stored, 'constructor'), { desc: 'Text aus dem Ordner constructor', from: 'package' });
    assert.deepEqual(cr.dirDesc(stored, 'lib'), { desc: 'Die Bibliothek', from: 'list' });
    // ein Ordner ohne Beschreibung erbt keine: weder von Object.prototype noch von einem Ordner mit besonderem Namen
    for (const dir of ['toString', 'valueOf', 'hasOwnProperty', 'src']) assert.equal(cr.dirDesc(stored, dir), null, dir);
    assert.equal(cr.dirDesc({ files: [], tables: [], skipped: 0, dirs: {} }, 'constructor'), null);

    // der schonende Weg schreibt dasselbe
    assert.equal(JSON.stringify(await cr.analyzeFilesGently(files, 0, extras)), JSON.stringify(g));
    for (const k of keys) assert.equal(anyone()[k], undefined, `({}).${k} nach dem schonenden Lesen`);

    // das nächste Repo (ein anderes Team) bekommt nur seine eigenen Angaben
    const next = cr.analyzeFiles([{ path: 'apps/api/a.ts', text: 'export const a = 1;\n' }], 0, [{ path: 'apps/api/package.json', text: '{"name":"@b/api","description":"Die echte API von Team B"}' }]);
    assert.deepEqual(next.dirs, { 'apps/api': { pkg: '@b/api', pd: 'Die echte API von Team B' } });
  } finally {
    // Schlägt der Test fehl, soll er die übrigen nicht mit hineinziehen
    for (const k of keys) {
      delete (Object.prototype as unknown as Record<string, unknown>)[k];
      delete (Object as unknown as Record<string, unknown>)[k];
    }
  }
});

test('Namen aus Object.prototype sind weder eine Sprache noch eine HTTP-Methode', () => {
  assert.ok(!cr.analyzable('src/a.constructor'));
  assert.ok(cr.analyzable('src/a.ts'));
  const g = cr.analyzeFiles([
    { path: 'src/a.constructor', text: 'export const a = 1;\n' },
    { path: 'src/k.controller.ts', text: "@Controller('k')\nexport class K { @constructor('x') a() {} @Get('ok') b() {} }\n" },
  ]);
  assert.deepEqual(g.files.map((f) => f.path), ['src/k.controller.ts']);
  assert.deepEqual(routesOf(g, 'src/k.controller.ts'), ['GET /k/ok']);
});

// ───────── Sehr tiefer Code ─────────

test('Ketten aus 20.000 Gliedern: kein Stapelüberlauf, das Repo wird trotzdem gelesen', () => {
  const chain = 'a.'.repeat(20000);
  const g = quick('Kette als Wert einer Konstanten', () => cr.analyzeFiles([
    { path: 'src/eins.ts', text: 'export const eins = 1;\n' },
    { path: 'src/kette.ts', text: `export const davor = 1;\nexport const x = ${chain}a();\nexport function Danach() {}\n` },
    { path: 'src/zwei.ts', text: 'export const zwei = 2;\n' },
  ]));
  assert.deepEqual(g.files.map((f) => `${f.path}: ${f.symbols.map((s) => s.name).join(',')}`), ['src/eins.ts: eins', 'src/kette.ts: davor,x,Danach', 'src/zwei.ts: zwei']);
  const h = quick('Kette im Dekorator und im Template', () => cr.analyzeFiles([{ path: 'src/k.controller.ts', text: `${NEST}\n@Controller(${chain}a)\nexport class K { @Get(\`\${${chain}a}\`) list() {} }\n` }]));
  assert.deepEqual(symbols(h, 'src/k.controller.ts'), ['class:K', 'method:list']);
  assert.equal(allPaths(h).length, 1);
  assert.ok(allPaths(h)[0].length <= 301);
});

// ───────── NestJS: setGlobalPrefix ─────────

const ctrl = (p: string, name = 'users') => ({ path: p, text: `${NEST}\n@Controller('${name}')\nexport class C { @Get() list() {} }\n` });
/** Eine Start-Datei, die `app.setGlobalPrefix(arg)` aufruft; `before` steht davor (z. B. die Konstante) */
const boot = (p: string, arg: string, before = '') => ({ path: p, text: `import { NestFactory } from '@nestjs/core';\n${before}\nasync function start() {\n  const app = await NestFactory.create(AppModule);\n  app.setGlobalPrefix(${arg});\n}\n` });
const USERS = 'src/users.controller.ts';

test('NestJS-Präfix: der Normalfall bleibt – ein Text in main.ts gilt für alle Controller des Pakets', () => {
  assert.deepEqual(routesOf(cr.analyzeFiles([boot('src/main.ts', "'api/v1'"), ctrl(USERS)]), USERS), ['GET /api/v1/users']);
  // main.ts tief im Paket, der Controller in einem anderen Ast
  const deep = cr.analyzeFiles([boot('apps/api/src/bootstrap/main.ts', "'api/v1'"), ctrl('apps/api/src/modules/users/users.controller.ts')], 0, [{ path: 'apps/api/package.json', text: '{"name":"api"}' }]);
  assert.deepEqual(routesOf(deep, 'apps/api/src/modules/users/users.controller.ts'), ['GET /api/v1/users']);
  // zwei Pakete: das Präfix des einen gilt nicht im anderen
  const pkgs = cr.analyzeFiles([boot('apps/admin/src/main.ts', "'admin/v2'"), ctrl('apps/admin/src/a.controller.ts', 'a'), ctrl('apps/public/src/b.controller.ts', 'b')], 0, [{ path: 'apps/admin/package.json', text: '{"name":"admin"}' }, { path: 'apps/public/package.json', text: '{"name":"public"}' }]);
  assert.deepEqual([routesOf(pkgs, 'apps/admin/src/a.controller.ts'), routesOf(pkgs, 'apps/public/src/b.controller.ts')], [['GET /admin/v2/a'], ['GET /b']]);
  // ein Paket, ein einziges Präfix: Es gilt im ganzen Paket, auch neben dem Ordner der Start-Datei
  const one = cr.analyzeFiles([boot('apps/admin/src/main.ts', "'admin/v2'"), ctrl('apps/admin/src/a.controller.ts', 'a'), ctrl('apps/public/src/b.controller.ts', 'b')]);
  assert.deepEqual([routesOf(one, 'apps/admin/src/a.controller.ts'), routesOf(one, 'apps/public/src/b.controller.ts')], [['GET /admin/v2/a'], ['GET /admin/v2/b']]);
});

test('NestJS-Präfix: Konstanten werden eingesetzt, Unbekanntes bleibt als Platzhalter sichtbar', () => {
  const read = (...files: { path: string; text: string }[]) => routesOf(cr.analyzeFiles([...files, ctrl(USERS)]), USERS);
  assert.deepEqual(read(boot('src/main.ts', 'PREFIX', "const PREFIX = 'api/v1';")), ['GET /api/v1/users']);
  assert.deepEqual(read(boot('src/main.ts', '`api/${VERSION}`', "const VERSION = 'v3';")), ['GET /api/v3/users']);
  assert.deepEqual(read(boot('src/main.ts', 'API_PREFIX'), { path: 'src/pfade.ts', text: "export const API_PREFIX = 'api';\n" }), ['GET /api/users']);
  // nicht abzulesen: Der Pfad zeigt, dass davor noch etwas steht, statt ein falsches oder gar kein Präfix zu behaupten
  assert.deepEqual(read(boot('src/main.ts', "config.get('API_PREFIX')")), ['GET /{…}/users']);
  assert.deepEqual(read(boot('src/main.ts', "'api/' + VERSION", "const VERSION = 'v3';")), ['GET /{…}/users']);
  // für das Präfix gilt dieselbe Längengrenze wie für jeden Pfad
  const chain = ["const D = 'dddddddddd';", `const C = \`${'${D}'.repeat(100)}\`;`, `const B = \`${'${C}'.repeat(100)}\`;`, `const A = \`${'${B}'.repeat(100)}\`;`].join('\n');
  const long = quick('Präfix aus sich aufblähenden Konstanten', () => read(boot('src/main.ts', 'A', chain)))!;
  assert.equal(long.length, 1);
  assert.ok(long[0].startsWith('GET /dddddddddd') && long[0].length <= 305, `Pfad mit ${long[0].length} Zeichen`);
});

test('NestJS-Präfix: Kommentare und Testdateien setzen keines, jede App behält ihr eigenes', () => {
  const read = (...files: { path: string; text: string }[]) => routesOf(cr.analyzeFiles([...files, ctrl(USERS)]), USERS);
  assert.deepEqual(read({ path: 'src/main.ts', text: "// früher: app.setGlobalPrefix('alt');\nasync function start() {}\n" }), ['GET /users']);
  assert.deepEqual(read({ path: 'src/main.ts', text: "/* app.setGlobalPrefix('alt'); */\nasync function start() { app.setGlobalPrefix('neu'); }\n" }), ['GET /neu/users']);
  assert.deepEqual(read(boot('src/main.ts', 'PREFIX', "const PREFIX = 'api/v1';"), boot('test/app.e2e-spec.ts', "'test-prefix'")), ['GET /api/v1/users']);
  assert.deepEqual(read(boot('src/__tests__/app.spec.ts', "'test-prefix'"), boot('src/main.ts', "'api/v1'")), ['GET /api/v1/users']); // auch wenn der Test zuerst gelesen wird
  assert.deepEqual(read(boot('test/app.e2e-spec.ts', "'test-prefix'")), ['GET /users']);
  // zwei Apps in einem Paket, jede mit eigenem Präfix
  const two = cr.analyzeFiles([boot('apps/admin/src/main.ts', "'admin/v2'"), ctrl('apps/admin/src/a.controller.ts', 'a'), boot('apps/public/src/main.ts', "'pub/v1'"), ctrl('apps/public/src/b.controller.ts', 'b')]);
  assert.deepEqual([routesOf(two, 'apps/admin/src/a.controller.ts'), routesOf(two, 'apps/public/src/b.controller.ts')], [['GET /admin/v2/a'], ['GET /pub/v1/b']]);
});

test('NestJS-Präfix: mehrere Start-Dateien in einem Paket – jedes Präfix gilt so weit, bis ein anderes dagegen steht', () => {
  const read = (files: { path: string; text: string }[], ...paths: string[]) => { const g = cr.analyzeFiles(files); return paths.map((p) => routesOf(g, p)?.join()); };
  // zwei Einstiege derselben App (Server und Lambda) setzen dasselbe Präfix: Es gilt weiter im ganzen Paket, auch in libs/
  assert.deepEqual(read([boot('apps/api/src/main.ts', "'api'"), boot('apps/api/src/lambda.ts', "'api'"), ctrl('libs/health/src/health.controller.ts', 'health'), ctrl('apps/api/src/users/u.controller.ts', 'u')], 'libs/health/src/health.controller.ts', 'apps/api/src/users/u.controller.ts'), ['GET /api/health', 'GET /api/u']);
  // die Start-Datei liegt tiefer als src/: Das Präfix gilt trotzdem in der ganzen App, nicht nur im Ordner der Start-Datei
  assert.deepEqual(read([boot('apps/admin/src/bootstrap/main.ts', "'admin/v2'"), ctrl('apps/admin/src/users/a.controller.ts', 'a'), boot('apps/public/src/main.ts', "'pub/v1'"), ctrl('apps/public/src/b.controller.ts', 'b')], 'apps/admin/src/users/a.controller.ts', 'apps/public/src/b.controller.ts'), ['GET /admin/v2/a', 'GET /pub/v1/b']);
  // das Beispiel aus dem Handbuch: main.ts in apps/admin/src, der Controller daneben in apps/admin/lib
  assert.deepEqual(read([boot('apps/admin/src/main.ts', "'admin/v2'"), ctrl('apps/admin/lib/a.controller.ts', 'a'), boot('apps/public/src/main.ts', "'pub/v1'"), ctrl('apps/public/src/b.controller.ts', 'b')], 'apps/admin/lib/a.controller.ts', 'apps/public/src/b.controller.ts'), ['GET /admin/v2/a', 'GET /pub/v1/b']);
  // Start-Dateien direkt im Ordner ihrer App, ohne src/
  assert.deepEqual(read([boot('apps/admin/main.ts', "'admin'"), ctrl('apps/admin/users/a.controller.ts', 'a'), boot('apps/public/main.ts', "'pub'"), ctrl('apps/public/b.controller.ts', 'b')], 'apps/admin/users/a.controller.ts', 'apps/public/b.controller.ts'), ['GET /admin/a', 'GET /pub/b']);
  // zwei Apps unter einem gemeinsamen src/: Was daneben liegt, gehört zu keiner – dort wird kein Präfix behauptet
  assert.deepEqual(read([boot('src/admin/main.ts', "'admin'"), ctrl('src/admin/a.controller.ts', 'a'), boot('src/public/main.ts', "'pub'"), ctrl('src/public/b.controller.ts', 'b'), ctrl('src/shared/c.controller.ts', 'c')], 'src/admin/a.controller.ts', 'src/public/b.controller.ts', 'src/shared/c.controller.ts'), ['GET /admin/a', 'GET /pub/b', 'GET /c']);
  assert.deepEqual(read([boot('apps/admin/src/main.ts', "'admin/v2'"), boot('apps/public/src/main.ts', "'pub/v1'"), ctrl('libs/x/src/c.controller.ts', 'c'), ctrl('apps/d.controller.ts', 'd')], 'libs/x/src/c.controller.ts', 'apps/d.controller.ts'), ['GET /c', 'GET /d']);
  // zwei gleiche und ein anderes: Die gleichen teilen sich ihre App, außerhalb aller Apps gilt keines
  assert.deepEqual(read([boot('apps/api/src/main.ts', "'api'"), boot('apps/api/src/lambda.ts', "'api'"), boot('apps/admin/src/main.ts', "'admin'"), ctrl('apps/api/src/users/u.controller.ts', 'u'), ctrl('apps/admin/src/a.controller.ts', 'a'), ctrl('libs/h.controller.ts', 'h')], 'apps/api/src/users/u.controller.ts', 'apps/admin/src/a.controller.ts', 'libs/h.controller.ts'), ['GET /api/u', 'GET /admin/a', 'GET /h']);
});

// ───────── Der schonende Weg: zwischendurch kommt anderes dran ─────────

/**
 * Vier Ebenen Konstanten mit je 100 Verweisen (Namen aus einem Zeichen, damit 100 Verweise in einen Pfad passen):
 * `path` einzusetzen kostet so viel wie eine große Datei zu lesen.
 */
function costly() {
  const ch = (i: number) => String.fromCharCode(0x4e00 + i);
  const pool = (from: number, n: number) => Array.from({ length: n }, (_, i) => ch(from + i));
  const [L0, L1, L2, L3] = [pool(0, 100), pool(100, 150), pool(250, 150), pool(400, 150)];
  const refs = (names: string[], start: number) => `\`${Array.from({ length: 100 }, (_, k) => `\${${names[(start + k) % names.length]}}`).join('')}\``;
  const consts = [
    { path: 'libs/k/src/a.ts', text: [...L0.map((n, i) => `export const ${n} = ${refs(L1, i * 10)};`), ...L1.map((n, i) => `export const ${n} = ${refs(L2, i * 7)};`)].join('\n') },
    { path: 'libs/k/src/b.ts', text: [...L2.map((n, i) => `export const ${n} = ${refs(L3, i * 3)};`), ...L3.map((n, i) => `export const ${n} = '${String(i).padStart(4, '0')}${'x'.repeat(296)}';`)].join('\n') },
  ];
  return { consts, path: refs(L0, 0) };
}

/**
 * Liest auf dem schonenden Weg. Wie lange kommt dabei nichts anderes dran? Gemessen wird die längste Pause zwischen zwei
 * Durchläufen der Ereignisschleife und die Dauer des ganzen Laufs – zweimal: mit der Uhr und mit der Rechenzeit des
 * Haupt-Threads. `blocked` ist wahr, wenn die längste Pause nach beiden Maßen mindestens die Hälfte des Laufs ausmacht.
 * Ein Maß allein täuscht: Ist der Rechner nebenher ausgelastet, wächst die Uhrzeit einer Pause beliebig (der Prozess kommt
 * nicht dran); die Rechenzeit misst Windows nur in Schritten von 15,6 ms. Fehlt eine Abgabe, ist die Pause nach beiden zu lang.
 * `cpu` ist die Rechenzeit des ganzen Prozesses (sie wächst nicht, wenn der Rechner nebenher ausgelastet ist).
 */
async function gently(files: { path: string; text: string }[], extras: { path: string; text: string }[] = []) {
  const clocks = [() => performance.now(), mainCpu];
  const last = clocks.map((c) => c());
  const worst = clocks.map(() => 0);
  const note = () => clocks.forEach((c, i) => { const now = c(); worst[i] = Math.max(worst[i], now - last[i]); last[i] = now; });
  let stop = false;
  const tick = () => { note(); if (!stop) setImmediate(tick); };
  setImmediate(tick);
  await new Promise((r) => setImmediate(r));
  const start = clocks.map((c) => c());
  const used = process.cpuUsage();
  const g = await cr.analyzeFilesGently(files, 0, extras);
  const spent = process.cpuUsage(used);
  note();
  stop = true;
  const total = clocks.map((c, i) => c() - start[i]);
  const blocked = worst.every((w, i) => w >= total[i] / 2);
  const report = `längste Blockade ${Math.round(worst[0])} ms von ${Math.round(total[0])} ms (Rechenzeit ${Math.round(worst[1])} von ${Math.round(total[1])} ms)`;
  return { g, blocked, report, cpu: (spent.user + spent.system) / 1000 };
}

test('NestJS-Präfix: viele Start-Dateien mit teuren Präfixen – der schonende Weg gibt zwischen ihnen die Kontrolle ab', async () => {
  const { consts, path: prefix } = costly();
  const mains = Array.from({ length: 24 }, (_, i) => boot(`apps/a${i}/src/main.ts`, prefix));
  const { g, blocked, report, cpu } = await gently([...consts, ...mains, ctrl('apps/a0/src/u.controller.ts', 'users')]);
  assert.ok(cpu < 10_000, `24 teure Präfixe: ${Math.round(cpu)} ms Rechenzeit`);
  // ohne die Pausen in der Präfix-Schleife wäre fast der ganze Lauf eine einzige Blockade
  assert.ok(!blocked, report);
  const [route] = routesOf(g, 'apps/a0/src/u.controller.ts')!;
  assert.ok(route.startsWith('GET /0000xxxx') && route.length <= 305, route.slice(0, 40));
});

test('Schnittstellen: viele Controller mit teuren Pfaden – der schonende Weg gibt auch beim Einsetzen der Namen zwischen den Dateien die Kontrolle ab', async () => {
  const { consts, path: costlyPath } = costly();
  const ctrls = Array.from({ length: 16 }, (_, i) => ({ path: `apps/a/src/c${i}.controller.ts`, text: `${NEST}\n@Controller('c${i}')\nexport class C { @Get(${costlyPath}) list() {} }\n` }));
  const { g, blocked, report, cpu } = await gently([...consts, ...ctrls]);
  assert.ok(cpu < 10_000, `16 teure Pfade: ${Math.round(cpu)} ms Rechenzeit`);
  // ohne die Pause nach jeder Datei wären alle Pfade zusammen eine einzige Blockade
  assert.ok(!blocked, report);
  const [route] = routesOf(g, 'apps/a/src/c15.controller.ts')!;
  assert.ok(route.startsWith('GET /c15/0000xxxx') && route.length <= 305, route.slice(0, 40));
});

test('README: viele lange README – der schonende Weg gibt zwischen ihnen die Kontrolle ab', async () => {
  // 160 Ordner mit je einer Code-Datei und einer README aus 700 Tabellenzeilen (gelesen werden die ersten 40.000 Zeichen)
  const readme = `# T\n\nBeschreibung des Ordners.\n\n${Array.from({ length: 700 }, (_, i) => `| \`ordner${i}/\` | Beschreibung [Link ${i}](https://example.com/${i}) mit **Text** und \`Code\` |`).join('\n')}\n`;
  const dirs = Array.from({ length: 160 }, (_, i) => `p${i}`);
  const { g, blocked, report, cpu } = await gently(dirs.map((d) => ({ path: `${d}/a.ts`, text: 'export const a = 1;\n' })), dirs.map((d) => ({ path: `${d}/README.md`, text: readme })));
  assert.ok(cpu < 10_000, `160 README: ${Math.round(cpu)} ms Rechenzeit`);
  // ohne die Pause nach jeder README wären alle zusammen eine einzige Blockade
  assert.ok(!blocked, report);
  assert.deepEqual(g.dirs?.p159, { rd: 'Beschreibung des Ordners.' });
});

// ───────── Grenzen je Datei und je Pfad ─────────

test('Pfade: überlange und übertiefe Pfade werden nicht gelesen – sie zählen auch nicht als übersprungen', () => {
  assert.deepEqual([cr.PATH_MAX, cr.DEPTH_MAX], [400, 40]);
  assert.ok(cr.pathOk(`${'a'.repeat(397)}.ts`) && !cr.pathOk(`${'a'.repeat(398)}.ts`));
  assert.ok(cr.pathOk(`${'d/'.repeat(39)}a.ts`) && !cr.pathOk(`${'d/'.repeat(40)}a.ts`));
  // 300 Dateien, 1000 Ordner tief: Jeder Ordner-Schritt kostete Zeit und Speicher (2000 solche Dateien brachten den Prozess zum Absturz)
  const deep = Array.from({ length: 300 }, (_, i) => ({ path: `r${i}/${'a/'.repeat(1000)}main.ts`, text: "async function b() { app.setGlobalPrefix('api'); }\n" }));
  const g = cr.analyzeFiles([...deep, { path: 'src/a.ts', text: 'export const a = 1;\n' }], 3);
  assert.deepEqual([g.files.map((f) => f.path), g.skipped], [['src/a.ts'], 3]);
});

test('Python: das Ende einer langen def-Zeile wird in einem Durchgang gefunden, gewöhnliche Kommentare lesen sich wie zuvor', () => {
  // „:#“ 50.000-mal und \r am Ende: Das Muster /:\s*(#.*)?$/ lief von jedem Doppelpunkt bis ans Ende und zurück (mehrere Sekunden)
  const g = cpuQuick('Python: Zeile aus 50.000-mal „:#“ und \\r', () => cr.analyzeFiles([{ path: 'a.py', text: `def f(\n${':#'.repeat(50_000)}\r\n    pass\n` }]), 1000);
  assert.deepEqual(symbols(g, 'a.py'), ['function:f']);
  const usual = cr.analyzeFiles([{ path: 'b.py', text: 'def f():  # Kommentar\n    """Holt etwas."""\n\nclass K(\n    Basis,\n):  # noch einer\n    """Eine Klasse."""\n\ndef g(a: int) -> None:\n    """Gibt nichts."""\n' }]);
  assert.deepEqual(usual.files[0].symbols.map((s) => `${s.name}: ${s.doc ?? '–'}`), ['f: Holt etwas.', 'K: Eine Klasse.', 'g: Gibt nichts.']);
  // Wo der Kopf endet, sieht der Leser genauso wie das bisherige Muster – auch bei Zeilenenden, die „.“ nicht schluckt
  // (\r, U+2028, U+2029). Endet der Kopf auf der ersten Zeile, findet er den Text in """…""" darunter.
  const before = /:\s*(#.*)?$/;
  const docFound = (head: string) => cr.analyzeFiles([{ path: 'c.py', text: `def f()${head}\n    """Doc."""\n    pass\n` }]).files[0].symbols[0].doc === 'Doc.';
  const tricky = [':', ':  # x', ': # x\r', ':\r', ': # x\u2028', ': # x\u2028y', ':\u2028', ':\u2029', ': #\u2029', ' # :', ': # a : # b', ':#', ': x', '::', ': # x\r # y'];
  for (const head of tricky) assert.equal(docFound(head), before.test(`def f()${head}`), JSON.stringify(head));
  const parts = [':', ' ', '#', 'x', '\r', '\u2028', '\u2029', '\t', ': #', '\u00a0'];
  let seed = 4711;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let i = 0; i < 400; i++) {
    let head = '';
    for (let k = 1 + rnd(8); k > 0; k--) head += parts[rnd(parts.length)];
    assert.equal(docFound(head), before.test(`def f()${head}`), JSON.stringify(head));
  }
});

test('Python: Importe – jedes Modul wird je Datei einmal gesucht, höchstens 2000 Import-Zeilen zählen, höchstens 200 Pakete', () => {
  // 30.000 gleiche Zeilen in einer Datei 38 Ordner tief: Jede suchte das Modul in jedem Ordner bis zur Wurzel
  const deepPath = `${'abcdefgh/'.repeat(38)}m.py`;
  const g = cpuQuick('Python: 30.000-mal „import a“', () => cr.analyzeFiles([{ path: deepPath, text: 'import a\n'.repeat(30_000) }]), 1000);
  assert.deepEqual(g.files[0].packages, ['a']);
  // nach 2000 Import-Zeilen zählt keine mehr
  const b = { path: 'b.py', text: 'x = 1\n' };
  assert.deepEqual(cr.analyzeFiles([{ path: 'a.py', text: `${'import zz\n'.repeat(2000)}import b\n` }, b]).files[0].imports, []);
  assert.deepEqual(cr.analyzeFiles([{ path: 'a.py', text: `${'import zz\n'.repeat(1999)}import b\n` }, b]).files[0].imports, ['b.py']);
  const many = cr.analyzeFiles([{ path: 'p.py', text: Array.from({ length: 300 }, (_, i) => `import p${i}`).join('\n') }]);
  assert.equal(many.files[0].packages.length, 200);
  // Eine Datei, die sich selbst importiert (pkg/a.py mit „import a“), steht weder in ihren Abhängigkeiten noch bei den Paketen;
  // von der Datei daneben aus ist dieselbe Zeile eine Abhängigkeit
  const own = cr.analyzeFiles([{ path: 'pkg/a.py', text: 'import a\nfrom a import f\nimport os\n' }, { path: 'pkg/b.py', text: 'import a\n' }]);
  const py = (p: string) => own.files.find((f) => f.path === p)!;
  assert.deepEqual([py('pkg/a.py').imports, py('pkg/a.py').packages], [[], ['os']]);
  assert.deepEqual([py('pkg/b.py').imports, py('pkg/b.py').packages], [['pkg/a.py'], []]);
});

test('Python-Schnittstellen und Pakete: höchstens 400 Schnittstellen und 200 Pakete je Datei, lange Pfade werden gekürzt', () => {
  const g = cr.analyzeFiles([
    { path: 'r.py', text: `${"@app.get('/x')\ndef x(): pass\n".repeat(500)}@app.post('/${'p'.repeat(5000)}')\ndef y(): pass\n` },
    { path: 'l.py', text: `@app.post('/${'p'.repeat(5000)}')\ndef y(): pass\n` },
    { path: 'src/a.ts', text: Array.from({ length: 300 }, (_, i) => `import 'paket${i}';`).join('\n') },
  ]);
  const file = (p: string) => g.files.find((f) => f.path === p)!;
  assert.equal(file('r.py').routes.length, 400);
  assert.ok(file('l.py').routes[0].path.length <= 301 && file('l.py').routes[0].path.endsWith('…'));
  assert.equal(file('src/a.ts').packages.length, 200);
});

test('Importe: je Datei zählen höchstens 300 Dateien des Repos – in TypeScript, Python und Godot', () => {
  // 400 Dateien, die eine Datei alle benutzt: Die Karte gibt diese Liste bei jeder Anfrage mit aus
  const ids = Array.from({ length: 400 }, (_, i) => i);
  const g = cr.analyzeFiles([
    ...ids.map((i) => ({ path: `src/m${i}.ts`, text: 'export const a = 1;\n' })),
    { path: 'src/alle.ts', text: ids.map((i) => `import './m${i}';`).join('\n') },
    ...ids.map((i) => ({ path: `py/p${i}.py`, text: 'x = 1\n' })),
    { path: 'py/alle.py', text: ids.map((i) => `import p${i}`).join('\n') },
    ...ids.map((i) => ({ path: `g/s${i}.gd`, text: 'func a():\n\tpass\n' })),
    { path: 'g/alle.gd', text: ids.map((i) => `const S${i} = preload("res://g/s${i}.gd")`).join('\n') },
  ]);
  for (const [p, first, beyond] of [['src/alle.ts', 'src/m0.ts', 'src/m300.ts'], ['py/alle.py', 'py/p0.py', 'py/p300.py'], ['g/alle.gd', 'g/s0.gd', 'g/s300.gd']]) {
    const imports = g.files.find((f) => f.path === p)!.imports;
    // die ersten 300 in der Reihenfolge der Datei
    assert.deepEqual([imports.length, imports.includes(first), imports.includes(beyond)], [300, true, false], p);
  }
  // gewöhnlich: alles bleibt
  assert.equal(cr.analyzeFiles([...ids.slice(0, 300).map((i) => ({ path: `src/m${i}.ts`, text: '' })), { path: 'src/a.ts', text: ids.slice(0, 300).map((i) => `import './m${i}';`).join('\n') }]).files.find((f) => f.path === 'src/a.ts')!.imports.length, 300);
});

test('Godot: jeder res://-Pfad wird je Datei einmal gesucht, höchstens 400 Zeilen und 50 Wurzeln – Ordner mit project.godot zuerst', () => {
  // 4000 Wurzeln (jede .gd-Datei in einem eigenen Ordner ganz oben) und eine Datei mit 1000 preload-Zeilen: Jede Zeile probierte alle Wurzeln durch (11 Sekunden)
  const tops = Array.from({ length: 4000 }, (_, i) => ({ path: `d${i}/a.gd`, text: 'func a():\n\tpass\n' }));
  const g = cpuQuick('Godot: 4000 Wurzeln × 1000 preload', () => cr.analyzeFiles([...tops, { path: 'z/b.gd', text: 'preload("res://x")\n'.repeat(1000) }]), 2000);
  assert.equal(g.files.length, 4001);
  // gewöhnlich: der Pfad wird gefunden; ab der 401. Zeile mit res:// nicht mehr
  const player = { path: 'game/player.gd', text: 'func a():\n\tpass\n' };
  const load = (before: number) => cr.analyzeFiles([player, { path: 'game/main.gd', text: `${'var x = "res://nichts"\n'.repeat(before)}const P = preload("res://player.gd")\n` }], 0, [{ path: 'game/project.godot', text: '' }]).files.find((f) => f.path === 'game/main.gd')!.imports;
  assert.deepEqual([load(0), load(399), load(400)], [['game/player.gd'], ['game/player.gd'], []]);
  // mehr als 50 Wurzeln: Der Ordner mit project.godot kommt zuerst dran, auch wenn er in der Liste hinten steht
  const many = cr.analyzeFiles([...tops.slice(0, 60), player, { path: 'game/main.gd', text: 'const P = preload("res://player.gd")\n' }], 0, [{ path: 'game/project.godot', text: '' }]);
  assert.deepEqual(many.files.find((f) => f.path === 'game/main.gd')!.imports, ['game/player.gd']);
});

/**
 * Täuscht die Rechenzeit vor: Jeder Versuch des Parsers hat scheinbar `user` ms gerechnet (gedeckelt auf die Uhr) – 0 heißt,
 * der Prozess kam nicht dran, 1e12, er hat die ganze Zeit gerechnet. `tries()` sagt, wie oft der Parser versucht wurde
 * (er fragt die Rechenzeit je Versuch einmal mit einem Startwert ab).
 */
function fakeCpu(user: number) {
  const real = process.cpuUsage;
  let tries = 0;
  process.cpuUsage = ((prev?: NodeJS.CpuUsage) => (prev ? (tries++, { user, system: 0 }) : { user: 0, system: 0 })) as typeof process.cpuUsage;
  return { tries: () => tries, reset: () => { tries = 0; }, restore: () => { process.cpuUsage = real; } };
}

test('Parser: läuft die Uhr ab, ohne dass er gerechnet hat, bekommt die Datei einen zweiten Versuch – wer wirklich rechnet, nicht', () => {
  // 30 Stufen: Daran rechnet der Parser Stunden, jeder Versuch läuft also bis zu seiner Grenze – wie schnell der Rechner
  // gerade ist, spielt keine Rolle. Gezählt wird, wie oft geparst wird; die Uhr wird nicht gemessen.
  const file = [{ path: 'src/a.tsx', text: genericArrows(30) }];
  const idle = fakeCpu(0);
  try {
    const g = cr.analyzeFiles(file, 0, [], 150);
    assert.deepEqual([idle.tries(), g.rough], [2, 1]); // der Prozess kam nicht dran: ein zweiter Versuch (der hier auch scheitert)
  } finally {
    idle.restore();
  }
  const busy = fakeCpu(1e12);
  try {
    const g = cr.analyzeFiles(file, 0, [], 150);
    assert.deepEqual([busy.tries(), g.rough], [1, 1]); // er hat gerechnet: kein zweiter Versuch, nur Suchmuster
  } finally {
    busy.restore();
  }
});

test('Parser: höchstens zwei zweite Versuche je Lauf – auch einer, der gelingt, zählt; der nächste Lauf fängt neu an', () => {
  // Die erste Datei kommt beim ersten Versuch scheinbar nicht dran und gelingt beim zweiten. Vorgetäuscht wird das am Aufruf
  // des Parsers: Er wartet die Grenze ab (ohne zu rechnen) und meldet dann die Zeitüberschreitung. Die übrigen Dateien
  // (30 Stufen) laufen bei jedem Versuch bis zu ihrer Grenze. Die Rechenzeit ist immer 0 – jede Datei verdient damit einen
  // zweiten Versuch. Gezählt wird, wie oft geparst wird.
  const ok = { path: 'src/ok.ts', text: 'export class K { m() { return 1; } }\n' };
  const stuck = [0, 1, 2].map((i) => ({ path: `src/fest${i}.tsx`, text: genericArrows(30) }));
  const realRun = vm.Script.prototype.runInContext;
  let missed = 0;
  vm.Script.prototype.runInContext = function (this: vm.Script, box: vm.Context, options?: vm.RunningScriptOptions) {
    if ((box as { text?: string }).text === ok.text && missed++ === 0) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, options?.timeout ?? 0);
      throw Object.assign(new Error('Script execution timed out.'), { code: 'ERR_SCRIPT_EXECUTION_TIMEOUT' });
    }
    return realRun.call(this, box, options);
  };
  const cpu = fakeCpu(0);
  try {
    const g = cr.analyzeFiles([ok, ...stuck], 0, [], 150);
    assert.equal(missed, 2); // der vorgetäuschte erste Versuch und der echte zweite
    assert.deepEqual(symbols(g, 'src/ok.ts'), ['class:K', 'method:m']); // der zweite Versuch hat sie mit dem Parser gelesen
    // je zwei Versuche für ok.ts und fest0, danach nur noch einer – der gelungene zweite Versuch hat einen verbraucht
    assert.equal(cpu.tries(), 2 + 2 + 1 + 1);
    assert.equal(g.rough, 3); // die drei festgefahrenen nur mit Suchmustern gelesen
    cpu.reset();
    cr.analyzeFiles(stuck.slice(0, 1), 0, [], 150);
    assert.equal(cpu.tries(), 2);
  } finally {
    cpu.restore();
    vm.Script.prototype.runInContext = realRun;
  }
});

test('NestJS-Präfix: zwei Start-Dateien mit verschiedenem Präfix im selben Ordner – keines gilt, egal in welcher Reihenfolge', () => {
  const files = [boot('src/main.ts', "'api'"), boot('src/main-admin.ts', "'admin'"), ctrl('src/u.controller.ts', 'u')];
  assert.deepEqual(routesOf(cr.analyzeFiles(files), 'src/u.controller.ts'), ['GET /u']);
  assert.deepEqual(routesOf(cr.analyzeFiles([files[1], files[0], files[2]]), 'src/u.controller.ts'), ['GET /u']);
});

test('NestJS-Präfix: zwei Start-Dateien mit verschiedenem Präfix im Unterordner einer App – dort gilt keiner, auch nicht der der App', () => {
  const ctrlAt = (p: string, name: string) => ({ path: p, text: `${NEST}\n@Controller('${name}')\nexport class C { @Get('x') one() {} }\n` });
  const files = [
    boot('src/main.ts', "'api'"), boot('src/x/main.ts', "'a'"), boot('src/x/lambda.ts', "'b'"), boot('src/x/inner/main.ts', "'inner'"),
    ctrlAt('src/x/c.controller.ts', 'c'), ctrlAt('src/x/deep/d.controller.ts', 'd'), ctrlAt('src/x/inner/i.controller.ts', 'i'), ctrlAt('src/users/u.controller.ts', 'users'),
  ];
  for (const order of [files, [...files].reverse()]) {
    const g = cr.analyzeFiles(order);
    assert.deepEqual(
      ['src/x/c.controller.ts', 'src/x/deep/d.controller.ts', 'src/x/inner/i.controller.ts', 'src/users/u.controller.ts'].map((p) => routesOf(g, p)?.join()),
      ['GET /c/x', 'GET /d/x', 'GET /inner/i/x', 'GET /api/users/x'], // eine App tiefer darunter behält ihren eigenen
    );
  }
});

test('NestJS-Präfix: eine App im Ordner einer anderen – jede behält ihren eigenen, egal in welcher Reihenfolge', () => {
  const ctrlAt = (p: string, name: string) => ({ path: p, text: `${NEST}\n@Controller('${name}')\nexport class C { @Get('x') one() {} }\n` });
  const files = [boot('src/main.ts', "'api'"), boot('src/admin/main.ts', "'admin'"), ctrlAt('src/users/u.controller.ts', 'users'), ctrlAt('src/admin/a.controller.ts', 'a')];
  for (const order of [files, [files[1], files[0], files[3], files[2]]]) {
    const g = cr.analyzeFiles(order);
    assert.deepEqual([routesOf(g, 'src/users/u.controller.ts'), routesOf(g, 'src/admin/a.controller.ts')], [['GET /api/users/x'], ['GET /admin/a/x']]);
  }
});

test('Tabellen: „--“, „/*“, Kommas und Klammern in einem Text in Anführungszeichen zählen nicht', () => {
  const cols = (sql: string) => cr.tablesIn('m.sql', sql).map((t) => [t.name, t.columns.map((c) => c.name).join(',')]);
  assert.deepEqual(cols("CREATE TABLE a (\n  x TEXT DEFAULT 'a--b',\n  y INT\n);"), [['a', 'x,y']]);
  assert.deepEqual(cols("CREATE TABLE b (\n  x TEXT DEFAULT '/*',\n  y INT,\n  z INT\n);\nCREATE TABLE c (id INT);"), [['b', 'x,y,z'], ['c', 'id']]);
  assert.deepEqual(cols("CREATE TABLE d (\n  x TEXT DEFAULT 'it''s, ok (ja)',\n  y INT\n);"), [['d', 'x,y']]);
  // „--“ in einem Text schneidet nichts ab, was dahinter steht
  assert.deepEqual(cr.tablesIn('m.sql', "CREATE TABLE n (\n  owner TEXT DEFAULT 'a--b' REFERENCES users(id),\n  y INT\n);").map((t) => [t.columns.map((c) => c.name).join(','), t.refs]), [['owner,y', ['users']]]);
  // Ein Apostroph in einem Kommentar öffnet keinen Text: Die Spalten danach bleiben (bei zwei solchen Kommentaren schlösse
  // der zweite den „Text“ wieder – das ginge ohne die Regel unbemerkt durch und verschluckte y und z)
  assert.deepEqual(cols("CREATE TABLE e (\n  x INT, -- it's x\n  y INT\n);"), [['e', 'x,y']]);
  assert.deepEqual(cols("CREATE TABLE e2 (\n  x INT, -- it's x\n  y INT,\n  z INT -- it's z\n);"), [['e2', 'x,y,z']]);
  assert.deepEqual(cols("CREATE TABLE e3 (\n  x INT, -- it''s x\n  y INT /* don't */,\n  z INT\n);"), [['e3', 'x,y,z']]);
  assert.deepEqual(cols("CREATE TABLE e4 (x INT /* don't */, y INT /* won't */, z INT)"), [['e4', 'x,y,z']]);
});

test('Tabellen: \\\' in einem Text und ein Apostroph in "…" oder `…` versteht schon das erste Lesen – auch zweimal in einer Tabelle', () => {
  // Zwei solche Stellen in einer Tabelle gleichen einander aus: Am Ende ist kein Text offen, das zweite Lesen springt nicht
  // ein – ohne die Regeln gingen die Spalten zwischen ihnen unbemerkt verloren. Das Komma im Text „alt x“ bzw. „p, q r“ zeigt,
  // dass es wirklich das erste Lesen war: Ohne Anführungszeichen würde daraus eine Spalte alt bzw. q.
  const cols = (sql: string) => cr.tablesIn('m.sql', sql).map((t) => [t.name, t.columns.map((c) => c.name).join(',')]);
  // MySQL schreibt einen Apostroph im Text als \' – das Zeichen hinter dem Backslash gehört zum Text
  assert.deepEqual(cols("CREATE TABLE f (x VARCHAR(10) DEFAULT 'it\\'s', y INT, z INT);\nCREATE TABLE g (id INT);"), [['f', 'x,y,z'], ['g', 'id']]);
  assert.deepEqual(cols("CREATE TABLE k (\n  a INT COMMENT 'user\\'s id, alt x',\n  b INT,\n  c INT COMMENT 'user\\'s id, alt x',\n  d INT\n);"), [['k', 'a,b,c,d']]);
  // \\ ist der Backslash selbst – danach endet der Text
  assert.deepEqual(cols("CREATE TABLE k2 (a TEXT DEFAULT 'C:\\\\', b INT, c TEXT DEFAULT 'D:\\\\', d INT);"), [['k2', 'a,b,c,d']]);
  const many = Array.from({ length: 60 }, (_, i) => `CREATE TABLE t${i} (\n  id INT,\n  note VARCHAR(40) DEFAULT 'user\\'s',\n  more INT\n);\n`).join('');
  const all = cols(many);
  assert.equal(all.length, 60);
  assert.ok(all.every(([, c]) => c === 'id,note,more'), JSON.stringify(all.filter(([, c]) => c !== 'id,note,more')));
  // Ein Apostroph in einem Namen in "…" oder `…` öffnet keinen Text. Die Namen selbst sind keine Spalten (nur Buchstaben,
  // Ziffern und _ zählen), die übrigen bleiben.
  assert.deepEqual(cols('CREATE TABLE m (\n  "user\'s" INT,\n  y INT,\n  z INT\n);'), [['m', 'y,z']]);
  assert.deepEqual(cols("CREATE TABLE m2 (\n  \"user's\" INT,\n  a TEXT DEFAULT 'p, q r',\n  \"owner's\" INT,\n  b INT,\n  c INT\n);"), [['m2', 'a,b,c']]);
  assert.deepEqual(cols("CREATE TABLE m3 (`user's` INT, a TEXT DEFAULT 'p, q r', `owner's` INT, b INT, c INT);"), [['m3', 'a,b,c']]);
});

test('Tabellen: kommt die Verfolgung der Anführungszeichen aus dem Takt, wird die Tabelle noch einmal ohne sie gelesen', () => {
  const cols = (sql: string) => cr.tablesIn('m.sql', sql).map((t) => [t.name, t.columns.map((c) => c.name).join(',')]);
  // PostgreSQL und SQLite kennen den Backslash nicht als Escape: 'C:\' endet am zweiten Apostroph. Der Leser nimmt „\'“ als
  // Zeichen im Text (MySQL), der Text bliebe bis zum Ende offen – auch bei zwei solchen Texten in einer Tabelle
  assert.deepEqual(cols("CREATE TABLE p (x TEXT DEFAULT 'C:\\', y INT, z INT);\nCREATE TABLE q (id INT);"), [['p', 'x,y,z'], ['q', 'id']]);
  assert.deepEqual(cols("CREATE TABLE p2 (x TEXT DEFAULT 'C:\\', y TEXT DEFAULT 'D:\\', z INT);"), [['p2', 'x,y,z']]);
  // Ein Apostroph in einem #-Kommentar (MySQL): Die Spalte hinter dem Kommentar bleibt. Die Zeile mit dem Kommentar selbst
  // (hier y) fehlt wie schon immer – „#“ kennt der Leser nicht als Kommentar.
  assert.deepEqual(cols("CREATE TABLE j (\n  x INT, # user's id\n  y INT,\n  z INT\n);"), [['j', 'x,z']]);
  // Ein Text, der nie schließt
  assert.deepEqual(cols("CREATE TABLE h (\n  x TEXT DEFAULT 'oops,\n  y INT,\n  z INT\n);\nCREATE TABLE i (id INT, k INT);"), [['h', 'x,y,z'], ['i', 'id,k']]);
  // Das zweite Lesen kostet höchstens noch einmal so viel und zählt mit: offene Tabellen mit offenem Text halten nicht auf
  cpuQuick('18.000 offene Tabellen, ein offener Text', () => cr.tablesIn('a.sql', `CREATE TABLE a ('${'CREATE TABLE x ('.repeat(18_000)}`), 500);
  cpuQuick('18.000 offene Tabellen mit Apostroph', () => cr.tablesIn('a.sql', "CREATE TABLE x ('".repeat(18_000)), 500);
});

test('Tabellen: das zweite Lesen zählt aufs Zeichenbudget der Datei – geprüft ohne Uhr', () => {
  // „CREATE TABLE tN ('xxx…“ ohne schließende Klammer und ohne schließendes Anführungszeichen wird zweimal TABLE_SPAN Zeichen
  // weit gelesen: mit Anführungszeichen (der Text bleibt offen) und ohne. Das Budget einer Datei ist ihre Länge plus
  // 10 × TABLE_SPAN. Die gewöhnliche Tabelle last dahinter wird nur gelesen, solange davon etwas übrig ist.
  const SPAN = cr.TABLE_SPAN;
  const last = 'CREATE TABLE last (id INT, name TEXT);';
  const sql = (k: number) => `${Array.from({ length: k }, (_, n) => `CREATE TABLE t${n} ('${'x'.repeat(SPAN)}`).join('')}${last}`;
  /** Was nach k offenen Tabellen vom Budget übrig ist, wenn jede `reads`-mal gelesen wird */
  const left = (k: number, reads: number) => sql(k).length + 10 * SPAN - k * reads * SPAN;
  let k = 1;
  while (left(k + 1, 2) > 0) k++; // die meisten offenen Tabellen, hinter denen last noch drankommt
  const found = (n: number) => cr.tablesIn('a.sql', sql(n)).map((t) => `${t.name}: ${t.columns.map((c) => c.name).join(',')}`);
  assert.ok(k >= 2 && left(1, 2) > 0, `k = ${k}`);
  assert.deepEqual([found(1), found(k)], [['last: id,name'], ['last: id,name']]);
  assert.deepEqual([found(k + 1), found(2 * k)], [[], []]);
  // Gegenprobe: Zählte nur das erste Lesen, bliebe auch hinter k + 1 und 2k offenen Tabellen noch Budget für last
  assert.ok(left(k + 1, 1) > 0 && left(2 * k, 1) > 0);
});

test('Kürzen: Namen, Pfade und lange README-Absätze werden nicht mitten in einem Zeichenpaar (Emoji, 𝐀) geschnitten', () => {
  const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  const g = cr.analyzeFiles([{ path: 'src/k.controller.ts', text: `${NEST}\n@Controller('${'a'.repeat(298)}😀zz')\nexport class K { @Get() ${'m'.repeat(119)}𝐀𝐀() {} }\n` }]);
  const k = g.files[0];
  assert.equal(k.symbols[1].name, `${'m'.repeat(119)}…`);
  assert.ok(!lone.test(k.routes[0].path) && k.routes[0].path.endsWith('…'), k.routes[0].path.slice(-5));
  // ein langer Absatz wird in Stücken gelesen: Das Stück endet vor dem Emoji, nicht in seiner Mitte
  assert.equal(cr.readReadme(`# T\n\nText <a${'x'.repeat(1994)}>a😀 Rest.\n`).desc, 'Text a 😀 Rest.');
});

test('Kommentare: <see cref="List<T>"/> – ein Tag mit „<“ in einer Angabe wird nicht erkannt und bleibt roh stehen (bekannte Lücke)', () => {
  // Angaben in einem Tag reichen nur bis zur nächsten spitzen Klammer, damit kein offenes „<see“ bis ans Textende läuft
  const g = cr.analyzeFiles([{ path: 'A.cs', text: 'public class A {\n  /// <summary>Liest <see cref="List<T>"/> ein.</summary>\n  public void Lies() {}\n  /// <see cref="List<T>"/> x\n  public void Zwei() {}\n}\n' }]);
  assert.deepEqual(g.files[0].symbols.map((s) => s.doc ?? '–'), ['–', 'Liest <see cref="List<T>"/> ein.', '<see cref="List<T>"/> x']);
});

test('Tabellen: Kommentare im CREATE TABLE erfinden keine Spalten, jede Spalte zählt einmal, höchstens 80 Tabellen je Datei', () => {
  // gebaut wie eine echte Migration: Kommentare mit Komma und Klammern zwischen den Spalten und Einschränkungen
  const sql = [
    'CREATE TABLE "push_abo" (',
    '    "id" UUID NOT NULL DEFAULT gen_random_uuid(),',
    '    "benutzer_id" UUID NOT NULL,',
    '    "endpoint" TEXT NOT NULL,',
    '    "p256dh" TEXT NOT NULL,',
    '    "auth" TEXT NOT NULL,',
    '    "geraet" TEXT,',
    '    "zuletzt_versandt_am" TIMESTAMPTZ(6),',
    '    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,',
    '    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,',
    '',
    '    CONSTRAINT "push_abo_pkey" PRIMARY KEY ("id"),',
    '    -- Push-Dienste sprechen nur https; die Länge begrenzt, was ein Browser schicken kann.',
    '    CONSTRAINT "push_abo_endpoint_https" CHECK ("endpoint" LIKE \'https://%\' AND length("endpoint") <= 2048),',
    '    -- Base64url: p256dh ist ein P-256-Punkt (65 Byte = 87 Zeichen), auth 16 Byte (22 Zeichen).',
    '    CONSTRAINT "push_abo_p256dh" CHECK ("p256dh" ~ \'^[A-Za-z0-9_-]{86,88}={0,2}$\'),',
    '    CONSTRAINT "push_abo_auth" CHECK ("auth" ~ \'^[A-Za-z0-9_-]{21,24}={0,2}$\')',
    ');',
    'CREATE TABLE b (',
    '  id INT, /* alt (a, b), was ein ) */ name TEXT,',
    '  name TEXT',
    ');',
  ].join('\n');
  const t = cr.tablesIn('m.sql', sql);
  assert.deepEqual(t.map((x) => [x.name, x.columns.map((c) => c.name).join(',')]), [
    ['push_abo', 'id,benutzer_id,endpoint,p256dh,auth,geraet,zuletzt_versandt_am,created_at,updated_at'],
    ['b', 'id,name'],
  ]);
  assert.equal(t[0].columns.length, 9);
  const many = cr.tablesIn('m.sql', Array.from({ length: 120 }, (_, i) => `CREATE TABLE t${i} (id INT);`).join('\n'));
  assert.deepEqual([many.length, many[79].name], [80, 't79']);
});
