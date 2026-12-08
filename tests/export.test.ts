// Tests für den Export eines Bereichs (JSON, SVG, PNG, PDF). Laufen ohne Server und Datenbank: `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { renderAsync } from '@resvg/resvg-js';
import * as fontkit from 'fontkit';
import type { Item } from '../shared/types.ts';
import { routeLines } from '../shared/geometry.ts';
import { browserWidth, clamp, fit, measure, shape, woffToSfnt, wrap } from '../server/export/fonts.ts';
import type { TextStyle } from '../server/export/fonts.ts';
import { buildScene, imageRefs } from '../server/export/scene.ts';
import type { Node } from '../server/export/scene.ts';
import { pageOf, toSvg, xml } from '../server/export/svg.ts';
import { MAX_PNG_PIXELS, MAX_PNG_SIDE, pngScale, rasterize } from '../server/export/png.ts';
import { boardJson, exportScope, fileName, prepareImage, renderBoard } from '../server/export/render.ts';

const require = createRequire(import.meta.url);

// ───────── Ein Bereich zum Testen ─────────

let counter = 0;
function make(type: Item['type'], x: number, y: number, w: number, h: number, data: Record<string, any> = {}, id = `${type}-${String(++counter).padStart(6, '0')}`): Item {
  return { id, type, x, y, w, h, z: counter, data };
}
function connect(items: Item[], id: string, from: string, to: string, data: Record<string, any> = {}): Item[] {
  const line = make('line', 0, 0, 1, 1, { from, to, a: [0, 0], b: [1, 1], arrow: true, route: 'elbow', ...data }, id);
  const all = Object.fromEntries([...items, line].map((it) => [it.id, it]));
  for (const [key, g] of routeLines(all, [id])) {
    Object.assign(all[key], { x: g.x, y: g.y, w: g.w, h: g.h });
    Object.assign(all[key].data, { a: g.a, b: g.b, ...(g.pts ? { pts: g.pts } : {}) });
  }
  return [...items, line];
}

/** Ein kleiner Ablauf in einem Rahmen, daneben eine lose Notiz. */
function sample(): Item[] {
  let items: Item[] = [
    make('frame', 0, 0, 900, 420, { title: 'Ablauf „Anmeldung“', color: 'blue' }, 'frame-000001'),
    make('shape', 60, 80, 200, 100, { kind: 'ellipse', color: 'green', text: 'Start' }, 'shape-start01'),
    make('shape', 360, 80, 200, 100, { kind: 'diamond', color: 'orange', text: 'Angemeldet?' }, 'shape-frage01'),
    make('shape', 660, 80, 200, 100, { kind: 'rect', text: 'Startseite' }, 'shape-ziel001'),
    make('note', 60, 240, 240, 150, { color: 'yellow', text: 'Notiz im Rahmen\nmit zwei Zeilen', cc: 2, tc: 1 }, 'note-innen001'),
    make('checklist', 360, 230, 300, 170, { title: 'Prüfen', items: [{ id: 'a', text: 'erledigt', done: true }, { id: 'b', text: 'offen', done: false }] }, 'check-000001'),
    make('text', 0, 480, 600, 60, { text: 'Überschrift außerhalb', size: 40, color: 'red' }, 'text-aussen01'),
    make('note', 1000, 80, 240, 150, { color: 'pink', text: 'Lose Notiz → nicht im Rahmen' }, 'note-lose0001'),
  ];
  items = connect(items, 'line-ab00001', 'shape-start01', 'shape-frage01');
  items = connect(items, 'line-bc00001', 'shape-frage01', 'shape-ziel001', { title: 'ja', dash: true, color: 'green' });
  items = connect(items, 'line-raus001', 'shape-ziel001', 'note-lose0001', { title: 'führt hinaus' });
  return items;
}
const byId = (items: Item[]) => Object.fromEntries(items.map((it) => [it.id, it]));

/** Alle Knoten einer Zeichnung, auch die in Gruppen. */
function flat(nodes: Node[]): Node[] {
  return nodes.flatMap((n) => (n.t === 'group' ? [n, ...flat(n.children)] : [n]));
}
const group = (nodes: Node[], id: string) => nodes.find((n) => n.t === 'group' && n.id === id) as Extract<Node, { t: 'group' }>;

// ───────── Schriften und Umbruch ─────────

const NOTE: TextStyle = { role: 'sans', weight: 500, size: 16 };
const SHAPE: TextStyle = { role: 'sans', weight: 550, size: 15 };

test('WOFF wird zu einer lesbaren TTF-Datei', () => {
  const woff = fs.readFileSync(require.resolve('@fontsource/geist/files/geist-latin-500-normal.woff'));
  const font = fontkit.create(woffToSfnt(woff)) as fontkit.Font;
  assert.equal(font.familyName, 'Geist Medium');
  assert.ok(font.hasGlyphForCodePoint('ä'.codePointAt(0)!));
  assert.throws(() => woffToSfnt(Buffer.from('keine Schrift')), /WOFF/);
});

test('Text wird in Schriften aufgeteilt: Pfeile und Emojis kommen aus Ersatzschriften', () => {
  const line = shape('A → B 🚀', NOTE);
  assert.deepEqual(line.runs.map((r) => r.face.family), ['Geist Medium', 'DejaVu Sans', 'Geist Medium', 'Noto Emoji'].map((f) => (f === 'Geist Medium' ? 'Geist' : f)));
  assert.equal(line.runs.map((r) => r.text).join(''), 'A → B 🚀');
  // Die Stücke schließen lückenlos aneinander an
  let x = 0;
  for (const run of line.runs) {
    assert.ok(Math.abs(run.x - x) < 1e-9);
    x += run.width;
  }
  assert.ok(Math.abs(line.width - x) < 1e-9);
  assert.ok(measure('Hallo', { ...NOTE, size: 32 }) > measure('Hallo', NOTE) * 1.99);
});

test('Zwischen zwei Strichstärken liegt die gemessene Breite dazwischen', () => {
  const text = 'Die Plattform nimmt kein Geld an.';
  const w500 = measure(text, { ...SHAPE, weight: 500 });
  const w600 = measure(text, { ...SHAPE, weight: 600 });
  const w550 = browserWidth(text, SHAPE);
  assert.ok(w500 < w550 && w550 < w600);
  assert.ok(Math.abs(w550 - (w500 + w600) / 2) < 1e-9);
  assert.equal(browserWidth(text, { ...SHAPE, weight: 500 }), w500);
});

test('Umbruch: harte Zeilenumbrüche bleiben, weiche entstehen an Wortgrenzen', () => {
  assert.deepEqual(wrap('eins\n\nzwei', NOTE, 500).map((l) => l.text), ['eins', '', 'zwei']);
  const text = 'Hier oben steht, was wirklich gebaut ist: links der Überblick, rechts die einzelnen Abläufe.';
  const lines = wrap(text, NOTE, 212);
  assert.ok(lines.length > 2);
  for (const line of lines) assert.ok(browserWidth(line.text, NOTE) <= 212.01, `„${line.text}“ ist zu breit`);
  // Nichts geht verloren, nur Leerzeichen an den Umbruchstellen
  assert.equal(lines.map((l) => l.text).join(' '), text);
  // Ohne Breite (oder mit unsinniger) wird nicht umgebrochen
  assert.equal(wrap(text, NOTE, 0).length, 1);
  assert.equal(wrap(text, NOTE, Infinity).length, 1);
});

test('Umbruch wie im Browser: nicht hinter „/“, aber hinter dem Leerzeichen nach einem Anführungszeichen', () => {
  const slash = wrap('Gebühren, Genres/Kategorien, Rückfragen', NOTE, 212).map((l) => l.text);
  assert.ok(slash.some((l) => l.includes('Genres/Kategorien')), slash.join(' | '));
  const quote = wrap('Heute-Ansicht: „Vorgemerkt“ (optional, Leser bekommt Nachricht)', SHAPE, 262).map((l) => l.text);
  assert.deepEqual(quote, ['Heute-Ansicht: „Vorgemerkt“', '(optional, Leser bekommt Nachricht)']);
});

test('Ein Wort, das nicht in die Zeile passt, wird mittendrin getrennt', () => {
  const lines = wrap('Donaudampfschifffahrtsgesellschaftskapitänsmütze', NOTE, 120);
  assert.ok(lines.length >= 3);
  for (const line of lines) assert.ok(browserWidth(line.text, NOTE) <= 120.01);
  assert.equal(lines.map((l) => l.text).join(''), 'Donaudampfschifffahrtsgesellschaftskapitänsmütze');
});

test('Kürzen mit „…“ und Begrenzen auf Zeilen', () => {
  const long = 'Ein sehr langer Titel, der nicht in eine Zeile passt und deshalb gekürzt wird';
  const one = fit(long, NOTE, 200);
  assert.ok(one.text.endsWith('…'));
  assert.ok(browserWidth(one.text, NOTE) <= 200);
  assert.equal(fit('kurz', NOTE, 200).text, 'kurz');
  assert.equal(fit('zwei\nZeilen', NOTE, 200).text, 'zwei Zeilen');
  const two = clamp(long + ' ' + long, NOTE, 200, 2);
  assert.equal(two.length, 2);
  assert.ok(two[1].text.endsWith('…'));
  assert.ok(browserWidth(two[1].text, NOTE) <= 200);
  assert.equal(clamp('kurz', NOTE, 200, 2).length, 1);
});

// ───────── Was gehört zum Export? ─────────

test('Auswahl: ein Rahmen bringt seinen Inhalt mit, Pfeile zwischen Ausgewähltem kommen dazu', () => {
  const items = byId(sample());
  assert.equal(exportScope(items).length, Object.keys(items).length);
  const frame = exportScope(items, ['frame-000001']).map((it) => it.id).sort();
  assert.deepEqual(frame, ['check-000001', 'frame-000001', 'line-ab00001', 'line-bc00001', 'note-innen001', 'shape-frage01', 'shape-start01', 'shape-ziel001'].sort());
  // Der Pfeil nach draußen gehört erst dazu, wenn auch sein Ziel ausgewählt ist
  assert.ok(!frame.includes('line-raus001'));
  assert.ok(exportScope(items, ['frame-000001', 'note-lose0001']).some((it) => it.id === 'line-raus001'));
  // Zwei einzelne Formen: der Pfeil dazwischen kommt mit, sonst nichts
  assert.deepEqual(exportScope(items, ['shape-start01', 'shape-frage01']).map((it) => it.id).sort(), ['line-ab00001', 'shape-frage01', 'shape-start01']);
  assert.deepEqual(exportScope(items, ['gibt-es-nicht']), []);
});

test('Dateiname: aus dem Namen des Bereichs, ohne verbotene Zeichen', () => {
  assert.equal(fileName('Planung', 'pdf', false), 'Planung.pdf');
  assert.equal(fileName('Planung', 'png', true, 'de'), 'Planung – Auswahl.png');
  assert.equal(fileName('Planung', 'png', true), 'Planung – Selection.png', 'ohne Sprache englisch');
  assert.equal(fileName('A/B: "Test" <1>?', 'svg', false), 'A B Test 1.svg');
  assert.equal(fileName('   ...  ', 'json', false, 'de'), 'Bereich.json');
  assert.equal(fileName('   ...  ', 'json', false, 'tr'), 'Pano.json');
});

// ───────── JSON ─────────

test('JSON enthält alles, um den Bereich wieder aufzubauen', () => {
  const items = sample();
  const doc = boardJson({ board: { id: 'b1', name: 'Test' }, items, scope: 'board', app: 'http://localhost:4700', now: new Date('2026-11-22T12:00:00Z') });
  assert.equal(doc.format, 'incuzio-board');
  assert.equal(doc.version, 1);
  assert.equal(doc.exportedAt, '2026-11-22T12:00:00.000Z');
  assert.equal(doc.count, items.length);
  assert.deepEqual(doc.bounds, { x: 0, y: 0, w: 1240, h: 540 });
  // Rahmen zuerst, jedes Element mit Lage, Größe, Ebene und Inhalt
  assert.equal(doc.items[0].type, 'frame');
  const back = byId(doc.items as Item[]);
  for (const it of items) {
    const out = back[it.id];
    assert.deepEqual([out.type, out.x, out.y, out.w, out.h, out.z], [it.type, it.x, it.y, it.w, it.h, it.z]);
  }
  // Zähler für Kommentare und Aufgaben führt das Board selbst nach – sie gehören nicht in den Export
  assert.deepEqual(back['note-innen001'].data, { color: 'yellow', text: 'Notiz im Rahmen\nmit zwei Zeilen' });
  // Linien behalten ihren Verlauf und ihre Enden
  assert.deepEqual(back['line-bc00001'].data, items.find((it) => it.id === 'line-bc00001')!.data);
  assert.deepEqual(doc.connections.find((c) => c.id === 'line-bc00001'), {
    id: 'line-bc00001', from: 'shape-frage01', to: 'shape-ziel001', label: 'ja', arrow: true, dashed: true, route: 'elbow', color: 'green',
  });
  // Der Export übersteht den Weg durch JSON unverändert
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
});

test('JSON einer Auswahl: Verbindungen nach draußen zeigen ins Leere', () => {
  const items = byId(sample());
  const doc = boardJson({ board: { id: 'b1', name: 'Test' }, items: [items['shape-ziel001'], items['line-raus001']], scope: 'selection', app: '' });
  assert.equal(doc.scope, 'selection');
  assert.deepEqual(doc.connections.map((c) => [c.from, c.to]), [['shape-ziel001', null]]);
});

// ───────── Die Zeichnung ─────────

test('Zeichnung: jedes Element kommt vor, Rahmen liegen unten, der Titel über dem Rahmen zählt zur Fläche', () => {
  const items = sample();
  const scene = buildScene(items, { theme: 'light' });
  assert.equal(scene.count, items.length);
  const ids = scene.nodes.map((n) => (n.t === 'group' ? n.id : ''));
  assert.equal(ids[0], 'frame-000001');
  assert.deepEqual([...ids].sort(), items.map((it) => it.id).sort());
  // Der Rahmen beginnt bei y = 0, sein Titel steht darüber
  assert.ok(scene.bounds.y < -10 && scene.bounds.y > -30);
  assert.ok(scene.bounds.x <= 0 && scene.bounds.x + scene.bounds.w >= 1240);
  const title = flat(group(scene.nodes, 'frame-000001').children).find((n) => n.t === 'text') as Extract<Node, { t: 'text' }>;
  assert.equal(title.lines[0].text, 'Ablauf „Anmeldung“');
  assert.ok(title.lines[0].y < 0);
});

test('Zeichnung: Text in Formen steht mittig, Beschriftungen sitzen auf der Linie', () => {
  const scene = buildScene(sample(), { theme: 'light' });
  const text = flat(group(scene.nodes, 'shape-ziel001').children).find((n) => n.t === 'text') as Extract<Node, { t: 'text' }>;
  const line = text.lines[0];
  assert.equal(line.text, 'Startseite');
  assert.ok(Math.abs(line.x + line.width / 2 - 760) < 0.01);
  assert.ok(line.y > 120 && line.y < 145);
  const label = flat(group(scene.nodes, 'line-bc00001').children).filter((n) => n.t === 'text') as Extract<Node, { t: 'text' }>[];
  assert.equal(label[0].lines[0].text, 'ja');
  // Gestrichelt und in der gewählten Farbe
  const path = flat(group(scene.nodes, 'line-bc00001').children).find((n) => n.t === 'path') as Extract<Node, { t: 'path' }>;
  assert.equal(path.stroke, '#3fb950');
  assert.ok(path.dash);
});

test('Zeichnung: eine Notiz wächst mit ihrem Text – abgeschnitten wird nichts', () => {
  const text = Array.from({ length: 12 }, (_, i) => `Zeile ${i + 1}`).join('\n');
  const scene = buildScene([make('note', 0, 0, 200, 60, { text })], { theme: 'light' });
  const [, paper, lines] = (scene.nodes[0] as Extract<Node, { t: 'group' }>).children as [Node, Extract<Node, { t: 'rect' }>, Extract<Node, { t: 'text' }>];
  assert.equal(lines.lines.length, 12);
  assert.ok(paper.h > 12 * 21);
  assert.ok(lines.lines[11].y < paper.y + paper.h);
  assert.ok(scene.bounds.h >= paper.h);
});

test('Zeichnung: helles und dunkles Design unterscheiden sich, Notizen bleiben gleich', () => {
  const light = buildScene(sample(), { theme: 'light' });
  const dark = buildScene(sample(), { theme: 'dark' });
  assert.notEqual(light.theme.canvas, dark.theme.canvas);
  const ink = (scene: typeof light) => (flat(group(scene.nodes, 'shape-ziel001').children).find((n) => n.t === 'text') as Extract<Node, { t: 'text' }>).color;
  assert.notEqual(ink(light), ink(dark));
  const paper = (scene: typeof light) => (group(scene.nodes, 'note-lose0001').children[1] as Extract<Node, { t: 'rect' }>).fill;
  assert.equal(paper(light), paper(dark));
});

test('Zeichnung: unbrauchbare Daten und unbekannte Arten kippen den Export nicht', () => {
  const odd = [
    make('note', 0, 0, 200, 100, { text: 12345, color: { nicht: 'gültig' } }),
    make('line', 0, 200, 1, 1, { a: 'kaputt', b: null, pts: [1, 'x'], arrow: 1, title: ['kein', 'Text'] }),
    make('checklist', 300, 0, 260, 120, { items: 'keine Liste', title: null }),
    make('draw', 600, 0, 100, 50, { pts: 'x' }),
    make('shape', 0, 400, 2, 2, { kind: 'stern', text: 'winzig' }),
    make('file', 300, 400, 300, 76, {}),
    { ...make('note', 0, 600, Number.NaN, 100, {}), id: 'ohne-breite01' },
    make('neueart' as Item['type'], 600, 400, 240, 90, { title: 'Eine Art, die der Export nicht kennt' }, 'neue-art0001'),
  ];
  const scene = buildScene(odd, { theme: 'dark' });
  assert.ok(scene.count >= 5);
  assert.ok(!scene.nodes.some((n) => n.t === 'group' && n.id === 'ohne-breite01'));
  const unknown = flat(group(scene.nodes, 'neue-art0001').children).find((n) => n.t === 'text') as Extract<Node, { t: 'text' }>;
  assert.equal(unknown.lines.map((l) => l.text).join(' '), 'Eine Art, die der Export nicht kennt');
  assert.ok(toSvg(scene, { text: 'text' }).includes('</svg>'));
  // Leer geht auch
  const empty = buildScene([], { theme: 'light' });
  assert.equal(empty.count, 0);
  assert.deepEqual(pageOf(empty), { x: -48, y: -48, w: 96, h: 96 });
});

test('Bilder: der Export nennt, was er braucht – hochgeladene Dateien und Bilder im Netz', () => {
  const refs = imageRefs([
    make('image', 0, 0, 300, 200, { fileId: 'datei0000001' }),
    make('image', 0, 300, 600, 400, { fileId: 'datei0000001' }),
    make('image', 0, 800, 100, 100, { src: 'https://beispiel.de/bild.png' }),
    make('image', 0, 900, 100, 100, { src: 'javascript:alert(1)' }),
    make('link', 0, 1000, 300, 200, { url: 'https://beispiel.de', image: 'https://beispiel.de/vorschau.jpg' }),
    make('embed', 0, 1300, 480, 300, { provider: 'youtube', key: 'abcdefghijk' }),
    make('note', 0, 1700, 100, 100, {}),
  ]);
  assert.deepEqual(refs.map((r) => r.key), ['file:datei0000001', 'url:https://beispiel.de/bild.png', 'url:https://beispiel.de/vorschau.jpg', 'url:https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg']);
  // Dieselbe Datei an zwei Stellen: einmal laden, in der größeren Anzeigegröße
  assert.deepEqual([refs[0].w, refs[0].h], [600, 400]);
});

// ───────── SVG ─────────

test('SVG: Text bleibt Text, Sonderzeichen sind maskiert, Schriften sind eingebettet', async () => {
  const items = [...sample(), make('note', 0, 600, 600, 120, { text: 'Zeichen <b> & "x" bleiben Text' }, 'note-zeichen1')];
  const scene = buildScene(items, { theme: 'light' });
  const svg = toSvg(scene, { text: 'text', title: 'Test & <Titel>' });
  assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('<title>Test &amp; &lt;Titel&gt;</title>'));
  assert.ok(svg.includes('Zeichen &lt;b&gt; &amp; &quot;x&quot; bleiben Text'));
  assert.ok(!svg.includes('<b>'));
  assert.ok(svg.includes("@font-face{font-family:'Geist'"));
  assert.ok(svg.includes("@font-face{font-family:'Bricolage Grotesque'"));
  assert.ok(svg.includes('unicode-range:U+0000-00FF'));
  for (const it of items) assert.ok(svg.includes(`id="item-${it.id}"`), it.id);
  // Die Datei ist gültiges SVG: ein Zeichenprogramm kann sie lesen
  const page = pageOf(scene);
  assert.ok(svg.includes(`viewBox="${page.x} ${page.y} ${page.w} ${page.h}"`));
  const image = await renderAsync(svg, { font: { loadSystemFonts: false }, logLevel: 'off' });
  assert.deepEqual([image.width, image.height], [page.w, page.h]);
});

test('SVG fürs Bild: Buchstaben als Umrisse, keine Schrift nötig; Hintergrund abschaltbar', () => {
  const scene = buildScene(sample(), { theme: 'dark' });
  const outline = toSvg(scene, { text: 'outline' });
  assert.ok(!outline.includes('<text'));
  assert.ok(!outline.includes('@font-face'));
  assert.ok(outline.includes('<use href="#g0"'));
  const page = pageOf(scene);
  const backdrop = `<rect x="${page.x}" y="${page.y}" width="${page.w}" height="${page.h}" fill="${scene.theme.canvas}"/>`;
  assert.ok(outline.includes(backdrop));
  assert.ok(!toSvg(scene, { text: 'outline', background: false }).includes(backdrop));
});

test('XML-Text: Steuerzeichen und halbe Zeichenpaare fallen weg', () => {
  assert.equal(xml(`a${String.fromCharCode(0)}b${String.fromCharCode(0xd800)}c${String.fromCharCode(11)}d`), 'abcd');
  assert.equal(xml('Zeile\numbruch\tTab 🚀'), 'Zeile\numbruch\tTab 🚀');
});

// ───────── PNG und PDF ─────────

const pngSize = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
const isPng = (png: Buffer) => png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

test('PNG: Maßstab wie gewünscht, bei riesigen Flächen so weit verkleinert, dass das Bild handhabbar bleibt', () => {
  assert.equal(pngScale({ w: 2000, h: 1000 }, 2), 2);
  assert.equal(pngScale({ w: 2000, h: 1000 }, 99), 4);
  assert.equal(pngScale({ w: 2000, h: 1000 }, Number.NaN), 2);
  const huge = { w: 9832, h: 20765 };
  const scale = pngScale(huge, 2);
  assert.ok(scale < 1);
  assert.ok(huge.h * scale <= MAX_PNG_SIDE);
  assert.ok(huge.w * scale * huge.h * scale <= MAX_PNG_PIXELS);
  // … aber nicht kleiner als nötig
  assert.ok(huge.h * (scale + 0.01) > MAX_PNG_SIDE);
});

test('PNG und PDF eines Bereichs', async () => {
  const items = sample();
  const scene = buildScene(items, { theme: 'light' });
  const page = pageOf(scene);

  const png = await renderBoard('png', { title: 'Test', items, theme: 'light', scale: 1.5 });
  assert.ok(isPng(png.body));
  assert.deepEqual(pngSize(png.body), [png.width, png.height]);
  assert.deepEqual([png.width, png.height, png.scale, png.count], [Math.round(page.w * 1.5), Math.round(page.h * 1.5), 1.5, items.length]);

  const pdf = await renderBoard('pdf', { title: 'Test', items, theme: 'dark' });
  const raw = pdf.body.toString('latin1');
  assert.ok(raw.startsWith('%PDF-'));
  assert.ok(raw.trimEnd().endsWith('%%EOF'));
  assert.equal(raw.match(/\/Type \/Page\b/g)?.length, 1);
  // Eine Seite in der Größe des Inhalts: 0,75 Punkt je Pixel
  const box = raw.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(box);
  assert.ok(Math.abs(Number(box![1]) - page.w * 0.75) < 0.01 && Math.abs(Number(box![2]) - page.h * 0.75) < 0.01);
  // Die Schriften stecken im PDF, der Text ist also echter Text
  assert.ok(/\/FontFile2|\/FontFile3/.test(raw));

  const svg = await renderBoard('svg', { title: 'Test', items, theme: 'light' });
  assert.ok(svg.body.toString('utf8').includes('<text'));
  assert.deepEqual([svg.width, svg.height], [page.w, page.h]);
});

test('PNG in Streifen ergibt dasselbe Bild wie in einem Stück', async () => {
  const scene = buildScene(sample(), { theme: 'light' });
  const page = pageOf(scene);
  const svg = toSvg(scene, { text: 'outline' });
  const whole = await rasterize(svg, page, 0.5, true);
  const strips = await rasterize(svg, page, 0.5, true, { direct: 0, strip: 40 * whole.width });
  assert.ok(isPng(strips.data));
  assert.deepEqual([strips.width, strips.height], [whole.width, whole.height]);
  assert.deepEqual(pngSize(strips.data), [whole.width, whole.height]);
  // Die Bilddaten sind vollständig: je Zeile ein Filter-Byte und vier Bytes je Pixel
  const idat = strips.data.subarray(8 + 25 + 8, strips.data.length - 12 - 4);
  assert.equal(zlib.inflateSync(idat).length, whole.height * (1 + whole.width * 4));
  // Beide Bilder wieder einlesen und Pixel für Pixel vergleichen
  const pixels = async (png: Buffer) => (await renderAsync(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${whole.width}" height="${whole.height}"><image width="${whole.width}" height="${whole.height}" href="data:image/png;base64,${png.toString('base64')}"/></svg>`,
    { font: { loadSystemFonts: false }, logLevel: 'off' },
  )).pixels;
  const a = await pixels(whole.data);
  const b = await pixels(strips.data);
  let differ = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 2) differ++;
  assert.ok(differ / a.length < 0.001, `${differ} von ${a.length} Farbwerten weichen ab`);
});

test('Bilder werden für den Export passend gemacht: klein bleibt, GIF wird PNG, Unbekanntes fällt weg', async () => {
  const gif = Buffer.from('47494638396101000100800000ff00000000002c00000000010001000002024401003b', 'hex');
  const fromGif = await prepareImage(gif, 'image/gif', { w: 1, h: 1 }, { w: 100, h: 100 });
  assert.equal(fromGif?.mime, 'image/png');
  assert.ok(isPng(fromGif!.data));
  const small = (await renderAsync('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>')).asPng();
  assert.equal((await prepareImage(small, 'image/png', { w: 8, h: 8 }, { w: 100, h: 100 }))?.data, small);
  assert.equal(await prepareImage(Buffer.from('x'), 'image/avif', null, { w: 100, h: 100 }), null);
  // Mit Bild in der Zeichnung: es landet im SVG und stört weder PNG noch PDF
  const item = make('image', 0, 0, 200, 120, { fileId: 'datei0000001', title: 'Unterschrift' });
  const images = new Map([['file:datei0000001', fromGif!]]);
  const svg = await renderBoard('svg', { title: 'Bild', items: [item], theme: 'light', images });
  assert.ok(svg.body.toString('utf8').includes('href="data:image/png;base64,'));
  assert.ok(isPng((await renderBoard('png', { title: 'Bild', items: [item], theme: 'light', images, scale: 1 })).body));
  assert.ok((await renderBoard('pdf', { title: 'Bild', items: [item], theme: 'light', images })).body.toString('latin1').includes('/Subtype /Image'));
});

test('Ein großer Bereich mit mehreren hundert Elementen lässt sich in allen Formaten ausgeben', async () => {
  // 12 Rahmen mit je 20 Formen, 10 Notizen und 19 Pfeilen = 600 Elemente
  let items: Item[] = [];
  for (let f = 0; f < 12; f++) {
    const fx = (f % 4) * 2300;
    const fy = Math.floor(f / 4) * 1500;
    items.push(make('frame', fx, fy, 2200, 1400, { title: `Ablauf ${f + 1}`, color: ['blue', 'green', 'orange', 'purple'][f % 4] }, `gross-fr${String(f).padStart(4, '0')}`));
    const shapes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const id = `gross-s${String(f * 100 + i).padStart(5, '0')}`;
      shapes.push(id);
      items.push(make('shape', fx + 60 + (i % 5) * 420, fy + 80 + Math.floor(i / 5) * 220, 260, 96, { kind: ['rect', 'ellipse', 'diamond'][i % 3], color: i % 4 ? 'auto' : 'teal', text: `Schritt ${i + 1}: prüfen und\nweitergeben` }, id));
    }
    for (let i = 0; i < 10; i++) {
      items.push(make('note', fx + 60 + i * 210, fy + 1000, 200, 160, { color: ['yellow', 'pink', 'blue'][i % 3], text: 'Hinweis zu diesem Ablauf – mit etwas Text, der über mehrere Zeilen läuft.' }));
    }
    for (let i = 0; i + 1 < shapes.length; i++) {
      items.push(make('line', 0, 0, 1, 1, { from: shapes[i], to: shapes[i + 1], a: [0, 0], b: [1, 1], arrow: true, route: i % 2 ? 'elbow' : 'straight', ...(i % 5 ? {} : { title: 'weiter' }) }, `gross-l${String(f * 100 + i).padStart(5, '0')}`));
    }
  }
  const all = byId(items);
  for (const [id, g] of routeLines(all, items.filter((it) => it.type === 'line').map((it) => it.id))) {
    Object.assign(all[id], { x: g.x, y: g.y, w: g.w, h: g.h });
    Object.assign(all[id].data, { a: g.a, b: g.b, ...(g.pts ? { pts: g.pts } : {}) });
  }
  assert.equal(items.length, 600);

  const svg = await renderBoard('svg', { title: 'Groß', items, theme: 'light' });
  assert.equal(svg.count, 600);
  assert.ok(svg.width > 9000 && svg.height > 4400);
  const pdf = await renderBoard('pdf', { title: 'Groß', items, theme: 'light' });
  assert.ok(pdf.body.toString('latin1', 0, 5) === '%PDF-');
  const png = await renderBoard('png', { title: 'Groß', items, theme: 'dark', scale: 2 });
  assert.ok(isPng(png.body));
  assert.ok(png.width <= MAX_PNG_SIDE && png.height <= MAX_PNG_SIDE);
  assert.deepEqual(pngSize(png.body), [png.width, png.height]);
  const doc = boardJson({ board: { id: 'b', name: 'Groß' }, items, scope: 'board', app: '' });
  assert.equal(doc.connections.length, 12 * 19);
});
