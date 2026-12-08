// Eigener KI-Zugang pro Person. KIs melden sich am MCP-Zugang über OAuth 2.1 an, so wie es die
// MCP-Spezifikation vorsieht – Claude Code, claude.ai und andere Clients können das von sich aus:
//   1. Die KI fragt /mcp ohne Anmeldung an → 401 mit Verweis auf /.well-known/oauth-protected-resource/mcp.
//   2. Sie registriert sich (POST /oauth/register) und schickt ihren Menschen in den Browser (GET /oauth/authorize).
//   3. Incuzio zeigt die Seite /connect/<id>: Team wählen, erlauben. Danach geht es mit einem Code zurück zur KI.
//   4. Die KI tauscht den Code gegen Schlüssel (POST /oauth/token) und arbeitet ab dann mit den Rechten ihres Menschen;
//      in der Aktivität steht „Claude (Anna)“ (aiActorName – in jeder Sprache gleich, weil der Name gespeichert wird).
// Gespeichert werden nur Prüfsummen der Schlüssel. Team-Schlüssel (API-Schlüssel) für Skripte und Bots bleiben, wie sie sind.
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { nanoid } from 'nanoid';
import { all, get, run, tx } from './db.ts';
import { rateLimit } from './auth.ts';
import { act, api, auth, fail, me, originOf, param, requireMember, roleIn, str } from './routes.ts';
import { COLORS, logActivity, t18 } from './activity.ts';
import { langOf, tr } from './i18n.ts';
import type { AiConnectionInfo, OAuthPending } from '../shared/types.ts';

const ACCESS_MS = 60 * 60_000; // 1 Stunde
const REFRESH_MS = 60 * 86_400_000; // 60 Tage ohne Benutzung, dann muss man sich neu anmelden
const CODE_MS = 5 * 60_000;
const PENDING_MS = 15 * 60_000;

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const secret = (prefix: string) => prefix + crypto.randomBytes(32).toString('base64url');
const sameHash = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Adresse des MCP-Zugangs – für diese „Ressource“ gelten die Schlüssel (RFC 8707). */
export const resourceOf = (req: Request) => `${originOf(req)}/mcp`;
const metadataUrl = (req: Request) => `${originOf(req)}/.well-known/oauth-protected-resource/mcp`;

// ───────── Rücksprung-Adressen ─────────

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const BAD_SCHEMES = new Set(['javascript', 'data', 'file', 'vbscript', 'blob', 'about', 'ws', 'wss', 'ftp', 'http', 'https']);

/**
 * Ist das eine zulässige Rücksprung-Adresse? https überall, http nur auf dem eigenen Rechner (localhost), dazu eigene
 * Schemata von Desktop-Apps (z. B. cursor://) – aber nichts, was im Browser Code ausführt.
 */
export function checkRedirect(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.hash) return null;
  if (u.protocol === 'https:') return raw;
  if (u.protocol === 'http:') return LOOPBACK.has(u.hostname) ? raw : null;
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  return /^[a-z][a-z0-9+.-]*$/.test(scheme) && !BAD_SCHEMES.has(scheme) ? raw : null;
}

/** Passt eine Rücksprung-Adresse zu den registrierten? Auf localhost darf der Port wechseln (RFC 8252, 7.3). */
export function redirectMatches(registered: string[], given: string): boolean {
  if (registered.includes(given)) return true;
  let g: URL;
  try {
    g = new URL(given);
  } catch {
    return false;
  }
  if (g.protocol !== 'http:' || !LOOPBACK.has(g.hostname)) return false;
  return registered.some((r) => {
    try {
      const u = new URL(r);
      return u.protocol === 'http:' && u.hostname === g.hostname && u.pathname === g.pathname && u.search === g.search;
    } catch {
      return false;
    }
  });
}

/** Wohin es nach dem Erlauben geht („zurück …“, in der Sprache `lang`) – damit niemand blind einer fremden Seite Zugriff gibt. */
function redirectLabel(uri: string, lang?: string): string {
  try {
    const u = new URL(uri);
    if (u.protocol === 'http:' && LOOPBACK.has(u.hostname)) return tr(lang, 'server-errors:oauth.returnsTo.localhost');
    if (u.protocol === 'https:') return tr(lang, 'server-errors:oauth.returnsTo.web', { host: u.host });
    return tr(lang, 'server-errors:oauth.returnsTo.app', { app: u.protocol.slice(0, -1) });
  } catch {
    return uri;
  }
}

/** PKCE (S256): Passt der Prüfwert der KI zur Herausforderung aus dem ersten Schritt? */
export function pkceOk(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return sameHash(crypto.createHash('sha256').update(verifier).digest('base64url'), challenge);
}

/** Kurzer Name der KI für die Aktivität: „Claude“ statt „Claude Code (incuzio)“. Ohne Namen „AI“/„KI“ je nach `lang`. */
export function labelOf(clientName: string, lang = 'en'): string {
  const n = clientName.trim();
  for (const known of ['Claude', 'Cursor', 'ChatGPT', 'Codex', 'Copilot', 'Gemini', 'Windsurf', 'Cline', 'Zed']) {
    if (n.toLowerCase().includes(known.toLowerCase())) return known;
  }
  return n.slice(0, 24) || tr(lang, 'server-errors:oauth.aiLabel');
}

// ───────── Was nur kurz lebt: offene Anfragen und Codes (im Speicher; nach einem Neustart meldet man sich neu an) ─────────

interface Pending {
  clientId: string; clientName: string; redirectUri: string; state: string | null; challenge: string; resource: string; expires: number;
}
interface Code {
  clientId: string; redirectUri: string; challenge: string; resource: string; userId: string; teamId: string; canDelete: boolean; expires: number;
}
const pending = new Map<string, Pending>();
const codes = new Map<string, Code>();
function sweep() {
  const now = Date.now();
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  for (const [k, v] of codes) if (v.expires < now) codes.delete(k);
}

// ───────── Öffentliche Endpunkte ─────────

/**
 * Name einer verbundenen KI im Protokoll, an Elementen und Markierungen: „Claude (Anna)“. Er wird so gespeichert und muss
 * deshalb in jeder Sprache passen – kein „von“/„by“ darin.
 */
export const aiActorName = (label: string, owner: string) => `${label} (${owner})`;

export const oauth = express.Router();

// Clients im Browser (z. B. der MCP Inspector) dürfen Metadaten, Registrierung und Schlüssel abholen – ohne Cookies
oauth.use(['/.well-known', '/oauth/register', '/oauth/token', '/oauth/revoke'], (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, MCP-Protocol-Version');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const resourceMeta = (req: Request, res: Response) => {
  res.json({
    resource: resourceOf(req),
    authorization_servers: [originOf(req)],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp'],
    resource_name: 'Incuzio',
    resource_documentation: `${originOf(req)}/api`,
  });
};
oauth.get('/.well-known/oauth-protected-resource', resourceMeta);
oauth.get('/.well-known/oauth-protected-resource/mcp', resourceMeta);

oauth.get('/.well-known/oauth-authorization-server', (req, res) => {
  const o = originOf(req);
  res.json({
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/oauth/token`,
    registration_endpoint: `${o}/oauth/register`,
    revocation_endpoint: `${o}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['mcp'],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${o}/api`,
  });
});

const oauthError = (res: Response, status: number, error: string, description: string) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({ error, error_description: description });
};

// Dynamische Registrierung (RFC 7591): Jede KI meldet sich einmal mit Namen und Rücksprung-Adressen an
oauth.post('/oauth/register', express.json({ limit: '32kb' }), (req, res) => {
  if (!rateLimit(`oauth-reg:${req.ip}`, 30, 60 * 60_000)) {
    oauthError(res, 429, 'too_many_requests', tr(req.lang, 'server-errors:oauth.tooManyRegistrations'));
    return;
  }
  const b = req.body ?? {};
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || uris.length > 10) {
    oauthError(res, 400, 'invalid_redirect_uri', tr(req.lang, 'server-errors:oauth.redirectUrisMissing'));
    return;
  }
  const checked = uris.map(checkRedirect);
  if (checked.some((u: string | null) => !u)) {
    oauthError(res, 400, 'invalid_redirect_uri', tr(req.lang, 'server-errors:oauth.redirectUrisInsecure'));
    return;
  }
  const method = ['client_secret_post', 'client_secret_basic'].includes(b.token_endpoint_auth_method) ? b.token_endpoint_auth_method : 'none';
  const id = 'qbc_' + nanoid(20);
  const clientSecret = method === 'none' ? null : secret('qbs_');
  const name = str(b.client_name, 80) || tr(req.lang, 'server-errors:oauth.defaultClientName');
  const now = Date.now();
  // Registrierungen, aus denen nie eine Verbindung wurde, nach 30 Tagen aufräumen
  run('DELETE FROM oauth_clients WHERE created_at < ? AND id NOT IN (SELECT client_id FROM ai_connections)', now - 30 * 86_400_000);
  run(
    'INSERT INTO oauth_clients (id, name, redirect_uris, secret_hash, auth_method, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, name, JSON.stringify(checked), clientSecret ? sha(clientSecret) : null, method, now,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({
    client_id: id,
    ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(now / 1000),
    client_name: name,
    redirect_uris: checked,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: method,
    scope: 'mcp',
  });
});

interface ClientRow { id: string; name: string; redirect_uris: string; secret_hash: string | null; auth_method: string }
const clientById = (id: unknown) => (typeof id === 'string' && /^qbc_[A-Za-z0-9_-]{20}$/.test(id)
  ? get<ClientRow>('SELECT id, name, redirect_uris, secret_hash, auth_method FROM oauth_clients WHERE id = ?', id) : undefined);

const escHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Fehlerseite, wenn nicht klar ist, wohin zurückgesprungen werden darf – dann wird nirgendwohin weitergeleitet.
 * Sprache: X-Lang, ?lang= oder Accept-Language des Browsers (wie überall).
 */
function stopPage(req: Request, res: Response, key: string) {
  const lang = req.lang ?? langOf(req);
  res.status(400).type('html').send(
    `<!doctype html><html lang="${escHtml(lang)}"><meta charset="utf-8"><title>${escHtml(tr(lang, 'server-errors:oauthPage.title'))}</title>` +
    `<body style="font-family:system-ui,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;line-height:1.5">` +
    `<h1 style="font-size:20px">${escHtml(tr(lang, 'server-errors:oauthPage.heading'))}</h1><p>${escHtml(tr(lang, key))}</p>` +
    `<p style="color:#666">${escHtml(tr(lang, 'server-errors:oauthPage.hint'))}</p></body></html>`,
  );
}

// Schritt 2: Die KI schickt ihren Menschen hierher. Wir merken uns die Anfrage und zeigen die Erlauben-Seite der App.
oauth.get('/oauth/authorize', (req, res) => {
  sweep();
  const q = req.query as Record<string, unknown>;
  const client = clientById(q.client_id);
  if (!client) {
    stopPage(req, res, 'server-errors:oauth.unknownClient');
    return;
  }
  const registered: string[] = JSON.parse(client.redirect_uris);
  const redirectUri = typeof q.redirect_uri === 'string' ? q.redirect_uri : registered.length === 1 ? registered[0] : '';
  if (!redirectUri || !checkRedirect(redirectUri) || !redirectMatches(registered, redirectUri)) {
    stopPage(req, res, 'server-errors:oauth.redirectMismatch');
    return;
  }
  const state = typeof q.state === 'string' ? q.state.slice(0, 500) : null;
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set('error', error);
    u.searchParams.set('error_description', description);
    if (state) u.searchParams.set('state', state);
    u.searchParams.set('iss', originOf(req));
    res.redirect(302, u.toString());
  };
  if (q.response_type !== 'code') return back('unsupported_response_type', tr(req.lang, 'server-errors:oauth.responseTypeCode'));
  if (typeof q.code_challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge) || q.code_challenge_method !== 'S256') {
    return back('invalid_request', tr(req.lang, 'server-errors:oauth.pkceRequired'));
  }
  const resource = resourceOf(req);
  if (q.resource !== undefined && String(q.resource).replace(/\/+$/, '') !== resource) {
    return back('invalid_target', tr(req.lang, 'server-errors:oauth.wrongResource', { resource }));
  }
  if (pending.size > 5000) return back('temporarily_unavailable', tr(req.lang, 'server-errors:oauth.tooManyPending'));
  const id = nanoid(24);
  pending.set(id, {
    clientId: client.id, clientName: client.name, redirectUri, state, challenge: q.code_challenge, resource, expires: Date.now() + PENDING_MS,
  });
  res.redirect(302, `/connect/${id}`);
});

/** Liest den Client aus dem Körper oder aus „Authorization: Basic“ und prüft sein Geheimnis, falls er eins hat. */
function clientAuth(req: Request): ClientRow | null {
  let id: unknown = req.body?.client_id;
  let pass: unknown = req.body?.client_secret;
  const h = req.headers.authorization || '';
  if (h.startsWith('Basic ')) {
    const [u, p] = Buffer.from(h.slice(6), 'base64').toString().split(':');
    id = decodeURIComponent(u ?? '');
    pass = decodeURIComponent(p ?? '');
  }
  const client = clientById(id);
  if (!client) return null;
  if (client.secret_hash) {
    if (typeof pass !== 'string' || !sameHash(sha(pass), client.secret_hash)) return null;
  }
  return client;
}

/** Neues Schlüsselpaar für eine Verbindung. Abgelaufenes der Verbindung fliegt dabei raus. */
function issue(connectionId: string) {
  const now = Date.now();
  const access = secret('qba_');
  const refresh = secret('qbr_');
  tx(() => {
    run('DELETE FROM oauth_tokens WHERE connection_id = ? AND expires_at < ?', connectionId, now);
    run('INSERT INTO oauth_tokens (hash, connection_id, kind, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', sha(access), connectionId, 'access', now + ACCESS_MS, now);
    run('INSERT INTO oauth_tokens (hash, connection_id, kind, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', sha(refresh), connectionId, 'refresh', now + REFRESH_MS, now);
  });
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: 'mcp' };
}

// Schritt 4: Code gegen Schlüssel tauschen – und später Schlüssel erneuern
oauth.post('/oauth/token', express.urlencoded({ extended: false, limit: '32kb' }), express.json({ limit: '32kb' }), (req, res) => {
  if (!rateLimit(`oauth-token:${req.ip}`, 120, 60_000)) return oauthError(res, 429, 'too_many_requests', tr(req.lang, 'server-errors:oauth.tooManyRequests'));
  const b = req.body ?? {};
  const client = clientAuth(req);
  if (!client) return oauthError(res, 401, 'invalid_client', tr(req.lang, 'server-errors:oauth.invalidClient'));
  res.setHeader('Cache-Control', 'no-store');

  if (b.grant_type === 'authorization_code') {
    sweep();
    const key = typeof b.code === 'string' ? sha(b.code) : '';
    const code = codes.get(key);
    codes.delete(key); // Ein Code gilt genau einmal
    if (!code || code.expires < Date.now() || code.clientId !== client.id) return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.codeInvalid'));
    if (b.redirect_uri !== undefined && b.redirect_uri !== code.redirectUri) return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.codeRedirectMismatch'));
    if (!pkceOk(b.code_verifier, code.challenge)) return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.verifierMismatch'));
    if (b.resource !== undefined && String(b.resource).replace(/\/+$/, '') !== code.resource) return oauthError(res, 400, 'invalid_target', tr(req.lang, 'server-errors:oauth.wrongResource', { resource: code.resource }));
    if (!roleIn(code.teamId, code.userId)) return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.notMemberAnymore'));
    const id = nanoid(12);
    const label = labelOf(client.name, req.lang);
    const now = Date.now();
    run(
      'INSERT INTO ai_connections (id, user_id, team_id, client_id, client_name, label, can_delete, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, code.userId, code.teamId, client.id, client.name, label, code.canDelete ? 1 : 0, now, now,
    );
    run('UPDATE oauth_clients SET last_used_at = ? WHERE id = ?', now, client.id);
    const user = get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', code.userId);
    logActivity({
      teamId: code.teamId, category: 'members', kind: 'ai.connected', userId: code.userId, actor: user?.display_name ?? '?',
      lang: req.lang, i18n: t18(code.canDelete ? 'server-content:activity.aiConnectedCanDelete' : 'server-content:activity.aiConnected', { label }),
      path: `/t/${code.teamId}/integrations`, color: COLORS.info,
    });
    res.json(issue(id));
    return;
  }

  if (b.grant_type === 'refresh_token') {
    const row = typeof b.refresh_token === 'string' ? get<any>(
      `SELECT t.hash, t.expires_at, c.id, c.client_id, c.user_id, c.team_id
       FROM oauth_tokens t JOIN ai_connections c ON c.id = t.connection_id WHERE t.hash = ? AND t.kind = 'refresh'`,
      sha(b.refresh_token),
    ) : undefined;
    if (!row || row.client_id !== client.id) return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.refreshInvalid'));
    run('DELETE FROM oauth_tokens WHERE hash = ?', row.hash);
    if (row.expires_at < Date.now()) return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.expired'));
    if (!roleIn(row.team_id, row.user_id)) {
      run('DELETE FROM ai_connections WHERE id = ?', row.id);
      return oauthError(res, 400, 'invalid_grant', tr(req.lang, 'server-errors:oauth.notMemberAnymore'));
    }
    res.json(issue(row.id));
    return;
  }

  oauthError(res, 400, 'unsupported_grant_type', tr(req.lang, 'server-errors:oauth.unsupportedGrant'));
});

// Schlüssel zurückgeben (RFC 7009) – antwortet immer mit 200, damit niemand fremde Schlüssel ausprobieren kann
oauth.post('/oauth/revoke', express.urlencoded({ extended: false, limit: '32kb' }), express.json({ limit: '32kb' }), (req, res) => {
  const client = clientAuth(req);
  const t = req.body?.token;
  if (client && typeof t === 'string') {
    run('DELETE FROM oauth_tokens WHERE hash = ? AND connection_id IN (SELECT id FROM ai_connections WHERE client_id = ?)', sha(t), client.id);
  }
  res.status(200).end();
});

oauth.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  const lang = req.lang ?? langOf(req);
  if (err?.type === 'entity.parse.failed') return oauthError(res, 400, 'invalid_request', tr(lang, 'server-errors:common.invalidJson'));
  if (err?.type === 'entity.too.large') return oauthError(res, 413, 'invalid_request', tr(lang, 'server-errors:common.requestTooLarge'));
  console.error('[oauth]', err);
  oauthError(res, 500, 'server_error', tr(lang, 'server-errors:common.serverError'));
});

// ───────── MCP: Wer steckt hinter einem Zugangs-Schlüssel? ─────────

export interface PersonalAccess {
  id: string; label: string; teamId: string; teamName: string; userId: string; displayName: string; canDelete: boolean;
}

/** Prüft einen Zugangs-Schlüssel (qba_…). Wirft 401, wenn er abgelaufen ist oder die Person nicht mehr im Team ist. */
export function personalAccess(raw: string): PersonalAccess {
  const row = get<any>(
    `SELECT c.id, c.label, c.team_id, c.user_id, c.can_delete, c.last_used_at, t.expires_at, tm.name AS team_name, u.display_name, m.role
     FROM oauth_tokens t
     JOIN ai_connections c ON c.id = t.connection_id
     JOIN teams tm ON tm.id = c.team_id
     JOIN users u ON u.id = c.user_id
     LEFT JOIN team_members m ON m.team_id = c.team_id AND m.user_id = c.user_id
     WHERE t.hash = ? AND t.kind = 'access'`,
    sha(raw),
  );
  if (!row || row.expires_at < Date.now()) fail(401, 'server-errors:oauth.accessExpired');
  if (!row.role) {
    run('DELETE FROM ai_connections WHERE id = ?', row.id);
    fail(401, 'server-errors:oauth.accessNotMember');
  }
  if (!rateLimit(`v1:${row.id}`, 240, 60_000)) fail(429, 'server-errors:oauth.rateLimit', { max: 240 });
  const now = Date.now();
  if (!row.last_used_at || now - row.last_used_at > 60_000) run('UPDATE ai_connections SET last_used_at = ? WHERE id = ?', now, row.id);
  return {
    id: row.id, label: row.label, teamId: row.team_id, teamName: row.team_name, userId: row.user_id, displayName: row.display_name,
    canDelete: !!row.can_delete,
  };
}

/** Kopf für abgelehnte MCP-Anfragen: Er sagt der KI, wo sie die Anmeldung findet (RFC 9728). */
export const challengeHeader = (req: Request, invalid: boolean) =>
  `Bearer realm="Incuzio", resource_metadata="${metadataUrl(req)}"${invalid ? ', error="invalid_token"' : ''}`;

// ───────── In der App: Erlauben-Seite und eigene Verbindungen ─────────

api.get('/oauth/pending/:id', auth, (req, res) => {
  sweep();
  const p = pending.get(param(req, 'id'));
  if (!p) fail(404, 'server-errors:oauth.pendingExpired');
  const teams = all<{ id: string; name: string; role: string }>(
    `SELECT t.id, t.name, m.role FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name COLLATE NOCASE`,
    me(res).id,
  );
  const out: OAuthPending = {
    client: { name: p.clientName, label: labelOf(p.clientName, req.lang), returnsTo: redirectLabel(p.redirectUri, req.lang) },
    teams: teams.map((t) => ({ id: t.id, name: t.name, role: t.role as OAuthPending['teams'][number]['role'] })),
  };
  res.json(out);
});

api.post('/oauth/pending/:id', auth, (req, res) => {
  const id = param(req, 'id');
  const p = pending.get(id);
  if (!p || p.expires < Date.now()) fail(404, 'server-errors:oauth.pendingExpired');
  pending.delete(id); // Eine Anfrage wird genau einmal beantwortet
  const u = new URL(p!.redirectUri);
  if (p!.state) u.searchParams.set('state', p!.state);
  u.searchParams.set('iss', originOf(req));
  if (req.body?.allow !== true) {
    u.searchParams.set('error', 'access_denied');
    u.searchParams.set('error_description', tr(req.lang, 'server-errors:oauth.denied'));
    res.json({ redirect: u.toString() });
    return;
  }
  const teamId = str(req.body?.teamId, 40);
  if (!roleIn(teamId, me(res).id)) fail(400, 'server-errors:oauth.chooseTeam');
  const code = secret('qbk_');
  codes.set(sha(code), {
    clientId: p!.clientId, redirectUri: p!.redirectUri, challenge: p!.challenge, resource: p!.resource,
    userId: me(res).id, teamId, canDelete: req.body?.canDelete === true, expires: Date.now() + CODE_MS,
  });
  u.searchParams.set('code', code);
  res.json({ redirect: u.toString() });
});

function connectionsOut(teamId: string, userId: string, admin: boolean): AiConnectionInfo[] {
  return all<any>(
    `SELECT c.id, c.label, c.client_name, c.can_delete, c.created_at, c.last_used_at, c.user_id, u.display_name
     FROM ai_connections c JOIN users u ON u.id = c.user_id
     WHERE c.team_id = ? ${admin ? '' : 'AND c.user_id = ?'} ORDER BY c.created_at DESC`,
    ...(admin ? [teamId] : [teamId, userId]),
  ).map((r) => ({
    id: r.id, label: r.label, clientName: r.client_name, canDelete: !!r.can_delete, createdAt: r.created_at, lastUsedAt: r.last_used_at,
    owner: { id: r.user_id, name: r.display_name }, mine: r.user_id === userId,
  }));
}

/** Eigene Verbindung oder (als Admin) eine im eigenen Team */
function ownConnection(req: Request, res: Response) {
  const teamId = param(req, 'teamId');
  const role = requireMember(teamId, res);
  const row = get<{ id: string; user_id: string; label: string; display_name: string }>(
    'SELECT c.id, c.user_id, c.label, u.display_name FROM ai_connections c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND c.team_id = ?',
    param(req, 'id'), teamId,
  );
  if (!row || (row.user_id !== me(res).id && role === 'member')) fail(404, 'server-errors:oauth.connectionNotFound');
  return { teamId, role, row: row! };
}

api.get('/teams/:teamId/ai-connections', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  const role = requireMember(teamId, res);
  res.json({ connections: connectionsOut(teamId, me(res).id, role !== 'member') });
});

api.patch('/teams/:teamId/ai-connections/:id', auth, (req, res) => {
  const { teamId, role, row } = ownConnection(req, res);
  const canDelete = req.body?.canDelete === true;
  run('UPDATE ai_connections SET can_delete = ? WHERE id = ?', canDelete ? 1 : 0, row.id);
  const who = row.user_id === me(res).id ? row.label : aiActorName(row.label, row.display_name);
  act(res, teamId, 'members', 'ai.permission', t18(canDelete ? 'server-content:activity.aiDeleteAllowed' : 'server-content:activity.aiDeleteForbidden', { name: who }), {
    path: `/t/${teamId}/integrations`, color: COLORS.info,
  });
  res.json({ connections: connectionsOut(teamId, me(res).id, role !== 'member') });
});

api.delete('/teams/:teamId/ai-connections/:id', auth, (req, res) => {
  const { teamId, role, row } = ownConnection(req, res);
  run('DELETE FROM ai_connections WHERE id = ?', row.id); // Schlüssel hängen daran und verschwinden mit
  const who = row.user_id === me(res).id ? row.label : aiActorName(row.label, row.display_name);
  act(res, teamId, 'members', 'ai.disconnected', t18('server-content:activity.aiDisconnected', { name: who }), { path: `/t/${teamId}/integrations`, color: COLORS.info });
  res.json({ connections: connectionsOut(teamId, me(res).id, role !== 'member') });
});
