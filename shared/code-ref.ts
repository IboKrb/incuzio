// Code-Verweise mit Repo: „api:server/auth.ts“ heißt „server/auth.ts im Repo mit dem Kurznamen api“.
// Hier steht nur die Schreibweise (reine Funktionen für Server und App). Ob ein Repo verbunden ist und welches gemeint ist,
// entscheidet der Server (resolveRefs in server/github.ts). shared/structure.ts bleibt unverändert: codePaths liest
// „api:server/auth.ts:59“ als Token „api:server/auth.ts“, weil es einen Punkt oder Schrägstrich enthält.
import { codePaths, findKind, type Structure } from './structure.ts';

/** Kurzname eines Repos im Team: klein, 2–30 Zeichen */
export const ALIAS_RX = /^[a-z0-9][a-z0-9_-]{1,29}$/;
const LINE = /[:#]L?\d+(-L?\d+)?$/;
// Vorsilbe: mindestens 2 Zeichen (sonst ein Laufwerk wie „C:“), höchstens eine „/“-Ebene (owner/name), nach dem „:“ kein „//“ (Adresse)
const PREFIX = /^([A-Za-z0-9][\w.-]{1,99}(?:\/[\w.-]{1,100})?):(?!\/\/)(.+)$/;

/** Rohtext ohne Zeilenangabe am Ende („:59“, „#L5-L9“), mit „/“ statt „\“. */
export const stripLine = (token: string) => token.trim().replace(/\\/g, '/').replace(LINE, '');

/**
 * „api:server/auth.ts:59“ → { repo: 'api', path: 'server/auth.ts' }. Nur die Schreibweise – ob das Repo verbunden ist,
 * entscheidet der Server (resolveRefs). Zeilenangaben am Ende fallen weg, „./“ und „/“ vorn auch.
 */
export function splitRepoRef(token: string): { repo: string | null; path: string } {
  const t = stripLine(token);
  const m = PREFIX.exec(t);
  return m ? { repo: m[1], path: m[2].replace(/^\.?\/+/, '') } : { repo: null, path: t };
}

/** Pfad mit Repo davor, wenn es eins gibt: qualifyRef('api', 'server/auth.ts') → „api:server/auth.ts“ */
export const qualifyRef = (alias: string | null | undefined, path: string) => (alias ? `${alias}:${path}` : path);

/**
 * Alle Code-Verweise eines Elements mit Herkunft – wie itemCodePaths, aber mit Feld-ID (für „festlegen“) und dem
 * Repo einer Code-Karte als weichem Hinweis. Reihenfolge und Doppelte wie itemCodePaths.
 */
export function itemCodeRefs(s: Structure, data: Record<string, any>): { raw: string; repo: string | null; field: string | null }[] {
  const out: { raw: string; repo: string | null; field: string | null }[] = [];
  const seen = new Set<string>();
  const kind = findKind(s, data.role);
  if (kind && data.props && typeof data.props === 'object') {
    for (const f of kind.fields) if (f.type === 'code') for (const raw of codePaths(data.props[f.id])) {
      if (!seen.has(raw)) { seen.add(raw); out.push({ raw, repo: null, field: f.id }); }
    }
  }
  const code = data.code;
  if (code && typeof code.path === 'string' && code.path.trim() && !seen.has(code.path.trim())) {
    out.push({ raw: code.path.trim(), repo: typeof code.repo === 'string' && code.repo ? code.repo : null, field: null });
  }
  return out;
}

/**
 * Schreibt im Text eines Code-Felds vor das erste Token, dessen codePaths-Form `raw` ist, den Kurznamen:
 * pinToken('src/index.ts:59, README.md', 'src/index.ts', 'api') → „api:src/index.ts:59, README.md“. Ohne Treffer: unverändert.
 */
export function pinToken(value: string, raw: string, alias: string): string {
  const parts = value.split(/([\s,;]+)/);
  const i = parts.findIndex((p, n) => n % 2 === 0 && p && codePaths(p)[0] === raw);
  if (i < 0) return value;
  parts[i] = parts[i].replace(/^([`'"(<]*)/, `$1${alias}:`);
  return parts.join('');
}
