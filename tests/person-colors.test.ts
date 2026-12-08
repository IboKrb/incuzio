// Tests für die Farben je Person in der Statistik (src/lib/person-colors.ts): `npm test`.
// Jede Person erscheint in ihrer Mitgliederfarbe; nur bei doppelten oder ungültigen Farben springt eine freie ein.
import test from 'node:test';
import assert from 'node:assert/strict';
import { personColors, PROFILE_COLORS } from '../src/lib/person-colors.ts';

test('personColors: jede Person in ihrer Mitgliederfarbe – unabhängig von der Reihenfolge', () => {
  const people = [{ name: 'Ada', color: '#3fb950' }, { name: 'Ben', color: '#ee4d9b' }, { name: 'Cem', color: '#ff7a1a' }];
  const a = personColors(people);
  assert.equal(a.get('Ada'), '#3fb950');
  assert.equal(a.get('Ben'), '#ee4d9b');
  assert.equal(a.get('Cem'), '#ff7a1a');
  const b = personColors([...people].reverse());
  assert.deepEqual([...b.entries()].sort(), [...a.entries()].sort());
});

test('personColors: Großbuchstaben in der gespeicherten Farbe stören nicht', () => {
  assert.equal(personColors([{ name: 'Ada', color: '#3FB950' }]).get('Ada'), '#3fb950');
});

test('personColors: doppelte Farbe – die spätere bekommt eine freie, die niemand gewählt hat', () => {
  const m = personColors([
    { name: 'Ada', color: '#ff7a1a' },
    { name: 'Ben', color: '#ff7a1a' },
    { name: 'Cem', color: '#f0453a' },
  ]);
  assert.equal(m.get('Ada'), '#ff7a1a');
  assert.equal(m.get('Cem'), '#f0453a');
  const ben = m.get('Ben')!;
  assert.ok(!['#ff7a1a', '#f0453a'].includes(ben), ben);
  assert.ok(PROFILE_COLORS.includes(ben), ben);
  assert.equal(new Set(m.values()).size, 3);
});

test('personColors: ohne oder mit ungültiger Farbe springt eine freie ein', () => {
  const m = personColors([{ name: 'Ada', color: null }, { name: 'Ben', color: 'blue' }, { name: 'Cem', color: '#ff7a1a' }]);
  assert.equal(m.get('Cem'), '#ff7a1a');
  assert.notEqual(m.get('Ada'), '#ff7a1a');
  assert.notEqual(m.get('Ben'), '#ff7a1a');
  assert.equal(new Set(m.values()).size, 3);
});

test('personColors: reicht die Palette nicht, geht es mit den Ersatzfarben weiter', () => {
  const people = Array.from({ length: 12 }, (_, i) => ({ name: `P${i}`, color: '#ff7a1a' }));
  const m = personColors(people, [...PROFILE_COLORS, '#111111', '#222222']);
  assert.equal(m.size, 12);
  assert.equal(new Set(m.values()).size, 12);
});
