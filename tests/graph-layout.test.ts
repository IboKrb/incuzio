// Tests für die Anordnung des Wissensgraphen (shared/graph-layout.ts): `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeBlocks, bestRowWidth, labelRect, layoutGraph, layoutParts, placeLabels } from '../shared/graph-layout.ts';
import type { GEdge, GNode, GraphLayout, LabelRect, NodeLabel } from '../shared/graph-layout.ts';

/** Fest vorgegebene Zufallsfolge – gleiche Daten bei jedem Lauf */
function synth(seed: number, opt: { islands: number; min: number; max: number; singles: number; extra?: number; group?: (c: number) => string | undefined }) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];
  const islandOf: number[] = [];
  for (let c = 0; c < opt.islands; c++) {
    const m = Math.floor(opt.min + rnd() * (opt.max - opt.min + 1));
    const first = nodes.length;
    for (let i = 0; i < m; i++) {
      nodes.push({ id: `n${first + i}`, r: 6, group: opt.group?.(c) });
      islandOf.push(c);
    }
    for (let i = 1; i < m; i++) edges.push({ from: `n${first + i}`, to: `n${first + Math.floor(rnd() * i)}` });
    for (let k = 0; k < m * (opt.extra ?? 0.25); k++) edges.push({ from: `n${first + Math.floor(rnd() * m)}`, to: `n${first + Math.floor(rnd() * m)}` });
  }
  for (let i = 0; i < opt.singles; i++) {
    nodes.push({ id: `s${i}`, r: 5, group: opt.group?.(i % 3) });
    islandOf.push(-1 - i);
  }
  return { nodes, edges, islandOf };
}
const finite = (pos: Record<string, { x: number; y: number }>) => Object.values(pos).every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('37 Leer und ein einzelner Knoten', () => {
  const empty = layoutGraph([], []);
  assert.deepEqual(empty, { pos: {}, groups: [], width: 0, height: 0, islands: 0 });
  const one = layoutGraph([{ id: 'a', r: 8 }], []);
  assert.ok(finite(one.pos));
  assert.deepEqual(Object.keys(one.pos), ['a']);
  assert.equal(one.islands, 0);
});

test('38 Gleiche Eingabe, gleiches Ergebnis', () => {
  const g = synth(6, { islands: 10, min: 5, max: 30, singles: 20, group: (c) => `b${c % 3}` });
  assert.deepEqual(layoutGraph(g.nodes, g.edges), layoutGraph(g.nodes, g.edges));
});

test('39 Inseln überschneiden sich nicht, Verbundenes liegt nah beieinander', () => {
  const g = synth(7, { islands: 10, min: 5, max: 30, singles: 20 });
  const out = layoutGraph(g.nodes, g.edges);
  assert.ok(finite(out.pos));
  assert.equal(out.islands, 10);
  assert.deepEqual(out.groups, []);
  // Hüllrechteck jeder Insel (mit Radius)
  const boxes = new Map<number, { x1: number; y1: number; x2: number; y2: number }>();
  g.nodes.forEach((n, i) => {
    const c = g.islandOf[i];
    if (c < 0) return;
    const p = out.pos[n.id];
    const b = boxes.get(c) ?? { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    boxes.set(c, { x1: Math.min(b.x1, p.x - 6), y1: Math.min(b.y1, p.y - 6), x2: Math.max(b.x2, p.x + 6), y2: Math.max(b.y2, p.y + 6) });
  });
  const list = [...boxes.values()].map((b) => ({ x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 }));
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) assert.ok(!overlap(list[i], list[j]), `Inseln ${i} und ${j} überschneiden sich`);
  // Einzelne Knoten liegen außerhalb aller Inseln
  for (let i = 0; i < 20; i++) {
    const p = out.pos[`s${i}`];
    assert.ok(list.every((b) => !overlap(b, { x: p.x - 5, y: p.y - 5, w: 10, h: 10 })), `s${i} liegt in einer Insel`);
  }
  const dist = (a: string, b: string) => Math.hypot(out.pos[a].x - out.pos[b].x, out.pos[a].y - out.pos[b].y);
  const avg = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
  const edgeLen = avg(g.edges.filter((e) => e.from !== e.to).map((e) => dist(e.from, e.to)));
  const ids = g.nodes.map((n) => n.id);
  const pairs: number[] = [];
  for (let k = 0; k < 500; k++) pairs.push(dist(ids[(k * 37) % ids.length], ids[(k * 91 + 5) % ids.length]));
  assert.ok(edgeLen < avg(pairs) / 4, `mittlere Kantenlänge ${edgeLen.toFixed(0)}, mittlerer Abstand ${avg(pairs).toFixed(0)}`);
});

test('40 Gruppen: ein Kasten je Gruppe, ohne Überschneidung, jeder Knoten in seinem Kasten, Reihenfolge wie die Eingabe', () => {
  const g = synth(8, { islands: 9, min: 4, max: 20, singles: 12, group: (c) => ['beta', 'alpha', 'gamma'][c % 3] });
  const out = layoutGraph(g.nodes, g.edges);
  assert.equal(out.groups.length, 3);
  assert.deepEqual(out.groups.map((b) => b.id), ['beta', 'alpha', 'gamma']);
  assert.deepEqual([out.groups[0].x, out.groups[0].y], [0, 0]);
  for (const b of out.groups.slice(1)) assert.ok(b.y > 0 || b.x > out.groups[0].x, 'Kasten 1 liegt links oben');
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(!overlap(out.groups[i], out.groups[j]), `Kästen ${i} und ${j} überschneiden sich`);
  const box = new Map(out.groups.map((b) => [b.id, b]));
  for (const n of g.nodes) {
    const p = out.pos[n.id];
    const b = box.get(n.group!)!;
    assert.ok(p.x - n.r! >= b.x && p.x + n.r! <= b.x + b.w && p.y - n.r! >= b.y + 40 && p.y + n.r! <= b.y + b.h, `${n.id} liegt nicht in „${n.group}“`);
  }
  assert.ok(out.width >= Math.max(...out.groups.map((b) => b.x + b.w)) - 0.1);
  assert.ok(out.height >= Math.max(...out.groups.map((b) => b.y + b.h)) - 0.1);
});

test('41 Unbekannte Enden, doppelte Kanten, Schleifen und Kanten zwischen Gruppen werden übergangen', () => {
  const nodes: GNode[] = [{ id: 'a', group: 'x' }, { id: 'b', group: 'x' }, { id: 'c', group: 'y' }, { id: 'd', group: 'y' }];
  const edges: GEdge[] = [
    { from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'a', to: 'b' }, { from: 'a', to: 'a' },
    { from: 'a', to: 'nichtda' }, { from: 'nichtda', to: 'c' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' },
  ];
  const out = layoutGraph(nodes, edges);
  assert.ok(finite(out.pos));
  assert.equal(out.islands, 2); // a–b und c–d; b–c verbindet zwei Gruppen und zählt nicht
  assert.deepEqual(out.groups.map((b) => b.id), ['x', 'y']);
  // Doppelte Knoten-IDs: der erste zählt
  const dup = layoutGraph([{ id: 'a' }, { id: 'a' }, { id: 'b' }], [{ from: 'a', to: 'b' }]);
  assert.deepEqual(Object.keys(dup.pos), ['a', 'b']);
});

test('42 3 000 Knoten und 3 000 Kanten in unter 1,5 Sekunden', () => {
  const g = synth(9, { islands: 120, min: 5, max: 40, singles: 0, extra: 0.3, group: (c) => `b${c % 15}` });
  while (g.nodes.length < 3000) g.nodes.push({ id: `s${g.nodes.length}`, r: 5, group: `b${g.nodes.length % 15}` });
  const nodes = g.nodes.slice(0, 3000);
  const known = new Set(nodes.map((n) => n.id));
  const edges = g.edges.filter((e) => known.has(e.from) && known.has(e.to)).slice(0, 3000);
  const t0 = performance.now();
  const out = layoutGraph(nodes, edges);
  const ms = performance.now() - t0;
  console.log(`layoutGraph: ${nodes.length} Knoten, ${edges.length} Kanten, ${out.islands} Inseln, ${out.groups.length} Gruppen in ${ms.toFixed(0)} ms`);
  assert.ok(finite(out.pos));
  assert.equal(Object.keys(out.pos).length, 3000);
  assert.ok(ms < 1500, `layoutGraph dauerte ${ms} ms`);
});

// ───────── Einpassen: Blöcke passend zur Fläche packen ─────────

/** Blöcke ohne Überschneidung, Reihenfolge zeilenweise wie die Eingabe, jeder Knoten in seinem Block */
function checkBlocks(out: GraphLayout, nodes: GNode[], order: string[]) {
  assert.deepEqual(out.groups.map((b) => b.id), order);
  for (let i = 0; i < out.groups.length; i++) for (let j = i + 1; j < out.groups.length; j++) {
    assert.ok(!overlap(out.groups[i], out.groups[j]), `Blöcke ${i} und ${j} überschneiden sich`);
  }
  // Zeilenweise: der nächste Block steht rechts daneben (gleiche Zeile) oder in einer tieferen Zeile
  for (let i = 1; i < out.groups.length; i++) {
    const a = out.groups[i - 1];
    const b = out.groups[i];
    assert.ok((b.y === a.y && b.x > a.x) || b.y > a.y, `Block ${i} steht nicht hinter Block ${i - 1}`);
  }
  const box = new Map(out.groups.map((b) => [b.id, b]));
  for (const n of nodes) {
    const p = out.pos[n.id];
    const b = box.get(n.group!)!;
    assert.ok(p.x - n.r! >= b.x && p.x + n.r! <= b.x + b.w && p.y - n.r! >= b.y + 40 && p.y + n.r! <= b.y + b.h, `${n.id} liegt nicht in „${n.group}“`);
  }
}
const rows = (out: GraphLayout) => new Set(out.groups.map((b) => b.y)).size;
/** So groß wird der Graph in einer Fläche mit diesem Seitenverhältnis (Breite : Höhe = aspect : 1) */
const scale = (out: GraphLayout, aspect: number) => Math.min(aspect / out.width, 1 / out.height);

test('42a Einpassen: ohne Seitenverhältnis wie bisher, mit Seitenverhältnis passend gepackt – Reihenfolge und Blöcke bleiben', () => {
  const groups = ['p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x'];
  const g = synth(11, { islands: 18, min: 3, max: 16, singles: 9, group: (c) => groups[c % groups.length] });
  const parts = layoutParts(g.nodes, g.edges);
  // layoutGraph = layoutParts + arrangeBlocks (Standardbreite); gleich bei jedem Lauf
  assert.deepEqual(layoutGraph(g.nodes, g.edges), arrangeBlocks(parts));
  assert.deepEqual(layoutGraph(g.nodes, g.edges, { aspect: 2 }), arrangeBlocks(parts, bestRowWidth(parts, 2)));
  assert.equal(bestRowWidth(parts, 2), bestRowWidth(layoutParts(g.nodes, g.edges), 2));
  const widest = Math.max(...parts.blocks.map((b) => b.w));
  for (const aspect of [0.45, 1, 1.6, 3.2]) {
    const w = bestRowWidth(parts, aspect);
    assert.ok(w >= widest, `Zeilenbreite ${w} schmaler als der breiteste Block ${widest}`);
    const out = arrangeBlocks(parts, w);
    checkBlocks(out, g.nodes, groups);
    // Mindestens so groß wie mit der Standardbreite
    assert.ok(scale(out, aspect) >= scale(arrangeBlocks(parts), aspect) - 1e-12, `Seitenverhältnis ${aspect}: kleiner als vorher`);
  }
  // Hohe Fläche → mehr Zeilen als eine breite
  assert.ok(rows(arrangeBlocks(parts, bestRowWidth(parts, 0.45))) > rows(arrangeBlocks(parts, bestRowWidth(parts, 3.2))));
  // Anordnung innerhalb der Blöcke ändert sich nicht: gleiche Abstände zwischen zwei Knoten desselben Blocks (bis auf
  // die Rundung der Lage auf eine Nachkommastelle)
  const a = arrangeBlocks(parts);
  const b = arrangeBlocks(parts, bestRowWidth(parts, 0.45));
  const same = g.nodes.filter((n) => n.group === 'q');
  for (let i = 1; i < same.length; i++) {
    const d = (o: GraphLayout) => [o.pos[same[i].id].x - o.pos[same[0].id].x, o.pos[same[i].id].y - o.pos[same[0].id].y];
    const [ax, ay] = d(a);
    const [bx, by] = d(b);
    assert.ok(Math.abs(ax - bx) < 0.11 && Math.abs(ay - by) < 0.11, `${same[i].id}: (${ax}, ${ay}) statt (${bx}, ${by})`);
  }
  // Ohne Gruppen ändert das Seitenverhältnis nichts an den Inseln selbst
  const plain = synth(12, { islands: 6, min: 3, max: 12, singles: 4 });
  assert.equal(layoutGraph(plain.nodes, plain.edges, { aspect: 1.5 }).groups.length, 0);
  assert.equal(Object.keys(layoutGraph(plain.nodes, plain.edges, { aspect: 1.5 }).pos).length, plain.nodes.length);
});

// ───────── Beschriftungen ohne Überdeckung ─────────

const hitRect = (a: LabelRect, b: LabelRect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const circleRect = (c: { x: number; y: number; r: number }): LabelRect => ({ x1: c.x - c.r, y1: c.y - c.r, x2: c.x + c.r, y2: c.y + c.r });

/** Zufällig verteilte Punkte mit Namen unterschiedlicher Länge (feste Folge) */
function scatter(seed: number, n: number, w: number, h: number) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const labels: NodeLabel[] = [];
  for (let i = 0; i < n; i++) labels.push({ id: `n${i}`, x: rnd() * w, y: rnd() * h, r: 3 + rnd() * 5, w: 24 + rnd() * 70, fs: 11 });
  return labels;
}

test('42b Beschriftungen: keine überdeckt eine andere oder einen fremden Punkt; Block und Reihenfolge zählen', () => {
  const labels = scatter(21, 400, 900, 600);
  const within: LabelRect = { x1: 0, y1: 0, x2: 900, y2: 600 };
  for (const l of labels) l.within = within;
  const circles = labels.map((l) => ({ x: l.x, y: l.y, r: l.r + 1 }));
  const title: LabelRect = { x1: 20, y1: 10, x2: 200, y2: 30 };
  const plan = placeLabels(labels, { circles, boxes: [title] });
  assert.deepEqual(placeLabels(labels, { circles, boxes: [title] }), plan, 'gleiche Eingabe, gleiches Ergebnis');
  const placed = labels.filter((l) => plan.spots.has(l.id)).map((l) => ({ l, rect: labelRect(l, plan.spots.get(l.id)!) }));
  assert.ok(placed.length > 80, `nur ${placed.length} von 400 beschriftet`);
  assert.ok(placed.length < 400, 'bei 400 Punkten auf der Fläche kann nicht jeder Platz haben');
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    assert.ok(a.rect.x1 >= within.x1 && a.rect.x2 <= within.x2 && a.rect.y1 >= within.y1 && a.rect.y2 <= within.y2, `${a.l.id} ragt aus dem Block`);
    assert.ok(!hitRect(a.rect, title), `${a.l.id} liegt auf dem Blocktitel`);
    for (let j = i + 1; j < placed.length; j++) assert.ok(!hitRect(a.rect, placed[j].rect), `${a.l.id} und ${placed[j].l.id} überdecken sich`);
    labels.forEach((o, k) => {
      if (o.id !== a.l.id) assert.ok(!hitRect(a.rect, circleRect(circles[k])), `${a.l.id} liegt auf dem Punkt ${o.id}`);
    });
  }
  // Wichtigere zuerst: unter den ersten 20 bekommen fast alle Platz, unter den letzten 100 deutlich weniger
  const share = (from: number, to: number) => labels.slice(from, to).filter((l) => plan.spots.has(l.id)).length / (to - from);
  assert.ok(share(0, 20) > share(300, 400), `vorn ${share(0, 20)}, hinten ${share(300, 400)}`);
});

test('42c Vorrang: zwei gleiche Plätze – wer zuerst kommt, bekommt ihn; „pin“ steht auch ohne Platz', () => {
  const a: NodeLabel = { id: 'a', x: 0, y: 0, r: 4, w: 40, fs: 10 };
  const only = labelRect(a, 'b');
  // Block, in den nur der Platz unten passt
  const box: LabelRect = { x1: only.x1 - 1, y1: -6, x2: only.x2 + 1, y2: only.y2 + 1 };
  const b: NodeLabel = { ...a, id: 'b' };
  const circles = [{ x: 0, y: 0, r: 4 }];
  const first = placeLabels([{ ...a, within: box }, { ...b, within: box }], { circles });
  assert.deepEqual([...first.spots], [['a', 'b']]);
  const second = placeLabels([{ ...b, within: box }, { ...a, within: box }], { circles });
  assert.deepEqual([...second.spots], [['b', 'b']]);
  // Ringsum zugestellt: nur die feste Pflicht-Beschriftung (must + pin) steht – dort, wo am wenigsten verdeckt ist
  const walls: LabelRect[] = [{ x1: -200, y1: -200, x2: 200, y2: -5 }, { x1: -200, y1: 5, x2: 200, y2: 200 }, { x1: -200, y1: -5, x2: -5, y2: 5 }, { x1: 5, y1: -5, x2: 200, y2: 5 }];
  const crowded = placeLabels([{ ...a, must: true, pin: true }, { ...b, id: 'm', must: true }, { ...b, id: 'o' }], { circles, boxes: walls });
  assert.ok(crowded.spots.has('a'), 'feste Beschriftung fehlt');
  assert.ok(!crowded.spots.has('m'), 'Pflicht ohne pin und ohne Platz darf nicht stehen');
  assert.ok(!crowded.spots.has('o'), 'übrige Beschriftung ohne Platz darf nicht stehen');
  // Pflicht-Beschriftung darf aus dem Block, wenn es drinnen nicht geht
  const out = placeLabels([{ ...a, within: box, must: true }, { ...b, within: box, must: true }], { circles });
  assert.equal(out.spots.get('a'), 'b');
  assert.ok(out.spots.has('b') && out.spots.get('b') !== 'b');
});

test('42d Zweiter Versuch: eine gesetzte Beschriftung rückt zur Seite, wenn eine andere nur dort Platz hat', () => {
  const a: NodeLabel = { id: 'a', x: 0, y: 0, r: 4, w: 40, fs: 10 };
  // b passt in seinem Block nur nach oben – genau dorthin, wo a zuerst unten steht
  const b: NodeLabel = { id: 'b', x: 0, y: 30, r: 4, w: 40, fs: 10, within: { x1: -25, y1: 12, x2: 25, y2: 34 } };
  assert.ok(hitRect(labelRect(a, 'b'), labelRect(b, 't')));
  const plan = placeLabels([a, b], { circles: [{ x: 0, y: 0, r: 4 }, { x: 0, y: 30, r: 4 }] });
  assert.equal(plan.spots.get('b'), 't');
  assert.equal(plan.spots.get('a'), 'r');
  assert.ok(!hitRect(labelRect(a, plan.spots.get('a')!), labelRect(b, 't')));
});

test('42e Linien-Beschriftungen: neben der Linie, nicht auf Namen oder Punkten; ohne Platz entfallen sie', () => {
  const fs = 10;
  const sel: NodeLabel = { id: 's', x: 300, y: 300, r: 8, w: 50, fs, must: true, pin: true };
  const around: NodeLabel[] = [];
  const lines: { ax: number; ay: number; bx: number; by: number }[] = [];
  const edges = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const x = 300 + Math.cos(ang) * 140;
    const y = 300 + Math.sin(ang) * 140;
    around.push({ id: `n${i}`, x, y, r: 6, w: 44, fs, must: true });
    lines.push({ ax: 300, ay: 300, bx: x, by: y });
    edges.push({ id: `e${i}`, ax: 300, ay: 300, bx: x, by: y, w: 52, fs: fs * 0.9 });
  }
  const labels = [sel, ...around];
  const circles = labels.map((l) => ({ x: l.x, y: l.y, r: l.r + 1 }));
  const plan = placeLabels(labels, { circles, lines, edges });
  assert.equal(plan.spots.size, 9, 'Auswahl und alle Nachbarn beschriftet');
  assert.ok(plan.edges.size >= 6, `nur ${plan.edges.size} von 8 Linien beschriftet`);
  const nodeRects = labels.map((l) => labelRect(l, plan.spots.get(l.id)!));
  const segHit = (s: { ax: number; ay: number; bx: number; by: number }, r: LabelRect) => {
    for (let t = 0; t <= 1; t += 0.01) {
      const x = s.ax + (s.bx - s.ax) * t;
      const y = s.ay + (s.by - s.ay) * t;
      if (x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2) return true;
    }
    return false;
  };
  const boxes: LabelRect[] = [];
  for (const e of edges) {
    const p = plan.edges.get(e.id);
    if (!p) continue;
    const w = e.w + e.fs * 0.16;
    const h = e.fs * 1.12;
    const r = { x1: p.x - w / 2, x2: p.x + w / 2, y1: p.y - h / 2, y2: p.y + h / 2 };
    for (const s of lines) assert.ok(!segHit(s, r), `${e.id} liegt auf einer Linie`);
    for (const n of nodeRects) assert.ok(!hitRect(r, n), `${e.id} liegt auf einem Namen`);
    for (const c of circles) assert.ok(!hitRect(r, circleRect(c)), `${e.id} liegt auf einem Punkt`);
    for (const o of boxes) assert.ok(!hitRect(r, o), `${e.id} liegt auf einer anderen Linien-Beschriftung`);
    boxes.push(r);
  }
  // Zu kurze Linie: keine Beschriftung
  const short = placeLabels([], { circles: [{ x: 0, y: 0, r: 8 }, { x: 20, y: 0, r: 8 }], lines: [{ ax: 0, ay: 0, bx: 20, by: 0 }], edges: [{ id: 'k', ax: 0, ay: 0, bx: 20, by: 0, w: 60, fs: 9 }], boxes: [{ x1: -100, y1: -100, x2: 100, y2: -9 }, { x1: -100, y1: 9, x2: 100, y2: 100 }] });
  assert.equal(short.edges.size, 0);
});

test('42f 3 000 Beschriftungen in unter 150 ms', () => {
  // Dicht wie ein großes Team weit herausgezoomt: die meisten finden keinen Platz und bekommen einen zweiten Versuch
  const labels = scatter(31, 3000, 2400, 1600);
  const circles = labels.map((l) => ({ x: l.x, y: l.y, r: l.r + 1 }));
  placeLabels(labels.slice(0, 200), { circles });
  const t0 = performance.now();
  const plan = placeLabels(labels, { circles });
  const ms = performance.now() - t0;
  console.log(`placeLabels: ${labels.length} Namen, ${plan.spots.size} gesetzt in ${ms.toFixed(1)} ms`);
  assert.ok(ms < 150, `placeLabels dauerte ${ms} ms`);
});
