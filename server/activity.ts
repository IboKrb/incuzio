// Aktivitäts-Protokoll des Teams + Benachrichtigungen an Discord.
//
// Sprache: Jeder Eintrag speichert seinen Satz fertig in der Sprache der handelnden Person (`text` – für Discord, für
// ältere Clients und als Rückfall). Wer `i18n` mitgibt, legt den Satz zusätzlich als Schlüssel mit Werten in meta.i18n
// ab; die App baut ihn damit in der Sprache des Betrachters neu (src/lib/activity-text.ts).
//
//   logActivity({ …, lang: req.lang, i18n: { key: 'server-content:activity.taskDone', params: { title } } })
//
// Werte dürfen selbst wieder übersetzbar sein: { key, params } (ein Text), { list: [...] } (Aufzählung „A, B und C“),
// { day: '2026-12-01', end? } (Datum in der Sprache des Betrachters). Mengen über `count` (i18next-Mehrzahl).
import { get, run } from './db.ts';
import { fmtDate, fmtShortDate, tr } from './i18n.ts';
import type { ActivityCategory } from '../shared/types.ts';

let notifier: ((teamId: string, what: 'activity') => void) | null = null;
/** Wird beim Start mit der WebSocket-Benachrichtigung verdrahtet. */
export function setActivityNotifier(fn: (teamId: string, what: 'activity') => void) {
  notifier = fn;
}

// Öffentliche Adresse der App – für Links in Benachrichtigungen. PUBLIC_URL gewinnt, sonst die zuletzt gesehene.
let baseUrl = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
export function rememberOrigin(origin: string) {
  if (!process.env.PUBLIC_URL && /^https?:\/\/[^/]+$/.test(origin)) baseUrl = origin;
}
export const appUrl = (path: string) => (baseUrl ? baseUrl + path : '');

/** Nur echte Discord-Webhooks – verhindert, dass der Server beliebige Adressen aufruft. */
export const DISCORD_WEBHOOK_RE =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,25}\/[\w-]{20,200}(?:\?thread_id=\d{5,25})?$/;

export const COLORS = { accent: 0xffb224, ok: 0x46c98b, danger: 0xff6369, info: 0x6aa9ff, muted: 0x8b90a0 };

// ───────── Übersetzbare Sätze ─────────

/** Ein Text, der erst beim Anzeigen übersetzt wird: Schlüssel (mit Namensraum) und Werte. */
export interface I18nText { key: string; params?: Record<string, I18nParam> }
/** Aufzählung: „A, B und C“ (and, Standard), „A, B, C“ (comma) oder „A · B · C“ (dot). */
export interface I18nList { list: I18nParam[]; join?: 'and' | 'comma' | 'dot' }
/** Ein Tag (JJJJ-MM-TT), auf Wunsch mit Ende – erscheint im Datumsformat der Sprache. */
export interface I18nDay { day: string; end?: string | null }
export type I18nParam = string | number | boolean | null | undefined | I18nText | I18nList | I18nDay;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayText(lang: string | null | undefined, day: string, end?: string | null): string {
  const full: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' };
  const at = (d: string) => `${d}T00:00:00Z`;
  if (!end || !DAY_RE.test(end) || end === day) return fmtDate(lang, at(day), full);
  return tr(lang, 'server-content:activity.dayRange', {
    // ohne Jahr, aber mit den Trennzeichen des vollen Datums (tr: „30.11–06.12.2026“, nicht „30/11–06.12.2026“);
    // über einen Jahreswechsel mit Jahr
    from: day.slice(0, 4) === end.slice(0, 4) ? fmtShortDate(lang, at(day), { day: '2-digit', month: '2-digit', timeZone: 'UTC' }) : fmtDate(lang, at(day), full),
    to: fmtDate(lang, at(end), full),
  });
}

/**
 * Macht aus einem übersetzbaren Wert den fertigen Text in `lang` (Code wie 'de' oder Locale wie 'en-GB').
 * Gleiche Regeln wie activityText() in der App (src/lib/activity-text.ts).
 */
export function renderText(lang: string | null | undefined, value: I18nParam): string {
  if (value === null || value === undefined) return '';
  if (!isObj(value)) return String(value);
  if (typeof value.key === 'string') {
    const params: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(isObj(value.params) ? value.params : {})) {
      // Zahlen bleiben Zahlen – `count` wählt die Mehrzahl
      params[k] = typeof v === 'number' ? v : renderText(lang, v as I18nParam);
    }
    return tr(lang, value.key, params);
  }
  if (Array.isArray(value.list)) {
    const parts = (value.list as I18nParam[]).map((v) => renderText(lang, v)).filter(Boolean);
    if (value.join === 'comma') return parts.join(', ');
    if (value.join === 'dot') return parts.join(' · ');
    if (parts.length < 2) return parts[0] ?? '';
    return tr(lang, 'server-content:activity.and', { list: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] });
  }
  if (typeof value.day === 'string' && DAY_RE.test(value.day)) return dayText(lang, value.day, value.end as string | null | undefined);
  return '';
}

/** Kurzform für einen übersetzbaren Text. */
export const t18 = (key: string, params?: Record<string, I18nParam>): I18nText => (params ? { key, params } : { key });

/**
 * Text, der in der Datenbank steht: entweder schon fertig (ältere Einträge, Meldungen von GitHub) oder ein übersetzbarer
 * Wert als JSON (encodeText). So lassen sich gespeicherte Meldungen in der Sprache dessen zeigen, der sie liest.
 */
export function encodeText(value: I18nText | I18nList): string {
  return JSON.stringify(value);
}
export function decodeText(lang: string | null | undefined, stored: string | null | undefined): string | null {
  if (stored === null || stored === undefined) return null;
  if (stored.startsWith('{"key":') || stored.startsWith('{"list":')) {
    try {
      return renderText(lang, JSON.parse(stored) as I18nParam);
    } catch { /* doch kein JSON – dann ist es ein fertiger Text */ }
  }
  return stored;
}

/** Der Satz eines gespeicherten Eintrags in `lang` – aus meta.i18n, sonst der gespeicherte Text (für KI-Texte, API). */
export function activityTextOf(lang: string | null | undefined, text: string, meta: unknown): string {
  const m = typeof meta === 'string' ? (() => { try { return JSON.parse(meta); } catch { return null; } })() : meta;
  if (isObj(m) && isObj(m.i18n) && typeof m.i18n.key === 'string') {
    const out = renderText(lang, m.i18n as unknown as I18nText);
    if (out) return out;
  }
  return text;
}

// ───────── Discord ─────────

export async function postDiscord(webhook: string, payload: Record<string, unknown>): Promise<boolean> {
  if (!DISCORD_WEBHOOK_RE.test(webhook)) return false;
  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Nutzertexte dürfen niemanden anpingen (@everyone usw.)
      body: JSON.stringify({ username: 'Incuzio', allowed_mentions: { parse: [] }, ...payload }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Pro Team nacheinander senden, damit Discords Limit (wenige Nachrichten pro Sekunde) nicht reißt
const queues = new Map<string, Promise<void>>();
function queueDiscord(teamId: string, webhook: string, payload: Record<string, unknown>) {
  const prev = queues.get(teamId) ?? Promise.resolve();
  const next = prev
    .then(async () => {
      await postDiscord(webhook, payload);
      await new Promise((r) => setTimeout(r, 450));
    })
    .catch(() => {});
  queues.set(teamId, next);
  void next.then(() => {
    if (queues.get(teamId) === next) queues.delete(teamId);
  });
}

export interface ActivityInput {
  teamId: string;
  category: ActivityCategory;
  kind: string;
  /**
   * Satz ohne Namen davor, fertig in der Sprache der handelnden Person: „hat die Aufgabe „X“ erledigt“.
   * Fehlt er, entsteht er aus `i18n` in `lang`.
   */
  text?: string;
  /** Derselbe Satz als Schlüssel mit Werten – landet in meta.i18n, die App zeigt ihn in der Sprache des Betrachters. */
  i18n?: I18nText;
  /** Sprache der handelnden Person (für `text` und Discord); ohne Angabe Englisch */
  lang?: string | null;
  actor: string;
  userId?: string | null;
  boardId?: string | null;
  meta?: Record<string, unknown>;
  /** Pfad in der App, z. B. /t/abc/tasks */
  path?: string;
  color?: number;
}

let inserts = 0;
export function logActivity(a: ActivityInput) {
  const now = Date.now();
  const text = a.text ?? (a.i18n ? renderText(a.lang, a.i18n) : '');
  run(
    'INSERT INTO activity (team_id, board_id, user_id, actor, category, kind, text, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    a.teamId, a.boardId ?? null, a.userId ?? null, a.actor.slice(0, 80), a.category, a.kind, text.slice(0, 500),
    JSON.stringify({ ...a.meta, ...(a.i18n ? { i18n: a.i18n } : {}), path: a.path }), now,
  );
  // Gelegentlich alte Einträge kappen (pro Team bleiben die letzten 3000)
  if (++inserts % 200 === 0) {
    run(
      `DELETE FROM activity WHERE team_id = ? AND id <= COALESCE(
         (SELECT id FROM activity WHERE team_id = ? ORDER BY id DESC LIMIT 1 OFFSET 3000), 0)`,
      a.teamId, a.teamId,
    );
  }
  notifier?.(a.teamId, 'activity');

  const team = get<{ name: string; discord_webhook: string | null; discord_events: string }>(
    'SELECT name, discord_webhook, discord_events FROM teams WHERE id = ?', a.teamId,
  );
  if (!team?.discord_webhook) return;
  let events: string[] = [];
  try {
    events = JSON.parse(team.discord_events);
  } catch { /* leer lassen */ }
  if (!events.includes(a.category)) return;
  const url = a.path ? appUrl(a.path) : '';
  queueDiscord(a.teamId, team.discord_webhook, {
    embeds: [{
      description: `**${a.actor}** ${text}`.slice(0, 1800) + (url ? `\n[${tr(a.lang, 'server-content:activity.discordOpen')}](${url})` : ''),
      color: a.color ?? COLORS.accent,
      footer: { text: team.name },
      timestamp: new Date(now).toISOString(),
    }],
  });
}

// ───────── Board-Änderungen bündeln ─────────
// Auf dem Board passieren viele kleine Änderungen pro Sekunde. Statt jede einzeln zu protokollieren,
// sammeln wir pro Person und Bereich und schreiben nach einer kurzen Ruhepause einen Satz.

/** Wörter für Mengen (server-content:activity.count.*): Element-Arten und ein paar Dinge mehr. */
const COUNT_WORDS = new Set(['note', 'text', 'image', 'video', 'file', 'link', 'embed', 'shape', 'line', 'draw', 'frame', 'checklist', 'entity', 'connection', 'task', 'item']);
/** Element-Arten, die das Protokoll beim Namen nennt – alles andere zählt dort als „Element“ */
const LOGGED_TYPES = new Set(['note', 'text', 'image', 'video', 'file', 'link', 'embed', 'shape', 'line', 'draw', 'frame', 'checklist']);

/**
 * Kurzer Name eines Elements für Sätze wie „hat … kommentiert“: der Titel in Anführungszeichen („Logo“) oder, ohne Titel,
 * die Art („eine Notiz“, server-content:activity.anItem.*).
 */
export function itemText(item: { type: string; data: Record<string, any> }): I18nText {
  const raw = [item.data.title, item.data.name, item.data.text].find((v) => typeof v === 'string' && v.trim());
  if (!raw) return t18(`server-content:activity.anItem.${LOGGED_TYPES.has(item.type) ? item.type : 'item'}`);
  const first = String(raw).trim().split('\n')[0];
  return t18('server-content:activity.quoted', { text: first.length > 60 ? first.slice(0, 57) + '…' : first });
}

/** „3 Notizen“ als übersetzbarer Text – `word` ist ein Schlüssel unter activity.count (unbekannte zählen als Element). */
export const typeCount = (word: string, count: number): I18nText =>
  t18(`server-content:activity.count.${COUNT_WORDS.has(word) ? word : 'item'}`, { count });

/** „3 Notizen und 2 Pfeile“ als übersetzbarer Text. `wordOf` ordnet einer Element-Art ihr Wort zu. */
export function typeCounts(types: string[], wordOf: (type: string) => string = (t) => (LOGGED_TYPES.has(t) ? t : 'item')): I18nList {
  const counts = new Map<string, number>();
  for (const t of types) {
    const w = wordOf(t);
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return { list: [...counts].map(([w, n]) => typeCount(w, n)) };
}

/** „3 Notizen und 2 Pfeile“ fertig in `lang` (ohne Angabe Englisch). */
export function countByType(types: string[], lang?: string | null): string {
  return renderText(lang, typeCounts(types));
}

interface Bucket {
  teamId: string; boardId: string; userId: string | null; actor: string; lang: string | null;
  added: Map<string, string>; edited: Set<string>; deleted: string[];
  first: number; timer: ReturnType<typeof setTimeout>;
}
const buckets = new Map<string, Bucket>();
const QUIET_MS = 25_000;
const MAX_MS = 120_000;

export interface ItemStats { added: { id: string; type: string }[]; edited: string[]; deleted: { id: string; type: string }[] }

/** `lang`: Sprache der Person, die ändert – für den gespeicherten Satz und Discord. */
export function trackItems(teamId: string, boardId: string, userId: string | null, actor: string, stats: ItemStats, lang?: string | null) {
  if (!stats.added.length && !stats.edited.length && !stats.deleted.length) return;
  const key = `${boardId}:${userId ?? actor}`;
  let b = buckets.get(key);
  if (!b) {
    b = { teamId, boardId, userId, actor, lang: lang ?? null, added: new Map(), edited: new Set(), deleted: [], first: Date.now(), timer: setTimeout(() => {}, 0) };
    buckets.set(key, b);
  }
  if (lang) b.lang = lang;
  for (const it of stats.added) b.added.set(it.id, it.type);
  for (const id of stats.edited) if (!b.added.has(id)) b.edited.add(id);
  for (const it of stats.deleted) {
    b.edited.delete(it.id);
    // Im selben Atemzug angelegt und wieder gelöscht: gar nicht erwähnen
    if (!b.added.delete(it.id)) b.deleted.push(it.type);
  }
  clearTimeout(b.timer);
  const wait = Math.max(500, Math.min(QUIET_MS, MAX_MS - (Date.now() - b.first)));
  b.timer = setTimeout(() => flushBucket(key), wait);
  b.timer.unref?.();
}

function flushBucket(key: string) {
  const b = buckets.get(key);
  if (!b) return;
  clearTimeout(b.timer);
  buckets.delete(key);
  const parts: I18nText[] = [];
  if (b.added.size) parts.push(t18('server-content:activity.part.added', { items: typeCounts([...b.added.values()]) }));
  if (b.edited.size) parts.push(t18('server-content:activity.part.edited', { items: typeCount('item', b.edited.size) }));
  if (b.deleted.length) parts.push(t18('server-content:activity.part.deleted', { items: typeCounts(b.deleted) }));
  if (!parts.length) return;
  const board = get<{ name: string }>('SELECT name FROM boards WHERE id = ?', b.boardId);
  if (!board) return;
  logActivity({
    teamId: b.teamId, category: 'items', kind: 'items.changed', boardId: b.boardId, userId: b.userId, actor: b.actor,
    lang: b.lang,
    i18n: t18('server-content:activity.itemsChanged', { board: board.name, changes: { list: parts, join: 'comma' } }),
    meta: { added: b.added.size, edited: b.edited.size, deleted: b.deleted.length },
    path: `/t/${b.teamId}/b/${b.boardId}`,
    color: COLORS.muted,
  });
}

/** Beim Herunterfahren alles Gesammelte noch wegschreiben. */
export function flushAllItems() {
  for (const key of [...buckets.keys()]) flushBucket(key);
}
