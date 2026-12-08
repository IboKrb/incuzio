// Tests für die Reihenfolge beim Abspielen (shared/play.ts): `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Item } from '../shared/types.ts';
import { playOrder, stepLabel } from '../shared/play.ts';

const box = (id: string, x: number, y: number, data: Record<string, unknown> = {}, type = 'shape'): Item =>
  ({ id, type, x, y, w: 200, h: 90, z: 1, data: { text: id, ...data }, by: null }) as unknown as Item;
const arrow = (id: string, from: string, to: string, title = ''): Item =>
  ({ id, type: 'line', x: 0, y: 0, w: 0, h: 0, z: 1, data: { from, to, title }, by: null }) as unknown as Item;
const board = (...list: Item[]) => Object.fromEntries(list.map((it) => [it.id, it]));

// Ablauf im Rahmen „flow“: start → frage → (nein) pruefen → (stimmt) ok; frage → (ja) stop; pruefen → (falsch) stop. Daneben eine lose Notiz.
const FLOW = board(
  { ...box('flow', 0, 0, { title: 'Anmelden' }, 'frame'), w: 1400, h: 400 } as Item,
  box('start', 40, 150), box('frage', 300, 150), box('pruefen', 560, 100), box('ok', 820, 60), box('stop', 820, 240),
  box('notiz', 40, 300, { text: 'Randbemerkung' }, 'note'),
  box('draussen', 3000, 3000),
  arrow('l1', 'start', 'frage'), arrow('l2', 'frage', 'pruefen', 'nein'), arrow('l3', 'frage', 'stop', 'ja'),
  arrow('l4', 'pruefen', 'ok', 'stimmt'), arrow('l5', 'pruefen', 'stop', 'falsch'),
);

test('Ein Rahmen wird den Pfeilen nach abgespielt; lose Notizen und Elemente außerhalb gehören nicht dazu', () => {
  const steps = playOrder(FLOW, ['flow']);
  assert.deepEqual(steps.map((s) => s.id), ['start', 'frage', 'pruefen', 'ok', 'stop']);
  assert.deepEqual(steps[1].next, [{ to: 'pruefen', label: 'nein' }, { to: 'stop', label: 'ja' }]);
  assert.deepEqual(steps[4].next, []);
});

test('Ein einzelnes Element: von dort den Pfeilen nach', () => {
  assert.deepEqual(playOrder(FLOW, ['pruefen']).map((s) => s.id), ['pruefen', 'ok', 'stop']);
  // Führt kein Pfeil weg, gilt der Rahmen um das Element – angefangen beim gewählten
  assert.deepEqual(playOrder(FLOW, ['ok']).map((s) => s.id), ['ok', 'start', 'frage', 'pruefen', 'stop']);
});

test('Ohne Pfeile zählt die Lage: Zeile für Zeile von oben links nach unten rechts', () => {
  const tour = board(box('c', 500, 300), box('a', 0, 0), box('b', 500, 10), box('d', 0, 310), { ...box('f', -50, -50, {}, 'frame'), w: 900, h: 600 } as Item);
  assert.deepEqual(playOrder(tour, []).map((s) => s.id), ['a', 'b', 'd', 'c']);
  assert.deepEqual(playOrder(tour, ['f']).map((s) => s.id), ['a', 'b', 'd', 'c']);
  // Mehrere ausgewählte Elemente: genau diese
  assert.deepEqual(playOrder(tour, ['c', 'a']).map((s) => s.id), ['a', 'c']);
});

test('Kreise enden, jeder Schritt kommt einmal; Verbindungs-Art dient als Beschriftung', () => {
  const loop = board(box('x', 0, 0), box('y', 300, 0), box('z', 600, 0), arrow('1', 'x', 'y'), arrow('2', 'y', 'z'), arrow('3', 'z', 'x'));
  const steps = playOrder(loop, [], () => 'ruft auf');
  assert.deepEqual(steps.map((s) => s.id), ['x', 'y', 'z']);
  assert.equal(steps[0].next[0].label, 'ruft auf');
});

test('Namen für die Schritt-Karte', () => {
  assert.equal(stepLabel(box('a', 0, 0, { title: 'Titel', text: 'Text' })), 'Titel');
  assert.equal(stepLabel(box('a', 0, 0, { text: 'Erste Zeile\nzweite' })), 'Erste Zeile');
  assert.equal(stepLabel(box('a', 0, 0, { text: '', url: 'https://www.example.org/x' }, 'link')), 'example.org/x');
  assert.equal(stepLabel(box('a', 0, 0, { text: '' })), ''); // Ersatztext setzt die Oberfläche (board:player.unnamed)
});
