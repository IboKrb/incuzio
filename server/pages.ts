// Notizbücher: Bereiche aus Seiten statt einer freien Fläche. Hier steht alles, was mit Seiten passiert – für die App
// (server/notebooks.ts), die REST-API (v1.ts), MCP und Claude im Chat (ai-tools.ts) dieselbe Logik.
//
// - Eine Seite hat Titel und Text (Markdown, shared/notes-md.ts), eine Ebene darüber (bis zu drei Ebenen) und eine
//   Reihenfolge unter ihren Geschwistern.
// - Schutz beim gleichzeitigen Schreiben: `version` wächst mit jeder Änderung von Titel oder Text. Wer `ifVersion`
//   mitschickt und einen älteren Stand gelesen hat, bekommt PageConflict statt eines stillen Überschreibens.
// - Frühere Fassungen: Bevor jemand anderes (oder dieselbe Person nach einer Pause) eine Seite ändert, wird der Stand
//   davor festgehalten – so lässt sich eine von einer KI überschriebene Seite zurückholen.
// - Löschen legt Seiten samt Unterseiten 30 Tage in den Papierkorb (deleted_at); Wiederherstellen holt sie zurück.
// - Protokoll: Anlegen, Löschen, Wiederherstellen sofort; Bearbeiten höchstens einmal in 10 Minuten je Person und Seite
//   (bei KIs und Skripten einmal pro Minute), damit das Speichern beim Tippen das Protokoll nicht flutet.
//
// Import-Reihenfolge: Diese Datei benutzt routes.ts nicht – routes.ts selbst importiert sie (neue Notizbücher).
import { nanoid } from 'nanoid';
import { all, get, run, tx } from './db.ts';
import { appUrl, COLORS, logActivity, t18 } from './activity.ts';
import type { I18nText } from './activity.ts';
import { broadcastBoard, notifyTeam } from './ws.ts';
import { tr } from './i18n.ts';
import { appLinks, mdPlain, normalizeMd, wikiTitles } from '../shared/notes-md.ts';
import { PAGE_LIMITS } from '../shared/types.ts';
import type { NotebookTemplate, PageBacklink, PageDoc, PageHit, PageInfo, PageTemplate, PageTrashEntry, PageVersion, TaskStatus } from '../shared/types.ts';

const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const DAY = 86_400_000;

/** Meldet einen Fehler: über HTTP als 400, bei einem Werkzeug als Antwort an die KI. */
export type Bad = (message: string) => never;

/** Wer handelt: eine Person in der App, Claude im Chat oder ein Schlüssel über REST/MCP. */
export interface PageWho {
  userId: string | null;
  /** Name fürs Protokoll und für „zuletzt geändert von“ */
  actor: string;
  /** KI oder Skript (Claude im Chat, REST, MCP) – Seiten merken sich das als „von einer KI geändert“ */
  ai: boolean;
  /** Sprache der handelnden Person (für das Protokoll und Meldungen) */
  lang?: string | null;
  /** Sprache der Fehlermeldungen, falls anders als `lang` – Werkzeuge melden der KI immer englisch */
  errLang?: string | null;
}

export interface NotebookRow { id: string; team_id: string; name: string; kind: string }
export interface PageRow {
  id: string; team_id: string; board_id: string; parent_id: string | null; title: string; body: string; position: number; version: number;
  created_by: string | null; created_at: number; updated_at: number; content_by: string | null; content_actor: string | null; content_ai: number;
  deleted_at: number | null; deleted_by: string | null; deleted_batch: string | null;
}

/** Stand passt nicht mehr: jemand hat die Seite geändert, seit sie gelesen wurde. Nichts wurde gespeichert. */
export class PageConflict extends Error {
  page: PageRow;
  constructor(page: PageRow) {
    super(`The page “${page.title || 'Untitled'}” has been changed since you read it${page.content_actor ? ` (by ${page.content_actor})` : ''}. ` +
      `Current state: version ${page.version}. Nothing was saved. Read the page again, then decide.`);
    this.page = page;
  }
}

const err = (lang: string | null | undefined, key: string, params?: Record<string, unknown>) => tr(lang, `server-errors:${key}`, params);

/** „Mia hat diese Seite inzwischen geändert …“ – für die Antwort 409 in der App und bei REST. */
export const conflictText = (lang: string | null | undefined, actor: string | null) =>
  (actor ? err(lang, 'page.conflict', { name: actor }) : err(lang, 'page.conflictAnon'));

// ───────── Lesen ─────────

/** Ein Notizbuch des Teams – fremde, unbekannte und freie Flächen ergeben null. */
export function notebookRow(teamId: string, boardId: unknown): NotebookRow | null {
  if (typeof boardId !== 'string' || !ID_RE.test(boardId)) return null;
  return get<NotebookRow>("SELECT id, team_id, name, kind FROM boards WHERE id = ? AND team_id = ? AND kind = 'notebook'", boardId, teamId) ?? null;
}

/** Eine Seite des Teams (nicht im Papierkorb). */
export function pageRow(teamId: string, id: unknown): PageRow | null {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  return get<PageRow>('SELECT * FROM pages WHERE id = ? AND team_id = ? AND deleted_at IS NULL', id, teamId) ?? null;
}

/** Eine Seite über ihre ID – für die App, die das Team erst danach prüft. */
export function pageById(id: string): PageRow | null {
  return ID_RE.test(id) ? get<PageRow>('SELECT * FROM pages WHERE id = ?', id) ?? null : null;
}

export const pageUrl = (teamId: string, boardId: string, pageId: string) => appUrl(`/t/${teamId}/b/${boardId}?page=${pageId}`);
export const pagePath = (teamId: string, boardId: string, pageId: string) => `/t/${teamId}/b/${boardId}?page=${pageId}`;

export function pageInfo(r: PageRow): PageInfo {
  return {
    id: r.id, boardId: r.board_id, parentId: r.parent_id, title: r.title, position: r.position, version: r.version,
    createdAt: r.created_at, updatedAt: r.updated_at, changedBy: r.content_actor, changedByAi: !!r.content_ai,
  };
}

const LIST_COLUMNS = "id, team_id, board_id, parent_id, title, '' AS body, position, version, created_by, created_at, updated_at, content_by, content_actor, content_ai, deleted_at, deleted_by, deleted_batch";

/** Alle Seiten eines Notizbuchs ohne Text, in der Reihenfolge der Seitenliste (Eltern vor Kindern). */
export function listPages(boardId: string): PageRow[] {
  const rows = all<PageRow>(`SELECT ${LIST_COLUMNS} FROM pages WHERE board_id = ? AND deleted_at IS NULL ORDER BY position, created_at`, boardId);
  return treeOrder(rows);
}

/** Alle Seiten eines Notizbuchs samt Text, in der Reihenfolge der Seitenliste (Eltern vor Kindern). */
export function listPagesWithBody(boardId: string): PageRow[] {
  const rows = all<PageRow>('SELECT * FROM pages WHERE board_id = ? AND deleted_at IS NULL ORDER BY position, created_at', boardId);
  return treeOrder(rows);
}

/** Sortiert Seiten so, wie die Liste sie zeigt: jede Seite, darunter ihre Unterseiten. Waisen landen oben. */
export function treeOrder<T extends { id: string; parent_id: string | null }>(rows: T[]): T[] {
  const ids = new Set(rows.map((r) => r.id));
  const byParent = new Map<string | null, T[]>();
  for (const r of rows) {
    const p = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(r);
  }
  const out: T[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const r of byParent.get(parent) ?? []) {
      out.push(r);
      if (depth < 10) walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Ebene einer Seite: 0 = oben, 1 = Unterseite, 2 = Unter-Unterseite. */
export function depthOf(rows: { id: string; parent_id: string | null }[], id: string): number {
  const byId = new Map(rows.map((r) => [r.id, r]));
  let d = 0;
  let cur = byId.get(id);
  while (cur?.parent_id && byId.has(cur.parent_id) && d < 10) {
    d++;
    cur = byId.get(cur.parent_id);
  }
  return d;
}

/** Wie viele Ebenen unter einer Seite hängen (0 = keine Unterseiten). */
function heightOf(rows: { id: string; parent_id: string | null }[], id: string): number {
  const kids = rows.filter((r) => r.parent_id === id);
  return kids.length ? 1 + Math.max(...kids.map((k) => heightOf(rows, k.id))) : 0;
}

/** Alle Unterseiten (beliebig tief) einer Seite. */
function descendants(rows: { id: string; parent_id: string | null }[], id: string): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    for (const r of rows) if (r.parent_id === p && !out.includes(r.id)) { out.push(r.id); walk(r.id); }
  };
  walk(id);
  return out;
}

/** „Besprechungen › Dezember“ – die Titel der übergeordneten Seiten. */
function pathOf(byId: Map<string, { title: string; parent_id: string | null }>, parentId: string | null, untitled: string): string {
  const parts: string[] = [];
  let cur = parentId ? byId.get(parentId) : undefined;
  while (cur && parts.length < 5) {
    parts.unshift(cur.title || untitled);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return parts.join(' › ');
}

/** Name eines Board-Elements für Listen (Titel, Name oder erste Zeile des Texts). */
function itemName(data: Record<string, any>, type: string): string {
  const raw = [data.title, data.name, data.text].find((v) => typeof v === 'string' && v.trim());
  return raw ? String(raw).trim().split('\n')[0].slice(0, 120) : type;
}

/** Was auf eine Seite zeigt: andere Seiten (Link oder [[Titel]]) und Board-Elemente (Link in den Details). */
export function backlinksOf(page: PageRow): PageBacklink[] {
  const out: PageBacklink[] = [];
  const title = page.title.trim().toLowerCase();
  const candidates = all<{ id: string; board_id: string; title: string; body: string; name: string }>(
    `SELECT p.id, p.board_id, p.title, p.body, b.name FROM pages p JOIN boards b ON b.id = p.board_id
     WHERE p.team_id = ? AND p.deleted_at IS NULL AND p.id != ? AND (instr(p.body, ?) > 0 OR (p.board_id = ? AND instr(p.body, '[[') > 0))`,
    page.team_id, page.id, page.id, page.board_id,
  );
  for (const c of candidates) {
    const linked = appLinks(c.body).some((l) => l.id === page.id)
      || (c.board_id === page.board_id && !!title && wikiTitles(c.body).some((t) => t.toLowerCase() === title));
    if (linked) out.push({ kind: 'page', boardId: c.board_id, boardName: c.name, id: c.id, title: c.title });
  }
  for (const it of all<{ board_id: string; id: string; type: string; data: string; name: string }>(
    `SELECT i.board_id, i.id, i.type, i.data, b.name FROM items i JOIN boards b ON b.id = i.board_id
     WHERE b.team_id = ? AND instr(i.data, ?) > 0 LIMIT 60`, page.team_id, `page=${page.id}`,
  )) {
    let data: Record<string, any> = {};
    try { data = JSON.parse(it.data); } catch { /* kaputt – überspringen */ }
    const text = [data.link, data.desc, data.text].filter((v) => typeof v === 'string').join('\n');
    if (appLinks(text).some((l) => l.id === page.id)) out.push({ kind: 'item', boardId: it.board_id, boardName: it.name, id: it.id, title: itemName(data, it.type) });
  }
  return out.slice(0, 30);
}

/** Aufgaben, die mit einer Seite verknüpft sind. */
export function pageTasks(page: Pick<PageRow, 'board_id' | 'id'>): PageDoc['tasks'] {
  return all<{ id: string; num: number | null; title: string; status: TaskStatus }>(
    `SELECT t.id, t.num, t.title, t.status FROM task_refs r JOIN tasks t ON t.id = r.task_id
     WHERE r.board_id = ? AND r.item_id = ? ORDER BY r.created_at`, page.board_id, page.id,
  );
}

export function pageDoc(r: PageRow): PageDoc {
  return { ...pageInfo(r), body: r.body, tasks: pageTasks(r), backlinks: backlinksOf(r) };
}

// ───────── Reihenfolge ─────────

/** Position für eine Seite unter `parent`: nach `after` (ID), ganz vorn (`'first'`) oder ans Ende (null). */
function positionFor(boardId: string, parent: string | null, after: string | null | 'first', skip?: string): number {
  const sibs = all<{ id: string; position: number }>(
    'SELECT id, position FROM pages WHERE board_id = ? AND deleted_at IS NULL AND parent_id IS ? ORDER BY position, created_at', boardId, parent,
  ).filter((s) => s.id !== skip);
  if (!sibs.length) return 1;
  if (after === 'first') return sibs[0].position - 1;
  const i = after ? sibs.findIndex((s) => s.id === after) : -1;
  if (i < 0) return sibs[sibs.length - 1].position + 1;
  const next = sibs[i + 1];
  if (!next) return sibs[i].position + 1;
  const mid = (sibs[i].position + next.position) / 2;
  if (Math.abs(next.position - sibs[i].position) > 1e-6) return mid;
  // Kein Platz mehr dazwischen: Geschwister neu durchnummerieren
  sibs.forEach((s, n) => run('UPDATE pages SET position = ? WHERE id = ?', (n + 1) * 2, s.id));
  return (i + 1) * 2 + 1;
}

// ───────── Protokoll und Live ─────────

/** Sagt allen, die das Notizbuch offen haben, dass sich Seiten geändert haben. `tree`: Liste neu laden. */
function announce(teamId: string, boardId: string, ev: { page?: string; version?: number; by?: string; tree?: boolean; cards?: boolean }) {
  broadcastBoard(boardId, { t: 'pages', board: boardId, ...ev });
  run('UPDATE boards SET updated_at = ? WHERE id = ?', Date.now(), boardId);
  // Karten der Bereiche zeigen die Zahl der Seiten und die ersten Titel – nur bei Änderungen daran neu laden
  if (ev.cards) notifyTeam(teamId, 'boards');
}

function log(who: PageWho, teamId: string, boardId: string, kind: string, i18n: I18nText, path: string, meta: Record<string, unknown>, color?: number) {
  logActivity({ teamId, category: 'items', kind, boardId, actor: who.actor, userId: who.userId, lang: who.lang, i18n, path, meta, ...(color ? { color } : {}) });
}

const boardName = (boardId: string) => get<{ name: string }>('SELECT name FROM boards WHERE id = ?', boardId)?.name ?? '';
const titleOrUntitled = (title: string, lang?: string | null) => title || tr(lang, 'server-content:notebook.untitled');

/** Bearbeiten nur einmal je Zeitfenster ins Protokoll – sonst stünde jedes Speichern beim Tippen dort. */
function recentlyLogged(teamId: string, pageId: string, actor: string, windowMs: number): boolean {
  const last = get<{ actor: string; created_at: number }>(
    "SELECT actor, created_at FROM activity WHERE team_id = ? AND kind IN ('page.updated', 'page.created') AND json_extract(meta, '$.pageId') = ? ORDER BY id DESC LIMIT 1",
    teamId, pageId,
  );
  return !!last && last.actor === actor.slice(0, 80) && Date.now() - last.created_at < windowMs;
}

// ───────── Frühere Fassungen ─────────

const VERSION_GAP = 15 * 60_000;

/** Hält den Stand vor einer Änderung fest – wenn jemand anderes schreibt oder die letzte Fassung älter als 15 Minuten ist. */
function keepVersion(row: PageRow, who: PageWho, force = false) {
  if (!row.body.trim() && !row.title.trim()) return;
  const last = get<{ at: number; body: string; title: string }>('SELECT at, body, title FROM page_versions WHERE page_id = ? ORDER BY id DESC LIMIT 1', row.id);
  if (last && last.body === row.body && last.title === row.title) return;
  const otherWriter = (row.content_actor ?? '') !== who.actor;
  if (!force && !otherWriter && last && Date.now() - last.at < VERSION_GAP) return;
  run('INSERT INTO page_versions (page_id, title, body, actor, user_id, ai, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    row.id, row.title, row.body, row.content_actor, row.content_by, row.content_ai, row.updated_at);
  // Nur die letzten 50 Fassungen bleiben
  run(`DELETE FROM page_versions WHERE page_id = ? AND id NOT IN (SELECT id FROM page_versions WHERE page_id = ? ORDER BY id DESC LIMIT ?)`,
    row.id, row.id, PAGE_LIMITS.versions);
}

export function pageVersions(pageId: string): PageVersion[] {
  return all<{ id: number; title: string; actor: string | null; ai: number; at: number }>(
    'SELECT id, title, actor, ai, at FROM page_versions WHERE page_id = ? ORDER BY id DESC', pageId,
  ).map((v) => ({ id: v.id, title: v.title, actor: v.actor, ai: !!v.ai, at: v.at }));
}

export function pageVersion(pageId: string, versionId: unknown): PageVersion | null {
  const n = Number(versionId);
  if (!Number.isInteger(n)) return null;
  const v = get<{ id: number; title: string; body: string; actor: string | null; ai: number; at: number }>(
    'SELECT id, title, body, actor, ai, at FROM page_versions WHERE page_id = ? AND id = ?', pageId, n,
  );
  return v ? { id: v.id, title: v.title, body: v.body, actor: v.actor, ai: !!v.ai, at: v.at } : null;
}

// ───────── Schreiben ─────────

const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n') : '');

function checkTitle(v: unknown, lang: string | null | undefined, bad: Bad): string {
  const t = clean(v).replace(/\s+/g, ' ').trim();
  if (t.length > PAGE_LIMITS.title) bad(err(lang, 'page.titleTooLong', { max: PAGE_LIMITS.title }));
  return t;
}
function checkBody(v: unknown, lang: string | null | undefined, bad: Bad): string {
  const b = clean(v).replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, '');
  if (b.length > PAGE_LIMITS.body) bad(err(lang, 'page.bodyTooLong', { max: PAGE_LIMITS.body }));
  return b;
}

/** Prüft Ebene und Ziel, wenn eine Seite (mit ihren Unterseiten) unter `parent` kommt. */
function checkParent(boardId: string, parent: unknown, moving: string | null, lang: string | null | undefined, bad: Bad): string | null {
  if (parent === null || parent === undefined || parent === '') return null;
  const rows = all<{ id: string; parent_id: string | null }>('SELECT id, parent_id FROM pages WHERE board_id = ? AND deleted_at IS NULL', boardId);
  if (typeof parent !== 'string' || !rows.some((r) => r.id === parent)) return bad(err(lang, 'page.parentUnknown', { id: String(parent).slice(0, 40) }));
  if (moving && (parent === moving || descendants(rows, moving).includes(parent))) return bad(err(lang, 'page.parentLoop'));
  const height = moving ? heightOf(rows, moving) : 0;
  if (depthOf(rows, parent) + 1 + height > PAGE_LIMITS.depth - 1) return bad(err(lang, 'page.tooDeep', { max: PAGE_LIMITS.depth }));
  return parent;
}

export interface CreateInput { title?: unknown; body?: unknown; parent?: unknown; after?: unknown }

/** Legt eine Seite an (ans Ende, nach `after` oder unter `parent`), protokolliert und meldet es live. */
export function createPage(nb: NotebookRow, input: CreateInput, who: PageWho, bad: Bad, opts: { quiet?: boolean } = {}): PageRow {
  const lang = who.errLang ?? who.lang;
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE board_id = ? AND deleted_at IS NULL', nb.id)!.n;
  if (count >= PAGE_LIMITS.perNotebook) bad(err(lang, 'page.limit', { max: PAGE_LIMITS.perNotebook }));
  const title = checkTitle(input.title, lang, bad);
  const body = checkBody(input.body, lang, bad);
  let parent = checkParent(nb.id, input.parent, null, lang, bad);
  let after: string | null | 'first' = null;
  if (typeof input.after === 'string' && input.after) {
    const ref = get<{ id: string; parent_id: string | null }>('SELECT id, parent_id FROM pages WHERE id = ? AND board_id = ? AND deleted_at IS NULL', input.after, nb.id);
    if (!ref) bad(err(lang, 'page.afterUnknown', { id: input.after.slice(0, 40) }));
    if (input.parent === undefined) parent = ref!.parent_id;
    else if (ref!.parent_id !== parent) bad(err(lang, 'page.afterOtherParent'));
    after = ref!.id;
  }
  const id = nanoid(12);
  const now = Date.now();
  run(
    `INSERT INTO pages (id, team_id, board_id, parent_id, title, body, position, version, created_by, created_at, updated_at, content_by, content_actor, content_ai)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    id, nb.team_id, nb.id, parent, title, body, positionFor(nb.id, parent, after), who.userId, now, now, who.userId, who.actor.slice(0, 80), who.ai ? 1 : 0,
  );
  if (!opts.quiet) {
    log(who, nb.team_id, nb.id, 'page.created', t18('server-content:activity.pageCreated', { page: titleOrUntitled(title, who.lang), board: nb.name }),
      pagePath(nb.team_id, nb.id, id), { pageId: id });
    announce(nb.team_id, nb.id, { page: id, tree: true, cards: true });
  }
  return get<PageRow>('SELECT * FROM pages WHERE id = ?', id)!;
}

/**
 * Zwei Stücke Markdown aneinanderhängen – Listenpunkte an Listenpunkte und Tabellenzeilen an Tabellenzeilen ohne
 * Leerzeile, damit es eine Liste bzw. eine Tabelle bleibt.
 */
const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/;
const TABLE_LINE = /^\s*\|.*\|\s*$/;
export function joinMd(first: string, second: string): string {
  const a = first.trimEnd();
  const b = second.trim();
  if (!a.trim()) return b;
  if (!b) return a.trim();
  const lastLine = a.split('\n').pop() ?? '';
  const firstLine = b.split('\n')[0] ?? '';
  const tight = (LIST_LINE.test(lastLine) && LIST_LINE.test(firstLine)) || (TABLE_LINE.test(lastLine) && TABLE_LINE.test(firstLine));
  return `${a}${tight ? '\n' : '\n\n'}${b}`.trim();
}

export interface BatchPage extends CreateInput {
  /** Statt `parent`: Stelle (ab 0) einer Seite weiter vorn in derselben Liste – so entsteht eine Seite samt Unterseiten in einem Zug */
  parentIndex?: unknown;
}

/**
 * Legt mehrere Seiten in einem Zug an (für KIs): alles oder nichts. Ein Eintrag im Protokoll, eine Meldung an alle,
 * die das Notizbuch offen haben.
 */
export function createPages(nb: NotebookRow, inputs: BatchPage[], who: PageWho, bad: Bad): PageRow[] {
  const lang = who.errLang ?? who.lang;
  if (!inputs.length) bad(err(lang, 'page.nothingToCreate'));
  if (inputs.length > PAGE_LIMITS.createPerCall) bad(err(lang, 'page.tooMany', { max: PAGE_LIMITS.createPerCall }));
  const made: PageRow[] = [];
  tx(() => {
    inputs.forEach((p, i) => {
      let parent = p.parent;
      if (p.parentIndex !== undefined && p.parentIndex !== null) {
        const n = Number(p.parentIndex);
        if (!Number.isInteger(n) || n < 0 || n >= i) bad(err(lang, 'page.parentIndex', { index: i }));
        parent = made[n].id;
      }
      made.push(createPage(nb, { title: p.title, body: p.body, parent, after: p.after }, who, bad, { quiet: true }));
    });
  });
  const first = made[0];
  log(who, nb.team_id, nb.id, made.length === 1 ? 'page.created' : 'pages.created',
    made.length === 1
      ? t18('server-content:activity.pageCreated', { page: titleOrUntitled(first.title, who.lang), board: nb.name })
      : t18('server-content:activity.pagesCreated', { count: made.length, board: nb.name }),
    pagePath(nb.team_id, nb.id, first.id), { pageId: first.id, ...(made.length > 1 ? { pageIds: made.map((m) => m.id) } : {}) });
  announce(nb.team_id, nb.id, { page: first.id, tree: true, cards: true });
  return made;
}

export interface UpdateInput {
  title?: unknown;
  body?: unknown;
  /** Text, der unten angehängt wird (z. B. Notizen aus einer Besprechung) */
  append?: unknown;
  /** Text, der oben eingefügt wird */
  prepend?: unknown;
  /** Stand, der gelesen wurde – passt er nicht mehr, wird nichts gespeichert (PageConflict) */
  ifVersion?: unknown;
}

/** Ändert Titel und/oder Text. Gibt die neue Zeile zurück und ob sich etwas geändert hat. */
export function updatePage(row: PageRow, input: UpdateInput, who: PageWho, bad: Bad): { row: PageRow; changed: boolean } {
  const lang = who.errLang ?? who.lang;
  const has = (k: keyof UpdateInput) => input[k] !== undefined && input[k] !== null;
  if (!has('title') && !has('body') && !has('append') && !has('prepend')) bad(err(lang, 'page.nothingToChange'));
  if (has('body') && (has('append') || has('prepend'))) bad(err(lang, 'page.bodyAndAppend'));
  if (has('ifVersion') && Number(input.ifVersion) !== row.version) throw new PageConflict(row);
  const title = has('title') ? checkTitle(input.title, lang, bad) : row.title;
  let body = row.body;
  if (has('body')) body = checkBody(input.body, lang, bad);
  if (has('prepend')) {
    const add = clean(input.prepend).trim();
    if (add) body = joinMd(add, body);
  }
  if (has('append')) {
    const add = clean(input.append).trim();
    if (add) body = joinMd(body, add);
  }
  body = checkBody(body, lang, bad);
  if (title === row.title && normalizeMd(body) === normalizeMd(row.body)) return { row, changed: false };
  const now = Date.now();
  tx(() => {
    keepVersion(row, who);
    run(`UPDATE pages SET title = ?, body = ?, version = version + 1, updated_at = ?, content_by = ?, content_actor = ?, content_ai = ? WHERE id = ?`,
      title, body, now, who.userId, who.actor.slice(0, 80), who.ai ? 1 : 0, row.id);
  });
  const next = get<PageRow>('SELECT * FROM pages WHERE id = ?', row.id)!;
  if (!recentlyLogged(row.team_id, row.id, who.actor, 10 * 60_000)) {
    log(who, row.team_id, row.board_id, 'page.updated', t18('server-content:activity.pageUpdated', { page: titleOrUntitled(title, who.lang), board: boardName(row.board_id) }),
      pagePath(row.team_id, row.board_id, row.id), { pageId: row.id });
  }
  announce(row.team_id, row.board_id, { page: row.id, version: next.version, by: who.actor, tree: title !== row.title, cards: title !== row.title });
  return { row: next, changed: true };
}

export interface MoveInput {
  /** Neue übergeordnete Seite (null = oben); fehlt es, bleibt die Ebene */
  parent?: unknown;
  /** Nach dieser Seite einordnen; 'first' = ganz vorn; fehlt es, ans Ende */
  after?: unknown;
}

/** Verschiebt eine Seite samt Unterseiten (andere Ebene und/oder andere Stelle). Nicht im Protokoll – wie Verschieben auf dem Board. */
export function movePage(row: PageRow, input: MoveInput, who: PageWho, bad: Bad): PageRow {
  const lang = who.errLang ?? who.lang;
  let parent = row.parent_id;
  if (input.parent !== undefined) parent = checkParent(row.board_id, input.parent, row.id, lang, bad);
  let after: string | null | 'first' = null;
  if (input.after === 'first') after = 'first';
  else if (typeof input.after === 'string' && input.after) {
    const ref = get<{ id: string; parent_id: string | null }>('SELECT id, parent_id FROM pages WHERE id = ? AND board_id = ? AND deleted_at IS NULL', input.after, row.board_id);
    if (!ref || ref.id === row.id) bad(err(lang, 'page.afterUnknown', { id: input.after.slice(0, 40) }));
    if (input.parent === undefined) parent = checkParent(row.board_id, ref!.parent_id, row.id, lang, bad);
    else if (ref!.parent_id !== parent) bad(err(lang, 'page.afterOtherParent'));
    after = ref!.id;
  }
  run('UPDATE pages SET parent_id = ?, position = ? WHERE id = ?', parent, positionFor(row.board_id, parent, after, row.id), row.id);
  announce(row.team_id, row.board_id, { page: row.id, tree: true, cards: true });
  return get<PageRow>('SELECT * FROM pages WHERE id = ?', row.id)!;
}

/** Legt Seiten samt Unterseiten in den Papierkorb (ein Eintrag je Aufruf). Gibt die Kennung und alle betroffenen Seiten zurück. */
export function deletePages(rows: PageRow[], who: PageWho): { batch: string; pages: PageRow[] } {
  const batch = nanoid(10);
  const now = Date.now();
  const gone: PageRow[] = [];
  const heads: { row: PageRow; children: number }[] = [];
  tx(() => {
    for (const row of rows) {
      if (gone.some((g) => g.id === row.id)) continue;
      const siblings = all<{ id: string; parent_id: string | null }>('SELECT id, parent_id FROM pages WHERE board_id = ? AND deleted_at IS NULL', row.board_id);
      const ids = [row.id, ...descendants(siblings, row.id)];
      for (const id of ids) {
        const r = get<PageRow>('SELECT * FROM pages WHERE id = ? AND deleted_at IS NULL', id);
        if (!r) continue;
        run('UPDATE pages SET deleted_at = ?, deleted_by = ?, deleted_batch = ? WHERE id = ?', now, who.actor.slice(0, 80), batch, id);
        gone.push(r);
      }
      heads.push({ row, children: ids.length - 1 });
    }
  });
  for (const { row, children } of heads) {
    const text = children
      ? t18('server-content:activity.pageDeletedWith', { page: titleOrUntitled(row.title, who.lang), board: boardName(row.board_id), count: children })
      : t18('server-content:activity.pageDeleted', { page: titleOrUntitled(row.title, who.lang), board: boardName(row.board_id) });
    log(who, row.team_id, row.board_id, 'page.deleted', text,
      `/t/${row.team_id}/b/${row.board_id}`, { pageId: row.id, batch }, COLORS.danger);
  }
  const boards = new Map(heads.map((h) => [h.row.board_id, h.row.team_id]));
  for (const [boardId, teamId] of boards) announce(teamId, boardId, { tree: true, cards: true });
  return { batch, pages: gone };
}

/** Leert den Papierkorb der Seiten: was länger als 30 Tage darin liegt, ist weg (samt Verknüpfungen mit Aufgaben). */
export function purgePageTrash(now = Date.now()): number {
  const old = all<{ id: string; board_id: string }>('SELECT id, board_id FROM pages WHERE deleted_at IS NOT NULL AND deleted_at < ?', now - PAGE_LIMITS.trashDays * DAY);
  tx(() => {
    for (const p of old) {
      run('DELETE FROM task_refs WHERE board_id = ? AND item_id = ?', p.board_id, p.id);
      run('DELETE FROM pages WHERE id = ?', p.id);
    }
  });
  return old.length;
}
purgePageTrash();

/** Der Papierkorb eines Notizbuchs: je gelöschter Seite ein Eintrag (Unterseiten zählen mit). */
export function pageTrash(boardId: string): PageTrashEntry[] {
  purgePageTrash();
  const rows = all<PageRow>(`SELECT ${LIST_COLUMNS} FROM pages WHERE board_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC`, boardId);
  const out: PageTrashEntry[] = [];
  for (const r of rows) {
    // Oben im Eintrag steht die Seite, deren Elternseite nicht im selben Zug gelöscht wurde
    const parentInBatch = r.parent_id && rows.some((x) => x.id === r.parent_id && x.deleted_batch === r.deleted_batch);
    if (parentInBatch) continue;
    const children = descendants(rows.filter((x) => x.deleted_batch === r.deleted_batch), r.id).length;
    out.push({ id: r.id, title: r.title, children, deletedAt: r.deleted_at!, deletedBy: r.deleted_by ?? '', restoreUntil: r.deleted_at! + PAGE_LIMITS.trashDays * DAY });
  }
  return out;
}

/** Holt eine gelöschte Seite samt ihrer mitgelöschten Unterseiten zurück. Fehlt die Elternseite, kommt sie nach oben. */
export function restorePage(teamId: string, id: unknown, who: PageWho, bad: Bad): PageRow {
  const lang = who.errLang ?? who.lang;
  const row = typeof id === 'string' && ID_RE.test(id)
    ? get<PageRow>('SELECT * FROM pages WHERE id = ? AND team_id = ? AND deleted_at IS NOT NULL', id, teamId) : undefined;
  if (!row) return bad(err(lang, 'page.notInTrash'));
  const nb = get<{ id: string; name: string }>('SELECT id, name FROM boards WHERE id = ?', row.board_id)!;
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE board_id = ? AND deleted_at IS NULL', row.board_id)!.n;
  const rows = all<{ id: string; parent_id: string | null }>('SELECT id, parent_id FROM pages WHERE board_id = ? AND deleted_batch = ?', row.board_id, row.deleted_batch);
  const ids = [row.id, ...descendants(rows, row.id)];
  if (count + ids.length > PAGE_LIMITS.perNotebook) bad(err(lang, 'page.limit', { max: PAGE_LIMITS.perNotebook }));
  const parentOk = row.parent_id && get('SELECT 1 AS ok FROM pages WHERE id = ? AND deleted_at IS NULL', row.parent_id);
  tx(() => {
    for (const pid of ids) run('UPDATE pages SET deleted_at = NULL, deleted_by = NULL, deleted_batch = NULL WHERE id = ?', pid);
    if (!parentOk) run('UPDATE pages SET parent_id = NULL, position = ? WHERE id = ?', positionFor(row.board_id, null, null, row.id), row.id);
  });
  log(who, teamId, row.board_id, 'page.restored', t18('server-content:activity.pageRestored', { page: titleOrUntitled(row.title, who.lang), board: nb.name }),
    pagePath(teamId, row.board_id, row.id), { pageId: row.id }, COLORS.ok);
  announce(teamId, row.board_id, { page: row.id, tree: true, cards: true });
  return get<PageRow>('SELECT * FROM pages WHERE id = ?', row.id)!;
}

/** Setzt eine Seite auf eine frühere Fassung zurück (der Stand davor wird selbst zur Fassung). */
export function restoreVersion(row: PageRow, versionId: unknown, who: PageWho, bad: Bad): PageRow {
  const v = pageVersion(row.id, versionId);
  if (!v) return bad(err(who.errLang ?? who.lang, 'page.versionUnknown'));
  const now = Date.now();
  tx(() => {
    keepVersion(row, who, true);
    run(`UPDATE pages SET title = ?, body = ?, version = version + 1, updated_at = ?, content_by = ?, content_actor = ?, content_ai = ? WHERE id = ?`,
      v.title, v.body ?? '', now, who.userId, who.actor.slice(0, 80), who.ai ? 1 : 0, row.id);
  });
  const next = get<PageRow>('SELECT * FROM pages WHERE id = ?', row.id)!;
  log(who, row.team_id, row.board_id, 'page.versionRestored', t18('server-content:activity.pageVersionRestored', { page: titleOrUntitled(next.title, who.lang), board: boardName(row.board_id) }),
    pagePath(row.team_id, row.board_id, row.id), { pageId: row.id }, COLORS.info);
  announce(row.team_id, row.board_id, { page: row.id, version: next.version, by: who.actor, tree: true, cards: next.title !== row.title });
  return next;
}

// ───────── Aufgaben ─────────

/** Verknüpft eine Aufgabe mit einer Seite (wie mit einem Board-Element). false, wenn sie es schon war. */
export function linkTask(row: PageRow, task: { id: string; title: string }, who: PageWho): boolean {
  const done = run('INSERT OR IGNORE INTO task_refs (task_id, board_id, item_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)', task.id, row.board_id, row.id, who.userId, Date.now());
  if (Number(done.changes) === 0) return false;
  log(who, row.team_id, row.board_id, 'page.task', t18('server-content:activity.pageTaskLinked', { page: titleOrUntitled(row.title, who.lang), task: task.title }),
    pagePath(row.team_id, row.board_id, row.id), { pageId: row.id, taskId: task.id });
  notifyTeam(row.team_id, 'tasks');
  announce(row.team_id, row.board_id, { page: row.id });
  return true;
}

export function unlinkTask(row: PageRow, taskId: string): void {
  run('DELETE FROM task_refs WHERE task_id = ? AND board_id = ? AND item_id = ?', taskId, row.board_id, row.id);
  notifyTeam(row.team_id, 'tasks');
  announce(row.team_id, row.board_id, { page: row.id });
}

// ───────── Suche ─────────

const fold = (s: string) => s.toLocaleLowerCase('de').normalize('NFKC');

/** Sucht in Titeln und Texten aller Seiten des Teams (oder eines Notizbuchs). Alle Wörter müssen vorkommen. */
export function searchPages(teamId: string, query: unknown, o: { boardId?: string | null; limit?: number; untitled?: string } = {}): PageHit[] {
  const words = typeof query === 'string' ? fold(query).split(/\s+/).filter(Boolean).slice(0, 8) : [];
  if (!words.length) return [];
  const rows = all<{ id: string; board_id: string; parent_id: string | null; title: string; body: string; name: string }>(
    `SELECT p.id, p.board_id, p.parent_id, p.title, p.body, b.name FROM pages p JOIN boards b ON b.id = p.board_id
     WHERE p.team_id = ? AND p.deleted_at IS NULL AND (? IS NULL OR p.board_id = ?) ORDER BY p.updated_at DESC LIMIT 5000`,
    teamId, o.boardId ?? null, o.boardId ?? null,
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const hits: (PageHit & { score: number })[] = [];
  for (const r of rows) {
    const plain = mdPlain(r.body).replace(/\n+/g, ' · ');
    const title = fold(r.title);
    const text = fold(plain);
    if (!words.every((w) => title.includes(w) || text.includes(w))) continue;
    const score = words.reduce((n, w) => n + (title.includes(w) ? 10 : 0) + Math.min(5, text.split(w).length - 1), 0);
    const at = Math.min(...words.map((w) => text.indexOf(w)).filter((i) => i >= 0), Infinity);
    let snippet = '';
    if (Number.isFinite(at)) {
      const from = Math.max(0, at - 60);
      snippet = `${from > 0 ? '…' : ''}${plain.slice(from, at + 100).trim()}${at + 100 < plain.length ? '…' : ''}`;
    } else snippet = plain.slice(0, 140) + (plain.length > 140 ? '…' : '');
    hits.push({ id: r.id, boardId: r.board_id, boardName: r.name, title: r.title, snippet, path: pathOf(byId, r.parent_id, o.untitled ?? 'Untitled'), score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, Math.max(1, Math.min(o.limit ?? PAGE_LIMITS.searchHits, 100))).map(({ score: _s, ...h }) => h);
}

// ───────── Vorlagen ─────────

/** Seite „Besprechung“ in einer Sprache: Titel mit Datum und Gliederung. `day` als JJJJ-MM-TT. */
export function meetingPage(lang: string | null | undefined, day: string): { title: string; body: string } {
  const t = (key: string, p?: Record<string, unknown>) => tr(lang, `server-content:notebook.meeting.${key}`, p);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Intl.DateTimeFormat(lang ?? 'en', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : day;
  return {
    title: t('title', { date }),
    body: [`**${t('date')}:** ${date}\n**${t('people')}:** `, `## ${t('topics')}`, '- ', `## ${t('decisions')}`, '- ', `## ${t('tasks')}`, '- [ ] '].join('\n\n'),
  };
}

/** Seite „Tabelle“: eine Liste als Tabelle mit vier Spalten und drei leeren Zeilen – zum gleich Ausfüllen. */
export function tablePage(lang: string | null | undefined): { title: string; body: string } {
  const t = (key: string) => tr(lang, `server-content:notebook.table.${key}`);
  const head = [t('item'), t('who'), t('due'), t('note')];
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const lines = [row(head), row(head.map(() => '---')), ...[1, 2, 3].map(() => row(head.map(() => '')))];
  return { title: t('title'), body: lines.join('\n') };
}

/** Inhalt einer neuen Seite aus einer Vorlage der App. */
export function pageFromTemplate(template: PageTemplate, lang: string | null | undefined, day: string): { title: string; body: string } {
  if (template === 'meeting') return meetingPage(lang, day);
  if (template === 'table') return tablePage(lang);
  return { title: '', body: '' };
}

/** Erste Seiten eines neuen Notizbuchs – in der Sprache der Anfrage. Ohne Protokoll (das Notizbuch selbst steht schon darin). */
export function seedNotebook(nb: NotebookRow, template: NotebookTemplate, who: PageWho): PageRow[] {
  const t = (key: string) => tr(who.lang, `server-content:templates.notebook.${template}.${key}`);
  const noBad: Bad = (m) => { throw new Error(m); };
  const make = (title: string, body: string, parent?: string) => createPage(nb, { title, body, parent }, who, noBad, { quiet: true });
  const day = new Date().toISOString().slice(0, 10);
  switch (template) {
    case 'ideas': {
      const first = make(t('collect'), t('collectBody'));
      make(t('rate'), t('rateBody'));
      make(t('next'), t('nextBody'));
      return [first];
    }
    case 'meetings': {
      const parent = make(t('overview'), t('overviewBody'));
      const m = meetingPage(who.lang, day);
      make(m.title, m.body, parent.id);
      return [parent];
    }
    default:
      return [make(t('first'), '')];
  }
}

/** Zahl der Seiten und die ersten Titel je Notizbuch eines Teams – für die Karten in der Bereichsliste. */
export function notebookCards(teamId: string): Map<string, { count: number; titles: string[] }> {
  const out = new Map<string, { count: number; titles: string[] }>();
  for (const r of all<{ board_id: string; title: string; parent_id: string | null }>(
    `SELECT p.board_id, p.title, p.parent_id FROM pages p JOIN boards b ON b.id = p.board_id
     WHERE b.team_id = ? AND b.kind = 'notebook' AND p.deleted_at IS NULL ORDER BY p.position, p.created_at`, teamId,
  )) {
    const e = out.get(r.board_id) ?? { count: 0, titles: [] };
    e.count++;
    if (!r.parent_id && e.titles.length < 5) e.titles.push(r.title);
    out.set(r.board_id, e);
  }
  return out;
}
