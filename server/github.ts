// GitHub-Anbindung.
// Incuzio verbindet sich als GitHub App mit Leserechten: nur für die Repos, die jemand auf GitHub freigibt, jederzeit
// dort entfernbar. GitHub meldet Pushes, Branches, Pull Requests und Releases per Webhook. Gespeichert werden nur die
// Dateiliste des Hauptzweigs, der Stand der Branches und welche Dateien sich wann geändert haben – keine Inhalte.
// Datei-Inhalte holt der Server bei Bedarf und merkt sie sich ein paar Minuten. `.env`, Schlüssel und Ähnliches werden
// grundsätzlich ausgeblendet.
//
// Einrichtung (macht der Betreiber, siehe docs/GITHUB-EINRICHTEN.md): GitHub App anlegen und diese Umgebungsvariablen
// setzen: GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET,
// GITHUB_WEBHOOK_SECRET. Ohne sie zeigt die App nur an, dass die Anbindung noch nicht eingerichtet ist.
import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { all, get, run, tx } from './db.ts';
import { api, auth, fail, me, originOf, param, requireAdmin, requireMember, roleIn, str, TEXT_KEY_RE } from './routes.ts';
import { userFromCookies } from './auth.ts';
import { tr } from './i18n.ts';
import { DEFAULT_LANG } from '../shared/i18n-config.ts';
import { activityTextOf, COLORS, logActivity, t18 } from './activity.ts';
import type { I18nText } from './activity.ts';
import { notifyTeam } from './ws.ts';
import { trackStatus } from './task-history.ts';
import { recordTaskChange } from './ai-review.ts';
import { insertEvent, listEvents } from './events.ts';
import { REPO_ROLES } from '../shared/types.ts';
import type { CodeRefInfo, GithubBranch, GithubRepo, GithubStatus, RepoRole } from '../shared/types.ts';
import { branchNameFor, taskNumberOf } from '../shared/branch.ts';
import { ALIAS_RX, qualifyRef, splitRepoRef, stripLine } from '../shared/code-ref.ts';

// ───────── Einstellungen ─────────

const env = (k: string) => (process.env[k] ?? '').trim();
const apiUrl = () => (env('GITHUB_API_URL') || 'https://api.github.com').replace(/\/+$/, '');
const webUrl = () => (env('GITHUB_WEB_URL') || 'https://github.com').replace(/\/+$/, '');

/**
 * Liest den privaten Schlüssel der App. Angenommen wird jede Form, in der er in ein einzeiliges Feld geraten kann:
 * die PEM-Datei selbst (mit Zeilenumbrüchen, mit \n oder mit Leerzeichen dazwischen), die Datei Base64-kodiert, oder
 * nur ihr Mittelteil ohne Kopf- und Fußzeile. Wirft, wenn das kein Schlüssel ist.
 */
export function parsePrivateKey(raw: string): crypto.KeyObject {
  const text = raw.trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n').trim();
  if (!text) throw new Error('empty');
  const fromPem = (s: string) => {
    const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(s);
    if (!m) throw new Error('no PEM block');
    const body = m[2].replace(/\s+/g, '').replace(/(.{64})/g, '$1\n').trimEnd();
    return crypto.createPrivateKey(`-----BEGIN ${m[1]}-----\n${body}\n-----END ${m[1]}-----\n`);
  };
  if (text.includes('-----BEGIN')) return fromPem(text);
  const bytes = Buffer.from(text.replace(/\s+/g, ''), 'base64');
  const decoded = bytes.toString('latin1');
  if (decoded.includes('-----BEGIN')) return fromPem(decoded.replace(/\\n/g, '\n'));
  // Nur der Mittelteil: Das ist der Schlüssel selbst (DER), einmal Base64-kodiert
  try { return crypto.createPrivateKey({ key: bytes, format: 'der', type: 'pkcs1' }); }
  catch { return crypto.createPrivateKey({ key: bytes, format: 'der', type: 'pkcs8' }); }
}

let keyCache: { raw: string; key: crypto.KeyObject | null } | null = null;
/** Der gelesene Schlüssel – oder null, wenn der Eintrag fehlt oder kein Schlüssel ist. */
function readKey(): crypto.KeyObject | null {
  const raw = env('GITHUB_APP_PRIVATE_KEY');
  if (keyCache?.raw !== raw) {
    let key: crypto.KeyObject | null = null;
    try { key = raw ? parsePrivateKey(raw) : null; } catch { key = null; }
    keyCache = { raw, key };
  }
  return keyCache.key;
}

const NEEDED = ['GITHUB_APP_ID', 'GITHUB_APP_SLUG', 'GITHUB_APP_PRIVATE_KEY', 'GITHUB_APP_CLIENT_ID', 'GITHUB_APP_CLIENT_SECRET', 'GITHUB_WEBHOOK_SECRET'] as const;
/** `missing`: Einträge, die fehlen. `invalid`: Einträge, die da sind, mit denen der Server aber nichts anfangen kann. */
export function githubConfig() {
  const missing = NEEDED.filter((k) => !env(k));
  const invalid = env('GITHUB_APP_PRIVATE_KEY') && !readKey() ? ['GITHUB_APP_PRIVATE_KEY'] : [];
  return { ready: missing.length === 0 && invalid.length === 0, missing: [...missing], invalid, appId: env('GITHUB_APP_ID'), slug: env('GITHUB_APP_SLUG'), secret: env('GITHUB_WEBHOOK_SECRET') };
}

/**
 * Fehler beim Zugriff auf GitHub. `message` ist ein Text-Schlüssel ('server-errors:…', mit `params`) oder ein fertiger
 * Satz. `err.message` ist dann der englische Text; `textIn(lang)` liefert ihn in der Sprache der Person.
 */
export class GitHubError extends Error {
  status: number;
  key?: string;
  params?: Record<string, unknown>;
  constructor(status: number, message: string, params?: Record<string, unknown>) {
    const key = TEXT_KEY_RE.test(message) ? message : undefined;
    super(key ? tr(DEFAULT_LANG, key, params) : message);
    this.status = status;
    this.key = key;
    this.params = params;
  }
  textIn(lang: string | null | undefined): string {
    return this.key ? tr(lang, this.key, this.params) : this.message;
  }
}

function privateKey(): crypto.KeyObject {
  const key = readKey();
  if (!key) throw new GitHubError(500, 'server-errors:github.keyUnreadable');
  return key;
}

// ───────── Zugriff auf die GitHub-API ─────────

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** Kurzlebiger Ausweis der App (JWT, RS256) – damit holt sie sich Zugangs-Schlüssel für eine Installation. */
function appJwt(): string {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: now - 60, exp: now + 540, iss: env('GITHUB_APP_ID') })}`;
  return `${head}.${crypto.createSign('RSA-SHA256').update(head).sign(privateKey()).toString('base64url')}`;
}

async function ghFetch(url: string, init: RequestInit = {}): Promise<globalThis.Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    return await fetch(url, {
      ...init, signal: ctrl.signal,
      headers: { 'User-Agent': 'Incuzio', 'X-GitHub-Api-Version': '2022-11-28', Accept: 'application/vnd.github+json', ...(init.headers as Record<string, string> | undefined) },
    });
  } catch (err) {
    throw (err as Error).name === 'AbortError'
      ? new GitHubError(502, 'server-errors:github.unreachableTimeout')
      : new GitHubError(502, 'server-errors:github.unreachable', { reason: (err as Error).message });
  } finally {
    clearTimeout(timer);
  }
}

const tokens = new Map<number, { token: string; exp: number }>();
async function installToken(installationId: number): Promise<string> {
  const hit = tokens.get(installationId);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const r = await ghFetch(`${apiUrl()}/app/installations/${installationId}/access_tokens`, { method: 'POST', headers: { Authorization: `Bearer ${appJwt()}` } });
  if (!r.ok) throw r.status === 404 ? new GitHubError(404, 'server-errors:github.notInstalled') : new GitHubError(r.status, 'server-errors:github.accessDenied', { status: r.status });
  const j = await r.json() as { token: string; expires_at?: string };
  tokens.set(installationId, { token: j.token, exp: Date.parse(j.expires_at ?? '') || Date.now() + 50 * 60_000 });
  return j.token;
}

/** Fehler für eine Antwort von GitHub, die nicht ok ist. */
const ghStatusError = (status: number) => status === 404
  ? new GitHubError(404, 'server-errors:github.notFoundOnGithub')
  : new GitHubError(status, 'server-errors:github.status', { status });

/** Ruft die GitHub-API im Namen einer Installation auf. `raw` liefert den Rohinhalt einer Datei. */
async function gh<T = any>(installationId: number, path: string, opts: { raw?: boolean } = {}): Promise<T> {
  const r = await ghFetch(`${apiUrl()}${path}`, {
    headers: { Authorization: `Bearer ${await installToken(installationId)}`, ...(opts.raw ? { Accept: 'application/vnd.github.raw+json' } : {}) },
  });
  if (r.status === 401) tokens.delete(installationId);
  if (!r.ok) throw ghStatusError(r.status);
  return (opts.raw ? Buffer.from(await r.arrayBuffer()) : await r.json()) as T;
}

/** Lädt etwas Größeres (das Archiv eines Repos) – mit Obergrenze, damit ein riesiges Repo den Server nicht füllt. */
export async function ghDownload(installationId: number, path: string, maxBytes: number): Promise<Buffer> {
  const r = await ghFetch(`${apiUrl()}${path}`, { headers: { Authorization: `Bearer ${await installToken(installationId)}` } });
  if (!r.ok || !r.body) throw ghStatusError(r.status);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > maxBytes) throw new GitHubError(413, 'server-errors:github.repoTooBig');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// ───────── Was nie angezeigt wird ─────────

const HIDDEN_NAME = /^(\.env(\..+)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|credentials(\.json)?|secrets?(\.[\w.-]+)?|service-?account[\w.-]*\.json|.*\.(pem|key|p12|pfx|jks|keystore|kdbx|tfstate|tfvars))$/i;
const HIDDEN_OK = /^\.env\.(example|sample|template|dist)$/i;
const HIDDEN_DIR = /(^|\/)(\.ssh|\.aws|\.gnupg|\.git)\//i;

/** Dateien, die Geheimnisse enthalten können: `.env`, Schlüssel, Zugangsdaten. Sie tauchen in keiner Liste auf und werden nie geholt. */
export function hiddenPath(path: string): boolean {
  const p = path.replace(/\\/g, '/');
  const name = p.slice(p.lastIndexOf('/') + 1);
  return HIDDEN_DIR.test(`${p}/`) || (HIDDEN_NAME.test(name) && !HIDDEN_OK.test(name));
}

// ───────── Verbindung, Repos, Dateiliste ─────────

interface Install { team_id: string; installation_id: number; account: string; ai_access: number; auto_status: number; primary_repo_id: number | null }
/**
 * Ein freigegebenes Repo mit seinen Einstellungen (Tabelle github_repo_settings). Fehlt dort eine Zeile (Bestand aus der Zeit
 * davor, Tests), gilt das Repo als aktiv, für KIs lesbar, mit abgeleitetem Kurznamen.
 */
export interface RepoRow {
  team_id: string; repo_id: number; full_name: string; default_branch: string; private: number; head_sha: string | null;
  /** Es gibt eine gespeicherte Dateiliste. Die Liste selbst steht nicht in der Zeile (trees, treeOf und fileCount laden sie). */
  has_tree: boolean; tree_truncated: number; tree_at: number | null;
  /** Kurzname für Verweise wie „api:server/auth.ts“ */
  alias: string; role: RepoRole | null; about: string | null;
  /** gehört zum Projekt */
  active: boolean;
  /** KIs dürfen dieses Repo lesen (Repo-Schalter; der Team-Schalter steht in github_installs) */
  repo_ai: boolean;
  /** frühere volle Namen und Kurznamen */
  former: string[];
  primary: boolean; has_settings: boolean; installation_id?: number | null;
}

export const installOf = (teamId: string) => get<Install>('SELECT * FROM github_installs WHERE team_id = ?', teamId);
/** Ein weiteres GitHub-Konto (bzw. eine Organisation), dessen Repos ebenfalls zum Team gehören (Tabelle github_team_installs) */
interface TeamInstall { team_id: string; installation_id: number; account: string; created_by: string | null; created_at: number }
/** Die weiteren Installationen eines Teams (ohne die Haupt-Installation), in der Reihenfolge, in der sie dazukamen */
export const extraInstallsOf = (teamId: string) => all<TeamInstall>('SELECT * FROM github_team_installs WHERE team_id = ? ORDER BY created_at, installation_id', teamId);
/**
 * Über welche Installation ein Repo erreichbar ist: seine eigene (Repo eines weiteren Kontos) oder die Haupt-Installation des
 * Teams. Jeder Zugriff auf GitHub für ein Repo geht hierüber – sonst käme er mit dem Zugangs-Schlüssel des falschen Kontos.
 */
export function instIdOf(teamId: string, repo: { installation_id?: number | null }): number {
  if (repo.installation_id) return repo.installation_id;
  const inst = installOf(teamId);
  if (!inst) throw new GitHubError(400, 'server-errors:github.noRepo');
  return inst.installation_id;
}
// Bewusst ohne die Spalte tree: Die Dateiliste ist bei großen Repos Megabytes groß. Stünde sie hier, kostete jeder Blick auf
// die Repos (repoOf, codeRefs, githubStatus …) das Lesen aller Listen – bei 12 Repos mit je 20 000 Dateien Dutzende
// Millisekunden, in denen der Server steht. typeof() liest nur den Kopf der Zeile, nicht die Liste. Die Spalten hinter der
// Liste (tree_truncated, tree_at, installation_id) kommen aus dem Index idx_github_repos_list (db.ts) – aus der Tabelle gelesen,
// ginge SQLite dafür durch alle Überlaufseiten der Liste. INDEXED BY, weil SQLite ohne Statistik sonst den Primärschlüssel nimmt.
const REPO_SQL = `SELECT r.team_id, r.repo_id, r.full_name, r.default_branch, r.private, r.head_sha, r.tree_truncated, r.tree_at, r.installation_id,
    typeof(r.tree) != 'null' AS has_tree, s.alias AS s_alias, s.role, s.about, COALESCE(s.active, 1) AS s_active, COALESCE(s.ai_access, 1) AS s_ai,
    s.former_names, s.repo_id IS NOT NULL AS has_settings, COALESCE(r.repo_id = i.primary_repo_id, 0) AS is_primary
  FROM github_repos r INDEXED BY idx_github_repos_list LEFT JOIN github_repo_settings s ON s.team_id = r.team_id AND s.repo_id = r.repo_id
  LEFT JOIN github_installs i ON i.team_id = r.team_id
  WHERE r.team_id = ? ORDER BY is_primary DESC, r.full_name COLLATE NOCASE`;
/** Höchstens so viele Repos können zum Projekt gehören (jedes kostet Dateilisten, Karten und Branch-Abgleich) */
export const MAX_REPOS = () => Math.max(1, Number(process.env.GITHUB_MAX_REPOS) || 12);

/**
 * Ein Satz ohne Zeilenumbrüche und Steuerzeichen. Beschreibungen landen in Texten an KIs (Briefing, PROJECT_MAP.md) – mit
 * Zeilenumbruch könnte eine Beschreibung dort eigene Abschnitte („## Rules …“) anlegen, die wie echte Projektregeln aussehen.
 */
export const oneLine = (v: unknown, max: number): string =>
  // eslint-disable-next-line no-control-regex
  (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

/** Der Name hinter „/“ (bei einem Kurznamen dieser selbst), klein geschrieben */
const slashName = (name: string) => { const l = name.toLowerCase(); return l.slice(l.indexOf('/') + 1); };
const formerOf = (json: string | null | undefined): string[] => {
  try {
    const list = json ? JSON.parse(json) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
};

/** Kurzname aus dem Namen ableiten, ohne einen vergebenen zu nehmen: „studio/web“ → web, sonst studio-web, dann -2, -3 … */
export function deriveAlias(fullName: string, taken: Set<string>): string {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 30);
  const [owner, name = owner] = fullName.split('/');
  let base = clean(name);
  if (!ALIAS_RX.test(base) || taken.has(base)) base = clean(`${owner}-${name}`);
  if (!ALIAS_RX.test(base)) base = 'repo';
  let alias = base;
  for (let i = 2; taken.has(alias); i++) alias = `${base.slice(0, 26)}-${i}`;
  return alias;
}
function withAliases(teamId: string, rows: any[]): RepoRow[] {
  const taken = new Set<string>(rows.map((r) => r.s_alias).filter(Boolean));
  // Nur Altbestand ohne Einstellungen braucht einen abgeleiteten Kurznamen – der darf auch keinen eines entfernten Repos nehmen
  if (rows.some((r) => !r.s_alias)) for (const x of all<{ alias: string }>('SELECT alias FROM github_repo_settings WHERE team_id = ?', teamId)) taken.add(x.alias);
  const out: RepoRow[] = rows.map(({ s_alias, s_active, s_ai, former_names, is_primary, ...r }) => {
    const alias: string = s_alias || deriveAlias(r.full_name, taken);
    taken.add(alias);
    return {
      ...r, alias, about: r.about ? oneLine(r.about, 200) || null : null, active: !!s_active, repo_ai: !!s_ai, former: formerOf(former_names),
      primary: !!is_primary && !!s_active, has_settings: !!r.has_settings, has_tree: !!r.has_tree,
    };
  });
  // Das gespeicherte Haupt-Repo fehlt gerade (auf GitHub kurz abgewählt) oder gehört nicht zum Projekt: Solange gilt ersatzweise
  // das erste Repo im Projekt. Gespeichert bleibt das alte – kommt es zurück, ist es wieder Haupt-Repo.
  if (!out.some((r) => r.primary)) {
    const first = out.find((r) => r.active);
    if (first) first.primary = true;
  }
  return out;
}
/** Alle freigegebenen Repos (auch die, die nicht zum Projekt gehören) – Haupt-Repo zuerst, dann nach Namen */
export const allReposOf = (teamId: string) => withAliases(teamId, all<any>(REPO_SQL, teamId));
/** Die Repos im Projekt, Haupt-Repo zuerst, dann nach Namen. Nur diese werden eingelesen, gezeigt und abgeglichen. */
export const reposOf = (teamId: string) => allReposOf(teamId).filter((r) => r.active);
/** Ein Repo im Projekt (nicht aktive gibt es hier nicht) */
export const repoOf = (teamId: string, repoId: unknown) => reposOf(teamId).find((r) => r.repo_id === (Number(repoId) || 0));
/** Ein freigegebenes Repo, auch wenn es nicht zum Projekt gehört (Einstellungen) */
export const anyRepoOf = (teamId: string, repoId: unknown) => allReposOf(teamId).find((r) => r.repo_id === (Number(repoId) || 0));
/** Adresse eines Repos auf GitHub (auch für frühere Namen: GitHub leitet sie weiter) */
export const repoUrl = (r: { full_name: string }) => `${webUrl()}/${r.full_name}`;
/** Rolle eines Repos für Texte an KIs (englisch) */
export const roleEn = (role: string | null | undefined): string => (role ? ({ fullstack: 'full stack', infra: 'infrastructure' } as Record<string, string>)[role] ?? role : '');

/**
 * Repo zu einer Angabe von Mensch oder KI (nur Namen, keine IDs), ohne Rücksicht auf Groß- und Kleinschreibung:
 * Kurzname → owner/name → frühere Namen → Name hinter „/“ (nur eindeutig). Mehrere Treffer auf einer Stufe: 'ambiguous'.
 * Frühere Namen kommen vor dem Namen hinter „/“: Ein Verweis „api:…“ aus der Zeit, als ein Repo so hieß, soll bei ihm bleiben –
 * auch wenn später ein anderes Repo dazukommt, das „…/api“ heißt.
 */
export function findRepo(repos: readonly RepoRow[], name: unknown): RepoRow | 'ambiguous' | undefined {
  const n = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (!n) return undefined;
  const one = (l: RepoRow[]) => (l.length === 1 ? l[0] : l.length > 1 ? 'ambiguous' as const : undefined);
  return one(repos.filter((r) => r.alias === n))
    ?? one(repos.filter((r) => r.full_name.toLowerCase() === n))
    ?? one(repos.filter((r) => r.former.some((f) => f.toLowerCase() === n || (f.includes('/') && slashName(f) === n))))
    ?? one(repos.filter((r) => slashName(r.full_name) === n));
}

/**
 * Namen, mit denen Verweise schon ein Repo des Teams meinen können: Kurznamen und frühere Namen aller Repos mit Einstellungen
 * (auch gerade nicht freigegebener) und der Name hinter „/“ der freigegebenen. Ein neues Repo bekommt keinen davon als Kurznamen.
 */
function claimedNames(teamId: string, repos: readonly RepoRow[]): Set<string> {
  const out = new Set<string>();
  for (const s of all<{ alias: string; former_names: string | null }>('SELECT alias, former_names FROM github_repo_settings WHERE team_id = ?', teamId)) {
    out.add(s.alias);
    for (const f of formerOf(s.former_names)) out.add(slashName(f));
  }
  for (const r of repos) {
    out.add(r.alias);
    out.add(slashName(r.full_name));
  }
  return out;
}

/** Welches andere Repo einen Namen früher trug (Kurzname oder Name hinter „/“ eines früheren vollen Namens) – voller Name bzw. Kurzname */
function formerOwner(teamId: string, name: string, exceptRepoId: number): string | null {
  const rows = all<{ alias: string; former_names: string | null; full_name: string | null }>(
    `SELECT s.alias, s.former_names, r.full_name FROM github_repo_settings s LEFT JOIN github_repos r ON r.team_id = s.team_id AND r.repo_id = s.repo_id
     WHERE s.team_id = ? AND s.repo_id != ? AND s.former_names IS NOT NULL`, teamId, exceptRepoId);
  const hit = rows.find((s) => formerOf(s.former_names).some((f) => slashName(f) === name));
  return hit ? hit.full_name ?? hit.alias : null;
}

/** Die Repos, die eine Installation freigibt (höchstens 500), und ob „All repositories“ gewählt ist */
async function installationRepos(installationId: number): Promise<{ list: any[]; selection: string }> {
  const list: any[] = [];
  let selection = 'selected';
  for (let page = 1; page <= 5; page++) {
    const j = await gh<{ repositories: any[]; repository_selection?: string }>(installationId, `/installation/repositories?per_page=100&page=${page}`);
    if (page === 1 && j.repository_selection === 'all') selection = 'all';
    list.push(...j.repositories);
    if (j.repositories.length < 100) break;
  }
  return { list, selection };
}

/**
 * Liest die freigegebenen Repos neu ein – je Installation einzeln (Haupt-Installation zuerst, dann weitere GitHub-Konten).
 * Scheitert eine Installation, bleiben genau ihre Repos unangetastet; vergessen wird nur, was eine erfolgreich gelesene
 * Installation nicht mehr nennt. Scheitern alle, ist das ein Fehler wie bisher. Dateilisten bleiben erhalten. Das Haupt-Repo
 * wird eingefroren, bevor etwas dazukommt – sonst würde ein alphabetisch früheres neues Repo still zum Ziel alter Verweise
 * ohne Repo-Angabe. Neue Repos bekommen Einstellungen (Kurzname); bei der ersten Verbindung mit mehr Repos als erlaubt gehört
 * keins zum Projekt.
 */
export async function refreshRepos(teamId: string): Promise<void> {
  const inst = installOf(teamId);
  if (!inst) return;
  const sources = [inst.installation_id, ...extraInstallsOf(teamId).map((x) => x.installation_id).filter((id) => id !== inst.installation_id)];
  // owner: Installation des Repos in github_repos.installation_id – NULL für die Haupt-Installation
  const read: { owner: number | null; list: any[]; selection: string }[] = [];
  let failed: unknown = null;
  for (const id of sources) {
    try {
      read.push({ owner: id === inst.installation_id ? null : id, ...(await installationRepos(id)) });
    } catch (err) {
      failed ??= err;
      console.error('[github] Repos der Installation', id, (err as Error).message);
    }
  }
  if (!read.length) throw failed;
  const ok = new Set(read.map((x) => x.owner));
  // Jedes Repo einmal – nennen es zwei Installationen, gilt die zuerst gelesene (die Haupt-Installation)
  const list: { r: any; owner: number | null; selection: string }[] = [];
  const seen = new Set<number>();
  for (const x of read) {
    for (const r of x.list) {
      if (seen.has(Number(r.id))) continue;
      seen.add(Number(r.id));
      list.push({ r, owner: x.owner, selection: x.selection });
    }
  }
  const max = MAX_REPOS();
  tx(() => {
    const before = allReposOf(teamId);
    const old = new Map(before.map((r) => [r.repo_id, r]));
    const keep = new Set(list.map((x) => Number(x.r.id)));
    const ownerOf = (r: RepoRow) => (r.installation_id && r.installation_id !== inst.installation_id ? r.installation_id : null);
    // Nicht mehr genannt von einer Installation, die gelesen wurde – oder aus einer, die nicht (mehr) zum Team gehört
    const gone = (r: RepoRow) => !keep.has(r.repo_id) && (ok.has(ownerOf(r)) || !sources.includes(ownerOf(r) ?? inst.installation_id));
    const first = before.length === 0;
    // 1) Haupt-Repo einfrieren, BEVOR etwas dazukommt
    if (!first && inst.primary_repo_id == null) {
      const p = before.find((r) => r.active);
      if (p) run('UPDATE github_installs SET primary_repo_id = ? WHERE team_id = ?', p.repo_id, teamId);
    }
    // 2) Nicht mehr freigegebene Repos vergessen (nur die Zeile in github_repos wie bisher – Einstellungen und Daten bleiben)
    for (const r of before) if (gone(r)) purgeRepo(teamId, r.repo_id, true);
    // 3) Einfügen bzw. aktualisieren wie bisher; Umbenennung merken; neue Repos bekommen Einstellungen
    let active = before.filter((r) => r.active && !gone(r)).length;
    // Vergeben sind Kurznamen, frühere Namen und Namen hinter „/“ der bisherigen Repos (auch der eben entfernten und des
    // Altbestands ohne Einstellungs-Zeile) – sonst bekäme ein neues „acme/api“ still den Namen „api“, an dem noch Verweise
    // auf das Repo hängen, das früher so hieß.
    const taken = claimedNames(teamId, before);
    for (const { r, owner, selection } of list) {
      const id = Number(r.id);
      const name = String(r.full_name);
      run(
        `INSERT INTO github_repos (team_id, repo_id, full_name, default_branch, private, installation_id) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (team_id, repo_id) DO UPDATE SET full_name = excluded.full_name, default_branch = excluded.default_branch, private = excluded.private,
           installation_id = excluded.installation_id`,
        teamId, id, name, String(r.default_branch || 'main'), r.private ? 1 : 0, owner,
      );
      const prev = old.get(id);
      const s = get<{ active: number }>('SELECT active FROM github_repo_settings WHERE team_id = ? AND repo_id = ?', teamId, id);
      if (!s && prev) {
        // Altbestand: Kurzname festschreiben, bleibt aktiv wie bisher
        run('INSERT OR IGNORE INTO github_repo_settings (team_id, repo_id, alias, active, updated_at) VALUES (?, ?, ?, ?, ?)', teamId, id, prev.alias, prev.active ? 1 : 0, Date.now());
      } else if (!s) {
        const on = first ? list.length <= max : selection !== 'all' && active < max;
        const alias = deriveAlias(name, taken);
        taken.add(alias);
        run('INSERT INTO github_repo_settings (team_id, repo_id, alias, active, updated_at) VALUES (?, ?, ?, ?, ?)', teamId, id, alias, on ? 1 : 0, Date.now());
        if (on) active++;
      } else if (!prev && s.active) {
        // Wieder freigegeben: bleibt im Projekt, wenn Platz ist
        if (active >= max) run('UPDATE github_repo_settings SET active = 0 WHERE team_id = ? AND repo_id = ?', teamId, id);
        else active++;
      }
      if (prev && prev.full_name !== name) addFormer(teamId, id, prev.full_name);
    }
    // 4) Gibt es noch kein Haupt-Repo (erste Verbindung), wird es das erste Repo im Projekt. Fehlt das Haupt-Repo nur in der
    //    Liste von GitHub, bleibt es gespeichert – kommt es wieder, ist es wieder Haupt-Repo (bis dahin gilt ersatzweise das erste).
    fixPrimary(teamId);
  });
  treeMemo.delete(teamId);
}

/**
 * Haupt-Repo festschreiben, wenn es keins gibt oder das bisherige ausdrücklich geht (`leaving`: abgewählt, Konto entfernt):
 * das erste Repo im Projekt (oder leer). Sonst bleibt es, auch wenn es gerade fehlt.
 */
function fixPrimary(teamId: string, leaving: readonly number[] = []) {
  const inst = installOf(teamId);
  if (!inst) return;
  if (inst.primary_repo_id != null && !leaving.includes(inst.primary_repo_id)) return;
  const next = reposOf(teamId).find((r) => !leaving.includes(r.repo_id));
  run('UPDATE github_installs SET primary_repo_id = ? WHERE team_id = ?', next?.repo_id ?? null, teamId);
}
/** Einen früheren Namen merken (voller Name oder Kurzname), damit alte Verweise weiter passen */
function addFormer(teamId: string, repoId: number, name: string) {
  const row = get<{ former_names: string | null }>('SELECT former_names FROM github_repo_settings WHERE team_id = ? AND repo_id = ?', teamId, repoId);
  if (!row) return;
  let list: string[] = [];
  try { list = row.former_names ? JSON.parse(row.former_names) : []; } catch { /* leer */ }
  if (!Array.isArray(list)) list = [];
  list = [name, ...list.filter((x) => typeof x === 'string' && x.toLowerCase() !== name.toLowerCase())].slice(0, 8);
  run('UPDATE github_repo_settings SET former_names = ? WHERE team_id = ? AND repo_id = ?', JSON.stringify(list), teamId, repoId);
}

// Bewusst `var` ohne Startwert: codemap.ts hängt sich ein, während dieses Modul noch lädt (wie mainPushHook).
// eslint-disable-next-line no-var
var repoPurgeHook: ((teamId: string, repoId: number) => void) | undefined;
/** codemap.ts leert damit ihre Speicher (Graphen, Dateilisten der Branches), wenn ein Repo das Projekt verlässt. */
export function onRepoPurge(fn: (teamId: string, repoId: number) => void): void {
  repoPurgeHook = fn;
}

/**
 * Ein Repo verlässt das Projekt (abgewählt) oder die Freigabe (`drop`). Gelöscht wird in der Datenbank nur, was schon bisher
 * verschwand: mit `drop` die Zeile in github_repos. Branches, Änderungsspur und Landkarten bleiben liegen und werden beim
 * Lesen übergangen – kommt das Repo zurück, gelten sie wieder. Geleert werden nur die Speicher im Server.
 */
export function purgeRepo(teamId: string, repoId: number, drop = false): void {
  if (drop) run('DELETE FROM github_repos WHERE team_id = ? AND repo_id = ?', teamId, repoId);
  for (const m of [refTrees, fileCache] as Map<string, unknown>[]) for (const k of [...m.keys()]) if (k.startsWith(`${teamId}:${repoId}:`)) m.delete(k);
  branchSync.delete(`${teamId}:${repoId}`);
  countMemo.delete(`${teamId}:${repoId}`);
  treeMemo.delete(teamId);
  repoPurgeHook?.(teamId, repoId);
}

type Files = [path: string, size: number][];
const TREE_MS = 10 * 60_000;
const refTrees = new Map<string, { at: number; files: Files; truncated: boolean }>();

/** Wie viele Dateien die gespeicherte Liste eines Repos hat – je Stand der Liste (tree_at) einmal gezählt */
const countMemo = new Map<string, { at: number | null; n: number | null }>();
function fileCount(r: RepoRow): number | null {
  if (!r.has_tree) return null;
  const key = `${r.team_id}:${r.repo_id}`;
  const hit = countMemo.get(key);
  if (hit && hit.at === r.tree_at) return hit.n;
  let n: number | null = null;
  try {
    n = get<{ n: number | null }>('SELECT json_array_length(tree) AS n FROM github_repos WHERE team_id = ? AND repo_id = ?', r.team_id, r.repo_id)?.n ?? null;
  } catch { n = null; } // keine gültige Liste
  countMemo.set(key, { at: r.tree_at, n });
  return n;
}
/** Die gespeicherte Dateiliste des Hauptzweigs (nur sie, ohne die übrigen Spalten) */
const storedTree = (teamId: string, repoId: number): Files | null => {
  const t = get<{ tree: string | null }>('SELECT tree FROM github_repos WHERE team_id = ? AND repo_id = ?', teamId, repoId)?.tree;
  return t ? JSON.parse(t) as Files : null;
};

/** Dateiliste eines Repos (ohne Ausgeblendetes). Hauptzweig: aus der Datenbank, höchstens 10 Minuten alt. Andere Zweige: kurz im Speicher. */
export async function treeOf(teamId: string, repo: RepoRow, ref?: string, force = false): Promise<{ files: Files; truncated: boolean }> {
  const inst = installOf(teamId);
  if (!inst) throw new GitHubError(400, 'server-errors:github.noRepo');
  const main = !ref || ref === repo.default_branch;
  if (main && !force && repo.has_tree && repo.tree_at && repo.tree_at > Date.now() - TREE_MS) {
    const files = storedTree(teamId, repo.repo_id);
    if (files) return { files, truncated: !!repo.tree_truncated };
  }
  const key = `${teamId}:${repo.repo_id}:${ref}`;
  const hit = refTrees.get(key);
  if (!main && hit && hit.at > Date.now() - 5 * 60_000) return hit;
  const j = await gh<{ sha: string; tree: { path: string; type: string; size?: number }[]; truncated?: boolean }>(
    instIdOf(teamId, repo), `/repos/${repo.full_name}/git/trees/${encodeURIComponent(main ? repo.default_branch : ref!)}?recursive=1`,
  );
  const files: Files = j.tree.filter((e) => e.type === 'blob' && !hiddenPath(e.path)).map((e) => [e.path, e.size ?? 0]);
  if (main) {
    const at = Date.now();
    run('UPDATE github_repos SET tree = ?, tree_truncated = ?, tree_at = ?, head_sha = COALESCE(?, head_sha) WHERE team_id = ? AND repo_id = ?',
      JSON.stringify(files), j.truncated ? 1 : 0, at, j.sha ?? null, teamId, repo.repo_id);
    countMemo.set(`${teamId}:${repo.repo_id}`, { at, n: files.length });
    treeMemo.delete(teamId);
  } else {
    refTrees.set(key, { at: Date.now(), files, truncated: !!j.truncated });
    if (refTrees.size > 60) refTrees.delete(refTrees.keys().next().value!);
  }
  return { files, truncated: !!j.truncated };
}

/**
 * Liest die Dateilisten der Repos im Projekt neu, wenn sie fehlen oder alt sind (still im Hintergrund nutzbar).
 * Mit `onlyRepoId` nur die dieses Repos (nach einem Push muss nur das gepushte Repo neu gelistet werden).
 */
export async function ensureTrees(teamId: string, force = false, onlyRepoId?: number): Promise<void> {
  for (const repo of reposOf(teamId)) {
    if (onlyRepoId != null && repo.repo_id !== onlyRepoId) continue;
    try {
      await treeOf(teamId, repo, undefined, force);
    } catch (err) {
      console.error('[github] Dateiliste', repo.full_name, (err as Error).message);
    }
  }
}

const fileCache = new Map<string, { at: number; text: string; size: number; binary: boolean; truncated: boolean }>();
const MAX_FILE = 400_000;

/** Inhalt einer Datei – bei Bedarf geholt, fünf Minuten gemerkt, nie von ausgeblendeten Dateien. */
export async function fileOf(teamId: string, repo: RepoRow, path: string, ref?: string) {
  const clean = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..') || hiddenPath(clean)) throw new GitHubError(404, 'server-errors:github.fileHidden');
  const inst = installOf(teamId);
  if (!inst) throw new GitHubError(400, 'server-errors:github.noRepo');
  const branch = ref || repo.default_branch;
  const key = `${teamId}:${repo.repo_id}:${branch}:${clean}`;
  const hit = fileCache.get(key);
  if (hit && hit.at > Date.now() - 5 * 60_000) return hit;
  const buf = await gh<Buffer>(instIdOf(teamId, repo), `/repos/${repo.full_name}/contents/${clean.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`, { raw: true });
  const binary = buf.subarray(0, 8000).includes(0);
  const out = { at: Date.now(), text: binary ? '' : buf.subarray(0, MAX_FILE).toString('utf8'), size: buf.length, binary, truncated: buf.length > MAX_FILE };
  fileCache.set(key, out);
  if (fileCache.size > 200) fileCache.delete(fileCache.keys().next().value!);
  return out;
}

// ───────── Code-Verweise prüfen (ohne Netz: aus den gespeicherten Dateilisten) ─────────

const normPath = (p: string) => p.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
type TreeEntry = { repo: RepoRow; set: Set<string>; dirs: Set<string> };
const treeMemo = new Map<string, { stamp: string; repos: TreeEntry[]; missing: boolean } | null>();

/**
 * Dateilisten der Repos im Projekt (Haupt-Repo zuerst). `missing`: ein Repo im Projekt hat noch keine Liste. `active`: die
 * Repos im Projekt, wenn der Aufrufer sie schon hat. Die Listen werden nur gelesen, wenn sich eine geändert hat.
 */
function trees(teamId: string, active: readonly RepoRow[] = reposOf(teamId)) {
  const repos = active.filter((r) => r.has_tree);
  if (!repos.length) return null;
  const stamp = `${repos.map((r) => `${r.repo_id}:${r.tree_at}`).join(',')}|${active.length}`;
  const memo = treeMemo.get(teamId);
  if (memo && memo.stamp === stamp) {
    // Einstellungen (Kurzname, Haupt-Repo) können sich ohne neue Liste ändern: die Repo-Zeilen frisch halten
    for (const e of memo.repos) e.repo = repos.find((r) => r.repo_id === e.repo.repo_id) ?? e.repo;
    return memo;
  }
  const text = new Map(all<{ repo_id: number; tree: string }>(
    'SELECT repo_id, tree FROM github_repos WHERE team_id = ? AND repo_id IN (SELECT value FROM json_each(?)) AND tree IS NOT NULL',
    teamId, JSON.stringify(repos.map((r) => r.repo_id)),
  ).map((x) => [x.repo_id, x.tree]));
  const built = {
    stamp,
    missing: repos.length < active.length,
    repos: repos.map((repo): TreeEntry => {
      const set = new Set<string>();
      const dirs = new Set<string>();
      for (const [p] of JSON.parse(text.get(repo.repo_id) ?? '[]') as Files) {
        set.add(p);
        for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) dirs.add(p.slice(0, i));
      }
      return { repo, set, dirs };
    }),
  };
  treeMemo.set(teamId, built);
  return built;
}

/** Die Dateilisten nur dieser Repos (eine Auswahl aus `active`) – `missing`, wenn eins von ihnen noch keine Liste hat */
function treesOf(teamId: string, active: readonly RepoRow[], repos: readonly RepoRow[]): { repos: TreeEntry[]; missing: boolean } | null {
  const t = trees(teamId, active);
  if (!t || repos === active) return t;
  const ids = new Set(repos.map((r) => r.repo_id));
  const list = t.repos.filter((e) => ids.has(e.repo.repo_id));
  return list.length ? { repos: list, missing: repos.some((r) => !r.has_tree) } : null;
}

/** Ein Code-Verweis, wie er auf dem Board steht, mit einem weichen Repo-Hinweis (Repo einer Code-Karte, Repo eines Links) */
export interface CodeRefIn { ref: string; repo?: string | null }
export interface ResolvedRef {
  /** wie geschrieben */
  raw: string;
  /** Pfad im Repo (ohne Vorsilbe und Zeilenangabe) */
  path: string;
  /** Repo, in dem der Pfad gilt – null: nirgends gefunden (oder unbekannt) */
  repo: RepoRow | null;
  /** Repo ausdrücklich genannt (Vorsilbe, Code-Karte, Link) */
  pinned: boolean;
  exists: boolean | null;
  url: string | null;
  /** weitere Repos, in denen es den Pfad auch gibt (mehrdeutig) */
  also: RepoRow[];
  problem?: 'unknownRepo' | 'ambiguousRepo';
  prefix?: string;
  /** nur für KIs (aiResolveRefs): Der Verweis nennt ein Repo, das KIs nicht lesen dürfen – ohne Repo und ohne „gibt es“ */
  hidden?: true;
}
const fileUrl = (repo: RepoRow, path: string, file: boolean) => `${repoUrl(repo)}/${file ? 'blob' : 'tree'}/${repo.default_branch}/${path.split('/').map(encodeURIComponent).join('/')}`;

/**
 * Die eine Regel für Code-Verweise – für Detail-Leiste, Landkarte, Abgleich, Wärmebild, Prüfvermerk, Briefing und KIs:
 * 1. Repo genannt (Hinweis, sonst Vorsilbe) und verbunden: nur dort suchen.
 * 2. Vorsilbe ohne passendes Repo: gibt es den ganzen Text als Pfad, ist es keine Vorsilbe; sonst Pfad ohne Vorsilbe
 *    (mit `problem`). Ein unbekannter Hinweis fällt still auf 3./4. zurück.
 * 3. Ohne Angabe: das Repo, das den Pfad hat; haben ihn mehrere, das erste in der Reihenfolge (Haupt-Repo zuerst), die übrigen in `also`.
 * 4. Nirgends: exists = false – oder null, wenn eine Liste abgeschnitten ist oder noch fehlt.
 * `only`: nur in diesen Repos suchen (Auswahl aus den Repos im Projekt, für KIs die lesbaren); `active`: die Repos im
 * Projekt, wenn der Aufrufer sie schon hat.
 */
export function resolveRefs(teamId: string, refs: readonly (string | CodeRefIn)[], only?: readonly RepoRow[], active: readonly RepoRow[] = reposOf(teamId)): ResolvedRef[] {
  const repos = only ?? active;
  const t = treesOf(teamId, active, repos);
  const has = (e: TreeEntry, p: string) => e.set.has(p) || e.dirs.has(p);
  return refs.map((x) => {
    const inp = typeof x === 'string' ? { ref: x, repo: null } : x;
    const raw = inp.ref;
    const full = normPath(stripLine(raw)); // der ganze Text als Pfad (ohne Zeilenangabe)
    let path = full;
    let target: RepoRow | undefined;
    let problem: ResolvedRef['problem'];
    let prefix: string | undefined;
    // 1) Weicher Hinweis (Code-Karte, Link): passt er, gilt er – sonst still wie ohne Angabe
    if (inp.repo) {
      const h = findRepo(repos, inp.repo);
      if (h && h !== 'ambiguous') target = h;
    }
    // 2) Vorsilbe – nur ohne passenden Hinweis
    const s = splitRepoRef(raw);
    if (!target && s.repo) {
      const h = findRepo(repos, s.repo);
      if (h && h !== 'ambiguous') { target = h; path = normPath(s.path); }
      else if (!t?.repos.some((e) => has(e, full))) { problem = h ? 'ambiguousRepo' : 'unknownRepo'; prefix = s.repo; path = normPath(s.path); }
      // sonst: Den ganzen Text gibt es als Pfad – dann ist es keine Vorsilbe
    }
    const extra = problem ? { problem, prefix } : {};
    if (!path) return { raw, path, repo: target ?? null, pinned: !!target, exists: null, url: null, also: [], ...extra };
    if (target) {
      const e = t?.repos.find((y) => y.repo.repo_id === target!.repo_id);
      const hit = !!e && has(e, path);
      return {
        raw, path, repo: e?.repo ?? target, pinned: true, also: [], ...extra,
        exists: hit ? true : !e || target.tree_truncated ? null : false, url: hit ? fileUrl(target, path, e!.set.has(path)) : null,
      };
    }
    if (!t) return { raw, path, repo: null, pinned: false, exists: null, url: null, also: [], ...extra };
    const hits = t.repos.filter((e) => has(e, path));
    if (hits.length) return { raw, path, repo: hits[0].repo, pinned: false, exists: true, url: fileUrl(hits[0].repo, path, hits[0].set.has(path)), also: hits.slice(1).map((e) => e.repo), ...extra };
    // Eine abgeschnittene Liste (sehr große Repos) oder eine fehlende beweist nicht, dass die Datei fehlt
    return { raw, path, repo: null, pinned: false, url: null, also: [], exists: t.missing || t.repos.some((e) => e.repo.tree_truncated) ? null : false, ...extra };
  });
}

/**
 * Dieselbe Regel für Antworten an KIs – nur ohne die Repos, die KIs nicht lesen dürfen (Schalter je Repo): Ein Verweis, der
 * ein gesperrtes Repo ausdrücklich nennt (Vorsilbe, Code-Karte, Link), kommt mit `hidden` zurück – ohne Repo, ohne „gibt es“.
 * Alle anderen werden nur in den lesbaren Repos gesucht; ohne Repo-Angabe und dort nicht gefunden heißt es exists: null
 * („weiß nicht“), nicht „fehlt“. So verrät keine Antwort, ob es eine Datei in einem gesperrten Repo gibt, und keine nennt
 * es beim Namen. Ohne gesperrte Repos genau wie resolveRefs.
 */
export function aiResolveRefs(teamId: string, refs: readonly (string | CodeRefIn)[], active: readonly RepoRow[] = reposOf(teamId)): ResolvedRef[] {
  const visible = active.filter((r) => r.repo_ai);
  if (visible.length === active.length) return resolveRefs(teamId, refs, active, active);
  const t = treesOf(teamId, active, visible);
  const inVisible = (p: string) => !!t?.repos.some((e) => e.set.has(p) || e.dirs.has(p));
  const out = resolveRefs(teamId, refs, visible, active);
  return refs.map((x, i) => {
    const inp = typeof x === 'string' ? { ref: x, repo: null } : x;
    const full = normPath(stripLine(inp.ref));
    const hint = inp.repo ? findRepo(active, inp.repo) : undefined;
    let pin: RepoRow | undefined = hint && hint !== 'ambiguous' ? hint : undefined;
    let path = full;
    if (!pin) {
      const s = splitRepoRef(inp.ref);
      const h = s.repo ? findRepo(active, s.repo) : undefined;
      // Wie in resolveRefs: Gibt es den ganzen Text als Pfad (in einem lesbaren Repo), ist es keine Vorsilbe
      if (h && h !== 'ambiguous' && !inVisible(full)) { pin = h; path = normPath(s.path); }
    }
    if (pin && !pin.repo_ai) return { raw: inp.ref, path, repo: null, pinned: true, exists: null, url: null, also: [], hidden: true };
    // Ohne Repo-Angabe und in keinem lesbaren Repo: Ob es den Pfad in einem gesperrten gibt, ist für die KI unbekannt –
    // also „weiß nicht“ statt „fehlt“ (wie bei einer fehlenden Dateiliste). Sonst hielte die KI einen gültigen Verweis für
    // veraltet und „reparierte“ ihn. Gleich für alle solchen Pfade, verrät also nichts über das gesperrte Repo.
    const r = out[i];
    return !r.pinned && r.exists === false ? { ...r, exists: null } : r;
  });
}

/**
 * Gibt es diese Pfade im Code? Aus den gespeicherten Dateilisten, ohne GitHub zu fragen. `exists: null` heißt: nicht
 * bekannt (kein Repo verbunden oder Liste noch nicht gelesen). Mit einem Repo im Projekt: dieselbe Antwort wie immer;
 * ab zwei Repos zusätzlich Rohtext, Kurzname, ob das Repo genannt ist und wo es den Pfad noch gibt. Mit `ai` für Antworten an
 * KIs (aiResolveRefs): Verweise in gesperrte Repos nur mit `hidden`.
 */
export function codeRefs(teamId: string, refs: readonly (string | CodeRefIn)[], o: { ai?: boolean } = {}): CodeRefInfo[] {
  const active = reposOf(teamId);
  const multi = (o.ai ? active.filter((r) => r.repo_ai) : active).length > 1;
  return (o.ai ? aiResolveRefs(teamId, refs, active) : resolveRefs(teamId, refs, undefined, active)).map((r) => (r.hidden
    ? { path: r.path, exists: null, url: null, repo: null, hidden: true }
    : {
      path: r.path, exists: r.exists, url: r.url, repo: r.repo?.full_name ?? null,
      ...(multi && { raw: r.raw, alias: r.repo?.alias ?? null, pinned: r.pinned, ...(r.also.length > 0 && { also: r.also.map((x) => x.full_name) }) }),
      ...(r.problem && { problem: r.problem, prefix: r.prefix }),
    }));
}

/**
 * Wie oft sich der Code hinter diesen Verweisen seit einem Zeitpunkt geändert hat (aus den Push-Meldungen von GitHub).
 * Gezählt werden nur Commits im Repo, zu dem ein Verweis aufgelöst wird (unaufgelöst: in allen Repos des Projekts). Mit `ai`
 * nur in den Repos, die KIs lesen dürfen.
 */
export function codeChanges(teamId: string, refs: readonly (string | CodeRefIn)[], since: number, o: { ai?: boolean } = {}): { commits: number; files: string[] } | null {
  if (!since) return null;
  const active = reposOf(teamId);
  const want = (o.ai ? aiResolveRefs(teamId, refs, active) : resolveRefs(teamId, refs, undefined, active)).filter((w) => w.path && !w.hidden);
  if (!want.length) return null;
  const repos = o.ai ? active.filter((r) => r.repo_ai) : active;
  const alias = new Map(repos.map((r) => [r.repo_id, r.alias]));
  const rows = all<{ path: string; sha: string; repo_id: number }>('SELECT path, sha, repo_id FROM github_file_changes WHERE team_id = ? AND at > ? AND branch IS NULL', teamId, since)
    .filter((r) => alias.has(r.repo_id) && want.some((w) => (!w.repo || r.repo_id === w.repo.repo_id) && (r.path === w.path || r.path.startsWith(`${w.path}/`))));
  if (!rows.length) return null;
  const name = (r: { path: string; repo_id: number }) => (repos.length > 1 ? `${alias.get(r.repo_id)}:${r.path}` : r.path);
  return { commits: new Set(rows.map((r) => r.sha)).size, files: [...new Set(rows.map(name))].slice(0, 5) };
}

/**
 * Änderungen je Datei in den letzten Tagen – für das Wärmebild der Code-Landkarte. Ohne `of`: der Hauptzweig aller Repos
 * (wie bisher); mit `of.repoId`: der Hauptzweig dieses Repos; mit `of.branch`: ein Branch dieses Repos.
 */
export function heatOf(teamId: string, days = 30, of?: { repoId: number; branch?: string }): Map<string, number> {
  const out = new Map<string, number>();
  const since = Date.now() - days * 86_400_000;
  const rows = of?.branch
    ? all<{ path: string; n: number }>('SELECT path, COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND repo_id = ? AND branch = ? GROUP BY path', teamId, since, of.repoId, of.branch)
    : of
      ? all<{ path: string; n: number }>('SELECT path, COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND repo_id = ? AND branch IS NULL GROUP BY path', teamId, since, of.repoId)
      : all<{ path: string; n: number }>('SELECT path, COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND branch IS NULL GROUP BY path', teamId, since);
  for (const r of rows) out.set(r.path, r.n);
  return out;
}

/** Wird nach jedem Push auf den Hauptzweig gerufen (die Code-Landkarte hängt sich hier ein und liest neu ein). */
// Bewusst `var` ohne Startwert: codemap.ts hängt sich ein, während dieses Modul noch lädt (die Module brauchen einander).
// eslint-disable-next-line no-var
var mainPushHook: ((teamId: string, repoId: number) => void) | undefined;
export function onMainPush(fn: (teamId: string, repoId: number) => void): void {
  mainPushHook = fn;
}

// ───────── Branches und Aufgaben ─────────

export { branchNameFor, taskNumberOf };

interface BranchRow {
  team_id: string; repo_id: number; name: string; sha: string | null; ahead: number | null; behind: number | null; compared_sha: string | null;
  pr_number: number | null; pr_state: string | null; pr_title: string | null; pr_url: string | null; checks: string | null; task_id: string | null;
  created_at: number; updated_at: number; merged_at: number | null; deleted_at: number | null;
}
const branchOf = (teamId: string, repoId: number, name: string) => get<BranchRow>('SELECT * FROM github_branches WHERE team_id = ? AND repo_id = ? AND name = ?', teamId, repoId, name);

/** Ein Branch, den Incuzio kennt und den es auf GitHub noch gibt – mit seinem letzten Stand (sha kann fehlen: angelegt, aber noch kein Push). */
export function knownBranch(teamId: string, repoId: number, name: string): { sha: string | null } | undefined {
  const b = branchOf(teamId, repoId, name);
  return b && !b.deleted_at ? { sha: b.sha || null } : undefined;
}

/** Namen der Branches eines Repos (ohne gelöschte und ohne den Hauptzweig), zuletzt bearbeitete zuerst. */
export function branchNames(teamId: string, repo: RepoRow, max = 30): string[] {
  return all<{ name: string }>('SELECT name FROM github_branches WHERE team_id = ? AND repo_id = ? AND deleted_at IS NULL AND name != ? ORDER BY updated_at DESC LIMIT ?', teamId, repo.repo_id, repo.default_branch, max).map((b) => b.name);
}

const branchSync = new Map<string, number>();
const SYNC_MAX = 100;

/**
 * Gleicht die Branches eines Repos mit GitHub ab. Danach kennt Incuzio auch Branches, die es schon vor dem Verbinden gab
 * oder deren Meldung verloren ging – sonst stünden sie nie in der Liste. Aufgaben verschiebt das nicht (das tun nur echte
 * Meldungen von GitHub). Höchstens einmal pro Minute je Repo, außer mit `force`. Gibt zurück, ob sich etwas geändert hat.
 */
export async function syncBranches(teamId: string, repo: RepoRow, force = false): Promise<boolean> {
  const inst = installOf(teamId);
  if (!inst) return false;
  const key = `${teamId}:${repo.repo_id}`;
  if (!force && (branchSync.get(key) ?? 0) > Date.now() - 60_000) return false;
  branchSync.set(key, Date.now());
  if (branchSync.size > 500) branchSync.delete(branchSync.keys().next().value!);
  const instId = instIdOf(teamId, repo);
  const list: { name: string; sha: string }[] = [];
  let complete = false;
  for (let page = 1; page <= 3; page++) {
    const j = await gh<{ name?: unknown; commit?: { sha?: unknown } }[]>(instId, `/repos/${repo.full_name}/branches?per_page=100&page=${page}`);
    if (!Array.isArray(j)) break;
    for (const b of j) if (typeof b?.name === 'string' && b.name) list.push({ name: b.name.slice(0, 250), sha: typeof b.commit?.sha === 'string' ? b.commit.sha : '' });
    if (j.length < 100) { complete = true; break; }
  }
  if (!list.length) return false;
  let changed = false;
  // Neu, wiederhergestellt oder mit anderem Stand als bekannt. Sehr viele auf einmal: der Rest folgt beim nächsten Abgleich.
  const todo = list.filter((b) => {
    if (b.name === repo.default_branch) return false;
    const old = branchOf(teamId, repo.repo_id, b.name);
    return !old || !!old.deleted_at || (old.sha ?? '') !== b.sha;
  }).slice(0, SYNC_MAX);
  for (let i = 0; i < todo.length; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(async (b) => {
      // Wann zuletzt daran gearbeitet wurde, weiß nur der Commit
      let at = 0;
      if (b.sha) {
        try {
          const c = await gh<{ commit?: { committer?: { date?: string }; author?: { date?: string } } }>(instId, `/repos/${repo.full_name}/commits/${b.sha}`);
          at = Date.parse(c.commit?.committer?.date ?? c.commit?.author?.date ?? '') || 0;
        } catch { /* dann gilt „jetzt“ */ }
      }
      upsertBranch(teamId, repo.repo_id, b.name, { sha: b.sha || undefined, deleted_at: null }, at || Date.now());
      changed = true;
    }));
  }
  // Was Incuzio noch führt, GitHub aber nicht mehr nennt, ist gelöscht. Branches mit Pull Request bleiben: Sie können aus einem Fork stammen.
  if (complete) {
    const names = new Set(list.map((b) => b.name));
    for (const old of all<BranchRow>('SELECT * FROM github_branches WHERE team_id = ? AND repo_id = ? AND deleted_at IS NULL AND pr_number IS NULL', teamId, repo.repo_id)) {
      if (names.has(old.name)) continue;
      upsertBranch(teamId, repo.repo_id, old.name, { deleted_at: Date.now() });
      changed = true;
    }
  }
  return changed;
}

/**
 * Die Repos eines Teams abgleichen; Fehler bei einem Repo halten die anderen nicht auf. Je Aufruf höchstens
 * GITHUB_SYNC_REPOS (Vorgabe 4) Repos, deren letzter Abgleich mindestens eine Minute her ist – die am längsten nicht
 * abgeglichenen zuerst. So kostet ein Projekt mit vielen Repos nicht viele GitHub-Anfragen auf einmal.
 */
export async function syncAllBranches(teamId: string): Promise<boolean> {
  let changed = false;
  const max = Math.max(1, Number(process.env.GITHUB_SYNC_REPOS) || 4);
  const last = (r: RepoRow) => branchSync.get(`${teamId}:${r.repo_id}`) ?? 0;
  const due = reposOf(teamId).filter((r) => last(r) <= Date.now() - 60_000).sort((a, b) => last(a) - last(b)).slice(0, max);
  for (const repo of due) {
    try {
      if (await syncBranches(teamId, repo)) changed = true;
    } catch (err) {
      console.error('[github] Branches', repo.full_name, (err as Error).message);
    }
  }
  return changed;
}

/** Legt einen Branch an oder aktualisiert ihn. Verknüpft ihn über die Nummer im Namen mit einer Aufgabe. Gibt zurück, ob er neu ist. */
function upsertBranch(teamId: string, repoId: number, name: string, patch: Partial<BranchRow>, at = Date.now()): { row: BranchRow; isNew: boolean } {
  const old = branchOf(teamId, repoId, name);
  if (!old) {
    const num = taskNumberOf(name);
    const task = num ? get<{ id: string }>('SELECT id FROM tasks WHERE team_id = ? AND num = ?', teamId, num) : undefined;
    run('INSERT INTO github_branches (team_id, repo_id, name, task_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', teamId, repoId, name, task?.id ?? null, at, at);
  }
  const sets = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (sets.length) {
    run(`UPDATE github_branches SET ${sets.map(([k]) => `${k} = ?`).join(', ')}, updated_at = ? WHERE team_id = ? AND repo_id = ? AND name = ?`,
      ...sets.map(([, v]) => v as string | number | null), at, teamId, repoId, name);
  }
  return { row: branchOf(teamId, repoId, name)!, isNew: !old };
}

const MAY_MOVE: Record<string, string[]> = { doing: ['backlog', 'todo'], review: ['backlog', 'todo', 'doing'], done: ['backlog', 'todo', 'doing', 'review'] };

/**
 * Der Status der verknüpften Aufgabe wandert mit dem Branch: angelegt → In Arbeit, Pull Request offen → Review,
 * gemerged → Fertig. Nie rückwärts. Steht im Protokoll der KI-Änderungen und lässt sich dort zurücknehmen.
 */
function moveTask(teamId: string, branch: BranchRow, to: 'doing' | 'review' | 'done', why: I18nText, repoIds: number[] = []) {
  const inst = installOf(teamId);
  if (!inst?.auto_status || !branch.task_id) return;
  const t = get<any>('SELECT * FROM tasks WHERE id = ? AND team_id = ?', branch.task_id, teamId);
  if (!t || !MAY_MOVE[to].includes(t.status)) return;
  const now = Date.now();
  const position = (get<{ p: number | null }>('SELECT MAX(position) AS p FROM tasks WHERE team_id = ? AND status = ?', teamId, to)!.p ?? 0) + 1;
  run('UPDATE tasks SET status = ?, position = ?, updated_at = ? WHERE id = ?', to, position, now, t.id);
  trackStatus(teamId, t.id, t.status, to, { userId: null, actor: 'GitHub' }, now);
  recordTaskChange({ teamId, userId: null, actor: 'GitHub', tool: `Branch ${branch.name}` }, t.id, t);
  logActivity({
    teamId, category: 'tasks', kind: to === 'done' ? 'task.done' : 'task.status', actor: 'GitHub',
    i18n: t18('server-content:activity.taskMovedBecause', { title: t.title, status: t18(`server-content:activity.status.${to}`), reason: why }), meta: { taskId: t.id, ...repoMeta(repoIds) }, path: `/t/${teamId}/tasks`, color: to === 'done' ? COLORS.ok : COLORS.info,
  });
  notifyTeam(teamId, 'tasks');
}

/** Offene Branches derselben Aufgabe in ANDEREN Repos des Projekts (noch kein PR oder PR offen). */
function openElsewhere(teamId: string, b: BranchRow): (BranchRow & { alias: string })[] {
  if (!b.task_id) return [];
  const repos = new Map(reposOf(teamId).map((r) => [r.repo_id, r]));
  return all<BranchRow>(`SELECT * FROM github_branches WHERE team_id = ? AND task_id = ? AND repo_id != ? AND deleted_at IS NULL
      AND (pr_state IS NULL OR pr_state = 'open') ORDER BY updated_at DESC`, teamId, b.task_id, b.repo_id)
    .filter((x) => repos.has(x.repo_id) && x.name !== repos.get(x.repo_id)!.default_branch)
    .map((x) => ({ ...x, alias: repos.get(x.repo_id)!.alias }));
}

/**
 * Nach einem Merge: Fertig – außer in einem anderen Repo hängt noch ein offener Branch derselben Aufgabe. Dann Review; steht
 * die Aufgabe schon dort, sagt das Protokoll, warum sie bleibt (welche Branches noch offen sind).
 */
function settleTask(teamId: string, row: BranchRow, number: string) {
  const open = openElsewhere(teamId, row);
  if (!open.length) return moveTask(teamId, row, 'done', t18('server-content:activity.reason.prMerged', { number }));
  const why = t18('server-content:activity.reason.prMergedOthersOpen', { number, open: open.map((x) => `${x.alias}: ${x.name}`).join(', ') });
  // Der Satz nennt die anderen Repos beim Kurznamen – für den Filter in KI-Antworten (aiActivityFilter)
  const named = [...new Set(open.map((x) => x.repo_id))];
  const status = row.task_id ? get<{ status: string }>('SELECT status FROM tasks WHERE id = ? AND team_id = ?', row.task_id, teamId)?.status : undefined;
  if (status === 'review') keptTask(teamId, row, 'review', why, named);
  else moveTask(teamId, row, 'review', why, named);
}

/** Die Aufgabe bleibt, wo sie ist – mit Grund im Protokoll (nur bei automatischem Status, wie moveTask). */
function keptTask(teamId: string, branch: BranchRow, status: 'review', why: I18nText, repoIds: number[] = []) {
  if (!installOf(teamId)?.auto_status || !branch.task_id) return;
  const t = get<{ id: string; title: string; status: string }>('SELECT id, title, status FROM tasks WHERE id = ? AND team_id = ?', branch.task_id, teamId);
  if (!t || t.status !== status) return;
  logActivity({
    teamId, category: 'tasks', kind: 'task.status', actor: 'GitHub',
    i18n: t18('server-content:activity.taskKeptBecause', { title: t.title, status: t18(`server-content:activity.status.${status}`), reason: why }), meta: { taskId: t.id, ...repoMeta(repoIds) }, path: `/t/${teamId}/tasks`, color: COLORS.info,
  });
}

/**
 * Nach Löschen eines Branches oder Schließen eines Pull Requests ohne Merge: Hängen Branches derselben Aufgabe in mindestens
 * zwei Repos, ist einer gemerged und keiner mehr offen → Fertig. Mit einem Repo ändert sich nichts (wie bisher).
 */
function recheckTask(teamId: string, taskId: string | null) {
  if (!taskId) return;
  const active = new Set(reposOf(teamId).map((r) => r.repo_id));
  const rows = all<BranchRow>('SELECT * FROM github_branches WHERE team_id = ? AND task_id = ?', teamId, taskId).filter((x) => active.has(x.repo_id));
  if (new Set(rows.map((x) => x.repo_id)).size < 2) return;
  const merged = rows.filter((x) => x.pr_state === 'merged').sort((a, b) => (b.merged_at ?? 0) - (a.merged_at ?? 0));
  const open = rows.some((x) => !x.deleted_at && (x.pr_state == null || x.pr_state === 'open'));
  if (merged.length && !open) moveTask(teamId, merged[0], 'done', t18('server-content:activity.reason.prMerged', { number: String(merged[0].pr_number ?? '') }));
}

/** Vergleicht Branches mit dem Hauptzweig (wie viele Commits vor/hinter), höchstens ein paar pro Aufruf. */
async function compareBranches(teamId: string, max = 8): Promise<void> {
  const inst = installOf(teamId);
  if (!inst) return;
  // Nur Repos im Projekt – Branches abgewählter oder nicht mehr freigegebener Repos nähmen sonst die Plätze weg
  const repos = new Map(reposOf(teamId).map((r) => [r.repo_id, r]));
  const todo = all<BranchRow>(`SELECT * FROM github_branches WHERE team_id = ? AND repo_id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL AND sha IS NOT NULL
      AND (compared_sha IS NULL OR compared_sha != sha) ORDER BY updated_at DESC LIMIT ?`, teamId, JSON.stringify([...repos.keys()]), max);
  for (const b of todo) {
    const repo = repos.get(b.repo_id);
    if (!repo || b.name === repo.default_branch) continue;
    try {
      const j = await gh<{ ahead_by: number; behind_by: number }>(instIdOf(teamId, repo), `/repos/${repo.full_name}/compare/${encodeURIComponent(repo.default_branch)}...${encodeURIComponent(b.name)}`);
      run('UPDATE github_branches SET ahead = ?, behind = ?, compared_sha = ? WHERE team_id = ? AND repo_id = ? AND name = ?', j.ahead_by, j.behind_by, b.sha, teamId, b.repo_id, b.name);
    } catch {
      run('UPDATE github_branches SET compared_sha = ? WHERE team_id = ? AND repo_id = ? AND name = ?', b.sha, teamId, b.repo_id, b.name);
    }
  }
}

/** Dateien, die ein Branch gegenüber dem Hauptzweig ändert („Was berührt dieser Branch?“). */
export async function branchFiles(teamId: string, repoId: number, name: string): Promise<string[]> {
  const inst = installOf(teamId);
  const repo = repoOf(teamId, repoId);
  if (!inst || !repo) throw new GitHubError(404, 'server-errors:github.branchNotFound');
  const j = await gh<{ files?: { filename: string }[] }>(instIdOf(teamId, repo), `/repos/${repo.full_name}/compare/${encodeURIComponent(repo.default_branch)}...${encodeURIComponent(name)}`);
  return (j.files ?? []).map((f) => f.filename).filter((p) => !hiddenPath(p));
}

/** Die Branches der Repos im Projekt (je Repo höchstens 100, mit einem Repo 200 wie bisher), offene vor gelöschten, zuletzt bearbeitete zuerst. */
export function branchesOut(teamId: string): GithubBranch[] {
  const repos = new Map(reposOf(teamId).map((r) => [r.repo_id, r]));
  const per = repos.size > 1 ? 100 : 200;
  return [...repos.values()]
    .flatMap((r) => all<BranchRow>('SELECT * FROM github_branches WHERE team_id = ? AND repo_id = ? AND name != ? ORDER BY deleted_at IS NOT NULL, updated_at DESC LIMIT ?', teamId, r.repo_id, r.default_branch, per))
    .sort((a, b) => Number(!!a.deleted_at) - Number(!!b.deleted_at) || b.updated_at - a.updated_at)
    .map((b) => {
      const repo = repos.get(b.repo_id)!;
      const t = b.task_id ? get<any>('SELECT id, num, title, status FROM tasks WHERE id = ?', b.task_id) : undefined;
      return {
        repoId: b.repo_id, repo: repo.full_name, name: b.name, sha: b.sha, ahead: b.ahead, behind: b.behind,
        pr: b.pr_number ? { number: b.pr_number, state: (b.pr_state ?? 'open') as 'open', title: b.pr_title ?? '', url: b.pr_url ?? '' } : null,
        checks: (b.checks as GithubBranch['checks']) ?? null,
        task: t ? { id: t.id, num: t.num ?? null, title: t.title, status: t.status } : null,
        url: `${repoUrl(repo)}/tree/${b.name.split('/').map(encodeURIComponent).join('/')}`,
        createdAt: b.created_at, updatedAt: b.updated_at, mergedAt: b.merged_at, deleted: !!b.deleted_at,
      };
    });
}

// ───────── Meldungen von GitHub (Webhook) ─────────

/** Stimmt die Unterschrift der Meldung? (HMAC-SHA256 über den Rohtext mit dem Webhook-Geheimnis) */
export function signatureOk(raw: Buffer, header: unknown, secret: string): boolean {
  if (typeof header !== 'string' || !secret) return false;
  const want = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  return header.length === want.length && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(want));
}

/** Verarbeitet eine Meldung für ein Team. Exportiert für Tests. */
export function handleEvent(teamId: string, event: string, p: any): void {
  const repoId = Number(p.repository?.id) || 0;
  const repo = repoId ? repoOf(teamId, repoId) : undefined;
  const branchOfRef = (ref: unknown) => (typeof ref === 'string' && ref.startsWith('refs/heads/') ? ref.slice(11) : null);

  if (event === 'installation' && p.action === 'deleted') {
    // Die App wurde auf GitHub von einem Konto entfernt: nur dieses Konto fällt weg – war es das letzte, ist das Team getrennt
    const out = dropInstallation(teamId, Number(p.installation?.id) || 0);
    if (!out) return;
    logActivity({
      teamId, category: 'members', kind: out.disconnected ? 'github.removed' : 'github.accountRemoved', actor: 'GitHub',
      i18n: out.disconnected ? t18('server-content:activity.githubAppRemoved') : t18('server-content:activity.githubAccountAppRemoved', { account: out.account }),
      path: `/t/${teamId}/integrations`, color: COLORS.danger,
    });
    notifyTeam(teamId, 'code');
    return;
  }
  if (event === 'installation_repositories' || (event === 'installation' && p.action !== 'deleted')) {
    void refreshRepos(teamId).then(() => ensureTrees(teamId)).then(() => notifyTeam(teamId, 'code')).catch((err) => console.error('[github]', err.message));
    return;
  }
  if (!repo) return;

  if (event === 'push') {
    const name = branchOfRef(p.ref);
    if (!name) return;
    const at = Date.parse(p.head_commit?.timestamp ?? '') || Date.now();
    // Geänderte Dateien merken: am Hauptzweig (branch leer) für „Code geändert“ und das Wärmebild, an Branches für deren Wärmebild
    const changed = (branch: string | null) => {
      for (const c of Array.isArray(p.commits) ? p.commits.slice(0, 200) : []) {
        const when = Date.parse(c.timestamp ?? '') || at;
        for (const path of new Set<string>([...(c.added ?? []), ...(c.modified ?? []), ...(c.removed ?? [])])) {
          if (typeof path === 'string' && !hiddenPath(path)) run('INSERT INTO github_file_changes (team_id, repo_id, path, sha, at, branch) VALUES (?, ?, ?, ?, ?, ?)', teamId, repoId, path.slice(0, 400), String(c.id ?? p.after).slice(0, 64), when, branch);
        }
      }
    };
    // Der Hauptzweig wurde auf GitHub umgestellt. Dafür bekommt die App keine eigene Meldung, aber jeder Push nennt ihn.
    const mainNow = typeof p.repository?.default_branch === 'string' ? p.repository.default_branch.trim() : '';
    if (mainNow && mainNow !== repo.default_branch) {
      run('UPDATE github_repos SET default_branch = ?, tree_at = 0 WHERE team_id = ? AND repo_id = ?', mainNow, teamId, repoId);
      repo.default_branch = mainNow;
      // Ging dieser Push woandershin, holt die Dateiliste den Stand des neuen Hauptzweigs; die Landkarte zieht nach
      if (name !== mainNow) void ensureTrees(teamId, false, repoId).then(() => notifyTeam(teamId, 'code')).catch(() => {});
    }
    if (p.deleted) {
      const { row } = upsertBranch(teamId, repoId, name, { deleted_at: Date.now() });
      recheckTask(teamId, row.task_id);
    } else if (name === repo.default_branch) {
      // Hauptzweig: neuer Stand, Dateiliste gilt als alt, geänderte Dateien merken
      run('UPDATE github_repos SET head_sha = ?, tree_at = 0 WHERE team_id = ? AND repo_id = ?', String(p.after ?? ''), teamId, repoId);
      changed(null);
      // Nur das gepushte Repo neu listen – die anderen Repos des Projekts haben sich nicht geändert
      void ensureTrees(teamId, false, repoId).then(() => notifyTeam(teamId, 'code')).catch(() => {});
      mainPushHook?.(teamId, repoId);
    } else {
      const { row, isNew } = upsertBranch(teamId, repoId, name, { sha: String(p.after ?? ''), deleted_at: null });
      changed(name);
      if (isNew || p.created) moveTask(teamId, row, 'doing', t18('server-content:activity.reason.branchCreated', { name }));
    }
    notifyTeam(teamId, 'code');
    return;
  }
  if (event === 'create' && p.ref_type === 'branch' && typeof p.ref === 'string') {
    const { row } = upsertBranch(teamId, repoId, p.ref, { deleted_at: null });
    moveTask(teamId, row, 'doing', t18('server-content:activity.reason.branchCreated', { name: String(p.ref) }));
    notifyTeam(teamId, 'code');
    return;
  }
  if (event === 'delete' && p.ref_type === 'branch' && typeof p.ref === 'string') {
    if (branchOf(teamId, repoId, p.ref)) recheckTask(teamId, upsertBranch(teamId, repoId, p.ref, { deleted_at: Date.now() }).row.task_id);
    notifyTeam(teamId, 'code');
    return;
  }
  if (event === 'pull_request' && p.pull_request?.head?.ref) {
    const pr = p.pull_request;
    const merged = !!pr.merged;
    const state = merged ? 'merged' : pr.state === 'closed' ? 'closed' : 'open';
    const { row } = upsertBranch(teamId, repoId, String(pr.head.ref), {
      sha: String(pr.head.sha ?? '') || undefined, pr_number: Number(pr.number), pr_state: state, pr_title: String(pr.title ?? '').slice(0, 200), pr_url: String(pr.html_url ?? ''),
      ...(merged ? { merged_at: Date.parse(pr.merged_at ?? '') || Date.now() } : {}),
    });
    // Gemerged: fertig – außer derselbe Auftrag hat in einem anderen Repo noch einen offenen Branch
    if (merged) settleTask(teamId, row, String(pr.number));
    else if (state === 'closed') recheckTask(teamId, row.task_id);
    else if (state === 'open' && !pr.draft && ['opened', 'reopened', 'ready_for_review'].includes(p.action)) moveTask(teamId, row, 'review', t18('server-content:activity.reason.prOpen', { number: String(pr.number) }));
    notifyTeam(teamId, 'code');
    return;
  }
  if (event === 'check_suite' && p.check_suite?.head_branch) {
    const s = p.check_suite;
    const checks = s.status !== 'completed' ? 'pending' : ['success', 'neutral', 'skipped'].includes(s.conclusion) ? 'success' : 'failure';
    if (branchOf(teamId, repoId, s.head_branch)) upsertBranch(teamId, repoId, s.head_branch, { checks });
    notifyTeam(teamId, 'code');
    return;
  }
  if (event === 'release' && p.action === 'published' && p.release) {
    // Releases erscheinen als Meilenstein im Zeitstrahl (einmal je Titel und Tag). Ab zwei Repos steht das Repo im Titel –
    // „v1.0“ in web und api sind zwei Releases. Schon eingetragen ist es auch, wenn ein Eintrag des Tages die Adresse nennt.
    const date = new Date(Date.parse(p.release.published_at ?? '') || Date.now()).toISOString().slice(0, 10);
    const many = reposOf(teamId).length > 1;
    const title = ['Release', String(p.release.name || p.release.tag_name || '').slice(0, 100).trim(), many ? `(${repo.alias})` : ''].filter(Boolean).join(' ');
    const url = String(p.release.html_url ?? '');
    if (!listEvents(teamId, date, date).some((e) => e.title === title || (!!url && (e.description ?? '').includes(url)))) {
      insertEvent(teamId, { title, description: `${repo.full_name} · ${url}`.slice(0, 2000), date, endDate: null, kind: 'milestone', color: 'green' }, null);
      logActivity({ teamId, category: 'tasks', kind: 'event.created', actor: 'GitHub', i18n: t18('server-content:activity.milestoneCreated', { title }), meta: repoMeta(many ? [repo.repo_id] : []), path: `/t/${teamId}/tasks`, color: COLORS.ok });
      notifyTeam(teamId, 'tasks');
    }
  }
}

function disconnect(teamId: string) {
  tx(() => {
    run('DELETE FROM github_installs WHERE team_id = ?', teamId);
    run('DELETE FROM github_team_installs WHERE team_id = ?', teamId);
    run('DELETE FROM github_repos WHERE team_id = ?', teamId);
    run('DELETE FROM github_branches WHERE team_id = ?', teamId);
    run('DELETE FROM github_file_changes WHERE team_id = ?', teamId);
  });
  treeMemo.delete(teamId);
  run('DELETE FROM github_codemap WHERE team_id = ?', teamId);
  run('DELETE FROM github_codemap_branches WHERE team_id = ?', teamId);
}

/**
 * Ein GitHub-Konto (eine Installation) verlässt das Team – ohne ID: die Haupt-Installation.
 * - Weiteres Konto: dessen Repos fallen weg wie beim Entfernen aus der Freigabe (nur die Zeilen in github_repos; Branches,
 *   Änderungsspur und Landkarten bleiben liegen und werden beim Lesen übergangen), die Zeile in github_team_installs geht.
 * - Haupt-Installation mit weiteren Konten: Das zuerst verbundene weitere Konto wird Haupt-Konto (die Team-Schalter bleiben),
 *   die Repos der bisherigen Haupt-Installation fallen weg.
 * - Letzte Installation: trennen wie bisher.
 * Gibt das Konto zurück und ob das Team jetzt getrennt ist – oder null, wenn die Installation nicht zum Team gehört.
 */
export function dropInstallation(teamId: string, installationId: number): { account: string; disconnected: boolean } | null {
  const main = installOf(teamId);
  if (!main) return null;
  const extras = extraInstallsOf(teamId).filter((x) => x.installation_id !== main.installation_id);
  const ownerOf = (r: RepoRow) => (r.installation_id && r.installation_id !== main.installation_id ? r.installation_id : null);
  if (installationId && installationId !== main.installation_id) {
    const x = extras.find((e) => e.installation_id === installationId);
    if (!x) return null;
    tx(() => {
      const gone = allReposOf(teamId).filter((r) => ownerOf(r) === installationId).map((r) => r.repo_id);
      for (const id of gone) purgeRepo(teamId, id, true);
      run('DELETE FROM github_team_installs WHERE team_id = ? AND installation_id = ?', teamId, installationId);
      fixPrimary(teamId, gone);
    });
    treeMemo.delete(teamId);
    return { account: x.account, disconnected: false };
  }
  const next = extras[0];
  if (!next) {
    disconnect(teamId);
    return { account: main.account, disconnected: true };
  }
  tx(() => {
    const gone = allReposOf(teamId).filter((r) => ownerOf(r) === null).map((r) => r.repo_id);
    for (const id of gone) purgeRepo(teamId, id, true);
    run('UPDATE github_installs SET installation_id = ?, account = ? WHERE team_id = ?', next.installation_id, next.account, teamId);
    run('UPDATE github_repos SET installation_id = NULL WHERE team_id = ? AND installation_id = ?', teamId, next.installation_id);
    run('DELETE FROM github_team_installs WHERE team_id = ? AND installation_id = ?', teamId, next.installation_id);
    fixPrimary(teamId, gone);
  });
  treeMemo.delete(teamId);
  return { account: main.account, disconnected: false };
}

// ───────── Öffentliche Adressen: Webhook und Rücksprung nach dem Installieren ─────────

export const github = express.Router();

github.post('/webhook', express.raw({ type: '*/*', limit: '5mb' }), (req: Request, res: Response) => {
  const cfg = githubConfig();
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!cfg.secret || !signatureOk(raw, req.headers['x-hub-signature-256'], cfg.secret)) {
    res.status(401).json({ error: tr(req.lang, 'server-errors:github.badSignature') });
    return;
  }
  let p: any;
  try {
    p = JSON.parse(raw.toString('utf8'));
  } catch {
    res.status(400).json({ error: tr(req.lang, 'server-errors:github.invalidJson') });
    return;
  }
  const event = String(req.headers['x-github-event'] ?? '');
  const installationId = Number(p.installation?.id) || 0;
  // Haupt-Installation eines Teams oder ein weiteres GitHub-Konto – jedes Team einmal
  const teams = installationId
    ? all<{ team_id: string }>('SELECT team_id FROM github_installs WHERE installation_id = ? UNION SELECT team_id FROM github_team_installs WHERE installation_id = ?', installationId, installationId)
    : [];
  for (const t of teams) {
    try {
      handleEvent(t.team_id, event, p);
    } catch (err) {
      console.error('[github] Meldung', event, (err as Error).message);
    }
  }
  res.json({ ok: true, teams: teams.length });
});

/** Fester Text für den Rücksprung: bindet Team, Person und Ablaufzeit an eine Unterschrift. */
function signState(teamId: string, userId: string): string {
  const body = Buffer.from(JSON.stringify({ t: teamId, u: userId, e: Date.now() + 30 * 60_000, n: crypto.randomBytes(8).toString('hex') })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', env('GITHUB_WEBHOOK_SECRET')).update(`state:${body}`).digest('base64url')}`;
}
function readState(state: unknown): { t: string; u: string } | null {
  if (typeof state !== 'string' || !state.includes('.')) return null;
  const [body, sig] = state.split('.');
  const want = crypto.createHmac('sha256', env('GITHUB_WEBHOOK_SECRET')).update(`state:${body}`).digest('base64url');
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const j = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return typeof j.t === 'string' && typeof j.u === 'string' && j.e > Date.now() ? { t: j.t, u: j.u } : null;
  } catch {
    return null;
  }
}

// Nach dem Installieren schickt GitHub die Person hierher zurück – mit einem Code, der beweist, wer sie auf GitHub ist.
// Erst wenn GitHub bestätigt, dass genau diese Person Zugriff auf die Installation hat, wird sie mit dem Team verbunden.
// (Sonst könnte jemand eine fremde Installationsnummer unterschieben und fremden Code lesen.)
github.get('/callback', async (req: Request, res: Response) => {
  const q = req.query as Record<string, unknown>;
  const st = readState(q.state);
  const back = (teamId: string | null, result: string) => res.redirect(302, teamId ? `/t/${teamId}/integrations?github=${encodeURIComponent(result)}` : `/?github=${encodeURIComponent(result)}`);
  try {
    const cfg = githubConfig();
    if (!cfg.ready) return back(st?.t ?? null, 'nicht-eingerichtet');
    if (!st) return back(null, 'abgelaufen');
    const user = userFromCookies(req.headers.cookie);
    if (!user || user.id !== st.u || !['owner', 'admin'].includes(roleIn(st.t, user.id) ?? '')) return back(st.t, 'keine-rechte');
    if (q.setup_action === 'request') return back(st.t, 'angefragt');
    const installationId = Number(q.installation_id) || 0;
    if (!installationId || typeof q.code !== 'string') return back(st.t, 'abgebrochen');
    // Wer ist die Person auf GitHub, und darf sie diese Installation sehen?
    const tokenRes = await ghFetch(`${webUrl()}/login/oauth/access_token`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: env('GITHUB_APP_CLIENT_ID'), client_secret: env('GITHUB_APP_CLIENT_SECRET'), code: q.code }),
    });
    const tj = await tokenRes.json().catch(() => ({})) as { access_token?: string };
    if (!tj.access_token) return back(st.t, 'github-anmeldung');
    let allowed = false;
    for (let page = 1; page <= 3 && !allowed; page++) {
      const ir = await ghFetch(`${apiUrl()}/user/installations?per_page=100&page=${page}`, { headers: { Authorization: `Bearer ${tj.access_token}` } });
      if (!ir.ok) break;
      const ij = await ir.json() as { installations?: { id: number }[] };
      allowed = (ij.installations ?? []).some((i) => Number(i.id) === installationId);
      if ((ij.installations ?? []).length < 100) break;
    }
    if (!allowed) return back(st.t, 'kein-zugriff');
    const ar = await ghFetch(`${apiUrl()}/app/installations/${installationId}`, { headers: { Authorization: `Bearer ${appJwt()}` } });
    if (!ar.ok) return back(st.t, 'kein-zugriff');
    const info = await ar.json() as { account?: { login?: string } };
    const account = String(info.account?.login ?? 'GitHub');
    // Schon mit einem anderen Konto verbunden: Dieses kommt dazu (Repos aus mehreren Konten), statt das erste zu ersetzen
    const main = installOf(st.t);
    const added = !!main && main.installation_id !== installationId;
    const isNew = added && !get('SELECT 1 AS ok FROM github_team_installs WHERE team_id = ? AND installation_id = ?', st.t, installationId);
    if (added) {
      run(
        `INSERT INTO github_team_installs (team_id, installation_id, account, created_by, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (team_id, installation_id) DO UPDATE SET account = excluded.account`,
        st.t, installationId, account, user.id, Date.now(),
      );
    } else {
      run(
        `INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (team_id) DO UPDATE SET installation_id = excluded.installation_id, account = excluded.account`,
        st.t, installationId, account, user.id, Date.now(),
      );
    }
    await refreshRepos(st.t);
    void ensureTrees(st.t).then(() => notifyTeam(st.t, 'code')).catch(() => {});
    if (!added) logActivity({ teamId: st.t, category: 'members', kind: 'github.connected', userId: user.id, actor: user.display_name, lang: req.lang, i18n: t18('server-content:activity.githubConnected', { account }), path: `/t/${st.t}/integrations`, color: COLORS.ok });
    else if (isNew) logActivity({ teamId: st.t, category: 'members', kind: 'github.accountAdded', userId: user.id, actor: user.display_name, lang: req.lang, i18n: t18('server-content:activity.githubAccountAdded', { account }), path: `/t/${st.t}/integrations`, color: COLORS.ok });
    notifyTeam(st.t, 'code');
    back(st.t, added ? 'konto-hinzugefuegt' : 'ok');
  } catch (err) {
    console.error('[github] Rücksprung', (err as Error).message);
    back(st?.t ?? null, 'fehler');
  }
});

// ───────── In der App ─────────

/** Ein Repo, wie die App es bekommt. `inst`: die Installation des Teams (einmal je Antwort gelesen statt je Repo). */
export const repoOut = (r: RepoRow, inst: Install | undefined | null = installOf(r.team_id)): GithubRepo => ({
  id: r.repo_id, fullName: r.full_name, defaultBranch: r.default_branch, private: !!r.private, headSha: r.head_sha,
  files: fileCount(r), url: repoUrl(r),
  alias: r.alias, role: r.role ?? null, about: r.about ?? null, primary: r.primary, active: r.active, aiAccess: !!inst?.ai_access && r.repo_ai,
});

export function githubStatus(teamId: string): GithubStatus {
  const cfg = githubConfig();
  const inst = installOf(teamId);
  const repos = inst ? allReposOf(teamId) : [];
  // Verbundene GitHub-Konten, Haupt-Konto zuerst, je mit der Zahl seiner freigegebenen Repos (auch der nicht im Projekt)
  const extras = inst ? extraInstallsOf(teamId).filter((x) => x.installation_id !== inst.installation_id) : [];
  const instOf = (r: RepoRow) => r.installation_id || inst?.installation_id || 0;
  const accounts = inst
    ? [{ installationId: inst.installation_id, account: inst.account }, ...extras.map((x) => ({ installationId: x.installation_id, account: x.account }))]
      .map((a) => ({ ...a, repos: repos.filter((r) => instOf(r) === a.installationId).length }))
    : [];
  // Mit mehreren Konten steht an jedem Repo, über welches es kommt (mit einem Konto bleibt die Antwort wie bisher)
  const out = (r: RepoRow) => (extras.length ? { ...repoOut(r, inst), installationId: instOf(r) } : repoOut(r, inst));
  return {
    configured: cfg.ready, missing: cfg.missing, invalid: cfg.invalid,
    connected: inst ? { account: inst.account, aiAccess: !!inst.ai_access, autoStatus: !!inst.auto_status, installUrl: `${webUrl()}/apps/${cfg.slug}/installations/new` } : null,
    repos: repos.filter((r) => r.active).map(out),
    otherRepos: repos.filter((r) => !r.active).map(out),
    maxRepos: MAX_REPOS(),
    accounts,
  };
}

/**
 * Einstellungen eines Repos ändern (Admins in der App): Kurzname, Rolle, Beschreibung, KI-Zugriff, gehört zum Projekt,
 * Haupt-Repo. Fehler als HttpError mit Text-Schlüssel. Gibt den neuen Stand zurück.
 */
export function saveRepoSettings(teamId: string, repoId: unknown, body: Record<string, unknown>, who: { userId: string | null; actor: string; lang?: string | null }): GithubStatus {
  if (!installOf(teamId)) fail(400, 'server-errors:github.notConnected');
  const r = anyRepoOf(teamId, repoId);
  if (!r) fail(404, 'server-errors:github.repoNotConnected');
  const repo = r!;
  const sets: [string, string | number | null][] = [];
  let alias: string | undefined;
  if (typeof body.alias === 'string') {
    alias = body.alias.trim().toLowerCase();
    if (!ALIAS_RX.test(alias)) fail(400, 'server-errors:github.aliasInvalid');
    if (alias !== repo.alias) {
      // Vergeben: Kurzname eines anderen Repos (auch eines gerade nicht freigegebenen) oder Name hinter „/“ eines anderen Repos im Projekt
      const hit = allReposOf(teamId).find((x) => x.repo_id !== repo.repo_id && (x.alias === alias || (x.active && slashName(x.full_name) === alias)));
      const gone = !hit && !!get('SELECT 1 AS ok FROM github_repo_settings WHERE team_id = ? AND repo_id != ? AND alias = ?', teamId, repo.repo_id, alias);
      if (hit || gone) fail(400, 'server-errors:github.aliasTaken', { alias, repo: hit?.full_name ?? alias });
      // Früherer Name eines anderen Repos: Alte Verweise „api:…“ meinen noch jenes Repo – der Name bleibt ihm
      const before = formerOwner(teamId, alias!, repo.repo_id);
      if (before) fail(400, 'server-errors:github.aliasFormer', { alias, repo: before });
      sets.push(['alias', alias]);
    }
  }
  if (body.role !== undefined) {
    const role = body.role === null || body.role === '' ? null : body.role;
    if (role !== null && !(REPO_ROLES as readonly unknown[]).includes(role)) fail(400, 'server-errors:github.badRole', { roles: REPO_ROLES.join(', ') });
    sets.push(['role', role as string | null]);
  }
  if (body.about !== undefined) sets.push(['about', oneLine(body.about, 200) || null]);
  if (typeof body.aiAccess === 'boolean') sets.push(['ai_access', body.aiAccess ? 1 : 0]);
  let activate: boolean | undefined;
  if (typeof body.active === 'boolean' && body.active !== repo.active) {
    if (body.active && reposOf(teamId).length >= MAX_REPOS()) fail(400, 'server-errors:github.tooManyRepos', { max: MAX_REPOS() });
    activate = body.active;
    sets.push(['active', body.active ? 1 : 0]);
  }
  const primary = body.primary === true;
  if (primary && !(activate ?? repo.active)) fail(400, 'server-errors:github.primaryInactive');
  tx(() => {
    // Altbestand ohne Einstellungs-Zeile: zuerst mit dem bisherigen (abgeleiteten) Kurznamen anlegen
    run('INSERT OR IGNORE INTO github_repo_settings (team_id, repo_id, alias, active, updated_at) VALUES (?, ?, ?, ?, ?)', teamId, repo.repo_id, repo.alias, repo.active ? 1 : 0, Date.now());
    if (sets.length) run(`UPDATE github_repo_settings SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE team_id = ? AND repo_id = ?`, ...sets.map(([, v]) => v), teamId, repo.repo_id);
    run('UPDATE github_repo_settings SET updated_by = ?, updated_at = ? WHERE team_id = ? AND repo_id = ?', who.userId, Date.now(), teamId, repo.repo_id);
    if (alias && alias !== repo.alias) addFormer(teamId, repo.repo_id, repo.alias);
    if (primary) run('UPDATE github_installs SET primary_repo_id = ? WHERE team_id = ?', repo.repo_id, teamId);
    // Neues Haupt-Repo nur, wenn es noch keins gibt oder dieses abgewählt wird – ein gerade auf GitHub fehlendes bleibt gespeichert
    fixPrimary(teamId, activate === false ? [repo.repo_id] : []);
  });
  treeMemo.delete(teamId);
  if (activate === false) purgeRepo(teamId, repo.repo_id);
  if (activate === true) {
    // Wieder im Projekt: Dateiliste frisch holen (sie kann aus der Zeit davor stammen) und Branches abgleichen – im Hintergrund
    const fresh = repoOf(teamId, repo.repo_id);
    if (fresh) {
      void ensureTrees(teamId, true, repo.repo_id).then(() => notifyTeam(teamId, 'code')).catch(() => {});
      void syncBranches(teamId, fresh, true).then((changed) => { if (changed) notifyTeam(teamId, 'code'); }).catch(() => {});
    }
  }
  logActivity({
    teamId, category: 'members', kind: 'github.repoSettings', userId: who.userId, actor: who.actor, lang: who.lang,
    i18n: t18('server-content:activity.repoSettings', { repo: repo.full_name }), meta: repoMeta([repo.repo_id]), path: `/t/${teamId}/integrations`,
  });
  notifyTeam(teamId, 'code');
  return githubStatus(teamId);
}

/** Dateien und Ordner in den Dateilisten der Repos im Projekt suchen (Teilstring, ohne Groß/Klein) – Haupt-Repo zuerst. */
export function findFiles(teamId: string, q: string, limit = 50): { repoId: number; path: string }[] {
  const needle = q.trim().toLowerCase();
  const t = trees(teamId);
  if (!t || needle.length < 2) return [];
  const max = Math.min(200, Math.max(1, Math.floor(limit) || 50));
  const out: { repoId: number; path: string }[] = [];
  for (const e of t.repos) {
    for (const p of e.set) {
      if (out.length >= max) return out;
      if (p.toLowerCase().includes(needle)) out.push({ repoId: e.repo.repo_id, path: p });
    }
  }
  return out;
}

/** Reicht GitHub-Fehler verständlich an die App weiter (in der Sprache der Anfrage, siehe apiError). */
export function relay(err: unknown): never {
  if (err instanceof GitHubError) fail(err.status === 404 ? 404 : err.status === 400 ? 400 : 502, err.key ?? err.message, err.params);
  throw err;
}

api.get('/teams/:teamId/github', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json(githubStatus(teamId));
});

// Verbinden: Die App schickt die Person zu GitHub; von dort kommt sie über /github/callback zurück
api.post('/teams/:teamId/github/connect', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const cfg = githubConfig();
  if (!cfg.ready) fail(400, 'server-errors:github.notConfigured');
  res.json({ url: `${webUrl()}/apps/${cfg.slug}/installations/new?state=${encodeURIComponent(signState(teamId, me(res).id))}`, callback: `${originOf(req)}/github/callback` });
});

api.patch('/teams/:teamId/github', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  if (!installOf(teamId)) fail(400, 'server-errors:github.notConnected');
  if (typeof req.body?.aiAccess === 'boolean') run('UPDATE github_installs SET ai_access = ? WHERE team_id = ?', req.body.aiAccess ? 1 : 0, teamId);
  if (typeof req.body?.autoStatus === 'boolean') run('UPDATE github_installs SET auto_status = ? WHERE team_id = ?', req.body.autoStatus ? 1 : 0, teamId);
  notifyTeam(teamId, 'code');
  res.json(githubStatus(teamId));
});

// Einstellungen eines Repos: Kurzname, Rolle, Beschreibung, KI-Zugriff, gehört zum Projekt, Haupt-Repo (Admins)
api.patch('/teams/:teamId/github/repos/:repoId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  // Repo-IDs sind Zahlen beliebiger Länge (alte Repos haben weniger als 6 Stellen) – nicht durch param() mit seiner Mindestlänge
  res.json(saveRepoSettings(teamId, String(req.params.repoId ?? '').slice(0, 20), body, { userId: me(res).id, actor: me(res).display_name, lang: req.lang }));
});

// Dateien in allen Repos des Projekts suchen (aus den gespeicherten Dateilisten, ohne GitHub zu fragen)
api.get('/teams/:teamId/github/find', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ hits: findFiles(teamId, str(req.query.q, 200), Number(req.query.limit) || 50) });
});

api.post('/teams/:teamId/github/refresh', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  try {
    await refreshRepos(teamId);
    await ensureTrees(teamId, true);
  } catch (err) {
    relay(err);
  }
  notifyTeam(teamId, 'code');
  res.json(githubStatus(teamId));
});

// Trennen: Incuzio vergisst Verbindung, Dateilisten und Branches. Die App selbst entfernt man auf GitHub.
api.delete('/teams/:teamId/github', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const inst = installOf(teamId);
  disconnect(teamId);
  if (inst) logActivity({ teamId, category: 'members', kind: 'github.disconnected', userId: me(res).id, actor: me(res).display_name, lang: req.lang, i18n: t18('server-content:activity.githubDisconnected', { account: inst.account }), path: `/t/${teamId}/integrations`, color: COLORS.danger });
  notifyTeam(teamId, 'code');
  res.json(githubStatus(teamId));
});

// Ein GitHub-Konto entfernen (Repos aus mehreren Konten): Incuzio vergisst dessen Repos; die App bleibt auf GitHub installiert.
// War es das einzige Konto, ist das Team danach getrennt wie mit DELETE /github.
api.delete('/teams/:teamId/github/installations/:id', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  // Installations-IDs sind Zahlen beliebiger Länge – nicht durch param() mit seiner Mindestlänge
  const id = Number(String(req.params.id ?? '').slice(0, 20)) || 0;
  const out = id > 0 ? dropInstallation(teamId, id) : null;
  if (!out) fail(404, 'server-errors:github.installationNotFound');
  const { account, disconnected } = out!;
  logActivity({
    teamId, category: 'members', kind: disconnected ? 'github.disconnected' : 'github.accountRemoved', userId: me(res).id, actor: me(res).display_name, lang: req.lang,
    i18n: disconnected ? t18('server-content:activity.githubDisconnected', { account }) : t18('server-content:activity.githubAccountRemoved', { account }),
    path: `/t/${teamId}/integrations`, color: COLORS.danger,
  });
  notifyTeam(teamId, 'code');
  res.json(githubStatus(teamId));
});

api.get('/teams/:teamId/github/tree', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const repo = repoOf(teamId, req.query.repo);
  if (!repo) fail(404, 'server-errors:github.repoNotConnected');
  try {
    const t = await treeOf(teamId, repo!, str(req.query.ref, 200) || undefined);
    res.json({ repo: repoOut(repoOf(teamId, repo!.repo_id)!), ref: str(req.query.ref, 200) || repo!.default_branch, files: t.files, truncated: t.truncated });
  } catch (err) {
    relay(err);
  }
});

api.get('/teams/:teamId/github/file', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const repo = repoOf(teamId, req.query.repo);
  if (!repo) fail(404, 'server-errors:github.repoNotConnected');
  const path = str(req.query.path, 400);
  const ref = str(req.query.ref, 200) || repo!.default_branch;
  try {
    const f = await fileOf(teamId, repo!, path, ref);
    res.json({ path, ref, text: f.text, size: f.size, binary: f.binary, truncated: f.truncated, url: `${repoUrl(repo!)}/blob/${ref}/${path.split('/').map(encodeURIComponent).join('/')}` });
  } catch (err) {
    relay(err);
  }
});

api.get('/teams/:teamId/github/branches', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  if (installOf(teamId)) {
    // Erst mit GitHub abgleichen (höchstens einmal pro Minute): So stehen auch Branches da, die es schon vor dem Verbinden gab.
    // Dauert das länger (sehr viele Branches), geht es im Hintergrund weiter und die App holt die Liste danach noch einmal.
    const job = syncAllBranches(teamId);
    const done = await Promise.race([job.then(() => true), new Promise<boolean>((r) => { setTimeout(() => r(false), 2500).unref(); })]);
    if (!done) void job.then((changed) => { if (changed) notifyTeam(teamId, 'code'); });
    await compareBranches(teamId).catch(() => {});
  }
  res.json({ branches: branchesOut(teamId) });
});

// Branch und Aufgabe von Hand verknüpfen (oder die Verknüpfung lösen)
api.post('/teams/:teamId/github/branches/link', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const b = branchOf(teamId, Number(req.body?.repoId) || 0, str(req.body?.name, 250));
  if (!b) fail(404, 'server-errors:github.branchNotFound');
  const taskId = req.body?.taskId ? str(req.body.taskId, 40) : null;
  if (taskId && !get('SELECT 1 AS ok FROM tasks WHERE id = ? AND team_id = ?', taskId, teamId)) fail(404, 'server-errors:task.doesNotExist');
  run('UPDATE github_branches SET task_id = ? WHERE team_id = ? AND repo_id = ? AND name = ?', taskId, teamId, b!.repo_id, b!.name);
  notifyTeam(teamId, 'code');
  res.json({ branches: branchesOut(teamId) });
});

api.get('/teams/:teamId/github/branch-files', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  try {
    res.json({ files: await branchFiles(teamId, Number(req.query.repo) || 0, str(req.query.name, 250)) });
  } catch (err) {
    relay(err);
  }
});

// Code-Verweise prüfen: gibt es diese Pfade (noch)?
api.get('/teams/:teamId/github/check', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const paths = String(req.query.paths ?? '').split(',').map((p) => p.trim()).filter(Boolean).slice(0, 50);
  if (installOf(teamId) && !trees(teamId)) void ensureTrees(teamId).then(() => notifyTeam(teamId, 'code')).catch(() => {});
  res.json({ refs: codeRefs(teamId, paths) });
});

// ───────── Für KIs: Code lesen (pro Team abschaltbar) ─────────

/** Repos, die KIs lesen dürfen – oder ein verständlicher Fehler. hidden = gesperrte Repos im Projekt (nur als Zahl nennen). */
/** meta eines Protokolleintrags, der Repos beim Namen nennt (für aiActivityFilter); ohne Repos leer. */
export const repoMeta = (repoIds: readonly number[]): { repoIds?: number[] } => (repoIds.length ? { repoIds: [...repoIds] } : {});

/**
 * Für Antworten an KIs (get_activity, Briefing „Recently changed“, PROJECT_MAP.md, REST /activity): Einträge des Protokolls,
 * die ein für KIs gesperrtes Repo nennen, fallen weg. Neue Einträge tragen die Repos in meta.repoIds (repoMeta); ältere
 * erkennt der Filter am vollen Namen („owner/repo“, auch frühere) im Satz. Ohne gesperrte Repos lässt er alles durch.
 * Gilt auch für abgewählte Repos mit Sperre – kommen sie zurück, sind sie weiter gesperrt.
 */
export function aiActivityFilter(teamId: string): (a: { text: string; meta: unknown }) => boolean {
  const hidden = installOf(teamId) ? allReposOf(teamId).filter((r) => !r.repo_ai) : [];
  if (!hidden.length) return () => true;
  const ids = new Set(hidden.map((r) => r.repo_id));
  const names = [...new Set(hidden.flatMap((r) => [r.full_name, ...r.former.filter((f) => f.includes('/'))]).map((n) => n.toLowerCase()))];
  return (a) => {
    const m = a.meta && typeof a.meta === 'object' ? (a.meta as Record<string, unknown>) : {};
    if (Array.isArray(m.repoIds) && m.repoIds.some((id) => ids.has(Number(id)))) return false;
    const text = `${a.text}\n${activityTextOf('en', a.text, a.meta)}`.toLowerCase();
    return !names.some((n) => text.includes(n));
  };
}

export function aiRepos(teamId: string): { repos: RepoRow[]; hidden: number } {
  const inst = installOf(teamId);
  if (!inst) throw new GitHubError(400, 'server-errors:githubCode.noRepo');
  if (!inst.ai_access) throw new GitHubError(403, 'server-errors:githubCode.aiOff');
  const all = reposOf(teamId);
  if (!all.length) throw new GitHubError(400, 'server-errors:githubCode.noRepoShared');
  const repos = all.filter((r) => r.repo_ai);
  if (!repos.length) throw new GitHubError(403, 'server-errors:githubCode.aiOffAllRepos');
  return { repos, hidden: all.length - repos.length };
}

/**
 * Welches Repo eine KI meint – Name → Vorsilbe im Pfad → einziges Repo → Branch → Pfad → Haupt-Repo. `path` ist der Pfad
 * ohne Vorsilbe und Zeilenangabe, `also` die übrigen Repos, die ihn auch haben, `explicit`: das Repo wurde genannt.
 * Gesperrte Repos nennt keine Antwort beim Namen – außer die KI hat es selbst genannt (dann repoAiOff).
 */
export function aiTarget(teamId: string, o: { repo?: string; path?: string; ref?: string }): { repo: RepoRow; path: string; also: RepoRow[]; explicit: boolean } {
  const { repos } = aiRepos(teamId);
  const all = reposOf(teamId);
  const names = repos.map((r) => `${r.alias} (${r.full_name})`).join(', ');
  const pick = (name: string) => {
    const h = findRepo(all, name);
    if (h === 'ambiguous') throw new GitHubError(400, 'server-errors:githubCode.repoAmbiguous', { name, repos: names });
    if (!h) throw new GitHubError(404, 'server-errors:githubCode.repoNotConnected', { name, repos: names });
    if (!h.repo_ai) throw new GitHubError(403, 'server-errors:githubCode.repoAiOff', { name: h.alias });
    return h;
  };
  const t = trees(teamId);
  const full = normPath(stripLine(o.path ?? ''));
  const s = o.path ? splitRepoRef(o.path) : { repo: null, path: '' };
  const prefixRepo = s.repo ? findRepo(all, s.repo) : undefined;
  const name = o.repo?.trim();
  if (name) {
    const repo = pick(name);
    return { repo, path: prefixRepo === repo ? normPath(s.path) : full, also: [], explicit: true };
  }
  if (prefixRepo && prefixRepo !== 'ambiguous') return { repo: pick(s.repo!), path: normPath(s.path), also: [], explicit: true };
  // Unbekannte Vorsilbe: wie resolveRefs – gibt es den ganzen Text nirgends als Pfad, gilt der Pfad ohne Vorsilbe
  // (gesucht nur in den Repos, die KIs lesen dürfen – die Antwort soll nichts über gesperrte verraten)
  const path = s.repo && !t?.repos.some((e) => e.repo.repo_ai && (e.set.has(full) || e.dirs.has(full))) ? normPath(s.path) : full;
  if (repos.length === 1) return { repo: repos[0], path, also: [], explicit: false };
  // Ein Branch (nicht der Hauptzweig) grenzt auf die Repos ein, die ihn kennen
  let cands = repos;
  let byBranch = false;
  if (o.ref) {
    const knows = repos.filter((r) => r.default_branch !== o.ref && !!knownBranch(teamId, r.repo_id, o.ref!));
    if (knows.length) { cands = knows; byBranch = true; }
  }
  if (path) {
    const ids = new Set(cands.map((r) => r.repo_id));
    const hits = (t?.repos ?? []).filter((e) => ids.has(e.repo.repo_id) && (e.set.has(path) || e.dirs.has(path))).map((e) => e.repo);
    if (hits.length) return { repo: hits[0], path, also: hits.slice(1), explicit: false }; // Haupt-Repo zuerst (Reihenfolge von reposOf)
  }
  if (byBranch && cands.length > 1) throw new GitHubError(400, 'server-errors:githubCode.branchInSeveral', { branch: o.ref, repos: cands.map((r) => r.alias).join(', ') });
  return { repo: cands[0], path, also: [], explicit: false };
}

/** „web (studio/web, frontend)“ – so nennen die Texte an KIs ein Repo, wenn mehrere im Projekt sind */
const repoLabel = (r: RepoRow) => `${r.alias} (${r.full_name}${r.role ? `, ${roleEn(r.role)}` : ''})`;

/**
 * Dateien auflisten oder suchen (Pfad enthält `search`, liegt unter `dir`). Text in der Sprache `lang`. Mit einem Repo (oder
 * mit `repo`, `ref` oder einer Vorsilbe in `dir`) wie bisher in einem Repo; sonst über alle Repos, die KIs lesen dürfen.
 */
export async function aiListCode(teamId: string, o: { repo?: string; ref?: string; search?: string; dir?: string; limit?: number }, lang = 'en') {
  const { repos, hidden } = aiRepos(teamId);
  const multi = reposOf(teamId).length > 1;
  const q = o.search?.trim().toLowerCase() ?? '';
  const limit = Math.min(500, Math.max(1, o.limit ?? 200));
  const prefix = o.dir ? splitRepoRef(o.dir).repo : null;
  const filter = (files: Files, dir: string) => files.filter(([p]) => (!dir || p === dir || p.startsWith(`${dir}/`)) && (!q || p.toLowerCase().includes(q)));
  const headOf = (label: string, ref: string, hits: number, shown: number, dir: string, truncated: boolean) => tr(lang, 'server-errors:githubCode.listHead', {
    repo: label,
    ref,
    files: tr(lang, 'server-errors:githubCode.fileCount', { count: hits }),
    dir: dir ? tr(lang, 'server-errors:githubCode.listDir', { dir }) : '',
    search: q ? tr(lang, 'server-errors:githubCode.listSearch', { search: o.search }) : '',
    shown: hits > shown ? tr(lang, 'server-errors:githubCode.listShown', { shown }) : '',
    truncated: truncated ? tr(lang, 'server-errors:githubCode.listTruncated') : '',
  });

  // Ein Ziel: ein Repo genannt (auch als Vorsilbe in dir), ein Branch – oder es gibt nur ein Repo für KIs
  if (o.repo?.trim() || o.ref || (prefix && findRepo(reposOf(teamId), prefix)) || repos.length === 1) {
    const tg = aiTarget(teamId, { repo: o.repo, path: o.dir, ref: o.ref });
    const repo = tg.repo;
    const { files, truncated } = await treeOf(teamId, repo, o.ref);
    const dir = o.dir ? tg.path : '';
    const hits = filter(files, dir);
    const shown = hits.slice(0, limit);
    const ref = o.ref || repo.default_branch;
    const head = headOf(repo.full_name, ref, hits.length, shown.length, dir, truncated);
    return {
      text: [head, ...shown.map(([p, size]) => `${p}  (${size} B)`)].join('\n'),
      data: { repo: repo.full_name, ...(multi && { alias: repo.alias }), ref, total: hits.length, files: shown.map(([path, size]) => ({ path, size })) },
    };
  }

  // Über alle Repos: je Repo die Dateiliste (eine fehlende hält die anderen nicht auf), die Grenze gleichmäßig verteilt
  // Eine unbekannte Vorsilbe fällt weg wie in resolveRefs (aiTarget rechnet den Pfad genauso)
  const dir = o.dir ? aiTarget(teamId, { path: o.dir }).path : '';
  const lists = await Promise.all(repos.map(async (repo) => {
    try {
      const t = await treeOf(teamId, repo);
      return { repo, hits: filter(t.files, dir), truncated: t.truncated, error: null as string | null };
    } catch (err) {
      return { repo, hits: [] as Files, truncated: false, error: err instanceof GitHubError ? err.textIn(lang) : (err as Error).message };
    }
  }));
  // Wer weniger Treffer hat, gibt seinen Rest an die anderen ab – je Repo aber mindestens 20 Plätze
  const quota = new Map<number, number>();
  let left = limit;
  const order = [...lists].sort((a, b) => a.hits.length - b.hits.length);
  order.forEach((l, i) => {
    const take = Math.min(l.hits.length, Math.max(20, Math.floor(left / (order.length - i))));
    quota.set(l.repo.repo_id, take);
    left = Math.max(0, left - take);
  });
  const blocks: string[] = [];
  const files: { repo: string; alias: string; path: string; size: number }[] = [];
  for (const l of lists) {
    if (l.error) { blocks.push(`${l.repo.alias}: file list not available (${l.error.replace(/[.\s]+$/, '')})`); continue; }
    const shown = l.hits.slice(0, quota.get(l.repo.repo_id) ?? 0);
    const head = headOf(repoLabel(l.repo), l.repo.default_branch, l.hits.length, shown.length, dir, l.truncated);
    blocks.push([head, ...shown.map(([p, size]) => `${l.repo.alias}:${p}  (${size} B)`)].join('\n'));
    for (const [path, size] of shown) files.push({ repo: l.repo.full_name, alias: l.repo.alias, path, size });
  }
  if (hidden) blocks.push(tr(lang, 'server-errors:githubCode.hiddenForAi', { count: hidden }));
  return {
    text: blocks.join('\n\n'),
    data: {
      repo: null, ref: null, total: lists.reduce((n, l) => n + l.hits.length, 0), files,
      repos: lists.map((l) => ({ repo: l.repo.full_name, alias: l.repo.alias, ref: l.repo.default_branch, total: l.hits.length })),
    },
  };
}

/**
 * Eine Datei lesen, mit Zeilennummern; höchstens 400 Zeilen je Aufruf. Text in der Sprache `lang`. Ohne `repo`: das Repo,
 * das den Pfad hat (haben ihn mehrere, das Haupt-Repo – der Kopf nennt die anderen); `path` darf „api:server/auth.ts“ sein.
 */
export async function aiReadCode(teamId: string, o: { repo?: string; path: string; ref?: string; from?: number; to?: number }, lang = 'en') {
  const tg = aiTarget(teamId, { repo: o.repo, path: o.path, ref: o.ref });
  const repo = tg.repo;
  const path = tg.path;
  const multi = reposOf(teamId).length > 1;
  const f = await fileOf(teamId, repo, path, o.ref);
  const ref = o.ref || repo.default_branch;
  const url = `${repoUrl(repo)}/blob/${ref}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const which = multi ? { repo: repo.full_name, alias: repo.alias } : {};
  if (f.binary) return { text: tr(lang, 'server-errors:githubCode.binary', { path, size: f.size, url }), data: { path, binary: true, size: f.size, url, ...which } };
  const lines = f.text.split('\n');
  const from = Math.max(1, Math.floor(o.from ?? 1));
  const to = Math.min(lines.length, Math.floor(o.to ?? from + 399), from + 399);
  const body = lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(5)}  ${l}`).join('\n');
  const head = tr(lang, 'server-errors:githubCode.readHead', {
    file: `${repo.full_name}/${path}`,
    ref,
    from,
    to,
    total: lines.length,
    truncated: f.truncated ? tr(lang, 'server-errors:githubCode.readTruncated') : '',
    more: to < lines.length ? tr(lang, 'server-errors:githubCode.readMore', { next: to + 1 }) : '',
  });
  const also = tg.also.length ? ` ${tr(lang, 'server-errors:githubCode.alsoIn', { repos: tg.also.map((r) => r.alias).join(', '), example: qualifyRef(tg.also[0].alias, path) })}` : '';
  return { text: `${head}${also}\n${body}`, data: { path, ref, from, to, lines: lines.length, url, text: lines.slice(from - 1, to).join('\n'), ...which } };
}

/**
 * Ein Repo beschreiben (Werkzeug update_repo): Rolle und ein Satz, wofür es da ist. Nur Repos, die KIs lesen dürfen; Kurzname,
 * Haupt-Repo, Auswahl und KI-Zugriff stellen nur Admins in der App ein. Fehler als GitHubError (englisch für die KI).
 */
export function saveRepoDescription(teamId: string, name: string, body: { role?: unknown; about?: unknown }, who: { actor: string; userId?: string | null; lang?: string | null }) {
  const { repo } = aiTarget(teamId, { repo: name });
  if (body.role === undefined && body.about === undefined) throw new GitHubError(400, 'Give role or about (or both).');
  const sets: [string, string | null][] = [];
  if (body.role !== undefined) {
    const role = body.role === null || body.role === '' ? null : body.role;
    if (role !== null && !(REPO_ROLES as readonly unknown[]).includes(role)) throw new GitHubError(400, 'server-errors:github.badRole', { roles: REPO_ROLES.join(', ') });
    sets.push(['role', role as string | null]);
  }
  if (body.about !== undefined) sets.push(['about', oneLine(body.about, 200) || null]);
  tx(() => {
    // Altbestand ohne Einstellungs-Zeile: zuerst mit dem bisherigen (abgeleiteten) Kurznamen anlegen
    run('INSERT OR IGNORE INTO github_repo_settings (team_id, repo_id, alias, active, updated_at) VALUES (?, ?, ?, ?, ?)', teamId, repo.repo_id, repo.alias, repo.active ? 1 : 0, Date.now());
    run(`UPDATE github_repo_settings SET ${sets.map(([k]) => `${k} = ?`).join(', ')}, updated_by = NULL, updated_at = ? WHERE team_id = ? AND repo_id = ?`, ...sets.map(([, v]) => v), Date.now(), teamId, repo.repo_id);
  });
  treeMemo.delete(teamId);
  logActivity({
    teamId, category: 'members', kind: 'github.repoDescribed', userId: who.userId ?? null, actor: who.actor, lang: who.lang,
    i18n: t18('server-content:activity.repoDescribed', { repo: repo.alias }), meta: repoMeta([repo.repo_id]), path: `/t/${teamId}/integrations`,
  });
  notifyTeam(teamId, 'code');
  const fresh = repoOf(teamId, repo.repo_id) ?? repo;
  return {
    text: `Repo ${fresh.alias} (${fresh.full_name}) now: ${fresh.role ? roleEn(fresh.role) : 'no role'} · ${fresh.about ? `“${fresh.about}”` : 'no description'}`,
    data: { repo: fresh.full_name, alias: fresh.alias, role: fresh.role ?? null, about: fresh.about ?? null },
  };
}

// ───────── Beim Start ─────────

/**
 * Repos aus der Zeit vor den Repo-Einstellungen: Kurzname festschreiben (alle bleiben im Projekt – auch über der Grenze).
 * Legt nur fehlende Zeilen an (INSERT OR IGNORE), ändert nichts Bestehendes.
 */
export function backfillRepoSettings(): void {
  const teams = all<{ team_id: string }>(`SELECT DISTINCT r.team_id FROM github_repos r LEFT JOIN github_repo_settings s
    ON s.team_id = r.team_id AND s.repo_id = r.repo_id WHERE s.repo_id IS NULL`);
  for (const { team_id } of teams) {
    tx(() => {
      for (const r of allReposOf(team_id)) {
        if (!r.has_settings) run('INSERT OR IGNORE INTO github_repo_settings (team_id, repo_id, alias, active, updated_at) VALUES (?, ?, ?, 1, ?)', team_id, r.repo_id, r.alias, Date.now());
      }
    });
  }
}
backfillRepoSettings();
