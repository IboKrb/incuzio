// Interface language of the app: i18next with react-i18next. Texts live in locales/<lang>/<namespace>.json
// (repo root, shared with the server). How to use it: docs/I18N.md.
//
//   React:      const { t } = useTranslation('board');   t('toolbar.addNote')
//   Elsewhere:  import { i18n } from '../i18n/index.ts';  i18n.t('board:toolbar.addNote')
import i18next from 'i18next';
import type { Resource, ResourceLanguage } from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { CLIENT_NAMESPACES, DEFAULT_LANG, LANGS, isLang, matchLang } from '../../shared/i18n-config.ts';
import type { Lang } from '../../shared/i18n-config.ts';
import { setStructureTexts } from '../../shared/structure.ts';

export type { Lang } from '../../shared/i18n-config.ts';

/** localStorage key of the chosen language (same prefix as the other keys of the app) */
const STORAGE_KEY = 'qb-lang';

/**
 * All texts of the app. The glob finds new language folders by itself; the server-only namespaces
 * (server-errors, server-content, api) stay out of the bundle. Outside Vite (e.g. a Node test that imports a
 * client module) import.meta.glob does not exist – then there are no resources and t() returns the keys.
 */
function loadResources(): Resource {
  let files: Record<string, Record<string, unknown>> = {};
  try {
    files = import.meta.glob<Record<string, unknown>>(
      ['../../locales/*/*.json', '!../../locales/*/server-*.json', '!../../locales/*/api.json'],
      { eager: true, import: 'default' },
    );
  } catch {
    /* not running under Vite */
  }
  const resources: Resource = {};
  for (const [file, data] of Object.entries(files)) {
    const m = /locales\/([^/]+)\/([^/]+)\.json$/.exec(file);
    if (!m || !(CLIENT_NAMESPACES as readonly string[]).includes(m[2])) continue;
    (resources[m[1]] ??= {} as ResourceLanguage)[m[2]] = data as ResourceLanguage[string];
  }
  return resources;
}

function storedLang(): Lang | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isLang(value) ? value : null;
  } catch {
    return null;
  }
}

/** Chosen language → browser languages → 'en' */
function detectLang(): Lang {
  const stored = storedLang();
  if (stored) return stored;
  if (typeof navigator !== 'undefined') return matchLang(navigator.languages?.length ? navigator.languages : navigator.language) ?? DEFAULT_LANG;
  return DEFAULT_LANG;
}

function applyHtmlLang(lang: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

export const i18n = i18next;

void i18n.use(initReactI18next).init({
  resources: loadResources(),
  lng: detectLang(),
  fallbackLng: DEFAULT_LANG,
  supportedLngs: LANGS.map((l) => l.code),
  load: 'languageOnly',
  ns: [...CLIENT_NAMESPACES],
  defaultNS: 'common',
  interpolation: { escapeValue: false }, // React escapes by itself
  returnNull: false,
  initAsync: false, // resources are bundled: ready right after this call
  react: { useSuspense: false },
});

i18n.on('languageChanged', (lang) => applyHtmlLang(matchLang(lang) ?? DEFAULT_LANG));
applyHtmlLang(currentLang());

// The structure presets (names of item types, fields, connection types and statuses, shared/structure.ts) take their texts
// from the same namespace "structure" – in every language, so that presetCopy(id, lang) and localizedStructure() work.
setStructureTexts((lang, key, params) => String(i18n.t(`structure:${key}` as never, { ...params, lng: lang } as never)));

/** The language the interface is shown in right now. */
export function currentLang(): Lang {
  return matchLang(i18n.resolvedLanguage ?? i18n.language) ?? DEFAULT_LANG;
}

/** Switches the interface language and remembers the choice in this browser. */
export async function setLanguage(lang: Lang): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* private mode – then only for this visit */
  }
  await i18n.changeLanguage(lang);
  applyHtmlLang(lang);
}

/** Headers for every request to the server, so that its messages come back in the same language. */
export function langHeaders(): { 'X-Lang': Lang } {
  return { 'X-Lang': currentLang() };
}

/**
 * The current language as a hook: the component renders again when the language changes. For components
 * that only format dates/numbers (src/i18n/format.ts) and have no t().
 */
export function useLang(): Lang {
  const { i18n: instance } = useTranslation();
  return matchLang(instance.resolvedLanguage ?? instance.language) ?? DEFAULT_LANG;
}
