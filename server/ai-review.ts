// Regeln für KI-Änderungen.
// - Protokoll: Jede Änderung einer KI (oder eines Bots mit Team-Schlüssel) an Board-Elementen und Aufgaben wird mit dem
//   Stand vorher und nachher festgehalten. Daraus entstehen die Tagesübersicht „Das haben die KIs heute geändert“ und das
//   Rückgängigmachen.
// - Vorschläge: Große Umbauten führt der Server nicht aus, sondern speichert sie als Vorschlag, den ein Mensch annimmt oder
//   ablehnt. Groß ist (so vom Team entschieden): Bausteine (Elemente mit Art) oder von Menschen geprüfte Elemente löschen,
//   die Art fremder Elemente ändern, Verbindungen zwischen Bausteinen umhängen oder löschen, mehr als 20 fremde Elemente
//   auf einmal ändern. Was eine KI selbst angelegt hat, darf sie frei ändern und löschen.
// - Übernehmen setzt den Prüfvermerk. Rückgängig überspringt alles, was ein Mensch danach selbst geändert hat, und legt
//   Gelöschtes in den Papierkorb – es geht keine Arbeit verloren. Alle im Team dürfen übernehmen, zurücknehmen, annehmen.
import { nanoid } from 'nanoid';
import { all, get, run } from './db.ts';
import { api, auth, fail, me, param, requireMember } from './routes.ts';
import { COLORS, decodeText, encodeText, logActivity, renderText, t18, typeCount } from './activity.ts';
import type { I18nList, I18nParam, I18nText } from './activity.ts';
import { i18nServer, tr } from './i18n.ts';
import { notifyTeam, userOps } from './ws.ts';
import { moveToTrash } from './trash.ts';
import { syncCounters } from './extra.ts';
import { trackStatus } from './task-history.ts';
import { commitOps, itemsOf, nameOf, originsOf } from './ai-tools.ts';
import type { ToolCtx } from './ai-tools.ts';
import { sameWho } from './work-marks.ts';
import { getStructure } from './structure.ts';
import { findKind } from '../shared/structure.ts';
import { connectorOps, routedIds, touchedIds } from '../shared/geometry.ts';
import type { AiChange, AiChangeBatch, AiProposal, Item, Op } from '../shared/types.ts';

/**
 * Wer eine KI-Änderung macht: Team, Person dahinter (oder null bei Team-Schlüsseln), Name, Werkzeug, Aufruf und die Sprache
 * der Person (für den Satz im Aktivitäts-Protokoll).
 */
export interface Who { teamId: string; userId: string | null; actor: string; tool?: string; batch?: string; lang?: string | null }

const FOREIGN_LIMIT = 20;
const idOf = (op: Op) => (op.op === 'put' ? op.item.id : op.id);

// ───────── Was gehört der KI selbst? ─────────

/** Elemente, die diese KI (bzw. KIs derselben Person) selbst angelegt hat – laut Protokoll oder Herkunftsvermerk. */
function ownItems(who: Who, items: Record<string, Item>, ids: string[]): Set<string> {
  const own = new Set<string>();
  if (!ids.length) return own;
  const marks = ids.map(() => '?').join(',');
  for (const r of all<{ target_id: string; actor: string; user_id: string | null }>(
    `SELECT target_id, actor, user_id FROM ai_changes WHERE kind = 'item' AND before IS NULL AND target_id IN (${marks})`, ...ids,
  )) if (sameWho({ userId: r.user_id, actor: r.actor }, who)) own.add(r.target_id);
  // Ältere Elemente ohne Protokoll: von der KI dieser Person angelegt (Herkunftsvermerk und Ersteller)
  if (who.userId) for (const id of ids) if (items[id]?.data.via && items[id]?.by === who.userId) own.add(id);
  return own;
}

const verifiedByHuman = (it: Item) => typeof it.data.verified?.at === 'number';

// ───────── Ist das ein großer Umbau? ─────────

/** Text aus server-content:review.* als übersetzbarer Wert */
const rv = (key: string, params?: Record<string, I18nParam>) => t18(`server-content:review.${key}`, params);

/**
 * Gründe, warum diese Änderungen als Vorschlag kommen müssen (leer = darf direkt) – als übersetzbare Werte, damit die
 * App sie in der Sprache dessen zeigt, der den Vorschlag liest.
 */
export function bigReasonsI18n(who: Who, boardId: string, items: Record<string, Item>, ops: Op[]): I18nText[] {
  const own = ownItems(who, items, ops.map(idOf));
  const info = getStructure(who.teamId);
  const st = info.structure;
  // Namen der Arten legt das Team selbst fest; ohne eigene Struktur gilt die Vorlage – deren Namen bleiben übersetzbar.
  // „keine“ ist ein fester Text.
  const kindName = (role: unknown): I18nParam => {
    const kind = findKind(st, role);
    if (!kind) return role ? String(role) : rv('noKind');
    if (!info.custom) {
      const key = ['name', 'nameGame', 'nameProject'].map((s) => `structure:kinds.${kind.id}.${s}`)
        .find((k) => i18nServer.exists(k, { lng: 'en' }) && tr('en', k) === kind.name);
      if (key) return t18(key);
    }
    return kind.name;
  };
  const block = (id: unknown) => (typeof id === 'string' && items[id]?.data.role ? items[id] : undefined);
  const reasons: I18nText[] = [];
  const foreign = new Set<string>();
  for (const op of ops) {
    const id = idOf(op);
    const it = items[id];
    if (!it || own.has(id)) continue;
    if (op.op === 'del') {
      if (it.type === 'line') {
        const a = block(it.data.from);
        const b = block(it.data.to);
        if (a && b) reasons.push(rv('reason.deleteConnection', { from: nameOf(a), to: nameOf(b) }));
      } else if (it.data.role) reasons.push(rv('reason.deleteBlock', { kind: kindName(it.data.role), name: nameOf(it) }));
      else if (verifiedByHuman(it)) reasons.push(rv('reason.deleteVerified', { name: nameOf(it) }));
      continue;
    }
    const data = op.op === 'patch' ? op.patch.data : op.item.data;
    if (it.type !== 'line') foreign.add(id);
    if (data && 'role' in data && (data.role ?? null) !== (it.data.role ?? null)) {
      reasons.push(rv('reason.changeKind', { name: nameOf(it), from: kindName(it.data.role), to: kindName(data.role) }));
    }
    if (it.type === 'line' && data && ((('from' in data) && data.from !== it.data.from) || (('to' in data) && data.to !== it.data.to))) {
      const a = block(it.data.from);
      const b = block(it.data.to);
      if (a && b) reasons.push(rv('reason.reconnect', { from: nameOf(a), to: nameOf(b) }));
    }
  }
  if (foreign.size > FOREIGN_LIMIT) reasons.push(rv('reason.tooMany', { n: String(foreign.size), limit: String(FOREIGN_LIMIT) }));
  const seen = new Set<string>();
  const unique = reasons.filter((r) => { const k = JSON.stringify(r); return !seen.has(k) && !!seen.add(k); });
  return unique.length > 8 ? [...unique.slice(0, 8), rv('reason.more', { n: String(unique.length - 8) })] : unique;
}

/** Die Gründe als Text – englisch, für KIs (die Antwort des Werkzeugs), oder in `lang`. */
export function bigReasons(who: Who, boardId: string, items: Record<string, Item>, ops: Op[], lang = 'en'): string[] {
  return bigReasonsI18n(who, boardId, items, ops).map((r) => renderText(lang, r));
}

/** Kurzfassung von Änderungen in Worten: „2 Elemente löschen · 1 Verbindung löschen …“ (übersetzbar) */
function opsSummary(items: Record<string, Item>, ops: Op[]): I18nList | I18nText {
  let del = 0; let delLines = 0; let change = 0; let add = 0;
  for (const op of ops) {
    const it = items[idOf(op)];
    if (op.op === 'del') { if (it?.type === 'line') delLines++; else del++; } else if (op.op === 'put' && !it) add++; else change++;
  }
  const op = (key: string, word: string, n: number) => t18(`server-content:activity.ops.${key}`, { items: typeCount(word, n) });
  const parts: I18nText[] = [];
  if (add) parts.push(op('add', 'item', add));
  if (change) parts.push(op('change', 'item', change));
  if (del) parts.push(op('delete', 'item', del));
  if (delLines) parts.push(op('delete', 'connection', delLines));
  return parts.length ? { list: parts, join: 'dot' } : t18('server-content:activity.ops.none');
}

/**
 * Wird geworfen, wenn eine KI einen großen Umbau versucht – der Aufruf wird dann zum Vorschlag (siehe runTool).
 * `reasons` und `summary` sind englisch (für die Antwort an die KI); gespeichert werden die übersetzbaren Fassungen.
 */
export class ProposalNeeded extends Error {
  boardId: string;
  ops: Op[];
  reasons: string[];
  summary: string;
  reasonsI18n: I18nText[];
  summaryI18n: I18nList | I18nText;
  constructor(boardId: string, ops: Op[], reasons: I18nText[], summary: I18nList | I18nText) {
    super('Big restructuring – saved as a proposal');
    this.boardId = boardId;
    this.ops = ops;
    this.reasonsI18n = reasons;
    this.summaryI18n = summary;
    this.reasons = reasons.map((r) => renderText('en', r));
    this.summary = renderText('en', summary);
  }
}

/** Prüft KI-Änderungen vor dem Ausführen. Wirft ProposalNeeded bei großen Umbauten (außer bei angenommenen Vorschlägen). */
export function guardOps(ctx: ToolCtx, boardId: string, items: Record<string, Item>, ops: Op[]) {
  if (ctx.approvedBy) return;
  const reasons = bigReasonsI18n(ctx, boardId, items, ops);
  if (reasons.length) throw new ProposalNeeded(boardId, ops, reasons, opsSummary(items, ops));
}

/** Speichert einen Vorschlag und meldet ihn allen im Team. */
export function saveProposal(who: Who, p: ProposalNeeded): AiProposal {
  const id = nanoid(12);
  const now = Date.now();
  run(
    'INSERT INTO ai_proposals (id, team_id, board_id, actor, user_id, tool, summary, reasons, ops, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, who.teamId, p.boardId, who.actor, who.userId, who.tool ?? null, encodeText(p.summaryI18n), JSON.stringify(p.reasonsI18n.map(encodeText)), JSON.stringify(p.ops), now,
  );
  logActivity({
    teamId: who.teamId, category: 'items', kind: 'ai.proposal', boardId: p.boardId, userId: who.userId, actor: who.actor,
    i18n: t18('server-content:activity.aiProposal', { summary: p.summaryI18n }), lang: who.lang, path: `/t/${who.teamId}/activity/ki`, color: COLORS.info,
  });
  notifyTeam(who.teamId, 'ai');
  return proposalOut(get<any>('SELECT * FROM ai_proposals WHERE id = ?', id), who.lang);
}

/** Antwort der API, wenn ein Werkzeug-Aufruf zum Vorschlag wurde (HTTP 202). */
export class ProposalResponse extends Error {
  proposal: AiProposal;
  constructor(proposal: AiProposal, text: string) {
    super(text);
    this.proposal = proposal;
  }
}

// ───────── Protokoll ─────────

/** Hält fest, was eine KI an Elementen geändert hat (nur die eigentlichen Änderungen, nicht mitwandernde Pfeile). */
export function recordItemChanges(who: Who & { approvedBy?: string }, boardId: string, ops: Op[], before: Map<string, Item | null>, after: Record<string, Item>) {
  const now = Date.now();
  const batch = who.batch ?? nanoid(10);
  for (const id of new Set(ops.map(idOf))) {
    const b = before.get(id) ?? null;
    const a = after[id] ?? null;
    if (!b && !a) continue;
    if (b && a && JSON.stringify(b) === JSON.stringify(a)) continue;
    run(
      `INSERT INTO ai_changes (team_id, batch, kind, board_id, target_id, before, after, actor, user_id, tool, status, reviewed_by, reviewed_at, created_at)
       VALUES (?, ?, 'item', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      who.teamId, batch, boardId, id, b ? JSON.stringify(b) : null, a ? JSON.stringify(a) : null, who.actor, who.userId, who.tool ?? null,
      who.approvedBy ? 'accepted' : 'open', who.approvedBy ?? null, who.approvedBy ? now : null, now,
    );
  }
  notifyTeam(who.teamId, 'ai');
}

/** Hält fest, was eine KI an einer Aufgabe geändert hat (before = Zeile vorher, null = neu angelegt). */
export function recordTaskChange(who: Who, taskId: string, before: Record<string, unknown> | null) {
  const after = get<Record<string, unknown>>('SELECT * FROM tasks WHERE id = ?', taskId) ?? null;
  if (!after && !before) return;
  if (before && after && JSON.stringify(before) === JSON.stringify(after)) return;
  run(
    `INSERT INTO ai_changes (team_id, batch, kind, board_id, target_id, before, after, actor, user_id, tool, created_at)
     VALUES (?, ?, 'task', NULL, ?, ?, ?, ?, ?, ?, ?)`,
    who.teamId, who.batch ?? nanoid(10), taskId, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
    who.actor, who.userId, who.tool ?? null, Date.now(),
  );
  notifyTeam(who.teamId, 'ai');
}

// ───────── Lesen ─────────

interface Row {
  id: number; batch: string; kind: 'item' | 'task'; board_id: string | null; target_id: string; before: string | null; after: string | null;
  actor: string; user_id: string | null; tool: string | null; status: 'open' | 'accepted' | 'reverted'; created_at: number;
}

/** Welches Wort (activity.count.*) die Tagesübersicht für eine Art nimmt – Pfeile heißen hier „Verbindung“, Unbekanntes „Element“. */
const REVIEW_WORDS = new Set(['note', 'text', 'shape', 'frame', 'checklist', 'image', 'file', 'link', 'entity', 'task']);
const wordOf = (type: string) => (type === 'line' ? 'connection' : REVIEW_WORDS.has(type) ? type : 'item');

function changeOf(r: Row): AiChange {
  const b = r.before ? JSON.parse(r.before) : null;
  const a = r.after ? JSON.parse(r.after) : null;
  const cur = a ?? b;
  const type = r.kind === 'task' ? 'task' : String(cur?.type ?? 'item');
  const name = r.kind === 'task' ? String(cur?.title ?? r.target_id) : cur ? nameOf(cur as Item) : r.target_id;
  return { id: r.id, kind: r.kind, targetId: r.target_id, op: !b ? 'created' : !a ? 'deleted' : 'changed', type, name, status: r.status };
}

function batchSummary(changes: AiChange[], lang?: string | null): string {
  const count = new Map<string, number>();
  for (const c of changes) {
    const key = `${c.op}|${c.op === 'changed' && c.kind === 'item' ? 'item' : c.type}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return renderText(lang, {
    join: 'dot',
    list: [...count].map(([key, n]) => {
      const [op, type] = key.split('|') as ['created' | 'changed' | 'deleted', string];
      return rv(`verb.${op}`, { items: typeCount(wordOf(type), n) });
    }),
  });
}

/** Die Tagesübersicht: alle KI-Änderungen seit `since`, je Werkzeug-Aufruf gebündelt, neueste zuerst. Texte in `lang`. */
export function reviewBatches(teamId: string, since: number, lang?: string | null): AiChangeBatch[] {
  const rows = all<Row>('SELECT * FROM ai_changes WHERE team_id = ? AND created_at >= ? ORDER BY created_at DESC, id DESC LIMIT 2000', teamId, since);
  const boards = new Map(all<{ id: string; name: string }>('SELECT id, name FROM boards WHERE team_id = ?', teamId).map((b) => [b.id, b.name]));
  const byBatch = new Map<string, Row[]>();
  for (const r of rows) {
    if (!byBatch.has(r.batch)) byBatch.set(r.batch, []);
    byBatch.get(r.batch)!.push(r);
  }
  return [...byBatch.values()].map((list) => {
    const first = list[0];
    const changes = list.map(changeOf);
    const states = new Set(changes.map((c) => c.status));
    const boardId = list.find((r) => r.board_id)?.board_id ?? null;
    return {
      batch: first.batch, actor: first.actor, userId: first.user_id, tool: first.tool, at: first.created_at,
      boardId, boardName: boardId ? boards.get(boardId) ?? null : null,
      summary: batchSummary(changes, lang), status: states.size === 1 ? [...states][0] : 'mixed', changes,
    };
  });
}

/** Gespeicherte Zusammenfassung als Wert für einen übersetzbaren Satz: der Wert selbst oder (ältere Zeilen) der fertige Text */
const storedParam = (stored: string): I18nParam => {
  if (stored.startsWith('{"key":') || stored.startsWith('{"list":')) {
    try { return JSON.parse(stored) as I18nParam; } catch { /* doch ein fertiger Text */ }
  }
  return stored;
};

/** Ein Vorschlag, wie App und API ihn bekommen – Zusammenfassung und Gründe in `lang` (ohne Angabe Englisch, etwa für KIs). */
function proposalOut(r: any, lang?: string | null): AiProposal {
  const board = get<{ name: string }>('SELECT name FROM boards WHERE id = ?', r.board_id);
  const reviewer = r.reviewed_by ? get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', r.reviewed_by) : undefined;
  return {
    id: r.id, boardId: r.board_id, boardName: board?.name ?? null, actor: r.actor, tool: r.tool, summary: decodeText(lang, r.summary) ?? '',
    reasons: (JSON.parse(r.reasons) as string[]).map((x) => decodeText(lang, x) ?? ''), status: r.status, reviewedBy: reviewer?.display_name ?? null, createdAt: r.created_at,
  };
}

/** Offene Vorschläge und die der letzten Tage. */
export function proposals(teamId: string, since: number, lang?: string | null): AiProposal[] {
  return all<any>("SELECT * FROM ai_proposals WHERE team_id = ? AND (status = 'open' OR created_at >= ?) ORDER BY status = 'open' DESC, created_at DESC LIMIT 100", teamId, since)
    .map((r) => proposalOut(r, lang));
}

// ───────── Übernehmen und Rückgängig ─────────

interface Reviewer { id: string; name: string }

/** Übernehmen: Prüfvermerk an den noch vorhandenen Elementen setzen, Einträge abhaken. */
export function acceptChanges(teamId: string, user: Reviewer, rows: Row[]): number {
  const now = Date.now();
  const open = rows.filter((r) => r.status === 'open');
  const byBoard = new Map<string, Set<string>>();
  for (const r of open) {
    if (r.kind !== 'item' || !r.board_id || !r.after) continue;
    if (!byBoard.has(r.board_id)) byBoard.set(r.board_id, new Set());
    byBoard.get(r.board_id)!.add(r.target_id);
  }
  for (const [boardId, ids] of byBoard) {
    const items = itemsOf(boardId);
    const ops: Op[] = [...ids].filter((id) => items[id]).map((id) => ({ op: 'patch', id, patch: { data: { verified: { by: user.id, name: user.name, at: now } } } }));
    if (ops.length) userOps(boardId, ops, user.id);
  }
  for (const r of open) run("UPDATE ai_changes SET status = 'accepted', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, now, r.id);
  return open.length;
}

/** Wie man etwas überspringt, das jemand danach geändert hat. */
interface Skipped { name: string; reason: string }

/**
 * Rückgängig: neueste Änderung zuerst. Übersprungen wird, was ein Mensch oder eine andere KI danach geändert hat;
 * was die KI neu angelegt hatte, kommt in den Papierkorb.
 */
export function revertChanges(teamId: string, user: Reviewer, rows: Row[], lang?: string | null): { reverted: number; skipped: Skipped[] } {
  const skip = (key: string, params?: Record<string, string>) => tr(lang, `server-content:review.skip.${key}`, params);
  const now = Date.now();
  const todo = rows.filter((r) => r.status !== 'reverted').sort((a, b) => b.created_at - a.created_at || b.id - a.id);
  const skipped: Skipped[] = [];
  let reverted = 0;
  const done = (r: Row) => {
    run("UPDATE ai_changes SET status = 'reverted', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, now, r.id);
    reverted++;
  };
  /** Hat sich das Ziel nach dieser Änderung noch einmal geändert – durch eine KI-Änderung, die nicht zurückgenommen wird? */
  const laterAi = (r: Row) => get<{ actor: string }>(
    "SELECT actor FROM ai_changes WHERE target_id = ? AND status != 'reverted' AND (created_at > ? OR (created_at = ? AND id > ?)) ORDER BY created_at DESC LIMIT 1",
    r.target_id, r.created_at, r.created_at, r.id,
  );

  // Board-Elemente, je Bereich auf einmal
  const boards = new Map<string, Row[]>();
  for (const r of todo) if (r.kind === 'item' && r.board_id) {
    if (!boards.has(r.board_id)) boards.set(r.board_id, []);
    boards.get(r.board_id)!.push(r);
  }
  let touchedBoards = false;
  for (const [boardId, list] of boards) {
    const items = itemsOf(boardId);
    const origins = originsOf(boardId);
    const restored = new Set<string>();
    const ops: Op[] = [];
    const toTrash: Item[] = [];
    for (const r of list) {
      const b: Item | null = r.before ? JSON.parse(r.before) : null;
      const cur = items[r.target_id];
      const name = nameOf((cur ?? b ?? JSON.parse(r.after ?? 'null') ?? { type: 'note', data: {} }) as Item);
      if (!restored.has(r.target_id)) {
        const later = laterAi(r);
        if (later) { skipped.push({ name, reason: skip('laterBy', { name: later.actor }) }); continue; }
        const origin = origins.get(r.target_id);
        // Inhalt nach dieser Änderung von jemandem ohne Protokoll-Eintrag geändert = ein Mensch
        if (cur && origin?.at && origin.at > r.created_at + 2000) { skipped.push({ name, reason: origin.actor ? skip('laterBy', { name: origin.actor }) : skip('laterBySomeone') }); continue; }
      }
      if (!b) {
        // Angelegt: wieder weg – in den Papierkorb, nicht endgültig
        if (cur) { toTrash.push(cur); ops.push({ op: 'del', id: r.target_id }); delete items[r.target_id]; }
      } else if (cur || !r.after) {
        // Geändert oder gelöscht: alten Stand wiederherstellen
        ops.push({ op: 'put', item: b });
        items[r.target_id] = b;
      } else {
        skipped.push({ name, reason: skip('deleted') });
        continue;
      }
      restored.add(r.target_id);
      done(r);
    }
    if (!ops.length) continue;
    if (toTrash.length) moveToTrash(teamId, boardId, toTrash, tr(lang, 'server-content:review.trashUndo', { name: user.name }));
    // Pfeile an verschobenen Elementen laufen mit, wie bei jeder anderen Änderung
    const follow = connectorOps(items, touchedIds(ops), routedIds(ops));
    userOps(boardId, [...ops, ...follow], user.id);
    touchedBoards = true;
  }

  // Aufgaben
  let touchedTasks = false;
  for (const r of todo.filter((x) => x.kind === 'task')) {
    const b = r.before ? JSON.parse(r.before) : null;
    const a = r.after ? JSON.parse(r.after) : null;
    const cur = get<any>('SELECT * FROM tasks WHERE id = ?', r.target_id);
    const name = String((cur ?? a ?? b)?.title ?? r.target_id);
    if (!cur) { skipped.push({ name, reason: skip('gone') }); continue; }
    if (a && cur.updated_at !== a.updated_at) { skipped.push({ name, reason: skip('changed') }); continue; }
    if (!b) {
      const refs = all<{ board_id: string; item_id: string }>('SELECT board_id, item_id FROM task_refs WHERE task_id = ?', r.target_id);
      run('DELETE FROM tasks WHERE id = ?', r.target_id);
      for (const ref of refs) syncCounters(ref.board_id, ref.item_id);
    } else {
      run(
        `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, label = ?, due_date = ?, sprint_id = ?,
           board_id = ?, position = ?, effort = ?, started_at = ?, done_at = ?, done_guess = ?, updated_at = ? WHERE id = ?`,
        b.title, b.description, b.status, b.priority, b.assignee_id, b.label, b.due_date, b.sprint_id, b.board_id, b.position, b.effort ?? null,
        b.started_at ?? null, b.done_at ?? null, b.done_guess ?? 0, now, r.target_id,
      );
      if (b.status !== cur.status) trackStatus(teamId, r.target_id, cur.status, b.status, { userId: user.id, actor: user.name }, now);
    }
    done(r);
    touchedTasks = true;
  }
  if (touchedBoards) notifyTeam(teamId, 'boards');
  if (touchedTasks) notifyTeam(teamId, 'tasks');
  return { reverted, skipped };
}

/**
 * Vorschlag annehmen: Änderungen jetzt ausführen (im Namen der KI, angenommen von der Person) und den Prüfvermerk setzen.
 * `lang`: Sprache der Person, die annimmt (Meldungen, Papierkorb, Protokoll).
 */
export function acceptProposal(teamId: string, user: Reviewer, id: string, lang?: string | null): { applied: number; summary: string } {
  const p = get<any>('SELECT * FROM ai_proposals WHERE id = ? AND team_id = ?', id, teamId);
  if (!p) throw new Error(tr(lang, 'server-content:review.errors.notFound'));
  if (p.status !== 'open') throw new Error(tr(lang, 'server-content:review.errors.decided'));
  if (!get('SELECT 1 AS ok FROM boards WHERE id = ? AND team_id = ?', p.board_id, teamId)) throw new Error(tr(lang, 'server-content:review.errors.boardGone'));
  const items = itemsOf(p.board_id);
  // Nur, was es noch gibt: Ziele, die inzwischen gelöscht wurden, fallen heraus
  const ops = (JSON.parse(p.ops) as Op[]).filter((op) => op.op === 'put' || items[op.id]);
  const ctx: ToolCtx = {
    teamId, boardId: p.board_id, userId: p.user_id, actor: p.actor, via: 'api', images: { count: 0, bytes: 0 },
    tool: p.tool ?? undefined, batch: nanoid(10), approvedBy: user.id,
  };
  const gone = ops.filter((op) => op.op === 'del').map((op) => items[idOf(op)]).filter(Boolean);
  if (gone.length) moveToTrash(teamId, p.board_id, gone, tr(lang, 'server-content:review.trashProposal', { actor: p.actor, name: user.name }));
  if (ops.length) commitOps(ctx, p.board_id, items, ops);
  // Angenommen heißt geprüft – wie beim Übernehmen
  const now = Date.now();
  const verify: Op[] = ops.filter((op) => op.op !== 'del' && items[idOf(op)]).map((op) => ({ op: 'patch', id: idOf(op), patch: { data: { verified: { by: user.id, name: user.name, at: now } } } }));
  if (verify.length) userOps(p.board_id, verify, user.id);
  run("UPDATE ai_proposals SET status = 'accepted', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, now, id);
  logActivity({
    teamId, category: 'items', kind: 'ai.proposal.accepted', boardId: p.board_id, userId: user.id, actor: user.name,
    i18n: t18('server-content:activity.aiProposalAccepted', { actor: p.actor, summary: storedParam(p.summary) }), lang, path: `/t/${teamId}/b/${p.board_id}`, color: COLORS.ok,
  });
  notifyTeam(teamId, 'ai');
  return { applied: ops.length, summary: decodeText(lang, p.summary) ?? '' };
}

export function rejectProposal(teamId: string, user: Reviewer, id: string, lang?: string | null) {
  const p = get<any>('SELECT * FROM ai_proposals WHERE id = ? AND team_id = ?', id, teamId);
  if (!p) throw new Error(tr(lang, 'server-content:review.errors.notFound'));
  if (p.status !== 'open') throw new Error(tr(lang, 'server-content:review.errors.decided'));
  run("UPDATE ai_proposals SET status = 'rejected', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, Date.now(), id);
  logActivity({
    teamId, category: 'items', kind: 'ai.proposal.rejected', boardId: p.board_id, userId: user.id, actor: user.name,
    i18n: t18('server-content:activity.aiProposalRejected', { actor: p.actor, summary: storedParam(p.summary) }), lang, path: `/t/${teamId}/activity/ki`, color: COLORS.danger,
  });
  notifyTeam(teamId, 'ai');
}

/** Wie viele Vorschläge offen sind – für das Zeichen im Menü. */
export const openProposals = (teamId: string) => get<{ n: number }>("SELECT COUNT(*) AS n FROM ai_proposals WHERE team_id = ? AND status = 'open'", teamId)!.n;

// ───────── In der App ─────────

const reviewer = (res: Parameters<typeof me>[0]): Reviewer => ({ id: me(res).id, name: me(res).display_name });
/** Ab wann: `since` (ms, die App schickt den Beginn ihres Tages), höchstens 30 Tage zurück. */
const sinceOf = (v: unknown) => Math.max(Date.now() - 30 * 86_400_000, Number(v) || Date.now() - 86_400_000);

/** Die Einträge, auf die sich Übernehmen/Rückgängig beziehen: ein Aufruf (batch) oder alle offenen seit `since`. */
function selectRows(teamId: string, body: any): Row[] {
  if (typeof body?.batch === 'string' && body.batch) return all<Row>('SELECT * FROM ai_changes WHERE team_id = ? AND batch = ?', teamId, body.batch);
  return all<Row>("SELECT * FROM ai_changes WHERE team_id = ? AND created_at >= ? AND status = 'open'", teamId, sinceOf(body?.since));
}

api.get('/teams/:teamId/ai-review', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const since = sinceOf(req.query.since);
  res.json({ proposals: proposals(teamId, since, req.lang), batches: reviewBatches(teamId, since, req.lang) });
});

api.get('/teams/:teamId/ai-review/count', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ proposals: openProposals(teamId) });
});

api.post('/teams/:teamId/ai-review/accept', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const n = acceptChanges(teamId, reviewer(res), selectRows(teamId, req.body));
  if (n) {
    logActivity({ teamId, category: 'items', kind: 'ai.accepted', userId: me(res).id, actor: me(res).display_name, i18n: t18('server-content:activity.aiAccepted', { count: n }), lang: req.lang, path: `/t/${teamId}/activity/ki`, color: COLORS.ok });
    notifyTeam(teamId, 'ai');
  }
  res.json({ accepted: n });
});

api.post('/teams/:teamId/ai-review/revert', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const out = revertChanges(teamId, reviewer(res), selectRows(teamId, req.body), req.lang);
  if (out.reverted) {
    logActivity({ teamId, category: 'items', kind: 'ai.reverted', userId: me(res).id, actor: me(res).display_name, i18n: t18('server-content:activity.aiReverted', { count: out.reverted }), lang: req.lang, path: `/t/${teamId}/activity/ki`, color: COLORS.danger });
    notifyTeam(teamId, 'ai');
  }
  res.json(out);
});

api.post('/teams/:teamId/ai-proposals/:id/accept', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  try {
    res.json(acceptProposal(teamId, reviewer(res), param(req, 'id'), req.lang));
  } catch (err) {
    fail(400, (err as Error).message);
  }
});

api.post('/teams/:teamId/ai-proposals/:id/reject', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  try {
    rejectProposal(teamId, reviewer(res), param(req, 'id'), req.lang);
    res.json({ ok: true });
  } catch (err) {
    fail(400, (err as Error).message);
  }
});
