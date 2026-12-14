// Startseite (z. B. incuzio.com) aus demselben Server wie die App.
//
// Wer Incuzio selbst betreibt, braucht das nicht: Ohne HOMEPAGE_HOSTS tut die Middleware gar nichts.
// Ist HOMEPAGE_HOSTS gesetzt (kommagetrennt, z. B. "incuzio.com,www.incuzio.com"), gilt für Anfragen an diese Namen:
//   - GET/HEAD /            → site/index.html
//   - GET/HEAD /<datei>     → die Datei aus site/ (nur innerhalb von site/, keine versteckten Dateien)
//   - GET/HEAD /privacy, /datenschutz → privacy.html bzw. datenschutz.html (saubere Adressen ohne Endung; fehlt die Datei: 404)
//   - GET/HEAD /imprint, /impressum   → 302 auf IMPRINT_URL (dieselbe Einstellung wie für die Links in der App);
//                                       ohne IMPRINT_URL: 404
//   - /healthz              → bleibt unberührt, damit der Health-Check weiter funktioniert
//   - Pfad-Ausbruch (/../…, auch kodiert als %2e%2e oder %2f) → 400
//   - /media/… ohne Datei   → 404 (das sind Bilder der Startseite, die gehören nicht zur App)
//   - alles andere (/login, /api/…, /mcp …) → Umleitung zur App: APP_URL + derselbe Pfad und dieselbe Query.
//     GET/HEAD mit 302; andere Methoden mit 307, damit z. B. ein POST ein POST bleibt.
//     Ohne APP_URL gibt es keine Umleitung, sondern 404.
// Andere Hostnamen (z. B. app.incuzio.com oder die eigene Adresse) laufen unverändert zur App weiter.
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { legalUrl } from './legal.ts';

export interface HomepageOptions {
  /** Hostnamen der Startseite, ohne Port. Leer: Die Middleware tut nichts. */
  hosts: string[];
  /** Ordner mit den Dateien der Startseite. Standard: site/ im Projekt. */
  dir?: string;
  /** Ziel für alle anderen Pfade, z. B. https://app.incuzio.com. Ohne Angabe: 404 statt Umleitung. */
  appUrl?: string;
  /** Ziel von /imprint und /impressum, z. B. IMPRINT_URL. Nur http(s); ohne (gültige) Angabe: 404. */
  imprintUrl?: string | null;
}

export const SITE_DIR = path.join(import.meta.dirname, '..', 'site');

/** Pfade, die zur Startseite gehören: Fehlt die Datei, gibt es 404 statt einer Umleitung zur App. */
const OWN_PREFIXES = ['/media/'];

/** Saubere Adressen ohne Endung → Datei in site/. Ein Schrägstrich am Ende ist erlaubt (/privacy/). */
const ALIASES = new Map([
  ['/privacy', 'privacy.html'],
  ['/datenschutz', 'datenschutz.html'],
]);

/**
 * Saubere Adressen für das Impressum. Wohin sie führen, bestimmt allein IMPRINT_URL – fest verdrahtet ist hier nichts,
 * damit eine fremde Instanz mit eigener Startseite nie auf das Impressum von incuzio.com weiterleitet.
 */
const IMPRINT_PATHS = new Set(['/imprint', '/impressum']);

/** "/privacy/" → "/privacy"; "/" bleibt "/" */
function withoutTrailingSlash(p: string): string {
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

/** Besucherstatistik der Startseite: eigenes Umami auf demselben Server (Skript laden + Aufrufe an /api/send melden). */
export const STATS_ORIGIN = 'https://stats.ibrahimaldemir.de';

// Die Startseite braucht sonst nichts von außen: keine fremden Skripte, Schriften, Bilder oder Videos.
// media-src: das Tour-Video aus site/media/ (Express liefert es mit Range-Anfragen, damit man darin springen kann)
const CSP = [
  "default-src 'none'",
  `script-src 'self' ${STATS_ORIGIN}`,
  `connect-src ${STATS_ORIGIN}`,
  "style-src 'self'",
  "img-src 'self'",
  "media-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Hostname vergleichbar machen: Kleinschreibung, ohne Port, ohne Punkt am Ende. */
export function normalizeHost(value: string | undefined): string {
  let host = (value ?? '').trim().toLowerCase();
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    host = end === -1 ? host : host.slice(0, end + 1);
  } else {
    const colon = host.indexOf(':');
    if (colon !== -1) host = host.slice(0, colon);
  }
  return host.replace(/\.+$/, '');
}

/** "incuzio.com, www.incuzio.com" → ['incuzio.com', 'www.incuzio.com'] */
export function parseHosts(value: string | undefined): string[] {
  return [...new Set((value ?? '').split(',').map(normalizeHost).filter(Boolean))];
}

/** Nur http(s); ein Schrägstrich am Ende fällt weg. Ungültig oder leer: null (keine Umleitung). */
function parseAppUrl(value: string | undefined): string | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('not http(s)');
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch {
    console.warn(`[homepage] APP_URL "${raw}" ist keine gültige http(s)-Adresse – keine Umleitung zur App`);
    return null;
  }
}

/**
 * Pfad aus der Anfrage prüfen. Ergebnis:
 *   'bad'    – kaputt kodiert oder Ausbruch aus dem Ordner (.., Backslash, Nullbyte)
 *   'hidden' – versteckte Datei oder Ordner (.env, .git …): wird nie ausgeliefert
 *   sonst der dekodierte Pfad, beginnend mit '/'
 */
function checkPath(rawPath: string): string | 'bad' | 'hidden' {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return 'bad';
  }
  if (!decoded.startsWith('/') || decoded.includes('\\') || decoded.includes('\0')) return 'bad';
  const parts = decoded.split('/');
  if (parts.some((p) => p === '..')) return 'bad';
  if (parts.some((p) => p.startsWith('.'))) return 'hidden';
  return decoded;
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function homepage(options: HomepageOptions): RequestHandler {
  const hosts = new Set(options.hosts.map(normalizeHost).filter(Boolean));
  if (!hosts.size) return (_req, _res, next) => next();

  const root = path.resolve(options.dir ?? SITE_DIR);
  const index = path.join(root, 'index.html');
  const appUrl = parseAppUrl(options.appUrl);
  const imprintUrl = legalUrl(options.imprintUrl);
  if (!isFile(index)) console.warn(`[homepage] ${index} fehlt – die Startseite antwortet mit 404`);

  const notFound = (res: Response) => res.status(404).type('text/plain').send('Not found');

  return (req: Request, res: Response, next: NextFunction) => {
    if (!hosts.has(normalizeHost(req.hostname))) return next();
    if (req.path === '/healthz') return next();

    const checked = checkPath(req.path);
    if (checked === 'bad') {
      res.status(400).type('text/plain').send('Bad request');
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const clean = checked === 'hidden' ? null : withoutTrailingSlash(checked);
      if (clean && IMPRINT_PATHS.has(clean)) {
        // Gehört zur Startseite: ohne eingestelltes Impressum 404 statt Umleitung zur App
        if (imprintUrl) res.redirect(302, imprintUrl);
        else notFound(res);
        return;
      }
      const alias = clean ? ALIASES.get(clean) : undefined;
      // Pfad relativ zu site/ ("index.html", "art/board.svg")
      let rel: string | null = null;
      if (checked === '/') rel = 'index.html';
      else if (alias) rel = alias;
      else if (checked !== 'hidden') {
        const full = path.join(root, checked);
        // Doppelt gesichert: Auch nach dem Zusammensetzen muss die Datei in site/ liegen
        if (full.startsWith(root + path.sep)) rel = checked.slice(1);
      }
      if (rel && isFile(path.join(root, rel))) {
        res.setHeader('Content-Security-Policy', CSP);
        const html = rel.endsWith('.html');
        // Die Seite selbst immer frisch, Bilder, CSS und Skript eine Stunde aus dem Cache
        if (html) res.setHeader('Cache-Control', 'no-cache');
        // Mit root: Dann prüft Express nur den Teil unterhalb von site/ – liegt das Projekt selbst
        // in einem Ordner mit Punkt (z. B. ~/.local/…), wird trotzdem ausgeliefert
        res.sendFile(rel, { root, cacheControl: !html, maxAge: html ? 0 : '1h', dotfiles: 'deny' }, (err) => {
          if (err && !res.headersSent) notFound(res);
        });
        return;
      }
      // Saubere Adressen und /media/ gehören zur Startseite: Fehlt die Datei, 404 statt Umleitung zur App
      if (alias || (checked !== 'hidden' && OWN_PREFIXES.some((p) => checked.startsWith(p)))) {
        notFound(res);
        return;
      }
    }

    if (!appUrl) {
      notFound(res);
      return;
    }
    // Pfad und Query wie angefragt. Immer mit "/" beginnend an die Adresse der App gehängt –
    // so kann "//fremde-seite.example" nie zu einem anderen Host führen.
    const rest = req.originalUrl.startsWith('/') ? req.originalUrl : '/';
    res.redirect(req.method === 'GET' || req.method === 'HEAD' ? 302 : 307, appUrl + rest);
  };
}

/** Liest HOMEPAGE_HOSTS, APP_URL und IMPRINT_URL. Ohne HOMEPAGE_HOSTS: Middleware, die nichts tut. */
export function homepageFromEnv(env: NodeJS.ProcessEnv = process.env): RequestHandler {
  return homepage({ hosts: parseHosts(env.HOMEPAGE_HOSTS), appUrl: env.APP_URL, imprintUrl: env.IMPRINT_URL });
}
