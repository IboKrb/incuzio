// Werkzeuge, mit denen Claude im Chat das Board und die Aufgaben des Teams lesen und bearbeiten kann.
// Bewusst nicht dabei: Löschen. Was Claude anlegt oder ändert, lässt sich von den Leuten im Team wieder entfernen –
// umgekehrt soll ein Missverständnis im Chat nie Arbeit vernichten.
import path from 'node:path';
import { nanoid } from 'nanoid';
import { all, get, numberTask, run, tx, UPLOAD_DIR } from './db.ts';
import { ID_RE, optDate, refsByTask, roleIn } from './routes.ts';
import { rateLimit } from './auth.ts';
import { activityRows, syncCounters } from './extra.ts';
import { imageSize, memberByUsername, readHead, sprintRef } from './lookup.ts';
import { activityTextOf, appUrl, COLORS, countByType, logActivity, t18 } from './activity.ts';
import type { I18nParam } from './activity.ts';
import { tr } from './i18n.ts';
import { buildTaskExport, taskExportCsv, taskExportFilter, taskExportJson, taskExportText } from './task-export.ts';
import { notifyTeam, serverOps } from './ws.ts';
import { unfurl } from './unfurl.ts';
import {
  ARRANGE_ITEMS_INPUT, BOARD_ID, checkInput, clip, CREATE_ITEMS_INPUT, DELETE_ITEMS_INPUT, DIAGRAM_INPUT, ER_MODEL_INPUT, GROUP_ITEMS_INPUT, MOVE_ITEMS_INPUT, SAVE_EVENTS_INPUT, TIMELINE_INPUT,
  TIDY_INPUT,
  UPDATE_CONNECTIONS_INPUT, UPDATE_ITEMS_INPUT,
} from './item-schema.ts';
import { placeBeside, SIDES } from '../shared/layout.ts';
import type { Align, Rect, Side } from '../shared/layout.ts';
import { arrangeDiagram, tidy } from '../shared/tidy.ts';
import { moveToTrash } from './trash.ts';
import { linkItems } from './task-links.ts';
import { dayOf, effortOf, trackStatus } from './task-history.ts';
import { onSprintStatus } from './sprint-snapshots.ts';
import { getStructure, structureUsage } from './structure.ts';
import { withOptionLabels } from './option-text.ts';
import { carryProps, checkProps, findKind, findRelation, findStatus, propsByName, reviewOverdue, structureBrief } from '../shared/structure.ts';
import { itemCodeRefs } from '../shared/code-ref.ts';
import type { StructKind, Structure } from '../shared/structure.ts';
import { checkEvent, getEvent, insertEvent, isDay, listEvents, saveEvent } from './events.ts';
import { buildEr } from '../shared/er-build.ts';
import { buildBriefing, buildProjectMap, lookupFiles, searchItems } from './briefing.ts';
import { buildGraph, graphText, GraphError } from './graph.ts';
import { activeMarks, endMarks, markLine, marksNotice, setMark } from './work-marks.ts';
import { guardOps, ProposalNeeded, recordItemChanges, recordTaskChange, saveProposal } from './ai-review.ts';
import { computeStats, statsPerPerson, statsText } from './stats.ts';
// Berichte: Auf oberster Ebene benutzt diese Datei nichts daraus (Import-Kreis über briefing.ts, § 5.14) –
// die Konstanten für die Schemas kommen aus shared/types.ts und shared/i18n-config.ts.
import { createReport, deleteReports, listReports, mayDeleteReport, reportOut, reportRow, updateReport } from './reports.ts';
import type { ReportRow, Who } from './reports.ts';
import { factsFor, readFacts, reportDoc, reportTitle } from './report-doc.ts';
import { reportMarkdown } from './report-render.ts';
import { createPages, deletePages, depthOf, listPages, movePage, notebookRow, PageConflict, pageDoc, pageInfo, pageRow, pageUrl, restorePage, searchPages, updatePage } from './pages.ts';
import type { NotebookRow, PageRow, PageWho } from './pages.ts';
import { aiActivityFilter, aiListCode, aiReadCode, codeChanges, codeRefs, GitHubError, saveRepoDescription } from './github.ts';
import { aiCodeMap, prepareCodeMap } from './codemap.ts';
import { aiListRepos } from './code-overview.ts';
import { entityFields, entityHeight, entityWidth, erIssueKey, isCard, isMany, parseSql, ratioOf } from '../shared/er.ts';
import type { Card, ErField, ErIssue, ErModel, ErRelation } from '../shared/er.ts';
import { canConnect, connectorOps, inGroup, insideFrame, r1, relBends, routedIds, routeLines, touchedIds, unitsOf, withFrameChildren, wrapRect } from '../shared/geometry.ts';
import { EFFORTS, PAGE_LIMITS, PRIORITIES, REPO_ROLES, REPORT_KINDS, REPORT_LIMITS, SPRINT_STATUSES, TASK_STATUSES } from '../shared/types.ts';
import type { Item, KnowledgeGraph, Op, TaskRef } from '../shared/types.ts';
import { LANG_CODES } from '../shared/i18n-config.ts';

// ───────────────────────── Grundlagen ─────────────────────────

export interface ToolCtx {
  teamId: string;
  /** Bereich, in dem der Chat geführt wird */
  boardId: string;
  /** Für wen gehandelt wird; null bei Aufrufen über die API */
  userId: string | null;
  /** Name fürs Aktivitäts-Protokoll, z. B. „Claude (für Mia)“ oder „Build-Bot (API)“ */
  actor: string;
  /** Herkunftsvermerk an neu angelegten Elementen */
  via: 'claude' | 'api';
  /** Bilder, die in dieser Unterhaltung schon angesehen wurden */
  images: { count: number; bytes: number };
  /** Name des laufenden Werkzeugs und Kennung des Aufrufs – fürs Protokoll der KI-Änderungen (setzt runTool) */
  tool?: string;
  batch?: string;
  /** Gesetzt, wenn ein Mensch einen Vorschlag angenommen hat: Dann gilt die Prüfung auf große Umbauten nicht */
  approvedBy?: string;
  /**
   * Sprache der Person bzw. der Anfrage – nur für das, was Menschen sehen (summary, Aktivitäts-Protokoll).
   * Beschreibungen, Ergebnisse und Fehlermeldungen für das Modell sind immer englisch.
   */
  lang?: string;
  /** Kennung des Schlüssels bzw. der Verbindung bei Aufrufen über REST und MCP (v1.ts → toolCtxOf) – für Ratenbremsen */
  keyId?: string;
}

/** Ein Bild im Werkzeug-Ergebnis – gespeichert wird nur der Verweis, die Bytes kommen beim Senden dazu. */
export interface StoredImage { type: 'image'; source: { type: 'qb_file'; id: string; media_type: string } }
export type StoredBlock = { type: 'text'; text: string } | StoredImage;

export interface ToolOut {
  content: string | StoredBlock[];
  /** Halbsatz für die Anzeige im Chat (in ctx.lang) */
  summary: string;
  items?: string[];
  boardId?: string;
  error?: boolean;
  /** Ergebnis in strukturierter Form – für Aufrufer, die kein Sprachmodell sind (die API) */
  data?: unknown;
  /** Kein Bedienfehler, sondern ein Absturz im Werkzeug */
  fatal?: boolean;
}

class ToolError extends Error {}
function oops(message: string): never {
  throw new ToolError(message);
}

interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, any>;
  /** Nicht für Claude im Chat, nur für Aufrufe über die API */
  apiOnly?: boolean;
  run: (input: any, ctx: ToolCtx) => ToolOut | Promise<ToolOut>;
}

const PASTEL_TYPES = new Set(['note', 'frame', 'entity']);
const INK_TYPES = new Set(['shape', 'draw', 'line', 'text']);
const MAX_ITEMS_PER_BOARD = 8000;

const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;
/** Ganze Zahl zwischen min und max; alles andere ergibt `def` */
const intIn = (v: unknown, min: number, max: number, def: number): number =>
  (Number.isInteger(v) ? Math.min(max, Math.max(min, v as number)) : def);
const actorOf = (ctx: ToolCtx) => ctx.actor;

/** Ein Bereich des Teams. Notizbücher haben keine Elemente – Werkzeuge für Elemente bekommen dort einen Hinweis auf die Seiten. */
function boardOf(ctx: ToolCtx, id?: string, o: { notebooks?: boolean } = {}) {
  const boardId = id ?? ctx.boardId;
  const b = ID_RE.test(boardId)
    ? get<{ id: string; name: string; kind: string }>('SELECT id, name, kind FROM boards WHERE id = ? AND team_id = ?', boardId, ctx.teamId)
    : undefined;
  if (!b) oops(`The board “${boardId}” does not exist in this team. get_overview lists all boards with their IDs.`);
  if (b!.kind === 'notebook' && !o.notebooks) {
    oops(`“${b!.name}” is a notebook – it consists of pages, not board items. Use list_pages, read_page, create_pages and update_page there.`);
  }
  return b!;
}

/** Herkunft und Stand eines Elements: wer den Inhalt zuletzt geändert hat und wann (= Version für `if_version`). */
export interface Origin { version: number; actor: string | null; at: number | null }

/** Herkunft aller Elemente eines Bereichs (Verschieben zählt nicht als Änderung). */
export function originsOf(boardId: string): Map<string, Origin> {
  const out = new Map<string, Origin>();
  for (const r of all<any>(
    `SELECT i.id, i.content_at, i.updated_at, COALESCE(i.content_actor, u.display_name) AS actor
     FROM items i LEFT JOIN users u ON u.id = i.content_by WHERE i.board_id = ?`, boardId,
  )) out.set(r.id, { version: r.content_at ?? r.updated_at ?? 0, actor: r.actor ?? null, at: r.content_at ?? null });
  return out;
}

/** Herkunft und Prüfvermerk für Ausgaben an KIs. Mit der Struktur des Teams wird auch ein veralteter Prüfvermerk gemeldet. */
export function originOut(it: Item, origin?: Origin, st?: Structure): Record<string, unknown> {
  const v = it.data.verified;
  const verifiedAt = v && typeof v.at === 'number' ? v.at : 0;
  const ai = typeof it.data.aiEdit === 'number' ? it.data.aiEdit : 0;
  return {
    ...(origin ? { version: origin.version } : {}),
    ...(origin?.actor ? { changed_by: origin.actor } : {}),
    ...(origin?.at ? { changed_at: new Date(origin.at).toISOString().slice(0, 16) } : {}),
    ...(verifiedAt ? { verified: { by: String(v.name ?? ''), at: new Date(verifiedAt).toISOString().slice(0, 10) } } : {}),
    ...(verifiedAt && origin?.at && origin.at > verifiedAt + 1000 ? { changed_after_verification: true } : {}),
    ...(st && reviewOverdue(verifiedAt, st) ? { verification_outdated: true } : {}),
    ...(ai > verifiedAt ? { unverified_ai_content: true } : {}),
  };
}

/** Stimmt der Stand, den eine KI gelesen hat, noch? Sonst Fehler mit dem neuen Stand. */
function checkVersion(where: string, it: Item, want: unknown, origin?: Origin) {
  if (want === undefined || want === null) return;
  const cur = origin?.version ?? 0;
  if (Number(want) !== cur) {
    oops(`${where}: “${nameOf(it)}” has been changed since you read it${origin?.actor ? ` (by ${origin.actor}${origin.at ? `, ${new Date(origin.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''})` : ''}. ` +
      `Current state: version ${cur}. Nothing was saved. Read the item again (get_item), then decide.`);
  }
}

export function itemsOf(boardId: string): Record<string, Item> {
  const out: Record<string, Item> = {};
  for (const r of all<any>('SELECT id, type, x, y, w, h, z, data, created_by FROM items WHERE board_id = ?', boardId)) {
    out[r.id] = { id: r.id, type: r.type, x: r.x, y: r.y, w: r.w, h: r.h, z: r.z, data: JSON.parse(r.data), by: r.created_by };
  }
  return out;
}

function bbox(list: { x: number; y: number; w: number; h: number }[]) {
  if (!list.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of list) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Wendet Änderungen auf eine Arbeitskopie an (wie der Client), damit Folge-Berechnungen den neuen Stand sehen. */
function applyTo(items: Record<string, Item>, ops: Op[]) {
  for (const op of ops) {
    if (op.op === 'put') items[op.item.id] = op.item;
    else if (op.op === 'del') delete items[op.id];
    else if (op.op === 'patch' && items[op.id]) {
      const { data, ...rest } = op.patch;
      items[op.id] = { ...items[op.id], ...rest, data: data ? { ...items[op.id].data, ...data } : items[op.id].data };
    }
  }
}

/** Schreibt Änderungen aufs Board: speichert, verteilt live an alle und zieht angedockte Pfeile nach. */
export function commitOps(ctx: ToolCtx, boardId: string, items: Record<string, Item>, ops: Op[]) {
  // Große Umbauten werden zum Vorschlag (wirft ProposalNeeded); sonst merken wir uns den Stand vorher fürs Protokoll
  guardOps(ctx, boardId, items, ops);
  const before = new Map<string, Item | null>();
  for (const op of ops) {
    const id = op.op === 'put' ? op.item.id : op.id;
    if (!before.has(id)) before.set(id, items[id] ? structuredClone(items[id]) : null);
  }
  applyTo(items, ops);
  const follow = connectorOps(items, touchedIds(ops), routedIds(ops));
  applyTo(items, follow);
  serverOps(boardId, [...ops, ...follow], { teamId: ctx.teamId, actor: actorOf(ctx), userId: ctx.userId, lang: ctx.lang });
  recordItemChanges(ctx, boardId, ops, before, items);
  notifyTeam(ctx.teamId, 'boards');
}

// ───────────────────────── Größen schätzen ─────────────────────────
// Der Server kann Text nicht ausmessen. Die Schätzung ist bewusst großzügig, damit nichts abgeschnitten wird.

function wrappedLines(text: string, charsPerLine: number): number {
  let n = 0;
  for (const line of text.split('\n')) n += Math.max(1, Math.ceil(line.length / charsPerLine));
  return n;
}
function noteSize(text: string, w?: number) {
  const width = w ?? (text.length > 260 ? 300 : text.length > 120 ? 240 : 200);
  const lines = Math.ceil(wrappedLines(text, Math.max(8, Math.floor((width - 28) / 8.4))) * 1.15);
  return { w: width, h: Math.max(150, Math.ceil(lines * 21.6) + 36) };
}
function textSize(text: string, size: number, w?: number) {
  const charW = size * 0.56;
  const longest = Math.max(...text.split('\n').map((l) => l.length), 1);
  const width = w ?? Math.min(720, Math.max(80, Math.ceil(longest * charW) + 16));
  const lines = wrappedLines(text, Math.max(4, Math.floor((width - 8) / charW)));
  return { w: width, h: Math.ceil(lines * size * 1.22) + 4 };
}
const checklistHeight = (rows: number) => 60 + rows * 34 + 40;

/** Titel, Beschreibung und Link für die Details eines neuen Elements (`titleIsHeading`: Titel gehört zum Element selbst). */
function detailsOf(s: any, where: string, titleIsHeading: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  if (!titleIsHeading && typeof s.title === 'string' && s.title.trim()) out.title = s.title.trim().slice(0, 200);
  if (typeof s.description === 'string' && s.description.trim()) out.desc = s.description.replace(/\r\n/g, '\n').trim().slice(0, 5000);
  if (typeof s.link === 'string' && s.link.trim()) {
    let url: URL | null = null;
    try { url = new URL(s.link.trim()); } catch { /* unten gemeldet */ }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) oops(`${where}.link: “${s.link}” is not a valid address (http or https).`);
    out.link = url!.href;
  }
  return out;
}

/**
 * Art, Felder und Status aus einer Eingabe (Struktur des Teams). Unbekannte Arten, falsche Auswahl-Werte und fehlende
 * Pflichtfelder sind Fehler – so halten sich alle KIs an denselben Wortschatz. `old` ist das bisherige Element.
 */
function roleData(s: any, where: string, st: Structure, old?: Item): { data: Record<string, any>; kind?: StructKind } {
  const data: Record<string, any> = {};
  let kind = old ? findKind(st, old.data.role) : undefined;
  if (s.role !== undefined) {
    if (s.role === null || (typeof s.role === 'string' && !s.role.trim())) {
      data.role = null;
      data.props = null;
      kind = undefined;
    } else {
      const found = findKind(st, s.role);
      if (!found) {
        oops(`${where}.role: The item type “${s.role}” does not exist in this team's structure. Possible: ${st.kinds.map((x) => x.name).join(', ')}. get_structure shows all of them with their fields.`);
      }
      data.role = found!.id;
      kind = found;
    }
  }
  // Art gewechselt: passende Felder kommen mit, der Rest landet in der Beschreibung
  let carried: Record<string, string> = {};
  if (old && s.role !== undefined && old.data.role && old.data.role !== (kind?.id ?? null) && old.data.props) {
    const c = carryProps(findKind(st, old.data.role), kind, old.data.props, old.data.desc);
    carried = c.props ?? {};
    if (c.desc !== undefined) data.desc = c.desc;
  }
  if (s.props !== undefined || (s.role !== undefined && kind)) {
    if (!kind) oops(`${where}.props: fields only exist together with an item type (\`role\`).`);
    const before = old && old.data.role === kind!.id && old.data.props && typeof old.data.props === 'object' ? old.data.props : carried;
    const checked = checkProps(kind!, s.props, before);
    if (checked.error) oops(`${where}: ${checked.error}`);
    data.props = Object.keys(checked.value!).length ? checked.value : null;
  }
  if (s.state !== undefined) {
    if (s.state === null || (typeof s.state === 'string' && !s.state.trim())) data.state = null;
    else {
      const found = findStatus(st, s.state);
      if (!found) oops(`${where}.state: The status “${s.state}” does not exist. Possible: ${st.statuses.map((x) => x.name).join(', ')}.`);
      data.state = found!.id;
    }
  }
  return { data, kind };
}

/** Verbindungs-Art aus einer Eingabe; ohne eigene Beschriftung trägt der Pfeil den Namen der Art. */
function relationData(c: any, where: string, st: Structure, hasLabel: boolean): Record<string, any> {
  if (c.relation === undefined) return {};
  if (c.relation === null || (typeof c.relation === 'string' && !c.relation.trim())) return { rel: null };
  const rel = findRelation(st, c.relation);
  if (!rel) oops(`${where}.relation: The connection type “${c.relation}” does not exist. Possible: ${st.relations.map((x) => x.name).join(', ')}.`);
  return { rel: rel!.id, ...(hasLabel ? {} : { title: rel!.name }), ...(rel!.dashed && c.dashed === undefined ? { dash: true } : {}) };
}

/** Art, Status und Felder eines Elements in Worten (für KIs). */
export function roleOut(it: Item, st: Structure): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (it.type === 'line') {
    const rel = findRelation(st, it.data.rel);
    if (rel) o.relation = rel.name;
    return o;
  }
  const kind = findKind(st, it.data.role);
  if (kind) {
    o.role = kind.name;
    const props = propsByName(kind, it.data.props);
    if (Object.keys(props).length) o.props = props;
  }
  const state = findStatus(st, it.data.state);
  if (state) o.state = state.name;
  return o;
}

// ───────────────────────── Elemente beschreiben ─────────────────────────

const VIEWABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function brief(it: Item, frames: Item[], full = false, origin?: Origin, st?: Structure): Record<string, unknown> {
  const d = it.data;
  const t = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? clip(v.trim(), full ? 20_000 : max) : undefined);
  const o: Record<string, unknown> = { id: it.id, type: it.type };
  if (it.type !== 'line') Object.assign(o, { x: Math.round(it.x), y: Math.round(it.y), w: Math.round(it.w), h: Math.round(it.h) });
  switch (it.type) {
    case 'note': o.text = t(d.text, 500); o.color = d.color; break;
    case 'text': o.text = t(d.text, 500); o.size = d.size; break;
    case 'shape': o.shape = d.kind ?? 'rect'; o.text = t(d.text, 300); break;
    case 'frame': o.title = t(d.title, 200); o.color = d.color; break;
    case 'checklist':
      o.title = t(d.title, 200);
      o.entries = (Array.isArray(d.items) ? d.items : []).map((r: any) => ({ text: clip(String(r.text ?? ''), 200), done: !!r.done }));
      break;
    case 'image':
      o.name = t(d.name, 120);
      o.viewable = typeof d.fileId === 'string' && VIEWABLE.has(String(d.mime ?? '')) ? true : undefined;
      break;
    case 'video': case 'file': o.name = t(d.name, 120); break;
    case 'link': o.url = d.url; o.title = t(d.title, 200); o.preview = t(d.description, 240); break;
    case 'embed': o.url = d.url; o.provider = d.provider; o.title = t(d.title, 200); break;
    case 'line':
      o.from = d.from ?? null; o.to = d.to ?? null; o.arrow = !!d.arrow; o.label = t(d.title, 60); o.dashed = d.dash ? true : undefined;
      Object.assign(o, relationOut(it));
      break;
    case 'entity':
      o.name = t(d.name, 120);
      o.fields = fieldsOut(it);
      break;
  }
  if (it.type !== 'frame' && it.type !== 'checklist' && it.type !== 'link' && it.type !== 'embed' && it.type !== 'line') o.title ??= t(d.title, 200);
  o.description = t(d.desc, 400);
  if (typeof d.link === 'string' && d.link.trim()) o.link = d.link.trim();
  if (Number(d.cc) > 0) o.comments = Number(d.cc);
  if (Number(d.tc) > 0) o.linked_tasks = Number(d.tc);
  if (it.type !== 'frame' && it.type !== 'line') {
    const frame = frames.find((f) => insideFrame(it, f));
    if (frame) o.frame = frame.id;
  }
  if (st) Object.assign(o, roleOut(it, st));
  Object.assign(o, originOut(it, origin, st));
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

/** Spalten einer Tabelle (ER-Modell), wie Chat, REST und MCP sie ausgeben. */
export function fieldsOut(it: Item) {
  return entityFields(it).map((f) => ({
    id: f.id, name: f.name, type: f.type, ...(f.pk ? { pk: true } : {}), ...(f.fk ? { fk: true } : {}),
    ...(f.nn ? { not_null: true } : {}), ...(f.uq ? { unique: true } : {}), ...(f.ref ? { references: f.ref } : {}),
  }));
}

/** Angaben einer Beziehung im ER-Modell (leer bei einem gewöhnlichen Pfeil). */
export function relationOut(line: Item): Record<string, unknown> {
  const d = line.data;
  if (!isCard(d.cardA) && !isCard(d.cardB)) return {};
  return {
    cardinality: ratioOf(isCard(d.cardA) ? d.cardA : 'one', isCard(d.cardB) ? d.cardB : 'many'),
    ends: { from: d.cardA ?? null, to: d.cardB ?? null },
    ...(d.notation ? { notation: d.notation } : {}),
    ...(d.fromField ? { from_field: d.fromField } : {}),
    ...(d.toField ? { to_field: d.toField } : {}),
  };
}

export function nameOf(it: Item): string {
  const raw = [it.data.title, it.data.name, it.data.text].find((v) => typeof v === 'string' && v.trim());
  return raw ? clip(String(raw).trim().split('\n')[0], 60) : it.type;
}

export function searchText(it: Item): string {
  const d = it.data;
  const rows = Array.isArray(d.items) ? d.items.map((r: any) => r.text) : [];
  return [d.text, d.title, d.name, d.desc, d.url, d.description, d.link, ...rows].filter((v) => typeof v === 'string').join('\n').toLowerCase();
}

// ───────────────────────── Anordnen ─────────────────────────

interface Box { id: string; x: number; y: number; w: number; h: number }

/** Verteilt Kästen als Raster ab (x0, y0); Spaltenbreite und Zeilenhöhe richten sich nach dem größten Kasten. */
function gridLayout(list: Box[], cols: number, x0: number, y0: number, gap: number) {
  const colW: number[] = [];
  const rowH: number[] = [];
  list.forEach((b, i) => {
    colW[i % cols] = Math.max(colW[i % cols] ?? 0, b.w);
    rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)] ?? 0, b.h);
  });
  list.forEach((b, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    let x = x0;
    for (let k = 0; k < c; k++) x += colW[k] + gap;
    let y = y0;
    for (let k = 0; k < r; k++) y += rowH[k] + gap;
    b.x = r1(x);
    b.y = r1(y);
  });
  return {
    w: colW.reduce((n, v) => n + v, 0) + gap * Math.max(0, colW.length - 1),
    h: rowH.reduce((n, v) => n + v, 0) + gap * Math.max(0, rowH.length - 1),
  };
}

/** Verschiebt Elemente an neue Positionen; was in einem verschobenen Rahmen liegt, wandert mit. */
function moveOps(items: Record<string, Item>, targets: Map<string, { x: number; y: number }>): Op[] {
  const ops: Op[] = [];
  const done = new Set<string>();
  for (const [id, pos] of targets) {
    const it = items[id];
    if (!it) continue;
    const dx = r1(pos.x) - it.x;
    const dy = r1(pos.y) - it.y;
    if (!dx && !dy) continue;
    ops.push({ op: 'patch', id, patch: { x: r1(pos.x), y: r1(pos.y) } });
    done.add(id);
    if (it.type !== 'frame') continue;
    for (const key in items) {
      const child = items[key];
      // Ein Rahmen ist eine Gruppe: alles darin wandert mit, auch Rahmen, die ganz darin liegen
      if (targets.has(child.id) || done.has(child.id) || !inGroup(child, it)) continue;
      // Angedockte Linien folgen ihren Objekten von selbst
      if (child.type === 'line' && (child.data.from || child.data.to)) continue;
      done.add(child.id);
      ops.push({ op: 'patch', id: child.id, patch: { x: r1(child.x + dx), y: r1(child.y + dy) } });
    }
  }
  return ops;
}

const GAP = 24;
const PAD = 32;
const TOP = 40;

/** Platzangabe „neben einem anderen Element“ aus einer Eingabe lesen (rightOf, leftOf, above, below). */
function sideOf(s: any, where: string): { side: Side; key: string; gap: number; align: Align } | null {
  const given = SIDES.filter((k) => typeof s[k] === 'string' && s[k].trim());
  if (!given.length) return null;
  if (given.length > 1) oops(`${where}: only one of ${given.join(', ')} is possible.`);
  return { side: given[0], key: s[given[0]].trim(), gap: num(s.gap, 0, 2000) ?? 40, align: s.align ?? 'center' };
}

/** Was beim Platzieren neben `anchor` im Weg liegen kann: alles außer Linien und den Rahmen, in denen der Bezug selbst liegt. */
function obstaclesFor(anchor: Item, all: Item[], skip: Set<string>): Rect[] {
  return all.filter((o) => o.type !== 'line' && o.id !== anchor.id && !skip.has(o.id) && !(o.type === 'frame' && insideFrame(anchor, o)));
}

/** Der Rahmen, in dem `it` liegt (falls einer). */
const hostFrame = (it: Item, all: Item[], skip?: Set<string>) =>
  it.type === 'frame' ? undefined : all.find((o) => o.type === 'frame' && o.id !== it.id && !skip?.has(o.id) && insideFrame(it, o));

/** Neue Lage eines Rahmens, damit `r` mit Rand hineinpasst – oder null, wenn er schon groß genug ist. */
function grownFrame(frame: Rect, r: Rect): Rect | null {
  const x1 = Math.min(frame.x, r.x - PAD);
  const y1 = Math.min(frame.y, r.y - TOP);
  const x2 = Math.max(frame.x + frame.w, r.x + r.w + PAD);
  const y2 = Math.max(frame.y + frame.h, r.y + r.h + PAD);
  if (x1 === frame.x && y1 === frame.y && x2 === frame.x + frame.w && y2 === frame.y + frame.h) return null;
  return { x: r1(x1), y: r1(y1), w: r1(x2 - x1), h: r1(y2 - y1) };
}

/** Größe einer Form, in die ihr Text passt. */
function shapeSize(text: string, kind: string) {
  const longest = Math.max(...text.split('\n').map((l) => l.length), 1);
  let w = Math.max(160, Math.min(260, longest * 9 + 48));
  const lines = wrappedLines(text, Math.max(8, Math.floor((w - 36) / 8.6)));
  let h = Math.max(80, Math.ceil(lines * 20) + 44);
  if (kind === 'diamond') {
    w = Math.round(w * 1.3);
    h = Math.round(Math.max(120, h * 1.5));
  } else if (kind === 'ellipse') {
    w = Math.round(w * 1.1);
    h = Math.round(h * 1.15);
  }
  return { w, h };
}

const lineLabel = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '');

/**
 * Legt die Wege neuer Verbindungen fest – alle zusammen, damit sie sich nicht überdecken.
 * `after` ist der Stand des Boards mit den neuen Elementen; die Linien darin bekommen ihre Geometrie.
 */
function routeNew(after: Record<string, Item>, lines: Item[]) {
  for (const l of lines) after[l.id] = l;
  const geo = routeLines(after, lines.map((l) => l.id));
  for (const l of lines) {
    const g = geo.get(l.id)!;
    Object.assign(l, { x: g.x, y: g.y, w: g.w, h: g.h });
    Object.assign(l.data, { a: g.a, b: g.b, ...(g.pts ? { pts: g.pts } : {}) });
  }
}

// ───────────────────────── Werkzeuge: Lesen ─────────────────────────


const getOverview: ToolDef = {
  name: 'get_overview',
  description:
    'Overview of the team: members with username and roles, all boards with ID (notebooks – boards made of pages – with kind “notebook”), sprints with progress and the number of tasks per status. ' +
    'Call it before you assign tasks to someone, name a sprint or work on another board – that way you know the right usernames and IDs.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  run(_input, ctx) {
    const team = get<{ name: string; description: string }>('SELECT name, description FROM teams WHERE id = ?', ctx.teamId)!;
    const members = all<any>(
      `SELECT u.username, u.display_name, m.role, m.job_roles FROM team_members m JOIN users u ON u.id = m.user_id
       WHERE m.team_id = ? ORDER BY m.joined_at`, ctx.teamId,
    ).map((m) => {
      let roles: string[] = [];
      try { roles = JSON.parse(m.job_roles); } catch { /* leer */ }
      return { username: m.username, name: m.display_name, rights: m.role, roles };
    });
    const boards = all<any>(
      `SELECT b.id, b.name, b.description, b.kind, (SELECT COUNT(*) FROM items i WHERE i.board_id = b.id) AS n,
         (SELECT COUNT(*) FROM pages p WHERE p.board_id = b.id AND p.deleted_at IS NULL) AS pages
       FROM boards b WHERE b.team_id = ? ORDER BY b.created_at`, ctx.teamId,
    ).map((b) => ({
      id: b.id, name: b.name, description: b.description || undefined,
      // Notizbücher bestehen aus Seiten (list_pages), freie Flächen aus Elementen (read_board)
      ...(b.kind === 'notebook' ? { kind: 'notebook', pages: b.pages } : { items: b.n }),
      current: b.id === ctx.boardId || undefined,
    }));
    const sprints = all<any>('SELECT * FROM sprints WHERE team_id = ? ORDER BY created_at', ctx.teamId).map((s) => {
      const c = get<any>("SELECT COUNT(*) AS total, SUM(status = 'done') AS done FROM tasks WHERE team_id = ? AND sprint_id = ?", ctx.teamId, s.id);
      return { id: s.id, name: s.name, goal: s.goal || undefined, start_date: s.start_date, end_date: s.end_date, status: s.status, tasks: c.total, done: c.done ?? 0 };
    });
    const tasks: Record<string, number> = {};
    for (const r of all<any>('SELECT status, COUNT(*) AS n FROM tasks WHERE team_id = ? GROUP BY status', ctx.teamId)) tasks[r.status] = r.n;
    return {
      content: JSON.stringify({ team: team.name, ...(team.description ? { project: clip(team.description, 600) } : {}), members, boards, sprints, tasks_by_status: tasks }),
      summary: tr(ctx.lang, 'api:summary.overview'),
    };
  },
};

const readBoard: ToolDef = {
  name: 'read_board',
  description:
    'Reads the items of a board: notes, texts, checklists, frames, shapes, images, videos, files, links and arrows – one line per item with ID, ' +
    'position (x to the right, y down, in pixels at 100 % zoom), size and content. `frame` names the frame an item lies in. ' +
    'Always call it before you talk about the board\'s content or create or move something there – never guess what is on the board. ' +
    'Long texts are shortened (get_item returns them in full). On large boards, narrow it down with `frame_id`, `types` or `search`, or read on with `offset`.',
  input_schema: {
    type: 'object',
    properties: {
      board_id: BOARD_ID,
      types: { type: 'array', items: { type: 'string', enum: ['note', 'text', 'checklist', 'frame', 'shape', 'image', 'video', 'file', 'link', 'embed', 'line', 'draw', 'entity'] }, description: 'Only these item types.' },
      roles: { type: 'array', items: { type: 'string' }, description: 'Only items of these item types from the team\'s structure (name or ID, e.g. ["Interface", "Module"]). For arrows: connection types.' },
      state: { type: 'string', description: 'Only items with this status from the structure (e.g. “in progress”).' },
      frame_id: { type: 'string', description: 'Only items that lie in this frame.' },
      search: { type: 'string', description: 'Only items whose text, title, name, description or link contains this (case-insensitive).' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Only exactly these items.' },
      compact: { type: 'boolean', description: 'true = omit pixel coordinates and styling for ~50% fewer tokens (ideal for reading architecture).' },
      offset: { type: 'integer', description: 'Skip this many matches (to read on).' },
      limit: { type: 'integer', description: 'At most this many items (default 200, maximum 400).' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const items = itemsOf(board.id);
    const everything = Object.values(items);
    const frames = everything.filter((i) => i.type === 'frame');
    const st = getStructure(ctx.teamId).structure;
    let list = everything;
    if (input.types?.length) list = list.filter((i) => input.types.includes(i.type));
    if (input.roles?.length) {
      const kinds = new Set<string>();
      const rels = new Set<string>();
      for (const r of input.roles as string[]) {
        const kind = findKind(st, r);
        const rel = findRelation(st, r);
        if (!kind && !rel) oops(`“${r}” is neither an item type nor a connection type in the structure. Item types: ${st.kinds.map((x) => x.name).join(', ')}.`);
        if (kind) kinds.add(kind.id);
        if (rel) rels.add(rel.id);
      }
      list = list.filter((i) => (i.type === 'line' ? rels.has(i.data.rel) : kinds.has(i.data.role)));
    }
    if (input.state) {
      const state = findStatus(st, input.state);
      if (!state) oops(`The status “${input.state}” does not exist. Possible: ${st.statuses.map((x) => x.name).join(', ')}.`);
      list = list.filter((i) => i.data.state === state!.id);
    }
    if (input.ids?.length) list = list.filter((i) => input.ids.includes(i.id));
    if (input.frame_id) {
      const frame = items[input.frame_id];
      if (frame?.type !== 'frame') oops(`“${input.frame_id}” is not a frame on this board.`);
      list = list.filter((i) => i.id !== frame.id && i.type !== 'frame' && insideFrame(i, frame));
    }
    if (input.search?.trim()) {
      const q = input.search.trim().toLowerCase();
      list = list.filter((i) => searchText(i).includes(q));
    }
    // Rahmen zuerst, danach in Leserichtung
    list.sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || a.y - b.y || a.x - b.x);
    const offset = Math.max(0, input.offset ?? 0);
    const limit = Math.min(400, Math.max(1, input.limit ?? 200));
    const page = list.slice(offset, offset + limit);
    const box = bbox(everything.filter((i) => i.type !== 'line'));
    const head = [
      `Board “${board.name}” (id ${board.id}): ${everything.length} ${everything.length === 1 ? 'item' : 'items'} in total` +
        (box ? `, area x ${Math.round(box.x)} to ${Math.round(box.x + box.w)}, y ${Math.round(box.y)} to ${Math.round(box.y + box.h)}` : ' – the board is empty'),
      list.length === everything.length && !offset && page.length === list.length
        ? 'All items:'
        : `${list.length} ${list.length === 1 ? 'match' : 'matches'}, showing ${page.length ? `${offset + 1} to ${offset + page.length}` : 'none'}.` +
          (offset + page.length < list.length ? ` Read on with offset ${offset + page.length}.` : ''),
    ];
    const origins = originsOf(board.id);
    const frameNames = new Map(frames.map((f) => [f.id, nameOf(f)]));
    const compactLine = (i: Item) => {
      const b = brief(i, frames, false, origins.get(i.id), st) as Record<string, any>;
      if (i.type === 'line') {
        return `[${b.id}] -> ${b.from ?? '?'} to ${b.to ?? '?'}${b.relation ? ` (${b.relation})` : ''}${b.label ? ` "${b.label}"` : ''}${b.cardinality ? ` [${b.cardinality}]` : ''}`;
      }
      const tag = b.role ?? b.type;
      const headText = b.title || b.name || b.text || '';
      const extra: string[] = [];
      if (b.state) extra.push(b.state);
      if (b.frame && frameNames.has(b.frame)) extra.push(`in:${frameNames.get(b.frame)}`);
      if (b.props && Object.keys(b.props).length) extra.push(Object.entries(b.props).map(([k, v]) => `${k}=${v}`).join('; '));
      if (b.verified) extra.push('verified');
      else if (b.unverified_ai_content) extra.push('unverified(AI)');
      if (b.version) extra.push(`v:${b.version}`);
      const desc = b.description ? ` — ${clip(String(b.description), 120)}` : (b.title && b.text && b.text !== b.title ? ` — ${clip(String(b.text), 120)}` : '');
      return `[${b.id}] ${tag}: ${headText}${extra.length ? ` (${extra.join(' · ')})` : ''}${desc}`;
    };
    return {
      content: [...head, ...page.map((i) => (input.compact ? compactLine(i) : JSON.stringify(brief(i, frames, false, origins.get(i.id), st))))].join('\n'),
      summary: page.length
        ? tr(ctx.lang, 'api:summary.boardRead', { count: page.length, board: clip(board.name, 30) })
        : tr(ctx.lang, 'api:summary.boardReadEmpty', { board: clip(board.name, 30) }),
      boardId: board.id,
    };
  },
};

const getStructureTool: ToolDef = {
  name: 'get_structure',
  description:
    'The team\'s structure: which item types exist (e.g. Module, Interface, Decision) with their fields, which connection types (e.g. “calls”) and which statuses (e.g. planned, done). ' +
    'This is the shared vocabulary of all people and AIs in the team. Call it before you create or classify items. ' +
    'When creating and updating, give the item type as `role`, fields as `props` ({ "Field name": "value" }) and the status as `state`; for connections the type as `relation`. ' +
    'Required fields must be set, choice fields only accept their options. read_board filters with `roles` and `state`. `in_use` counts how often each type already occurs. ' +
    '`review_after_days`: after this many days a review counts as outdated – such items carry `verification_outdated` (0 = never).',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  run(_input, ctx) {
    const info = getStructure(ctx.teamId);
    const usage = structureUsage(ctx.teamId);
    // Auswahl-Felder bekommen `labels` (Wert → Text); `options` bleiben die gespeicherten Werte. Englisch wie die Namen
    // hier und alles, was das Modell liest (ctx.lang gilt nur für Menschen) – REST /structure nimmt die Sprache der Anfrage.
    const brief = withOptionLabels(structureBrief(info.structure), 'en');
    const data = {
      ...brief,
      kinds: brief.kinds.map((x) => ({ ...x, in_use: usage.kinds[x.id] ?? 0 })),
      relations: brief.relations.map((x) => ({ ...x, in_use: usage.relations[x.id] ?? 0 })),
      statuses: brief.statuses.map((x) => ({ ...x, in_use: usage.statuses[x.id] ?? 0 })),
      version: info.version,
    };
    return { content: JSON.stringify(data), summary: tr(ctx.lang, 'api:summary.structure'), data };
  },
};

const getBriefing: ToolDef = {
  name: 'get_briefing',
  description:
    'The overview of the whole project in one call – call it first when you are new: what it is about, the current goal (sprint, next milestone, goals in progress), ' +
    'the architecture (items per type from the structure, e.g. applications, modules, interfaces), open decisions, terms, rules and hints, all boards with their frames and their summary, ' +
    'and the recent changes. Each entry states its review state (verified, unverified (AI), changed since review, review outdated) – don\'t take unverified content as fact. ' +
    'You don\'t have to read large boards in full afterwards: continue specifically with get_item, search_items or read_board. With `board_id` only one board.',
  input_schema: {
    type: 'object',
    properties: { board_id: { type: 'string', description: 'Only summarize this board (project description, goal and activity still apply to the whole team).' } },
    additionalProperties: false,
  },
  run(input, ctx) {
    const boardId = input.board_id ? boardOf(ctx, input.board_id, { notebooks: true }).id : undefined;
    const { text, data } = buildBriefing(ctx.teamId, boardId);
    // Den Text gibt es für die REST-API auch als Markdown (GET /briefing?format=text)
    return { content: text, summary: tr(ctx.lang, 'api:summary.briefing'), data: { ...data, markdown: text } };
  },
};

const searchItemsTool: ToolDef = {
  name: 'search_items',
  description:
    'Searches all of the team\'s boards: by text (in text, title, name, description, link and fields), by item type from the structure (`roles`, e.g. ["Interface"]) and by status. ' +
    'Per match: board, ID, type, status, frame, a text passage with the search term and the review state. Continue with get_item (id and board_id from the match). ' +
    'A text search also lists matching pages from notebooks (continue with read_page). ' +
    'Give at least one of text, roles or state.',
  input_schema: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'Search term or phrase (case-insensitive).' },
      roles: { type: 'array', items: { type: 'string' }, description: 'Only items of these item types (name or ID).' },
      state: { type: 'string', description: 'Only items with this status (e.g. “in progress”).' },
      board_id: { type: 'string', description: 'Only search this board.' },
      limit: { type: 'integer', description: 'At most this many matches (default 30, maximum 100).' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    if (input.board_id) boardOf(ctx, input.board_id, { notebooks: true });
    let found: ReturnType<typeof searchItems>;
    try {
      found = searchItems(ctx.teamId, input);
    } catch (err) {
      oops((err as Error).message);
    }
    // Seiten in Notizbüchern gleich mit – wer „alles zu X“ sucht, soll die Besprechungsnotizen nicht übersehen
    const pages = typeof input.text === 'string' && input.text.trim() && !input.roles?.length && !input.state
      ? searchPages(ctx.teamId, input.text, { boardId: input.board_id ?? null, limit: 10 }) : [];
    const pageText = pages.length
      ? `\n\nPages in notebooks (continue with read_page):\n${pages.map((h) => `[${h.id}] “${pageTitle(h.title)}” · notebook “${h.boardName}” (${h.boardId}) — ${h.snippet}`).join('\n')}`
      : '';
    const n = Number(found!.data.total) + pages.length;
    return {
      content: found!.text + pageText,
      summary: n ? tr(ctx.lang, 'api:summary.searchHits', { count: n }) : tr(ctx.lang, 'api:summary.noHits'),
      data: { ...found!.data, ...(pages.length ? { pages: pages.map((h) => ({ ...h, url: pageUrl(ctx.teamId, h.boardId, h.id) || undefined })) } : {}) },
    };
  },
};

const getKnowledgeGraph: ToolDef = {
  name: 'get_knowledge_graph',
  description:
    'The knowledge graph of the whole project: items from all boards as nodes (items with a type from the structure, tables and everything an arrow is attached to; ' +
    'with scope “all” also notes, texts and links) and the arrows between them as connections with their connection type (e.g. “calls”). Arrows only exist within one board; ' +
    'items with the same name and type on different boards are linked as “same name” (derived – nobody drew that line). Three uses: ' +
    'without `focus` the overview – size, islands, hubs and, per board, every item with its connections, plus the items with a type but no connection. ' +
    'With `focus` (an item: boardId:itemId, item ID or exact name) its neighbourhood up to `depth` steps – for “What depends on X?” or “What does changing X touch?”. ' +
    'With `focus` and `to` the shortest path between two items – for “How is A connected to B?”. Each item states board, ID, type, status, frame, code paths and review state. ' +
    'One item in detail: get_item. Find by text: search_items. Read-only.',
  input_schema: {
    type: 'object',
    properties: {
      board_id: { type: 'string', description: 'Only this board.' },
      focus: { type: 'string', description: 'An item: boardId:itemId (as in this graph), its item ID or its exact name. Without `to`: its neighbourhood.' },
      to: { type: 'string', description: 'With focus: a second item (same forms) – returns the shortest path between the two (at most 8 steps).' },
      depth: { type: 'integer', description: 'With focus: how many steps away (1–3, default 1).' },
      directed: { type: 'boolean', description: 'With to: only follow arrows in their direction (arrows without arrowhead count both ways). Default false.' },
      roles: { type: 'array', items: { type: 'string' }, description: 'Only items of these item types (name or ID); focus and to always stay.' },
      scope: { type: 'string', enum: ['core', 'all'], description: 'core (default): building blocks. all: also notes, texts and links without type or connection.' },
      same_name: { type: 'boolean', description: 'Link items with the same name and type on different boards (default true).' },
      limit: { type: 'integer', description: 'At most this many items (default 200, maximum 2000); the most connected come first.' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    // Ein Bereich muss zum Team gehören
    const boardId = input.board_id ? boardOf(ctx, input.board_id, { notebooks: true }).id : undefined;
    // Wie REST: nur Leerzeichen gilt als nicht angegeben – sonst würde `to` bei leerem Fokus still übergangen
    const focus = typeof input.focus === 'string' ? input.focus.trim() : '';
    const to = typeof input.to === 'string' ? input.to.trim() : '';
    if (to && !focus) oops('Give `focus` together with `to`.');
    let g: KnowledgeGraph;
    try {
      g = buildGraph(ctx.teamId, {
        boardId, focus: focus || undefined, to: to || undefined, depth: intIn(input.depth, 1, 3, 1), directed: input.directed === true,
        roles: input.roles, scope: input.scope === 'all' ? 'all' : 'core', sameName: input.same_name !== false,
        limit: intIn(input.limit, 1, 2000, 200),
      });
    } catch (err) {
      if (err instanceof GraphError) oops(err.message);
      throw err;
    }
    const text = graphText(g, ctx.teamId);
    const nodes = g.nodes.map((n) => ({ ...n, url: appUrl(`/t/${ctx.teamId}/b/${n.board}?item=${n.item}`) || undefined }));
    const focusNode = g.focus ? g.nodes.find((n) => n.id === g.focus!.id) : undefined;
    const summary = g.path
      ? (g.path.found ? tr(ctx.lang, 'api:summary.graphPath', { count: g.path.steps.length - 1 }) : tr(ctx.lang, 'api:summary.graphNoPath'))
      : focusNode ? tr(ctx.lang, 'api:summary.graphNeighborhood', { name: clip(focusNode.name || focusNode.type, 40) }) : tr(ctx.lang, 'api:summary.knowledgeGraph');
    const graphUrl = appUrl(`/t/${ctx.teamId}/graph${g.focus ? `?node=${encodeURIComponent(g.focus.id)}` : ''}`) || undefined;
    // Den Text gibt es für die REST-API auch als Markdown (GET /graph?format=text)
    return { content: text, summary, data: { ...g, nodes, graphUrl, markdown: text } };
  },
};

const getStats: ToolDef = {
  name: 'get_stats',
  description:
    'The team\'s statistics: what was achieved when, by whom and with how much effort. Completed tasks per month and person, effort, lead time, overdue items, ' +
    'sprints (planned/done, review), people, share of humans and AI, features with effort and completion date, the month with the most features and the most effort, most active time. ' +
    'For questions like “How did October go?” or “Which feature took the most effort?”. Period with `from`/`to` (YYYY-MM-DD), plus filters by person, sprint, label, board. ' +
    'If the team has turned off per-person statistics, there are only team numbers (no names, no filter by person).',
  input_schema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'From this day (YYYY-MM-DD).' },
      to: { type: 'string', description: 'Up to this day (YYYY-MM-DD).' },
      assignee: { type: 'string', description: 'Only tasks of this person (username from get_overview).' },
      sprint: { type: 'string', description: 'Only this sprint (ID or “active”).' },
      label: { type: 'string', description: 'Only tasks with this label.' },
      board_id: { type: 'string', description: 'Only tasks and activity of this board.' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    if (input.assignee && !statsPerPerson(ctx.teamId)) oops('Per-person statistics are turned off in this team. Leave out `assignee` – there are only team numbers.');
    const assignee = input.assignee ? memberByUsername(ctx.teamId, input.assignee) : null;
    if (input.assignee && !assignee) oops(`“${input.assignee}” is not in the team. get_overview lists the usernames.`);
    const sprint = input.sprint ? sprintRef(ctx.teamId, input.sprint) : null;
    if (input.sprint && !sprint) oops(input.sprint === 'active' ? 'No sprint is running right now.' : `The sprint “${input.sprint}” does not exist.`);
    const board = input.board_id ? boardOf(ctx, input.board_id, { notebooks: true }).id : null;
    for (const k of ['from', 'to'] as const) if (input[k] && !optDate(input[k])) oops(`Give \`${k}\` as YYYY-MM-DD.`);
    const stats = computeStats(ctx.teamId, { from: input.from ?? null, to: input.to ?? null, assignee, sprint, label: input.label ?? null, board, tz: 0 });
    return { content: statsText(stats), summary: tr(ctx.lang, 'api:summary.stats'), data: stats };
  },
};

const REPO_PARAM = 'Repo: short name (see list_repos) or owner/name. Without it: all repos (list, search, overview) or the repo that has the path. Paths can name the repo too: "api:server/auth.ts".';

/** GitHub-Fehler werden zu Werkzeug-Fehlern mit dem englischen Text. */
function codeTool<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof GitHubError) oops(err.message);
    throw err;
  }
}

const listRepos: ToolDef = {
  name: 'list_repos',
  description:
    'The GitHub repos of this project: short name (alias) for paths like "api:server/auth.ts", role (frontend, backend, infrastructure …), ' +
    'what each one is for, main branch, size, state of the code map and how the repos connect (shared packages, same tables, same addresses). ' +
    'With branches: also the open branches and pull requests per repo with their task. Code paths without a repo refer to the main repo.',
  input_schema: {
    type: 'object',
    properties: {
      branches: { type: 'boolean', description: 'Also list open branches and pull requests (task, PR state, tests).' },
      task: { type: 'integer', description: 'Only branches of this task number, e.g. 12 for #12.' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    const out = codeTool(() => aiListRepos(ctx.teamId, { branches: input.branches === true, task: Number(input.task) > 0 ? Math.floor(Number(input.task)) : undefined }));
    return { content: out.text, summary: tr(ctx.lang, 'api:summary.repoList', { count: (out.data as { repos: unknown[] }).repos.length }), data: out.data };
  },
};

const updateRepo: ToolDef = {
  name: 'update_repo',
  description:
    'Describe a connected repo for everyone on the team: its role and one sentence what it is for. Shown in list_repos, the briefing and the app. ' +
    'Only role and description – short name, main repo, selection and AI access are set by admins in the app.',
  input_schema: {
    type: 'object',
    properties: {
      repo: { type: 'string', description: 'Short name or owner/name.' },
      role: { type: 'string', enum: [...REPO_ROLES, ''], description: 'Role; "" removes it.' },
      about: { type: 'string', description: 'One sentence (max. 200 characters); "" removes it.' },
    },
    required: ['repo'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const body: { role?: unknown; about?: unknown } = {};
    if (input.role !== undefined) body.role = input.role;
    if (input.about !== undefined) body.about = input.about;
    const out = codeTool(() => saveRepoDescription(ctx.teamId, String(input.repo ?? ''), body, { actor: actorOf(ctx), userId: ctx.userId, lang: ctx.lang }));
    return { content: out.text, summary: tr(ctx.lang, 'api:summary.repoUpdated', { repo: out.data.alias }), data: out.data };
  },
};

const listCode: ToolDef = {
  name: 'list_code',
  description:
    'Lists or searches the files of the connected GitHub repos (only paths and sizes, no content). `dir` limits it to a folder, `search` to paths that contain the text. ' +
    'Only if the team has connected GitHub and not turned off reading by AIs. `.env`, keys and credentials are never included. read_code reads contents.',
  input_schema: {
    type: 'object',
    properties: {
      dir: { type: 'string', description: 'Only files below this folder, e.g. “server”.' },
      search: { type: 'string', description: 'Only paths that contain this, e.g. “auth”.' },
      repo: { type: 'string', description: REPO_PARAM },
      ref: { type: 'string', description: 'Branch (default: main branch).' },
      limit: { type: 'integer', description: 'At most this many paths (default 200, maximum 500).' },
    },
    additionalProperties: false,
  },
  async run(input, ctx) {
    try {
      const out = await aiListCode(ctx.teamId, input);
      return { content: out.text, summary: tr(ctx.lang, 'api:summary.fileList'), data: out.data };
    } catch (err) {
      if (err instanceof GitHubError) oops(err.message);
      throw err;
    }
  },
};

const getCodeMap: ToolDef = {
  name: 'get_code_map',
  description:
    'The code map of the connected GitHub repos – generated automatically from the code. Without `path`: what the repo is about, the areas (packages like apps/api), the building blocks (folders) with what they say about themselves, who uses whom, tables, external packages ' +
    'and the comparison with the boards (building blocks without an item, references that lead nowhere). With `path` = folder: its files, sorted by role (interfaces, logic, data, UI, setup, tests). With `path` = file: its functions, the methods of its classes, interfaces, ' +
    'what it uses and who uses it, and which item on the board it belongs to. Descriptions are taken verbatim from the code: comments above functions and classes, README files, package descriptions. With `search`: where a function, type, interface or table is. Much cheaper than reading whole files – look here first, then use read_code specifically. ' +
    'Use it for “Explain this area to me”, before you draw a map on the board, and to see what a change touches. ' +
    'Without `branch` the map shows the main branch. With `branch` = name of a branch it shows that branch\'s state – needed if the code is not (yet) on the main branch; the overview lists the existing branches. ' +
    'With several repos and neither repo, path nor search: an overview of all repos – what each contains and how they connect (packages, tables, same addresses).',
  input_schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Folder or file, e.g. “server” or “server/auth.ts”. Without it: the overview.' },
      search: { type: 'string', description: 'Searches for a function, type, interface, table or file, e.g. “verifyPassword” or “/login”. Answer: where it is (file and line).' },
      repo: { type: 'string', description: REPO_PARAM },
      branch: { type: 'string', description: 'Branch whose state the map should show, e.g. “develop”. Without it: the main branch. The first look into a branch can take a few seconds.' },
    },
    additionalProperties: false,
  },
  async run(input, ctx) {
    try {
      await prepareCodeMap(ctx.teamId, input);
      const out = aiCodeMap(ctx.teamId, input);
      return { content: out.text, summary: input.search
          ? tr(ctx.lang, 'api:summary.codeSearch', { text: clip(String(input.search), 40) })
          : input.path ? tr(ctx.lang, 'api:summary.codeMapPath', { path: clip(String(input.path), 40) }) : tr(ctx.lang, 'api:summary.codeMap'), data: out.data };
    } catch (err) {
      if (err instanceof GitHubError) oops(err.message);
      throw err;
    }
  },
};

const readCode: ToolDef = {
  name: 'read_code',
  description:
    'Reads a file from the connected GitHub repos, with line numbers (at most 400 lines per call; continue with `from`). ' +
    'Use it to explain a building block, follow a flow or check whether a description on the board is still correct. ' +
    'Find the path with lookup_file or list_code first. Secrets (`.env`, keys) are never returned; don\'t write credentials on the board yourself either.',
  input_schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path relative to the repo, e.g. “server/auth.ts”.' },
      from: { type: 'integer', description: 'First line (default 1).' },
      to: { type: 'integer', description: 'Last line (at most 400 lines from `from`).' },
      repo: { type: 'string', description: REPO_PARAM },
      ref: { type: 'string', description: 'Branch (default: main branch).' },
    },
    required: ['path'],
    additionalProperties: false,
  },
  async run(input, ctx) {
    try {
      const out = await aiReadCode(ctx.teamId, input);
      return { content: out.text, summary: tr(ctx.lang, 'api:summary.fileRead', { path: clip(String(input.path), 40) }), data: out.data };
    } catch (err) {
      if (err instanceof GitHubError) oops(err.message);
      throw err;
    }
  },
};

const lookupFile: ToolDef = {
  name: 'lookup_file',
  description:
    'File → building block: which building block does a file from the code belong to (via the structure\'s code references, e.g. “Code path” on modules)? ' +
    'Per file: the building block with type, status and review state, its frame, its connections, rules and decisions about it, open tasks and whether someone is working there right now. ' +
    'Call it before you change files – that way you know the connections and rules before you break something. Paths relative to the repo, e.g. “server/auth.ts”; a folder returns all building blocks in it.',
  input_schema: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'One to ten file or folder paths relative to their repo; with several repos as "api:server/auth.ts" – or absolute paths from your working copy.' },
      repo: { type: 'string', description: 'Repo for paths without one: short name (see list_repos) or owner/name.' },
    },
    required: ['paths'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const paths = (input.paths as string[]).map((p) => String(p).trim()).filter(Boolean);
    if (!paths.length) oops('Name at least one path, e.g. “server/auth.ts”.');
    const repo = typeof input.repo === 'string' && input.repo.trim() ? input.repo.trim() : undefined;
    const { text, data } = lookupFiles(ctx.teamId, paths, connectionsOf, repo ? { ai: true, repo } : { ai: true });
    return { content: text, summary: tr(ctx.lang, 'api:summary.filesLookedUp', { count: paths.length }), data };
  },
};

const getProjectMap: ToolDef = {
  name: 'get_project_map',
  description:
    'The project map as Markdown for the file PROJECT_MAP.md in the repo: the briefing plus a table “file → building block” from all code references. ' +
    'Write the result into PROJECT_MAP.md unchanged (it is only generated, never edited by hand; changes belong on the board).',
  input_schema: {
    type: 'object',
    properties: {
      repo: { type: 'string', description: 'Only references into this repo – the PROJECT_MAP.md for that repo. Without it: all references, with a Repo column if there are several repos.' },
    },
    additionalProperties: false,
  },
  apiOnly: true,
  run(input, ctx) {
    const repo = typeof input.repo === 'string' && input.repo.trim() ? input.repo.trim() : undefined;
    const markdown = codeTool(() => buildProjectMap(ctx.teamId, repo ? { ai: true, repo } : { ai: true }));
    return { content: markdown, summary: tr(ctx.lang, 'api:summary.projectMap'), data: { markdown } };
  },
};

/**
 * Code-Verweise eines Elements für KIs: Pfade mit „gibt es noch?“ und ob sich der Code seit der Prüfung geändert hat. Verweise
 * in Repos, die KIs nicht lesen dürfen, nur mit `hidden` – ohne Repo, Adresse und „gibt es“.
 */
function codeInfo(teamId: string, st: Structure, it: Item): Record<string, unknown> {
  const inp = itemCodeRefs(st, it.data).map((r) => ({ ref: r.raw, repo: r.repo }));
  if (!inp.length) return {};
  const refs = codeRefs(teamId, inp, { ai: true });
  const vAt = typeof it.data.verified?.at === 'number' ? it.data.verified.at : 0;
  const changed = vAt ? codeChanges(teamId, inp, vAt, { ai: true }) : null;
  return {
    // Repo-Angaben nur, wenn das Projekt mehrere Repos hat (dann liefert codeRefs den Kurznamen) – mit einem Repo wie bisher
    code: refs.map((r) => (r.hidden ? { path: r.path, hidden: true } : {
      path: r.path, ...(r.exists === false ? { missing: true } : {}), ...(r.url ? { url: r.url } : {}),
      ...(r.alias !== undefined && { repo: r.repo, alias: r.alias }), ...(r.also && { also: r.also }), ...(r.problem && { problem: r.problem, prefix: r.prefix }),
    })),
    ...(changed ? { code_changed_since_verification: changed } : {}),
  };
}

/** Pfeile an einem Element: in welche Richtung, welche Verbindungs-Art, wer am anderen Ende ist. */
export function connectionsOf(it: Item, items: Record<string, Item>, st: Structure) {
  const out: Record<string, unknown>[] = [];
  for (const l of Object.values(items)) {
    if (l.type !== 'line' || (l.data.from !== it.id && l.data.to !== it.id)) continue;
    const outgoing = l.data.from === it.id;
    const other = items[outgoing ? l.data.to : l.data.from];
    const rel = findRelation(st, l.data.rel);
    const kind = other ? findKind(st, other.data.role) : undefined;
    const label = typeof l.data.title === 'string' ? l.data.title.trim() : '';
    out.push({
      direction: outgoing ? 'out' : 'in', line: l.id,
      // Die Beschriftung nur, wenn sie mehr sagt als die Verbindungs-Art selbst
      ...(rel ? { relation: rel.name } : {}), ...(label && label !== rel?.name ? { label: clip(label, 60) } : {}),
      other: other ? { id: other.id, name: nameOf(other), ...(kind ? { role: kind.name } : {}) } : null,
    });
  }
  return out;
}

const getItem: ToolDef = {
  name: 'get_item',
  description:
    'Full details of one item (`id`) or a batch of up to 25 items (`ids`) in one call: full text, description, fields, review state, frame, connections, linked tasks and comments. ' +
    'Prefer `ids` whenever you need to inspect multiple items to save round-trips and tokens.',
  input_schema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Single item ID.' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Batch up to 25 item IDs in one call (instead of calling get_item repeatedly).' },
      board_id: BOARD_ID,
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const items = itemsOf(board.id);
    const batch = Array.isArray(input.ids) && input.ids.length > 0;
    const reqIds: string[] = batch
      ? [...new Set((input.ids as string[]).map(String))].slice(0, 25)
      : input.id ? [String(input.id)] : [];
    if (!reqIds.length) oops('Give `id` or `ids`.');
    const frames = Object.values(items).filter((i) => i.type === 'frame');
    const st = getStructure(ctx.teamId).structure;
    const origins = originsOf(board.id);
    const marks = activeMarks(ctx.teamId).filter((m) => m.boardId === board.id);

    const buildOne = (it: Item) => {
      const comments = all<any>(
        `SELECT c.text, c.created_at, c.author, u.display_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
         WHERE c.board_id = ? AND c.item_id = ? ORDER BY c.created_at`, board.id, it.id,
      ).map((c) => ({ by: c.display_name ?? c.author ?? 'Unknown', at: new Date(c.created_at).toISOString().slice(0, 16), text: c.text }));
      const tasks = all<any>(
        `SELECT t.id, t.title, t.status FROM task_refs r JOIN tasks t ON t.id = r.task_id
         WHERE r.board_id = ? AND r.item_id = ? ORDER BY r.created_at`, board.id, it.id,
      );
      const out = brief(it, frames, true, origins.get(it.id), st);
      const frame = typeof out.frame === 'string' ? items[out.frame] : undefined;
      const connections = it.type === 'line' ? undefined : connectionsOf(it, items, st);
      const working = marks.filter((m) => !m.itemId || m.itemId === it.id || m.itemId === frame?.id);
      return {
        ...out,
        board: { id: board.id, name: board.name },
        ...(frame ? { frame: { id: frame.id, title: nameOf(frame) } } : {}),
        ...(connections?.length ? { connections } : {}),
        ...(working.length ? { working_here: working.map((m) => markLine(m)) } : {}),
        ...codeInfo(ctx.teamId, st, it),
        comments,
        linked_tasks: tasks,
      };
    };

    if (!batch) {
      const it = items[reqIds[0]];
      if (!it) oops(`The item “${reqIds[0]}” does not exist on “${board.name}” (anymore).`);
      return {
        content: JSON.stringify(buildOne(it)),
        summary: tr(ctx.lang, 'api:summary.itemRead', { name: nameOf(it) }),
        items: [it.id],
        boardId: board.id,
      };
    }

    const found: Record<string, unknown>[] = [];
    const missing: string[] = [];
    for (const id of reqIds) {
      const it = items[id];
      if (!it) { missing.push(id); continue; }
      const full = buildOne(it);
      // In Batch-Antworten sparen wir leere Arrays und wiederholte board-Hüllen
      const compact: Record<string, unknown> = { ...full };
      delete compact.board;
      if (Array.isArray(compact.comments) && !compact.comments.length) delete compact.comments;
      if (Array.isArray(compact.linked_tasks) && !compact.linked_tasks.length) delete compact.linked_tasks;
      found.push(compact);
    }
    return {
      content: JSON.stringify({ board: { id: board.id, name: board.name }, items: found, ...(missing.length ? { missing } : {}) }),
      summary: tr(ctx.lang, 'api:summary.boardRead', { count: found.length, board: clip(board.name, 30) }),
      items: found.map((f) => String(f.id)),
      boardId: board.id,
    };
  },
};

// Anthropic nimmt je Bild bis 10 MB (als Base64, also gut 7 MB Datei) und höchstens 8000 px je Seite;
// ab dem 21. Bild in einer Anfrage gelten engere Grenzen – deshalb höchstens 20 je Unterhaltung.
const MAX_IMAGE_BYTES = 7 * 1024 * 1024;
const MAX_IMAGES_PER_CHAT = 20;
const MAX_IMAGE_BYTES_PER_CHAT = 24 * 1024 * 1024;

const viewImage: ToolDef = {
  name: 'view_image',
  description:
    'Shows you an uploaded image from the board (PNG, JPEG, GIF, WebP) so you can describe it, compare it or classify it as a reference. ' +
    'Call it as soon as it is about the content of an image – you can\'t tell what it shows from the file name or title alone. ' +
    'Only works for images that read_board marks with `viewable: true`. At most 20 images per conversation, so choose carefully.',
  input_schema: {
    type: 'object',
    properties: { id: { type: 'string', description: 'ID of the image item.' }, board_id: BOARD_ID },
    required: ['id'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const row = get<any>('SELECT type, data FROM items WHERE board_id = ? AND id = ?', board.id, input.id);
    if (!row) oops(`The item “${input.id}” does not exist on “${board.name}” (anymore).`);
    if (row.type !== 'image') oops('That is not an image. I can\'t look at videos and other files.');
    const data = JSON.parse(row.data);
    if (typeof data.fileId !== 'string') oops('This image is only embedded by web address and not uploaded – I can only look at uploaded images.');
    const file = get<any>('SELECT id, name, mime, size FROM files WHERE id = ? AND team_id = ?', data.fileId, ctx.teamId);
    if (!file) oops('The image file was not found on the server.');
    if (!VIEWABLE.has(file.mime)) oops(`I can't look at the format ${file.mime} (possible are PNG, JPEG, GIF and WebP).`);
    if (file.size > MAX_IMAGE_BYTES) oops(`At ${(file.size / 1024 / 1024).toFixed(1)} MB the image is too large to look at (at most 7 MB).`);
    const size = imageSize(readHead(path.join(UPLOAD_DIR, ctx.teamId, file.id)));
    if (size && (size.w > 8000 || size.h > 8000)) oops(`At ${size.w}×${size.h} pixels the image is too large to look at (at most 8000 pixels per side).`);
    if (ctx.images.count >= MAX_IMAGES_PER_CHAT || ctx.images.bytes + file.size > MAX_IMAGE_BYTES_PER_CHAT) {
      oops('As many images as fit have already been looked at in this conversation. A new conversation must be started for more images.');
    }
    ctx.images.count++;
    ctx.images.bytes += file.size;
    const label = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : file.name;
    return {
      content: [
        { type: 'text', text: `Image “${label}” (file ${file.name}${size ? `, ${size.w}×${size.h} px` : ''}):` },
        { type: 'image', source: { type: 'qb_file', id: file.id, media_type: file.mime } },
      ],
      summary: tr(ctx.lang, 'api:summary.imageViewed', { name: clip(label, 40) }),
      items: [input.id],
      boardId: board.id,
    };
  },
};

// ───────────────────────── Werkzeuge: Board bearbeiten ─────────────────────────

interface Draft { ref?: string; frameKey?: string; fixed: boolean; autoSize: boolean; item: Item; rel?: { side: Side; key: string; gap: number; align: Align } }

const createItems: ToolDef = {
  name: 'create_items',
  description:
    'Creates new items on the board and connects them with arrows if you like: notes (short thoughts, ideas, points), texts (headings, free labels), ' +
    'checklists, frames (groups with a title), shapes (nodes in diagrams) and link cards. Everyone on the board sees them right away. ' +
    'Use it when someone wants something on the board: brainstorming results, a structure, a flow, a mind map, a summary. ' +
    'Position: without x/y the items are placed automatically as a grid – in the frame that `frame` names, otherwise from `at`, otherwise in the free space below the existing content. ' +
    'If something should be in a particular place, name the neighbor instead of coordinates: `rightOf`, `leftOf`, `above` or `below` with the ID of an item or a `ref` – the server keeps a gap and moves out of the way if something is already there. ' +
    'Only set x/y if the exact pixel really matters – check with read_board first where there is space. For whole flows and architectures, create_diagram is easier. ' +
    'A new frame without a size is drawn to fit around the items that refer to its `ref` with `frame`. ' +
    'Typical sizes: note 200×160, gap 24. At most 60 items per call.',
  input_schema: CREATE_ITEMS_INPUT,
  async run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const specs: any[] = input.items;
    const conns: any[] = input.connections ?? [];
    if (!specs.length && !conns.length) oops('There is nothing to create: `items` and `connections` are both empty.');
    if (specs.length > 60) oops('At most 60 items per call. Split it into several calls.');
    if (conns.length > 120) oops('At most 120 connections per call.');
    const items = itemsOf(board.id);
    const st = getStructure(ctx.teamId).structure;
    if (Object.keys(items).length + specs.length + conns.length > MAX_ITEMS_PER_BOARD) oops('The board is full (8000 items).');

    // 1. Inhalt und Größe jedes Elements
    const drafts: Draft[] = [];
    const refs = new Map<string, Draft>();
    for (const [i, s] of specs.entries()) {
      const where = `items[${i}]`;
      const data: Record<string, any> = { via: ctx.via };
      const w = num(s.w, 20, 6000);
      const h = num(s.h, 20, 6000);
      let size = { w: w ?? 200, h: h ?? 160 };
      const color = (kind: 'pastel' | 'ink', fallback: string) => {
        if (s.color === undefined) return fallback;
        if (kind === 'pastel' && s.color === 'auto') return fallback;
        return s.color;
      };
      const text = typeof s.text === 'string' ? s.text.replace(/\r\n/g, '\n').trim().slice(0, 4000) : '';
      switch (s.type) {
        case 'note':
          if (!text) oops(`${where}: a note needs \`text\`.`);
          Object.assign(data, { text, color: color('pastel', 'yellow') });
          size = { ...noteSize(text, w), ...(h ? { h } : {}) };
          break;
        case 'text': {
          if (!text) oops(`${where}: a text needs \`text\`.`);
          const fontSize = num(s.size, 10, 160) ?? 24;
          Object.assign(data, { text, size: fontSize, color: color('ink', 'auto') });
          size = textSize(text, fontSize, w);
          break;
        }
        case 'checklist': {
          const entries: string[] = (s.entries ?? []).map((e: string) => e.trim().slice(0, 300)).filter(Boolean).slice(0, 60);
          Object.assign(data, { title: String(s.title ?? '').trim().slice(0, 120), items: entries.map((t) => ({ id: nanoid(6), text: t, done: false })) });
          size = { w: w ?? 300, h: checklistHeight(entries.length) };
          break;
        }
        case 'frame':
          Object.assign(data, { title: String(s.title ?? '').trim().slice(0, 120), color: color('pastel', 'blue') });
          size = { w: w ?? 760, h: h ?? 560 };
          break;
        case 'shape':
          Object.assign(data, { kind: s.shape ?? 'rect', text, color: color('ink', 'auto') });
          size = { w: w ?? Math.max(170, Math.min(320, text.length * 9 + 48)), h: h ?? (s.shape === 'diamond' ? 130 : 96) };
          break;
        case 'link': {
          let url: URL | null = null;
          try { url = new URL(String(s.url ?? '')); } catch { /* unten gemeldet */ }
          if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) oops(`${where}: a link needs a valid \`url\` (http or https).`);
          const host = url!.hostname.replace(/^www\./, '');
          Object.assign(data, { url: url!.href, title: host, description: '', image: null, site: host });
          size = { w: w ?? 320, h: h ?? 100 };
          try {
            const p = await Promise.race([
              unfurl(url!.href),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
            ]);
            if (p) {
              Object.assign(data, { title: p.title || host, description: p.description, image: p.image, site: p.site || host });
              if (!h) size.h = p.image ? 290 : p.description ? 128 : 100;
            }
          } catch { /* Karte bleibt schlicht */ }
          break;
        }
      }
      Object.assign(data, detailsOf(s, where, s.type === 'frame' || s.type === 'checklist'));
      const role = roleData(s, where, st);
      Object.assign(data, role.data);
      // Die Art bringt ihre Farbe mit, wenn keine eigene angegeben ist
      if (role.kind && s.color === undefined && typeof data.color === 'string') data.color = role.kind.color;
      const rel = sideOf(s, where) ?? undefined;
      const fixed = typeof s.x === 'number' && typeof s.y === 'number';
      if (rel && fixed) oops(`${where}: either x/y or ${rel.side} – both together don't work.`);
      const draft: Draft = {
        ref: typeof s.ref === 'string' && s.ref.trim() ? s.ref.trim() : undefined,
        // Eine Platzangabe gewinnt gegen `frame`: Das Element liegt dann dort, wo sein Bezug liegt
        frameKey: !rel && typeof s.frame === 'string' && s.frame.trim() && s.type !== 'frame' ? s.frame.trim() : undefined,
        fixed: fixed || !!rel,
        autoSize: s.type === 'frame' && !w && !h,
        item: { id: nanoid(12), type: s.type, x: fixed ? r1(s.x) : 0, y: fixed ? r1(s.y) : 0, w: r1(size.w), h: r1(size.h), z: 0, data, by: ctx.userId },
        rel,
      };
      if (draft.ref) {
        if (refs.has(draft.ref) || items[draft.ref]) oops(`${where}: the ref “${draft.ref}” is used twice.`);
        refs.set(draft.ref, draft);
      }
      drafts.push(draft);
    }

    // 2. Wer liegt in welchem Rahmen?
    const inFrame = new Map<string, Draft[]>();
    for (const d of drafts) {
      if (!d.frameKey) continue;
      const target = refs.get(d.frameKey)?.item ?? items[d.frameKey];
      if (target?.type !== 'frame') oops(`“${d.frameKey}” is neither the ID of a frame on the board nor the ref of a new frame.`);
      if (!inFrame.has(d.frameKey)) inFrame.set(d.frameKey, []);
      inFrame.get(d.frameKey)!.push(d);
    }
    const flowing = (key: string) => (inFrame.get(key) ?? []).filter((d) => !d.fixed);
    const colsFor = (frameW: number, kids: Draft[]) =>
      Math.max(1, Math.floor((frameW - 2 * PAD + GAP) / (Math.max(...kids.map((k) => k.item.w)) + GAP)));

    // Neue Rahmen ohne Größe werden um ihren Inhalt gezogen
    for (const d of drafts) {
      if (!d.autoSize || !d.ref) continue;
      const kids = flowing(d.ref);
      if (!kids.length) continue;
      const want = Math.min(kids.length, kids.length <= 4 ? 2 : kids.length <= 9 ? 3 : 4);
      const widest = Math.max(...kids.map((k) => k.item.w));
      d.item.w = Math.max(360, want * widest + (want - 1) * GAP + 2 * PAD);
      // Dieselbe Spaltenrechnung wie später beim Platzieren – so stimmt die Höhe schon jetzt
      const grid = gridLayout(kids.map((k) => k.item), colsFor(d.item.w, kids), 0, 0, GAP);
      d.item.h = Math.max(240, grid.h + TOP + PAD);
    }

    // 3. Inhalt der Rahmen platzieren. Zuerst die bestehenden Rahmen: Sie wachsen nach unten mit, und das muss
    //    feststehen, bevor Schritt 4 freien Raum sucht – sonst landet Neues in einem gerade gewachsenen Rahmen.
    const ops: Op[] = [];
    const grown = new Map<string, Partial<Rect>>();
    const fillFrame = (key: string) => {
      const kids = flowing(key);
      if (!kids.length) return;
      const draft = refs.get(key);
      const frame = draft?.item ?? items[key];
      let y0 = frame.y + TOP;
      if (!draft) {
        const inside = Object.values(items).filter((i) => i.id !== frame.id && i.type !== 'frame' && i.type !== 'line' && insideFrame(i, frame));
        if (inside.length) y0 = Math.max(y0, Math.max(...inside.map((i) => i.y + i.h)) + GAP);
      }
      const grid = gridLayout(kids.map((k) => k.item), colsFor(frame.w, kids), frame.x + PAD, y0, GAP);
      const needH = y0 + grid.h + PAD - frame.y;
      const needW = grid.w + 2 * PAD;
      if (draft) {
        draft.item.h = Math.max(draft.item.h, needH);
        draft.item.w = Math.max(draft.item.w, needW);
      } else if (needH > frame.h || needW > frame.w) {
        grown.set(frame.id, { w: r1(Math.max(frame.w, needW)), h: r1(Math.max(frame.h, needH)) });
      }
    };
    for (const key of inFrame.keys()) if (!refs.has(key)) fillFrame(key);

    // 4. Alles ohne Rahmen und ohne eigene Position: als Block in den freien Raum unter dem bisherigen Inhalt
    const top = drafts.filter((d) => !d.frameKey && !d.fixed);
    if (top.length) {
      const existing = bbox(Object.values(items).filter((i) => i.type !== 'line').map((i) => ({ ...i, ...grown.get(i.id) })));
      const x0 = input.at ? input.at.x : existing ? existing.x : 0;
      const y0 = input.at ? input.at.y : existing ? existing.y + existing.h + 120 : 0;
      const anyFrame = top.some((d) => d.item.type === 'frame');
      const cols = anyFrame ? Math.min(3, top.length) : Math.min(5, Math.ceil(Math.sqrt(top.length)));
      gridLayout(top.map((d) => d.item), cols, x0, y0, anyFrame ? 72 : GAP);
    }
    // 4b. Platzangaben (rightOf, below …) und der Inhalt neuer Rahmen – in der Reihenfolge, in der die Bezüge feststehen
    const placed = new Set<Draft>(drafts.filter((d) => !d.rel && (d.fixed || !d.frameKey || !refs.has(d.frameKey))));
    const waitingFrames = new Set([...inFrame.keys()].filter((key) => refs.has(key)));
    const current = (): Item[] => [
      ...Object.values(items).map((i) => (grown.has(i.id) ? { ...i, ...grown.get(i.id) } : i)),
      ...[...placed].map((d) => d.item),
    ];
    for (let progress = true; progress;) {
      progress = false;
      for (const key of [...waitingFrames]) {
        if (!placed.has(refs.get(key)!)) continue;
        fillFrame(key);
        for (const kid of flowing(key)) placed.add(kid);
        waitingFrames.delete(key);
        progress = true;
      }
      for (const [i, d] of drafts.entries()) {
        if (!d.rel || placed.has(d)) continue;
        const where = `items[${i}].${d.rel.side}`;
        const all = current();
        const other = refs.get(d.rel.key);
        if (other === d) oops(`${where}: an item can't be placed next to itself.`);
        if (other && !placed.has(other)) continue;
        const anchor = other?.item ?? all.find((o) => o.id === d.rel!.key);
        if (!anchor) oops(`${where}: “${d.rel.key}” is neither a ref from this call nor the ID of an item on the board.`);
        if (anchor!.type === 'line') oops(`${where}: nothing can be placed next to a line – use one of the connected items.`);
        const pos = placeBeside(anchor!, d.item, d.rel.side, d.rel.gap, d.rel.align, obstaclesFor(anchor!, all, new Set([d.item.id])));
        d.item.x = r1(pos.x);
        d.item.y = r1(pos.y);
        placed.add(d);
        progress = true;
        // Liegt der Bezug in einem Rahmen, gehört das Neue dazu: Der Rahmen wächst mit
        const host = d.item.type === 'frame' ? undefined : hostFrame(anchor!, all);
        const bigger = host && grownFrame(host, d.item);
        if (host && bigger) {
          const draft = drafts.find((x) => x.item.id === host.id);
          if (draft) Object.assign(draft.item, bigger);
          else grown.set(host.id, bigger);
        }
      }
    }
    const stuck = drafts.findIndex((d) => d.rel && !placed.has(d));
    if (stuck >= 0) oops(`items[${stuck}].${drafts[stuck].rel!.side}: the placements refer to each other in a circle.`);
    for (const [id, patch] of grown) ops.push({ op: 'patch', id, patch });

    // 5. Ebenen: Rahmen liegen in ihrer eigenen Reihenfolge hinter allem anderen
    let zFront = 0;
    let zBack = 0;
    for (const it of Object.values(items)) {
      if (it.type === 'frame') zBack = Math.max(zBack, it.z);
      else zFront = Math.max(zFront, it.z);
    }
    for (const d of drafts) {
      d.item.z = d.item.type === 'frame' ? ++zBack : ++zFront;
      ops.push({ op: 'put', item: d.item });
    }

    // 6. Verbindungen
    const after: Record<string, Item> = { ...items };
    applyTo(after, ops);
    const resolve = (key: string, where: string): string => {
      const it = refs.get(key)?.item ?? after[key];
      if (!it) oops(`${where}: “${key}” is neither a ref from this call nor the ID of an item on the board.`);
      if (!canConnect(it)) oops(`${where}: frames, lines and drawings can't be connected – connect an item inside instead.`);
      return it!.id;
    };
    const lineIds: string[] = [];
    const newLines: Item[] = [];
    for (const [i, c] of conns.entries()) {
      const from = resolve(String(c.from), `connections[${i}].from`);
      const to = resolve(String(c.to), `connections[${i}].to`);
      if (from === to) oops(`connections[${i}]: start and target are the same item.`);
      const label = lineLabel(c.label);
      // Dieselbe Verbindung nicht doppelt ziehen – die vorhandene wird stattdessen angepasst
      const twin = Object.values(after).find((l) => l.type === 'line' && l.data.from === from && l.data.to === to);
      if (twin) {
        const data: Record<string, any> = {};
        if (c.label !== undefined) data.title = label;
        if (c.arrow !== undefined) data.arrow = c.arrow;
        if (c.dashed !== undefined) data.dash = c.dashed;
        if (c.color !== undefined) data.color = c.color;
        if (c.route !== undefined) data.route = c.route === 'elbow' ? 'elbow' : null;
        Object.assign(data, relationData(c, `connections[${i}]`, st, c.label !== undefined || !!twin.data.title));
        if (Object.keys(data).length) {
          ops.push({ op: 'patch', id: twin.id, patch: { data } });
          applyTo(after, [{ op: 'patch', id: twin.id, patch: { data } }]);
        }
        if (!lineIds.includes(twin.id)) lineIds.push(twin.id);
        continue;
      }
      const line: Item = {
        id: nanoid(12), type: 'line', x: 0, y: 0, w: 1, h: 1, z: ++zFront, by: ctx.userId,
        data: {
          a: [0, 0], b: [1, 1], from, to, arrow: c.arrow !== false, color: c.color ?? 'auto', width: 3, via: ctx.via,
          ...(label ? { title: label } : {}), ...(c.dashed ? { dash: true } : {}), ...(c.route !== 'straight' ? { route: 'elbow' } : {}),
          ...relationData(c, `connections[${i}]`, st, !!label),
        },
      };
      ops.push({ op: 'put', item: line });
      after[line.id] = line;
      newLines.push(line);
      lineIds.push(line.id);
    }
    routeNew(after, newLines);

    if (!ops.length) return { content: 'These connections already exist exactly like this.', summary: tr(ctx.lang, 'api:summary.alreadyThere'), data: { created: [], connections: lineIds }, items: lineIds, boardId: board.id };
    commitOps(ctx, board.id, items, ops);

    const made = [...drafts.map((d) => d.item.type), ...newLines.map(() => 'line')];
    return {
      content: JSON.stringify({
        board: board.name,
        created: drafts.map((d) => ({ ref: d.ref, id: d.item.id, type: d.item.type, x: d.item.x, y: d.item.y, w: d.item.w, h: d.item.h })),
        connections: lineIds.length,
      }),
      summary: made.length ? tr(ctx.lang, 'api:summary.created', { items: countByType(made, ctx.lang) }) : tr(ctx.lang, 'api:summary.connectionsAdjusted'),
      data: {
        created: drafts.map((d) => ({ ref: d.ref, id: d.item.id, type: d.item.type, x: d.item.x, y: d.item.y, w: d.item.w, h: d.item.h })),
        connections: lineIds,
      },
      items: [...drafts.map((d) => d.item.id), ...lineIds],
      boardId: board.id,
    };
  },
};

const updateItems: ToolDef = {
  name: 'update_items',
  description:
    'Changes existing items: text, title, description, stored link, color, checklist entries, position or size. Only give the fields that change. ' +
    'Use it to rephrase, correct, color (e.g. by topic or priority), check off, give images a title or move things specifically. ' +
    'If a frame is moved, its content moves with it; attached arrows follow by themselves. To tidy up many items, arrange_items is easier, for diagrams with arrows tidy_board. ' +
    'This overwrites people\'s work: only change other people\'s content if you were asked to. At most 100 changes per call.',
  input_schema: UPDATE_ITEMS_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const updates: any[] = input.updates;
    if (!updates.length) oops('`updates` is empty.');
    if (updates.length > 100) oops('At most 100 changes per call.');
    const items = itemsOf(board.id);
    const origins = originsOf(board.id);
    const st = getStructure(ctx.teamId).structure;
    const ops: Op[] = [];
    const moves = new Map<string, { x: number; y: number }>();
    const changed = new Set<string>();
    for (const [i, u] of updates.entries()) {
      const where = `updates[${i}]`;
      const it = items[u.id];
      if (!it) oops(`${where}: the item “${u.id}” does not exist on “${board.name}” (anymore). Read the board again.`);
      checkVersion(where, it, u.if_version, origins.get(it.id));
      const data: Record<string, any> = {};
      const patch: { w?: number; h?: number; data?: Record<string, any> } = {};
      if (u.role !== undefined || u.props !== undefined || u.state !== undefined) {
        if (it.type === 'line') oops(`${where}: arrows have no item type – update_connections sets their connection type (\`relation\`).`);
        const role = roleData(u, where, st, it);
        Object.assign(data, role.data);
      }
      if (u.text !== undefined) {
        if (!['note', 'text', 'shape'].includes(it.type)) oops(`${where}: an item of type ${it.type} has no text – use title or description.`);
        data.text = u.text.replace(/\r\n/g, '\n').trim().slice(0, 4000);
        if (it.type !== 'shape' && !data.text) oops(`${where}: the text must not be empty.`);
      }
      if (u.title !== undefined) data.title = u.title.trim().slice(0, 200);
      if (u.description !== undefined) data.desc = u.description.trim().slice(0, 4000);
      if (u.link !== undefined) {
        const link = u.link.trim();
        if (link && !/^https?:\/\/\S+$/i.test(link)) oops(`${where}: \`link\` must start with http:// or https://.`);
        data.link = link.slice(0, 500);
      }
      if (u.color !== undefined) {
        if (PASTEL_TYPES.has(it.type)) {
          if (u.color === 'auto') oops(`${where}: notes and frames need a hue, not auto.`);
        } else if (!INK_TYPES.has(it.type)) {
          oops(`${where}: an item of type ${it.type} has no color.`);
        }
        data.color = u.color;
      }
      if (u.entries !== undefined) {
        if (it.type !== 'checklist') oops(`${where}: \`entries\` only exists for checklists.`);
        const old: any[] = Array.isArray(it.data.items) ? it.data.items : [];
        data.items = u.entries.slice(0, 80).map((e: any, k: number) => ({
          // Gleicher Text an gleicher Stelle behält seine ID – so springt beim Tippen nichts
          id: old[k]?.text === e.text ? old[k].id : nanoid(6), text: String(e.text).trim().slice(0, 300), done: !!e.done,
        }));
        patch.h = checklistHeight(data.items.length);
      }
      if (u.name !== undefined || u.fields !== undefined) {
        if (it.type !== 'entity') oops(`${where}: \`name\` and \`fields\` only exist for tables (ER model).`);
        if (u.name !== undefined) data.name = String(u.name).trim().slice(0, 80);
        if (u.fields !== undefined) {
          const old = entityFields(it);
          const used = new Set<string>();
          data.fields = (u.fields as any[]).slice(0, 80).map((f) => {
            // Gleicher Name behält seine ID – angedockte Beziehungen bleiben an ihrer Zeile
            const keep = old.find((o) => o.name.toLowerCase() === String(f.name).trim().toLowerCase() && !used.has(o.id));
            if (keep) used.add(keep.id);
            const field: ErField = { id: keep?.id ?? nanoid(8), name: String(f.name).trim().slice(0, 80), type: String(f.type ?? keep?.type ?? 'TEXT').trim().toUpperCase().slice(0, 60) };
            if (f.pk) field.pk = true;
            if (f.fk || f.references) field.fk = true;
            if (f.not_null) field.nn = true;
            if (f.unique) field.uq = true;
            if (typeof f.references === 'string' && f.references.trim()) field.ref = f.references.trim().slice(0, 120);
            return field;
          });
          patch.h = entityHeight(data.fields.length);
          patch.w = Math.max(it.w, entityWidth(String(data.name ?? it.data.name ?? ''), data.fields));
        }
      }
      if (u.size !== undefined) {
        if (it.type !== 'text') oops(`${where}: \`size\` only exists for texts.`);
        data.size = num(u.size, 10, 160);
      }
      const w = num(u.w, 20, 6000);
      const h = num(u.h, 20, 6000);
      if (w !== undefined) patch.w = r1(w);
      if (h !== undefined) patch.h = r1(h);
      // Höhe an neuen Text anpassen, damit nichts abgeschnitten wird
      if (it.type === 'note' && data.text !== undefined && h === undefined) patch.h = Math.max(it.h, noteSize(data.text, patch.w ?? it.w).h);
      if (it.type === 'text' && (data.text !== undefined || data.size !== undefined || w !== undefined)) {
        patch.h = textSize(data.text ?? String(it.data.text ?? ''), data.size ?? (Number(it.data.size) || 24), patch.w ?? it.w).h;
      }
      if (typeof u.x === 'number' || typeof u.y === 'number') {
        if (it.type === 'line' && (it.data.from || it.data.to)) oops(`${where}: this arrow is attached to items and follows them by itself – move the items.`);
        moves.set(it.id, { x: typeof u.x === 'number' ? u.x : it.x, y: typeof u.y === 'number' ? u.y : it.y });
      }
      if (Object.keys(data).length) patch.data = data;
      if (Object.keys(patch).length) {
        ops.push({ op: 'patch', id: it.id, patch });
        changed.add(it.id);
      }
    }
    const moved = moveOps(items, moves);
    for (const op of moved) if (op.op === 'patch') changed.add(op.id);
    if (!ops.length && !moved.length) oops('There was nothing to change – the values match the current state.');
    commitOps(ctx, board.id, items, [...ops, ...moved]);
    return {
      content: `Changed: ${changed.size} ${changed.size === 1 ? 'item' : 'items'} on “${board.name}”.`,
      summary: tr(ctx.lang, 'api:summary.itemsChanged', { count: changed.size }),
      data: { changed: [...changed] },
      items: [...changed],
      boardId: board.id,
    };
  },
};

const arrangeItems: ToolDef = {
  name: 'arrange_items',
  description:
    'Arranges items neatly: as a grid, in a row or in a column, with even gaps. The order is that of the IDs passed. ' +
    'Use it when items are scattered or should be grouped by topic – that is more reliable than calculating every position yourself. ' +
    'Without x/y the arrangement starts at the top-left corner the items currently occupy together. Frames are groups: they take their content with them, ' +
    'and what lies in a frame you pass is not arranged individually.',
  input_schema: ARRANGE_ITEMS_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const items = itemsOf(board.id);
    const ids: string[] = [...new Set<string>(input.ids)];
    const missing = ids.filter((id) => !items[id]);
    if (missing.length) oops(`These items do not exist on “${board.name}” (anymore): ${missing.join(', ')}. Read the board again.`);
    // Ein Rahmen ist eine Gruppe: Was in einem mitgegebenen Rahmen liegt, wandert mit ihm und wird nicht einzeln angeordnet
    const list = unitsOf(ids, items).filter((it) => it.type !== 'line');
    if (list.length < 2) oops('Arranging needs at least two items or groups (lines and the content of frames you pass don\'t count individually).');
    const box = bbox(list)!;
    const gap = num(input.gap, 0, 400) ?? 24;
    const cols = input.mode === 'row' ? list.length : input.mode === 'column' ? 1
      : Math.min(list.length, Math.max(1, input.columns ?? Math.ceil(Math.sqrt(list.length))));
    const boxes: Box[] = list.map((it) => ({ id: it.id, x: it.x, y: it.y, w: it.w, h: it.h }));
    gridLayout(boxes, cols, typeof input.x === 'number' ? input.x : box.x, typeof input.y === 'number' ? input.y : box.y, gap);
    const ops = moveOps(items, new Map(boxes.map((b) => [b.id, { x: b.x, y: b.y }])));
    const result = () => ({ arranged: boxes.map((b) => ({ id: b.id, x: b.x, y: b.y })) });
    if (!ops.length) return { content: 'The items are already arranged exactly like this.', summary: tr(ctx.lang, 'api:summary.alreadyArranged'), data: result(), items: ids, boardId: board.id };
    commitOps(ctx, board.id, items, ops);
    return {
      content: `Arranged: ${list.length} items (${input.mode}, ${cols} ${cols === 1 ? 'column' : 'columns'}, gap ${gap}) on “${board.name}”.`,
      summary: tr(ctx.lang, 'api:summary.itemsArranged', { count: list.length }),
      data: result(),
      items: list.map((it) => it.id),
      boardId: board.id,
    };
  },
};

const moveItems: ToolDef = {
  name: 'move_items',
  description:
    'Moves items the way you drag them with the mouse – without calculating coordinates. Per move one item (`id`) or several as a group (`ids`) and exactly one target: ' +
    'next to another item (`rightOf`, `leftOf`, `above`, `below` with its ID; the server keeps a gap and moves out of the way if something is already there), ' +
    'into a frame (`into`: next free spot in it, the frame grows), by an offset (`dx`/`dy`) or to a fixed position (`x`/`y`). ' +
    'Frames take their content with them, attached arrows follow by themselves. The moves run in order, so later ones see the result of earlier ones. ' +
    'Use it to reorder, group and make room. For an even grid of many items, arrange_items is easier. At most 100 moves per call.',
  input_schema: MOVE_ITEMS_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const moves: any[] = input.moves;
    if (!moves.length) oops('`moves` is empty.');
    if (moves.length > 100) oops('At most 100 moves per call.');
    const items = itemsOf(board.id);
    // Arbeitskopie: Jede Verschiebung rechnet mit dem Stand nach der vorigen
    const work: Record<string, Item> = { ...items };
    const all: Op[] = [];
    const movedIds = new Set<string>();
    const grownIds = new Set<string>();
    for (const [i, m] of moves.entries()) {
      const where = `moves[${i}]`;
      const ids = [...new Set<string>([...(typeof m.id === 'string' ? [m.id] : []), ...((m.ids ?? []) as string[])])];
      if (!ids.length) oops(`${where}: \`id\` or \`ids\` is missing.`);
      const missing = ids.filter((id) => !work[id]);
      if (missing.length) oops(`${where}: these items do not exist on “${board.name}” (anymore): ${missing.join(', ')}. Read the board again.`);
      const list = ids.map((id) => work[id]).filter((it) => !(it.type === 'line' && (it.data.from || it.data.to)));
      if (!list.length) oops(`${where}: attached arrows follow their items by themselves – move the items.`);
      const box = bbox(list)!;
      const rel = sideOf(m, where);
      const absolute = typeof m.x === 'number' || typeof m.y === 'number';
      const delta = typeof m.dx === 'number' || typeof m.dy === 'number';
      const into = typeof m.into === 'string' && m.into.trim() ? m.into.trim() : null;
      if ([!!rel, absolute, delta, !!into].filter(Boolean).length !== 1) {
        oops(`${where}: exactly one target is needed – x/y, dx/dy, a side (rightOf, leftOf, above, below) or into.`);
      }
      // Alles, was mitwandert: die Elemente selbst und der Inhalt verschobener Rahmen
      const group = new Set(withFrameChildren(list.map((it) => it.id), work));
      const everything = Object.values(work);
      let pos = { x: box.x, y: box.y };
      let grow: { frame: Item; around: Rect } | null = null;
      if (absolute) {
        pos = { x: typeof m.x === 'number' ? m.x : box.x, y: typeof m.y === 'number' ? m.y : box.y };
      } else if (delta) {
        pos = { x: box.x + (m.dx ?? 0), y: box.y + (m.dy ?? 0) };
      } else if (rel) {
        const anchor = work[rel.key];
        if (!anchor) oops(`${where}.${rel.side}: the item “${rel.key}” does not exist on “${board.name}” (anymore).`);
        if (group.has(anchor.id)) oops(`${where}.${rel.side}: the reference item is itself being moved.`);
        if (anchor.type === 'line') oops(`${where}.${rel.side}: nothing can be placed next to a line – use one of the connected items.`);
        pos = placeBeside(anchor, box, rel.side, rel.gap, rel.align, obstaclesFor(anchor, everything, group));
        const host = list.some((it) => it.type === 'frame') ? undefined : hostFrame(anchor, everything, group);
        if (host) grow = { frame: host, around: { x: pos.x, y: pos.y, w: box.w, h: box.h } };
      } else if (into) {
        const frame = work[into];
        if (frame?.type !== 'frame') oops(`${where}.into: “${into}” is not a frame on this board.`);
        if (group.has(frame.id)) oops(`${where}.into: the frame is itself being moved.`);
        if (list.some((it) => it.type === 'frame')) oops(`${where}.into: frames can't be put into frames.`);
        const inside = everything.filter((o) => o.type !== 'frame' && o.type !== 'line' && !group.has(o.id) && insideFrame(o, frame));
        pos = { x: frame.x + PAD, y: Math.max(frame.y + TOP, ...inside.map((o) => o.y + o.h + GAP)) };
        grow = { frame, around: { x: pos.x, y: pos.y, w: box.w, h: box.h } };
      }
      const dx = r1(pos.x) - box.x;
      const dy = r1(pos.y) - box.y;
      const ops = moveOps(work, new Map(list.map((it) => [it.id, { x: it.x + dx, y: it.y + dy }])));
      const bigger = grow && grownFrame(grow.frame, grow.around);
      if (grow && bigger) {
        ops.push({ op: 'patch', id: grow.frame.id, patch: bigger });
        grownIds.add(grow.frame.id);
      }
      applyTo(work, ops);
      all.push(...ops);
      for (const it of list) movedIds.add(it.id);
    }
    const result = { moved: [...movedIds].map((id) => ({ id, x: work[id].x, y: work[id].y })), grownFrames: [...grownIds] };
    if (!all.length) return { content: 'The items are already exactly there.', summary: tr(ctx.lang, 'api:summary.alreadyInPlace'), data: result, items: [...movedIds], boardId: board.id };
    commitOps(ctx, board.id, items, all);
    return {
      content: JSON.stringify({ board: board.name, ...result }),
      summary: tr(ctx.lang, 'api:summary.itemsMoved', { count: movedIds.size }),
      data: result,
      items: [...movedIds],
      boardId: board.id,
    };
  },
};

const createDiagram: ToolDef = {
  name: 'create_diagram',
  description:
    'Draws a whole diagram in one step: flow, user flow, architecture, decision tree, dependencies. You only name the nodes and their connections – the server does the layout ' +
    '(layers in flow direction, branches side by side, nothing overlaps). That is more reliable than calculating positions yourself: as soon as more than three items are connected by arrows, use this tool instead of create_items. ' +
    'Node shapes: rect = step or component, ellipse = start and end, diamond = decision (the answers as `label` on the arrows), note = sticky note. ' +
    '`groups` puts nodes into labeled frames – in architectures e.g. client, server, database; each node names its group in `group`. ' +
    'If a flow switches back and forth between the groups (who does what when – e.g. customer, system, support), the groups turn into swimlanes by themselves and the steps follow the order of the flow. ' +
    'The arrows run at right angles with bends around the nodes (`route: straight` draws them straight). ' +
    'Without a position the diagram lands in the free space below the existing content. At most 60 nodes and 150 connections per call.',
  input_schema: DIAGRAM_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const st = getStructure(ctx.teamId).structure;
    const specs: any[] = input.nodes;
    const edges: any[] = input.edges ?? [];
    const groups: any[] = input.groups ?? [];
    if (!specs.length) oops('`nodes` is empty.');
    if (specs.length > 60) oops('At most 60 nodes per call.');
    if (edges.length > 150) oops('At most 150 connections per call.');
    if (groups.length > 20) oops('At most 20 groups per call.');
    const items = itemsOf(board.id);
    if (Object.keys(items).length + specs.length + edges.length + groups.length + 1 > MAX_ITEMS_PER_BOARD) oops('The board is full (8000 items).');
    const dir: 'right' | 'down' = input.direction ?? 'right';

    // 1. Knoten mit Inhalt und Größe
    const groupIds = new Set<string>();
    for (const [i, g] of groups.entries()) {
      if (!g.id.trim()) oops(`groups[${i}]: \`id\` is empty.`);
      if (groupIds.has(g.id)) oops(`groups[${i}]: the group “${g.id}” is used twice.`);
      groupIds.add(g.id);
    }
    const nodes = new Map<string, { item: Item; group?: string }>();
    for (const [i, n] of specs.entries()) {
      const where = `nodes[${i}]`;
      const id = n.id.trim();
      if (!id) oops(`${where}: \`id\` is empty.`);
      if (nodes.has(id)) oops(`${where}: the node ID “${id}” is used twice.`);
      const text = String(n.text).replace(/\r\n/g, '\n').trim().slice(0, 1000);
      if (!text) oops(`${where}: \`text\` is empty.`);
      if (n.group !== undefined && !groupIds.has(n.group)) oops(`${where}: the group “${n.group}” is not in \`groups\`.`);
      const role = roleData(n, where, st);
      // Ohne eigene Form und Farbe sieht ein Knoten so aus, wie seine Art es vorsieht
      const kind = n.shape ?? role.kind?.shape ?? 'rect';
      const nodeColor = n.color ?? role.kind?.color;
      const isNote = kind === 'note';
      const size = isNote ? noteSize(text) : shapeSize(text, kind);
      nodes.set(id, {
        group: n.group,
        item: {
          id: nanoid(12), type: isNote ? 'note' : 'shape', x: 0, y: 0, w: size.w, h: size.h, z: 0, by: ctx.userId,
          data: {
            ...(isNote
              ? { text, color: nodeColor && nodeColor !== 'auto' ? nodeColor : 'yellow', via: ctx.via }
              : { kind, text, color: nodeColor ?? 'auto', via: ctx.via }),
            ...detailsOf(n, where, false),
            ...role.data,
          },
        },
      });
    }
    const endOf = (key: string, where: string): Item => {
      const it = nodes.get(key)?.item ?? items[key];
      if (!it) oops(`${where}: “${key}” is neither a node ID from this call nor the ID of an item on the board.`);
      if (!canConnect(it)) oops(`${where}: frames, lines and drawings can't be connected.`);
      return it!;
    };
    const links = edges.map((e, i) => {
      const from = endOf(String(e.from), `edges[${i}].from`);
      const to = endOf(String(e.to), `edges[${i}].to`);
      if (from.id === to.id) oops(`edges[${i}]: start and target are the same node.`);
      return { from, to, label: lineLabel(e.label), arrow: e.arrow !== false, dashed: !!e.dashed, color: e.color ?? 'auto', extra: relationData(e, `edges[${i}]`, st, !!lineLabel(e.label)) };
    });

    // 2. Anordnen: ohne Gruppen in Ebenen; mit Gruppen je nach Ablauf als Gruppen nebeneinander oder als Bahnen
    const elbow = input.route !== 'straight';
    const keyOf = new Map([...nodes.entries()].map(([id, n]) => [n.item.id, id]));
    const usedGroups = groups.filter((g) => [...nodes.values()].some((n) => n.group === g.id));
    const plan = arrangeDiagram(
      [...nodes.entries()].map(([id, n]) => ({ id, w: n.item.w, h: n.item.h, group: n.group })),
      links.filter((l) => keyOf.has(l.from.id) && keyOf.has(l.to.id)).map((l) => ({ from: keyOf.get(l.from.id)!, to: keyOf.get(l.to.id)!, label: l.label.length })),
      usedGroups.map((g) => ({ id: g.id })), dir, !elbow,
    );
    for (const [id, r] of plan.nodes) Object.assign(nodes.get(id)!.item, { x: r.x, y: r.y });
    const frames: Item[] = usedGroups.map((g) => {
      const r = plan.groups.get(g.id)!;
      return {
        id: nanoid(12), type: 'frame', x: r.x, y: r.y, w: r.w, h: r.h, z: 0, by: ctx.userId,
        data: { title: String(g.title).trim().slice(0, 120), color: g.color ?? 'blue', via: ctx.via },
      };
    });
    let width = plan.w;
    let height = plan.h;

    // 3. Überschrift: ohne Gruppen ein Rahmen ums Ganze, mit Gruppen ein Text darüber (Rahmen in Rahmen gibt es nicht)
    const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : '';
    let heading: Item | null = null;
    const shift = { x: 0, y: 0 };
    if (title && !usedGroups.length) {
      shift.x = PAD + 8;
      shift.y = TOP + 24;
      frames.push({
        id: nanoid(12), type: 'frame', x: 0, y: 0, w: Math.max(320, width + 2 * shift.x), h: height + shift.y + PAD + 8, z: 0, by: ctx.userId,
        data: { title, color: 'blue', via: ctx.via },
      });
      width = Math.max(320, width + 2 * shift.x);
      height += shift.y + PAD + 8;
    } else if (title) {
      const size = textSize(title, 40);
      heading = { id: nanoid(12), type: 'text', x: 0, y: 0, w: size.w, h: size.h, z: 0, by: ctx.userId, data: { text: title, size: 40, color: 'auto', via: ctx.via } };
      shift.y = size.h + 28;
      width = Math.max(width, size.w);
      height += shift.y;
    }
    const outerFrame = title && !usedGroups.length ? frames[frames.length - 1] : null;
    const created = [...frames, ...(heading ? [heading] : []), ...[...nodes.values()].map((n) => n.item)];
    for (const it of created) {
      if (it === outerFrame || it === heading) continue;
      it.x += shift.x;
      it.y += shift.y;
    }

    // 4. Wohin mit dem Ganzen?
    const existing = Object.values(items);
    let origin = { x: 0, y: 0 };
    const anchorKey = input.rightOf ?? input.below;
    if (input.at && anchorKey) oops('Either `at` or `rightOf`/`below` – both together don\'t work.');
    if (input.rightOf && input.below) oops('Only one of rightOf, below is possible.');
    if (input.at) {
      origin = { x: input.at.x, y: input.at.y };
    } else if (anchorKey) {
      const anchor = items[anchorKey];
      if (!anchor) oops(`The item “${anchorKey}” does not exist on “${board.name}” (anymore).`);
      if (anchor.type === 'line') oops('Nothing can be placed next to a line – use one of the connected items.');
      // Ein Diagramm gehört nicht in den Rahmen seines Nachbarn: neben dessen Rahmen legen
      const beside = hostFrame(anchor, existing) ?? anchor;
      origin = placeBeside(beside, { w: width, h: height }, input.rightOf ? 'rightOf' : 'below', 80, 'start', obstaclesFor(beside, existing, new Set()));
    } else {
      const box = bbox(existing.filter((i) => i.type !== 'line'));
      if (box) origin = { x: box.x, y: box.y + box.h + 120 };
    }
    let zFront = 0;
    let zBack = 0;
    for (const it of existing) {
      if (it.type === 'frame') zBack = Math.max(zBack, it.z);
      else zFront = Math.max(zFront, it.z);
    }
    const ops: Op[] = [];
    for (const it of created) {
      it.x = r1(it.x + origin.x);
      it.y = r1(it.y + origin.y);
      it.z = it.type === 'frame' ? ++zBack : ++zFront;
      ops.push({ op: 'put', item: it });
    }

    // 5. Verbindungen
    const after: Record<string, Item> = { ...items };
    applyTo(after, ops);
    const lineIds: string[] = [];
    const newLines: Item[] = [];
    for (const l of links) {
      // Die Leserichtung gilt für Pfeile innerhalb des Diagramms; solche zu fremden Elementen suchen sich ihre Seite selbst
      const within = keyOf.has(l.from.id) && keyOf.has(l.to.id);
      const line: Item = {
        id: nanoid(12), type: 'line', x: 0, y: 0, w: 1, h: 1, z: ++zFront, by: ctx.userId,
        data: {
          a: [0, 0], b: [1, 1], from: l.from.id, to: l.to.id, arrow: l.arrow, color: l.color, width: 3, via: ctx.via,
          ...(l.label ? { title: l.label } : {}), ...(l.dashed ? { dash: true } : {}),
          ...(elbow ? { route: 'elbow', ...(within ? { flow: dir } : {}) } : {}),
          ...l.extra,
        },
      };
      ops.push({ op: 'put', item: line });
      newLines.push(line);
      lineIds.push(line.id);
    }
    routeNew(after, newLines);
    commitOps(ctx, board.id, items, ops);

    const result = {
      bounds: { x: r1(origin.x), y: r1(origin.y), w: r1(width), h: r1(height) },
      frame: outerFrame?.id ?? null,
      heading: heading?.id ?? null,
      groups: usedGroups.map((g, i) => ({ id: g.id, itemId: frames[i].id })),
      nodes: [...nodes.entries()].map(([id, n]) => ({ id, itemId: n.item.id, x: n.item.x, y: n.item.y, w: n.item.w, h: n.item.h })),
      connections: lineIds,
    };
    return {
      content: JSON.stringify({ board: board.name, ...result }),
      summary: tr(ctx.lang, 'api:summary.diagramDrawn', {
        nodes: tr(ctx.lang, 'api:summary.nodeCount', { count: nodes.size }),
        arrows: tr(ctx.lang, 'api:summary.arrowCount', { count: lineIds.length }),
      }),
      data: result,
      items: [...created.map((it) => it.id), ...lineIds],
      boardId: board.id,
    };
  },
};

const tidyBoard: ToolDef = {
  name: 'tidy_board',
  description:
    'Tidies up diagrams that have become a mess: everything connected by arrows is put into layers in reading direction, nothing overlaps, and the arrows run at right angles ' +
    'with bends around other items instead of straight through them. Frames stay groups; if a flow switches back and forth between the frames, they become swimlanes side by side. ' +
    'What isn\'t attached to an arrow (headings, images, loose notes) stays as it is and at most moves as a whole so the gaps are right. ' +
    'Use it when connections run criss-cross or after many connected items were created one by one. Without `ids` all diagrams on the board are tidied up – ' +
    'that moves other people\'s work; limit it with `ids` to what it is about if the whole board isn\'t meant. For loose items without arrows there is arrange_items. ' +
    'With `colors: true` the arrows get colors so you can follow every path (the same color from the same item, crossing ones different).',
  input_schema: TIDY_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const items = itemsOf(board.id);
    const ids: string[] | undefined = input.ids ? [...new Set<string>(input.ids)] : undefined;
    if (ids && !ids.length) oops('`ids` is empty. Leave out the field to tidy up all diagrams on the board.');
    const missing = (ids ?? []).filter((id) => !items[id]);
    if (missing.length) oops(`These items do not exist on “${board.name}” (anymore): ${missing.join(', ')}. Read the board again.`);
    const res = tidy(items, { ids, direction: input.direction, route: input.route, colors: input.colors === true });
    if (!res.diagrams) {
      oops(`${ids ? 'Among these items' : `On “${board.name}”`} there is nothing connected by arrows – only that gets tidied up. arrange_items arranges loose items.`);
    }
    const result = { diagrams: res.diagrams, moved: res.moved.length, connections: res.lines.length, bounds: res.bounds, ...(input.colors ? { colors: res.colors } : {}) };
    if (!res.ops.length) return { content: 'The diagrams are already tidy.', summary: tr(ctx.lang, 'api:summary.alreadyTidy'), data: result, items: res.moved, boardId: board.id };
    commitOps(ctx, board.id, items, res.ops);
    return {
      content: JSON.stringify({ board: board.name, ...result }),
      summary: tr(ctx.lang, 'api:summary.diagramsTidied', { count: res.diagrams }),
      data: result,
      items: res.moved.slice(0, 200),
      boardId: board.id,
    };
  },
};

const groupItems: ToolDef = {
  name: 'group_items',
  description:
    'Groups items by putting a frame with some margin around them. On the board a frame is a group: everything that lies in it ' +
    'moves with it, one click selects the whole group, and it stays together when arranging and tidying up. Use it when things belong together, e.g. a heading ' +
    'with its diagram or a flow with its notes. If there is already a frame around the items, the new one goes inside it (groups can be nested). ' +
    'Whatever else ends up in the new frame belongs to it afterwards as well – check that with read_board if space is tight.',
  input_schema: GROUP_ITEMS_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const items = itemsOf(board.id);
    const ids: string[] = [...new Set<string>(input.ids)];
    const missing = ids.filter((id) => !items[id]);
    if (missing.length) oops(`These items do not exist on “${board.name}” (anymore): ${missing.join(', ')}. Read the board again.`);
    const units = unitsOf(ids, items);
    if (!units.length) oops('Attached arrows belong to their items – give the items themselves.');
    if (units.length === 1 && units[0].type === 'frame') oops(`“${units[0].id}” is already a frame and therefore a group.`);
    const rect = wrapRect(units)!;
    const data: Record<string, any> = { title: typeof input.title === 'string' ? input.title.trim().slice(0, 200) : '', color: input.color ?? 'gray', via: ctx.via };
    const frames = Object.values(items).filter((it) => it.type === 'frame');
    const probe = { id: '', type: 'frame', ...rect, z: 0, data } as Item;
    const inner = frames.filter((f) => inGroup(f, probe)).map((f) => f.z);
    const outer = frames.filter((f) => inGroup(probe, f)).map((f) => f.z);
    const top = frames.reduce((n, f) => Math.max(n, f.z), 0) + 1;
    // Ebene: über den Rahmen drum herum, unter denen, die die neue Gruppe umschließt
    const z = inner.length ? (outer.length ? (Math.max(...outer) + Math.min(...inner)) / 2 : Math.min(...inner) - 1) : top;
    const frame: Item = { ...probe, id: nanoid(12), z, data, by: ctx.userId };
    commitOps(ctx, board.id, items, [{ op: 'put', item: frame }]);
    // Mitglieder: alles in der Gruppe außer angedockten Pfeilen (die gehören zu ihren Elementen)
    const members = Object.values(items).filter((it) => inGroup(it, frame) && !(it.type === 'line' && (it.data.from || it.data.to))).map((it) => it.id);
    const result = { group: frame.id, x: frame.x, y: frame.y, w: frame.w, h: frame.h, members: members.length };
    return {
      content: JSON.stringify({ board: board.name, ...result }),
      summary: tr(ctx.lang, 'api:summary.groupCreated', { count: members.length }),
      data: result,
      items: [frame.id],
      boardId: board.id,
    };
  },
};

/** Kardinalität „1:n“ usw. (mit optional) in die Enden einer Beziehung übersetzen. */
function cardsOf(ratio: string, optional = false): { a: Card; b: Card } {
  const many: Card = optional ? 'zero-many' : 'one-many';
  switch (ratio) {
    case '1:1': return { a: 'one', b: optional ? 'zero-one' : 'one' };
    case 'n:1': return { a: many, b: 'one' };
    case 'n:m': return { a: many, b: many };
    default: return { a: 'one', b: many };
  }
}

/** Hinweis aus parseSql als Satz für das Modell (englisch, wie alles, was das Modell liest) */
const sqlIssueText = (issue: ErIssue) => tr('en', erIssueKey(issue), issue.params);

const createErModel: ToolDef = {
  name: 'create_er_model',
  description:
    'Draws an ER model (database design) in one call: tables with columns, primary and foreign keys, and the relationships between them with cardinality ' +
    '(crow\'s foot, alternatively Chen “1 : n” or (min,max)). Either give `tables` (+ `relations`) or simply `sql` with CREATE TABLE statements. ' +
    'Columns with `references` create the relationships by themselves; the lines attach at the row of the primary and foreign key. The server arranges everything ' +
    '(1 sides first), nothing overlaps, the lines run at right angles around the tables. With `title` a frame (group) goes around it. ' +
    'In the app the tables can then be edited directly, copied as SQL and n:m relationships resolved into a junction table with one click.',
  input_schema: ER_MODEL_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const items = itemsOf(board.id);
    let model: ErModel;
    const warnings: string[] = [];
    if (typeof input.sql === 'string' && input.sql.trim()) {
      if (input.tables?.length) oops('Either `sql` or `tables` – both together don\'t work.');
      const parsed = parseSql(input.sql);
      if (!parsed.tables.length) oops(parsed.issues[0] ? sqlIssueText(parsed.issues[0]) : 'No table was found in the SQL.');
      warnings.push(...parsed.issues.map(sqlIssueText));
      model = parsed;
    } else {
      const specs: any[] = input.tables ?? [];
      if (!specs.length) oops('Give `tables` or `sql`.');
      if (specs.length > 60) oops('At most 60 tables per call.');
      const names = new Set<string>();
      for (const [i, t] of specs.entries()) {
        const n = String(t.name).trim().toLowerCase();
        if (!n) oops(`tables[${i}]: the name is empty.`);
        if (names.has(n)) oops(`tables[${i}]: the table “${t.name}” is used twice.`);
        names.add(n);
      }
      const tables = specs.map((t) => ({
        name: String(t.name).trim(),
        color: t.color,
        columns: (t.columns as any[]).slice(0, 80).map((c) => {
          const [rt, rc] = typeof c.references === 'string' && c.references.includes('.') ? c.references.split('.') : [c.references, ''];
          return {
            name: String(c.name).trim(), type: String(c.type ?? 'TEXT').trim().toUpperCase() || 'TEXT',
            ...(c.pk ? { pk: true, nn: true } : {}), ...(c.not_null ? { nn: true } : {}), ...(c.unique ? { uq: true } : {}),
            ...(typeof rt === 'string' && rt.trim() ? { ref: { table: rt.trim(), column: (rc ?? '').trim() } } : {}),
          };
        }),
      }));
      // Beziehungen aus den Fremdschlüsseln wie beim SQL
      const fromRefs = parseSql(tables.map((t) => `CREATE TABLE "${t.name.replace(/"/g, '')}" (${t.columns.map((c) => `"${c.name.replace(/"/g, '')}" ${c.type}${c.pk ? ' PRIMARY KEY' : ''}${c.nn && !c.pk ? ' NOT NULL' : ''}${c.uq ? ' UNIQUE' : ''}${c.ref ? ` REFERENCES "${c.ref.table.replace(/"/g, '')}"${c.ref.column ? `("${c.ref.column.replace(/"/g, '')}")` : ''}` : ''}`).join(', ') || 'id INT'});`).join('\n'));
      warnings.push(...fromRefs.issues.filter((i) => i.code !== 'noCreateTable').map(sqlIssueText));
      const relations: ErRelation[] = [...fromRefs.relations];
      for (const [i, r] of ((input.relations ?? []) as any[]).entries()) {
        const a = tables.find((t) => t.name.toLowerCase() === String(r.from).trim().toLowerCase());
        const b = tables.find((t) => t.name.toLowerCase() === String(r.to).trim().toLowerCase());
        if (!a || !b) oops(`relations[${i}]: the table “${!a ? r.from : r.to}” is not in \`tables\`.`);
        const ends = cardsOf(r.cardinality, r.optional === true);
        relations.push({ from: a!.name, to: b!.name, fromColumn: r.from_column, toColumn: r.to_column, cardA: ends.a, cardB: ends.b, label: r.label });
      }
      // Pro Tabelle die Farbe und Beschreibung übernehmen
      model = { tables: fromRefs.tables.map((t) => ({ ...t, color: tables.find((x) => x.name.toLowerCase() === t.name.toLowerCase())?.color })), relations };
    }
    const dir = input.direction === 'down' ? 'down' : 'right';
    const notation = input.notation ?? 'crow';
    const existing = Object.values(items);
    let zFront = 0;
    let zBack = 0;
    for (const it of existing) {
      if (it.type === 'frame') zBack = Math.max(zBack, it.z);
      else zFront = Math.max(zFront, it.z);
    }
    // Erst zur Probe aufbauen, um die Größe zu kennen – dann an die richtige Stelle
    const trial = buildEr(model, { origin: { x: 0, y: 0 }, makeId: (n = 12) => nanoid(n), zFront, direction: dir });
    const pad = input.title ? { x: 32, top: 48, bottom: 32 } : { x: 0, top: 0, bottom: 0 };
    const width = trial.w + 2 * pad.x;
    const height = trial.h + pad.top + pad.bottom;
    let origin = { x: 0, y: 0 };
    const anchorKey = input.rightOf ?? input.below;
    if (input.at && anchorKey) oops('Either `at` or `rightOf`/`below` – both together don\'t work.');
    if (input.rightOf && input.below) oops('Only one of rightOf, below is possible.');
    if (input.at) origin = { x: input.at.x, y: input.at.y };
    else if (anchorKey) {
      const anchor = items[anchorKey];
      if (!anchor) oops(`The item “${anchorKey}” does not exist on “${board.name}” (anymore).`);
      const beside = hostFrame(anchor, existing) ?? anchor;
      origin = placeBeside(beside, { w: width, h: height }, input.rightOf ? 'rightOf' : 'below', 80, 'start', obstaclesFor(beside, existing, new Set()));
    } else {
      const box = bbox(existing.filter((i) => i.type !== 'line'));
      if (box) origin = { x: box.x, y: box.y + box.h + 120 };
    }
    const built = buildEr(model, {
      origin: { x: origin.x + pad.x, y: origin.y + pad.top }, makeId: (n = 12) => nanoid(n), zFront, by: ctx.userId, via: ctx.via, direction: dir, existing: items,
    });
    const ops: Op[] = [];
    let frame: Item | null = null;
    if (input.title) {
      frame = {
        id: nanoid(12), type: 'frame', x: r1(origin.x), y: r1(origin.y), w: r1(width), h: r1(height), z: ++zBack, by: ctx.userId,
        data: { title: String(input.title).trim().slice(0, 120), color: 'blue', via: ctx.via },
      };
      ops.push({ op: 'put', item: frame });
    }
    for (const it of built.items) {
      if (it.type === 'line' && notation !== 'crow') it.data.notation = notation;
      ops.push({ op: 'put', item: it });
    }
    // Beschreibungen der Tabellen in die Details
    for (const t of (input.tables ?? []) as any[]) {
      const it = built.tables.get(String(t.name).trim().toLowerCase());
      if (it && typeof t.description === 'string' && t.description.trim()) it.data.desc = t.description.trim().slice(0, 5000);
    }
    commitOps(ctx, board.id, items, ops);
    const result = {
      frame: frame?.id ?? null,
      tables: [...built.tables.values()].map((t) => ({ name: t.data.name, id: t.id, fields: (t.data.fields as ErField[]).map((f) => ({ name: f.name, id: f.id })) })),
      relations: built.lines.map((l) => ({
        id: l.id, from: built.items.find((i) => i.id === l.data.from)?.data.name, to: built.items.find((i) => i.id === l.data.to)?.data.name,
        cardinality: ratioOf(l.data.cardA, l.data.cardB),
      })),
      bounds: { x: r1(origin.x), y: r1(origin.y), w: r1(width), h: r1(height) },
      ...(warnings.length ? { warnings } : {}),
    };
    return {
      content: JSON.stringify({ board: board.name, ...result }),
      summary: tr(ctx.lang, 'api:summary.erModelDrawn', {
        tables: tr(ctx.lang, 'api:summary.tableCount', { count: built.tables.size }),
        relations: tr(ctx.lang, 'api:summary.relationCount', { count: built.lines.length }),
      }),
      data: result,
      items: [...(frame ? [frame.id] : []), ...built.items.map((i) => i.id)],
      boardId: board.id,
    };
  },
};

// ───────────────────────── Nur über die API ─────────────────────────

const updateConnections: ToolDef = {
  name: 'update_connections',
  description:
    'Changes existing connections (arrows and lines between items): re-attach to another item (`from`, `to`), set or remove the label (`label`), ' +
    'arrowhead (`arrow`), dashed (`dashed`), color or routing (`route`: elbow = right angles with bends, straight = straight), your own bends (`bends`: points the arrow runs through; [] = automatic again), in the ER model cardinality (`cardinality`) and notation (`notation`). ' +
    'Without your own bends, automatically routed arrows keep a distance from each other, arrows to the same target run together. Per connection only give the fields that change. create_items draws new connections via `connections`. At most 100 per call.',
  apiOnly: true,
  input_schema: UPDATE_CONNECTIONS_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const updates: any[] = input.updates;
    if (!updates.length) oops('`updates` is empty.');
    if (updates.length > 100) oops('At most 100 changes per call.');
    const items = itemsOf(board.id);
    const origins = originsOf(board.id);
    const st = getStructure(ctx.teamId).structure;
    const ops: Op[] = [];
    for (const [i, u] of updates.entries()) {
      const where = `updates[${i}]`;
      const line = items[u.id];
      if (line?.type !== 'line') oops(`${where}: “${u.id}” is not a connection on “${board.name}”.`);
      checkVersion(where, line, u.if_version, origins.get(line.id));
      const data: Record<string, any> = {};
      for (const end of ['from', 'to'] as const) {
        if (u[end] === undefined) continue;
        const target = items[u[end]];
        if (!target) oops(`${where}.${end}: the item “${u[end]}” does not exist on “${board.name}” (anymore).`);
        if (!canConnect(target)) oops(`${where}.${end}: frames, lines and drawings can't be connected.`);
        data[end] = target.id;
      }
      if ((data.from ?? line.data.from) && (data.from ?? line.data.from) === (data.to ?? line.data.to)) oops(`${where}: start and target are the same item.`);
      if (u.label !== undefined) data.title = lineLabel(u.label);
      if (u.arrow !== undefined) data.arrow = u.arrow;
      if (u.dashed !== undefined) data.dash = u.dashed;
      if (u.color !== undefined) data.color = u.color;
      if (u.route !== undefined && (u.route === 'elbow') !== (line.data.route === 'elbow')) data.route = u.route === 'elbow' ? 'elbow' : null;
      if (u.bends !== undefined) {
        if (!Array.isArray(u.bends)) oops(`${where}.bends: a list of points { x, y } (or [] to remove them).`);
        if (u.bends.length > 20) oops(`${where}.bends: at most 20 bends.`);
        const pts = u.bends.map((p: any, j: number) => {
          const x = Number(p?.x);
          const y = Number(p?.y);
          if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e7 || Math.abs(y) > 1e7) oops(`${where}.bends[${j}]: x and y must be numbers.`);
          return { x, y };
        });
        data.bends = relBends(pts, line);
      }
      if (u.cardinality !== undefined) {
        if (!u.cardinality) Object.assign(data, { cardA: null, cardB: null, notation: null, arrow: true });
        else {
          const ends = cardsOf(u.cardinality, true);
          Object.assign(data, { cardA: ends.a, cardB: ends.b, arrow: false, ...(line.data.route === 'elbow' || u.route === 'straight' ? {} : { route: 'elbow' }) });
        }
      }
      if (u.notation !== undefined) data.notation = u.notation;
      Object.assign(data, relationData(u, where, st, u.label !== undefined || !!line.data.title));
      if (Object.keys(data).length) ops.push({ op: 'patch', id: line.id, patch: { data } });
    }
    const ids = ops.map((op) => (op.op === 'patch' ? op.id : ''));
    if (!ops.length) oops('There was nothing to change.');
    commitOps(ctx, board.id, items, ops);
    return { content: JSON.stringify({ changed: ids }), summary: tr(ctx.lang, 'api:summary.connectionsChanged', { count: ids.length }), data: { changed: ids }, items: ids, boardId: board.id };
  },
};

const deleteItems: ToolDef = {
  name: 'delete_items',
  description:
    'Takes items off the board and puts them in the board\'s trash; from there they can be restored for 30 days (the response gives `trash.id` for that). ' +
    'Arrows attached to the deleted items go with them. A deleted frame leaves its content in place. ' +
    'Only delete what you were explicitly asked to or what you just created yourself – the board holds people\'s work. At most 300 per call.',
  apiOnly: true,
  input_schema: DELETE_ITEMS_INPUT,
  run(input, ctx) {
    const board = boardOf(ctx, input.board_id);
    const ids = [...new Set<string>(input.ids)];
    if (!ids.length) oops('`ids` is empty.');
    if (ids.length > 300) oops('At most 300 items per call.');
    const items = itemsOf(board.id);
    const missing = ids.filter((id) => !items[id]);
    const gone = new Set(ids.filter((id) => items[id]));
    if (!gone.size) oops(`None of these items exist on “${board.name}” (anymore): ${missing.join(', ')}.`);
    const lines: string[] = [];
    if (!input.keepConnections) {
      for (const it of Object.values(items)) {
        if (it.type === 'line' && !gone.has(it.id) && ((it.data.from && gone.has(it.data.from)) || (it.data.to && gone.has(it.data.to)))) lines.push(it.id);
      }
    }
    const all = [...gone, ...lines];
    guardOps(ctx, board.id, items, all.map((id) => ({ op: 'del' as const, id })));
    const trash = moveToTrash(ctx.teamId, board.id, all.map((id) => items[id]), ctx.actor);
    commitOps(ctx, board.id, items, all.map((id) => ({ op: 'del' as const, id })));
    return {
      content: JSON.stringify({ deleted: [...gone], connections: lines, missing, trash }),
      summary: tr(ctx.lang, 'api:summary.itemsDeleted', { count: all.length }),
      data: { deleted: [...gone], connections: lines, missing, trash },
      boardId: board.id,
    };
  },
};

// ───────────────────────── Werkzeuge: Aufgaben & Sprints ─────────────────────────

/** „„A“ (01.12.2026), „B“ (…) und 2 weitere“ – Ereignisse fürs Aktivitäts-Protokoll, übersetzbar. */
function eventNames(events: { title: string; date: string; endDate?: string | null }[], max: number): I18nParam {
  const list: I18nParam[] = events.slice(0, max).map((e) => t18('server-content:activity.eventName', { title: clip(e.title, 40), date: { day: e.date, end: e.endDate ?? null } }));
  if (events.length > max) list.push(t18('server-content:activity.more', { count: events.length - max }));
  return { list };
}

function taskLine(t: any, people: Map<string, string>, sprints: Map<string, string>, refs: TaskRef[]) {
  const o: Record<string, unknown> = {
    id: t.id, title: t.title, status: t.status, priority: t.priority,
    assignee: t.assignee_id ? people.get(t.assignee_id) ?? undefined : undefined,
    label: t.label || undefined, due_date: t.due_date ?? undefined,
    effort: t.effort ?? undefined, started: dayOf(t.started_at), done: dayOf(t.done_at), done_guessed: t.done_guess ? true : undefined,
    version: t.updated_at,
    sprint: t.sprint_id ? sprints.get(t.sprint_id) ?? undefined : undefined,
    description: t.description ? clip(t.description, 240) : undefined,
    linked_items: refs.length
      ? refs.slice(0, 12).map((r) => ({ board_id: r.boardId, id: r.itemId, type: r.type, name: r.title ? clip(r.title, 60) : undefined }))
      : undefined,
  };
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return JSON.stringify(o);
}
function lookups(teamId: string) {
  const people = new Map<string, string>();
  for (const u of all<any>('SELECT u.id, u.username FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?', teamId)) people.set(u.id, u.username);
  const sprints = new Map<string, string>();
  for (const s of all<any>('SELECT id, name FROM sprints WHERE team_id = ?', teamId)) sprints.set(s.id, s.name);
  return { people, sprints };
}
const SPRINT_FIELD = { type: 'string', description: 'Sprint: `active` for the running sprint, `none` for none, otherwise the sprint ID from get_overview.' };

const listTasks: ToolDef = {
  name: 'list_tasks',
  description:
    'Reads the team\'s tasks from the task board (Kanban: backlog → todo → doing → review → done) with status, priority, assignee, label, due date and sprint. ' +
    'Call it before you talk about open work, the state of a sprint or individual people\'s workload, and before you create tasks (to avoid duplicates) or change them (for the IDs).',
  input_schema: {
    type: 'object',
    properties: {
      status: { type: 'array', items: { type: 'string', enum: [...TASK_STATUSES] }, description: 'Only these statuses. Leave out = all.' },
      open_only: { type: 'boolean', description: 'true = everything except done.' },
      sprint: SPRINT_FIELD,
      assignee: { type: 'string', description: 'Username of the assignee.' },
      label: { type: 'string', description: 'Only tasks with this exact label.' },
      search: { type: 'string', description: 'Text that occurs in the title or description.' },
      compact: { type: 'boolean', description: 'true = compact one-line-per-task output (~50% fewer tokens).' },
      limit: { type: 'integer', description: 'At most this many (default 150, maximum 400).' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    let rows = all<any>('SELECT * FROM tasks WHERE team_id = ? ORDER BY position, created_at', ctx.teamId);
    const total = rows.length;
    if (input.status?.length) rows = rows.filter((t) => input.status.includes(t.status));
    if (input.open_only) rows = rows.filter((t) => t.status !== 'done');
    if (input.sprint === 'none') rows = rows.filter((t) => !t.sprint_id);
    else if (input.sprint) {
      const sid = sprintRef(ctx.teamId, input.sprint);
      if (!sid) oops(input.sprint === 'active' ? 'No sprint is running right now.' : `The sprint “${input.sprint}” does not exist.`);
      rows = rows.filter((t) => t.sprint_id === sid);
    }
    if (input.assignee) {
      const uid = memberByUsername(ctx.teamId, input.assignee);
      if (!uid) oops(`There is nobody in the team with the username “${input.assignee}”. get_overview lists the members.`);
      rows = rows.filter((t) => t.assignee_id === uid);
    }
    if (input.label) rows = rows.filter((t) => t.label.toLowerCase() === input.label.toLowerCase());
    if (input.search?.trim()) {
      const q = input.search.trim().toLowerCase();
      rows = rows.filter((t) => `${t.title}\n${t.description}`.toLowerCase().includes(q));
    }
    const order = new Map<string, number>(TASK_STATUSES.map((s, i) => [s, i]));
    rows.sort((a, b) => order.get(a.status)! - order.get(b.status)!);
    const limit = Math.min(400, Math.max(1, input.limit ?? 150));
    const page = rows.slice(0, limit);
    const { people, sprints } = lookups(ctx.teamId);
    const refs = refsByTask(ctx.teamId);
    const compactTaskLine = (t: any) => {
      const meta: string[] = [];
      const who = t.assignee_id ? people.get(t.assignee_id) : undefined;
      if (who) meta.push(`@${who}`);
      if (t.priority && t.priority !== 'medium') meta.push(t.priority);
      if (t.effort) meta.push(`${t.effort}pt`);
      if (t.due_date) meta.push(`due:${t.due_date}`);
      if (t.label) meta.push(`#${t.label}`);
      const sp = t.sprint_id ? sprints.get(t.sprint_id) : undefined;
      if (sp) meta.push(sp);
      meta.push(`v:${t.updated_at}`);
      return `[${t.id}] [${t.status}] ${t.title} (${meta.join(' · ')})`;
    };
    return {
      content: [
        `${total} tasks in the team, ${rows.length} match` + (page.length < rows.length ? `, showing the first ${page.length} (narrow it down with filters).` : '.'),
        ...page.map((t) => (input.compact ? compactTaskLine(t) : taskLine(t, people, sprints, refs.get(t.id) ?? []))),
      ].join('\n'),
      summary: tr(ctx.lang, 'api:summary.tasksRead', { count: page.length }),
    };
  },
};

const exportTasks: ToolDef = {
  name: 'export_tasks',
  description:
    'All of the team\'s tasks as an ordered overview: the numbers at the top (open, done, unassigned, overdue, per person), below them every task with status, ' +
    'assignee, priority, due date, effort, sprint and who completed it. For questions like “What is still open?”, “Which tasks has nobody taken yet?” or ' +
    '“Who completed what?” – and to pass the overview on as text, CSV or JSON. Without parameters all tasks come as text, ordered by status. ' +
    'The same is available as a file to download (also as PDF) via `GET /api/v1/tasks/export`. To change tasks you need the IDs from list_tasks.',
  input_schema: {
    type: 'object',
    properties: {
      format: { type: 'string', enum: ['txt', 'csv', 'json'], description: 'txt (default) for reading, csv as a table, json for further processing.' },
      status: { type: 'string', enum: ['all', 'open', 'done'], description: 'all (default), open = everything except done, done = only done tasks.' },
      assignee: { type: 'string', description: 'Username of the assignee – or `none` for tasks that are not assigned to anyone.' },
      sprint: SPRINT_FIELD,
      group_by: { type: 'string', enum: ['status', 'person', 'sprint'], description: 'What to order by (default status).' },
      details: { type: 'boolean', description: 'false leaves out the descriptions in the text.' },
    },
    additionalProperties: false,
  },
  apiOnly: true,
  run(input, ctx) {
    const filter = taskExportFilter(ctx.teamId, { status: input.status, assignee: input.assignee, sprint: input.sprint, group: input.group_by, details: input.details }, oops, ctx.lang);
    const x = buildTaskExport(ctx.teamId, filter, ctx.actor, appUrl('/').replace(/\/$/, ''));
    const content = input.format === 'csv' ? taskExportCsv(x) : input.format === 'json' ? taskExportJson(x) : taskExportText(x);
    return { content, summary: tr(ctx.lang, 'api:summary.tasksExported', { count: x.summary.total }), data: { summary: x.summary, filter: x.filter.text } };
  },
};

// ───────────────────────── Berichte ─────────────────────────
// Eingefrorene Momentaufnahmen (server/reports.ts). Die KI erstellt und liest sie wie ein Mensch und schreibt ihr Fazit
// hinein; löschen kann nur ein Schlüssel mit Lösch-Erlaubnis über die API (delete_reports steht nicht im Chat).

const REPORT_ID = { type: 'string', description: 'ID of the report (from list_reports or create_report).' };
const REPORT_LANGUAGE = { type: 'string', enum: [...LANG_CODES], description: 'Language of the report text (default en). The numbers are the same in every language.' };

/** Wer handelt – fürs Protokoll, für `created_by` und für „Fazit von …“. */
const reportWho = (ctx: ToolCtx): Who => ({ userId: ctx.userId, actor: actorOf(ctx), via: ctx.via === 'claude' ? 'chat' : 'api', lang: ctx.lang });

function reportOf(ctx: ToolCtx, id: unknown): ReportRow {
  return reportRow(ctx.teamId, id) ?? oops(`The report “${clip(String(id ?? ''), 40)}” does not exist. list_reports lists the reports.`);
}

const teamNameOf = (teamId: string) => get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId)?.name ?? '';

/** Markdown höchstens REPORT_LIMITS.toolText Zeichen – sonst gekappt mit dem Weg zum vollständigen Bericht. */
function reportText(md: string, row: ReportRow): string {
  const max = REPORT_LIMITS.toolText;
  if (md.length <= max) return md;
  const url = appUrl(`/t/${row.team_id}/reports/${row.id}`);
  return `${md.slice(0, max).replace(/\n[^\n]*$/, '')}\n\n… (cut – full report: ${url ? `${url} or ` : ''}GET /api/v1/reports/${row.id}?format=md)`;
}

/** Fakten als JSON für die KI: zu lange Aufgabenlisten werden für diese Antwort gekürzt (die gespeicherten nie). */
function factsText(facts: unknown, row: ReportRow): string {
  const text = JSON.stringify(facts);
  if (text.length <= REPORT_LIMITS.toolText || !facts || typeof facts !== 'object' || Array.isArray(facts)) return text;
  const full = facts as Record<string, unknown>;
  let out = text;
  for (const keep of [50, 20, 10, 5, 2, 0]) {
    const copy: Record<string, unknown> = { ...full };
    for (const [k, v] of Object.entries(full)) if (Array.isArray(v) && v.length > keep) copy[k] = v.slice(0, keep);
    copy.shortened = `Lists cut to at most ${keep} entries for this answer – full facts: GET /api/v1/reports/${row.id}?format=json`;
    out = JSON.stringify(copy);
    if (out.length <= REPORT_LIMITS.toolText) break;
  }
  return out;
}

/** Eine Zeile je Bericht für list_reports. */
function reportLine(row: ReportRow): string {
  const out = reportOut(row, 'en');
  const day = (ms: number) => new Date(ms - out.params.tz * 60_000).toISOString().slice(0, 10);
  const period = row.kind !== 'project' && out.periodFrom
    ? ` · ${out.periodFrom}${out.periodTo && out.periodTo !== out.periodFrom ? ` – ${out.periodTo}` : ''}` : '';
  return `[${row.id}] ${day(row.created_at)} · ${row.kind} · “${out.title}”${period} · by ${row.actor}${row.note ? ' · has a conclusion' : ''}`;
}

const listReportsTool: ToolDef = {
  name: 'list_reports',
  description: 'Lists the saved reports of the team (newest first): sprint reports, weekly status and project status. Use get_report to read one.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: [...REPORT_KINDS], description: 'Only reports of this kind.' },
      limit: { type: 'integer', description: `At most this many (1 to ${REPORT_LIMITS.page}, default 30).` },
      before: { type: 'number', description: 'For the next page: only reports created before this point in time (milliseconds, from “More: before=…”).' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    const { rows, more } = listReports(ctx.teamId, { kind: input.kind, limit: input.limit, before: input.before });
    const lines = rows.map(reportLine);
    const last = rows[rows.length - 1];
    const content = rows.length
      ? [...lines, ...(more && last ? [`More: before=${last.created_at}`] : [])].join('\n')
      : input.kind || input.before ? 'No matching reports.' : 'There are no reports yet. create_report creates one.';
    return {
      content,
      summary: tr(ctx.lang, 'api:summary.reportsListed', { count: rows.length }),
      data: { reports: rows.map((r) => reportOut(r, 'en')), more },
    };
  },
};

const getReportTool: ToolDef = {
  name: 'get_report',
  description:
    'Reads a saved report as Markdown (default) or as its frozen facts (format json). Reports are snapshots – their numbers never change. ' +
    'language sets the language of the text (default English).',
  input_schema: {
    type: 'object',
    properties: {
      id: REPORT_ID,
      format: { type: 'string', enum: ['md', 'json'], description: 'md (default) the report as Markdown, json its facts for further processing.' },
      language: REPORT_LANGUAGE,
    },
    required: ['id'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const row = reportOf(ctx, input.id);
    const lang: string = input.language ?? 'en';
    // Statistik pro Person aus: keine Zahlen je Person – weder im Text noch in den Rohdaten alter Berichte
    const perPerson = statsPerPerson(ctx.teamId);
    const facts = factsFor(row, perPerson);
    const report = reportOut(row, lang);
    const content = input.format === 'json'
      ? factsText(facts, row)
      : reportText(reportMarkdown(reportDoc(row, facts, lang, perPerson), teamNameOf(ctx.teamId), lang), row);
    return { content, summary: tr(ctx.lang, 'api:summary.reportRead', { title: clip(reportTitle(row, ctx.lang ?? 'en'), 60) }), data: { report, facts } };
  },
};

const createReportTool: ToolDef = {
  name: 'create_report',
  description:
    'Creates and saves a report as a frozen snapshot: kind sprint (a sprint: plan vs. done, burndown, open tasks), weekly (one week Mon–Sun: done, started, overdue, next, decisions, activity) ' +
    'or project (overall status: sprints, milestones, goals, decisions, building blocks). Afterwards write your conclusion into it with update_report (note).',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: [...REPORT_KINDS], description: 'sprint, weekly or project.' },
      sprint: { type: 'string', description: 'Only for kind sprint: `active` (the running sprint), `last` (the last completed one) or the ID of a sprint (get_overview). Default: the running sprint, otherwise the last completed one.' },
      week: { type: 'string', description: 'Only for kind weekly: `current`, `last` or a day (YYYY-MM-DD) in the week. Default: the current week, on Mondays the last one.' },
      title: { type: 'string', description: `Own title (at most ${REPORT_LIMITS.title} characters). Without it the report gets an automatic title.` },
      note: { type: 'string', description: `Your conclusion right away (Markdown, at most ${REPORT_LIMITS.note} characters). Usually you write it after reading the report, with update_report.` },
      language: REPORT_LANGUAGE,
    },
    required: ['kind'],
    additionalProperties: false,
  },
  run(input, ctx) {
    // Derselbe Topf wie in der App und bei REST: 20 pro Minute und Person bzw. Schlüssel (nach Kennung – Namen von
    // Schlüsseln sind nicht eindeutig). Ohne Kennung (Tests, interne Aufrufe) zählt der Name.
    if (!rateLimit(`report:${ctx.teamId}:${ctx.userId ?? (ctx.keyId ? `key:${ctx.keyId}` : ctx.actor)}`, REPORT_LIMITS.createPerMinute, 60_000)) {
      oops(`Too many reports: at most ${REPORT_LIMITS.createPerMinute} per minute. Wait a moment.`);
    }
    const row = createReport(ctx.teamId, { kind: input.kind, sprint: input.sprint, week: input.week, title: input.title, note: input.note }, reportWho(ctx), oops, 'en');
    const lang: string = input.language ?? 'en';
    const doc = reportDoc(row, readFacts(row), lang, statsPerPerson(ctx.teamId));
    const report = reportOut(row, lang);
    const head = `Saved as report ${row.id}${report.url ? ` (${report.url})` : ''}. Add your conclusion with update_report.`;
    return {
      content: `${head}\n\n${reportText(reportMarkdown(doc, teamNameOf(ctx.teamId), lang), row)}`,
      summary: tr(ctx.lang, 'api:summary.reportCreated', { title: clip(reportTitle(row, ctx.lang ?? 'en'), 60) }),
      data: { report, doc },
    };
  },
};

const updateReportTool: ToolDef = {
  name: 'update_report',
  description:
    'Renames a report (title, empty = automatic title) or writes its conclusion (note, Markdown, at most 4000 characters, empty removes it). ' +
    'Everyone in the team sees it right away.',
  input_schema: {
    type: 'object',
    properties: {
      id: REPORT_ID,
      title: { type: 'string', description: `New title (at most ${REPORT_LIMITS.title} characters); an empty text brings back the automatic title.` },
      note: { type: 'string', description: `The conclusion (Markdown, at most ${REPORT_LIMITS.note} characters). Replaces the previous one; an empty text removes it.` },
    },
    required: ['id'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const row = reportOf(ctx, input.id);
    const next = updateReport(row, { title: input.title, note: input.note }, reportWho(ctx), oops, 'en');
    const report = reportOut(next, 'en');
    return {
      content: `Updated report ${next.id}${report.url ? ` (${report.url})` : ''}.`,
      summary: tr(ctx.lang, 'api:summary.reportUpdated', { title: clip(reportTitle(next, ctx.lang ?? 'en'), 60) }),
      data: { report },
    };
  },
};

const deleteReportsTool: ToolDef = {
  name: 'delete_reports',
  description: `Deletes saved reports for good (up to ${REPORT_LIMITS.deleteIds} ids). Downloaded files are not affected.`,
  apiOnly: true,
  input_schema: {
    type: 'object',
    properties: { ids: { type: 'array', items: { type: 'string' }, description: 'IDs of the reports (from list_reports).' } },
    required: ['ids'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const ids: string[] = [...new Set<string>(input.ids)];
    if (!ids.length) oops('`ids` is empty.');
    if (ids.length > REPORT_LIMITS.deleteIds) oops(`At most ${REPORT_LIMITS.deleteIds} reports per call.`);
    // Erst alles prüfen, dann löschen – ein Fehler soll nichts halb löschen
    const rows = ids.map((id) => reportOf(ctx, id));
    if (ctx.userId) {
      // Eine KI mit dem Konto einer Person darf nicht mehr als die Person selbst in der App: eigene Berichte, als Admin alle
      const role = roleIn(ctx.teamId, ctx.userId);
      for (const r of rows) {
        if (!mayDeleteReport(r, ctx.userId, role)) oops(`Only whoever created the report or an admin may delete “${clip(reportTitle(r, 'en'), 60)}”.`);
      }
    }
    // Was gelöscht wurde, steht vollständig in der Antwort (Titel, Zeitraum, Fazit) – die Fakten selbst sind danach weg
    const result = { deleted: deleteReports(ctx.teamId, rows, reportWho(ctx)).map((r) => reportOut(r, 'en')) };
    return { content: JSON.stringify(result), summary: tr(ctx.lang, 'api:summary.reportsDeleted', { count: result.deleted.length }), data: result };
  },
};

// ───────────────────────── Notizbücher ─────────────────────────
// Bereiche aus Seiten statt einer Fläche (server/pages.ts). Die KI liest und schreibt Seiten als Markdown wie ein Mensch
// in der App. Löschen und Wiederherstellen gibt es nur über die API (delete_pages braucht die Lösch-Erlaubnis).

const PAGE_ID = { type: 'string', description: 'ID of the page (from list_pages or search_pages).' };
const PAGE_MD =
  'Markdown: # ## ### headings, **bold**, *italic*, ~~strike~~, `code`, - lists, 1. numbered lists, - [ ] and - [x] checklists, > quotes, ``` code blocks, --- lines, ' +
  'tables (a header row, a separator row like | --- | :---: | ---: |, then one line per row: | a | b | c |; write \\| for a | inside a cell; no line breaks in cells), ' +
  '[text](https://…) links, [[Page title]] links to a page of the same notebook. Link a board item or another page with its app link (/t/<team>/b/<board>?item=<id> or ?page=<id>).';

/** Wer handelt – Protokoll in der Sprache der Person, Fehlermeldungen für das Modell englisch. */
const pageWho = (ctx: ToolCtx): PageWho => ({ userId: ctx.userId, actor: actorOf(ctx), ai: true, lang: ctx.lang, errLang: 'en' });

function notebookOf(ctx: ToolCtx, id?: unknown): NotebookRow {
  const boardId = typeof id === 'string' && id ? id : ctx.boardId;
  const nb = notebookRow(ctx.teamId, boardId);
  if (nb) return nb;
  const b = typeof boardId === 'string' && ID_RE.test(boardId)
    ? get<{ name: string }>('SELECT name FROM boards WHERE id = ? AND team_id = ?', boardId, ctx.teamId) : undefined;
  return oops(b
    ? `“${clip(b.name, 60)}” is a canvas board, not a notebook – use read_board and create_items there. list_pages without board_id lists the notebooks.`
    : boardId
      ? `The notebook “${clip(String(boardId), 40)}” does not exist in this team. list_pages without board_id lists the notebooks.`
      : 'Give board_id – the ID of a notebook (list_pages without board_id lists them).');
}

function pageOf(ctx: ToolCtx, id: unknown): PageRow {
  return pageRow(ctx.teamId, id) ?? oops(`The page “${clip(String(id ?? ''), 40)}” does not exist (or is in the trash). list_pages lists the pages of a notebook, search_pages searches all of them.`);
}

const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const pageTitle = (title: string) => title || 'Untitled';

/** Text höchstens PAGE_LIMITS.toolText Zeichen – sonst gekappt mit einem Hinweis. */
function pageCap(text: string, more: string): string {
  const max = PAGE_LIMITS.toolText;
  return text.length <= max ? text : `${text.slice(0, max).replace(/\n[^\n]*$/, '')}\n\n… (cut – ${more})`;
}

/** Seitenliste eines Notizbuchs: eine Zeile je Seite, Unterseiten eingerückt. */
function pageTree(rows: PageRow[]): string {
  return rows.map((r) => `${'  '.repeat(depthOf(rows, r.id))}- [${r.id}] ${pageTitle(r.title)} · v${r.version}` +
    `${r.content_actor ? ` · ${r.content_actor}${r.content_ai ? ' (AI)' : ''}` : ''} · ${utc(r.updated_at)}`).join('\n');
}

/** Eine Seite für Aufrufer, die kein Sprachmodell sind (REST): Inhalt, Aufgaben, Rückverweise und Adresse. */
const pageData = (r: PageRow) => ({ ...pageDoc(r), url: pageUrl(r.team_id, r.board_id, r.id) || undefined });

/** Konflikte beim gleichzeitigen Schreiben werden zur Meldung an die KI. */
function pageTool<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PageConflict) oops(e.message);
    throw e;
  }
}

const listPagesTool: ToolDef = {
  name: 'list_pages',
  description:
    'Lists the pages of a notebook. A notebook is a board of kind notebook: instead of a canvas it consists of pages with formatted text – ideas, brainstorming, meeting notes. ' +
    'One line per page with ID, title, version and who changed it last; subpages are indented below their page. ' +
    'Without `board_id` (outside a notebook): all notebooks of the team with their pages. Read a page with read_page, find text with search_pages.',
  input_schema: {
    type: 'object',
    properties: { board_id: { type: 'string', description: 'ID of the notebook. Without it: the open notebook in the chat, otherwise all notebooks.' } },
    additionalProperties: false,
  },
  run(input, ctx) {
    const here = notebookRow(ctx.teamId, ctx.boardId);
    const books: NotebookRow[] = input.board_id
      ? [notebookOf(ctx, input.board_id)]
      : here ? [here] : all<NotebookRow>("SELECT id, team_id, name, kind FROM boards WHERE team_id = ? AND kind = 'notebook' ORDER BY created_at", ctx.teamId);
    if (!books.length) {
      return { content: 'This team has no notebooks yet. create_board with kind “notebook” creates one.', summary: tr(ctx.lang, 'api:summary.pagesListed', { count: 0 }), data: { notebooks: [] } };
    }
    let total = 0;
    const parts: string[] = [];
    const notebooks = books.map((nb) => {
      const rows = listPages(nb.id);
      total += rows.length;
      const url = appUrl(`/t/${ctx.teamId}/b/${nb.id}`) || undefined;
      parts.push(`## ${nb.name} (notebook ${nb.id}) · ${rows.length} page${rows.length === 1 ? '' : 's'}${url ? ` · ${url}` : ''}\n${rows.length ? pageTree(rows) : '(no pages yet)'}`);
      return { id: nb.id, name: nb.name, url, pages: rows.map(pageInfo) };
    });
    return {
      content: pageCap(parts.join('\n\n'), 'name a notebook with board_id'),
      summary: tr(ctx.lang, 'api:summary.pagesListed', { count: total }),
      boardId: books.length === 1 ? books[0].id : undefined,
      data: { notebooks },
    };
  },
};

const readPageTool: ToolDef = {
  name: 'read_page',
  description:
    'Reads a page of a notebook: title, the text as Markdown, version, who changed it last (and whether that was an AI), its place in the notebook, subpages, linked tasks ' +
    'and what links to it. Always read a page before you change it, and send the version you read as if_version to update_page.',
  input_schema: { type: 'object', properties: { id: PAGE_ID }, required: ['id'], additionalProperties: false },
  run(input, ctx) {
    const row = pageOf(ctx, input.id);
    const doc = pageData(row);
    const nb = get<{ name: string }>('SELECT name FROM boards WHERE id = ?', row.board_id)!;
    const rows = listPages(row.board_id);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const path: string[] = [];
    for (let p = row.parent_id ? byId.get(row.parent_id) : undefined; p && path.length < 5; p = p.parent_id ? byId.get(p.parent_id) : undefined) path.unshift(pageTitle(p.title));
    const kids = rows.filter((r) => r.parent_id === row.id);
    const head = [
      `Page “${pageTitle(row.title)}” [${row.id}] in notebook “${nb.name}” (${row.board_id})${path.length ? ` · under ${path.join(' › ')}` : ''}`,
      `version ${row.version}${row.content_actor ? ` · changed by ${row.content_actor}${row.content_ai ? ' (AI)' : ''}` : ''} · ${utc(row.updated_at)}${doc.url ? ` · ${doc.url}` : ''}`,
      ...(kids.length ? [`Subpages: ${kids.map((k) => `[${k.id}] ${pageTitle(k.title)}`).join(', ')}`] : []),
      ...(doc.tasks.length ? [`Linked tasks: ${doc.tasks.map((t) => `${t.num ? `#${t.num} ` : ''}“${t.title}” (${t.status}, ${t.id})`).join('; ')}`] : []),
      ...(doc.backlinks.length ? [`Linked from: ${doc.backlinks.map((b) => (b.kind === 'page' ? `page “${pageTitle(b.title)}” [${b.id}]` : `item “${b.title}” on “${b.boardName}” [${b.boardId}:${b.id}]`)).join('; ')}`] : []),
    ].join('\n');
    const body = row.body.trim() ? pageCap(row.body, `full text: GET /api/v1/boards/${row.board_id}/pages/${row.id}`) : '(empty page)';
    return { content: `${head}\n\n---\n\n${body}`, summary: tr(ctx.lang, 'api:summary.pageRead', { title: clip(pageTitle(row.title), 60) }), boardId: row.board_id, data: { page: doc } };
  },
};

const createPagesTool: ToolDef = {
  name: 'create_pages',
  description:
    `Creates pages in a notebook (at most ${PAGE_LIMITS.createPerCall} per call, all or nothing) – for ideas, brainstorming, meeting notes, summaries. ` +
    'Each page has a title and a text as Markdown. New pages go to the end; `after` places one after a sibling, `parent` or `parent_index` makes it a subpage ' +
    `(at most ${PAGE_LIMITS.depth} levels). Everyone who has the notebook open sees the pages right away.`,
  input_schema: {
    type: 'object',
    properties: {
      board_id: { type: 'string', description: 'ID of the notebook. In the chat: the open notebook if you leave it out.' },
      pages: {
        type: 'array',
        description: `The pages in order (1 to ${PAGE_LIMITS.createPerCall}).`,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: `Title (at most ${PAGE_LIMITS.title} characters).` },
            body: { type: 'string', description: `The text. ${PAGE_MD}` },
            parent: { type: 'string', description: 'ID of an existing page – the new page becomes its subpage.' },
            parent_index: { type: 'integer', description: 'Instead of parent: position (from 0) of a page earlier in this list – for a page with subpages in one call.' },
            after: { type: 'string', description: 'ID of a sibling page to place this one right after. Without it: at the end.' },
          },
          additionalProperties: false,
        },
      },
    },
    required: ['pages'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const nb = notebookOf(ctx, input.board_id);
    if (!rateLimit(`pages:${ctx.teamId}:${ctx.userId ?? (ctx.keyId ? `key:${ctx.keyId}` : ctx.actor)}`, 60, 60_000)) oops('Too many new pages: at most 60 per minute. Wait a moment.');
    const made = createPages(nb, (input.pages as any[]).map((p) => ({ title: p.title, body: p.body, parent: p.parent, parentIndex: p.parent_index, after: p.after })), pageWho(ctx), oops);
    const lines = made.map((r) => `[${r.id}] ${pageTitle(r.title)}${r.parent_id ? ` (under ${r.parent_id})` : ''}`);
    return {
      content: `Created ${made.length} page${made.length === 1 ? '' : 's'} in “${nb.name}”:\n${lines.join('\n')}`,
      summary: made.length === 1 ? tr(ctx.lang, 'api:summary.pageCreated', { title: clip(pageTitle(made[0].title), 60) }) : tr(ctx.lang, 'api:summary.pagesCreated', { count: made.length }),
      boardId: nb.id,
      data: { pages: made.map(pageData) },
    };
  },
};

const updatePageTool: ToolDef = {
  name: 'update_page',
  description:
    'Changes a page: `title`, the whole text (`body`) or adds to it (`append` at the end, `prepend` at the top – e.g. new notes without rewriting the rest). ' +
    '`parent` and `after` move it (with its subpages). Send the version from read_page as `if_version`: if someone changed the page in the meantime, nothing is saved ' +
    'and you get the current version. Earlier versions are kept – people can restore them in the app.',
  input_schema: {
    type: 'object',
    properties: {
      id: PAGE_ID,
      title: { type: 'string', description: `New title (at most ${PAGE_LIMITS.title} characters).` },
      body: { type: 'string', description: `The whole new text – replaces the old one. ${PAGE_MD}` },
      append: { type: 'string', description: 'Markdown added at the end (not together with body). Table rows (| a | b |) right after a table at the end of the page become new rows of that table.' },
      prepend: { type: 'string', description: 'Markdown added at the top (not together with body).' },
      if_version: { type: 'integer', description: 'The version you read (read_page). If the page has a newer one, nothing is saved.' },
      parent: { type: 'string', description: 'Move it under this page (ID); an empty text moves it to the top level.' },
      after: { type: 'string', description: 'Move it right after this sibling page (ID); “first” puts it first.' },
    },
    required: ['id'],
    additionalProperties: false,
  },
  run(input, ctx) {
    let row = pageOf(ctx, input.id);
    const who = pageWho(ctx);
    const edit = ['title', 'body', 'append', 'prepend'].some((k) => input[k] !== undefined);
    const move = input.parent !== undefined || input.after !== undefined;
    if (!edit && !move) oops('Nothing to change: give title, body, append, prepend, parent or after.');
    let changed = false;
    if (edit) {
      const out = pageTool(() => updatePage(row, { title: input.title, body: input.body, append: input.append, prepend: input.prepend, ifVersion: input.if_version }, who, oops));
      row = out.row;
      changed = out.changed;
    } else if (input.if_version !== undefined && Number(input.if_version) !== row.version) {
      oops(new PageConflict(row).message);
    }
    if (move) {
      row = movePage(row, { parent: input.parent, after: input.after }, who, oops);
      changed = true;
    }
    const url = pageUrl(row.team_id, row.board_id, row.id);
    return {
      content: changed
        ? `Saved page “${pageTitle(row.title)}” [${row.id}] – now version ${row.version}${url ? ` (${url})` : ''}.`
        : `No change – the page already looks like this (version ${row.version}).`,
      summary: tr(ctx.lang, 'api:summary.pageUpdated', { title: clip(pageTitle(row.title), 60) }),
      boardId: row.board_id,
      data: { page: pageData(row), changed },
    };
  },
};

const searchPagesTool: ToolDef = {
  name: 'search_pages',
  description:
    'Searches the titles and texts of all pages in the team\'s notebooks (or one notebook with board_id). Every word must appear; title matches come first. ' +
    'Per match: page ID, title, notebook, where it sits and a text passage. Continue with read_page. search_items searches the items on canvas boards.',
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search words (case-insensitive).' },
      board_id: { type: 'string', description: 'Only search this notebook.' },
      limit: { type: 'integer', description: `At most this many matches (default ${PAGE_LIMITS.searchHits}, maximum 100).` },
    },
    required: ['query'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const boardId = input.board_id ? notebookOf(ctx, input.board_id).id : null;
    if (!String(input.query ?? '').trim()) oops('`query` is empty.');
    const hits = searchPages(ctx.teamId, input.query, { boardId, limit: intIn(input.limit, 1, 100, PAGE_LIMITS.searchHits) });
    const content = hits.length
      ? hits.map((h) => `[${h.id}] “${pageTitle(h.title)}” · notebook “${h.boardName}” (${h.boardId})${h.path ? ` · ${h.path}` : ''}\n  ${h.snippet}`).join('\n')
      : 'No page matches.';
    return {
      content,
      summary: hits.length ? tr(ctx.lang, 'api:summary.searchHits', { count: hits.length }) : tr(ctx.lang, 'api:summary.noHits'),
      data: { hits: hits.map((h) => ({ ...h, url: pageUrl(ctx.teamId, h.boardId, h.id) || undefined })) },
    };
  },
};

const deletePagesTool: ToolDef = {
  name: 'delete_pages',
  description: 'Moves pages with their subpages to the trash of their notebook (up to 50 ids). They can be restored for 30 days (restore_page).',
  apiOnly: true,
  input_schema: {
    type: 'object',
    properties: { ids: { type: 'array', items: { type: 'string' }, description: 'IDs of the pages.' } },
    required: ['ids'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const ids: string[] = [...new Set<string>(input.ids)];
    if (!ids.length) oops('`ids` is empty.');
    if (ids.length > 50) oops('At most 50 pages per call.');
    // Erst alles prüfen, dann löschen – ein Fehler soll nichts halb löschen
    const rows = ids.map((id) => pageOf(ctx, id));
    const out = deletePages(rows, pageWho(ctx));
    const result = { deleted: out.pages.map((r) => ({ id: r.id, boardId: r.board_id, title: r.title, parentId: r.parent_id })), restoreUntil: Date.now() + PAGE_LIMITS.trashDays * 86_400_000 };
    return {
      content: `Moved ${out.pages.length} page${out.pages.length === 1 ? '' : 's'} (subpages included) to the trash: ${out.pages.map((r) => `[${r.id}] ${pageTitle(r.title)}`).join(', ')}. ` +
        `restore_page brings them back for ${PAGE_LIMITS.trashDays} days (id of the page you deleted).`,
      summary: tr(ctx.lang, 'api:summary.pagesDeleted', { count: out.pages.length }),
      boardId: rows[0].board_id,
      data: result,
    };
  },
};

const restorePageTool: ToolDef = {
  name: 'restore_page',
  description: 'Brings a deleted page back from the trash, with the subpages deleted together with it. If its parent page is gone, it comes back at the top level.',
  apiOnly: true,
  input_schema: { type: 'object', properties: { id: { type: 'string', description: 'ID of the deleted page.' } }, required: ['id'], additionalProperties: false },
  run(input, ctx) {
    const row = restorePage(ctx.teamId, input.id, pageWho(ctx), oops);
    return {
      content: `Restored page “${pageTitle(row.title)}” [${row.id}].`,
      summary: tr(ctx.lang, 'api:summary.pageRestored', { title: clip(pageTitle(row.title), 60) }),
      boardId: row.board_id,
      data: { page: pageData(row) },
    };
  },
};

const TASK_FIELDS = {
  title: { type: 'string' },
  description: { type: 'string' },
  status: { type: 'string', enum: [...TASK_STATUSES] },
  priority: { type: 'string', enum: [...PRIORITIES] },
  label: { type: 'string', description: 'Short keyword, e.g. Art, Code, Sound, Bug.' },
  assignee: { type: 'string', description: 'Username from get_overview.' },
  due_date: { type: 'string', description: 'Due on, as YYYY-MM-DD.' },
  effort: { type: 'integer', enum: [0, ...EFFORTS], description: 'Effort in points: 1, 2, 3, 5 or 8 (as usual in sprints, not hours). 0 removes it.' },
  sprint: SPRINT_FIELD,
};

const createTasks: ToolDef = {
  name: 'create_tasks',
  description:
    'Creates tasks on the team\'s task board – one at a time or a whole batch, e.g. when notes, a plan or a conversation should turn into to-dos. ' +
    'Each task is a concrete step that can be checked off, with a title that starts with what needs to be done. ' +
    'With `item_ids` you attach board items (from the chat\'s board) to a task as a reference, e.g. the image or note it is about. ' +
    'Only enter an assignee if the person was named or it is clear from the roles in the team. At most 40 per call.',
  input_schema: {
    type: 'object',
    properties: {
      tasks: {
        type: 'array',
        description: 'Tasks to create (at most 40 per call).',
        items: {
          type: 'object',
          properties: {
            ...TASK_FIELDS,
            item_ids: { type: 'array', items: { type: 'string' }, description: 'IDs of board items that should be attached to the task as a reference.' },
          },
          required: ['title'],
          additionalProperties: false,
        },
      },
    },
    required: ['tasks'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const specs: any[] = input.tasks;
    if (!specs.length) oops('`tasks` is empty.');
    if (specs.length > 40) oops('At most 40 tasks per call.');
    const now = Date.now();
    const notes: string[] = [];
    const created: { id: string; title: string; status: string }[] = [];
    tx(() => {
      for (const [i, s] of specs.entries()) {
        const title = String(s.title).trim().slice(0, 200);
        if (!title) oops(`tasks[${i}]: the title is empty.`);
        const status = s.status ?? 'backlog';
        let assignee: string | null = null;
        if (s.assignee) {
          assignee = memberByUsername(ctx.teamId, s.assignee);
          if (!assignee) notes.push(`“${title}”: username “${s.assignee}” unknown, not assigned to anyone.`);
        }
        let sprint: string | null = null;
        if (s.sprint && s.sprint !== 'none') {
          sprint = sprintRef(ctx.teamId, s.sprint);
          if (!sprint) notes.push(`“${title}”: ${s.sprint === 'active' ? 'no sprint is running' : 'sprint unknown'}, not assigned to a sprint.`);
        }
        const due = s.due_date ? optDate(s.due_date) : null;
        if (s.due_date && !due) notes.push(`“${title}”: date “${s.due_date}” not recognized (expected YYYY-MM-DD), no due date set.`);
        const id = nanoid(12);
        const max = get<{ p: number | null }>('SELECT MAX(position) AS p FROM tasks WHERE team_id = ? AND status = ?', ctx.teamId, status)!.p ?? 0;
        run(
          `INSERT INTO tasks (id, team_id, board_id, sprint_id, title, description, status, priority, assignee_id, label,
             due_date, position, created_by, created_at, updated_at, effort)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, ctx.teamId, ctx.boardId || null, sprint, title, String(s.description ?? '').trim().slice(0, 5000), status, s.priority ?? 'medium',
          assignee, String(s.label ?? '').trim().slice(0, 30), due, max + 1, ctx.userId, now, now, effortOf(s.effort),
        );
        numberTask(ctx.teamId, id);
        trackStatus(ctx.teamId, id, null, status, { userId: ctx.userId, actor: actorOf(ctx) }, now);
        recordTaskChange(ctx, id, null);
        const itemIds = (s.item_ids ?? []) as string[];
        if (itemIds.length) {
          const res = linkItems(ctx.teamId, id, itemIds.map((itemId) => ({ boardId: ctx.boardId, itemId })), ctx.userId);
          notes.push(...res.notes.map((n) => `“${title}”: ${n}`));
        }
        created.push({ id, title, status });
      }
    });
    notifyTeam(ctx.teamId, 'tasks');
    const names: I18nParam[] = created.slice(0, 4).map((t) => t18('server-content:activity.quoted', { text: clip(t.title, 50) }));
    if (created.length > 4) names.push(t18('server-content:activity.more', { count: created.length - 4 }));
    logActivity({
      teamId: ctx.teamId, category: 'tasks', kind: 'task.created', actor: actorOf(ctx), lang: ctx.lang,
      i18n: created.length === 1
        ? t18('server-content:activity.taskCreated', { title: clip(created[0].title, 50), status: t18(`server-content:activity.status.${created[0].status}`) })
        : t18('server-content:activity.tasksCreated', { count: created.length, names: { list: names } }),
      meta: { taskIds: created.map((t) => t.id) }, path: `/t/${ctx.teamId}/tasks`,
    });
    return {
      content: JSON.stringify({ created, notes: notes.length ? notes : undefined }),
      summary: tr(ctx.lang, 'api:summary.tasksCreated', { count: created.length }),
    };
  },
};

const updateTasks: ToolDef = {
  name: 'update_tasks',
  description:
    'Changes existing tasks: status (e.g. to done when something is finished), priority, assignee, sprint, due date, label, title or description. ' +
    'Only give the fields that change; the IDs come from list_tasks. An empty text for assignee or due_date removes the value. ' +
    'Use it for sprint planning (assign tasks to a sprint, distribute, prioritize) and to keep the state up to date. ' +
    'With `link_items` you attach board items (from the chat\'s board) to an existing task, with `unlink_items` you detach them again. At most 60 per call.',
  input_schema: {
    type: 'object',
    properties: {
      updates: {
        type: 'array',
        description: 'Task updates to apply (at most 60 per call).',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            ...TASK_FIELDS,
            if_version: { type: 'integer', description: 'The version you read (`version` from list_tasks). If someone has changed the task since, nothing is saved.' },
            link_items: { type: 'array', items: { type: 'string' }, description: 'IDs of board items that are additionally attached to the task as a reference.' },
            unlink_items: { type: 'array', items: { type: 'string' }, description: 'IDs of board items whose link to the task is removed (the item itself stays).' },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
    },
    required: ['updates'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const updates: any[] = input.updates;
    if (!updates.length) oops('`updates` is empty.');
    if (updates.length > 60) oops('At most 60 changes per call.');
    const now = Date.now();
    const notes: string[] = [];
    const log: { title: string; from: string; to: string; assignee: string | null }[] = [];
    let linked = 0;
    tx(() => {
      for (const [i, u] of updates.entries()) {
        const t = get<any>('SELECT * FROM tasks WHERE id = ? AND team_id = ?', String(u.id), ctx.teamId);
        if (!t) oops(`updates[${i}]: the task “${u.id}” does not exist (anymore). list_tasks returns the current IDs.`);
        if (u.if_version !== undefined && u.if_version !== null && Number(u.if_version) !== t.updated_at) {
          oops(`updates[${i}]: the task “${t.title}” has been changed since you read it (current state: version ${t.updated_at}). Nothing was saved. Read the tasks again (list_tasks), then decide.`);
        }
        const has = (k: string) => u[k] !== undefined;
        const title: string = has('title') ? String(u.title).trim().slice(0, 200) || t.title : t.title;
        const status: string = u.status ?? t.status;
        let assignee: string | null = t.assignee_id;
        if (has('assignee')) {
          assignee = u.assignee.trim() ? memberByUsername(ctx.teamId, u.assignee) : null;
          if (u.assignee.trim() && !assignee) {
            notes.push(`“${title}”: username “${u.assignee}” unknown, assignee unchanged.`);
            assignee = t.assignee_id;
          }
        }
        let sprint: string | null = t.sprint_id;
        if (has('sprint')) {
          sprint = u.sprint === 'none' || !u.sprint.trim() ? null : sprintRef(ctx.teamId, u.sprint);
          if (u.sprint !== 'none' && u.sprint.trim() && !sprint) {
            notes.push(`“${title}”: ${u.sprint === 'active' ? 'no sprint is running' : 'sprint unknown'}, sprint unchanged.`);
            sprint = t.sprint_id;
          }
        }
        let due: string | null = t.due_date;
        if (has('due_date')) {
          due = u.due_date.trim() ? optDate(u.due_date.trim()) : null;
          if (u.due_date.trim() && !due) {
            notes.push(`“${title}”: date “${u.due_date}” not recognized (expected YYYY-MM-DD), due date unchanged.`);
            due = t.due_date;
          }
        }
        let position = t.position;
        if (status !== t.status) {
          position = (get<{ p: number | null }>('SELECT MAX(position) AS p FROM tasks WHERE team_id = ? AND status = ?', ctx.teamId, status)!.p ?? 0) + 1;
        }
        const beforeRow = get<Record<string, unknown>>('SELECT * FROM tasks WHERE id = ?', t.id) ?? null;
        run(
          `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, label = ?, due_date = ?,
             sprint_id = ?, position = ?, updated_at = ?, effort = ? WHERE id = ?`,
          title, has('description') ? String(u.description).trim().slice(0, 5000) : t.description, status, u.priority ?? t.priority,
          assignee, has('label') ? String(u.label).trim().slice(0, 30) : t.label, due, sprint, position, now, effortOf(u.effort, t.effort ?? null), t.id,
        );
        trackStatus(ctx.teamId, t.id, t.status, status, { userId: ctx.userId, actor: actorOf(ctx) }, now);
        recordTaskChange(ctx, t.id, beforeRow);
        log.push({ title, from: t.status, to: status, assignee: assignee !== t.assignee_id ? assignee : null });
        for (const [key, unlink] of [['link_items', false], ['unlink_items', true]] as const) {
          const ids: string[] = Array.isArray(u[key]) ? u[key] : [];
          if (!ids.length) continue;
          const res = linkItems(ctx.teamId, t.id, ids.map((itemId) => ({ boardId: ctx.boardId, itemId })), ctx.userId, unlink);
          linked += unlink ? -res.changed : res.changed;
          notes.push(...res.notes.map((n) => `“${title}”: ${n}`));
        }
      }
    });
    notifyTeam(ctx.teamId, 'tasks');
    const done = log.filter((l) => l.from !== l.to && l.to === 'done');
    const path = `/t/${ctx.teamId}/tasks`;
    if (log.length === 1) {
      const l = log[0];
      const who = l.assignee ? get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', l.assignee)?.display_name : null;
      const i18n = l.from !== l.to
        ? l.to === 'done'
          ? t18('server-content:activity.taskDone', { title: l.title })
          : t18('server-content:activity.taskMoved', { title: l.title, status: t18(`server-content:activity.status.${l.to}`) })
        : who ? t18('server-content:activity.taskAssigned', { title: l.title, name: who }) : t18('server-content:activity.tasksUpdated', { count: 1 });
      logActivity({ teamId: ctx.teamId, category: 'tasks', kind: l.to === 'done' && l.from !== l.to ? 'task.done' : 'task.updated', actor: actorOf(ctx), lang: ctx.lang, i18n, path, color: l.to === 'done' && l.from !== l.to ? COLORS.ok : undefined });
    } else {
      logActivity({
        teamId: ctx.teamId, category: 'tasks', kind: 'task.updated', actor: actorOf(ctx), lang: ctx.lang,
        i18n: done.length
          ? t18('server-content:activity.tasksUpdatedDone', { count: log.length, done: done.length })
          : t18('server-content:activity.tasksUpdated', { count: log.length }),
        path,
        color: done.length ? COLORS.ok : undefined,
      });
    }
    return {
      content: JSON.stringify({ updated: log.length, linked_items_change: linked || undefined, notes: notes.length ? notes : undefined }),
      summary: tr(ctx.lang, 'api:summary.tasksChanged', { count: log.length }),
    };
  },
};

const listTimeline: ToolDef = {
  name: 'list_timeline',
  description:
    'The team\'s timeline and calendar: events (milestones like “Game release” or “Company founded”, appointments with a period), tasks with a due date and sprints – ' +
    'optionally only within a period (`from`/`to`). Each milestone states how many tasks are due by then and how many of them are still open. ' +
    'Use it to plan dates, check deadlines or say what has to be done by a date. update_tasks sets task due dates (due_date), save_events creates events.',
  input_schema: TIMELINE_INPUT,
  run(input, ctx) {
    const from = input.from ? String(input.from) : null;
    const to = input.to ? String(input.to) : null;
    if (from && !isDay(from)) oops(`“${from}” is not a valid date (YYYY-MM-DD).`);
    if (to && !isDay(to)) oops(`“${to}” is not a valid date (YYYY-MM-DD).`);
    const { people, sprints } = lookups(ctx.teamId);
    const allTasks = all<any>('SELECT id, title, status, due_date, assignee_id, sprint_id FROM tasks WHERE team_id = ?', ctx.teamId);
    const dated = allTasks.filter((t) => t.due_date && (!from || t.due_date >= from) && (!to || t.due_date <= to)).sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
    const events = listEvents(ctx.teamId, from, to).map((e) => {
      const before = allTasks.filter((t) => t.due_date && t.due_date <= e.date);
      return {
        id: e.id, title: e.title, kind: e.kind, date: e.date, end_date: e.endDate ?? undefined, color: e.color, description: e.description || undefined,
        ...(e.kind === 'milestone' ? { tasks_due_by_then: before.length, open_by_then: before.filter((t) => t.status !== 'done').length } : {}),
      };
    });
    const sp = all<any>('SELECT id, name, status, start_date, end_date FROM sprints WHERE team_id = ? ORDER BY created_at', ctx.teamId)
      .filter((s) => (s.start_date || s.end_date) && (!from || (s.end_date ?? s.start_date) >= from) && (!to || (s.start_date ?? s.end_date) <= to))
      .map((s) => ({ id: s.id, name: s.name, status: s.status, start_date: s.start_date ?? undefined, end_date: s.end_date ?? undefined }));
    const result = {
      range: { from: from ?? undefined, to: to ?? undefined },
      events,
      tasks: dated.slice(0, 300).map((t) => ({
        id: t.id, title: t.title, status: t.status, due_date: t.due_date,
        ...(t.assignee_id ? { assignee: people.get(t.assignee_id) } : {}), ...(t.sprint_id ? { sprint: sprints.get(t.sprint_id) } : {}),
        ...(t.status !== 'done' && t.due_date < new Date().toISOString().slice(0, 10) ? { overdue: true } : {}),
      })),
      sprints: sp,
      open_tasks_without_due_date: allTasks.filter((t) => !t.due_date && t.status !== 'done').length,
    };
    return { content: JSON.stringify(result), summary: tr(ctx.lang, 'api:summary.timeline', {
      events: tr(ctx.lang, 'api:summary.eventCount', { count: events.length }),
      tasks: tr(ctx.lang, 'api:summary.datedTaskCount', { count: dated.length }),
    }), data: result };
  },
};

const saveEvents: ToolDef = {
  name: 'save_events',
  description:
    'Creates or changes events on the team\'s timeline and calendar: milestones (one day, e.g. “Game release”, “Company founded”, “Product launch”) ' +
    'and appointments with a period (e.g. “Trade fair”, “Test phase”, “Vacation”). Without `id` new, with `id` (from list_timeline) changed – then only the changed fields. ' +
    'Everyone in the team sees it right away in the tasks area (calendar, timeline). For task deadlines don\'t use this, set due_date in update_tasks/create_tasks.',
  input_schema: SAVE_EVENTS_INPUT,
  run(input, ctx) {
    const list: any[] = input.events;
    if (!list.length) oops('`events` is empty.');
    if (list.length > 50) oops('At most 50 events per call.');
    // Erst alles prüfen, dann speichern – ein Fehler soll nichts halb anlegen
    const plan = list.map((e, i) => {
      const where = `events[${i}]`;
      const old = e.id ? getEvent(String(e.id)) : null;
      if (e.id && (!old || old.teamId !== ctx.teamId)) oops(`${where}: the event “${e.id}” does not exist (anymore). list_timeline returns the current IDs.`);
      const checked = checkEvent({ title: e.title, description: e.description, date: e.date, endDate: e.end_date, kind: e.kind, color: e.color }, old ?? undefined);
      if (!checked.value) oops(`${where}: ${checked.error}`);
      return { old, value: checked.value! };
    });
    const saved = plan.map(({ old, value }) => (old ? saveEvent(old.id, value) : insertEvent(ctx.teamId, value, ctx.userId)));
    notifyTeam(ctx.teamId, 'tasks');
    const created = plan.filter((p) => !p.old).length;
    const names = eventNames(saved, 3);
    logActivity({
      teamId: ctx.teamId, category: 'tasks', kind: created ? 'event.created' : 'event.moved', actor: actorOf(ctx), lang: ctx.lang,
      i18n: t18(created === saved.length ? 'server-content:activity.eventsAdded' : 'server-content:activity.eventsChanged', { names }),
      path: `/t/${ctx.teamId}/tasks`,
    });
    const result = { saved: saved.map((e) => ({ id: e.id, title: e.title, kind: e.kind, date: e.date, end_date: e.endDate ?? undefined, color: e.color })) };
    return { content: JSON.stringify(result), summary: tr(ctx.lang, 'api:summary.eventsSaved', { count: saved.length }), data: result };
  },
};

const deleteEvents: ToolDef = {
  name: 'delete_events',
  description: 'Deletes events from the timeline (IDs from list_timeline). Tasks stay untouched. Only delete what you were explicitly asked to. At most 50 per call.',
  apiOnly: true,
  input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, description: 'IDs of the events.' } }, required: ['ids'], additionalProperties: false },
  run(input, ctx) {
    const ids: string[] = [...new Set<string>(input.ids)];
    if (!ids.length) oops('`ids` is empty.');
    if (ids.length > 50) oops('At most 50 events per call.');
    const found = ids.map((id) => getEvent(id)).filter((e) => e && e.teamId === ctx.teamId);
    const missing = ids.filter((id) => !found.some((e) => e!.id === id));
    if (missing.length) oops(`These events do not exist (anymore): ${missing.join(', ')}.`);
    for (const e of found) run('DELETE FROM events WHERE id = ?', e!.id);
    notifyTeam(ctx.teamId, 'tasks');
    logActivity({
      teamId: ctx.teamId, category: 'tasks', kind: 'event.deleted', actor: actorOf(ctx), color: COLORS.danger, lang: ctx.lang,
      i18n: t18('server-content:activity.eventsDeleted', { names: eventNames(found.map((e) => e!), 4) }),
      path: `/t/${ctx.teamId}/tasks`,
    });
    // Was gelöscht wurde, steht vollständig in der Antwort – so lässt es sich bei Bedarf mit save_events wieder anlegen
    const result = { deleted: found.map((e) => ({ id: e!.id, title: e!.title, kind: e!.kind, date: e!.date, end_date: e!.endDate ?? undefined, color: e!.color, description: e!.description || undefined })) };
    return { content: JSON.stringify(result), summary: tr(ctx.lang, 'api:summary.eventsDeleted', { count: found.length }), data: result };
  },
};

const saveSprint: ToolDef = {
  name: 'save_sprint',
  description:
    'Creates a sprint (without `id`) or changes an existing one (with `id` from get_overview): name, goal, period and status (planned, active, done). ' +
    'Use it when a new sprint should be planned, started or completed. Afterwards you assign tasks to the sprint with update_tasks or create_tasks.',
  input_schema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Leave out to create a new sprint.' },
      name: { type: 'string', description: 'Sprint name (max 80 chars; required on create).' },
      goal: { type: 'string', description: 'Sprint goal in one or two sentences.' },
      start_date: { type: 'string', description: 'YYYY-MM-DD' },
      end_date: { type: 'string', description: 'YYYY-MM-DD' },
      status: { type: 'string', enum: [...SPRINT_STATUSES], description: 'Sprint status: planned (default), active or done.' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    const path = `/t/${ctx.teamId}/tasks`;
    for (const k of ['start_date', 'end_date'] as const) {
      if (input[k] && !optDate(input[k])) oops(`\`${k}\` must have the form YYYY-MM-DD.`);
    }
    if (!input.id) {
      const name = String(input.name ?? '').trim().slice(0, 80);
      if (!name) oops('A new sprint needs a `name`.');
      const id = nanoid(12);
      run(
        'INSERT INTO sprints (id, team_id, name, goal, start_date, end_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, ctx.teamId, name, String(input.goal ?? '').trim().slice(0, 500), optDate(input.start_date), optDate(input.end_date), input.status ?? 'planned', Date.now(),
      );
      onSprintStatus(ctx.teamId, id, null, input.status ?? 'planned');
      notifyTeam(ctx.teamId, 'tasks');
      logActivity({ teamId: ctx.teamId, category: 'sprints', kind: 'sprint.created', actor: actorOf(ctx), lang: ctx.lang, i18n: t18('server-content:activity.sprintCreated', { name }), path });
      return { content: JSON.stringify({ created: { id, name, status: input.status ?? 'planned' } }), summary: tr(ctx.lang, 'api:summary.sprintCreated', { name: clip(name, 40) }), data: { id } };
    }
    const s = get<any>('SELECT * FROM sprints WHERE id = ? AND team_id = ?', String(input.id), ctx.teamId);
    if (!s) oops(`The sprint “${input.id}” does not exist. get_overview lists the sprints.`);
    const has = (k: string) => input[k] !== undefined;
    const name: string = has('name') ? String(input.name).trim().slice(0, 80) || s.name : s.name;
    const status: string = input.status ?? s.status;
    run(
      'UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ?, status = ? WHERE id = ?',
      name, has('goal') ? String(input.goal).trim().slice(0, 500) : s.goal,
      has('start_date') ? optDate(input.start_date) : s.start_date, has('end_date') ? optDate(input.end_date) : s.end_date, status, s.id,
    );
    onSprintStatus(ctx.teamId, s.id, s.status, status);
    notifyTeam(ctx.teamId, 'tasks');
    if (status !== s.status && status !== 'planned') {
      logActivity({
        teamId: ctx.teamId, category: 'sprints', kind: `sprint.${status}`, actor: actorOf(ctx), lang: ctx.lang,
        i18n: t18(status === 'active' ? 'server-content:activity.sprintStarted' : 'server-content:activity.sprintCompleted', { name }), path, color: status === 'active' ? COLORS.accent : COLORS.ok,
      });
    }
    return { content: JSON.stringify({ updated: { id: s.id, name, status } }), summary: tr(ctx.lang, 'api:summary.sprintChanged', { name: clip(name, 40) }), data: { id: s.id } };
  },
};

// ───────────────────────── „Hier arbeite ich gerade“ ─────────────────────────

const markWorking: ToolDef = {
  name: 'mark_working',
  description:
    'Puts a visible “I\'m working on this” mark on a board, an item (usually a frame) or a task – so that people and other AIs know you are on it. ' +
    'It shows up on the board, on the task and in the briefing and disappears by itself after `minutes` (default 120, 10 to 480). ' +
    'Set it before you work on something for a longer time or restructure a lot; calling it again extends your own mark on the same target. When you are done, end it with end_working. ' +
    'Target: `board_id` (whole board), plus `item_id` (an item in it) or `task_id` (a task).',
  input_schema: {
    type: 'object',
    properties: {
      board_id: { type: 'string', description: 'Board you are working on (in the chat: without it, the current one).' },
      item_id: { type: 'string', description: 'Item or frame on this board that you are working on.' },
      task_id: { type: 'string', description: 'Task you are working on.' },
      note: { type: 'string', description: 'What you are working on, one short sentence (at most 200 characters), e.g. “reworking the login flow”.' },
      minutes: { type: 'integer', description: 'How long the mark lasts (10 to 480, default 120).' },
    },
    required: ['note'],
    additionalProperties: false,
  },
  run(input, ctx) {
    const boardId = input.board_id ? boardOf(ctx, input.board_id, { notebooks: true }).id : input.task_id && !input.item_id ? null : ctx.boardId || null;
    let mark: ReturnType<typeof setMark>;
    try {
      mark = setMark(ctx.teamId, { userId: ctx.userId, actor: ctx.actor, ai: true }, { boardId, itemId: input.item_id, taskId: input.task_id }, input.note, input.minutes);
    } catch (err) {
      oops((err as Error).message);
    }
    return { content: `Marked (id ${mark!.id}): ${markLine(mark!)}. End it with end_working when you are done.`, summary: tr(ctx.lang, 'api:summary.markSet'), data: { mark: mark! } };
  },
};

const endWorking: ToolDef = {
  name: 'end_working',
  description: 'Ends your “I\'m working on this” mark – a specific one (`mark_id`) or, without it, all of yours. Call it as soon as you are done.',
  input_schema: {
    type: 'object',
    properties: { mark_id: { type: 'string', description: 'ID of the mark (from mark_working); without it, all of your own.' } },
    additionalProperties: false,
  },
  run(input, ctx) {
    const n = endMarks(ctx.teamId, { userId: ctx.userId, actor: ctx.actor }, input.mark_id);
    return {
      content: n ? `Ended ${n} ${n === 1 ? 'mark' : 'marks'}.` : 'You had no matching mark.',
      summary: n ? tr(ctx.lang, 'api:summary.markEnded') : tr(ctx.lang, 'api:summary.noMark'),
      data: { ended: n },
    };
  },
};

const getActivity: ToolDef = {
  name: 'get_activity',
  description:
    'The team\'s activity log: who recently created, edited, completed, commented on or deleted what – on the boards and in the tasks. ' +
    'Call it for questions like “What has happened since yesterday?”, “What did Mia do last?” or for a weekly review.',
  input_schema: {
    type: 'object',
    properties: {
      hours: { type: 'number', description: 'Only entries from the last this many hours.' },
      category: { type: 'string', enum: ['tasks', 'sprints', 'comments', 'boards', 'items', 'members'], description: 'Filter by activity category.' },
      limit: { type: 'integer', description: 'At most this many, newest first (default 60, maximum 200).' },
    },
    additionalProperties: false,
  },
  run(input, ctx) {
    const want = Math.min(200, Math.max(1, input.limit ?? 60));
    // Einträge, die ein für KIs gesperrtes Repo nennen, fallen weg – darum etwas mehr holen
    const keep = aiActivityFilter(ctx.teamId);
    const rows = activityRows(ctx.teamId, {
      limit: Math.min(200, want + 40),
      since: typeof input.hours === 'number' && input.hours > 0 ? Date.now() - input.hours * 3600_000 : undefined,
      category: input.category,
    }).filter(keep).slice(0, want);
    // Zeit in UTC, unabhängig von Sprache und Zeitzone des Servers
    const stamp = (ts: number) => `${new Date(ts).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    return {
      content: rows.length ? rows.map((a) => `${stamp(a.createdAt)} · ${a.actor} ${activityTextOf('en', a.text, a.meta)}`).join('\n') : 'No entries in this period.',
      summary: tr(ctx.lang, 'api:summary.activityRead', { count: rows.length }),
    };
  },
};

// ───────────────────────── Verzeichnis & Ausführung ─────────────────────────

// Feste, alphabetische Reihenfolge: Die Werkzeugliste ist Teil dessen, was Anthropic zwischenspeichert –
// jede Änderung an Reihenfolge oder Text macht den Zwischenspeicher für laufende Unterhaltungen ungültig.
const TOOLS: ToolDef[] = [
  arrangeItems, createDiagram, createErModel, createItems, createTasks, endWorking, getCodeMap, listCode, listRepos, listTimeline, lookupFile, markWorking, readCode, saveEvents, getActivity, getBriefing, getItem, getKnowledgeGraph, getOverview, getStats, getStructureTool, groupItems, listTasks, moveItems, readBoard, saveSprint,
  searchItemsTool, tidyBoard, updateItems, updateRepo, updateTasks, viewImage, createReportTool, getReportTool, listReportsTool, updateReportTool,
  createPagesTool, listPagesTool, readPageTool, searchPagesTool, updatePageTool,
].sort((a, b) => a.name.localeCompare(b.name));
/** Lesende Werkzeuge (und die Markierung selbst) bekommen keinen Hinweis auf Markierungen anderer. Berichte und Repo-Beschreibungen schreiben nicht auf Boards. */
const NO_MARK_NOTICE = new Set([
  'get_briefing', 'search_items', 'get_overview', 'read_board', 'get_item', 'get_structure', 'view_image', 'list_tasks', 'list_timeline', 'get_activity',
  'mark_working', 'end_working', 'lookup_file', 'get_project_map', 'get_stats', 'list_code', 'read_code', 'get_code_map', 'list_repos', 'update_repo', 'export_tasks', 'get_knowledge_graph',
  'list_reports', 'get_report', 'create_report', 'update_report',
  'list_pages', 'read_page', 'search_pages',
]);
/** Zusätzlich über die API erreichbar – Claude im Chat bekommt diese Werkzeuge nicht (er soll nichts löschen können). */
const API_TOOLS: ToolDef[] = [deleteEvents, deleteItems, deletePagesTool, deleteReportsTool, exportTasks, getProjectMap, restorePageTool, updateConnections];
const BY_NAME = new Map([...TOOLS, ...API_TOOLS].map((t) => [t.name, t]));

/** Werkzeug-Beschreibungen für die API. */
export const TOOL_DEFS = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  input_schema: t.input_schema as { type: 'object'; [key: string]: unknown },
  // Eingaben fließen, während Claude sie schreibt – dafür prüfen wir sie selbst (checkInput), bevor etwas ausgeführt wird
  eager_input_streaming: true,
}));

/** Anzeige im Chat, solange das Werkzeug läuft – in der Sprache der Person (api:tools.*). */
export const toolLabel = (name: string, lang?: string | null) =>
  (BY_NAME.has(name) ? tr(lang, `api:tools.${name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())}`) : name);

/** Beschreibung und Eingabe-Schema eines Werkzeugs – für andere Zugänge als den Chat (MCP). */
export function toolSpec(name: string): { description: string; input_schema: Record<string, any> } {
  const tool = BY_NAME.get(name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  return { description: tool.description, input_schema: tool.input_schema };
}

/** Führt ein Werkzeug aus. Fehler kommen als Ergebnis zurück, damit Claude darauf reagieren kann. */
export async function runTool(name: string, input: unknown, ctx: ToolCtx): Promise<ToolOut> {
  const tool = BY_NAME.get(name);
  if (!tool || (tool.apiOnly && ctx.via !== 'api')) return { content: `The tool “${name}” does not exist.`, summary: tr(ctx.lang, 'api:summary.unknownTool'), error: true };
  const invalid = checkInput(tool.input_schema, input, 'input', 'en');
  if (invalid) {
    // Unvollständig oder kaputt angekommene Eingabe: nicht ausführen, sondern zurückgeben, damit Claude sie neu schreibt
    return { content: JSON.stringify({ INVALID_JSON: JSON.stringify(input ?? null), problem: invalid }), summary: tr(ctx.lang, 'api:summary.inputIncomplete'), error: true };
  }
  try {
    const out = await tool.run(input, Object.assign(ctx, { tool: name, batch: nanoid(10) }));
    // Wer in einem Bereich schreibt, in dem gerade jemand anderes markiert hat, bekommt einen Hinweis (kein Verbot)
    if (!out.error && !NO_MARK_NOTICE.has(name) && typeof out.content === 'string') {
      const notice = marksNotice(ctx.teamId, out.boardId ?? ctx.boardId, { userId: ctx.userId, actor: ctx.actor });
      if (notice) out.content += `\n\n${notice}`;
    }
    return out;
  } catch (err) {
    if (err instanceof ToolError) return { content: err.message, summary: clip(err.message, 90), error: true };
    if (err instanceof ProposalNeeded) {
      // Großer Umbau: nichts ausgeführt, als Vorschlag gespeichert – ein Mensch entscheidet unter „Einstellungen → Aktivität → KI-Änderungen“
      const proposal = saveProposal(ctx, err);
      const text = `Nothing changed – this is a bigger restructuring: ${err.reasons.join('; ')}. ` +
        `Saved as proposal ${proposal.id} (“${err.summary}”). A human accepts or rejects it in the app under “Settings → Activity → AI changes”; ` +
        'tell your human and don\'t work around it. You may change and delete what you created yourself directly.';
      return { content: text, summary: tr(ctx.lang, 'api:summary.savedAsProposal'), data: { proposal, message: text }, boardId: err.boardId };
    }
    console.error(`[claude] tool ${name} crashed:`, err);
    return { content: 'Internal error while running this tool. Please don\'t retry – let the person know instead.', summary: tr(ctx.lang, 'api:summary.internalError'), error: true, fatal: true };
  }
}
