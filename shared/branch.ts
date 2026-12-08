// Branch-Namen und Aufgaben: Eine Aufgabe hat eine Nummer im Team (#12). Steht sie im Branch-Namen
// (qb-12-login), verknüpft Incuzio Branch und Aufgabe von selbst. Für Server und App.

/** Nummer der Aufgabe aus einem Branch-Namen: „qb-123-login“, „feature/qb-123“, „QB_123_fix“, „qb7“. */
export function taskNumberOf(branch: string): number | null {
  const m = /(?:^|[/_-])qb[-_]?(\d{1,6})(?:[-_/]|$)/i.exec(branch);
  return m ? Number(m[1]) : null;
}

/**
 * Vorschlag für einen Branch-Namen zu einer Aufgabe: qb-12-login-seite-bauen. Deutsche Umlaute werden zu ae/oe/ue/ss,
 * andere Akzente fallen weg (ç → c, ş → s, ğ → g, é → e), das türkische ı wird zu i.
 */
export function branchNameFor(num: number, title: string): string {
  const slug = title.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `qb-${num}${slug ? `-${slug}` : ''}`;
}
