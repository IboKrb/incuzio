// Sentences of the activity log in the interface language.
// The server stores each entry with its sentence in the actor's language (`text`) and, for sentences from the
// catalog, the translatable form in meta.i18n = { key, params } (server/activity.ts). activityText() renders that
// form in the language the app is shown in right now – same rules as renderText() on the server. Entries without
// meta.i18n (older ones, texts written by an AI or through the API) keep their stored text.
//
//   import { activityText } from '../lib/activity-text.ts';   <span>{activityText(entry)}</span>
import type { ResourceLanguage } from 'i18next';
import { i18n } from '../i18n/index.ts';
import { fmtDate, fmtShortDate } from '../i18n/format.ts';

const NS = 'server-content';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Only the `activity` part of locales/<lang>/server-content.json goes into the bundle – everything else in that
 * namespace stays on the server. Outside Vite (a Node test) there is no import.meta.glob: then the stored text is shown.
 */
function loadActivityTexts(): void {
  let files: Record<string, unknown> = {};
  try {
    files = import.meta.glob<unknown>('../../locales/*/server-content.json', { eager: true, import: 'activity' });
  } catch {
    /* not running under Vite */
  }
  for (const [file, data] of Object.entries(files)) {
    const m = /locales\/([^/]+)\/server-content\.json$/.exec(file);
    if (m && data && typeof data === 'object') i18n.addResourceBundle(m[1], NS, { activity: data } as ResourceLanguage, true, false);
  }
}
loadActivityTexts();

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
// Keys come from the server at run time, so they are plain strings here (not the typed keys of i18next.d.ts)
const t = i18n.t.bind(i18n) as unknown as (key: string, options?: Record<string, unknown>) => string;
const exists = (key: string, options?: Record<string, unknown>) => i18n.exists(key as never, options as never);

/** A day (YYYY-MM-DD), optionally with an end – in the date format of the interface language. */
function dayText(day: string, end: string | null): string {
  const full: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' };
  const at = (d: string) => `${d}T00:00:00Z`;
  if (!end || !DAY_RE.test(end) || end === day) return fmtDate(at(day), full);
  return t(`${NS}:activity.dayRange`, {
    // without year, but with the separators of the full date (tr: “30.11–06.12.2026”); across New Year with year
    from: day.slice(0, 4) === end.slice(0, 4) ? fmtShortDate(at(day), { day: '2-digit', month: '2-digit', timeZone: 'UTC' }) : fmtDate(at(day), full),
    to: fmtDate(at(end), full),
  });
}

/** Renders a translatable value; null if a key is unknown to the app (then the stored sentence is used). */
function render(value: unknown): string | null {
  if (value === null || value === undefined) return '';
  if (!isObj(value)) return String(value);
  if (typeof value.key === 'string') {
    const params: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(isObj(value.params) ? value.params : {})) {
      // Numbers stay numbers – `count` picks the plural form
      if (typeof v === 'number') {
        params[k] = v;
        continue;
      }
      const text = render(v);
      if (text === null) return null;
      params[k] = text;
    }
    return exists(value.key, params) ? t(value.key, params) : null;
  }
  if (Array.isArray(value.list)) {
    const parts: string[] = [];
    for (const v of value.list) {
      const text = render(v);
      if (text === null) return null;
      if (text) parts.push(text);
    }
    if (value.join === 'comma') return parts.join(', ');
    if (value.join === 'dot') return parts.join(' · ');
    if (parts.length < 2) return parts[0] ?? '';
    return t(`${NS}:activity.and`, { list: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] });
  }
  if (typeof value.day === 'string' && DAY_RE.test(value.day)) return dayText(value.day, typeof value.end === 'string' ? value.end : null);
  return '';
}

/** What activityText() needs from an entry of the activity log (shared/types.ts → Activity). */
export interface ActivityTextSource {
  text: string;
  meta?: Record<string, unknown> | string | null;
}

/** The sentence of an activity entry in the interface language – from meta.i18n, otherwise the stored text. */
export function activityText(entry: ActivityTextSource): string {
  let meta: unknown = entry.meta;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  const value = isObj(meta) ? meta.i18n : undefined;
  if (isObj(value) && typeof value.key === 'string') {
    const out = render(value);
    if (out) return out;
  }
  return entry.text;
}
