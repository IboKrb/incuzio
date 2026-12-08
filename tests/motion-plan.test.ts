// Tests für die Planung der Board-Bewegung (src/board/motion-plan.ts): `npm test`.
// Nur die reine Planung – abgespielt wird im Browser (motion.ts), das prüft die Browser-Abnahme.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Item, Op } from '../shared/types.ts';
import {
  ENTER_BATCH_MAX, GONE_MS, enterStyle, pickEntering, planRemoteGlides, planTidyGlides, screenRect, trimToVisible, visibleIn,
} from '../src/board/motion-plan.ts';
import type { Glide, View } from '../src/board/motion-plan.ts';

const box = (id: string, x = 0, y = 0, type: Item['type'] = 'note', data: Record<string, unknown> = {}): Item =>
  ({ id, type, x, y, w: 100, h: 80, z: 1, data, by: null }) as Item;
const line = (id: string, from: string | null, to: string | null): Item => box(id, 0, 0, 'line', { from, to });
const board = (...list: Item[]) => Object.fromEntries(list.map((it) => [it.id, it]));
const put = (it: Item): Op => ({ op: 'put', item: it });
const NOW = 1_000_000;
const VP = { w: 1000, h: 800 };
const HOME: View = { x: 0, y: 0, k: 1 };

test('pickEntering: nur neue IDs aus put, nur bei local und remote', () => {
  const items = board(box('a'));
  assert.deepEqual(pickEntering([put(box('n'))], items, 'local', new Map(), NOW), ['n']);
  assert.deepEqual(pickEntering([put(box('a'))], items, 'local', new Map(), NOW), []);
  assert.deepEqual(pickEntering([{ op: 'patch', id: 'a', patch: { x: 5 } }, { op: 'del', id: 'a' }], items, 'local', new Map(), NOW), []);
  assert.deepEqual(pickEntering([put(box('n'))], items, 'history', new Map(), NOW), []);
  assert.deepEqual(pickEntering([put(box('n'))], items, 'quiet', new Map(), NOW), []);
  assert.deepEqual(pickEntering([put(box('n'))], items, 'remote', new Map(), NOW), ['n']);
});

test('pickEntering: kürzlich verschwundene IDs kehren live ohne Einblenden zurück', () => {
  const recent = new Map([['n', NOW - 10_000]]);
  const old = new Map([['n', NOW - 6 * 60_000]]);
  assert.deepEqual(pickEntering([put(box('n'))], {}, 'remote', recent, NOW), []);
  assert.deepEqual(pickEntering([put(box('n'))], {}, 'remote', old, NOW), ['n']);
  assert.ok(NOW - (NOW - 6 * 60_000) > GONE_MS);
  // Eigenes Anlegen ist nie ein Rückgängig anderer
  assert.deepEqual(pickEntering([put(box('n'))], {}, 'local', recent, NOW), ['n']);
});

test('pickEntering: Deckel bei 60 neuen IDs, doppelte put einmal', () => {
  const ops = (n: number) => Array.from({ length: n }, (_, i) => put(box(`n${i}`)));
  assert.equal(pickEntering(ops(ENTER_BATCH_MAX + 1), {}, 'local', new Map(), NOW).length, 0);
  assert.equal(pickEntering(ops(ENTER_BATCH_MAX), {}, 'local', new Map(), NOW).length, 60);
  assert.deepEqual(pickEntering([put(box('n')), put({ ...box('n'), x: 40 })], {}, 'local', new Map(), NOW), ['n']);
});

test('enterStyle: Flächen und Linien blenden, der Rest kommt mit einem Hauch Größe', () => {
  for (const t of ['frame', 'line', 'draw', 'text'] as const) assert.equal(enterStyle(t), 'fade', t);
  for (const t of ['note', 'shape', 'entity'] as const) assert.equal(enterStyle(t), 'pop', t);
});

test('visibleIn/screenRect: Ansicht, Rand und Zoom', () => {
  const r = { x: 100, y: 100, w: 100, h: 80 };
  assert.ok(visibleIn(r, HOME, VP));
  // knapp außerhalb, aber im Rand von 80 px
  assert.ok(visibleIn({ x: 1050, y: 100, w: 100, h: 80 }, HOME, VP));
  assert.ok(visibleIn({ x: -170, y: 100, w: 100, h: 80 }, HOME, VP));
  assert.ok(!visibleIn({ x: 1100, y: 100, w: 100, h: 80 }, HOME, VP));
  assert.ok(!visibleIn({ x: 5000, y: 5000, w: 100, h: 80 }, HOME, VP));
  const v: View = { x: -200, y: 50, k: 0.5 };
  assert.deepEqual(screenRect({ x: 1000, y: 200, w: 100, h: 80 }, v), { x: 300, y: 150, w: 50, h: 40 });
  assert.ok(visibleIn({ x: 2000, y: 200, w: 100, h: 80 }, v, VP)); // → x 800
  assert.ok(!visibleIn({ x: 3000, y: 200, w: 100, h: 80 }, v, VP)); // → x 1300
});

test('planTidyGlides: move mit alter Lage, soft für Rahmen mit neuer Größe, line für Pfeile', () => {
  const before = board(
    box('a', 0, 0), box('b', 200, 0), box('c', 400, 0), box('f', 0, 300, 'frame'), box('g', 600, 300, 'frame'),
    line('l1', 'a', 'b'), line('l2', 'c', 'x'), line('l3', 'b', 'q'), line('l4', 'q', 'r'),
  );
  const ops: Op[] = [
    { op: 'patch', id: 'a', patch: { x: 50, y: 20 } },
    { op: 'patch', id: 'b', patch: { x: 200.4 } },
    { op: 'patch', id: 'c', patch: { x: 420 } },
    { op: 'patch', id: 'f', patch: { x: 10, w: 300 } },
    { op: 'patch', id: 'g', patch: { y: 340 } },
    { op: 'patch', id: 'l1', patch: { x: 1, data: { pts: [] } } },
  ];
  const plan = planTidyGlides(before, ops, ['a', 'b', 'c', 'f', 'g'], ['l1', 'l4']);
  assert.deepEqual(plan.get('a'), { kind: 'move', fromX: 0, fromY: 0 });
  assert.equal(plan.has('b'), false, 'Versatz unter 1 px');
  assert.deepEqual(plan.get('c'), { kind: 'move', fromX: 400, fromY: 0 });
  assert.deepEqual(plan.get('f'), { kind: 'soft' });
  assert.deepEqual(plan.get('g'), { kind: 'move', fromX: 600, fromY: 300 });
  assert.deepEqual(plan.get('l1'), { kind: 'line' });
  assert.deepEqual(plan.get('l2'), { kind: 'line' }, 'angedockt an bewegtem c, nicht in lines');
  assert.equal(plan.has('l3'), false, 'angedockt nur an b, das nicht gleitet');
  assert.equal(plan.has('l4'), false, 'in lines, aber unverändert');
});

test('planRemoteGlides: Aufräumen gleitet, Ziehen nicht', () => {
  const items = board(box('a', 0, 0), box('b', 0, 0), box('f', 0, 0, 'frame'), line('l', 'a', 'b'));
  const lastMove = new Map<string, number>();
  let plan = planRemoteGlides([{ op: 'patch', id: 'a', patch: { x: 30 } }, { op: 'patch', id: 'l', patch: { x: 5 } }], items, lastMove, NOW);
  assert.deepEqual(plan.get('a'), { kind: 'move', fromX: 0, fromY: 0 });
  assert.deepEqual(plan.get('l'), { kind: 'line' });
  // 40 ms später derselbe Gegenstand: ein Zieh-Schritt
  plan = planRemoteGlides([{ op: 'patch', id: 'a', patch: { x: 80 } }], { ...items, a: { ...items.a, x: 30 } }, lastMove, NOW + 40);
  assert.equal(plan.size, 0);
  // kleiner Schritt: nichts, aber die Zeit wird gemerkt
  plan = planRemoteGlides([{ op: 'patch', id: 'b', patch: { x: 10 } }, { op: 'patch', id: 'l', patch: { x: 5 } }], items, lastMove, NOW);
  assert.equal(plan.size, 0, 'Linie nur mit, wenn etwas gleitet');
  assert.equal(lastMove.get('b'), NOW);
  // nach Ruhe wieder gleiten
  plan = planRemoteGlides([{ op: 'patch', id: 'b', patch: { y: 100 } }], items, lastMove, NOW + 300);
  assert.deepEqual(plan.get('b'), { kind: 'move', fromX: 0, fromY: 0 });
  // Rahmen, der wandert und wächst: weich
  plan = planRemoteGlides([{ op: 'patch', id: 'f', patch: { x: 100, w: 400 } }], items, new Map(), NOW);
  assert.deepEqual(plan.get('f'), { kind: 'soft' });
  // nur Daten geändert: nichts
  assert.equal(planRemoteGlides([{ op: 'patch', id: 'a', patch: { data: { text: 'x' } } }], items, new Map(), NOW).size, 0);
});

test('trimToVisible: Deckel 150, unsichtbar fällt raus, Flugziel zählt', () => {
  const many = (n: number) => {
    const plan = new Map<string, Glide>();
    const rects: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (let i = 0; i < n; i++) {
      plan.set(`i${i}`, { kind: 'move', fromX: 10, fromY: 10 });
      rects[`i${i}`] = { x: 10, y: 10, w: 50, h: 50 };
    }
    return { plan, get: (id: string) => rects[id] };
  };
  const m151 = many(151);
  assert.equal(trimToVisible(m151.plan, m151.get, m151.get, [HOME], VP).size, 0);
  const m150 = many(150);
  assert.equal(trimToVisible(m150.plan, m150.get, m150.get, [HOME], VP).size, 150);

  const plan = new Map<string, Glide>([
    ['far', { kind: 'move', fromX: 9000, fromY: 9000 }],
    ['old', { kind: 'move', fromX: 100, fromY: 100 }],
    ['fly', { kind: 'move', fromX: 20000, fromY: 0 }],
  ]);
  const before: Record<string, { x: number; y: number; w: number; h: number }> = {
    far: { x: 9000, y: 9000, w: 50, h: 50 }, old: { x: 100, y: 100, w: 50, h: 50 }, fly: { x: 20000, y: 0, w: 50, h: 50 },
  };
  const now: typeof before = {
    far: { x: 9500, y: 9500, w: 50, h: 50 }, old: { x: 7000, y: 100, w: 50, h: 50 }, fly: { x: 20100, y: 0, w: 50, h: 50 },
  };
  const flight: View = { x: -20000, y: 0, k: 1 };
  let out = trimToVisible(plan, (id) => before[id], (id) => now[id], [HOME], VP);
  assert.deepEqual([...out.keys()], ['old'], 'sichtbar nur mit alter Lage bleibt');
  out = trimToVisible(plan, (id) => before[id], (id) => now[id], [HOME, flight], VP);
  assert.deepEqual([...out.keys()].sort(), ['fly', 'old']);
});
