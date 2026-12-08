// Die Farben der Board-Elemente – eine Quelle für die App und für den Export auf dem Server.

/** Pastelltöne für Notizen und Flächen */
export const PASTEL: Record<string, string> = {
  yellow: '#ffe066', orange: '#ffb86b', red: '#ff9b93', pink: '#ffa3d1', purple: '#cbacff',
  blue: '#93c8ff', teal: '#7fe0d1', green: '#a9e882', gray: '#d9dbe3',
};
/** Kräftige Töne für Linien, Stifte, Akzente */
export const VIVID: Record<string, string> = {
  yellow: '#f5b800', orange: '#ff7a1a', red: '#f0453a', pink: '#ee4d9b', purple: '#8b5cf6',
  blue: '#3b82f6', teal: '#14b8a6', green: '#3fb950', gray: '#8b90a0',
};

const own = (table: Record<string, string>, hue: unknown): string | undefined =>
  typeof hue === 'string' && Object.hasOwn(table, hue) ? table[hue] : undefined;

/** Pastellton einer Farbe; Unbekanntes wird gelb. */
export const pastelOf = (hue: unknown): string => own(PASTEL, hue) ?? PASTEL.yellow;
/** Kräftiger Ton einer Farbe – oder undefined, wenn sie dem Theme folgt ('auto'). */
export const vividOf = (hue: unknown): string | undefined => own(VIVID, hue);
