// Translations: completeness of locales/ (scripts/i18n-check.mjs), language detection and tr() on the server.
// `npm test` fails while a language misses a text that English has – `npm run i18n:check` shows the details.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkLocales, findDuplicateKeys } from '../scripts/i18n-check.mjs';
import { intlLocale, LANG_CODES, matchLang, pickLang } from '../shared/i18n-config.ts';
import { fmtDate, fmtNumber, i18nServer, langOf, localeOf, tr } from '../server/i18n.ts';

test('locales/: every language has every text of English, with the same placeholders', () => {
  const { errors, summary } = checkLocales();
  assert.deepEqual(errors, [], `${summary}\n${errors.join('\n')}\n→ npm run i18n:check`);
});

test('The check finds missing, extra and empty texts, wrong placeholders, plural forms, broken JSON and unknown tr() keys', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-check-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write('locales/en/a.json', JSON.stringify({
    hello: 'Hello {{name}}',
    gone: 'Only in English',
    items_one: '{{count}} item',
    items_other: '{{count}} items',
    bold: 'Invited to <b>{{team}}</b>',
    group: { title: 'Title' },
  }));
  write('locales/de/a.json', JSON.stringify({
    hello: 'Hallo {{nam}}',
    extra: 'Nur auf Deutsch',
    items_other: '{{count}} Elemente',
    bold: 'Eingeladen in {{team}}',
    group: { title: '  ' },
  }));
  write('locales/en/b.json', '{ "x": "X", "x": "Y" }');
  write('locales/de/b.json', '{ "x": "X", }');
  write('locales/en/unknown.json', '{}');
  write('server/route.ts', "res.json({ error: tr(req.lang, 'a:nope') });\n// tr(lang, 'a:inComment') is only an example\nconst ok = tr(langOf(req), 'a:items', { count: 2 });\n");

  const { errors } = checkLocales({ root, langs: ['en', 'de'], namespaces: ['a', 'b'], reference: 'en', scan: ['server'] });
  const expect = [
    'locales/de/a.json: missing "gone"',
    'locales/de/a.json: "extra" does not exist in en',
    'locales/de/a.json: "hello" has placeholders nam, en has name',
    'locales/de/a.json: "group.title" is empty',
    'locales/de/a.json: "items" needs the plural forms items_one',
    'locales/de/a.json: "bold" has tags –, en has b',
    'locales/en/b.json: key "x" appears twice',
    'locales/de/b.json: not valid JSON',
    'locales/en/unknown.json: unknown namespace',
    "server/route.ts:1: tr() uses \"a:nope\", which is missing in locales/en/a.json",
  ];
  for (const e of expect) assert.ok(errors.some((x) => x.startsWith(e)), `expected an error starting with: ${e}\ngot:\n${errors.join('\n')}`);
  assert.ok(!errors.some((x) => x.includes('inComment') || x.includes('"a:items"')), errors.join('\n'));
});

test('findDuplicateKeys looks at every object level', () => {
  assert.deepEqual(findDuplicateKeys('{"a":{"b":"1","b":"2"},"c":["x",{"d":1,"d":2}],"a2":"\\"a\\""}'), ['a.b', 'c.[].d']);
  assert.deepEqual(findDuplicateKeys('{"a":"1","b":{"a":"2"}}'), []);
});

test('pickLang: Accept-Language, navigator.languages or a code → supported language, otherwise en', () => {
  assert.equal(pickLang('de-DE,de;q=0.9,en;q=0.8'), 'de');
  assert.equal(pickLang('fr-FR,fr;q=0.9,tr;q=0.8,en;q=0.5'), 'tr');
  assert.equal(pickLang('fr;q=1, tr;q=0.5, de;q=0.8'), 'de');
  assert.equal(pickLang(['fr-CA', 'TR-tr']), 'tr');
  assert.equal(pickLang('en-GB'), 'en');
  assert.equal(pickLang('de_AT'), 'de');
  assert.equal(pickLang('fr'), 'en');
  assert.equal(pickLang('de;q=0, *'), 'en');
  assert.equal(pickLang(''), 'en');
  assert.equal(pickLang(undefined), 'en');
  assert.equal(matchLang('xx'), null);
});

test('intlLocale: de-DE and tr-TR fixed, English follows the region of the browser', () => {
  assert.equal(intlLocale('de'), 'de-DE');
  assert.equal(intlLocale('de', 'de-AT'), 'de-DE');
  assert.equal(intlLocale('tr'), 'tr-TR');
  assert.equal(intlLocale('en'), 'en-US');
  assert.equal(intlLocale('en', 'en-GB,en;q=0.9'), 'en-GB');
  assert.equal(intlLocale('en', ['de-DE', 'en-AU']), 'en-AU');
  assert.equal(intlLocale('en', ['en']), 'en-US');
  assert.equal(intlLocale('en', 'de-DE'), 'en-US');
  assert.equal(intlLocale('xx'), 'en-US');
});

test('langOf: X-Lang → ?lang= → Accept-Language → en', () => {
  assert.equal(langOf({ headers: { 'x-lang': 'tr', 'accept-language': 'de' }, query: { lang: 'de' } }), 'tr');
  assert.equal(langOf({ headers: { 'x-lang': 'xx', 'accept-language': 'tr' }, query: { lang: 'de' } }), 'de');
  assert.equal(langOf({ headers: { 'accept-language': 'fr-FR,de;q=0.7' }, query: {} }), 'de');
  assert.equal(langOf({ headers: { 'accept-language': 'fr-FR' }, query: { lang: ['tr', 'de'] } }), 'tr');
  assert.equal(langOf({ headers: {}, query: {} }), 'en');
  // WebSocket upgrade: a plain Node request without req.query
  assert.equal(langOf({ headers: {}, url: '/ws?lang=de' }), 'de');
  assert.equal(langOf({ headers: {}, url: '/ws' }), 'en');
  assert.equal(localeOf({ headers: { 'accept-language': 'en-GB,en;q=0.9' }, lang: 'en' }), 'en-GB');
});

test('tr: language, placeholders, plural, fallback to English', (t) => {
  i18nServer.addResourceBundle('en', 'i18n-test', { hi: 'Hi {{name}}', items_one: '{{count}} item', items_other: '{{count}} items', onlyEn: 'Only English' });
  i18nServer.addResourceBundle('de', 'i18n-test', { hi: 'Hallo {{name}}', items_one: '{{count}} Element', items_other: '{{count}} Elemente' });
  i18nServer.addResourceBundle('tr', 'i18n-test', { hi: 'Merhaba {{name}}', items_one: '{{count}} öğe', items_other: '{{count}} öğe' });
  t.after(() => ['en', 'de', 'tr'].forEach((l) => i18nServer.removeResourceBundle(l, 'i18n-test')));

  assert.equal(tr('de', 'common:actions.save'), 'Speichern');
  assert.equal(tr('en', 'common:actions.save'), 'Save');
  assert.equal(tr('tr', 'common:actions.save'), 'Kaydet');
  assert.equal(tr('de', 'i18n-test:hi', { name: 'Mia & Co' }), 'Hallo Mia & Co');
  assert.equal(tr('de', 'i18n-test:items', { count: 1 }), '1 Element');
  assert.equal(tr('de', 'i18n-test:items', { count: 5 }), '5 Elemente');
  assert.equal(tr('tr', 'i18n-test:items', { count: 5 }), '5 öğe');
  assert.equal(tr('en', 'i18n-test:items', { count: 0 }), '0 items');
  // Missing in German → English; unknown, regional or missing language → English or the base language
  assert.equal(tr('de', 'i18n-test:onlyEn'), 'Only English');
  assert.equal(tr('xx', 'i18n-test:hi', { name: 'A' }), 'Hi A');
  assert.equal(tr(undefined, 'i18n-test:hi', { name: 'A' }), 'Hi A');
  assert.equal(tr('de-AT', 'i18n-test:hi', { name: 'A' }), 'Hallo A');
});

test('“Nobody assigned”: the statistics page recognizes the name the server sends, in every language', () => {
  // src/pages/Stats.tsx compares the series name with stats:series.nobody; server/stats.ts writes server-errors:stats.nobody
  for (const lang of LANG_CODES) {
    assert.equal(i18nServer.t('stats:series.nobody', { lng: lang }), tr(lang, 'server-errors:stats.nobody'), lang);
  }
});

test('Server formats dates and numbers in the language', () => {
  assert.equal(fmtNumber('de', 1234.5), '1.234,5');
  assert.equal(fmtNumber('en', 1234.5), '1,234.5');
  assert.equal(fmtNumber('tr', 1234.5), '1.234,5');
  const d = new Date(2026, 10, 14, 9, 5);
  assert.equal(fmtDate('de', d), '14. Nov. 2026');
  assert.equal(fmtDate('en', d), 'Nov 14, 2026');
  assert.equal(fmtDate('en-GB', d), '14 Nov 2026');
  assert.equal(fmtDate('de', d, { day: '2-digit', month: '2-digit', year: 'numeric' }), '14.11.2026');
});
