// Tests für den Wissensgraphen (server/graph.ts, shared/graph.ts, Werkzeug get_knowledge_graph): `npm test`.
// Die Datenbank liegt in einem frischen Ordner – die echten Daten werden nie berührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-graph-test-'));
const { run, tx } = await import('../server/db.ts');
const { buildGraph, graphText, GraphError, missingNode } = await import('../server/graph.ts');
const { rememberOrigin } = await import('../server/activity.ts');
const { adjacency, findRoute, islands, neighborhood, PATH_MAX, shortestPath } = await import('../shared/graph.ts');
const { codePaths } = await import('../shared/structure.ts');
const { foldSearch } = await import('../shared/i18n-config.ts');

const now = Date.now();
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Spielestudio', 'inv0001', ?)", now);
run("INSERT INTO boards (id, team_id, name, color, created_at, updated_at) VALUES ('board01', 'team01', 'Projektkarte', 'blue', ?, ?)", now, now);
run("INSERT INTO boards (id, team_id, name, color, created_at, updated_at) VALUES ('board02', 'team01', 'Backend', 'green', ?, ?)", now + 1, now + 1);
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team02', 'Fremdes Team', 'inv0002', ?)", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board99', 'team02', 'Geheim', ?, ?)", now, now);

const put = (board: string, id: string, type: string, x: number, y: number, w: number, h: number, data: Record<string, unknown>, contentAt = now) =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)', board, id, type, x, y, w, h, JSON.stringify(data), now, contentAt);
const shape = (board: string, id: string, x: number, data: Record<string, unknown>) => put(board, id, 'shape', x, 0, 160, 80, data);
const line = (board: string, id: string, data: Record<string, unknown>) => put(board, id, 'line', 0, 0, 1, 1, data);

// ── Projektkarte: Rahmen „Außen“ ⊃ „Innen“, ein kleines Diagramm, Tabellen, lose Pfeile
put('board01', 'frame01', 'frame', 0, 0, 1200, 800, { title: 'Außen' });
put('board01', 'frame02', 'frame', 20, 40, 600, 400, { title: 'Innen' });
put('board01', 'auth01', 'shape', 50, 80, 160, 80, { text: 'Anmeldung', role: 'module', state: 'done', desc: 'Konten und Sitzungen', props: { code: 'server/auth.ts' }, verified: { name: 'Mia', at: now } }, now - 5000);
put('board01', 'api01', 'shape', 300, 80, 160, 80, { text: 'POST /auth/login', role: 'api', aiEdit: now });
put('board01', 'login01', 'shape', 700, 80, 160, 80, { text: 'Login-Seite', role: 'flow' });
put('board01', 'users01', 'entity', 2000, 0, 200, 150, { name: 'users' });
put('board01', 'sess01', 'entity', 2300, 0, 200, 150, { name: 'sessions' });
shape('board01', 'old01', 2600, { text: 'Altes Login', role: 'module' });
put('board01', 'note02', 'note', 2900, 0, 200, 150, { text: 'Hinweis zum Login' });
shape('board01', 'empty01', 3200, {});
put('board01', 'note03', 'note', 3500, 0, 200, 150, { text: 'Ziel-Notiz' });
shape('board01', 'pay01', 3800, { text: 'Bezahlung', role: 'module' });
shape('board01', 'ui01', 4100, { text: 'UI', role: 'module' });
put('board01', 'x1', 'note', 4400, 0, 200, 150, { text: 'Notiz eins' });
for (let i = 1; i <= 5; i++) shape('board01', `lg${i}`, 4700 + i * 300, { text: 'Login', role: 'module' });
put('board01', 'draw01', 'draw', 6500, 0, 100, 100, { pts: [[0, 0], [10, 10]] });
put('board01', 'loose01', 'note', 6800, 0, 200, 150, { text: '   ' });
line('board01', 'line01', { from: 'login01', to: 'api01', rel: 'calls', arrow: true, title: 'calls' });
line('board01', 'line02', { from: 'auth01', to: 'api01', rel: 'depends', arrow: true });
line('board01', 'line03', { from: 'auth01', to: 'users01' });
line('board01', 'line04', { from: 'users01', to: 'sess01', cardA: 'one', cardB: 'many' });
line('board01', 'line05', { from: 'old01', to: 'auth01', rel: 'replaces', arrow: true, title: 'wird abgelöst' });
line('board01', 'line06', { from: 'note02', to: 'login01', arrow: true, dash: true });
line('board01', 'line07', { from: 'api01', to: 'gone01' }); // Ziel gelöscht
line('board01', 'line08', { from: 'api01' }); // loses Ende
line('board01', 'line09', { from: 'api01', to: 'api01' }); // Schleife
line('board01', 'line10', { from: 'api01', to: 'draw01' }); // auf eine Zeichnung
line('board01', 'line11', { from: 'empty01', to: 'note03', arrow: true });
line('board01', 'line12', { from: 'empty01', to: 'frame02' });
line('board01', 'line13', { from: 'line01', to: 'api01', arrow: true }); // Pfeil auf einen Pfeil

// ── Backend: gleiche Namen wie auf der Projektkarte
shape('board02', 'auth02', 0, { text: 'Anmeldung', role: 'module' });
shape('board02', 'iface02', 300, { text: 'Anmeldung', role: 'api' });
shape('board02', 'svc02', 600, { text: 'Sitzungsspeicher', role: 'module' });
shape('board02', 'ui02', 900, { text: 'UI', role: 'module' });
put('board02', 'x1', 'note', 1200, 0, 200, 150, { text: 'Notiz zwei' });
for (let i = 6; i <= 9; i++) shape('board02', `lg${i}`, 1500 + i * 300, { text: 'Login', role: 'module' });
line('board02', 'line21', { from: 'auth02', to: 'svc02', rel: 'reads', arrow: true });

// ── Fremdes Team: darf nie auftauchen, auch nicht über „gleicher Name“
shape('board99', 'sec01', 0, { text: 'Anmeldung', role: 'module' });
shape('board99', 'sec02', 300, { text: 'Geheimprojekt', role: 'module' });
line('board99', 'line99', { from: 'sec01', to: 'sec02', rel: 'calls', arrow: true });

const ids = (g: { nodes: { id: string }[] }) => g.nodes.map((n) => n.id);
const node = (g: { nodes: any[] }, id: string) => g.nodes.find((n) => n.id === id);
const edge = (g: { edges: any[] }, id: string) => g.edges.find((e) => e.id === id);

test('1 Knoten: Bausteine, mit „all“ auch Notizen und Bilder mit Titel – nie Zeichnung, Leeres, Rahmen ohne Pfeil', () => {
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team03', 'Klassen', 'inv0003', ?)", now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board03', 'team03', 'Alles', ?, ?)", now, now);
  shape('board03', 'mod001', 0, { text: 'Modul A', role: 'module' });
  put('board03', 'ent001', 'entity', 300, 0, 200, 150, { name: 'orders' });
  put('board03', 'notet1', 'note', 600, 0, 200, 150, { text: 'Eine Notiz' });
  put('board03', 'draw01', 'draw', 900, 0, 100, 100, { pts: [] });
  put('board03', 'notee1', 'note', 1200, 0, 200, 150, { text: '  ' });
  shape('board03', 'shpe01', 1500, {});
  put('board03', 'imgn01', 'image', 1800, 0, 200, 150, { name: 'foto.png' });
  put('board03', 'imgt01', 'image', 2100, 0, 200, 150, { title: 'Startbildschirm', name: 'start.png' });
  put('board03', 'imgd01', 'image', 2400, 0, 200, 150, { name: 'skizze.png', desc: 'Erste Skizze' });
  put('board03', 'frm001', 'frame', 3000, 0, 400, 300, { title: 'Rahmen ohne Pfeil' });
  const core = buildGraph('team03');
  assert.deepEqual(ids(core), ['board03:ent001', 'board03:mod001']);
  assert.ok(core.nodes.every((n) => n.core));
  const everything = buildGraph('team03', { scope: 'all' });
  assert.deepEqual(ids(everything), ['board03:ent001', 'board03:imgd01', 'board03:imgt01', 'board03:mod001', 'board03:notet1']);
  assert.equal(node(everything, 'board03:imgt01').name, 'Startbildschirm');
  // Ein Bild mit Beschreibung, aber ohne Titel, zeigt den Dateinamen
  assert.equal(node(everything, 'board03:imgd01').name, 'skizze.png');
  assert.equal(node(everything, 'board03:notet1').core, false);
});

test('2 Gleiche Element-ID auf zwei Bereichen ergibt zwei Knoten', () => {
  const g = buildGraph('team01', { scope: 'all' });
  assert.equal(node(g, 'board01:x1').name, 'Notiz eins');
  assert.equal(node(g, 'board02:x1').name, 'Notiz zwei');
  assert.equal(node(g, 'board02:x1').item, 'x1');
});

test('3 Kante mit Verbindungs-Art, Legende in der Sprache der Anfrage', () => {
  const g = buildGraph('team01');
  const e = edge(g, 'board01:line01');
  assert.deepEqual([e.from, e.to, e.rel, e.arrow], ['board01:login01', 'board01:api01', 'calls', true]);
  assert.equal(g.relations[0].name, 'calls');
  assert.deepEqual(g.relations.map((r) => r.id), ['calls', 'reads', 'depends', 'replaces']);
  const de = buildGraph('team01', { lang: 'de' });
  assert.equal(de.relations[0].name, 'ruft auf');
  assert.equal(de.kinds.find((k) => k.id === 'module')!.name, 'Modul');
});

test('4 Gestrichelt: gestrichelte Verbindungs-Art und eigener gestrichelter Pfeil', () => {
  const g = buildGraph('team01');
  assert.equal(edge(g, 'board01:line05').dashed, true);
  assert.equal(edge(g, 'board01:line06').dashed, true);
  assert.equal(edge(g, 'board01:line01').dashed, false);
});

test('5 Lose Pfeile, Pfeile auf Gelöschtes, Schleifen, auf Zeichnungen und auf Pfeile zählen nicht', () => {
  const g = buildGraph('team01', { scope: 'all' });
  for (const id of ['line07', 'line08', 'line09', 'line10', 'line13']) assert.equal(edge(g, `board01:${id}`), undefined);
  assert.equal(g.counts.danglingLines, 5);
  assert.equal(node(g, 'board01:draw01'), undefined);
  // Ein Pfeil wird nie zum Knoten – auch nicht, wenn ein anderer Pfeil auf ihn zeigt
  assert.ok(g.nodes.every((n) => n.type !== 'line'));
  assert.equal(node(g, 'board01:line01'), undefined);
});

test('6 Pfeil von einer leeren Form: die Form wird Knoten, die Kante bleibt', () => {
  const g = buildGraph('team01');
  const n = node(g, 'board01:empty01');
  assert.deepEqual([n.name, n.type, n.core, n.degree], ['', 'shape', true, 2]);
  assert.ok(edge(g, 'board01:line11'));
  assert.equal(node(g, 'board01:note03').core, true);
});

test('7 Pfeil auf einen Rahmen: der Rahmen ist Knoten', () => {
  const g = buildGraph('team01');
  const n = node(g, 'board01:frame02');
  assert.deepEqual([n.type, n.name, n.group], ['frame', 'Innen', 'Außen']);
  assert.equal(node(g, 'board01:frame01'), undefined);
});

test('8 Rahmen eines Knotens: der kleinste umgebende', () => {
  const g = buildGraph('team01');
  assert.equal(node(g, 'board01:auth01').group, 'Innen');
  assert.equal(node(g, 'board01:login01').group, 'Außen');
  assert.equal(node(g, 'board01:users01').group, undefined);
});

test('9 Beschriftung nur, wenn sie nicht der Name der Art ist; Kardinalität bei ER-Beziehungen', () => {
  const g = buildGraph('team01');
  assert.equal(edge(g, 'board01:line01').label, undefined);
  assert.equal(edge(g, 'board01:line05').label, 'wird abgelöst');
  // Auch auf Deutsch gilt der englische Name der Art nicht als eigene Beschriftung
  assert.equal(edge(buildGraph('team01', { lang: 'de' }), 'board01:line01').label, undefined);
  const er = edge(g, 'board01:line04');
  assert.deepEqual([er.card, er.label, er.rel], ['1:n', undefined, undefined]);
});

test('10 Grad zählt nur echte Pfeile', () => {
  const g = buildGraph('team01');
  assert.equal(node(g, 'board01:auth01').degree, 3);
  assert.equal(node(g, 'board02:auth02').degree, 1);
  assert.equal(node(g, 'board01:pay01').degree, 0);
});

test('11 Gleicher Name: gleiche Art auf mehreren Bereichen, nicht bei anderer Art, kurzen Namen oder großen Gruppen', () => {
  const g = buildGraph('team01');
  const derived = g.edges.filter((e) => e.derived);
  assert.equal(derived.length, 1);
  assert.deepEqual(derived[0], {
    id: 'same:board01:auth01|board02:auth02', from: 'board01:auth01', to: 'board02:auth02', arrow: false, dashed: true, derived: 'same_name',
  });
  assert.equal(g.counts.derived, 1);
  assert.equal(buildGraph('team01', { sameName: false }).edges.filter((e) => e.derived).length, 0);
});

test('11b Gleicher Name: Art gehört zum Schlüssel, ein Vertreter je Bereich, Grenzen bei 8 Elementen und 3 Zeichen', () => {
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team05', 'Namen', 'inv0005', ?)", now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b5a', 'team05', 'Eins', ?, ?)", now, now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b5b', 'team05', 'Zwei', ?, ?)", now + 1, now + 1);
  let x = 0;
  const mod = (board: string, id: string, text: string, role = 'module') => shape(board, id, (x += 300), { text, role });
  // Andere Art auf dem anderen Bereich: keine Linie
  mod('b5a', 'kasse1', 'Kasse');
  mod('b5b', 'kasse2', 'Kasse', 'api');
  // Nur auf einem Bereich (zweimal): keine Linie
  mod('b5a', 'lager1', 'Lager');
  mod('b5a', 'lager2', 'Lager');
  // Je zweimal auf beiden Bereichen: genau eine Linie zwischen den ersten (Vertreter je Bereich)
  mod('b5a', 'vers1', 'Versand');
  mod('b5a', 'vers2', 'Versand');
  mod('b5b', 'vers3', 'Versand');
  mod('b5b', 'vers4', 'Versand');
  // Genau 8 Elemente: zählt noch
  for (let i = 1; i <= 8; i++) mod(i <= 4 ? 'b5a' : 'b5b', `best${i}`, 'Bestellung');
  // 3 Zeichen: zählen
  mod('b5a', 'abo1', 'Abo');
  mod('b5b', 'abo2', 'Abo');
  const derived = buildGraph('team05').edges.filter((e) => e.derived).map((e) => e.id).sort();
  assert.deepEqual(derived, ['same:b5a:abo1|b5b:abo2', 'same:b5a:best1|b5b:best5', 'same:b5a:vers1|b5b:vers3']);
});

test('12 Umgebung eines Elements: Tiefe 1 und 2', () => {
  const one = buildGraph('team01', { focus: 'board01:api01' });
  assert.deepEqual(one.focus, { id: 'board01:api01', depth: 1 });
  assert.deepEqual(one.nodes.map((n) => [n.id, n.hop]), [['board01:api01', 0], ['board01:auth01', 1], ['board01:login01', 1]]);
  assert.deepEqual(one.edges.map((e) => e.id), ['board01:line01', 'board01:line02']);
  const two = buildGraph('team01', { focus: 'board01:api01', depth: 2 });
  const hop2 = two.nodes.filter((n) => n.hop === 2).map((n) => n.id);
  assert.deepEqual(hop2, ['board01:note02', 'board01:old01', 'board01:users01', 'board02:auth02']);
  assert.ok(two.edges.some((e) => e.derived));
  assert.equal(two.counts.nodes, 7);
});

test('13 Fokus auflösen: mehrdeutige ID, unbekannt, exakter Name', () => {
  assert.throws(() => buildGraph('team01', { focus: 'x1', scope: 'all' }), (err: Error) =>
    err instanceof GraphError && /board01:x1/.test(err.message) && /board02:x1/.test(err.message) && /give it as boardId:itemId/.test(err.message));
  assert.throws(() => buildGraph('team01', { focus: 'nichtda' }), /No item “nichtda” in the knowledge graph/);
  assert.throws(() => buildGraph('team01', { focus: 'Anmeldung' }), /matches several items/);
  const byName = buildGraph('team01', { focus: 'anmeldung', boardId: 'board01' });
  assert.equal(byName.focus!.id, 'board01:auth01');
  assert.equal(buildGraph('team01', { focus: 'login01' }).focus!.id, 'board01:login01');
});

test('14 Weg über drei Kanten, eine gegen die Pfeilrichtung; mit Pfeilrichtung keiner', () => {
  const g = buildGraph('team01', { focus: 'board01:login01', to: 'board01:users01' });
  assert.equal(g.path!.found, true);
  assert.deepEqual(g.path!.steps, [
    { node: 'board01:login01' },
    { node: 'board01:api01', edge: 'board01:line01', forward: true },
    { node: 'board01:auth01', edge: 'board01:line02', forward: false },
    { node: 'board01:users01', edge: 'board01:line03', forward: true },
  ]);
  assert.deepEqual(g.focus, { id: 'board01:login01', depth: 0 });
  assert.equal(g.nodes.length, 4);
  assert.deepEqual(g.edges.map((e) => e.id), ['board01:line01', 'board01:line02', 'board01:line03']);
  const directed = buildGraph('team01', { focus: 'board01:login01', to: 'board01:users01', directed: true });
  assert.equal(directed.path!.found, false);
  assert.deepEqual(directed.path!.islands, { from: 7, to: 7, same: true });
  assert.equal(directed.edges.length, 0);
});

test('15 Weg zwischen zwei Inseln: keiner, mit den Inselgrößen', () => {
  const g = buildGraph('team01', { focus: 'board01:empty01', to: 'board01:login01' });
  assert.equal(g.path!.found, false);
  assert.deepEqual(g.path!.islands, { from: 3, to: 7, same: false });
  assert.deepEqual(ids(g).sort(), ['board01:empty01', 'board01:login01']);
});

test('16 Filter nach Arten; unbekannte Art ist ein Fehler mit den möglichen Namen', () => {
  const g = buildGraph('team01', { roles: ['Module'] });
  assert.ok(g.nodes.length > 0 && g.nodes.every((n) => n.kind === 'module'));
  const withFocus = buildGraph('team01', { roles: ['Module'], focus: 'board01:api01' });
  assert.ok(ids(withFocus).includes('board01:api01'));
  assert.throws(() => buildGraph('team01', { roles: ['Quatsch'] }), (err: Error) =>
    err instanceof GraphError && /Unknown item type “Quatsch”\. Possible: App, Module, Interface/.test(err.message));
});

test('17 Begrenzen: die am stärksten verbundenen, nur Kanten zwischen ihnen', () => {
  const full = buildGraph('team01');
  assert.equal(full.counts.nodes, 25);
  const g = buildGraph('team01', { limit: 2 });
  assert.deepEqual(ids(g), ['board01:api01', 'board01:auth01']);
  assert.equal(g.counts.truncated, true);
  assert.equal(g.counts.totalNodes, 25);
  assert.deepEqual(g.edges.map((e) => e.id), ['board01:line02']);
  assert.equal(full.counts.truncated, false);
  // Gleichstand beim Grad (2): Knoten mit Art vor solchen ohne – empty01 (ohne Art) liegt in der Server-Reihenfolge vor login01
  assert.deepEqual(ids(buildGraph('team01', { limit: 3 })), ['board01:api01', 'board01:auth01', 'board01:login01']);
  // Mit Fokus zählt der Abstand vor dem Grad: der Fokus bleibt, Nachbarn mit hop 1 vor Knoten mit höherem Grad weiter weg
  const near = buildGraph('team01', { focus: 'board01:note02', depth: 2, limit: 2 });
  assert.deepEqual(near.nodes.map((n) => [n.id, n.hop]), [['board01:login01', 1], ['board01:note02', 0]]);
  assert.equal(near.counts.truncated, true);
  const far = buildGraph('team01', { focus: 'board01:note02', depth: 3, limit: 3 });
  assert.deepEqual(far.nodes.map((n) => n.id).sort(), ['board01:api01', 'board01:login01', 'board01:note02']);
  assert.doesNotThrow(() => graphText(far, 'team01'));
});

test('18 Team-Grenze: nichts aus einem fremden Team', () => {
  for (const g of [buildGraph('team01', { scope: 'all' }), buildGraph('team01', { focus: 'board01:auth01', depth: 3 })]) {
    assert.ok(g.nodes.every((n) => n.board !== 'board99'));
    assert.ok(g.edges.every((e) => !e.id.includes('board99')));
  }
  assert.throws(() => buildGraph('team01', { focus: 'board99:sec01' }), /No item/);
  assert.equal(buildGraph('team01', { boardId: 'board99' }).nodes.length, 0);
  assert.deepEqual(ids(buildGraph('team02')), ['board99:sec01', 'board99:sec02']);
});

test('19 Prüfstand am Knoten', () => {
  const g = buildGraph('team01');
  assert.equal(node(g, 'board01:auth01').check, 'verified');
  assert.equal(node(g, 'board01:api01').check, 'unverifiedAi');
  assert.equal(node(g, 'board01:login01').check, undefined);
  // Dazu Art, Status, Beschreibung und Code-Pfade
  const n = node(g, 'board01:auth01');
  assert.deepEqual([n.kind, n.state, n.about, n.code], ['module', 'done', 'Konten und Sitzungen', ['server/auth.ts']]);
});

test('20 Inseln, größte Insel, ohne Verbindung, zentrale Bausteine', () => {
  const g = buildGraph('team01');
  assert.equal(g.counts.islands, 3);
  assert.equal(g.counts.largestIsland, 7);
  assert.equal(g.counts.isolated, 13);
  assert.equal(g.counts.edges, 9);
  assert.equal(g.hubs.length, 10);
  assert.deepEqual(g.hubs.slice(0, 5), ['board01:auth01', 'board01:empty01', 'board01:login01', 'board01:api01', 'board01:users01']);
  assert.deepEqual(g.boards.map((b) => [b.id, b.nodes]), [['board01', 17], ['board02', 8]]);
});

test('21 Text für KIs: Überblick, Kürzung, Umgebung und Weg', () => {
  rememberOrigin('https://incuzio.test');
  const text = graphText(buildGraph('team01'), 'team01');
  assert.match(text, /^Knowledge graph of “Spielestudio”: 25 items, 9 connections \(\+1 derived: same name on several boards\) on 2 boards\./);
  assert.match(text, /\nIslands: 3 \(largest: 7 items\) · Not connected: 13 items with a type\./);
  assert.match(text, /\nHubs: Anmeldung \[board01:auth01\] 3 · Shape \[board01:empty01\] 2/);
  assert.match(text, /\n## Projektkarte \[board01\]\n/);
  assert.match(text, /\n- Login-Seite \[login01\] · Flow · frame “Außen”\n {2}→ calls → POST \/auth\/login \[api01\]/);
  assert.match(text, /\n- Anmeldung \[auth01\] · Module · done · verified · frame “Innen” · code: server\/auth\.ts\n {2}→ depends on → POST \/auth\/login \[api01\]\n {2}— connected — users \[users01\]\n {2}≡ same name → Anmeldung \[board02:auth02\] \(Backend\)/);
  assert.match(text, /\n- users \[users01\] · Table\n {2}— 1:n — sessions \[sess01\]/);
  assert.match(text, /\nNot connected: Login \[lg1\] \(Module\)/);
  assert.match(text, /\nOpen in the app: https:\/\/incuzio\.test\/t\/team01\/graph$/);
  assert.doesNotMatch(text, /Truncated/);
  assert.match(graphText(buildGraph('team01', { limit: 2 }), 'team01'), /\(Truncated: the 2 most connected of 25 items\. Narrow it down with board_id, roles or focus\.\)/);

  const around = graphText(buildGraph('team01', { focus: 'board01:api01', depth: 2 }), 'team01');
  assert.match(around, /^Neighborhood of “POST \/auth\/login” \[board01:api01\] · Interface · unverified \(AI\) · frame “Innen” – 2 steps: 7 items, 5 connections \(\+1 derived/);
  assert.match(around, /\nStep 1 \(2\):\n- Anmeldung \[board01:auth01\] .* – via Anmeldung → depends on → POST \/auth\/login\n- Login-Seite \[board01:login01\] .* – via Login-Seite → calls → POST \/auth\/login\n/);
  assert.match(around, /- Anmeldung \[board02:auth02\] · Module · board “Backend” – via Anmeldung ≡ same name ≡ Anmeldung/);
  assert.match(around, /\nOpen in the app: https:\/\/incuzio\.test\/t\/team01\/graph\?node=board01%3Aapi01$/);

  const way = graphText(buildGraph('team01', { focus: 'board01:login01', to: 'board01:users01' }), 'team01');
  assert.match(way, /^Path from “Login-Seite” to “users” – 3 steps:\nLogin-Seite \[board01:login01\] —calls→ POST \/auth\/login \[board01:api01\] ←depends on— Anmeldung \[board01:auth01\] —connected— users \[board01:users01\]\n/);
  const none = graphText(buildGraph('team01', { focus: 'board01:empty01', to: 'board01:login01' }), 'team01');
  assert.match(none, /^No connection between “Shape” \[board01:empty01\] and “Login-Seite” \[board01:login01\] within 8 steps – “Shape” is in an island of 3 items, “Login-Seite” is in an island of 7 items\./);
  const blocked = graphText(buildGraph('team01', { focus: 'board01:login01', to: 'board01:users01', directed: true }), 'team01');
  assert.match(blocked, /^No connection between .* within 8 steps following the arrow direction\.\n/);
});

test('22 Werkzeug get_knowledge_graph: Adressen, Markdown, Fehler, Grenzen, Sprache', async () => {
  rememberOrigin('https://incuzio.test');
  const { runTool } = await import('../server/ai-tools.ts');
  const ctx = (lang = 'en') => ({ teamId: 'team01', boardId: '', userId: null, actor: 'Bot (API)', via: 'api' as const, images: { count: 0, bytes: 0 }, lang });
  const out = await runTool('get_knowledge_graph', {}, ctx());
  assert.equal(out.error, undefined);
  const data = out.data as any;
  assert.ok(data.nodes[0].url.startsWith('https://incuzio.test/t/team01/b/'));
  assert.equal(data.nodes[0].url, 'https://incuzio.test/t/team01/b/board01?item=api01');
  assert.equal(data.markdown, out.content);
  assert.equal(data.graphUrl, 'https://incuzio.test/t/team01/graph');
  assert.equal(out.summary, 'Read the knowledge graph');
  assert.equal((await runTool('get_knowledge_graph', { board_id: 'board99' }, ctx())).error, true);
  assert.equal((await runTool('get_knowledge_graph', { scope: 'xyz' }, ctx())).error, true);
  const noFocus = await runTool('get_knowledge_graph', { to: 'board01:api01' }, ctx());
  assert.equal(noFocus.error, true);
  assert.match(String(noFocus.content), /Give `focus` together with `to`/);
  const unknown = await runTool('get_knowledge_graph', { focus: 'nichtda' }, ctx());
  assert.equal(unknown.error, true);
  assert.match(String(unknown.content), /No item “nichtda”/);
  const deep = await runTool('get_knowledge_graph', { depth: 9, focus: 'board01:api01' }, ctx('de'));
  assert.equal((deep.data as any).focus.depth, 3);
  assert.equal(deep.summary, 'Umgebung von „POST /auth/login“ gelesen');
  assert.equal((deep.data as any).graphUrl, 'https://incuzio.test/t/team01/graph?node=board01%3Aapi01');
  assert.equal((await runTool('get_knowledge_graph', {}, ctx('de'))).summary, 'Wissensgraph gelesen');
  const way = await runTool('get_knowledge_graph', { focus: 'board01:login01', to: 'board01:users01' }, ctx('de'));
  assert.equal(way.summary, 'Weg mit 3 Schritten gefunden');
  const noWay = await runTool('get_knowledge_graph', { focus: 'board01:login01', to: 'board01:users01', directed: true }, ctx('tr'));
  assert.equal(noWay.summary, 'Bağlantı bulunamadı');
  const board = await runTool('get_knowledge_graph', { board_id: 'board02', limit: 1 }, ctx());
  assert.deepEqual((board.data as any).nodes.map((n: any) => n.id), ['board02:auth02']);
});

test('23 MCP: incuzio_get_knowledge_graph nur lesend, ohne Pflicht-Bereich, auch ohne Löschrecht', async () => {
  const { mcpToolDocs, mcpInstructions } = await import('../server/mcp.ts');
  const tool = mcpToolDocs().find((t) => t.name === 'incuzio_get_knowledge_graph');
  assert.ok(tool);
  assert.equal(tool!.annotations.readOnlyHint, true);
  assert.equal(tool!.annotations.idempotentHint, true);
  assert.ok(!(tool!.schema.required ?? []).includes('board_id'));
  assert.equal(tool!.needsDelete, false);
  // Verweise auf andere Werkzeuge tragen das Präfix
  assert.match(tool!.description, /incuzio_get_item/);
  assert.match(mcpInstructions(), /incuzio_get_knowledge_graph shows how the items of all boards are connected/);
});

test('24 Leistung: 15 Bereiche mit je 330 Elementen und 1 500 Pfeilen', () => {
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team04', 'Groß', 'inv0004', ?)", now);
  const roles = ['module', 'api', 'store', 'flow', 'decision', 'goal'];
  tx(() => {
    for (let b = 0; b < 15; b++) {
      const board = `big${String(b).padStart(3, '0')}`;
      run('INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', board, 'team04', `Bereich ${b}`, now + b, now + b);
      put(board, 'frame0', 'frame', 0, 0, 20000, 20000, { title: `Rahmen ${b}` });
      for (let i = 0; i < 330; i++) {
        const data = i % 3 === 0 ? { text: `Notiz ${b}-${i}` } : { text: `Baustein ${i % 40}`, role: roles[i % roles.length], desc: 'Etwas Text dazu.', props: { code: `src/m${i}.ts` } };
        put(board, `it${String(i).padStart(4, '0')}`, i % 3 === 0 ? 'note' : 'shape', (i % 30) * 200, Math.floor(i / 30) * 150, 160, 80, data);
      }
      for (let k = 0; k < 100; k++) {
        line(board, `ln${String(k).padStart(4, '0')}`, { from: `it${String((k * 7) % 330).padStart(4, '0')}`, to: `it${String((k * 13 + 5) % 330).padStart(4, '0')}`, rel: 'calls', arrow: true });
      }
    }
  });
  const t0 = performance.now();
  const g = buildGraph('team04', { limit: 5000 });
  const ms = performance.now() - t0;
  const t1 = performance.now();
  const everything = buildGraph('team04', { scope: 'all', limit: 5000 });
  const msAll = performance.now() - t1;
  console.log(`buildGraph: ${g.counts.nodes} Knoten, ${g.counts.edges} Kanten, ${g.counts.derived} abgeleitet in ${ms.toFixed(0)} ms; scope all ${everything.counts.nodes} Knoten in ${msAll.toFixed(0)} ms`);
  assert.equal(everything.counts.nodes, 15 * 330);
  assert.ok(ms < 1000, `buildGraph dauerte ${ms} ms`);
  assert.ok(msAll < 1000, `buildGraph (all) dauerte ${msAll} ms`);
});

test('25 Algorithmen: Nachbarschaft, kürzester Weg (gerichtet und ungerichtet, Höchstlänge), Inseln, ohne Abgeleitete', () => {
  const E = [
    { id: 'e1', from: 'a', to: 'b', arrow: true },
    { id: 'e2', from: 'b', to: 'c', arrow: true },
    { id: 'e3', from: 'c', to: 'd', arrow: false },
    { id: 'e4', from: 'd', to: 'x', arrow: false, derived: 'same_name' as const },
  ];
  const adj = adjacency(E);
  assert.deepEqual([...neighborhood(adj, 'b', 1)].map(([id, v]) => [id, v.hop]), [['b', 0], ['a', 1], ['c', 1]]);
  assert.deepEqual(neighborhood(adj, 'b', 1).get('c')!.via, { from: 'b', to: 'c', edge: 'e2', forward: true });
  const ad = shortestPath(adj, 'a', 'd')!;
  assert.deepEqual(ad.nodes, ['a', 'b', 'c', 'd']);
  assert.equal(shortestPath(adj, 'a', 'd', 2), null);
  assert.equal(PATH_MAX, 8);
  // Gegen die Pfeilrichtung: ungerichtet ja (forward false), gerichtet nein; Linie ohne Spitze gilt in beide Richtungen
  assert.deepEqual(shortestPath(adj, 'c', 'a')!.hops.map((h) => h.forward), [false, false]);
  const directed = adjacency(E, { directed: true });
  assert.equal(shortestPath(directed, 'c', 'a'), null);
  assert.deepEqual(shortestPath(directed, 'd', 'c')!.nodes, ['d', 'c']);
  assert.deepEqual(shortestPath(directed, 'x', 'd')!.nodes, ['x', 'd']);
  // Ohne abgeleitete Kanten ist x nicht erreichbar
  assert.equal(shortestPath(adjacency(E, { derived: false }), 'a', 'x'), null);
  assert.deepEqual(shortestPath(adj, 'a', 'x')!.nodes, ['a', 'b', 'c', 'd', 'x']);
  assert.deepEqual(shortestPath(adj, 'a', 'a'), { nodes: ['a'], hops: [] });
  // Inseln über die echten Kanten; einzelne Knoten sind Inseln der Größe 1
  const isl = islands(['a', 'b', 'c', 'd', 'x', 'y'], E.filter((e) => !e.derived));
  assert.deepEqual(isl.sizes, [4, 1, 1]);
  assert.deepEqual([isl.of.get('a'), isl.of.get('d'), isl.of.get('x'), isl.of.get('y')], [0, 0, 1, 2]);
  // Deterministisch
  assert.deepEqual(shortestPath(adjacency(E), 'a', 'x'), shortestPath(adjacency(E), 'a', 'x'));
  assert.deepEqual([...neighborhood(adjacency(E), 'a', 3)], [...neighborhood(adjacency(E), 'a', 3)]);
  // Höchstlänge genau: eine Kette mit 8 Kanten wird gefunden, eine mit 9 nicht
  const chain = Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, from: `n${i}`, to: `n${i + 1}`, arrow: true }));
  assert.equal(shortestPath(adjacency(chain), 'n0', 'n8')!.hops.length, 8);
  assert.equal(shortestPath(adjacency(chain), 'n0', 'n9'), null);
});

// ── Filter-Probe: „Kern“ hat zwei Pfeile, beide zu Schnittstellen; „Bezahlung“ gibt es auf beiden Bereichen ohne Pfeil
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team06', 'Filter', 'inv0006', ?)", now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b6a', 'team06', 'Eins', ?, ?)", now, now);
run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b6b', 'team06', 'Zwei', ?, ?)", now + 1, now + 1);
shape('b6a', 'pay1', 0, { text: 'Bezahlung', role: 'module' });
shape('b6b', 'pay2', 0, { text: 'Bezahlung', role: 'module' });
shape('b6a', 'mod1', 300, { text: 'Kern', role: 'module' });
shape('b6a', 'api1', 600, { text: 'Schnitt', role: 'api' });
shape('b6a', 'api2', 900, { text: 'Schnitt zwei', role: 'api' });
line('b6a', 'l1', { from: 'mod1', to: 'api1', arrow: true });
line('b6a', 'l2', { from: 'api2', to: 'mod1', arrow: true });
shape('b6a', 'mod2', 1200, { text: 'Andere', role: 'module' });

test('43 Text für KIs: „keine Verbindung“ nur, wenn es wirklich keine gibt – sonst sagt er, was der Filter ausblendet', () => {
  // Weg mit roles: Kern liegt im Filter allein, hat aber zwei Pfeile
  const way = buildGraph('team06', { roles: ['Module'], focus: 'b6a:mod1', to: 'b6a:mod2' });
  assert.deepEqual(way.filter, { roles: ['Module'], sameName: true, board: null, sameNameLinks: { 'b6a:mod1': 0, 'b6a:mod2': 0 } });
  const wayText = graphText(way, 'team06');
  assert.match(wayText, /– “Kern” is not connected to anything inside the filter \(roles: Module; its 2 arrows lead to items outside it\), “Andere” has no connection at all\./);
  assert.doesNotMatch(wayText, /“Kern” has no connection at all/);
  // Weg von einem Element, das nur über „gleicher Name“ verbunden ist
  assert.match(graphText(buildGraph('team06', { focus: 'b6a:pay1', to: 'b6a:mod2' }), 'team06'),
    /– “Bezahlung” has no arrow and is only linked by same name to an item on another board, “Andere” has no connection at all\./);
  // Umgebung mit roles: die Pfeile führen aus dem Filter hinaus
  const around = graphText(buildGraph('team06', { roles: ['Module'], focus: 'b6a:mod1' }), 'team06');
  assert.match(around, /\nNothing within this filter \(roles: Module\) is connected to it – its 2 arrows lead to items outside the filter\./);
  assert.doesNotMatch(around, /Nothing is connected/);
  // Umgebung ohne „gleicher Name“: die Linie gibt es, sie ist nur ausgeschaltet
  const same = buildGraph('team06', { focus: 'b6a:pay1', sameName: false });
  assert.equal(same.filter!.sameNameLinks['b6a:pay1'], 1);
  assert.match(graphText(same, 'team06'), /\nNothing within this filter \(same_name off\) is connected to it – its same-name link to an item on another board is hidden by the filter\./);
  // Wirklich nichts – und mit board_id keine Aussage über andere Bereiche
  assert.match(graphText(buildGraph('team06', { focus: 'b6a:mod2' }), 'team06'), /\nNothing is connected to it – no arrow and no item with the same name on another board\./);
  const oneBoard = graphText(buildGraph('team06', { focus: 'b6a:pay1', boardId: 'b6a' }), 'team06');
  assert.match(oneBoard, /\nNo arrow is attached to it \(only this board was read – items with the same name on other boards were not checked\)\./);
  // Gekürzt: das sagt der Hinweis am Ende, nicht „nichts verbunden“
  const cut = graphText(buildGraph('team06', { focus: 'b6a:mod1', limit: 1 }), 'team06');
  assert.doesNotMatch(cut, /Nothing/);
  assert.match(cut, /\(Truncated: the 1 closest of 3 items\./);
  // Ohne Fokus gibt es keinen Filter-Block
  assert.equal(buildGraph('team06').filter, undefined);
});

test('44 Lange Namen: Fokus per vollem Titel, „gleicher Name“ vergleicht den ungekürzten Namen', () => {
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team07', 'Lang', 'inv0007', ?)", now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b7a', 'team07', 'Eins', ?, ?)", now, now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b7b', 'team07', 'Zwei', ?, ?)", now + 1, now + 1);
  const redis = 'Entscheidung: Wir speichern Sitzungen serverseitig in SQLite statt in Redis';
  const browser = 'Entscheidung: Wir speichern Sitzungen serverseitig in SQLite statt im Browser';
  const gzip = 'Entscheidung: Große Antworten gehen gzip-komprimiert raus, wenn der Aufrufer das annimmt';
  shape('b7a', 'dec1', 0, { text: redis, role: 'decision' });
  shape('b7a', 'dec3', 300, { text: browser, role: 'decision' });
  shape('b7b', 'dec2', 0, { text: browser, role: 'decision' });
  shape('b7b', 'dec4', 300, { text: gzip, role: 'decision' });
  const g = buildGraph('team07');
  // Nur die beiden wirklich gleichen – nicht die, die sich erst nach Zeichen 59 unterscheiden
  assert.deepEqual(g.edges.filter((e) => e.derived).map((e) => e.id), ['same:b7a:dec3|b7b:dec2']);
  const short = node(g, 'b7a:dec1').name;
  assert.equal(short.length, 60);
  assert.ok(short.endsWith('…'));
  // Exakter Name: der volle Titel (aus get_item, search_items) und der gekürzte aus dem Graphen
  assert.equal(buildGraph('team07', { focus: redis }).focus!.id, 'b7a:dec1');
  assert.equal(buildGraph('team07', { focus: browser, boardId: 'b7b' }).focus!.id, 'b7b:dec2');
  assert.equal(buildGraph('team07', { focus: node(g, 'b7b:dec4').name }).focus!.id, 'b7b:dec4');
  assert.throws(() => buildGraph('team07', { focus: short }), /matches several items/);
});

test('45 Überblick-Text: „Not connected“ listet genau die Zahl aus der Kopfzeile, „gleicher Name“ steht in der Klammer', () => {
  const g = buildGraph('team06');
  const text = graphText(g, 'team06');
  assert.match(text, /\nIslands: 1 \(largest: 3 items\) · Not connected: 3 items with a type\./);
  assert.match(text, /\nNot connected: Andere \[mod2\] \(Module\), Bezahlung \[pay1\] \(Module; same name as Bezahlung \[b6b:pay2\] \(Zwei\)\)\n/);
  assert.match(text, /\nNot connected: Bezahlung \[pay2\] \(Module\)(\n|$)/);
  assert.doesNotMatch(text, /\n- Bezahlung/);
  // Einträge zählen (eigene Elemente stehen mit ihrer Element-ID ohne „:“) – für beide Teams gleich der Kopfzeile
  const entries = (t: string) => t.split('\n').filter((l) => l.startsWith('Not connected: ')).reduce((sum, l) => sum + (l.match(/\[[^\]:]+\] \(/g) ?? []).length, 0);
  assert.equal(entries(text), g.counts.isolated);
  const big = buildGraph('team01');
  assert.equal(entries(graphText(big, 'team01')), big.counts.isolated);
});

test('46 Werkzeug: Fokus und Ziel getrimmt wie bei REST – nur Leerzeichen als Fokus ist ein Fehler', async () => {
  const { runTool } = await import('../server/ai-tools.ts');
  const ctx = { teamId: 'team01', boardId: '', userId: null, actor: 'Bot (API)', via: 'api' as const, images: { count: 0, bytes: 0 }, lang: 'en' };
  const blank = await runTool('get_knowledge_graph', { focus: '   ', to: 'board01:api01' }, ctx);
  assert.equal(blank.error, true);
  assert.match(String(blank.content), /Give `focus` together with `to`/);
  const padded = await runTool('get_knowledge_graph', { focus: ' board01:login01 ', to: ' board01:users01 ' }, ctx);
  assert.equal(padded.error, undefined);
  assert.equal((padded.data as any).path.found, true);
  // Leeres Ziel zählt nicht: Umgebung statt Weg
  const noTo = await runTool('get_knowledge_graph', { focus: 'board01:login01', to: '  ' }, ctx);
  assert.equal((noTo.data as any).path, null);
  assert.equal((noTo.data as any).focus.id, 'board01:login01');
});

test('47 Code-Felder: lange Folgen aus „)“ und „.“ kosten keine Zeit; Pfade wie bisher', () => {
  const t0 = performance.now();
  assert.deepEqual(codePaths(')'.repeat(50_000) + 'a'), []);
  assert.deepEqual(codePaths('.'.repeat(50_000) + 'x'), []);
  const ms = performance.now() - t0;
  assert.ok(ms < 50, `codePaths dauerte ${ms} ms`);
  assert.deepEqual(codePaths('(`server/a.ts`). <src/b.ts:12>, ./c/d.ts#L3-L9; "e.ts".'), ['server/a.ts', 'src/b.ts', 'c/d.ts', 'e.ts']);
  // Ein Modul mit 60 KB Code-Feld bremst den Graphen nicht – auch nicht, wenn es gar nicht im Ergebnis steht
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team08', 'Code', 'inv0008', ?)", now);
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('b8a', 'team08', 'Eins', ?, ?)", now, now);
  shape('b8a', 'evil01', 0, { text: 'Harmlos', role: 'module', props: { code: ')'.repeat(60_000) + 'a' } });
  shape('b8a', 'good01', 300, { text: 'Anderes Modul', role: 'module' });
  const t1 = performance.now();
  buildGraph('team08', { focus: 'b8a:good01' });
  buildGraph('team08');
  const msGraph = performance.now() - t1;
  assert.ok(msGraph < 500, `buildGraph dauerte ${msGraph} ms`);
});

test('48 Fehlender Knoten: gelöscht, kein Teil des Graphen oder nur nicht in diesem Ergebnis', () => {
  assert.equal(missingNode('team01', 'board01:frame01'), 'notInGraph'); // Rahmen ohne Pfeil
  assert.equal(missingNode('team01', 'board01:loose01'), 'notInGraph'); // leere Notiz
  assert.equal(missingNode('team01', 'board01:line01'), 'notInGraph'); // Pfeil
  assert.equal(missingNode('team01', 'board01:draw01'), 'notInGraph'); // Zeichnung
  assert.equal(missingNode('team01', 'board01:x1'), 'hidden'); // Notiz mit Text: nur unter „Alles“
  assert.equal(missingNode('team01', 'board01:gone01'), 'gone');
  assert.equal(missingNode('team01', 'board99:sec01'), 'gone'); // fremdes Team
  assert.equal(missingNode('team01', 'quatsch'), 'gone');
});

test('49 Weg in der App: mit Pfeilrichtung sagt er, ob es ihn nur ohne Richtung gibt; Suche faltet das türkische ı', () => {
  const E = [{ id: 'e1', from: 'a', to: 'b', arrow: true }, { id: 'e2', from: 'c', to: 'b', arrow: true }];
  const ids4 = ['a', 'b', 'c', 'd'];
  const loose = findRoute(ids4, E, 'a', 'c');
  assert.deepEqual([loose.found, loose.nodes], [true, ['a', 'b', 'c']]);
  const against = findRoute(ids4, E, 'a', 'c', { directed: true });
  assert.deepEqual([against.found, against.against, against.apart, against.nodes], [false, true, false, ['a', 'c']]);
  const apart = findRoute(ids4, E, 'a', 'd', { directed: true });
  assert.deepEqual([apart.found, apart.against, apart.apart], [false, false, true]);
  // Zu lang, aber auf derselben Insel: weder „gegen die Pfeile“ noch „verschiedene Inseln“
  const chain = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, from: `n${i}`, to: `n${i + 1}`, arrow: true }));
  const far = findRoute(Array.from({ length: 11 }, (_, i) => `n${i}`), chain, 'n0', 'n10', { directed: true });
  assert.deepEqual([far.found, far.against, far.apart], [false, false, false]);
  // Türkisch: „API“ wird klein zu „apı“ – gefaltet findet „api“ es trotzdem, und Wörter mit ı finden sich weiter
  assert.ok(foldSearch('API gateway', 'tr-TR').includes(foldSearch('api', 'tr-TR')));
  assert.ok(foldSearch('Input', 'tr-TR').includes(foldSearch('inp', 'tr-TR')));
  assert.ok(foldSearch('Ilık su', 'tr-TR').includes(foldSearch('ılık', 'tr-TR')));
  assert.equal(foldSearch('İstanbul', 'tr-TR'), 'istanbul');
  assert.equal(foldSearch('Login', 'de-DE'), 'login');
});
