// Farben je Person in der Statistik: jede Person in ihrer Mitgliederfarbe – dieselbe wie an Avatar und Cursor.
// Haben zwei dieselbe Farbe gewählt, bekommt die spätere eine freie, damit sich die Stücke einer Säule unterscheiden.
// Ohne DOM, testbar.

/** Die Farben, die man im Profil wählen kann (wie server/routes.ts USER_COLORS) */
export const PROFILE_COLORS = ['#ff7a1a', '#f0453a', '#ee4d9b', '#8b5cf6', '#3b82f6', '#14b8a6', '#3fb950', '#f5b800', '#06b6d4', '#e879f9'];

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Name → Farbe, in der Reihenfolge von `people` vergeben. Die eigene Mitgliederfarbe gilt, solange sie noch frei ist;
 * sonst (oder ohne gültige Farbe) die erste Farbe aus `spare`, die niemand hat und niemand gewählt hat.
 */
export function personColors(people: { name: string; color?: string | null }[], spare: readonly string[] = PROFILE_COLORS): Map<string, string> {
  const norm = (c: unknown) => (typeof c === 'string' && HEX.test(c) ? c.toLowerCase() : null);
  const wanted = new Set(people.map((p) => norm(p.color)).filter((c): c is string => !!c));
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const p of people) {
    const own = norm(p.color);
    if (own && !used.has(own) && !out.has(p.name)) {
      out.set(p.name, own);
      used.add(own);
    }
  }
  const pool = [...new Set(spare.map(norm).filter((c): c is string => !!c))];
  let cycle = 0;
  for (const p of people) {
    if (out.has(p.name)) continue;
    const pick = pool.find((c) => !used.has(c) && !wanted.has(c)) ?? pool.find((c) => !used.has(c)) ?? pool[cycle++ % Math.max(1, pool.length)] ?? '#8c8e9a';
    out.set(p.name, pick);
    used.add(pick);
  }
  return out;
}
