// Auswahl-Werte der Vorlagen als Text einer Sprache – für Texte, die KIs und die REST-API bekommen.
// Gespeichert sind die Werte als deutsche Kennungen (z. B. „entschieden“, shared/structure.ts OPTION_KEYS); die Texte
// stehen in locales/<lang>/structure.json unter options.*. Daten-Felder (props in get_item, read_board, REST /items)
// gehen weiter roh hinaus – nur Fließtexte und Beschriftungen nutzen diese Hilfen.
//
//   optionText('en', 'Kritisch')                                    → 'Critical'
//   optionLabels('tr', { type: 'select', options: ['offen', 'X'] }) → { offen: 'açık' }
import { presetOptionKey } from '../shared/structure.ts';
import type { StructField } from '../shared/structure.ts';
import { tr } from './i18n.ts';

/** Text eines gespeicherten Auswahl-Werts in `lang`. Werte, die keine Vorlage kennt, kommen unverändert zurück. */
export function optionText(lang: string | null | undefined, value: string): string {
  const key = presetOptionKey(value);
  return key ? tr(lang, `structure:${key}`) : value;
}

/**
 * Beschriftungen der Optionen eines Auswahl-Felds in `lang`: Wert → Text, nur wo der Text vom gespeicherten Wert abweicht
 * (auf Deutsch also meist gar keine). undefined = nichts zu beschriften.
 */
export function optionLabels(lang: string | null | undefined, field: Pick<StructField, 'type' | 'options'>): Record<string, string> | undefined {
  if (field.type !== 'select' || !field.options?.length) return undefined;
  const out: Record<string, string> = {};
  for (const value of field.options) {
    const text = optionText(lang, value);
    if (text !== value) out[value] = text;
  }
  return Object.keys(out).length ? out : undefined;
}

type BriefField = { type: string; options?: string[]; required?: boolean };

/** Ein Feld der Kurzfassung mit `labels` direkt hinter `options` (Reihenfolge: name, type, options, labels, required). */
function labelField<F extends BriefField>(f: F, lang: string | null | undefined): F & { labels?: Record<string, string> } {
  const labels = optionLabels(lang, { type: f.type as StructField['type'], options: f.options });
  if (!labels) return f;
  const { required, ...rest } = f;
  return { ...rest, labels, ...(required ? { required } : {}) } as unknown as F & { labels: Record<string, string> };
}

/**
 * Kurzfassung der Struktur (structureBrief) mit `labels` an jedem Auswahl-Feld, das welche hat.
 * structureBrief selbst bleibt, wie es ist (shared).
 */
export function withOptionLabels<B extends { kinds: { fields: BriefField[] }[] }>(brief: B, lang: string | null | undefined): B {
  return { ...brief, kinds: brief.kinds.map((k) => ({ ...k, fields: k.fields.map((f) => labelField(f, lang)) })) };
}
