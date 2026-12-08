// Öffentliche Schnittstelle für Bots und Werkzeuge. Anmeldung mit einem Team-API-Schlüssel:
//   Authorization: Bearer qb_…
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { all, get, numberTask, run, tx, UPLOAD_DIR } from './db.ts';
import { rateLimit } from './auth.ts';
import {
  apiError, cleanName, extFor, fail, fixEncoding, HUES, ID_RE, MAX_UPLOAD_MB, mimeFor, oneOf, optDate, originOf, refsByTask, roleIn, str,
  toSprint, toTask, upload,
} from './routes.ts';
import { endpointLines, endpointList, openApi } from './api-catalog.ts';
import { localeOf, tr } from './i18n.ts';
import { activityRows, syncCounters } from './extra.ts';
import { aiActivityFilter } from './github.ts';
import { activityTextOf, appUrl, COLORS, itemText, logActivity, rememberOrigin, t18 } from './activity.ts';
import { notifyTeam, serverOps } from './ws.ts';
import { imageSize, memberByUsername, readHead, sprintRef } from './lookup.ts';
import { commitOps, fieldsOut, itemsOf, nameOf, originOut, originsOf, relationOut, roleOut, runTool, searchText } from './ai-tools.ts';
import { sendJson } from './graph.ts';
import { getStructure, structureUsage } from './structure.ts';
import { withOptionLabels } from './option-text.ts';
import { activeMarks, markLine } from './work-marks.ts';
import { ProposalResponse, recordTaskChange } from './ai-review.ts';
import { findKind, findRelation, findStatus, structureBrief } from '../shared/structure.ts';
import type { Structure } from '../shared/structure.ts';
import type { Origin, ToolCtx } from './ai-tools.ts';
import {
  ARRANGE_ITEMS_INPUT, checkInput, clip, CREATE_ITEMS_INPUT, DELETE_ITEMS_INPUT, DIAGRAM_INPUT, ER_MODEL_INPUT, GROUP_ITEMS_INPUT, MOVE_ITEMS_INPUT, TIDY_INPUT, UPDATE_CONNECTIONS_INPUT,
  UPDATE_ITEMS_INPUT, UPLOAD_URL_INPUT,
} from './item-schema.ts';
import { download, FetchProblem } from './net-guard.ts';
import type { Downloaded } from './net-guard.ts';
import { SIDES } from '../shared/layout.ts';
import { dropBatch, trashBatch, trashOf } from './trash.ts';
import { sendExport } from './export/http.ts';
import { sendTaskExport } from './task-export.ts';
import { bendsOf, insideFrame, r1 } from '../shared/geometry.ts';
import { linkItems } from './task-links.ts';
import { effortOf, trackStatus, validEffort } from './task-history.ts';
import { getEvent, isDay, listEvents } from './events.ts';
import type { ItemRef } from './task-links.ts';
import { createReport, listReports, mayDeleteReport, reportOut, reportRow, updateReport } from './reports.ts';
import type { ReportRow } from './reports.ts';
import { conflictText, listPages, movePage, notebookCards, PageConflict, pageDoc, pageInfo, pageRow, pageTrash, pageUrl, seedNotebook, updatePage } from './pages.ts';
import type { PageRow, PageWho } from './pages.ts';
import { factsFor, readFacts, reportDoc } from './report-doc.ts';
import { sendReportFile } from './report-render.ts';
import { statsPerPerson } from './stats.ts';
import { BOARD_KINDS, ITEM_TYPES, NOTEBOOK_TEMPLATES, PAGE_LIMITS, PRIORITIES, REPORT_KINDS, REPORT_LIMITS, SPRINT_STATUSES, TASK_STATUSES } from '../shared/types.ts';
import type { TeamRole } from '../shared/types.ts';
import type { AiProposal, Item, Task, TeamEvent } from '../shared/types.ts';

// Was ein API-Schlüssel darf und wem er gehört. Die REST-Routen hier und der MCP-Zugang (mcp.ts) arbeiten beide damit –
// die eigentlichen Aktionen stehen deshalb als Funktionen mit `t: TokenCtx` in dieser Datei, die Routen sind nur die Hülle.
// Meldet sich eine KI mit dem Konto einer Person an (OAuth, oauth.ts), stehen auch `userId` und `actor` drin.
export interface TokenCtx {
  id: string; name: string; teamId: string; teamName: string; canDelete: boolean;
  /** Für wen die KI handelt (eigener KI-Zugang); null bei Team-Schlüsseln */
  userId?: string | null;
  /** Name fürs Aktivitäts-Protokoll, z. B. „Claude (Anna)“ (oauth.ts → aiActorName) */
  actor?: string;
  /** Sprache der Anfrage (req.lang) – für Fehlermeldungen an den Aufrufer; Standard Englisch */
  lang?: string;
}
const ctx = (res: Response) => res.locals.token as TokenCtx;
/** Name fürs Aktivitäts-Protokoll */
export const actorOf = (t: TokenCtx) => t.actor ?? `${t.name} (API)`;
const actor = (res: Response) => actorOf(ctx(res));

export const v1 = express.Router();
v1.use(express.json({ limit: '1mb' }));

// ───────── Selbstauskunft: ohne Schlüssel, ohne Daten des Teams ─────────
// Ein System, das nur die Adresse kennt, findet hier heraus, was die API kann und wie es sich anmeldet.

const docsLimit = (req: Request) => {
  if (!rateLimit(`v1docs:${req.ip}`, 120, 60_000)) fail(429, tr(req.lang, 'api:errors.tooManyRequests'));
};
v1.get('/endpoints', (req, res) => {
  docsLimit(req);
  res.json(endpointList(originOf(req)));
});
v1.get('/openapi.json', (req, res) => {
  docsLimit(req);
  res.json(openApi(originOf(req)));
});

/** Prüft den API-Schlüssel einer Anfrage (Kopf „Authorization: Bearer qb_…“ oder „X-API-Key“). Wirft 401 bzw. 429. */
export function authenticate(req: Request): TokenCtx {
  const header = req.headers.authorization || '';
  const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : String(req.headers['x-api-key'] || '');
  if (!raw) fail(401, tr(req.lang, 'api:errors.keyMissing'));
  const row = get<any>(
    `SELECT k.id, k.name, k.team_id, k.last_used_at, k.can_delete, t.name AS team_name
     FROM api_tokens k JOIN teams t ON t.id = k.team_id WHERE k.token_hash = ?`,
    crypto.createHash('sha256').update(raw).digest('hex'),
  );
  if (!row) fail(401, tr(req.lang, 'api:errors.keyInvalid'));
  if (!rateLimit(`v1:${row.id}`, 240, 60_000)) fail(429, tr(req.lang, 'api:errors.rateLimit', { max: 240 }));
  const now = Date.now();
  if (!row.last_used_at || now - row.last_used_at > 60_000) run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now, row.id);
  // Damit die Adressen in den Antworten auch dann stimmen, wenn seit dem Start noch niemand im Browser war
  rememberOrigin(originOf(req));
  return { id: row.id, name: row.name, teamId: row.team_id, teamName: row.team_name, canDelete: !!row.can_delete, lang: req.lang };
}

v1.use((req, res, next) => {
  res.locals.token = authenticate(req);
  next();
});

const idParam = (req: Request, name: string): string => {
  const v = String(req.params[name] ?? '');
  if (!ID_RE.test(v)) fail(404, tr(req.lang, 'api:errors.notFound'));
  return v;
};

function boardsOf(teamId: string) {
  const cards = notebookCards(teamId);
  return all<any>(
    `SELECT b.id, b.name, b.description, b.kind, b.updated_at,
       (SELECT COUNT(*) FROM items i WHERE i.board_id = b.id) AS item_count
     FROM boards b WHERE b.team_id = ? ORDER BY b.created_at`,
    teamId,
  ).map((b) => ({
    id: b.id, name: b.name, description: b.description, kind: b.kind === 'notebook' ? 'notebook' : 'canvas',
    // Notizbücher bestehen aus Seiten (GET /boards/:boardId/pages), freie Flächen aus Elementen
    ...(b.kind === 'notebook' ? { pageCount: cards.get(b.id)?.count ?? 0 } : { itemCount: b.item_count }),
    updatedAt: b.updated_at,
    url: appUrl(`/t/${teamId}/b/${b.id}`),
  }));
}

/** Aufgabe in einer Form, mit der ein Bot ohne weitere Abfragen arbeiten kann. */
function taskOut(t: Task, people: Map<string, any>, sprints: Map<string, string>, lang: string) {
  const who = t.assigneeId ? people.get(t.assigneeId) : null;
  return {
    id: t.id, title: t.title, description: t.description, status: t.status, statusLabel: tr(lang, `api:taskStatus.${t.status}`),
    priority: t.priority, label: t.label, dueDate: t.dueDate,
    assignee: who ? { username: who.username, displayName: who.display_name } : null,
    sprint: t.sprintId ? { id: t.sprintId, name: sprints.get(t.sprintId) ?? '' } : null,
    references: t.refs.map((r) => ({ boardId: r.boardId, itemId: r.itemId, title: r.title, type: r.type, board: r.boardName, url: appUrl(`/t/${t.teamId}/b/${r.boardId}?item=${r.itemId}`) })),
    effort: t.effort, startedAt: t.startedAt, doneAt: t.doneAt, ...(t.doneGuess ? { doneAtGuessed: true } : {}),
    createdAt: t.createdAt, updatedAt: t.updatedAt,
    url: appUrl(`/t/${t.teamId}/tasks`),
  };
}
function lookups(teamId: string) {
  const people = new Map<string, any>();
  for (const u of all<any>(
    'SELECT u.id, u.username, u.display_name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?', teamId,
  )) people.set(u.id, u);
  const sprints = new Map<string, string>();
  for (const s of all<any>('SELECT id, name FROM sprints WHERE team_id = ?', teamId)) sprints.set(s.id, s.name);
  return { people, sprints };
}

// ───────── Überblick ─────────

v1.get('/', (_req, res) => {
  const t = ctx(res);
  res.json({
    team: { id: t.teamId, name: t.teamName, url: appUrl(`/t/${t.teamId}`) },
    boards: boardsOf(t.teamId),
    endpoints: endpointLines(),
    docs: appUrl('/api/v1/endpoints'),
    openapi: appUrl('/api/v1/openapi.json'),
    mcp: appUrl('/mcp'),
  });
});

v1.get('/members', (_req, res) => {
  const rows = all<any>(
    `SELECT u.username, u.display_name, m.role, m.job_roles FROM team_members m JOIN users u ON u.id = m.user_id
     WHERE m.team_id = ? ORDER BY m.joined_at`, ctx(res).teamId,
  );
  res.json({
    members: rows.map((m) => {
      let jobRoles: string[] = [];
      try { jobRoles = JSON.parse(m.job_roles); } catch { /* leer */ }
      return { username: m.username, displayName: m.display_name, role: m.role, jobRoles };
    }),
  });
});

v1.get('/boards', (_req, res) => {
  res.json({ boards: boardsOf(ctx(res).teamId) });
});

const jsonBody = (req: Request, schema: unknown): Record<string, any> => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) fail(400, tr(req.lang, 'api:errors.bodyNotObject'));
  const invalid = checkInput(schema, body, 'body', req.lang);
  if (invalid) fail(400, invalid);
  return body;
};

const BOARD_BODY = {
  type: 'object',
  properties: { name: { type: 'string' }, description: { type: 'string' }, color: { type: 'string', enum: HUES } },
  additionalProperties: false,
};
/** Beim Anlegen zusätzlich: freie Fläche oder Notizbuch, und für Notizbücher die ersten Seiten */
const BOARD_CREATE_BODY = {
  ...BOARD_BODY,
  properties: { ...BOARD_BODY.properties, kind: { type: 'string', enum: [...BOARD_KINDS] }, template: { type: 'string', enum: [...NOTEBOOK_TEMPLATES] } },
};

export function createBoard(t: TokenCtx, b: Record<string, any>) {
  const name = str(b.name, 60);
  if (!name) fail(400, tr(t.lang, 'api:errors.boardNameMissing'));
  if (get<{ n: number }>('SELECT COUNT(*) AS n FROM boards WHERE team_id = ?', t.teamId)!.n >= 200) fail(400, tr(t.lang, 'api:errors.tooManyBoards', { max: 200 }));
  const id = nanoid(12);
  const now = Date.now();
  const kind = oneOf(b.kind, BOARD_KINDS, 'canvas');
  tx(() => {
    run(
      'INSERT INTO boards (id, team_id, name, icon, color, description, kind, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)',
      id, t.teamId, name, kind === 'notebook' ? 'notebook' : 'map', oneOf(b.color, HUES, 'yellow'), str(b.description, 200), kind, now, now,
    );
    // Ein neues Notizbuch bekommt erste Seiten aus der Vorlage – in der Sprache der Anfrage
    if (kind === 'notebook') seedNotebook({ id, team_id: t.teamId, name, kind }, oneOf(b.template, NOTEBOOK_TEMPLATES, 'blank'), { userId: t.userId ?? null, actor: actorOf(t), ai: true, lang: t.lang });
  });
  notifyTeam(t.teamId, 'boards');
  logActivity({
    teamId: t.teamId, category: 'boards', kind: 'board.created', boardId: id, actor: actorOf(t), userId: t.userId ?? null,
    lang: t.lang, i18n: t18(kind === 'notebook' ? 'server-content:activity.notebookCreated' : 'server-content:activity.boardCreated', { board: name }), path: `/t/${t.teamId}/b/${id}`, color: COLORS.info,
  });
  return boardsOf(t.teamId).find((x) => x.id === id)!;
}

export function updateBoard(board: any, b: Record<string, any>) {
  const name = b.name !== undefined ? str(b.name, 60) || board.name : board.name;
  run(
    'UPDATE boards SET name = ?, color = ?, description = ? WHERE id = ?',
    name, oneOf(b.color, HUES, board.color), b.description !== undefined ? str(b.description, 200) : board.description, board.id,
  );
  notifyTeam(board.team_id, 'boards');
  return boardsOf(board.team_id).find((x) => x.id === board.id)!;
}

v1.post('/boards', (req, res) => {
  res.status(201).json({ board: createBoard(ctx(res), jsonBody(req, BOARD_CREATE_BODY)) });
});

v1.patch('/boards/:boardId', (req, res) => {
  const board = boardOfTeam(req, res);
  res.json({ board: updateBoard(board, jsonBody(req, BOARD_BODY)) });
});

// ───────── Aufgaben ─────────

/** Liste von Element-Verweisen aus dem Body: [{ boardId, itemId }]. Beim Lösen darf boardId fehlen. */
function itemRefs(lang: string, v: unknown, field: string, boardOptional = false): ItemRef[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 100) fail(400, tr(lang, 'api:errors.refsList', { field, max: 100 }));
  return (v as any[]).map((r, i) => {
    const boardId = typeof r?.boardId === 'string' ? r.boardId : '';
    const itemId = typeof r?.itemId === 'string' ? r.itemId : '';
    if (!itemId || (!boardId && !boardOptional)) fail(400, tr(lang, 'api:errors.refNeedsIds', { field: `${field}[${i}]` }));
    return { boardId, itemId };
  });
}

v1.get('/tasks', (req, res) => {
  const { teamId } = ctx(res);
  const refs = refsByTask(teamId);
  let tasks = all<any>('SELECT * FROM tasks WHERE team_id = ? ORDER BY position, created_at', teamId).map((t) => toTask(t, refs.get(t.id)));
  const q = req.query;
  if (typeof q.status === 'string') {
    const wanted = q.status === 'open' ? ['backlog', 'todo', 'doing', 'review'] : q.status.split(',').map((s) => s.trim());
    tasks = tasks.filter((t) => wanted.includes(t.status));
  }
  if (typeof q.sprint === 'string') {
    const sid = q.sprint === 'none' ? null : sprintRef(teamId, q.sprint);
    tasks = q.sprint === 'none' ? tasks.filter((t) => !t.sprintId) : tasks.filter((t) => sid !== null && t.sprintId === sid);
  }
  if (typeof q.assignee === 'string') {
    const uid = memberByUsername(teamId, q.assignee);
    tasks = tasks.filter((t) => uid !== null && t.assigneeId === uid);
  }
  if (typeof q.label === 'string') tasks = tasks.filter((t) => t.label.toLowerCase() === String(q.label).toLowerCase());
  const { people, sprints } = lookups(teamId);
  res.json({ tasks: tasks.map((t) => taskOut(t, people, sprints, req.lang)) });
});

// Aufgaben als Datei: Überblick (offen, fertig, niemandem zugewiesen, überfällig, je Person) und alle Aufgaben in Gruppen
v1.get('/tasks/export', async (req, res) => {
  const t = ctx(res);
  if (!rateLimit(`v1export:${t.id}`, 20, 60_000)) fail(429, tr(req.lang, 'api:errors.tooManyExports', { max: 20 }));
  await sendTaskExport(res, t.teamId, req.query, actorOf(t), originOf(req));
});

v1.get('/sprints', (_req, res) => {
  const { teamId } = ctx(res);
  const sprints = all<any>('SELECT * FROM sprints WHERE team_id = ? ORDER BY created_at', teamId).map(toSprint);
  res.json({
    sprints: sprints.map((s) => {
      const c = get<any>(
        "SELECT COUNT(*) AS total, SUM(status = 'done') AS done FROM tasks WHERE team_id = ? AND sprint_id = ?", teamId, s.id,
      );
      return { id: s.id, name: s.name, goal: s.goal, startDate: s.startDate, endDate: s.endDate, status: s.status, tasksTotal: c.total, tasksDone: c.done ?? 0 };
    }),
  });
});

v1.post('/tasks', (req, res) => {
  const { teamId } = ctx(res);
  const b = req.body ?? {};
  const title = str(b.title, 200);
  if (!title) fail(400, tr(req.lang, 'api:errors.taskTitleMissing'));
  const status = oneOf(b.status, TASK_STATUSES, 'backlog');
  if (!validEffort(b.effort)) fail(400, tr(req.lang, 'api:errors.effortInvalid'));
  const id = nanoid(12);
  const now = Date.now();
  const max = get<{ p: number | null }>('SELECT MAX(position) AS p FROM tasks WHERE team_id = ? AND status = ?', teamId, status)!.p ?? 0;
  run(
    `INSERT INTO tasks (id, team_id, board_id, sprint_id, title, description, status, priority, assignee_id, label,
       due_date, position, created_by, created_at, updated_at, effort)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    id, teamId, sprintRef(teamId, b.sprint), title, str(b.description, 5000), status, oneOf(b.priority, PRIORITIES, 'medium'),
    memberByUsername(teamId, b.assignee), str(b.label, 30), optDate(b.dueDate), max + 1, now, now, effortOf(b.effort),
  );
  numberTask(teamId, id);
  trackStatus(teamId, id, null, status, { userId: null, actor: actor(res) }, now);
  recordTaskChange({ teamId, userId: ctx(res).userId ?? null, actor: actor(res), tool: 'POST /tasks' }, id, null);
  const notes = linkItems(teamId, id, itemRefs(req.lang, b.items, 'items'), null).notes;
  notifyTeam(teamId, 'tasks');
  logActivity({
    teamId, category: 'tasks', kind: 'task.created', actor: actor(res), lang: req.lang,
    i18n: t18('server-content:activity.taskCreated', { title, status: t18(`server-content:activity.status.${status}`) }),
    meta: { taskId: id }, path: `/t/${teamId}/tasks`,
  });
  const { people, sprints } = lookups(teamId);
  res.status(201).json({ task: taskOut(toTask(get('SELECT * FROM tasks WHERE id = ?', id), refsByTask(teamId, id).get(id)), people, sprints, req.lang), ...(notes.length ? { notes } : {}) });
});

v1.patch('/tasks/:taskId', (req, res) => {
  const { teamId } = ctx(res);
  const t = get<any>('SELECT * FROM tasks WHERE id = ? AND team_id = ?', idParam(req, 'taskId'), teamId);
  if (!t) fail(404, tr(req.lang, 'api:errors.taskNotFound'));
  const b = req.body ?? {};
  const has = (k: string) => b[k] !== undefined;
  const title: string = has('title') ? str(b.title, 200) || t.title : t.title;
  const status = oneOf(b.status, TASK_STATUSES, t.status);
  let position = t.position;
  if (status !== t.status) {
    position = (get<{ p: number | null }>('SELECT MAX(position) AS p FROM tasks WHERE team_id = ? AND status = ?', teamId, status)!.p ?? 0) + 1;
  }
  if (!validEffort(b.effort)) fail(400, tr(req.lang, 'api:errors.effortInvalid'));
  run(
    `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, label = ?, due_date = ?,
       sprint_id = ?, position = ?, updated_at = ?, effort = ? WHERE id = ?`,
    title,
    has('description') ? str(b.description, 5000) : t.description,
    status,
    oneOf(b.priority, PRIORITIES, t.priority),
    has('assignee') ? memberByUsername(teamId, b.assignee) : t.assignee_id,
    has('label') ? str(b.label, 30) : t.label,
    has('dueDate') ? optDate(b.dueDate) : t.due_date,
    has('sprint') ? sprintRef(teamId, b.sprint) : t.sprint_id,
    position, Date.now(), effortOf(b.effort, t.effort ?? null), t.id,
  );
  trackStatus(teamId, t.id, t.status, status, { userId: null, actor: actor(res) });
  recordTaskChange({ teamId, userId: ctx(res).userId ?? null, actor: actor(res), tool: 'PATCH /tasks' }, t.id, t);
  const notes = [
    ...linkItems(teamId, t.id, itemRefs(req.lang, b.linkItems, 'linkItems'), null).notes,
    ...linkItems(teamId, t.id, itemRefs(req.lang, b.unlinkItems, 'unlinkItems', true), null, true).notes,
  ];
  notifyTeam(teamId, 'tasks');
  if (status !== t.status) {
    logActivity({
      teamId, category: 'tasks', kind: status === 'done' ? 'task.done' : 'task.status', actor: actor(res), lang: req.lang,
      i18n: status === 'done'
        ? t18('server-content:activity.taskDone', { title })
        : t18('server-content:activity.taskMoved', { title, status: t18(`server-content:activity.status.${status}`) }),
      meta: { taskId: t.id }, path: `/t/${teamId}/tasks`, color: status === 'done' ? COLORS.ok : COLORS.accent,
    });
  }
  const { people, sprints } = lookups(teamId);
  res.json({ task: taskOut(toTask(get('SELECT * FROM tasks WHERE id = ?', t.id), refsByTask(teamId, t.id).get(t.id)), people, sprints, req.lang), ...(notes.length ? { notes } : {}) });
});

// ───────── Zeitstrahl und Ereignisse ─────────

/** Ein Ereignis aus dem Körper einer REST-Anfrage (camelCase wie die übrige API) in die Werkzeug-Eingabe übersetzen. */
const EVENT_BODY = {
  type: 'object',
  properties: {
    title: { type: 'string' }, date: { type: 'string' }, endDate: { type: ['string', 'null'] }, kind: { type: 'string' },
    color: { type: 'string' }, description: { type: 'string' },
  },
  additionalProperties: false,
};
const eventInput = (b: Record<string, any>) => ({
  ...(b.title !== undefined ? { title: b.title } : {}), ...(b.date !== undefined ? { date: b.date } : {}),
  ...(b.endDate !== undefined ? { end_date: b.endDate ?? '' } : {}), ...(b.kind !== undefined ? { kind: b.kind } : {}),
  ...(b.color !== undefined ? { color: b.color } : {}), ...(b.description !== undefined ? { description: b.description } : {}),
});
const eventOut = (e: TeamEvent) => ({
  id: e.id, title: e.title, kind: e.kind, date: e.date, endDate: e.endDate, color: e.color, description: e.description,
  createdAt: e.createdAt, updatedAt: e.updatedAt, url: appUrl(`/t/${e.teamId}/tasks`),
});

v1.get('/structure', (req, res) => {
  const { teamId } = ctx(res);
  const info = getStructure(teamId, req.lang);
  const usage = structureUsage(teamId);
  // Auswahl-Felder mit `labels` (Wert → Text in der Sprache der Anfrage); `options` bleiben die gespeicherten Werte
  const { review_after_days: reviewAfterDays, ...brief } = withOptionLabels(structureBrief(info.structure), req.lang);
  res.json({
    ...brief,
    kinds: brief.kinds.map((x) => ({ ...x, inUse: usage.kinds[x.id] ?? 0 })),
    relations: brief.relations.map((x) => ({ ...x, inUse: usage.relations[x.id] ?? 0 })),
    statuses: brief.statuses.map((x) => ({ ...x, inUse: usage.statuses[x.id] ?? 0 })),
    reviewAfterDays,
    version: info.version,
  });
});

// Projekt-Briefing: der Überblick über das ganze Projekt in einem Aufruf – als JSON oder als Markdown
v1.get('/briefing', async (req, res) => {
  const q = req.query;
  const boardId = typeof q.boardId === 'string' && q.boardId ? q.boardId : '';
  const { markdown, ...data } = await callTool(res, 'get_briefing', boardId ? { board_id: boardId } : {}, '');
  if (q.format === 'text') {
    res.type('text/markdown; charset=utf-8').send(markdown);
    return;
  }
  res.json(data);
});

// Code aus dem verbundenen GitHub-Repo: Dateiliste und einzelne Dateien – nur lesen, ohne Geheimnisse
v1.get('/code/files', async (req, res) => {
  const q = req.query;
  const input: Record<string, unknown> = {};
  for (const k of ['dir', 'search', 'repo', 'ref'] as const) if (typeof q[k] === 'string' && (q[k] as string).trim()) input[k] = q[k];
  if (q.limit !== undefined) input.limit = Math.min(500, Math.max(1, Math.floor(Number(q.limit)) || 200));
  res.json(await callTool(res, 'list_code', input, ''));
});
v1.get('/code/map', async (req, res) => {
  const q = req.query;
  const input: Record<string, unknown> = {};
  for (const k of ['path', 'search', 'repo', 'branch'] as const) if (typeof q[k] === 'string' && (q[k] as string).trim()) input[k] = q[k];
  // Neben den Daten auch der lesbare Text – für KIs ist er die sparsamste Form
  const out = await runTool('get_code_map', input, toolCtxOf(ctx(res), ''));
  if (out.fatal) fail(500, tr(req.lang, 'api:errors.serverError'));
  if (out.error) fail(400, typeof out.content === 'string' ? out.content : tr(req.lang, 'api:errors.requestFailed'));
  res.json({ text: typeof out.content === 'string' ? out.content : '', ...(out.data as Record<string, unknown>) });
});
v1.get('/code/file', async (req, res) => {
  const q = req.query;
  const input: Record<string, unknown> = { path: typeof q.path === 'string' ? q.path : '' };
  for (const k of ['repo', 'ref'] as const) if (typeof q[k] === 'string' && (q[k] as string).trim()) input[k] = q[k];
  for (const k of ['from', 'to'] as const) if (q[k] !== undefined && Number(q[k]) > 0) input[k] = Math.floor(Number(q[k]));
  if (!input.path) fail(400, tr(req.lang, 'api:errors.pathMissing'));
  res.json(await callTool(res, 'read_code', input, ''));
});
// Die Repos des Projekts: Kurzname, Rolle, Zweck, Stand der Landkarte, wie sie zusammenhängen (mit branches=1 auch Branches)
v1.get('/code/repos', async (req, res) => {
  const q = req.query;
  const input: Record<string, unknown> = {};
  if (q.branches === '1' || q.branches === 'true') input.branches = true;
  if (Number(q.task) > 0) input.task = Math.floor(Number(q.task));
  const out = await runTool('list_repos', input, toolCtxOf(ctx(res), ''));
  if (out.fatal) fail(500, tr(req.lang, 'api:errors.serverError'));
  if (out.error) fail(400, typeof out.content === 'string' ? out.content : tr(req.lang, 'api:errors.requestFailed'));
  res.json({ text: typeof out.content === 'string' ? out.content : '', ...(out.data as Record<string, unknown>) });
});
// Rolle und Zweck eines Repos beschreiben (Kurzname, Haupt-Repo, Auswahl und KI-Zugriff nur Admins in der App)
v1.patch('/code/repos/:repo', async (req, res) => {
  const input: Record<string, unknown> = { repo: str(req.params.repo, 200) };
  for (const k of ['role', 'about'] as const) if (typeof req.body?.[k] === 'string') input[k] = req.body[k];
  res.json(await callTool(res, 'update_repo', input, ''));
});

// Statistik: dieselben Zahlen wie in der App; Filter from, to, assignee (Nutzername), sprint, label, boardId
v1.get('/stats', async (req, res) => {
  const q = req.query;
  const input: Record<string, unknown> = {};
  for (const k of ['from', 'to', 'assignee', 'sprint', 'label'] as const) if (typeof q[k] === 'string' && (q[k] as string).trim()) input[k] = q[k];
  if (typeof q.boardId === 'string' && q.boardId) input.board_id = q.boardId;
  res.json(await callTool(res, 'get_stats', input, ''));
});

// Datei → Baustein: wozu gehört eine Datei aus dem Code?
v1.get('/lookup', async (req, res) => {
  const paths = csv(req.query.path);
  if (!paths.length) fail(400, tr(req.lang, 'api:errors.pathsMissing'));
  const repo = str(req.query.repo, 200);
  res.json(await callTool(res, 'lookup_file', { paths: paths.slice(0, 10), ...(repo && { repo }) }, ''));
});

// Projektkarte fürs Repo (PROJECT_MAP.md) als Markdown – mit repo nur die Verweise in dieses Repo
v1.get('/project-map', async (req, res) => {
  const repo = str(req.query.repo, 200);
  const { markdown } = await callTool(res, 'get_project_map', repo ? { repo } : {}, '');
  res.type('text/markdown; charset=utf-8').send(markdown);
});

// Suche über alle Bereiche: Text, Art, Status
v1.get('/search', async (req, res) => {
  const q = req.query;
  const input: Record<string, unknown> = {};
  if (typeof q.text === 'string' && q.text.trim()) input.text = q.text;
  const roles = csv(q.roles);
  if (roles.length) input.roles = roles;
  if (typeof q.state === 'string' && q.state.trim()) input.state = q.state;
  if (typeof q.boardId === 'string' && q.boardId) input.board_id = q.boardId;
  if (q.limit !== undefined) input.limit = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || 30));
  res.json(await callTool(res, 'search_items', input, ''));
});

// Wissensgraph: Überblick, Umgebung eines Elements (focus) oder Weg zwischen zweien (focus + to) – als JSON oder Markdown
v1.get('/graph', async (req, res) => {
  if (!rateLimit(`v1graph:${ctx(res).id}`, 30, 60_000)) fail(429, tr(req.lang, 'api:errors.rateLimit', { max: 30 }));
  const q = req.query;
  const input: Record<string, unknown> = {};
  for (const k of ['focus', 'to', 'scope'] as const) if (typeof q[k] === 'string' && (q[k] as string).trim()) input[k] = (q[k] as string).trim();
  if (typeof q.boardId === 'string' && q.boardId) input.board_id = q.boardId;
  const roles = csv(q.roles);
  if (roles.length) input.roles = roles;
  if (q.depth !== undefined) input.depth = Math.min(3, Math.max(1, Math.floor(Number(q.depth)) || 1));
  if (q.limit !== undefined) input.limit = Math.min(2000, Math.max(1, Math.floor(Number(q.limit)) || 200));
  if (q.directed === 'true' || q.directed === '1') input.directed = true;
  if (q.sameName === 'false' || q.sameName === '0') input.same_name = false;
  const { markdown, ...data } = await callTool(res, 'get_knowledge_graph', input, '');
  if (q.format === 'text') {
    res.type('text/markdown; charset=utf-8').send(markdown);
    return;
  }
  sendJson(req, res, data);
});

// „Hier arbeite ich gerade“: Markierungen lesen, setzen und die eigenen beenden
v1.get('/marks', (req, res) => {
  res.json({ marks: activeMarks(ctx(res).teamId).map((m) => ({ ...m, text: markLine(m, req.lang) })) });
});
v1.post('/marks', async (req, res) => {
  const b = req.body ?? {};
  const input: Record<string, unknown> = { note: b.note };
  if (b.boardId) input.board_id = String(b.boardId);
  if (b.itemId) input.item_id = String(b.itemId);
  if (b.taskId) input.task_id = String(b.taskId);
  if (b.minutes !== undefined) input.minutes = Math.round(Number(b.minutes)) || undefined;
  res.status(201).json(await callTool(res, 'mark_working', input, ''));
});
v1.post('/marks/end', async (req, res) => {
  const id = typeof req.body?.id === 'string' && req.body.id ? { mark_id: req.body.id } : {};
  res.json(await callTool(res, 'end_working', id, ''));
});

v1.get('/timeline', async (req, res) => {
  const q = req.query;
  res.json(await callTool(res, 'list_timeline', { ...(typeof q.from === 'string' ? { from: q.from } : {}), ...(typeof q.to === 'string' ? { to: q.to } : {}) }, ''));
});

v1.get('/events', (req, res) => {
  const q = req.query;
  if (typeof q.from === 'string' && !isDay(q.from)) fail(400, tr(req.lang, 'api:errors.dateInvalid', { field: 'from' }));
  if (typeof q.to === 'string' && !isDay(q.to)) fail(400, tr(req.lang, 'api:errors.dateInvalid', { field: 'to' }));
  res.json({ events: listEvents(ctx(res).teamId, typeof q.from === 'string' ? q.from : null, typeof q.to === 'string' ? q.to : null).map(eventOut) });
});

v1.post('/events', async (req, res) => {
  const body = jsonBody(req, EVENT_BODY);
  if (!body.title || !body.date) fail(400, tr(req.lang, 'api:errors.eventIncomplete'));
  const data = await callTool(res, 'save_events', { events: [eventInput(body)] }, '');
  res.status(201).json({ event: eventOut(getEvent(data.saved[0].id)!) });
});

v1.patch('/events/:eventId', async (req, res) => {
  const id = idParam(req, 'eventId');
  const ev = getEvent(id);
  if (!ev || ev.teamId !== ctx(res).teamId) fail(404, tr(req.lang, 'api:errors.eventNotFound'));
  const data = await callTool(res, 'save_events', { events: [{ id, ...eventInput(jsonBody(req, EVENT_BODY)) }] }, '');
  res.json({ event: eventOut(getEvent(data.saved[0].id)!) });
});

v1.delete('/events/:eventId', async (req, res) => {
  if (!ctx(res).canDelete) {
    fail(403, tr(req.lang, 'api:errors.noDeletePermission'));
  }
  const id = idParam(req, 'eventId');
  const ev = getEvent(id);
  if (!ev || ev.teamId !== ctx(res).teamId) fail(404, tr(req.lang, 'api:errors.eventNotFound'));
  res.json(await callTool(res, 'delete_events', { ids: [id] }, ''));
});

// ───────── Aktivität ─────────

v1.get('/activity', (req, res) => {
  const { teamId } = ctx(res);
  // Schlüssel sind KI-Zugänge: Einträge, die ein für KIs gesperrtes Repo nennen, fallen weg (wie bei get_activity)
  const want = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
  const rows = activityRows(teamId, {
    limit: Math.min(200, want + 40),
    since: Number(req.query.since) || undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
  }).filter(aiActivityFilter(teamId)).slice(0, want);
  res.json({
    activity: rows.map((a) => ({
      id: a.id, category: a.category, kind: a.kind, actor: a.actor, text: activityTextOf(req.lang, a.text, a.meta),
      summary: `${a.actor} ${activityTextOf(req.lang, a.text, a.meta)}`,
      createdAt: a.createdAt, url: a.meta.path ? appUrl(String(a.meta.path)) : null,
    })),
  });
});

// ───────── Berichte ─────────
// Eingefrorene Momentaufnahmen (server/reports.ts): dieselben Funktionen, Grenzen und Ratenbremsen wie in der App, bei MCP
// und im Chat. Fehlermeldungen kommen hier in der Sprache der Anfrage (die Werkzeuge antworten KIs immer englisch).

const REPORT_CREATE_BODY = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: [...REPORT_KINDS] },
    sprint: { type: 'string' },
    week: { type: 'string' },
    title: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['kind'],
  additionalProperties: false,
};
const REPORT_UPDATE_BODY = { type: 'object', properties: { title: { type: 'string' }, note: { type: 'string' } }, additionalProperties: false };
/** Formate von GET /reports/:reportId – json ist der Standard. */
const REPORT_V1_FORMATS = ['json', 'md', 'pdf'] as const;

/** Rolle der Person hinter einer persönlichen KI-Verbindung (bei Team-Schlüsseln null). */
const personRole = (t: TokenCtx): TeamRole | null => (t.userId ? roleIn(t.teamId, t.userId) : null);
/** Darf dieser Zugang den Bericht löschen? Lösch-Erlaubnis – und bei einer persönlichen Verbindung zusätzlich das Recht der Person. */
const canOf = (row: ReportRow, t: TokenCtx, role: TeamRole | null) =>
  ({ delete: t.canDelete && (!t.userId || mayDeleteReport(row, t.userId, role)) });
const reportWho = (t: TokenCtx, lang: string) => ({ userId: t.userId ?? null, actor: actorOf(t), via: 'api' as const, lang });
const v1Bad = (message: string): never => fail(400, message);

function reportOfTeam(req: Request, t: TokenCtx): ReportRow {
  const row = reportRow(t.teamId, idParam(req, 'reportId'));
  if (!row) fail(404, tr(req.lang, 'api:errors.reportNotFound'));
  return row!;
}

v1.get('/reports', (req, res) => {
  const t = ctx(res);
  const q = req.query;
  if (q.kind !== undefined && q.kind !== '' && !REPORT_KINDS.includes(q.kind as never)) fail(400, tr(req.lang, 'server-errors:report.kind', { values: REPORT_KINDS.join(', ') }));
  const { rows, more } = listReports(t.teamId, { kind: q.kind, limit: q.limit, before: q.before });
  const role = personRole(t);
  res.json({ reports: rows.map((r) => reportOut(r, localeOf(req), canOf(r, t, role))), more });
});

v1.post('/reports', (req, res) => {
  const t = ctx(res);
  const body = jsonBody(req, REPORT_CREATE_BODY);
  // Derselbe Topf wie das Werkzeug create_report (MCP) und die App: 20 pro Minute und Person bzw. Schlüssel – bei
  // Team-Schlüsseln nach der Kennung, nicht nach dem Namen (zwei Schlüssel „CI“ bremsen sich sonst gegenseitig)
  if (!rateLimit(`report:${t.teamId}:${t.userId ?? `key:${t.id}`}`, REPORT_LIMITS.createPerMinute, 60_000)) fail(429, tr(req.lang, 'server-errors:report.rateLimit'));
  const row = createReport(t.teamId, body, reportWho(t, req.lang), v1Bad, req.lang);
  res.status(201).json({ report: reportOut(row, localeOf(req), canOf(row, t, personRole(t))), doc: reportDoc(row, readFacts(row), localeOf(req), statsPerPerson(t.teamId)) });
});

v1.get('/reports/:reportId', async (req, res) => {
  const t = ctx(res);
  const row = reportOfTeam(req, t);
  const raw = req.query.format;
  const format = raw === undefined || raw === '' ? 'json' : REPORT_V1_FORMATS.find((f) => f === raw);
  if (!format) fail(400, tr(req.lang, 'server-content:export.errors.format', { values: REPORT_V1_FORMATS.join(', ') }));
  if (format === 'json') {
    // Statistik pro Person aus: keine Zahlen je Person – auch nicht in den Rohdaten alter Berichte
    const perPerson = statsPerPerson(t.teamId);
    const facts = factsFor(row, perPerson);
    res.json({ report: reportOut(row, localeOf(req), canOf(row, t, personRole(t))), facts, doc: reportDoc(row, facts, localeOf(req), perPerson) });
    return;
  }
  // Dateien rechnen ist teurer – derselbe Topf wie /tasks/export und /boards/:boardId/export
  if (!rateLimit(`v1export:${t.id}`, 20, 60_000)) fail(429, tr(req.lang, 'api:errors.tooManyExports', { max: 20 }));
  await sendReportFile(res, row, format!, localeOf(req), t.teamName);
});

v1.patch('/reports/:reportId', (req, res) => {
  const t = ctx(res);
  const row = reportOfTeam(req, t);
  const next = updateReport(row, jsonBody(req, REPORT_UPDATE_BODY), reportWho(t, req.lang), v1Bad, req.lang);
  res.json({ report: reportOut(next, localeOf(req), canOf(next, t, personRole(t))) });
});

v1.delete('/reports/:reportId', async (req, res) => {
  const t = ctx(res);
  if (!t.canDelete) fail(403, tr(req.lang, 'api:errors.noDeletePermission'));
  const row = reportOfTeam(req, t);
  if (t.userId && !mayDeleteReport(row, t.userId, personRole(t))) fail(403, tr(req.lang, 'server-errors:report.deleteNotAllowed'));
  await callTool(res, 'delete_reports', { ids: [row.id] }, '');
  res.json({ deleted: [reportOut(row, localeOf(req))] });
});

// ───────── Notizbücher: Seiten ─────────
// Lesen und Ändern direkt über server/pages.ts (Konflikte als 409 mit dem aktuellen Stand), Anlegen, Suchen, Löschen
// und Wiederherstellen über dieselben Werkzeuge wie MCP und Claude im Chat.

const PAGE_ITEM = {
  type: 'object',
  properties: { title: { type: 'string' }, body: { type: 'string' }, parent: { type: 'string' }, parent_index: { type: 'integer' }, after: { type: 'string' } },
  additionalProperties: false,
};
const PAGE_CREATE_BODY = {
  type: 'object',
  properties: { ...PAGE_ITEM.properties, pages: { type: 'array', items: PAGE_ITEM } },
  additionalProperties: false,
};
const PAGE_UPDATE_BODY = {
  type: 'object',
  properties: {
    title: { type: 'string' }, body: { type: 'string' }, append: { type: 'string' }, prepend: { type: 'string' },
    ifVersion: { type: 'integer' }, parent: { type: 'string' }, after: { type: 'string' },
  },
  additionalProperties: false,
};

/** Ein Notizbuch des Teams – eine freie Fläche ergibt 400, ein fremder oder unbekannter Bereich 404. */
function notebookOfTeam(req: Request, res: Response) {
  const board = boardOfTeam(req, res);
  if (board.kind !== 'notebook') fail(400, tr(req.lang, 'server-errors:page.notNotebook'));
  return board;
}

/** Eine Seite dieses Notizbuchs (nicht im Papierkorb) – sonst 404. */
function pageOfBoard(req: Request, res: Response, boardId: string): PageRow {
  const row = pageRow(ctx(res).teamId, idParam(req, 'pageId'));
  if (!row || row.board_id !== boardId) fail(404, tr(req.lang, 'server-errors:page.notFound'));
  return row!;
}

const pageV1 = (r: PageRow) => ({ ...pageDoc(r), url: pageUrl(r.team_id, r.board_id, r.id) || undefined });

v1.get('/boards/:boardId/pages', (req, res) => {
  const board = notebookOfTeam(req, res);
  const { teamId } = ctx(res);
  res.json({
    notebook: { id: board.id, name: board.name, url: appUrl(`/t/${teamId}/b/${board.id}`) },
    pages: listPages(board.id).map((r) => ({ ...pageInfo(r), url: pageUrl(teamId, board.id, r.id) || undefined })),
    trash: pageTrash(board.id),
  });
});

v1.post('/boards/:boardId/pages', async (req, res) => {
  const board = notebookOfTeam(req, res);
  const { pages, ...one } = jsonBody(req, PAGE_CREATE_BODY);
  // Eine Seite direkt im Körper oder mehrere unter `pages`
  const list = Array.isArray(pages) ? pages : [one];
  if (Array.isArray(pages) && Object.keys(one).length) fail(400, tr(req.lang, 'server-errors:page.pagesOrOne'));
  const data = await callTool(res, 'create_pages', { pages: list }, board.id);
  res.status(201).json(data);
});

v1.get('/pages/search', async (req, res) => {
  const q = req.query;
  const query = typeof q.q === 'string' ? q.q.trim() : '';
  if (!query) fail(400, tr(req.lang, 'server-errors:page.queryMissing'));
  const input: Record<string, unknown> = { query };
  if (typeof q.boardId === 'string' && q.boardId) input.board_id = q.boardId;
  if (q.limit !== undefined) input.limit = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || PAGE_LIMITS.searchHits));
  res.json(await callTool(res, 'search_pages', input, ''));
});

v1.get('/boards/:boardId/pages/:pageId', (req, res) => {
  const board = notebookOfTeam(req, res);
  const row = pageOfBoard(req, res, board.id);
  if (req.query.format === 'md') {
    res.type('text/markdown; charset=utf-8').send(`# ${row.title || tr(req.lang, 'server-content:notebook.untitled')}\n\n${row.body}\n`);
    return;
  }
  res.json({ page: pageV1(row) });
});

v1.patch('/boards/:boardId/pages/:pageId', (req, res) => {
  const t = ctx(res);
  const board = notebookOfTeam(req, res);
  let row = pageOfBoard(req, res, board.id);
  const b = jsonBody(req, PAGE_UPDATE_BODY);
  const who: PageWho = { userId: t.userId ?? null, actor: actorOf(t), ai: true, lang: req.lang };
  const edit = ['title', 'body', 'append', 'prepend'].some((k) => b[k] !== undefined);
  const move = b.parent !== undefined || b.after !== undefined;
  if (!edit && !move) fail(400, tr(req.lang, 'server-errors:page.nothingToChange'));
  try {
    if (edit) row = updatePage(row, { title: b.title, body: b.body, append: b.append, prepend: b.prepend, ifVersion: b.ifVersion }, who, v1Bad).row;
    else if (b.ifVersion !== undefined && b.ifVersion !== row.version) throw new PageConflict(row);
  } catch (e) {
    if (!(e instanceof PageConflict)) throw e;
    // Jemand war schneller: nichts gespeichert – der aktuelle Stand geht mit, damit der Aufrufer neu entscheiden kann
    res.status(409).json({ error: conflictText(req.lang, e.page.content_actor), page: pageV1(e.page) });
    return;
  }
  if (move) row = movePage(row, { parent: b.parent, after: b.after }, who, v1Bad);
  res.json({ page: pageV1(row) });
});

v1.delete('/boards/:boardId/pages/:pageId', async (req, res) => {
  const t = ctx(res);
  if (!t.canDelete) fail(403, tr(req.lang, 'api:errors.noDeletePermission'));
  const board = notebookOfTeam(req, res);
  const row = pageOfBoard(req, res, board.id);
  res.json(await callTool(res, 'delete_pages', { ids: [row.id] }, ''));
});

v1.post('/boards/:boardId/pages/:pageId/restore', async (req, res) => {
  const board = notebookOfTeam(req, res);
  const id = idParam(req, 'pageId');
  const inTrash = get<{ board_id: string }>('SELECT board_id FROM pages WHERE id = ? AND team_id = ? AND deleted_at IS NOT NULL', id, ctx(res).teamId);
  if (!inTrash || inTrash.board_id !== board.id) fail(404, tr(req.lang, 'server-errors:page.notInTrash'));
  res.json(await callTool(res, 'restore_page', { id }, ''));
});

/** Elemente gibt es nur auf freien Flächen – in einem Notizbuch wären sie unsichtbar. */
function canvasOnly(t: TokenCtx, board: { kind?: string }) {
  if (board.kind === 'notebook') fail(400, tr(t.lang, 'server-errors:page.notCanvas'));
}

// ───────── Bilder/Screenshots in einen Bereich hochladen ─────────

/** Freier Platz für das nächste per API hochgeladene Element: Reihen zu je fünf unterhalb des bisherigen Inhalts. */
function nextSlot(boardId: string): { x: number; y: number } {
  const rows = all<any>("SELECT type, x, y, w, h, json_extract(data, '$.via') AS via FROM items WHERE board_id = ?", boardId);
  if (!rows.length) return { x: 0, y: 0 };
  const viaApi = rows.filter((r) => r.via === 'api' && (r.type === 'image' || r.type === 'video' || r.type === 'file'));
  if (!viaApi.length) {
    return { x: Math.min(...rows.map((r) => r.x)), y: Math.max(...rows.map((r) => r.y + r.h)) + 140 };
  }
  const lastY = Math.max(...viaApi.map((r) => r.y));
  const row = viaApi.filter((r) => Math.abs(r.y - lastY) < 8);
  if (row.length >= 5) {
    return { x: Math.min(...viaApi.map((r) => r.x)), y: Math.max(...viaApi.map((r) => r.y + r.h)) + 24 };
  }
  return { x: Math.max(...row.map((r) => r.x + r.w)) + 24, y: lastY };
}

/** Der Bereich mit dieser ID – nur, wenn er zum Team des Schlüssels gehört. */
export function boardFor(t: TokenCtx, boardId: unknown) {
  const board = typeof boardId === 'string' && ID_RE.test(boardId)
    ? get<any>('SELECT * FROM boards WHERE id = ? AND team_id = ?', boardId, t.teamId)
    : undefined;
  if (!board) fail(404, tr(t.lang, 'api:errors.boardNotFound'));
  return board;
}
const boardOfTeam = (req: Request, res: Response) => boardFor(ctx(res), req.params.boardId);

/** Wohin soll es? Neben ein Element (rightOf, leftOf, above, below) oder in einen Rahmen (frame). Wirft 400, wenn die Angabe nicht passt. */
function placeFrom(boardId: string, input: Record<string, unknown> | undefined, lang: string | undefined): Record<string, unknown> | null {
  const field = (k: string) => (typeof input?.[k] === 'string' || typeof input?.[k] === 'number' ? String(input[k]).trim() : '');
  const side = SIDES.find((k) => field(k));
  if (!side && !field('frame')) return null;
  const wanted = side ? field(side) : field('frame');
  const items = itemsOf(boardId);
  const target = Object.hasOwn(items, wanted) ? items[wanted] : undefined;
  const problem = !target ? tr(lang, 'api:errors.placeItemMissing', { id: clip(wanted, 40) })
    : side && target.type === 'line' ? tr(lang, 'api:errors.placeNextToLine')
    : !side && target.type !== 'frame' ? tr(lang, 'api:errors.placeFrameInvalid')
    : field('align') && !['start', 'center', 'end'].includes(field('align')) ? tr(lang, 'api:errors.alignInvalid') : '';
  if (problem) fail(400, problem);
  return side
    ? { [side]: target!.id, ...(field('gap') && Number.isFinite(Number(field('gap'))) ? { gap: Number(field('gap')) } : {}), ...(field('align') ? { align: field('align') } : {}) }
    : { into: target!.id };
}

interface StoredFile { id: string; name: string; mime: string; size: number }

/** Legt eine schon gespeicherte Datei als Element aufs Board – der gemeinsame Schluss von Upload und Abruf per Web-Adresse. */
async function fileOntoBoard(t: TokenCtx, board: any, f: StoredFile, input: Record<string, unknown> | undefined, place: Record<string, unknown> | null) {
  const { teamId } = t;
  run(
    'INSERT INTO files (id, team_id, name, mime, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)',
    f.id, teamId, f.name, f.mime, f.size, Date.now(),
  );

  const type: Item['type'] = f.mime.startsWith('image/') ? 'image'
    : /^video\/(mp4|webm|ogg|quicktime)$/.test(f.mime) ? 'video' : 'file';
  let w = 300;
  let h = 76;
  if (type === 'image') {
    const size = imageSize(readHead(path.join(UPLOAD_DIR, teamId, f.id)));
    const ratio = size && size.w > 0 && size.h > 0 ? size.h / size.w : 9 / 16;
    w = Math.min(520, Math.max(160, size?.w ?? 480));
    h = Math.round(w * ratio);
  } else if (type === 'video') {
    w = 520;
    h = 292;
  }
  const num = (v: unknown) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const slot = nextSlot(board.id);
  const x = num(input?.x) ?? slot.x;
  const y = num(input?.y) ?? slot.y;
  const z = (get<{ z: number | null }>("SELECT MAX(z) AS z FROM items WHERE board_id = ? AND type != 'frame'", board.id)!.z ?? 0) + 1;
  const title = str(input?.title, 200);
  const link = str(input?.link, 500);
  const item: Item = {
    id: nanoid(12), type, x, y, w, h, z,
    data: {
      fileId: f.id, name: f.name, mime: f.mime, size: f.size, via: 'api',
      ...(title ? { title } : {}),
      ...(str(input?.description, 4000) ? { desc: str(input?.description, 4000) } : {}),
      ...(/^https?:\/\//i.test(link) ? { link } : {}),
    },
  };
  serverOps(board.id, [{ op: 'put', item }]);
  notifyTeam(teamId, 'boards');
  let at = { x, y };
  if (place) {
    const moved = await callToolAs(t, 'move_items', { moves: [{ id: item.id, ...place }] }, board.id);
    at = { x: moved.moved[0].x, y: moved.moved[0].y };
  }
  logActivity({
    teamId, category: 'items', kind: 'items.upload', boardId: board.id, actor: actorOf(t), userId: t.userId ?? null,
    lang: t.lang, i18n: t18(`server-content:activity.upload.${type}${title ? 'Titled' : ''}`, { board: board.name, ...(title ? { title } : {}) }),
    meta: { itemId: item.id }, path: `/t/${teamId}/b/${board.id}?item=${item.id}`, color: COLORS.muted,
  });
  return {
    item: { id: item.id, type, x: at.x, y: at.y, width: w, height: h },
    file: { id: f.id, name: f.name, mime: f.mime, size: f.size },
    url: appUrl(`/t/${teamId}/b/${board.id}?item=${item.id}`),
  };
}

const uploadToBoard = [
  // multer legt die Datei im Team-Ordner ab – dafür braucht es den Team-Parameter
  (req: Request, res: Response, next: NextFunction) => {
    canvasOnly(ctx(res), boardOfTeam(req, res));
    req.params.teamId = ctx(res).teamId;
    next();
  },
  upload.single('file'),
  async (req: Request, res: Response) => {
    const board = boardOfTeam(req, res);
    const f = req.file;
    if (!f) {
      fail(400, tr(req.lang, 'api:errors.noFile', { boardId: board.id }));
    }
    // Erst prüfen, wohin es soll – stimmt die Angabe nicht, bleibt keine verwaiste Datei liegen
    let place: Record<string, unknown> | null;
    try {
      place = placeFrom(board.id, req.body, req.lang);
    } catch (err) {
      fs.rm(f!.path, () => {});
      throw err;
    }
    const name = cleanName(typeof req.body?.name === 'string' && req.body.name ? req.body.name : fixEncoding(f!.originalname));
    const stored = { id: f!.filename, name, mime: mimeFor(name, f!.mimetype || ''), size: f!.size };
    res.status(201).json(await fileOntoBoard(ctx(res), board, stored, req.body, place));
  },
];
v1.post('/boards/:boardId/images', ...uploadToBoard);
v1.post('/boards/:boardId/files', ...uploadToBoard);

// ───────── Dasselbe mit einer Web-Adresse: Der Server holt die Datei selbst ─────────

/** Über eine Web-Adresse gehen kleinere Dateien als beim direkten Upload – der Server muss sie in einem Zug holen. */
export const MAX_URL_MB = Math.min(MAX_UPLOAD_MB, 50);

/** Holt eine Datei von einer öffentlichen Web-Adresse und legt sie wie einen Upload aufs Board. Für REST und MCP. */
export async function uploadFromUrl(t: TokenCtx, board: any, input: Record<string, any>) {
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  if (!url) fail(400, tr(t.lang, 'api:errors.urlMissing'));
  if (url.length > 2000) fail(400, tr(t.lang, 'api:errors.urlTooLong', { max: 2000 }));
  canvasOnly(t, board);
  // Erst die billigen Prüfungen, dann der Abruf
  placeFrom(board.id, input, t.lang);
  if (!rateLimit(`v1url:${t.id}`, 30, 60_000)) fail(429, tr(t.lang, 'api:errors.tooManyFetches', { max: 30 }));
  const id = nanoid(21);
  const dir = path.join(UPLOAD_DIR, t.teamId);
  await fs.promises.mkdir(dir, { recursive: true });
  let got: Downloaded;
  try {
    got = await download(url, path.join(dir, id), MAX_URL_MB * 1024 * 1024);
  } catch (err) {
    if (err instanceof FetchProblem) fail(400, err.textIn(t.lang));
    throw err;
  }
  let name = cleanName(typeof input.name === 'string' && input.name.trim() ? input.name : got!.name);
  // Adressen ohne Endung (…/photo-123?w=800): die Endung aus dem Medientyp ergänzen, damit die Datei richtig heißt und angezeigt wird
  if (mimeFor(name, '') === 'application/octet-stream' && extFor(got!.type)) name = `${name.slice(0, 170)}.${extFor(got!.type)}`;
  const stored = { id, name, mime: mimeFor(name, got!.type), size: got!.size };
  // Der Abruf kann eine Weile dauern – in der Zeit kann sich das Board geändert haben, also noch einmal nachsehen
  try {
    return await fileOntoBoard(t, boardFor(t, board.id), stored, input, placeFrom(board.id, input, t.lang));
  } catch (err) {
    if (!get('SELECT 1 FROM files WHERE id = ?', id)) fs.rm(path.join(dir, id), () => {});
    throw err;
  }
}

const { board_id: _noBoard, ...URL_FIELDS } = UPLOAD_URL_INPUT.properties;
const URL_BODY = { ...UPLOAD_URL_INPUT, properties: URL_FIELDS };

v1.post('/boards/:boardId/files/from-url', async (req, res) => {
  const board = boardOfTeam(req, res);
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) fail(400, tr(req.lang, 'api:errors.bodyNotObjectUrl'));
  const invalid = checkInput(URL_BODY, body, 'body', req.lang);
  if (invalid) fail(400, invalid);
  res.status(201).json(await uploadFromUrl(ctx(res), board, body));
});

// ───────── Board-Inhalte lesen, Elemente anlegen und ändern ─────────

/** Ein Element so, wie Programme es brauchen: Inhalt, Lage, Datei, Rahmen – ohne interne Felder. */
/** Herkunft wie bei MCP, aber in der Schreibweise der REST-API (version, changedBy, verified …). */
const camel = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), v]));

function itemOut(it: Item, frames: Item[], teamId: string, boardId: string, origin?: Origin, st?: Structure) {
  const d = it.data;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  const o: Record<string, unknown> = { id: it.id, type: it.type };
  if (it.type !== 'line') Object.assign(o, { x: it.x, y: it.y, w: it.w, h: it.h });
  switch (it.type) {
    case 'note': Object.assign(o, { text: d.text ?? '', color: d.color ?? 'yellow' }); break;
    case 'text': Object.assign(o, { text: d.text ?? '', size: Number(d.size) || 24, color: d.color ?? 'auto' }); break;
    case 'shape': Object.assign(o, { shape: d.kind ?? 'rect', text: d.text ?? '', color: d.color ?? 'auto' }); break;
    case 'frame': Object.assign(o, { title: d.title ?? '', color: d.color ?? 'yellow' }); break;
    case 'checklist':
      Object.assign(o, {
        title: d.title ?? '',
        entries: (Array.isArray(d.items) ? d.items : []).map((r: any) => ({ text: String(r.text ?? ''), done: !!r.done })),
      });
      break;
    case 'image': case 'video': case 'file':
      o.name = text(d.name);
      if (typeof d.fileId === 'string') o.file = { id: d.fileId, name: d.name ?? '', mime: d.mime ?? '', size: Number(d.size) || 0, url: appUrl(`/api/v1/files/${d.fileId}`) };
      else o.src = text(d.src);
      break;
    case 'link': Object.assign(o, { url: d.url, title: text(d.title), preview: text(d.description), site: text(d.site) }); break;
    case 'embed': Object.assign(o, { url: d.url, provider: d.provider, title: text(d.title) }); break;
    case 'line': {
      Object.assign(o, { from: d.from ?? null, to: d.to ?? null, label: text(d.title) ?? null, arrow: !!d.arrow, dashed: !!d.dash, route: d.route === 'elbow' ? 'elbow' : 'straight', color: d.color ?? 'auto' }, relationOut(it));
      const bends = bendsOf(it);
      if (bends.length) o.bends = bends.map((p) => ({ x: r1(p.x), y: r1(p.y) }));
      break;
    }
    case 'entity': Object.assign(o, { name: text(d.name) ?? '', color: d.color ?? 'blue', fields: fieldsOut(it) }); break;
    case 'draw': o.color = d.color ?? 'auto'; break;
  }
  if (it.type !== 'line') o.title ??= text(d.title);
  o.description = text(d.desc);
  o.link = text(d.link);
  o.comments = Number(d.cc) || 0;
  o.linkedTasks = Number(d.tc) || 0;
  o.frame = it.type === 'frame' || it.type === 'line' ? null : frames.find((f) => insideFrame(it, f))?.id ?? null;
  if (st) Object.assign(o, roleOut(it, st));
  Object.assign(o, camel(originOut(it, origin, st)));
  o.appUrl = appUrl(`/t/${teamId}/b/${boardId}?item=${it.id}`);
  return o;
}

const csv = (v: unknown): string[] => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

v1.get('/boards/:boardId/items', (req, res) => {
  const board = boardOfTeam(req, res);
  const everything = Object.values(itemsOf(board.id));
  const frames = everything.filter((i) => i.type === 'frame');
  const q = req.query;
  let items = everything;
  const types = csv(q.types);
  if (types.length) {
    const unknown = types.find((t) => !(ITEM_TYPES as readonly string[]).includes(t));
    if (unknown) fail(400, tr(req.lang, 'api:errors.typeUnknown', { type: unknown, allowed: ITEM_TYPES.join(', ') }));
    items = items.filter((i) => types.includes(i.type));
  }
  const ids = csv(q.ids);
  if (ids.length) items = items.filter((i) => ids.includes(i.id));
  const st = getStructure(ctx(res).teamId).structure;
  const roles = csv(q.roles);
  if (roles.length) {
    const kinds = new Set<string>();
    const rels = new Set<string>();
    for (const r of roles) {
      const kind = findKind(st, r);
      const rel = findRelation(st, r);
      if (!kind && !rel) fail(400, tr(req.lang, 'api:errors.roleUnknown', { role: r, kinds: st.kinds.map((x) => x.name).join(', ') }));
      if (kind) kinds.add(kind.id);
      if (rel) rels.add(rel.id);
    }
    items = items.filter((i) => (i.type === 'line' ? rels.has(i.data.rel) : kinds.has(i.data.role)));
  }
  if (typeof q.state === 'string' && q.state.trim()) {
    const state = findStatus(st, q.state);
    if (!state) fail(400, tr(req.lang, 'api:errors.stateUnknown', { state: q.state, allowed: st.statuses.map((x) => x.name).join(', ') }));
    items = items.filter((i) => i.data.state === state!.id);
  }
  if (typeof q.frame === 'string' && q.frame) {
    const frame = frames.find((f) => f.id === q.frame);
    if (!frame) fail(404, tr(req.lang, 'api:errors.frameNotFound'));
    items = items.filter((i) => i.type !== 'frame' && i.type !== 'line' && insideFrame(i, frame!));
  }
  if (typeof q.search === 'string' && q.search.trim()) {
    const needle = q.search.trim().toLowerCase();
    items = items.filter((i) => searchText(i).includes(needle));
  }
  // Rahmen zuerst, danach in Leserichtung
  items = [...items].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || a.y - b.y || a.x - b.x);
  const offset = Math.max(0, Math.floor(Number(q.offset) || 0));
  const limit = Math.min(500, Math.max(1, Math.floor(Number(q.limit) || 200)));
  const { teamId } = ctx(res);
  const origins = originsOf(board.id);
  res.json({
    board: { id: board.id, name: board.name },
    total: everything.length,
    matched: items.length,
    offset,
    limit,
    items: items.slice(offset, offset + limit).map((i) => itemOut(i, frames, teamId, board.id, origins.get(i.id), st)),
  });
});

v1.get('/boards/:boardId/items/:itemId', (req, res) => {
  const board = boardOfTeam(req, res);
  const items = itemsOf(board.id);
  const it = items[idParam(req, 'itemId')];
  if (!it) fail(404, tr(req.lang, 'api:errors.itemNotFound'));
  const frames = Object.values(items).filter((i) => i.type === 'frame');
  const thread = all<any>(
    `SELECT c.text, c.created_at, c.author, u.display_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
     WHERE c.board_id = ? AND c.item_id = ? ORDER BY c.created_at`, board.id, it.id,
  ).map((c) => ({ author: c.display_name ?? c.author ?? tr(req.lang, 'api:unknownAuthor'), text: c.text, createdAt: c.created_at }));
  const tasks = all<any>(
    `SELECT t.id, t.title, t.status FROM task_refs r JOIN tasks t ON t.id = r.task_id
     WHERE r.board_id = ? AND r.item_id = ? ORDER BY r.created_at`, board.id, it.id,
  ).map((t) => ({ id: t.id, title: t.title, status: t.status }));
  res.json({ item: { ...itemOut(it, frames, ctx(res).teamId, board.id, originsOf(board.id).get(it.id), getStructure(ctx(res).teamId).structure), thread, tasks } });
});

// Anlegen und Ändern laufen über dieselben Funktionen wie Claudes Werkzeuge im Chat – gleiche Eingaben,
// gleiche Platzierung, gleiche Grenzen. Nur der Bereich steht hier im Pfad statt in der Eingabe.
const withoutBoard = (schema: any) => {
  const { board_id: _unused, ...properties } = schema.properties;
  return { ...schema, properties };
};
const CREATE_BODY = withoutBoard(CREATE_ITEMS_INPUT);
const UPDATE_BODY = withoutBoard(UPDATE_ITEMS_INPUT);

export const toolCtxOf = (t: TokenCtx, boardId: string): ToolCtx =>
  ({ teamId: t.teamId, boardId, userId: t.userId ?? null, actor: actorOf(t), via: 'api', images: { count: 0, bytes: 0 }, lang: t.lang, keyId: t.id });

async function callToolAs(t: TokenCtx, name: string, input: Record<string, unknown>, boardId: string): Promise<any> {
  const out = await runTool(name, boardId ? { ...input, board_id: boardId } : input, toolCtxOf(t, boardId));
  if (out.fatal) fail(500, tr(t.lang, 'api:errors.serverError'));
  if (out.error) fail(400, typeof out.content === 'string' ? out.content : tr(t.lang, 'api:errors.requestFailed'));
  const proposal = (out.data as { proposal?: AiProposal; message?: string } | undefined);
  if (proposal?.proposal) throw new ProposalResponse(proposal.proposal, proposal.message ?? '');
  return out.data;
}
const callTool = (res: Response, name: string, input: Record<string, unknown>, boardId: string): Promise<any> => callToolAs(ctx(res), name, input, boardId);
const viaTool = (name: string, schema: unknown, req: Request, res: Response, boardId: string): Promise<any> =>
  callTool(res, name, jsonBody(req, schema), boardId);

v1.post('/boards/:boardId/items', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('create_items', CREATE_BODY, req, res, board.id);
  const { teamId } = ctx(res);
  res.status(201).json({
    board: { id: board.id, name: board.name },
    created: data.created.map((c: { id: string }) => ({ ...c, appUrl: appUrl(`/t/${teamId}/b/${board.id}?item=${c.id}`) })),
    connections: data.connections,
  });
});

v1.patch('/boards/:boardId/items', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('update_items', UPDATE_BODY, req, res, board.id);
  res.json({ updated: data.changed.length, items: data.changed });
});

// ───────── Karte: das Board so, wie man es vor sich sieht ─────────
// Englisch wie alles, was Agenten lesen (die Karte ist vor allem für KIs gedacht)

const TYPE_NAME: Record<string, string> = {
  note: 'Note', text: 'Text', image: 'Image', video: 'Video', file: 'File', link: 'Link', embed: 'Embed', shape: 'Shape',
  line: 'Line', draw: 'Drawing', frame: 'Frame', checklist: 'Checklist', entity: 'Table',
};
/** Bei Tabellen die Spalten in Kurzform (PK = Primärschlüssel, → = Fremdschlüssel) für die Board-Karte. */
const columnsOf = (it: Item) => {
  if (it.type !== 'entity') return '';
  const cols = fieldsOut(it).map((f) => `${f.name}${f.pk ? ' PK' : ''}${f.references ? ` → ${f.references}` : ''}`);
  return cols.length ? ` · Columns: ${cols.slice(0, 16).join(', ')}${cols.length > 16 ? ` … (+${cols.length - 16})` : ''}` : '';
};
const labelOf = (it: Item) => {
  const name = nameOf(it);
  return name === it.type ? TYPE_NAME[it.type] ?? name : name;
};
const rounded = (it: Item) => ({ x: Math.round(it.x), y: Math.round(it.y), w: Math.round(it.w), h: Math.round(it.h) });
const spot = (it: Item) => ({ id: it.id, type: it.type, name: labelOf(it), ...rounded(it) });

function connOut(line: Item, items: Record<string, Item>, teamId: string, boardId: string) {
  const end = (id: unknown) => (typeof id === 'string' && items[id] ? items[id] : null);
  const from = end(line.data.from);
  const to = end(line.data.to);
  const bends = bendsOf(line);
  return {
    id: line.id, from: from?.id ?? null, fromName: from ? labelOf(from) : null, to: to?.id ?? null, toName: to ? labelOf(to) : null,
    label: typeof line.data.title === 'string' && line.data.title.trim() ? line.data.title.trim() : null,
    arrow: !!line.data.arrow, dashed: !!line.data.dash, route: line.data.route === 'elbow' ? 'elbow' : 'straight', color: line.data.color ?? 'auto',
    ...relationOut(line),
    ...(bends.length ? { bends: bends.map((p) => ({ x: r1(p.x), y: r1(p.y) })) } : {}),
    appUrl: appUrl(`/t/${teamId}/b/${boardId}?item=${line.id}`),
  };
}

export function boardMap(t: TokenCtx, board: any) {
  const { teamId } = t;
  const items = itemsOf(board.id);
  const everything = Object.values(items);
  const byPlace = (a: Item, b: Item) => a.y - b.y || a.x - b.x;
  const frames = everything.filter((i) => i.type === 'frame').sort(byPlace);
  const solid = everything.filter((i) => i.type !== 'frame' && i.type !== 'line').sort(byPlace);
  const homeOf = new Map<string, string>();
  for (const it of solid) {
    const frame = frames.find((f) => insideFrame(it, f));
    if (frame) homeOf.set(it.id, frame.id);
  }
  const lines = everything.filter((i) => i.type === 'line' && (i.data.from || i.data.to)).map((l) => connOut(l, items, teamId, board.id));
  const boxed = everything.filter((i) => i.type !== 'line');
  const bounds = boxed.length ? {
    x: Math.round(Math.min(...boxed.map((i) => i.x))), y: Math.round(Math.min(...boxed.map((i) => i.y))),
    w: 0, h: 0,
  } : null;
  if (bounds) {
    bounds.w = Math.round(Math.max(...boxed.map((i) => i.x + i.w))) - bounds.x;
    bounds.h = Math.round(Math.max(...boxed.map((i) => i.y + i.h))) - bounds.y;
  }
  const free = bounds
    ? { below: { x: bounds.x, y: bounds.y + bounds.h + 120 }, right: { x: bounds.x + bounds.w + 120, y: bounds.y } }
    : { below: { x: 0, y: 0 }, right: { x: 0, y: 0 } };
  const loose = solid.filter((it) => !homeOf.has(it.id));

  // Dasselbe als Text – so, wie man das Board jemandem am Telefon beschreiben würde
  const st = getStructure(teamId).structure;
  const roleTag = (it: Item) => {
    const kind = findKind(st, it.data.role);
    const state = findStatus(st, it.data.state);
    return kind || state ? ` · ${[kind?.name, state?.name].filter(Boolean).join(', ')}` : '';
  };
  const row = (it: Item) => `    ${TYPE_NAME[it.type] ?? it.type} “${labelOf(it)}” [${it.id}] at ${Math.round(it.x)},${Math.round(it.y)} · ${Math.round(it.w)}×${Math.round(it.h)}${roleTag(it)}${columnsOf(it)}`;
  const outline = [
    `Board “${board.name}” · ${everything.length} ${everything.length === 1 ? 'item' : 'items'}` + (bounds ? ` · area x ${bounds.x} to ${bounds.x + bounds.w}, y ${bounds.y} to ${bounds.y + bounds.h}` : ' · empty'),
    ...frames.flatMap((f) => [
      `Frame “${labelOf(f)}” [${f.id}] at ${Math.round(f.x)},${Math.round(f.y)} · ${Math.round(f.w)}×${Math.round(f.h)}`,
      ...solid.filter((it) => homeOf.get(it.id) === f.id).map(row),
    ]),
    ...(loose.length ? ['Without a frame:', ...loose.map(row)] : []),
    ...(lines.length ? ['Connections:', ...lines.map((l) => `    “${l.fromName ?? '(loose)'}” ${l.arrow ? '→' : '–'} “${l.toName ?? '(loose)'}”${l.label ? ` (${l.label})` : ''} [${l.id}]`)] : []),
    `Free space: below everything from ${free.below.x},${free.below.y} · right of everything from ${free.right.x},${free.right.y}`,
  ].join('\n');

  return {
    board: { id: board.id, name: board.name },
    bounds,
    frames: frames.map((f) => ({
      id: f.id, title: String(f.data.title ?? ''), color: f.data.color ?? 'yellow', ...rounded(f),
      items: solid.filter((it) => homeOf.get(it.id) === f.id).map(spot),
    })),
    loose: loose.map(spot),
    connections: lines,
    free,
    outline,
  };
}

v1.get('/boards/:boardId/map', (req, res) => {
  res.json(boardMap(ctx(res), boardOfTeam(req, res)));
});

// ───────── Export: der Bereich als Datei ─────────

v1.get('/boards/:boardId/export', async (req, res) => {
  const board = boardOfTeam(req, res);
  // Ein großes Bild zu rechnen ist teuer – dafür gilt eine eigene, engere Grenze
  if (!rateLimit(`v1export:${ctx(res).id}`, 20, 60_000)) fail(429, tr(req.lang, 'api:errors.tooManyExports', { max: 20 }));
  await sendExport(res, board, req.query, originOf(req));
});

// ───────── Verschieben, Aufräumen, Diagramme ─────────

const stripBoard = (schema: any) => withoutBoard(schema);

v1.post('/boards/:boardId/move', async (req, res) => {
  const board = boardOfTeam(req, res);
  res.json(await viaTool('move_items', stripBoard(MOVE_ITEMS_INPUT), req, res, board.id));
});

v1.post('/boards/:boardId/arrange', async (req, res) => {
  const board = boardOfTeam(req, res);
  res.json(await viaTool('arrange_items', stripBoard(ARRANGE_ITEMS_INPUT), req, res, board.id));
});

v1.post('/boards/:boardId/tidy', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('tidy_board', stripBoard(TIDY_INPUT), req, res, board.id);
  res.json({ board: { id: board.id, name: board.name }, ...data, appUrl: appUrl(`/t/${ctx(res).teamId}/b/${board.id}`) });
});

v1.post('/boards/:boardId/er-models', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('create_er_model', stripBoard(ER_MODEL_INPUT), req, res, board.id);
  const first = data.frame ?? data.tables[0]?.id;
  res.status(201).json({ board: { id: board.id, name: board.name }, ...data, appUrl: appUrl(`/t/${ctx(res).teamId}/b/${board.id}?item=${first}`) });
});

v1.post('/boards/:boardId/groups', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('group_items', stripBoard(GROUP_ITEMS_INPUT), req, res, board.id);
  res.status(201).json({ board: { id: board.id, name: board.name }, ...data, appUrl: appUrl(`/t/${ctx(res).teamId}/b/${board.id}?item=${data.group}`) });
});

v1.post('/boards/:boardId/diagrams', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('create_diagram', stripBoard(DIAGRAM_INPUT), req, res, board.id);
  const first = data.frame ?? data.groups[0]?.itemId ?? data.nodes[0].itemId;
  res.status(201).json({ board: { id: board.id, name: board.name }, ...data, appUrl: appUrl(`/t/${ctx(res).teamId}/b/${board.id}?item=${first}`) });
});

// ───────── Verbindungen ─────────

const CONNECTIONS_BODY = { type: 'object', properties: { connections: CREATE_ITEMS_INPUT.properties.connections }, required: ['connections'], additionalProperties: false };

function connections(res: Response, boardId: string, ids?: string[]) {
  const items = itemsOf(boardId);
  const lines = ids ? ids.map((id) => items[id]).filter((l) => l?.type === 'line') : Object.values(items).filter((l) => l.type === 'line' && (l.data.from || l.data.to));
  return lines.map((l) => connOut(l, items, ctx(res).teamId, boardId));
}

v1.get('/boards/:boardId/connections', (req, res) => {
  const board = boardOfTeam(req, res);
  let list = connections(res, board.id);
  if (typeof req.query.item === 'string' && req.query.item) list = list.filter((c) => c.from === req.query.item || c.to === req.query.item);
  res.json({ board: { id: board.id, name: board.name }, connections: list });
});

v1.post('/boards/:boardId/connections', async (req, res) => {
  const board = boardOfTeam(req, res);
  const body = jsonBody(req, CONNECTIONS_BODY);
  if (!body.connections.length) fail(400, tr(req.lang, 'api:errors.connectionsEmpty'));
  const data = await callTool(res, 'create_items', { items: [], connections: body.connections }, board.id);
  res.status(201).json({ connections: connections(res, board.id, data.connections) });
});

v1.patch('/boards/:boardId/connections', async (req, res) => {
  const board = boardOfTeam(req, res);
  const data = await viaTool('update_connections', stripBoard(UPDATE_CONNECTIONS_INPUT), req, res, board.id);
  res.json({ updated: data.changed.length, connections: connections(res, board.id, data.changed) });
});

// ───────── Löschen (nur mit Erlaubnis) und Papierkorb ─────────

v1.delete('/boards/:boardId/items', async (req, res) => {
  const board = boardOfTeam(req, res);
  if (!ctx(res).canDelete) {
    fail(403, tr(req.lang, 'api:errors.noDeletePermission'));
  }
  const fromQuery = csv(req.query.ids);
  const input: Record<string, unknown> = fromQuery.length
    ? { ids: fromQuery, ...(req.query.keepConnections === 'true' ? { keepConnections: true } : {}) }
    : jsonBody(req, stripBoard(DELETE_ITEMS_INPUT));
  res.json(await callTool(res, 'delete_items', input, board.id));
});

export function trashList(board: any) {
  return trashOf(board.id).map((entry) => ({ ...entry, items: entry.items.map((it) => ({ id: it.id, type: it.type, name: labelOf(it) })) }));
}

export function restoreTrash(t: TokenCtx, board: any, trashId: unknown) {
  const stored = typeof trashId === 'string' && ID_RE.test(trashId) ? trashBatch(board.id, trashId) : [];
  if (!stored.length) fail(404, tr(t.lang, 'api:errors.trashNotFound'));
  const items = itemsOf(board.id);
  // Erst die Elemente, dann die Linien – so finden die Pfeile ihre Enden wieder
  const back = stored.filter((it) => !items[it.id]).sort((a, b) => Number(a.type === 'line') - Number(b.type === 'line'));
  if (back.length) commitOps(toolCtxOf(t, board.id), board.id, items, back.map((item) => ({ op: 'put' as const, item })));
  dropBatch(board.id, trashId as string);
  return { restored: back.map((it) => it.id), skipped: stored.filter((it) => !back.includes(it)).map((it) => it.id) };
}

v1.get('/boards/:boardId/trash', (req, res) => {
  res.json({ trash: trashList(boardOfTeam(req, res)) });
});

v1.post('/boards/:boardId/trash/:trashId/restore', (req, res) => {
  res.json(restoreTrash(ctx(res), boardOfTeam(req, res), req.params.trashId));
});

// ───────── Kommentare ─────────

/** Das Element fürs Protokoll: sein Titel in Anführungszeichen, sonst seine Art („1 Notiz“) – übersetzbar. */
export function addComment(t: TokenCtx, board: any, itemId: unknown, rawText: unknown) {
  const row = typeof itemId === 'string' && ID_RE.test(itemId)
    ? get<{ type: string; data: string }>('SELECT type, data FROM items WHERE board_id = ? AND id = ?', board.id, itemId)
    : undefined;
  if (!row) fail(404, tr(t.lang, 'api:errors.itemNotFound'));
  const text = str(rawText, 2000);
  if (!text) fail(400, tr(t.lang, 'api:errors.commentEmpty'));
  const now = Date.now();
  run('INSERT INTO comments (id, board_id, item_id, user_id, text, created_at, author) VALUES (?, ?, ?, NULL, ?, ?, ?)', nanoid(12), board.id, itemId as string, text, now, actorOf(t));
  syncCounters(board.id, itemId as string);
  logActivity({
    teamId: t.teamId, category: 'comments', kind: 'comment.added', boardId: board.id, actor: actorOf(t), userId: t.userId ?? null,
    lang: t.lang,
    i18n: t18('server-content:activity.commentAdded', {
      item: itemText({ type: row!.type, data: JSON.parse(row!.data) }), board: board.name, text: text.length > 160 ? text.slice(0, 157) + '…' : text,
    }),
    meta: { itemId }, path: `/t/${t.teamId}/b/${board.id}?item=${itemId}`, color: COLORS.info,
  });
  const comments = get<{ n: number }>('SELECT COUNT(*) AS n FROM comments WHERE board_id = ? AND item_id = ?', board.id, itemId as string)!.n;
  return { comment: { author: actorOf(t), text, createdAt: now }, comments };
}

v1.post('/boards/:boardId/items/:itemId/comments', (req, res) => {
  const board = boardOfTeam(req, res);
  const body = jsonBody(req, { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false });
  res.status(201).json(addComment(ctx(res), board, req.params.itemId, body.text));
});

// ───────── Sprints anlegen und ändern ─────────

const SPRINT_BODY = {
  type: 'object',
  properties: {
    name: { type: 'string' }, goal: { type: 'string' }, startDate: { type: 'string' }, endDate: { type: 'string' },
    status: { type: 'string', enum: [...SPRINT_STATUSES] },
  },
  additionalProperties: false,
};
function sprintOut(teamId: string, id: string) {
  const s = toSprint(get<any>('SELECT * FROM sprints WHERE id = ? AND team_id = ?', id, teamId));
  const c = get<any>("SELECT COUNT(*) AS total, SUM(status = 'done') AS done FROM tasks WHERE team_id = ? AND sprint_id = ?", teamId, id);
  return { id: s.id, name: s.name, goal: s.goal, startDate: s.startDate, endDate: s.endDate, status: s.status, tasksTotal: c.total, tasksDone: c.done ?? 0 };
}
const sprintInput = (b: Record<string, any>) => ({
  ...(b.name !== undefined ? { name: b.name } : {}), ...(b.goal !== undefined ? { goal: b.goal } : {}),
  ...(b.startDate !== undefined ? { start_date: b.startDate } : {}), ...(b.endDate !== undefined ? { end_date: b.endDate } : {}),
  ...(b.status !== undefined ? { status: b.status } : {}),
});

v1.post('/sprints', async (req, res) => {
  const data = await callTool(res, 'save_sprint', sprintInput(jsonBody(req, SPRINT_BODY)), '');
  res.status(201).json({ sprint: sprintOut(ctx(res).teamId, data.id) });
});

v1.patch('/sprints/:sprintId', async (req, res) => {
  const id = idParam(req, 'sprintId');
  if (!get('SELECT 1 AS ok FROM sprints WHERE id = ? AND team_id = ?', id, ctx(res).teamId)) fail(404, tr(req.lang, 'api:errors.sprintNotFound'));
  const data = await callTool(res, 'save_sprint', { id, ...sprintInput(jsonBody(req, SPRINT_BODY)) }, '');
  res.json({ sprint: sprintOut(ctx(res).teamId, data.id) });
});

// ───────── Dateien herunterladen ─────────

v1.get('/files/:fileId', (req, res) => {
  const { teamId } = ctx(res);
  const f = get<any>('SELECT id, name, mime FROM files WHERE id = ? AND team_id = ?', idParam(req, 'fileId'), teamId);
  if (!f) fail(404, tr(req.lang, 'api:errors.fileNotFound'));
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  // Immer als Download: hochgeladene Dateien sollen nie als Seite im Namen der App angezeigt werden
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(path.join(UPLOAD_DIR, teamId, f.id), { dotfiles: 'allow' }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: tr(req.lang, 'api:errors.fileNotFound') });
  });
});

v1.use((req, _res) => {
  fail(404, tr(req.lang, 'api:errors.noEndpoint'));
});
v1.use((err: any, req: Request, res: Response, next: NextFunction) => {
  // Großer Umbau einer KI: nichts ausgeführt, als Vorschlag gespeichert
  if (err instanceof ProposalResponse && !res.headersSent) {
    res.status(202).json({ proposal: err.proposal, message: err.message });
    return;
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: tr(req.lang, 'api:errors.fileTooLarge', { mb: MAX_UPLOAD_MB }) });
    return;
  }
  apiError(err, req, res, next);
});
