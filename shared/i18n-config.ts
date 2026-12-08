// Languages and namespaces of the interface – shared by the app (src/i18n), the server (server/i18n.ts) and
// scripts/i18n-check.mjs. A new language = a new folder locales/<code>/ + one entry in LANGS. See docs/I18N.md.

export interface LangInfo {
  /** Language code, also the folder name under locales/ */
  code: string;
  /** Name of the language in that language (shown in the language switcher) */
  name: string;
  /** Locale for dates, numbers and sorting (Intl) */
  locale: string;
  /** true: use the visitor's regional variant (en-GB, en-AU …) for dates and numbers, if the browser sends one */
  regional?: boolean;
}

export const LANGS = [
  { code: 'en', name: 'English', locale: 'en-US', regional: true },
  { code: 'de', name: 'Deutsch', locale: 'de-DE' },
  { code: 'tr', name: 'Türkçe', locale: 'tr-TR' },
] as const satisfies readonly LangInfo[];

export type Lang = (typeof LANGS)[number]['code'];

/** Default language and fallback for missing texts */
export const DEFAULT_LANG: Lang = 'en';

export const LANG_CODES: readonly Lang[] = LANGS.map((l) => l.code);

/** All namespaces – one file locales/<lang>/<namespace>.json each */
export const NAMESPACES = [
  'common', 'auth', 'teams', 'board', 'items', 'assistant', 'tasks', 'decisions', 'graph', 'code', 'structure', 'models',
  'stats', 'activity', 'ai', 'integrations', 'reports', 'notebook', 'server-errors', 'server-content', 'api',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

/** Only used by the server – not bundled into the app (see the glob in src/i18n/index.ts) */
export const SERVER_NAMESPACES = ['server-errors', 'server-content', 'api'] as const satisfies readonly Namespace[];
export type ServerNamespace = (typeof SERVER_NAMESPACES)[number];
export type ClientNamespace = Exclude<Namespace, ServerNamespace>;
export const CLIENT_NAMESPACES = NAMESPACES.filter(
  (ns): ns is ClientNamespace => !(SERVER_NAMESPACES as readonly string[]).includes(ns),
);

export const isLang = (value: unknown): value is Lang => typeof value === 'string' && (LANG_CODES as readonly string[]).includes(value);

/**
 * Language tags in order of preference. Accepts an Accept-Language header ("de-DE,de;q=0.9,en;q=0.8"),
 * a single tag ("tr", "en-GB", "pt_BR") or a list such as navigator.languages.
 */
export function preferredTags(input: string | readonly string[] | null | undefined): string[] {
  if (!input) return [];
  const parts = (typeof input === 'string' ? [input] : input).flatMap((s) => String(s).split(','));
  return parts
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim().replace(/_/g, '-'), weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((p) => p.tag && p.tag !== '*' && p.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i)
    .map((p) => p.tag);
}

/** The first supported language in the input – or null if none matches. */
export function matchLang(input: string | readonly string[] | null | undefined): Lang | null {
  for (const tag of preferredTags(input)) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return null;
}

/** Accept-Language / navigator.languages / a code → supported language, otherwise 'en'. */
export function pickLang(input: string | readonly string[] | null | undefined): Lang {
  return matchLang(input) ?? DEFAULT_LANG;
}

function validLocale(tag: string): string | null {
  try {
    const [canonical] = Intl.getCanonicalLocales(tag);
    return canonical && Intl.DateTimeFormat.supportedLocalesOf(canonical).length ? canonical : null;
  } catch {
    return null;
  }
}

/**
 * Locale for Intl (dates, numbers, sorting): de → 'de-DE', tr → 'tr-TR'; en → the regional English of the
 * visitor (from `preferred`: navigator.languages or Accept-Language, e.g. 'en-GB'), otherwise 'en-US'.
 */
export function intlLocale(lang: string | null | undefined, preferred?: string | readonly string[] | null): string {
  const info: LangInfo = LANGS.find((l) => l.code === lang) ?? LANGS.find((l) => l.code === DEFAULT_LANG)!;
  if (info.regional) {
    for (const tag of preferredTags(preferred)) {
      const lower = tag.toLowerCase();
      if (!lower.startsWith(info.code + '-')) continue;
      const valid = validLocale(tag);
      if (valid) return valid;
    }
  }
  return info.locale;
}

/**
 * For searching: lower case by the rules of `locale`, with the dotless ı folded into i. In Turkish “API” becomes “apı”
 * – without folding, typing “api” would not find it. Fold both the text and the search term the same way.
 */
export function foldSearch(s: string, locale: string): string {
  return s.toLocaleLowerCase(locale).replace(/ı/g, 'i');
}
