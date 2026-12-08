// Test für den Hinweis „passt auf mehrere Repos“ in der Detail-Leiste (src/lib/repos.ts, aliasForPrefix): `npm test`.
// Eigene Datei, weil das Modul die i18n der Oberfläche lädt – im Prozess eines Server-Tests würde sie dessen Texte überschreiben.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { GithubStatus } from '../shared/types.ts';
import { aliasForPrefix } from '../src/lib/repos.ts';

test('„Passt auf mehrere Repos“: Vorschlag mit dem Kurznamen des Repos, das so heißt – sonst das Haupt-Repo', () => {
  const status = {
    repos: [
      // „api:…“ passt auf studio/api und acme/api (keins heißt kurz „api“) – so entsteht „mehrdeutig“
      { id: 1, alias: 'web', fullName: 'studio/web' }, { id: 2, alias: 'backend', fullName: 'studio/api' }, { id: 3, alias: 'acme-api', fullName: 'acme/api' },
    ],
  } as unknown as GithubStatus;
  assert.equal(aliasForPrefix(status, 'api'), 'backend'); // nicht „api“ wiederholen (das ist ja mehrdeutig), sondern einen Kurznamen
  assert.equal(aliasForPrefix(status, 'API '), 'backend');
  assert.equal(aliasForPrefix(status, 'nix'), 'web'); // kein Repo heißt so: das Haupt-Repo als Beispiel
  assert.equal(aliasForPrefix(null, 'api'), undefined);
});
