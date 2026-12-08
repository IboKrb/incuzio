// Tests für die Anzeige gespeicherter Auswahl-Werte (src/lib/option-label.ts): `npm test`.
// Die Vorlagen speichern deutsche Kennungen; die Oberfläche zeigt sie in ihrer Sprache (structure:options.*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESET_IDS, presetCopy } from '../shared/structure.ts';
import { optionKey } from '../src/lib/option-label.ts';

const texts = (lang: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../locales/${lang}/structure.json`, import.meta.url), 'utf8')).options;

/** Alle Auswahl-Werte aller Vorlagen */
function presetValues(): string[] {
  const out: string[] = [];
  for (const id of PRESET_IDS) {
    for (const kind of presetCopy(id).kinds) {
      for (const field of kind.fields) if (field.type === 'select') out.push(...(field.options ?? []));
    }
  }
  return out;
}

test('optionKey: Auswahl-Werte der Vorlagen bekommen einen Schlüssel', () => {
  assert.equal(optionKey({ type: 'select' }, 'entschieden'), 'structure:options.decided');
  assert.equal(optionKey({ type: 'select' }, 'gering'), 'structure:options.slight');
  assert.equal(optionKey({ type: 'select' }, 'Datei-Ablage'), 'structure:options.fileStorage');
});

test('optionKey: andere Feldarten und unbekannte Werte bleiben, wie sie sind', () => {
  assert.equal(optionKey({ type: 'text' }, 'entschieden'), null);
  assert.equal(optionKey({ type: 'person' }, 'Info'), null);
  assert.equal(optionKey({ type: 'select' }, 'Beta'), null);
  assert.equal(optionKey({ type: 'select' }, ''), null);
});

test('Vollständig: jeder Wert der Vorlagen hat einen Text in en, de und tr', () => {
  const values = presetValues();
  assert.ok(values.length >= 50, `nur ${values.length} Werte gefunden`);
  const langs = { en: texts('en'), de: texts('de'), tr: texts('tr') };
  for (const v of values) {
    const key = optionKey({ type: 'select' }, v);
    assert.ok(key, `kein Schlüssel für „${v}“`);
    const name = key.slice('structure:options.'.length);
    for (const [lang, opts] of Object.entries(langs)) assert.ok(opts[name]?.trim(), `${lang}: options.${name} fehlt (${v})`);
  }
});

test('Deutsch zeigt genau den gespeicherten Wert – in deutscher Oberfläche ändert sich nichts', () => {
  const de = texts('de');
  for (const v of presetValues()) {
    const key = optionKey({ type: 'select' }, v)!;
    assert.equal(de[key.slice('structure:options.'.length)], v);
  }
});
