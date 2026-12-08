// Dates, times, numbers and sorting in the interface language – never a fixed 'de-DE'.
// The defaults match the formats the app used so far; pass Intl options for anything else.
// In components without t(), call useLang() (src/i18n/index.ts) so they render again when the language changes.
import { foldSearch, intlLocale } from '../../shared/i18n-config.ts';
import { alignShortDate } from '../../shared/short-date.ts';
import { i18n } from './index.ts';

export type DateInput = Date | number | string;

/** Locale for Intl: de-DE, tr-TR or the visitor's English (en-GB, en-US …). */
export function locale(): string {
  const preferred = typeof navigator !== 'undefined' ? navigator.languages : undefined;
  return intlLocale(i18n.resolvedLanguage ?? i18n.language, preferred);
}

// Intl objects are not cheap to build – keep one per locale and options
const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat | Intl.Collator>();
function cached<T extends Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat | Intl.Collator>(
  kind: string, options: object | undefined, make: (loc: string) => T,
): T {
  const loc = locale();
  const key = `${kind}|${loc}|${options ? JSON.stringify(options) : ''}`;
  let f = cache.get(key) as T | undefined;
  if (!f) {
    f = make(loc);
    cache.set(key, f);
  }
  return f;
}

const toDate = (d: DateInput) => (d instanceof Date ? d : new Date(d));

/** Date, by default '14. Nov. 2026' / 'Nov 14, 2026' / '14 Kas 2026'. */
export function fmtDate(d: DateInput, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  return cached('date', options, (loc) => new Intl.DateTimeFormat(loc, options)).format(toDate(d));
}

/**
 * Date without year (pass day and month, optionally the weekday) with the separators the language uses for the full
 * date – Turkish '30.11' next to '06.12.2026' instead of '30/11' (shared/short-date.ts, same rule as on the server).
 */
export function fmtShortDate(d: DateInput, options: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' }): string {
  const withYear: Intl.DateTimeFormatOptions = { ...options, year: 'numeric' };
  const date = toDate(d);
  const short = cached('date', options, (loc) => new Intl.DateTimeFormat(loc, options)).formatToParts(date);
  const full = cached('date', withYear, (loc) => new Intl.DateTimeFormat(loc, withYear)).formatToParts(date);
  return alignShortDate(short, full);
}

/** Time of day, by default '14:05' / '2:05 PM'. */
export function fmtTime(d: DateInput, options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }): string {
  return cached('time', options, (loc) => new Intl.DateTimeFormat(loc, options)).format(toDate(d));
}

/** Date with time, by default '14. Nov. 2026, 14:05'. */
export function fmtDateTime(
  d: DateInput,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
): string {
  return cached('datetime', options, (loc) => new Intl.DateTimeFormat(loc, options)).format(toDate(d));
}

/** Number with the separators of the language: 1.234,5 / 1,234.5 */
export function fmtNumber(n: number, options?: Intl.NumberFormatOptions): string {
  return cached('number', options, (loc) => new Intl.NumberFormat(loc, options)).format(n);
}

/** Relative time: fmtRelative(-3, 'day') → 'vor 3 Tagen' / '3 days ago' / '3 gün önce'. */
export function fmtRelative(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options: Intl.RelativeTimeFormatOptions = { numeric: 'auto' },
): string {
  return cached('relative', options, (loc) => new Intl.RelativeTimeFormat(loc, options)).format(value, unit);
}

/**
 * How long ago (or how far ahead) a moment is: 'gerade eben', 'vor 5 Minuten', 'in 2 Stunden', 'vor 3 Tagen' –
 * from 30 days on the date itself. Same rules as timeAgo() in src/lib/util.ts so far.
 */
export function fmtAgo(d: DateInput, now = Date.now()): string {
  const ts = toDate(d).getTime();
  const s = Math.round((ts - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return i18n.t('common:time.justNow');
  if (abs < 3600) return fmtRelative(Math.round(s / 60), 'minute');
  if (abs < 86400) return fmtRelative(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 30) return fmtRelative(Math.round(s / 86400), 'day');
  return fmtDate(ts, { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * For searching: lower case in the interface language, with the dotless ı folded into i (foldSearch in
 * shared/i18n-config.ts). Fold both the text and the search term.
 */
export function foldText(s: string): string {
  return foldSearch(s, locale());
}

/** For sort(): compares texts by the rules of the language (ä next to a, ı/i in Turkish …). */
export function compareText(a: string, b: string, options?: Intl.CollatorOptions): number {
  return cached('collator', options, (loc) => new Intl.Collator(loc, options)).compare(a, b);
}
