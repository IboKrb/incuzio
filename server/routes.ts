import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { customAlphabet, nanoid } from 'nanoid';
import { all, get, numberTask, run, tx, UPLOAD_DIR } from './db.ts';
import {
  createSession, destroySession, hashPassword, rateLimit, sameOrigin, userFromCookies, verifyPassword,
} from './auth.ts';
import type { UserRow } from './auth.ts';
import { closeBoard, kickUser, notifyTeam } from './ws.ts';
import { COLORS, logActivity, rememberOrigin, t18 } from './activity.ts';
import type { I18nText } from './activity.ts';
import { templateItems } from './templates.ts';
import { checkEvent, getEvent, insertEvent, listEvents, removeEvent, saveEvent } from './events.ts';
import { unfurl } from './unfurl.ts';
import { legalLinks } from './legal.ts';
import { INTERNAL } from './api-catalog.ts';
import { BOARD_KINDS, BOARD_TEMPLATES, NOTEBOOK_TEMPLATES, PRIORITIES, PROJECT_DESCRIPTION_MAX, SPRINT_STATUSES, TASK_STATUSES } from '../shared/types.ts';
import { notebookCards, seedNotebook } from './pages.ts';
import { effortOf, trackStatus, validEffort } from './task-history.ts';
import { onSprintStatus } from './sprint-snapshots.ts';
import { getStructure, saveStructure, StructureConflict, structureUsage } from './structure.ts';
import { langOf, tr } from './i18n.ts';
import { DEFAULT_LANG } from '../shared/i18n-config.ts';
import type {
  ActivityCategory, AppConfig, Board, BoardTemplate, Member, PreviewRect, Sprint, Task, TaskRef, Team, TeamRole,
  TeamSummary, User,
} from '../shared/types.ts';

const SIGNUP_MODE: 'open' | 'invite' = process.env.SIGNUP_MODE === 'invite' ? 'invite' : 'open';
export const MAX_UPLOAD_MB = Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 200);
export const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const USER_COLORS = ['#ff7a1a', '#f0453a', '#ee4d9b', '#8b5cf6', '#3b82f6', '#14b8a6', '#3fb950', '#f5b800', '#06b6d4', '#e879f9'];
export const HUES = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'];
const inviteCode = customAlphabet('23456789abcdefghjkmnpqrstuvwxyz', 12);

/** Übersetzungs-Schlüssel der Server-Namensräume, z. B. 'server-errors:board.notFound' */
export const TEXT_KEY_RE = /^(server-errors|server-content|api):[A-Za-z0-9_.-]+$/;
type TextParams = Record<string, unknown>;

/**
 * Fehler mit HTTP-Status. Ist `message` ein Schlüssel ('server-errors:…'), übersetzt apiError ihn beim Antworten in die
 * Sprache der Anfrage; `message` selbst enthält dann den englischen Text (für Logs und Stellen ohne Anfrage).
 */
export class HttpError extends Error {
  status: number;
  /** Schlüssel des Texts (ns:key) – fehlt bei Meldungen, die schon fertiger Text sind */
  key?: string;
  params?: TextParams;
  constructor(status: number, message: string, params?: TextParams) {
    const key = TEXT_KEY_RE.test(message) ? message : undefined;
    super(key ? tr(DEFAULT_LANG, key, params) : message);
    this.status = status;
    this.key = key;
    this.params = params;
  }
  /** Die Meldung in einer Sprache (Meldungen ohne Schlüssel bleiben, wie sie sind) */
  textIn(lang: string | null | undefined): string {
    return this.key ? tr(lang, this.key, this.params) : this.message;
  }
}
/** fail(404, 'server-errors:board.notFound') oder fail(400, 'server-errors:x', { name }) – fertige Texte gehen auch. */
export function fail(status: number, message: string, params?: TextParams): never {
  throw new HttpError(status, message, params);
}

export const str = (v: unknown, max: number, fallback = ''): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : fallback;
export const optDate = (v: unknown): string | null =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
export const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;
export const param = (req: Request, name: string): string => {
  const v = String(req.params[name] ?? '');
  if (!ID_RE.test(v)) fail(404, 'server-errors:common.notFound');
  return v;
};

/** Adresse eines Bilds aus der Tabelle avatars (für Personen und Teams) */
export const avatarUrl = (id: string | null | undefined): string | null => (id ? `/api/avatars/${id}` : null);

const toUser = (r: UserRow): User => ({
  id: r.id, username: r.username, displayName: r.display_name, email: r.email, color: r.color, avatar: avatarUrl(r.avatar),
});
export const me = (res: Response) => res.locals.user as UserRow;

/**
 * Schreibt einen Eintrag ins Aktivitäts-Protokoll (und ggf. nach Discord) im Namen der angemeldeten Person.
 * `text` ist ein Satz aus dem Katalog server-content:activity.* (t18(…)): gespeichert wird er in der Sprache der Anfrage,
 * die App zeigt ihn über meta.i18n in der Sprache des Betrachters.
 */
export function act(
  res: Response, teamId: string, category: ActivityCategory, kind: string, text: I18nText,
  extra: { boardId?: string | null; meta?: Record<string, unknown>; path?: string; color?: number } = {},
) {
  const u = me(res);
  logActivity({ teamId, category, kind, i18n: text, lang: res.req.lang, actor: u.display_name, userId: u.id, ...extra });
}
/** Status einer Aufgabe als übersetzbarer Wert (server-content:activity.status.*) */
export const statusText = (status: string): I18nText => t18(`server-content:activity.status.${status}`);

export function roleIn(teamId: string, userId: string): TeamRole | null {
  const row = get<{ role: TeamRole }>('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?', teamId, userId);
  return row?.role ?? null;
}
export function requireMember(teamId: string, res: Response): TeamRole {
  const role = roleIn(teamId, me(res).id);
  if (!role) fail(404, 'server-errors:team.notFound');
  return role!;
}
export function requireAdmin(teamId: string, res: Response): TeamRole {
  const role = requireMember(teamId, res);
  if (role === 'member') fail(403, 'server-errors:common.adminRequired');
  return role;
}

/** Adresse, unter der die App für diese Anfrage erreichbar ist (PUBLIC_URL gewinnt). */
export function originOf(req: Request): string {
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || 'localhost';
  return (process.env.PUBLIC_URL || `${req.protocol}://${host}`).replace(/\/+$/, '');
}

export const api = express.Router();
api.use(express.json({ limit: '1mb' }));

// Zustandsändernde Anfragen nur vom eigenen Ursprung
api.use((req, _res, next) => {
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (!sameOrigin(req.headers.origin, host)) fail(403, 'server-errors:common.invalidOrigin');
  }
  next();
});

export function auth(req: Request, res: Response, next: NextFunction) {
  const user = userFromCookies(req.headers.cookie);
  if (!user) fail(401, 'server-errors:common.notSignedIn');
  res.locals.user = user;
  // Adresse für Links (ohne PUBLIC_URL) nur von angemeldeten Personen merken – sonst könnte jeder sie mit einem falschen Host verbiegen
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (host) rememberOrigin(req.protocol + '://' + host);
  next();
}

// ───────────────────────── Wegweiser ─────────────────────────

// GET /api – zeigt Programmen, wo die Schnittstelle für sie liegt und wo deren Beschreibung steht
api.get('/', (req, res) => {
  const o = originOf(req);
  res.json({
    name: 'Incuzio',
    description: tr(req.lang, 'server-errors:apiIndex.description'),
    api: { baseUrl: `${o}/api/v1`, endpoints: `${o}/api/v1/endpoints`, openapi: `${o}/api/v1/openapi.json` },
    mcp: {
      url: `${o}/mcp`,
      about: tr(req.lang, 'server-errors:apiIndex.mcpAbout'),
      oauth: `${o}/.well-known/oauth-protected-resource/mcp`,
    },
    webAppRoutes: INTERNAL.length,
  });
});

// ───────────────────────── Konto ─────────────────────────

api.get('/config', (_req, res) => {
  const n = get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n;
  const cfg: AppConfig = { signupMode: SIGNUP_MODE, firstUser: n === 0, maxUploadMb: MAX_UPLOAD_MB, ...legalLinks() };
  res.json(cfg);
});

api.post('/auth/register', async (req, res) => {
  if (!rateLimit(`reg:${req.ip}`, 15, 60 * 60_000)) fail(429, 'server-errors:auth.tooManyAttemptsLater');
  const username = str(req.body?.username, 40);
  const email = str(req.body?.email, 120).toLowerCase() || null;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName = str(req.body?.displayName, 40) || username;
  const invite = str(req.body?.invite, 40);

  if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) {
    fail(400, 'server-errors:auth.usernameInvalid');
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'server-errors:auth.emailInvalid');
  if (password.length < 8 || password.length > 200) fail(400, 'server-errors:auth.passwordTooShort');

  const userCount = get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n;
  const inviteTeam = invite ? get<{ id: string }>('SELECT id FROM teams WHERE invite_code = ?', invite) : undefined;
  if (SIGNUP_MODE === 'invite' && userCount > 0 && !inviteTeam) {
    fail(403, 'server-errors:auth.inviteOnly');
  }
  if (get('SELECT 1 AS ok FROM users WHERE username = ?', username)) fail(409, 'server-errors:auth.usernameTaken');
  if (email && get('SELECT 1 AS ok FROM users WHERE email = ?', email)) fail(409, 'server-errors:auth.emailTaken');

  const id = nanoid(14);
  const hash = await hashPassword(password);
  const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
  try {
    run(
      'INSERT INTO users (id, username, email, display_name, pass_hash, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, username, email, displayName, hash, color, Date.now(),
    );
  } catch {
    fail(409, 'server-errors:auth.usernameOrEmailTaken');
  }
  createSession(res, id, req.secure);
  res.json({ user: toUser(get<UserRow>('SELECT * FROM users WHERE id = ?', id)!) });
});

api.post('/auth/login', async (req, res) => {
  const identifier = str(req.body?.identifier, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const okIp = rateLimit(`login-ip:${req.ip}`, 30, 10 * 60_000);
  const okId = rateLimit(`login-id:${identifier.toLowerCase()}`, 10, 10 * 60_000);
  if (!okIp || !okId) fail(429, 'server-errors:auth.tooManyAttemptsMinutes');
  const user = identifier
    ? get<UserRow>('SELECT * FROM users WHERE username = ? OR email = ?', identifier, identifier.toLowerCase())
    : undefined;
  // Auch bei unbekanntem Konto hashen, damit die Antwortzeit nichts verrät
  const ok = await verifyPassword(password, user?.pass_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA');
  if (!user || !ok) fail(401, 'server-errors:auth.wrongCredentials');
  createSession(res, user!.id, req.secure);
  res.json({ user: toUser(user!) });
});

api.post('/auth/logout', (req, res) => {
  destroySession(req.headers.cookie, res);
  res.json({ ok: true });
});

api.get('/me', auth, (_req, res) => {
  res.json({ user: toUser(me(res)) });
});

api.patch('/me', auth, (req, res) => {
  const u = me(res);
  const displayName = str(req.body?.displayName, 40) || u.display_name;
  const color = USER_COLORS.includes(req.body?.color) ? req.body.color : u.color;
  run('UPDATE users SET display_name = ?, color = ? WHERE id = ?', displayName, color, u.id);
  for (const t of all<{ team_id: string }>('SELECT team_id FROM team_members WHERE user_id = ?', u.id)) {
    notifyTeam(t.team_id, 'members');
  }
  res.json({ user: toUser(get<UserRow>('SELECT * FROM users WHERE id = ?', u.id)!) });
});

// ───────────────────────── Bilder für Personen und Teams ─────────────────────────

const AVATAR_MAX = 400 * 1024;

/** Liest ein Bild aus einer data:-Adresse. Erlaubt: PNG, JPEG, WebP bis 400 KB. Geprüft wird der Inhalt, nicht die Angabe davor. */
export function readAvatar(raw: unknown): { mime: string; data: Buffer } {
  const m = typeof raw === 'string' ? /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw) : null;
  if (!m) fail(400, 'server-errors:avatar.wrongFormat');
  const data = Buffer.from(m![1], 'base64');
  if (data.length > AVATAR_MAX) fail(413, 'server-errors:avatar.tooLarge');
  const mime = data[0] === 0x89 && data.toString('latin1', 1, 4) === 'PNG' ? 'image/png'
    : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff ? 'image/jpeg'
    : data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '';
  if (!mime) fail(400, 'server-errors:avatar.unreadable');
  return { mime, data };
}

/** Speichert ein neues Bild und räumt das alte weg. Gibt die neue Kennung zurück (null = entfernt). */
function swapAvatar(table: 'users' | 'teams', id: string, image: { mime: string; data: Buffer } | null): string | null {
  return tx(() => {
    const old = get<{ avatar: string | null }>(`SELECT avatar FROM ${table} WHERE id = ?`, id)?.avatar ?? null;
    const next = image ? nanoid(21) : null;
    if (image) run('INSERT INTO avatars (id, mime, data, created_at) VALUES (?, ?, ?, ?)', next, image.mime, image.data, Date.now());
    run(`UPDATE ${table} SET avatar = ? WHERE id = ?`, next, id);
    if (old) run('DELETE FROM avatars WHERE id = ?', old);
    return next;
  });
}

const tellTeamsOf = (userId: string) => {
  for (const t of all<{ team_id: string }>('SELECT team_id FROM team_members WHERE user_id = ?', userId)) notifyTeam(t.team_id, 'members');
};

api.put('/me/avatar', auth, (req, res) => {
  const u = me(res);
  if (!rateLimit(`avatar:${u.id}`, 30, 10 * 60_000)) fail(429, 'server-errors:avatar.tooMany');
  swapAvatar('users', u.id, readAvatar(req.body?.image));
  tellTeamsOf(u.id);
  res.json({ user: toUser(get<UserRow>('SELECT * FROM users WHERE id = ?', u.id)!) });
});

api.delete('/me/avatar', auth, (_req, res) => {
  const u = me(res);
  swapAvatar('users', u.id, null);
  tellTeamsOf(u.id);
  res.json({ user: toUser(get<UserRow>('SELECT * FROM users WHERE id = ?', u.id)!) });
});

api.put('/teams/:teamId/avatar', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  if (!rateLimit(`avatar:${me(res).id}`, 30, 10 * 60_000)) fail(429, 'server-errors:avatar.tooMany');
  const id = swapAvatar('teams', teamId, readAvatar(req.body?.image));
  notifyTeam(teamId, 'team');
  res.json({ avatar: avatarUrl(id) });
});

api.delete('/teams/:teamId/avatar', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  swapAvatar('teams', teamId, null);
  notifyTeam(teamId, 'team');
  res.json({ avatar: null });
});

// Die Kennung ist zufällig und ändert sich mit jedem neuen Bild – deshalb darf der Browser das Bild lange behalten
api.get('/avatars/:id', auth, (req, res) => {
  const a = get<{ mime: string; data: Uint8Array }>('SELECT mime, data FROM avatars WHERE id = ?', param(req, 'id'));
  if (!a) fail(404, 'server-errors:avatar.notFound');
  res.setHeader('Content-Type', a!.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.end(Buffer.from(a!.data));
});

// ───────────────────────── Teams ─────────────────────────

api.get('/teams', auth, (_req, res) => {
  const rows = all<any>(
    `SELECT t.id, t.name, t.icon, t.color, t.avatar, t.created_at, m.role,
       (SELECT COUNT(*) FROM team_members x WHERE x.team_id = t.id) AS member_count,
       (SELECT COUNT(*) FROM boards b WHERE b.team_id = t.id) AS board_count
     FROM team_members m JOIN teams t ON t.id = m.team_id
     WHERE m.user_id = ? ORDER BY t.created_at`,
    me(res).id,
  );
  const teams: TeamSummary[] = rows.map((r) => ({
    id: r.id, name: r.name, icon: r.icon ?? '', color: r.color ?? '', avatar: avatarUrl(r.avatar),
    myRole: r.role, memberCount: r.member_count, boardCount: r.board_count, createdAt: r.created_at,
  }));
  res.json({ teams });
});

api.post('/teams', auth, (req, res) => {
  const name = str(req.body?.name, 60);
  if (!name) fail(400, 'server-errors:team.nameRequired');
  const id = nanoid(12);
  const now = Date.now();
  tx(() => {
    run('INSERT INTO teams (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)', id, name, inviteCode(), me(res).id, now);
    run("INSERT INTO team_members (team_id, user_id, role, job_roles, joined_at) VALUES (?, ?, 'owner', '[]', ?)", id, me(res).id, now);
  });
  res.json({ id });
});

function membersOf(teamId: string): Member[] {
  return all<any>(
    `SELECT u.id, u.username, u.display_name, u.color, u.avatar, m.role, m.job_roles, m.joined_at
     FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? ORDER BY m.joined_at`,
    teamId,
  ).map((r) => ({
    userId: r.id, username: r.username, displayName: r.display_name, color: r.color, avatar: avatarUrl(r.avatar), role: r.role,
    jobRoles: safeJsonArray(r.job_roles), joinedAt: r.joined_at,
  }));
}
function safeJsonArray(s: string): string[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function boardsOf(teamId: string): Board[] {
  const rows = all<any>(
    `SELECT b.*, (SELECT COUNT(*) FROM items i WHERE i.board_id = b.id) AS item_count
     FROM boards b WHERE b.team_id = ? ORDER BY b.created_at`,
    teamId,
  );
  const cards = notebookCards(teamId);
  return rows.map((r) => ({
    id: r.id, teamId: r.team_id, name: r.name, icon: r.icon, color: r.color, description: r.description,
    createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at, itemCount: r.item_count,
    kind: r.kind === 'notebook' ? 'notebook' as const : 'canvas' as const,
    ...(r.kind === 'notebook' ? { pageCount: cards.get(r.id)?.count ?? 0, pageTitles: cards.get(r.id)?.titles ?? [] } : {}),
    preview: r.kind === 'notebook' ? [] : all<any>(
      `SELECT type, x, y, w, h, json_extract(data, '$.color') AS color
       FROM items WHERE board_id = ? ORDER BY (type = 'frame') DESC, z LIMIT 160`,
      r.id,
    ).map((p): PreviewRect => [
      p.type, Math.round(p.x), Math.round(p.y), Math.round(p.w), Math.round(p.h),
      typeof p.color === 'string' ? p.color : null,
    ]),
  }));
}

api.get('/teams/:teamId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  const myRole = requireMember(teamId, res);
  const t = get<any>('SELECT * FROM teams WHERE id = ?', teamId)!;
  const team: Team = { id: t.id, name: t.name, icon: t.icon ?? '', color: t.color ?? '', avatar: avatarUrl(t.avatar), description: t.description ?? '', statsPerPerson: t.stats_per_person !== 0, inviteCode: t.invite_code, myRole, createdAt: t.created_at };
  res.json({ team, members: membersOf(teamId), boards: boardsOf(teamId), structure: getStructure(teamId, req.lang).structure });
});

// ───────── Struktur des Teams (Element-Arten, Verbindungs-Arten, Status) ─────────

api.get('/teams/:teamId/structure', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ ...getStructure(teamId, req.lang), usage: structureUsage(teamId) });
});

api.put('/teams/:teamId/structure', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  try {
    const saved = saveStructure(teamId, req.body?.structure, me(res).id, req.body?.mapping ?? {}, req.lang);
    notifyTeam(teamId, 'team');
    act(res, teamId, 'boards', 'structure.changed', saved.changed
      ? t18('server-content:activity.structureChangedItems', { count: saved.changed })
      : t18('server-content:activity.structureChanged'), { path: '/t/' + teamId + '/structure', color: COLORS.info });
    res.json({ ...saved, usage: structureUsage(teamId) });
  } catch (e: any) {
    if (e instanceof StructureConflict) {
      res.status(409).json({ error: tr(req.lang, 'server-errors:structure.conflict'), missing: e.missing });
      return;
    }
    if (e?.status === 400) fail(400, e.message);
    throw e;
  }
});

// Name, Icon und Farbe, Projektbeschreibung und/oder „Statistik pro Person“ ändern – nur, was mitgeschickt wird
api.patch('/teams/:teamId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  if (req.body?.name !== undefined) {
    const name = str(req.body.name, 60);
    if (!name) fail(400, 'server-errors:team.nameEmpty');
    const before = get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId)?.name ?? '';
    if (name !== before) {
      run('UPDATE teams SET name = ? WHERE id = ?', name, teamId);
      act(res, teamId, 'members', 'team.renamed', t18('server-content:activity.teamRenamed', { name }), { path: '/t/' + teamId + '/settings', color: COLORS.info });
    }
  }
  if (req.body?.icon !== undefined) {
    // Icon aus der Auswahl der App; '' = keins (dann stehen die Anfangsbuchstaben da)
    if (typeof req.body.icon !== 'string' || !/^[a-z0-9-]{0,24}$/.test(req.body.icon)) fail(400, 'server-errors:team.iconInvalid');
    run('UPDATE teams SET icon = ? WHERE id = ?', req.body.icon, teamId);
  }
  if (req.body?.color !== undefined) {
    if (req.body.color !== '' && !HUES.includes(req.body.color)) fail(400, 'server-errors:team.colorInvalid', { colors: HUES.join(', ') });
    run('UPDATE teams SET color = ? WHERE id = ?', req.body.color, teamId);
  }
  if (req.body?.description !== undefined) {
    const description = str(req.body.description, PROJECT_DESCRIPTION_MAX);
    const before = get<{ description: string }>('SELECT description FROM teams WHERE id = ?', teamId)?.description ?? '';
    if (description !== before) {
      run('UPDATE teams SET description = ? WHERE id = ?', description, teamId);
      act(res, teamId, 'members', 'team.description', t18(description ? 'server-content:activity.descriptionChanged' : 'server-content:activity.descriptionRemoved'), { path: '/t/' + teamId + '/settings', color: COLORS.info });
    }
  }
  if (req.body?.statsPerPerson !== undefined) {
    if (typeof req.body.statsPerPerson !== 'boolean') fail(400, 'server-errors:team.statsPerPersonInvalid');
    const on: boolean = req.body.statsPerPerson;
    const before = (get<{ v: number }>('SELECT stats_per_person AS v FROM teams WHERE id = ?', teamId)?.v ?? 1) !== 0;
    if (on !== before) {
      run('UPDATE teams SET stats_per_person = ? WHERE id = ?', on ? 1 : 0, teamId);
      act(res, teamId, 'members', 'team.statsPerPerson', t18(on ? 'server-content:activity.statsPerPersonOn' : 'server-content:activity.statsPerPersonOff'), { path: '/t/' + teamId + '/settings', color: COLORS.info });
      notifyTeam(teamId, 'tasks'); // offene Statistik-Ansichten laden neu
    }
  }
  notifyTeam(teamId, 'team');
  res.json({ ok: true });
});

api.delete('/teams/:teamId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  if (requireMember(teamId, res) !== 'owner') fail(403, 'server-errors:team.onlyOwnerDelete');
  const members = all<{ user_id: string }>('SELECT user_id FROM team_members WHERE team_id = ?', teamId);
  for (const b of all<{ id: string }>('SELECT id FROM boards WHERE team_id = ?', teamId)) closeBoard(b.id);
  run('DELETE FROM avatars WHERE id = (SELECT avatar FROM teams WHERE id = ?)', teamId);
  run('DELETE FROM teams WHERE id = ?', teamId);
  for (const m of members) kickUser(teamId, m.user_id);
  fs.rm(path.join(UPLOAD_DIR, teamId), { recursive: true, force: true }, () => {});
  res.json({ ok: true });
});

api.post('/teams/:teamId/invite', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const code = inviteCode();
  run('UPDATE teams SET invite_code = ? WHERE id = ?', code, teamId);
  notifyTeam(teamId, 'team');
  res.json({ inviteCode: code });
});

api.get('/invite/:code', (req, res) => {
  const t = get<any>(
    `SELECT t.id, t.name, (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) AS n
     FROM teams t WHERE t.invite_code = ?`,
    String(req.params.code),
  );
  if (!t) fail(404, 'server-errors:invite.invalid');
  res.json({ teamId: t.id, name: t.name, memberCount: t.n });
});

api.post('/join', auth, (req, res) => {
  const t = get<{ id: string }>('SELECT id FROM teams WHERE invite_code = ?', str(req.body?.code, 40));
  if (!t) fail(404, 'server-errors:invite.invalid');
  const teamId = t!.id;
  if (!roleIn(teamId, me(res).id)) {
    run("INSERT INTO team_members (team_id, user_id, role, job_roles, joined_at) VALUES (?, ?, 'member', '[]', ?)", teamId, me(res).id, Date.now());
    notifyTeam(teamId, 'members');
    act(res, teamId, 'members', 'member.joined', t18('server-content:activity.memberJoined'), { path: '/t/' + teamId + '/team', color: COLORS.info });
  }
  res.json({ teamId });
});

api.patch('/teams/:teamId/members/:userId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  const userId = param(req, 'userId');
  const myRole = requireMember(teamId, res);
  const target = roleIn(teamId, userId);
  if (!target) fail(404, 'server-errors:member.notFound');
  const self = userId === me(res).id;

  if (req.body?.jobRoles !== undefined) {
    if (!self && myRole === 'member') fail(403, 'server-errors:member.ownRolesOnly');
    const roles: string[] = Array.isArray(req.body.jobRoles)
      ? [...new Set<string>(req.body.jobRoles.map((r: unknown) => str(r, 30)).filter(Boolean))].slice(0, 8)
      : [];
    run('UPDATE team_members SET job_roles = ? WHERE team_id = ? AND user_id = ?', JSON.stringify(roles), teamId, userId);
  }
  if (req.body?.role !== undefined) {
    if (myRole !== 'owner') fail(403, 'server-errors:member.onlyOwnerGrants');
    if (self || target === 'owner') fail(400, 'server-errors:member.ownerRoleFixed');
    run('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?', oneOf(req.body.role, ['admin', 'member'] as const, 'member'), teamId, userId);
  }
  notifyTeam(teamId, 'members');
  res.json({ ok: true });
});

api.delete('/teams/:teamId/members/:userId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  const userId = param(req, 'userId');
  const myRole = requireMember(teamId, res);
  const target = roleIn(teamId, userId);
  if (!target) fail(404, 'server-errors:member.notFound');
  const self = userId === me(res).id;
  if (target === 'owner') fail(400, 'server-errors:member.ownerCantLeave');
  if (!self && (myRole === 'member' || (myRole === 'admin' && target === 'admin'))) fail(403, 'server-errors:common.noPermission');
  tx(() => {
    run('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', teamId, userId);
    run('UPDATE tasks SET assignee_id = NULL WHERE team_id = ? AND assignee_id = ?', teamId, userId);
  });
  kickUser(teamId, userId);
  notifyTeam(teamId, 'members');
  notifyTeam(teamId, 'tasks');
  if (self) {
    act(res, teamId, 'members', 'member.left', t18('server-content:activity.memberLeft'), { color: COLORS.muted });
  } else {
    const gone = get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', userId);
    act(res, teamId, 'members', 'member.removed', gone
      ? t18('server-content:activity.memberRemoved', { name: gone.display_name })
      : t18('server-content:activity.memberRemovedUnknown'), { color: COLORS.danger });
  }
  res.json({ ok: true });
});

// ───────────────────────── Bereiche (Boards) ─────────────────────────

api.post('/teams/:teamId/boards', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const name = str(req.body?.name, 60);
  if (!name) fail(400, 'server-errors:board.nameRequired');
  // Freie Fläche (wie bisher) oder Notizbuch mit Seiten – beide haben eigene Vorlagen
  const kind = oneOf(req.body?.kind, BOARD_KINDS, 'canvas');
  const template: BoardTemplate = oneOf(req.body?.template, BOARD_TEMPLATES, 'blank');
  const notebookTemplate = oneOf(req.body?.template, NOTEBOOK_TEMPLATES, 'blank');
  const id = nanoid(12);
  const now = Date.now();
  tx(() => {
    run(
      'INSERT INTO boards (id, team_id, name, icon, color, description, created_by, created_at, updated_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, teamId, name, str(req.body?.icon, 24, kind === 'notebook' ? 'notebook' : 'map') || 'map', oneOf(req.body?.color, HUES, 'yellow'),
      str(req.body?.description, 200), me(res).id, now, now, kind,
    );
    if (kind === 'notebook') {
      seedNotebook({ id, team_id: teamId, name, kind }, notebookTemplate, { userId: me(res).id, actor: me(res).display_name, ai: false, lang: req.lang });
      return;
    }
    for (const it of templateItems(template, req.lang)) {
      run(
        'INSERT INTO items (board_id, id, type, x, y, w, h, z, data, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, it.id, it.type, it.x, it.y, it.w, it.h, it.z, JSON.stringify(it.data), me(res).id, now,
      );
    }
  });
  notifyTeam(teamId, 'boards');
  act(res, teamId, 'boards', 'board.created', t18(kind === 'notebook' ? 'server-content:activity.notebookCreated' : 'server-content:activity.boardCreated', { board: name }), { boardId: id, path: '/t/' + teamId + '/b/' + id, color: COLORS.info });
  res.json({ id });
});

export function boardRow(boardId: string, res: Response) {
  const b = get<any>('SELECT * FROM boards WHERE id = ?', boardId);
  if (!b) fail(404, 'server-errors:board.notFound');
  const role = requireMember(b.team_id, res);
  return { board: b, role };
}

api.patch('/boards/:boardId', auth, (req, res) => {
  const { board } = boardRow(param(req, 'boardId'), res);
  const name = req.body?.name !== undefined ? str(req.body.name, 60) || board.name : board.name;
  const icon = req.body?.icon !== undefined ? str(req.body.icon, 24) || board.icon : board.icon;
  const color = oneOf(req.body?.color, HUES, board.color);
  const description = req.body?.description !== undefined ? str(req.body.description, 200) : board.description;
  run('UPDATE boards SET name = ?, icon = ?, color = ?, description = ? WHERE id = ?', name, icon, color, description, board.id);
  notifyTeam(board.team_id, 'boards');
  res.json({ ok: true });
});

api.delete('/boards/:boardId', auth, (req, res) => {
  const { board, role } = boardRow(param(req, 'boardId'), res);
  if (role === 'member' && board.created_by !== me(res).id) {
    fail(403, 'server-errors:board.deleteNotAllowed');
  }
  closeBoard(board.id);
  run('DELETE FROM boards WHERE id = ?', board.id);
  notifyTeam(board.team_id, 'boards');
  notifyTeam(board.team_id, 'tasks');
  act(res, board.team_id, 'boards', 'board.deleted', t18('server-content:activity.boardDeleted', { board: board.name }), { color: COLORS.danger });
  res.json({ ok: true });
});

// ───────────────────────── Aufgaben & Sprints ─────────────────────────

export const toTask = (r: any, refs: TaskRef[] = []): Task => ({
  id: r.id, teamId: r.team_id, boardId: r.board_id, sprintId: r.sprint_id, title: r.title,
  description: r.description, status: r.status, priority: r.priority, assigneeId: r.assignee_id,
  label: r.label, dueDate: r.due_date, position: r.position, createdBy: r.created_by,
  createdAt: r.created_at, updatedAt: r.updated_at,
  startedAt: r.started_at ?? null, doneAt: r.done_at ?? null, doneGuess: !!r.done_guess, effort: r.effort ?? null, num: r.num ?? null, refs,
});

/** Wer gerade in der App etwas tut – für den Aufgaben-Verlauf. */
const whoIs = (res: Response) => ({ userId: me(res).id, actor: me(res).display_name || me(res).username });

/** Board-Elemente und Notizbuch-Seiten, die als Referenz an Aufgaben hängen – gruppiert nach Aufgabe. */
export function refsByTask(teamId: string, taskId?: string): Map<string, TaskRef[]> {
  const where = 'WHERE t.team_id = ? ' + (taskId ? 'AND r.task_id = ? ' : '');
  const rows = all<any>(
    "SELECT r.task_id, r.board_id, r.item_id, r.created_at AS created_at, b.name AS board_name, i.type, " +
    "json_extract(i.data, '$.title') AS title, json_extract(i.data, '$.name') AS name, " +
    "json_extract(i.data, '$.text') AS text, json_extract(i.data, '$.fileId') AS file_id, " +
    "json_extract(i.data, '$.src') AS src " +
    'FROM task_refs r JOIN tasks t ON t.id = r.task_id JOIN boards b ON b.id = r.board_id ' +
    'JOIN items i ON i.board_id = r.board_id AND i.id = r.item_id ' + where +
    // Seiten in Notizbüchern hängen genauso an Aufgaben (item_id = ID der Seite); Seiten im Papierkorb zählen nicht
    "UNION ALL SELECT r.task_id, r.board_id, r.item_id, r.created_at AS created_at, b.name AS board_name, 'page' AS type, " +
    "p.title AS title, NULL AS name, NULL AS text, NULL AS file_id, NULL AS src " +
    'FROM task_refs r JOIN tasks t ON t.id = r.task_id JOIN boards b ON b.id = r.board_id ' +
    'JOIN pages p ON p.board_id = r.board_id AND p.id = r.item_id AND p.deleted_at IS NULL ' + where +
    'ORDER BY created_at',
    ...(taskId ? [teamId, taskId, teamId, taskId] : [teamId, teamId]),
  );
  const map = new Map<string, TaskRef[]>();
  for (const r of rows) {
    const title = [r.title, r.name, r.text].find((v) => typeof v === 'string' && v.trim()) ?? '';
    const ref: TaskRef = {
      boardId: r.board_id, boardName: r.board_name, itemId: r.item_id, type: r.type,
      title: String(title).trim().split(String.fromCharCode(10))[0].slice(0, 120),
      fileId: r.type === 'image' && typeof r.file_id === 'string' ? r.file_id : null,
      src: r.type === 'image' && typeof r.src === 'string' ? r.src : null,
    };
    if (!map.has(r.task_id)) map.set(r.task_id, []);
    map.get(r.task_id)!.push(ref);
  }
  return map;
}
export const toSprint = (r: any): Sprint => ({
  id: r.id, teamId: r.team_id, name: r.name, goal: r.goal, startDate: r.start_date, endDate: r.end_date,
  status: r.status, createdAt: r.created_at,
});

/** Prüft, dass eine verknüpfte ID wirklich zum Team gehört; sonst null. */
export function refIn(table: 'boards' | 'sprints', teamId: string, id: unknown): string | null {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  return get(`SELECT 1 AS ok FROM ${table} WHERE id = ? AND team_id = ?`, id, teamId) ? id : null;
}
export function memberRef(teamId: string, id: unknown): string | null {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  return roleIn(teamId, id) ? id : null;
}

api.get('/teams/:teamId/tasks', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const refs = refsByTask(teamId);
  res.json({
    tasks: all<any>('SELECT * FROM tasks WHERE team_id = ? ORDER BY position, created_at', teamId).map((t) => toTask(t, refs.get(t.id))),
    sprints: all('SELECT * FROM sprints WHERE team_id = ? ORDER BY created_at', teamId).map(toSprint),
    events: listEvents(teamId),
  });
});

// ───────── Ereignisse (Zeitstrahl, Kalender) ─────────

api.post('/teams/:teamId/events', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const checked = checkEvent(req.body ?? {}, undefined, req.lang);
  if (!checked.value) fail(400, checked.error!);
  const ev = insertEvent(teamId, checked.value, me(res).id);
  notifyTeam(teamId, 'tasks');
  act(res, teamId, 'tasks', 'event.created', t18(ev.kind === 'milestone' ? 'server-content:activity.milestoneCreatedOn' : 'server-content:activity.eventCreatedOn', {
    title: ev.title, date: { day: ev.date, end: ev.endDate },
  }), { meta: { eventId: ev.id }, path: '/t/' + teamId + '/tasks' });
  res.json({ event: ev });
});

api.patch('/events/:eventId', auth, (req, res) => {
  const old = getEvent(param(req, 'eventId'));
  if (!old) fail(404, 'server-errors:event.notFound');
  requireMember(old!.teamId, res);
  const checked = checkEvent(req.body ?? {}, old!, req.lang);
  if (!checked.value) fail(400, checked.error!);
  const ev = saveEvent(old!.id, checked.value);
  notifyTeam(old!.teamId, 'tasks');
  if (ev.date !== old!.date || ev.endDate !== old!.endDate) {
    act(res, old!.teamId, 'tasks', 'event.moved', t18('server-content:activity.eventMoved', { title: ev.title, date: { day: ev.date, end: ev.endDate } }), { meta: { eventId: ev.id }, path: '/t/' + old!.teamId + '/tasks' });
  }
  res.json({ event: ev });
});

api.delete('/events/:eventId', auth, (req, res) => {
  const old = getEvent(param(req, 'eventId'));
  if (!old) fail(404, 'server-errors:event.notFound');
  requireMember(old!.teamId, res);
  removeEvent(old!.id);
  notifyTeam(old!.teamId, 'tasks');
  act(res, old!.teamId, 'tasks', 'event.deleted', t18('server-content:activity.eventDeleted', { title: old!.title, date: { day: old!.date, end: old!.endDate } }), { color: COLORS.danger, path: '/t/' + old!.teamId + '/tasks' });
  res.json({ ok: true });
});

api.post('/teams/:teamId/tasks', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const b = req.body ?? {};
  const title = str(b.title, 200);
  if (!title) fail(400, 'server-errors:task.titleRequired');
  const status = oneOf(b.status, TASK_STATUSES, 'backlog');
  if (!validEffort(b.effort)) fail(400, 'server-errors:task.effortInvalid');
  const id = nanoid(12);
  const now = Date.now();
  const max = get<{ p: number | null }>('SELECT MAX(position) AS p FROM tasks WHERE team_id = ? AND status = ?', teamId, status)!.p ?? 0;
  run(
    `INSERT INTO tasks (id, team_id, board_id, sprint_id, title, description, status, priority, assignee_id, label,
       due_date, position, created_by, created_at, updated_at, effort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, teamId, refIn('boards', teamId, b.boardId), refIn('sprints', teamId, b.sprintId), title,
    str(b.description, 5000), status, oneOf(b.priority, PRIORITIES, 'medium'), memberRef(teamId, b.assigneeId),
    str(b.label, 30), optDate(b.dueDate), max + 1, me(res).id, now, now, effortOf(b.effort),
  );
  numberTask(teamId, id);
  trackStatus(teamId, id, null, status, whoIs(res), now);
  notifyTeam(teamId, 'tasks');
  act(res, teamId, 'tasks', 'task.created', t18('server-content:activity.taskCreated', { title, status: statusText(status) }), { meta: { taskId: id }, path: '/t/' + teamId + '/tasks' });
  res.json({ task: toTask(get('SELECT * FROM tasks WHERE id = ?', id)) });
});

api.patch('/tasks/:taskId', auth, (req, res) => {
  const t = get<any>('SELECT * FROM tasks WHERE id = ?', param(req, 'taskId'));
  if (!t) fail(404, 'server-errors:task.notFound');
  requireMember(t.team_id, res);
  const b = req.body ?? {};
  const has = (k: string) => b[k] !== undefined;
  const position = has('position') && Number.isFinite(Number(b.position)) ? Number(b.position) : t.position;
  const nextTitle: string = has('title') ? str(b.title, 200) || t.title : t.title;
  const nextStatus = oneOf(b.status, TASK_STATUSES, t.status);
  const nextAssignee: string | null = has('assigneeId') ? memberRef(t.team_id, b.assigneeId) : t.assignee_id;
  if (!validEffort(b.effort)) fail(400, 'server-errors:task.effortInvalid');
  run(
    `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, label = ?, due_date = ?,
       sprint_id = ?, board_id = ?, position = ?, updated_at = ?, effort = ? WHERE id = ?`,
    nextTitle,
    has('description') ? str(b.description, 5000) : t.description,
    nextStatus,
    oneOf(b.priority, PRIORITIES, t.priority),
    nextAssignee,
    has('label') ? str(b.label, 30) : t.label,
    has('dueDate') ? optDate(b.dueDate) : t.due_date,
    has('sprintId') ? refIn('sprints', t.team_id, b.sprintId) : t.sprint_id,
    has('boardId') ? refIn('boards', t.team_id, b.boardId) : t.board_id,
    position, Date.now(), effortOf(b.effort, t.effort ?? null), t.id,
  );
  trackStatus(t.team_id, t.id, t.status, nextStatus, whoIs(res));
  notifyTeam(t.team_id, 'tasks');
  const taskPath = '/t/' + t.team_id + '/tasks';
  if (nextStatus !== t.status) {
    if (nextStatus === 'done') {
      act(res, t.team_id, 'tasks', 'task.done', t18('server-content:activity.taskDone', { title: nextTitle }), { meta: { taskId: t.id }, path: taskPath, color: COLORS.ok });
    } else {
      act(res, t.team_id, 'tasks', 'task.status', t18('server-content:activity.taskMoved', { title: nextTitle, status: statusText(nextStatus) }), { meta: { taskId: t.id }, path: taskPath });
    }
  }
  if (nextAssignee !== t.assignee_id && nextAssignee) {
    const who = nextAssignee === me(res).id ? null : get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', nextAssignee);
    act(res, t.team_id, 'tasks', 'task.assigned', who
      ? t18('server-content:activity.taskAssigned', { title: nextTitle, name: who.display_name })
      : t18('server-content:activity.taskTaken', { title: nextTitle }), { meta: { taskId: t.id, assigneeId: nextAssignee }, path: taskPath, color: COLORS.info });
  }
  res.json({ task: toTask(get('SELECT * FROM tasks WHERE id = ?', t.id), refsByTask(t.team_id, t.id).get(t.id)) });
});

api.delete('/tasks/:taskId', auth, (req, res) => {
  const t = get<any>('SELECT * FROM tasks WHERE id = ?', param(req, 'taskId'));
  if (!t) fail(404, 'server-errors:task.notFound');
  requireMember(t.team_id, res);
  run('DELETE FROM tasks WHERE id = ?', t.id);
  notifyTeam(t.team_id, 'tasks');
  act(res, t.team_id, 'tasks', 'task.deleted', t18('server-content:activity.taskDeleted', { title: t.title }), { color: COLORS.danger });
  res.json({ ok: true });
});

api.post('/teams/:teamId/sprints', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const b = req.body ?? {};
  const name = str(b.name, 80);
  if (!name) fail(400, 'server-errors:sprint.nameRequired');
  const id = nanoid(12);
  run(
    'INSERT INTO sprints (id, team_id, name, goal, start_date, end_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, teamId, name, str(b.goal, 500), optDate(b.startDate), optDate(b.endDate),
    oneOf(b.status, SPRINT_STATUSES, 'planned'), Date.now(),
  );
  onSprintStatus(teamId, id, null, oneOf(b.status, SPRINT_STATUSES, 'planned'));
  notifyTeam(teamId, 'tasks');
  act(res, teamId, 'sprints', 'sprint.created', t18('server-content:activity.sprintCreated', { name }), { path: '/t/' + teamId + '/tasks' });
  res.json({ sprint: toSprint(get('SELECT * FROM sprints WHERE id = ?', id)) });
});

api.patch('/sprints/:sprintId', auth, (req, res) => {
  const s = get<any>('SELECT * FROM sprints WHERE id = ?', param(req, 'sprintId'));
  if (!s) fail(404, 'server-errors:sprint.notFound');
  requireMember(s.team_id, res);
  const b = req.body ?? {};
  const has = (k: string) => b[k] !== undefined;
  run(
    'UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ?, status = ? WHERE id = ?',
    has('name') ? str(b.name, 80) || s.name : s.name,
    has('goal') ? str(b.goal, 500) : s.goal,
    has('startDate') ? optDate(b.startDate) : s.start_date,
    has('endDate') ? optDate(b.endDate) : s.end_date,
    oneOf(b.status, SPRINT_STATUSES, s.status), s.id,
  );
  notifyTeam(s.team_id, 'tasks');
  const sprintStatus = oneOf(b.status, SPRINT_STATUSES, s.status);
  onSprintStatus(s.team_id, s.id, s.status, sprintStatus);
  if (sprintStatus !== s.status && sprintStatus !== 'planned') {
    const sprintName = has('name') ? str(b.name, 80) || s.name : s.name;
    act(res, s.team_id, 'sprints', 'sprint.' + sprintStatus, t18(sprintStatus === 'active' ? 'server-content:activity.sprintStarted' : 'server-content:activity.sprintCompleted', { name: sprintName }), { path: '/t/' + s.team_id + '/tasks', color: sprintStatus === 'active' ? COLORS.accent : COLORS.ok });
  }
  res.json({ sprint: toSprint(get('SELECT * FROM sprints WHERE id = ?', s.id)) });
});

api.delete('/sprints/:sprintId', auth, (req, res) => {
  const s = get<any>('SELECT * FROM sprints WHERE id = ?', param(req, 'sprintId'));
  if (!s) fail(404, 'server-errors:sprint.notFound');
  requireMember(s.team_id, res);
  run('DELETE FROM sprints WHERE id = ?', s.id);
  notifyTeam(s.team_id, 'tasks');
  res.json({ ok: true });
});

// ───────────────────────── Dateien ─────────────────────────

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', json: 'application/json', zip: 'application/zip',
};
const INLINE_RE = /^(image\/(png|jpeg|gif|webp|avif|bmp|svg\+xml|x-icon)|video\/(mp4|webm|ogg|quicktime)|audio\/[\w.+-]+|application\/pdf)$/;

export function mimeFor(name: string, clientMime: string): string {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  if (MIME[ext]) return MIME[ext];
  return /^[\w.+-]+\/[\w.+-]+$/.test(clientMime) ? clientMime.toLowerCase() : 'application/octet-stream';
}
/** Die übliche Endung zu einem Medientyp – leer, wenn wir ihn nicht kennen. */
export function extFor(mime: string): string {
  return Object.keys(MIME).find((ext) => MIME[ext] === mime) ?? '';
}
/** Sauberer Dateiname; ohne brauchbaren Namen heißt die Datei „file“ in der Sprache `lang`. */
export function cleanName(raw: string, lang: string = DEFAULT_LANG): string {
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]/g, '_').trim().slice(0, 180);
  return name || tr(lang, 'server-errors:file.defaultName');
}
/** Ältere Multipart-Parser liefern UTF-8-Namen als Latin-1 – das hier repariert Umlaute, wenn nötig. */
export function fixEncoding(s: string): string {
  if ([...s].some((ch) => ch.charCodeAt(0) > 0xff)) return s;
  const utf = Buffer.from(s, 'latin1').toString('utf8');
  return utf.includes('�') ? s : utf;
}

export const upload = multer({
  storage: multer.diskStorage({
    destination(req, _file, cb) {
      const dir = path.join(UPLOAD_DIR, String(req.params.teamId));
      fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
    },
    filename(_req, _file, cb) {
      cb(null, nanoid(21));
    },
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 12 },
});

api.post(
  '/teams/:teamId/files',
  auth,
  (req, res, next) => {
    requireMember(param(req, 'teamId'), res);
    next();
  },
  upload.single('file'),
  (req, res) => {
    const f = req.file;
    if (!f) fail(400, 'server-errors:file.noneReceived');
    const teamId = param(req, 'teamId');
    const name = cleanName(typeof req.body?.name === 'string' && req.body.name ? req.body.name : fixEncoding(f!.originalname), req.lang);
    const mime = mimeFor(name, f!.mimetype || '');
    run(
      'INSERT INTO files (id, team_id, name, mime, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      f!.filename, teamId, name, mime, f!.size, me(res).id, Date.now(),
    );
    res.json({ id: f!.filename, name, mime, size: f!.size, url: `/api/files/${f!.filename}` });
  },
);

api.get('/files/:fileId', auth, (req, res) => {
  const f = get<any>('SELECT * FROM files WHERE id = ?', param(req, 'fileId'));
  if (!f) fail(404, 'server-errors:file.notFound');
  requireMember(f.team_id, res);
  const inline = INLINE_RE.test(f.mime) && req.query.dl === undefined;
  res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  // Hochgeladene Dateien dürfen im Browser nie Skripte im Namen der App ausführen
  if (f.mime !== 'application/pdf') {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(path.join(UPLOAD_DIR, f.team_id, f.id), { dotfiles: 'allow' }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: tr(req.lang, 'server-errors:file.notFound') });
  });
});

// ───────────────────────── Link-Vorschau ─────────────────────────

api.get('/unfurl', auth, async (req, res) => {
  if (!rateLimit(`unfurl:${me(res).id}`, 120, 10 * 60_000)) fail(429, 'server-errors:common.tooManyRequests');
  let url: URL;
  try {
    url = new URL(String(req.query.url || ''));
  } catch {
    return fail(400, 'server-errors:unfurl.invalidUrl');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') fail(400, 'server-errors:unfurl.invalidUrl');
  res.json(await unfurl(url.href, req.lang));
});

// ───────────────────────── Fehler ─────────────────────────

export function apiError(err: any, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  // Ohne langMiddleware davor (Tests, eigene Router) wird die Sprache hier bestimmt
  const lang = req.lang ?? langOf(req);
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.textIn(lang) });
  } else if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: tr(lang, 'server-errors:file.tooLarge', { mb: MAX_UPLOAD_MB }) });
  } else if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    res.status(400).json({ error: tr(lang, 'server-errors:common.invalidRequest') });
  } else {
    console.error('[api]', err);
    res.status(500).json({ error: tr(lang, 'server-errors:common.serverError') });
  }
}

/** Schließt den Router ab – erst aufrufen, wenn alle Routen registriert sind. */
export function finishApi() {
  api.use((_req, _res) => {
    fail(404, 'server-errors:common.notFound');
  });
  api.use(apiError);
}
