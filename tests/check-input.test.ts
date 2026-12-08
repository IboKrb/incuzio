// Eingabeprüfung der Werkzeuge (server/item-schema.ts checkInput): `npm test`.
// Fund aus der Abnahme „Repos + Bewegung“: update_repo erlaubt role "" (= Rolle entfernen); die Fehlermeldung bei einer
// falschen Rolle endete deshalb mit „…, other, “. Der leere Wert steht jetzt als "" in der Liste.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkInput } from '../server/item-schema.ts';
import { REPO_ROLES } from '../shared/types.ts';

const ROLE_SCHEMA = {
  type: 'object',
  properties: { repo: { type: 'string' }, role: { type: 'string', enum: [...REPO_ROLES, ''] } },
  required: ['repo'],
};

test('Auswahlliste mit leerem Wert: Fehlermeldung nennt "" statt einer leeren Stelle', () => {
  const err = checkInput(ROLE_SCHEMA, { repo: 'api', role: 'wizard' }, 'input', 'en');
  assert.ok(err, 'falsche Rolle wird abgelehnt');
  assert.match(err, /“wizard” is not allowed/);
  assert.match(err, /Possible: frontend, backend, .*other, ""$/);
  assert.doesNotMatch(err, /, $/);
});

test('Auswahlliste ohne leeren Wert: Meldung wie bisher, gültige Werte gehen durch', () => {
  const schema = { type: 'string', enum: ['low', 'high'] };
  assert.equal(checkInput(schema, 'mid', 'input.priority', 'en'), 'input.priority: “mid” is not allowed. Possible: low, high');
  assert.equal(checkInput(schema, 'high', 'input.priority', 'en'), null);
  assert.equal(checkInput(ROLE_SCHEMA, { repo: 'api', role: '' }, 'input', 'en'), null);
});
