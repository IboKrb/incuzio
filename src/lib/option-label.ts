// Anzeige gespeicherter Auswahl-Werte: Die Vorlagen speichern deutsche Kennungen ('entschieden', 'Kritisch' …), gezeigt
// wird der Text der Oberflächensprache (structure:options.*). Die Daten bleiben unverändert. Ohne DOM, testbar.
import { presetOptionKey } from '../../shared/structure.ts';
import type { PresetOptionKey, StructField } from '../../shared/structure.ts';

/** Schlüssel für die Anzeige eines gespeicherten Feldwerts – nur bei Auswahl-Feldern; null = so zeigen, wie er ist. */
export function optionKey(field: Pick<StructField, 'type'>, value: string): `structure:${PresetOptionKey}` | null {
  if (field.type !== 'select') return null;
  const key = presetOptionKey(value);
  return key ? `structure:${key}` : null;
}
