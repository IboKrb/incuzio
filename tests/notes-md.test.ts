// Markdown der Notizbuch-Seiten (shared/notes-md.ts): lesen, als HTML zeigen und aus dem Editor zurück – ohne Browser.
// Der Editor schreibt sein HTML mit htmlToMd zurück; hier ersetzt ein kleiner HTML-Leser den Browser. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appLinks, htmlToMd, mdPlain, mdToHtml, normalizeMd, parseBlocks, safeHref, wikiTitles } from '../shared/notes-md.ts';
import type { DomLike } from '../shared/notes-md.ts';

// ───────── Ein kleiner HTML-Leser (reicht für das, was mdToHtml und der Editor erzeugen) ─────────

interface Node extends DomLike { childNodes: Node[]; attrs: Record<string, string> }
const VOID = new Set(['BR', 'HR', 'IMG']);
const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

function el(name: string, attrs: Record<string, string> = {}): Node {
  const node: Node = {
    nodeType: 1, nodeName: name, attrs, childNodes: [],
    get textContent() { return node.childNodes.map((c) => c.textContent).join(''); },
    getAttribute: (n: string) => (n in attrs ? attrs[n] : null),
  } as Node;
  return node;
}
function parseHtml(html: string): Node {
  const root = el('DIV');
  const stack: Node[] = [root];
  const re = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[3] !== undefined) {
      const text = decode(m[3]);
      top.childNodes.push({ nodeType: 3, nodeName: '#text', textContent: text, childNodes: [], attrs: {} } as Node);
      continue;
    }
    const name = m[1].toUpperCase();
    if (m[0].startsWith('</')) {
      while (stack.length > 1 && stack.pop()!.nodeName !== name) { /* bis zum passenden Tag */ }
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of m[2].matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? '');
    const node = el(name, attrs);
    top.childNodes.push(node);
    if (!VOID.has(name) && !m[0].endsWith('/>')) stack.push(node);
  }
  return root;
}
const roundTrip = (md: string) => htmlToMd(parseHtml(mdToHtml(md)));

// ───────── Tests ─────────

test('Überschriften, Absätze, Hervorhebungen und Links kommen unverändert zurück', () => {
  const md = [
    '# Ideen für den Launch',
    'Ein Absatz mit **fett**, *kursiv*, ~~durch~~ und `code`.\nZweite Zeile im selben Absatz.',
    '## Links',
    'Siehe [Website](https://example.com/a?b=1) und https://incuzio.com sowie [[Besprechung 1]].',
    '### Klein',
    '---',
    '> Zitat in einer Zeile',
    '```\nconst x = 1;\nif (x < 2) {}\n```',
  ].join('\n\n');
  assert.equal(roundTrip(md), md);
});

test('Listen, nummerierte Listen und Checklisten – auch verschachtelt', () => {
  const md = [
    '- Punkt eins\n- Punkt zwei\n  - Unterpunkt\n    - Tiefer\n- Punkt drei',
    '1. Erstens\n2. Zweitens\n   1. Zwei a',
    '- [ ] Offen\n- [x] Erledigt\n  - [ ] Teilschritt',
  ].join('\n\n');
  assert.equal(roundTrip(md), md);
  const blocks = parseBlocks('- [x] Fertig\n- [ ] Offen');
  assert.equal(blocks[0].t, 'list');
  assert.deepEqual(blocks[0].t === 'list' && blocks[0].items.map((i) => i.checked), [true, false]);
});

test('Sonderzeichen im Text werden maskiert und bleiben Text', () => {
  for (const text of ['3 * 4 = 12', 'snake_case bleibt', '_unterstrichen_ ist kein Kursiv mehr', 'Tilde ~~ doppelt', '[[keine Seite]]', 'Klammer [a](b)', 'Rück\\strich *']) {
    const html = `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`;
    const md = htmlToMd(parseHtml(html));
    assert.equal(mdPlain(md), text, `„${text}“ → ${md}`);
  }
  // Zeilenanfänge, die sonst ein Block wären
  assert.equal(mdPlain(htmlToMd(parseHtml('<p># kein Titel</p><p>- keine Liste</p><p>1. keine Zahl</p>'))), '# kein Titel\n- keine Liste\n1. keine Zahl');
});

test('HTML im Markdown erscheint als Text, unsichere Links verschwinden', () => {
  const html = mdToHtml('<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=1>');
  assert.ok(!html.includes('<script'), html);
  assert.ok(!html.includes('<img'), html);
  assert.ok(!html.includes('href="javascript'), html);
  assert.ok(!html.includes('<a'), html);
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('/t/abc/b/def?page=ghi'), '/t/abc/b/def?page=ghi');
  assert.equal(safeHref('//evil.example'), null);
});

test('HTML aus dem Browser: div-Absätze, span-Stile, Einrückung als Liste in Liste', () => {
  const html = '<div>Erste Zeile</div><div><span style="font-weight: 700">fett</span> und <b>auch</b></div><div><br></div>'
    + '<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul><h4>Klein</h4><font>Rest</font>';
  assert.equal(htmlToMd(parseHtml(html)), 'Erste Zeile\n\n**fett** und **auch**\n\n- a\n  - b\n- c\n\n### Klein\n\nRest');
});

test('Wiki-Links, Links in die App und reiner Text', () => {
  const md = '# Plan\n\nSiehe [[Ideen]] und [[Budget 2027]], dazu [die Notiz](/t/team01/b/board0001?item=item00001) und https://x.example/t/a/b/board0002?page=page00002.';
  assert.deepEqual(wikiTitles(md), ['Ideen', 'Budget 2027']);
  assert.deepEqual(appLinks(md), [{ boardId: 'board0001', id: 'item00001' }, { boardId: 'board0002', id: 'page00002' }]);
  assert.equal(mdPlain(md).split('\n')[0], 'Plan');
  assert.ok(mdPlain(md).includes('Siehe Ideen und Budget 2027, dazu die Notiz'));
  const linked = mdToHtml('[[Ideen]]', { wikiHref: (t) => (t === 'Ideen' ? '/t/a/b/c?page=d' : null) });
  assert.match(linked, /class="wiki" data-wiki="Ideen" href="\/t\/a\/b\/c\?page=d"/);
  assert.match(mdToHtml('[[Fehlt]]', { wikiHref: () => null }), /class="wiki missing"/);
});

test('normalizeMd gleicht nur Formales an', () => {
  assert.equal(normalizeMd('a  \r\n\r\n\r\nb\n'), 'a\n\nb');
});

// ───────── Tabellen ─────────

test('Tabellen: lesen, als HTML zeigen und unverändert zurück', () => {
  const md = [
    'Einkauf für das Treffen:',
    '| Was | Wer | Preis |\n| --- | :---: | ---: |\n| Brot | **Mia** | 2,50 € |\n| Saft | [[Jonas]] |  |\n|  |  |  |',
    'Danach geht es weiter.',
  ].join('\n\n');
  const blocks = parseBlocks(md);
  assert.equal(blocks[1].t, 'table');
  if (blocks[1].t !== 'table') return;
  assert.deepEqual(blocks[1].head, ['Was', 'Wer', 'Preis']);
  assert.deepEqual(blocks[1].align, ['', 'center', 'right']);
  assert.deepEqual(blocks[1].rows, [['Brot', '**Mia**', '2,50 €'], ['Saft', '[[Jonas]]', ''], ['', '', '']]);
  const html = mdToHtml(md);
  assert.match(html, /<table><thead><tr><th>Was<\/th><th data-align="center">Wer<\/th>/);
  assert.match(html, /<td data-align="center"><strong>Mia<\/strong><\/td>/);
  assert.match(html, /<td><br><\/td>/, 'leere Zellen bleiben bearbeitbar');
  assert.equal(roundTrip(md), md);
  // Gesucht wird auch in Zellen, Seitentitel in Zellen zählen als Verweis
  assert.ok(mdPlain(md).includes('Brot · Mia · 2,50 €'));
  assert.deepEqual(wikiTitles(md), ['Jonas']);
});

test('Tabellen: Striche im Text, kurze und lange Zeilen, ohne Randstriche', () => {
  // „\|“ ist ein Strich im Text – auch in `Code`; zu kurze Zeilen werden aufgefüllt, zu lange gekürzt
  const md = String.raw`A | B
--- | ---
x \| y | ${'`'}a\|b${'`'}
| 1 | 2 | 3 |`;
  const blocks = parseBlocks(md);
  assert.equal(blocks.length, 1);
  if (blocks[0].t !== 'table') return assert.fail(JSON.stringify(blocks));
  assert.deepEqual(blocks[0].head, ['A', 'B']);
  assert.deepEqual(blocks[0].rows, [['x | y', '`a|b`'], ['1', '2']]);
  assert.match(mdToHtml(md), /<td>x \| y<\/td><td><code>a\|b<\/code><\/td>/);
  // „nur eins“ hat keinen Strich: Die Tabelle endet, der Rest ist Text
  const loose = parseBlocks('| A | B |\n| --- | --- |\n| 1 |\nText danach');
  assert.deepEqual(loose.map((b) => b.t), ['table', 'p']);
  if (loose[0].t === 'table') assert.deepEqual(loose[0].rows, [['1', '']]);
  // Striche im Text kommen maskiert zurück und bleiben eine Zelle
  const escaped = String.raw`| A |
| --- |
| x \| y |`;
  assert.equal(roundTrip(escaped), escaped);
});

test('Keine Tabelle ohne passende Trennzeile', () => {
  assert.deepEqual(parseBlocks('a | b\n---').map((b) => b.t), ['p'], 'zwei Spalten, aber nur eine in der Trennzeile');
  assert.deepEqual(parseBlocks('Preis | Menge').map((b) => b.t), ['p']);
  assert.deepEqual(parseBlocks('- a | b\n| --- | --- |').map((b) => b.t)[0], 'list');
});

test('Tabellen aus dem Editor und aus eingefügtem HTML (Excel, Webseiten)', () => {
  // Wie der Editor sie hat: Kopf in thead, leere Zellen mit <br>, Absätze und Umbrüche in Zellen werden zu Leerzeichen
  const editor = '<table><thead><tr><th>Aufgabe</th><th>Status</th></tr></thead><tbody>'
    + '<tr><td><p>Netz</p><p>bauen</p></td><td>offen<br>seit Montag</td></tr><tr><td><br></td><td><br></td></tr></tbody></table>';
  assert.equal(htmlToMd(parseHtml(editor)), '| Aufgabe | Status |\n| --- | --- |\n| Netz bauen | offen seit Montag |\n|  |  |');
  // Eingefügt: ohne thead, Ausrichtung als style, unterschiedlich lange Zeilen
  const pasted = '<table><tr><td style="text-align: right">Menge</td><td>Ding</td></tr><tr><td>3</td></tr></table><p>Text</p>';
  assert.equal(htmlToMd(parseHtml(pasted)), '| Menge | Ding |\n| ---: | --- |\n| 3 |  |\n\nText');
});
