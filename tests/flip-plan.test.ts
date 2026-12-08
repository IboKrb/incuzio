// Tests für das Kanban-Gleiten (src/lib/flip-plan.ts): `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planFlip } from '../src/lib/flip-plan.ts';
import type { CardBox } from '../src/lib/flip-plan.ts';

const cards = (list: [string, number, number, number, boolean?][]) =>
  new Map<string, CardBox>(list.map(([id, x, y, col, visible]) => [id, { x, y, col, ...(visible === undefined ? {} : { visible }) }]));

test('Spaltenwechsel: cross, Versatz = alt − neu', () => {
  const plan = planFlip(cards([['a', 10, 100, 0], ['b', 10, 200, 0]]), cards([['a', 300, 50, 1], ['b', 10, 200, 0]]));
  assert.deepEqual(plan.moves, [{ id: 'a', dx: -290, dy: 50, cross: true }]);
  assert.deepEqual(plan.enters, []);
});

test('gleiche Spalte, neue Reihenfolge: kein cross', () => {
  const plan = planFlip(cards([['a', 10, 100, 0], ['b', 10, 200, 0]]), cards([['a', 10, 200, 0], ['b', 10, 100, 0]]));
  assert.deepEqual(plan.moves, [{ id: 'a', dx: 0, dy: -100, cross: false }, { id: 'b', dx: 0, dy: 100, cross: false }]);
});

test('selbst gezogene Karte gleitet nicht', () => {
  const plan = planFlip(cards([['a', 10, 100, 0], ['b', 10, 200, 0]]), cards([['a', 300, 100, 1], ['b', 10, 100, 0]]), { skip: 'a' });
  assert.deepEqual(plan.moves.map((m) => m.id), ['b']);
});

test('neue Karten blenden ein – außer bei Masse', () => {
  const before = cards([['a', 10, 100, 0], ['b', 10, 200, 0], ['c', 10, 300, 0], ['d', 10, 400, 0]]);
  const plan = planFlip(before, cards([['a', 10, 100, 0], ['b', 10, 200, 0], ['c', 10, 300, 0], ['d', 10, 400, 0], ['n', 300, 100, 1]]));
  assert.deepEqual(plan.enters, ['n']);
  // 31 neue
  const big = new Map(before);
  for (let i = 0; i < 31; i++) big.set(`n${i}`, { x: 0, y: i * 10, col: 2 });
  const lots = new Map(big);
  for (let i = 0; i < 40; i++) { lots.set(`o${i}`, { x: 0, y: 0, col: 3 }); before.set(`o${i}`, { x: 0, y: 0, col: 3 }); }
  assert.deepEqual(planFlip(before, lots), { moves: [], enters: [] });
  // 6 von 10 neu: mehr als die Hälfte
  const b4 = cards([['a', 0, 0, 0], ['b', 0, 10, 0], ['c', 0, 20, 0], ['d', 0, 30, 0]]);
  const a10 = new Map(b4);
  for (let i = 0; i < 6; i++) a10.set(`n${i}`, { x: 0, y: 100 + i, col: 1 });
  assert.deepEqual(planFlip(b4, a10), { moves: [], enters: [] });
});

test('Deckel, Kleinstversatz und Unsichtbares', () => {
  const before = new Map<string, CardBox>();
  const after = new Map<string, CardBox>();
  for (let i = 0; i < 61; i++) {
    before.set(`c${i}`, { x: 0, y: i * 10, col: 0 });
    after.set(`c${i}`, { x: 0, y: i * 10 + 50, col: 0 });
  }
  assert.deepEqual(planFlip(before, after), { moves: [], enters: [] });
  const plan = planFlip(
    cards([['a', 0, 0, 0], ['b', 0, 100, 0], ['c', 0, 200, 0]]),
    cards([['a', 0.5, 0.5, 0], ['b', 0, 300, 0, false], ['c', 0, 250, 0]]),
  );
  assert.deepEqual(plan.moves.map((m) => m.id), ['c']);
});

test('leeres Vorher: nichts', () => {
  assert.deepEqual(planFlip(new Map(), cards([['a', 0, 0, 0]])), { moves: [], enters: [] });
});
