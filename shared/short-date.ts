// Kurze Tagesangaben ohne Jahr (Achsen, Zeiträume „30.11.–06.12.2026“, Protokollzeilen) im selben Stil wie das volle
// Datum. Intl schreibt in manchen Sprachen ohne Jahr andere Trennzeichen als mit: Türkisch „30/11“, aber „06.12.2026“;
// britisches Englisch „Mon 30/11“, aber „Sun, 06/12/2026“. Nebeneinander sieht das wie zwei Formate aus.
// Server (server/i18n.ts → fmtShortDate) und App (src/i18n/format.ts → fmtShortDate) nutzen dieselbe Regel.

type Part = Pick<Intl.DateTimeFormatPart, 'type' | 'value'>;

/**
 * Baut das kurze Format (ohne Jahr) mit den Trennzeichen des vollen Formats (dieselben Optionen plus Jahr): Steht im
 * kurzen Format zwischen zwei Teilen – etwa Tag und Monat – ein anderes Zeichen als im vollen, gilt das des vollen.
 * Paare, die es im vollen Format nicht gibt, bleiben, wie sie sind. Deutsch und amerikanisches Englisch ändern sich nicht.
 */
export function alignShortDate(short: readonly Part[], full: readonly Part[]): string {
  const joints = new Map<string, string>();
  for (let i = 1; i < full.length - 1; i++) {
    if (full[i].type === 'literal') joints.set(`${full[i - 1].type}|${full[i + 1].type}`, full[i].value);
  }
  return short
    .map((p, i) => (p.type === 'literal' && i > 0 && i < short.length - 1 ? joints.get(`${short[i - 1].type}|${short[i + 1].type}`) ?? p.value : p.value))
    .join('');
}
