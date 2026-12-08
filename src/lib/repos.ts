// Mehrere Repos in einem Projekt: kleine Helfer für die Oberfläche (Kurzname, Rolle, Auswahl). Die Regeln selbst
// (welches Repo ein Verweis meint) stehen im Server (resolveRefs); hier geht es nur ums Anzeigen und Schreiben.
import type { GithubRepo, GithubStatus, RepoRole } from '../../shared/types.ts';
import { i18n } from '../i18n/index.ts';

export { ALIAS_RX, pinToken, qualifyRef, splitRepoRef } from '../../shared/code-ref.ts';

/** Gehören mindestens zwei Repos zum Projekt? Nur dann zeigt die Oberfläche Kurznamen, Repo-Auswahl und Übersicht. */
export const isMulti = (gh: GithubStatus | null | undefined): boolean => (gh?.repos.length ?? 0) > 1;

/** Ein Repo des Projekts über seine ID (auch als Text aus der Adresse) */
export const repoById = (gh: GithubStatus | null | undefined, id: unknown): GithubRepo | undefined => {
  const n = typeof id === 'number' ? id : typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : NaN;
  return Number.isFinite(n) ? gh?.repos.find((r) => r.id === n) : undefined;
};

/** Das Haupt-Repo: Der Server liefert es immer als erstes */
export const primaryRepo = (gh: GithubStatus | null | undefined): GithubRepo | undefined => gh?.repos[0];

/** Ein Repo über Kurznamen, vollen Namen oder ID – z. B. aus ?repo= in einem Link */
export function findRepo(gh: GithubStatus | null | undefined, key: string | null | undefined): GithubRepo | undefined {
  const k = (key ?? '').trim().toLowerCase();
  if (!k || !gh) return undefined;
  return repoById(gh, k) ?? gh.repos.find((r) => r.alias === k) ?? gh.repos.find((r) => r.fullName.toLowerCase() === k);
}

/** Name einer Rolle in der Sprache der Oberfläche (leer = ohne Rolle) */
export const roleLabel = (role: RepoRole | null | undefined): string =>
  role ? i18n.t(`integrations:github.roles.${role}`) : i18n.t('integrations:github.noRole');

/** „web – studio/web“, auf Wunsch mit Rolle: „web – studio/web (Frontend)“ */
export function repoLabel(r: GithubRepo, withRole = false): string {
  const base = i18n.t('code:head.repoOption', { alias: r.alias, name: r.fullName });
  return withRole && r.role ? `${base} (${roleLabel(r.role)})` : base;
}

/** Kurzname zum vollen Namen (für „mehrdeutig“: die Kandidaten kommen als volle Namen) */
export const aliasOf = (gh: GithubStatus | null | undefined, fullName: string | null | undefined): string | undefined =>
  fullName ? gh?.repos.find((r) => r.fullName === fullName)?.alias : undefined;

/**
 * Für „passt auf mehrere Repos“: ein Kurzname, mit dem der Verweis eindeutig wird – das erste Repo, dessen Name hinter „/“ so
 * heißt wie die Vorsilbe, sonst das Haupt-Repo.
 */
export const aliasForPrefix = (gh: GithubStatus | null | undefined, prefix: string | null | undefined): string | undefined => {
  const p = (prefix ?? '').trim().toLowerCase();
  return (gh?.repos.find((r) => r.fullName.toLowerCase().split('/')[1] === p) ?? gh?.repos[0])?.alias;
};

/** Kurzname zur ID */
export const aliasById = (gh: GithubStatus | null | undefined, id: number): string | undefined => gh?.repos.find((r) => r.id === id)?.alias;

/** Ein Pfad so, wie man ihn auf dem Board schreibt: bei mehreren Repos „alias:pfad“, sonst nur der Pfad */
export function qualifyFor(gh: GithubStatus | null | undefined, repo: number | string | null | undefined, path: string): string {
  if (!isMulti(gh) || repo == null) return path;
  const r = typeof repo === 'number' ? repoById(gh, repo) : gh!.repos.find((x) => x.fullName === repo || x.alias === repo);
  return r ? `${r.alias}:${path}` : path;
}
