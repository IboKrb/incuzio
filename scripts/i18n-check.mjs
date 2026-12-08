// Checks the translations in locales/ against English (the reference):
//   - every language has every namespace file, valid JSON, no duplicate keys, only texts and groups of texts
//   - the same keys per namespace, all plural forms the language needs (_one/_other …)
//   - the same {{placeholders}} and <tags> (for <Trans>) per key, no empty texts
//   - literal keys used with tr(lang, 'ns:key') in server/ and shared/ exist
// Usage: npm run i18n:check  (exit code 1 on problems; --same also lists texts identical to English)
// tests/i18n.test.ts runs the same check, so npm test fails while a translation is incomplete.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LANG, LANG_CODES, NAMESPACES } from '../shared/i18n-config.ts';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PLURAL = /^(.+)_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*([^}]+?)\s*\}\}/g;
const TAG = /<\/?\s*([A-Za-z0-9]+)\s*\/?>/g;

/** Keys that occur twice in the same object of a valid JSON text (JSON.parse would silently keep the last one). */
export function findDuplicateKeys(text) {
  const dups = [];
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const top = stack.at(-1);
      if (top?.object && top.expectKey) {
        const key = JSON.parse(text.slice(i, j + 1));
        if (top.keys.has(key)) dups.push([...top.path, key].join('.'));
        top.keys.add(key);
        top.current = key;
        top.expectKey = false;
      }
      i = j;
    } else if (ch === '{' || ch === '[') {
      const parent = stack.at(-1);
      const path = parent ? [...parent.path, parent.object ? parent.current : '[]'] : [];
      stack.push({ object: ch === '{', keys: new Set(), expectKey: ch === '{', current: '', path });
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    } else if (ch === ',') {
      const top = stack.at(-1);
      if (top?.object) top.expectKey = true;
    }
  }
  return dups;
}

const names = (text, re) => new Set([...text.matchAll(re)].map((m) => m[1].split(',')[0].trim()));
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const list = (set) => (set.size ? [...set].sort().join(', ') : '–');

function pluralForms(lang) {
  try {
    return new Set(new Intl.PluralRules(lang).resolvedOptions().pluralCategories);
  } catch {
    return new Set(['one', 'other']);
  }
}

/** key → text, nested groups joined with "." */
function flatten(obj, prefix, out, problems, file) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (k.includes('.') || k.includes(':')) problems.push(`${file}: key "${key}" must not contain "." or ":" – nest it instead`);
    if (typeof v === 'string') out.set(key, v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out, problems, file);
    else problems.push(`${file}: "${key}" must be a text or a group of texts (found ${Array.isArray(v) ? 'a list' : v === null ? 'null' : typeof v})`);
  }
  return out;
}

/** Groups plural forms: "members_one", "members_other" → base "members" with forms {one, other}. */
function groupKeys(map) {
  const groups = new Map();
  for (const [key, text] of map) {
    const m = PLURAL.exec(key);
    const base = m ? m[1] : key;
    let g = groups.get(base);
    if (!g) groups.set(base, (g = { plural: !!m, forms: new Map() }));
    if (!!m !== g.plural) g.mixed = true;
    g.forms.set(m ? m[2] : '', text);
  }
  return groups;
}

/** Placeholders or tags of a key – for plural groups the union of all forms, without {{count}}. */
function marks(group, re) {
  const all = new Set();
  for (const text of group.forms.values()) for (const n of names(text, re)) all.add(n);
  if (group.plural && re === PLACEHOLDER) all.delete('count');
  return all;
}

function readJson(file, rel, problems) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch {
    problems.push(`${rel}: file is missing`);
    return null;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    problems.push(`${rel}: not valid JSON – ${err.message}`);
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    problems.push(`${rel}: must contain an object {…}`);
    return null;
  }
  for (const key of findDuplicateKeys(text)) problems.push(`${rel}: key "${key}" appears twice`);
  return data;
}

function sourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') sourceFiles(full, out);
    } else if (/\.(ts|tsx|mts|mjs|js)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

// tr(<language>, 'ns:key' …) – the first argument may contain one level of parentheses: tr(langOf(req), …)
const TR_CALL = /\btr\(\s*[^,()]*(?:\([^()]*\)[^,()]*)*,\s*(['"`])([a-z][a-z0-9-]*):([A-Za-z0-9_.-]+)\1/g;

/**
 * Runs all checks. Options (for tests): root, langs, namespaces, reference, scan (folders to search for tr()),
 * listSame (also report texts that are identical to the reference).
 */
export function checkLocales(options = {}) {
  const root = path.resolve(options.root ?? ROOT);
  const langs = options.langs ?? LANG_CODES;
  const namespaces = options.namespaces ?? NAMESPACES;
  const reference = options.reference ?? DEFAULT_LANG;
  const scan = options.scan ?? ['server', 'shared'];
  const errors = [];
  const warnings = [];
  const localesDir = path.join(root, 'locales');
  const rel = (lang, ns) => `locales/${lang}/${ns}.json`;

  // Folders and files that nobody uses
  if (fs.existsSync(localesDir)) {
    for (const entry of fs.readdirSync(localesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && !langs.includes(entry.name)) {
        warnings.push(`locales/${entry.name}/: language is not listed in LANGS (shared/i18n-config.ts) – it is not used`);
      }
    }
  }
  for (const lang of langs) {
    const dir = path.join(localesDir, lang);
    if (!fs.existsSync(dir)) {
      errors.push(`locales/${lang}/: folder is missing (the language is listed in shared/i18n-config.ts)`);
      continue;
    }
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith('.json') && !namespaces.includes(file.slice(0, -5))) {
        errors.push(`locales/${lang}/${file}: unknown namespace – add it to NAMESPACES in shared/i18n-config.ts or remove the file`);
      }
    }
  }

  // Read everything
  const texts = {};
  for (const lang of langs) {
    texts[lang] = {};
    if (!fs.existsSync(path.join(localesDir, lang))) continue;
    for (const ns of namespaces) {
      const data = readJson(path.join(localesDir, lang, `${ns}.json`), rel(lang, ns), errors);
      texts[lang][ns] = data ? flatten(data, '', new Map(), errors, rel(lang, ns)) : null;
    }
  }

  let keyCount = 0;
  for (const ns of namespaces) {
    const refMap = texts[reference]?.[ns];
    if (!refMap) continue;
    keyCount += refMap.size;
    const refGroups = groupKeys(refMap);

    for (const lang of langs) {
      const map = texts[lang]?.[ns];
      if (!map) continue;
      const file = rel(lang, ns);
      const groups = lang === reference ? refGroups : groupKeys(map);
      const need = pluralForms(lang);

      for (const [key, text] of map) {
        if (!text.trim()) errors.push(`${file}: "${key}" is empty`);
      }
      for (const [base, g] of groups) {
        if (g.mixed) errors.push(`${file}: "${base}" exists both with and without plural suffix (_one/_other …)`);
        if (!g.plural) continue;
        const ref = refGroups.get(base);
        const wanted = new Set(need);
        if (ref?.forms.has('zero')) wanted.add('zero');
        const missing = [...wanted].filter((f) => !g.forms.has(f));
        const unused = [...g.forms.keys()].filter((f) => !need.has(f) && f !== 'zero');
        if (missing.length) errors.push(`${file}: "${base}" needs the plural forms ${missing.map((f) => `${base}_${f}`).join(', ')}`);
        if (unused.length) errors.push(`${file}: "${base}" has plural forms ${lang} does not use: ${unused.map((f) => `${base}_${f}`).join(', ')}`);
      }
      if (lang === reference) continue;

      for (const [base, ref] of refGroups) {
        const g = groups.get(base);
        if (!g) {
          const shown = ref.plural ? `${base}_${[...ref.forms.keys()].join('/')}` : base;
          errors.push(`${file}: missing "${shown}" (${reference}: "${[...ref.forms.values()].at(-1)}")`);
          continue;
        }
        if (g.plural !== ref.plural) {
          errors.push(`${file}: "${base}" is ${ref.plural ? '' : 'not '}a plural key in ${reference} – use the same shape`);
          continue;
        }
        for (const [what, re] of [['placeholders', PLACEHOLDER], ['tags', TAG]]) {
          const want = marks(ref, re);
          const have = marks(g, re);
          if (!sameSet(want, have)) errors.push(`${file}: "${base}" has ${what} ${list(have)}, ${reference} has ${list(want)}`);
        }
        if (options.listSame) {
          for (const [form, text] of g.forms) {
            if (text === ref.forms.get(form)) warnings.push(`${file}: "${form ? `${base}_${form}` : base}" is the same as in ${reference}: "${text}"`);
          }
        }
      }
      for (const base of groups.keys()) {
        if (!refGroups.has(base)) errors.push(`${file}: "${base}" does not exist in ${reference} – add it to ${rel(reference, ns)} first or remove it`);
      }
    }
  }

  // Keys used with tr() on the server
  for (const dir of scan) {
    for (const file of sourceFiles(path.join(root, dir))) {
      // Comment lines (examples in docs) are blanked, line numbers stay
      const source = fs.readFileSync(file, 'utf8').replace(/^[ \t]*(\/\/|\/\*|\*).*$/gm, '');
      for (const m of source.matchAll(TR_CALL)) {
        const [, , ns, key] = m;
        const where = `${path.relative(root, file).replace(/\\/g, '/')}:${source.slice(0, m.index).split('\n').length}`;
        if (!namespaces.includes(ns)) {
          errors.push(`${where}: tr() uses unknown namespace "${ns}"`);
          continue;
        }
        const refMap = texts[reference]?.[ns];
        if (refMap && !refMap.has(key) && !groupKeys(refMap).get(key)?.plural) {
          errors.push(`${where}: tr() uses "${ns}:${key}", which is missing in ${rel(reference, ns)}`);
        }
      }
    }
  }

  const summary = errors.length
    ? `${errors.length} problem${errors.length === 1 ? '' : 's'} in the translations (${langs.join(', ')} × ${namespaces.length} namespaces, ${keyCount} texts in ${reference}).`
    : `Translations complete: ${langs.join(', ')} × ${namespaces.length} namespaces, ${keyCount} texts each.`;
  return { errors, warnings, summary, keyCount };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const { errors, warnings, summary } = checkLocales({ listSame: process.argv.includes('--same') });
  for (const w of warnings) console.log(`  note: ${w}`);
  for (const e of errors) console.log(`  ✗ ${e}`);
  console.log(errors.length ? `✗ ${summary}` : `✓ ${summary}`);
  process.exitCode = errors.length ? 1 : 0;
}
