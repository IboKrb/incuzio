// Translations on the server: error messages, generated content, API texts. One i18next instance for all
// requests – every call names its language, nothing is switched globally. How to use it: docs/I18N.md.
//
//   res.status(404).json({ error: tr(req.lang, 'server-errors:board.notFound') });
//   tr(lang, 'server-content:export.title', { name })
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingHttpHeaders } from 'node:http';
import i18next from 'i18next';
import type { Resource, ResourceLanguage } from 'i18next';
import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_LANG, LANG_CODES, NAMESPACES, intlLocale, isLang, matchLang, pickLang } from '../shared/i18n-config.ts';
import type { Lang } from '../shared/i18n-config.ts';
import { alignShortDate } from '../shared/short-date.ts';

export type { Lang } from '../shared/i18n-config.ts';

const PROD = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';

/** locales/ in the repo root (also copied into the Docker image) */
export const LOCALES_DIR = fileURLToPath(new URL('../locales/', import.meta.url));

/** Reads locales/<lang>/<namespace>.json – every language folder that exists. */
export function loadLocales(dir = LOCALES_DIR): Resource {
  const resources: Resource = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const file of fs.readdirSync(path.join(dir, entry.name))) {
      if (!file.endsWith('.json')) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dir, entry.name, file), 'utf8').replace(/^﻿/, ''));
        (resources[entry.name] ??= {} as ResourceLanguage)[file.slice(0, -5)] = data;
      } catch (err) {
        console.error(`[i18n] locales/${entry.name}/${file}: ${(err as Error).message}`);
      }
    }
  }
  return resources;
}

export const i18nServer = i18next.createInstance();
void i18nServer.init({
  resources: loadLocales(),
  fallbackLng: DEFAULT_LANG,
  supportedLngs: [...LANG_CODES],
  load: 'languageOnly',
  ns: [...NAMESPACES],
  defaultNS: 'common',
  // Texts go into JSON, PDFs and plain text. Building HTML? Escape the values yourself.
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});

type Params = Record<string, unknown>;
// The key types in src/i18n/i18next.d.ts only cover the app's namespaces – here keys are plain strings
// (scripts/i18n-check.mjs checks the literal keys used with tr()).
const translate = i18nServer.t.bind(i18nServer) as unknown as (key: string, options: Params) => string;

const warned = new Set<string>();

/**
 * Text in the given language: tr(req.lang, 'server-errors:board.notFound'), tr(lang, 'ns:key', { name, count }).
 * Unknown or missing language → English; a text missing in that language → the English one.
 */
export function tr(lang: string | null | undefined, key: string, params?: Params): string {
  if (!PROD && !warned.has(key) && !i18nServer.exists(key, { ...params, lng: DEFAULT_LANG })) {
    warned.add(key);
    console.warn(`[i18n] missing text: ${key}`);
  }
  return translate(key, { ...params, lng: matchLang(lang) ?? DEFAULT_LANG });
}

interface LangSource {
  headers: IncomingHttpHeaders;
  query?: unknown;
  url?: string;
}

function queryLang(req: LangSource): string | undefined {
  if (req.query && typeof req.query === 'object') {
    const q = (req.query as Record<string, unknown>).lang;
    if (typeof q === 'string') return q;
    if (Array.isArray(q) && typeof q[0] === 'string') return q[0];
    return undefined;
  }
  // Plain Node requests (WebSocket upgrade) have no req.query
  if (!req.url) return undefined;
  try {
    return new URL(req.url, 'http://localhost').searchParams.get('lang') ?? undefined;
  } catch {
    return undefined;
  }
}

/** Language of a request: header X-Lang → query ?lang= → Accept-Language → 'en'. */
export function langOf(req: LangSource): Lang {
  const header = req.headers['x-lang'];
  return matchLang(Array.isArray(header) ? header[0] : header) ?? matchLang(queryLang(req)) ?? pickLang(req.headers['accept-language']);
}

/** Express middleware: sets req.lang for everything after it (type: server/express-lang.d.ts). */
export function langMiddleware(req: Request, _res: Response, next: NextFunction) {
  req.lang = langOf(req);
  next();
}

/** Locale for Intl of a request – with the regional English of the visitor (en-GB …) if the browser sends it. */
export function localeOf(req: LangSource & { lang?: string }): string {
  return intlLocale(req.lang ?? langOf(req), req.headers['accept-language']);
}

/** A language code ('de') or a full locale ('en-GB', from localeOf) → locale for Intl. */
function toLocale(langOrLocale: string | null | undefined): string {
  if (!langOrLocale || isLang(langOrLocale)) return intlLocale(langOrLocale);
  try {
    const [canonical] = Intl.getCanonicalLocales(langOrLocale);
    if (canonical && Intl.DateTimeFormat.supportedLocalesOf(canonical).length) return canonical;
  } catch {
    /* not a valid tag */
  }
  return intlLocale(matchLang(langOrLocale));
}

const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat | Intl.Collator>();
function cached<T extends Intl.DateTimeFormat | Intl.NumberFormat | Intl.Collator>(
  kind: string, lang: string | null | undefined, options: object | undefined, make: (loc: string) => T,
): T {
  const loc = toLocale(lang);
  const key = `${kind}|${loc}|${options ? JSON.stringify(options) : ''}`;
  let f = cache.get(key) as T | undefined;
  if (!f) {
    f = make(loc);
    cache.set(key, f);
  }
  return f;
}

/** Date in the language; pass timeZone in the options for server-made dates (e.g. 'Europe/Berlin' or the user's). */
export function fmtDate(
  lang: string | null | undefined,
  d: Date | number | string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  return cached('date', lang, options, (loc) => new Intl.DateTimeFormat(loc, options)).format(d instanceof Date ? d : new Date(d));
}

/**
 * Date without year (pass day and month, optionally weekday and time) with the separators the language uses for the full
 * date – Turkish „30.11“ next to „06.12.2026“ instead of „30/11“ (shared/short-date.ts).
 */
export function fmtShortDate(
  lang: string | null | undefined,
  d: Date | number | string,
  options: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' },
): string {
  const date = d instanceof Date ? d : new Date(d);
  const withYear = { ...options, year: 'numeric' } as const;
  const short = cached('date', lang, options, (loc) => new Intl.DateTimeFormat(loc, options)).formatToParts(date);
  const full = cached('date', lang, withYear, (loc) => new Intl.DateTimeFormat(loc, withYear)).formatToParts(date);
  return alignShortDate(short, full);
}

/** Number with the separators of the language. */
export function fmtNumber(lang: string | null | undefined, n: number, options?: Intl.NumberFormatOptions): string {
  return cached('number', lang, options, (loc) => new Intl.NumberFormat(loc, options)).format(n);
}

/** For sort(): compares texts by the rules of the language. */
export function compareText(lang: string | null | undefined, a: string, b: string, options?: Intl.CollatorOptions): number {
  return cached('collator', lang, options, (loc) => new Intl.Collator(loc, options)).compare(a, b);
}
