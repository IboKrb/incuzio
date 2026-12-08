import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { Item, ItemPatch, ItemType, Op, Peer } from '../../shared/types.ts';
import { live } from '../lib/socket.ts';
import { clamp } from '../lib/util.ts';
import { bendsOf, connectorOps, geoData, groupsOf, inGroup, lineEnds, lineSpec, r1, routedIds, routeGeometry, routeOf, touchedIds, unitsOf, withFrameChildren, wrapRect } from '../../shared/geometry.ts';
import type { Pt, Rect, Route } from '../../shared/geometry.ts';
import { tidy } from '../../shared/tidy.ts';
import type { TidyResult } from '../../shared/tidy.ts';
import { motionOn } from '../lib/motion.ts';
import { pickEntering, planRemoteGlides, planTidyGlides, GONE_MS } from './motion-plan.ts';
import type { Source } from './motion-plan.ts';
import { armGlides, bindMotion, cancelMotion, markEntering } from './motion.ts';

export { anchorPoint, bendsOf, canConnect, connectorGeometry, geoData, groupOf, groupsOf, inGroup, lineEnds, lineGeometry, linePath, lineSpec, moveSegment, r1, relBends, routeGeometry, routeOf, unitsOf, withFrameChildren } from '../../shared/geometry.ts';
export type { Pt, Rect, Route } from '../../shared/geometry.ts';

export type Tool = 'select' | 'hand' | 'pen' | 'eraser' | 'note' | 'text' | 'shape' | 'line' | 'arrow' | 'frame' | 'checklist' | 'entity';
export type ShapeKind = 'rect' | 'ellipse' | 'diamond';
export interface View { x: number; y: number; k: number }

export const MIN_ZOOM = 0.04;
export const MAX_ZOOM = 6;

interface BoardState {
  boardId: string | null;
  /** Erstdaten sind da */
  ready: boolean;
  /** Bereich wurde gelöscht oder Zugriff entzogen */
  gone: boolean;
  items: Record<string, Item>;
  ids: string[];
  selection: string[];
  /** Element im Bearbeiten-/Interaktionsmodus (Text tippen, Video bedienen …) */
  editingId: string | null;
  tool: Tool;
  penColor: string;
  penSize: number;
  marker: boolean;
  shapeKind: ShapeKind;
  noteColor: string;
  /** Wie neue Pfeile und Linien geführt werden: gerade oder rechtwinklig mit Knicken */
  lineRoute: Route;
  view: View;
  /** Element, das gerade aufgezogen wird (noch nicht gespeichert) */
  draft: Item | null;
  peers: Peer[];
  cid: string | null;
  cursors: Record<string, Pt>;
  canUndo: boolean;
  canRedo: boolean;
  lightbox: string | null;
  /** Element, dessen Detail-Leiste (Titel, Beschreibung, Aufgaben, Thread) offen ist */
  panel: string | null;
  /** Der Chat mit Claude ist offen (teilt sich den Platz mit der Detail-Leiste) */
  assistant: boolean;
  /** Die Ebenen-Leiste (Übersicht aller Elemente) ist offen – teilt sich den Platz rechts */
  outline: boolean;
  /** Element, über dem die Maus in der Ebenen-Leiste steht – wird auf dem Board hervorgehoben */
  hover: string | null;
  /** Hilfslinien beim Ausrichten per Ziehen */
  guides: Guide[];
  /** Objekt, an das ein Pfeil-Ende gerade andocken würde */
  bindTarget: string | null;
}

export interface Guide { axis: 'x' | 'y'; pos: number; from: number; to: number }

const savedRoute = (): Route => {
  try {
    return localStorage.getItem('qb-line-route') === 'elbow' ? 'elbow' : 'straight';
  } catch {
    return 'straight';
  }
};

function savedOutline(): boolean {
  try {
    return localStorage.getItem('qb-outline') === '1';
  } catch {
    return false;
  }
}

const initial: BoardState = {
  boardId: null, ready: false, gone: false, items: {}, ids: [], selection: [], editingId: null,
  tool: 'select', penColor: 'auto', penSize: 4, marker: false, shapeKind: 'rect', noteColor: 'yellow', lineRoute: savedRoute(),
  view: { x: 0, y: 0, k: 1 }, draft: null, peers: [], cid: null, cursors: {}, canUndo: false, canRedo: false, lightbox: null,
  panel: null, assistant: false, outline: savedOutline(), hover: null, guides: [], bindTarget: null,
};

export const useBoard = create<BoardState>(() => initial);
const S = () => useBoard.getState();

/** Größe der sichtbaren Zeichenfläche (setzt Canvas.tsx) */
export const viewport = { w: 1200, h: 800 };

// ───────────────────────── Zustand anwenden ─────────────────────────

function reduce(items: Record<string, Item>, ids: string[], ops: Op[]) {
  let nextItems = items;
  let nextIds = ids;
  let removed: Set<string> | null = null;
  const own = () => {
    if (nextItems === items) nextItems = { ...items };
  };
  for (const op of ops) {
    if (op.op === 'put') {
      own();
      if (!nextItems[op.item.id]) {
        if (nextIds === ids) nextIds = [...ids];
        if (!removed?.delete(op.item.id)) nextIds.push(op.item.id);
      }
      nextItems[op.item.id] = op.item;
    } else if (op.op === 'patch') {
      const cur = nextItems[op.id];
      if (!cur) continue;
      own();
      const { data, ...rest } = op.patch;
      nextItems[op.id] = { ...cur, ...rest, data: data ? { ...cur.data, ...data } : cur.data };
    } else {
      if (!nextItems[op.id]) continue;
      own();
      delete nextItems[op.id];
      (removed ??= new Set()).add(op.id);
    }
  }
  if (removed?.size) nextIds = nextIds.filter((id) => !removed!.has(id));
  return { items: nextItems, ids: nextIds };
}

// Bewegung (motion.ts): Nur hier ist bekannt, woher Ops kommen – eigene (local), live von anderen (remote),
// Rückgängig (history) oder still (quiet: angedockte Linien nachziehen, gezogene Formen, Stift). Neue Elemente werden
// vor setState markiert, ItemView blendet sie dann im Layout-Effekt ein.
/** IDs, die in dieser Sitzung verschwanden (→ Zeitpunkt): kehren sie live zurück, ist es ein Rückgängig anderer */
const goneAt = new Map<string, number>();
/** Letzte fremde Lageänderung je Element – fremdes Ziehen soll nicht gleiten */
const lastMove = new Map<string, number>();
let gonePruned = 0;

function noteGone(ops: Op[], now: number) {
  for (const op of ops) if (op.op === 'del') goneAt.set(op.id, now);
  if (goneAt.size && now - gonePruned > 10_000) {
    gonePruned = now;
    for (const [id, at] of goneAt) if (now - at >= GONE_MS) goneAt.delete(id);
  }
}

function applyState(ops: Op[], source: Source = 'quiet') {
  const now = performance.now();
  const before = S().items;
  if (source === 'local' || source === 'remote') markEntering(pickEntering(ops, before, source, goneAt, now));
  if (source === 'remote') {
    const plan = planRemoteGlides(ops, before, lastMove, now);
    if (plan.size) armGlides(plan, before);
  }
  noteGone(ops, now);
  useBoard.setState((s) => {
    const r = reduce(s.items, s.ids, ops);
    if (r.items === s.items) return s;
    const selection = s.selection.every((id) => r.items[id]) ? s.selection : s.selection.filter((id) => r.items[id]);
    const editingId = s.editingId && !r.items[s.editingId] ? null : s.editingId;
    return { items: r.items, ids: r.ids, selection, editingId };
  });
}

// ───────────────────────── Senden (gebündelt) ─────────────────────────

type PatchOp = Extract<Op, { op: 'patch' }>;
let outbox: Op[] = [];
const pendingPatch = new Map<string, PatchOp>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let joined = false;

function mergePatch(a: ItemPatch, b: ItemPatch): ItemPatch {
  const out: ItemPatch = { ...a, ...b };
  if (a.data || b.data) out.data = { ...a.data, ...b.data };
  return out;
}

function enqueue(ops: Op[]) {
  for (const op of ops) {
    if (op.op === 'patch') {
      const p = pendingPatch.get(op.id);
      if (p) {
        p.patch = mergePatch(p.patch, op.patch);
        continue;
      }
      const copy: PatchOp = { op: 'patch', id: op.id, patch: mergePatch({}, op.patch) };
      pendingPatch.set(op.id, copy);
      outbox.push(copy);
    } else {
      pendingPatch.delete(op.op === 'put' ? op.item.id : op.id);
      outbox.push(op);
    }
  }
  if (flushTimer === undefined) flushTimer = setTimeout(flush, 40);
}

function flush() {
  clearTimeout(flushTimer);
  flushTimer = undefined;
  if (!outbox.length || !joined) return;
  const sending = outbox;
  for (let i = 0; i < sending.length; i += 1500) {
    if (!live.send({ t: 'ops', ops: sending.slice(i, i + 1500) })) {
      outbox = sending.slice(i);
      return; // Verbindung weg – beim nächsten Beitritt erneut
    }
  }
  outbox = [];
  pendingPatch.clear();
}

/** Schickt alles Ausstehende sofort los – z. B. bevor der Server etwas zu einem Element speichern soll. */
export function flushNow() {
  flush();
}

// ───────────────────────── Verbindungen ─────────────────────────
// Ein Pfeil/eine Linie kann an Objekten hängen (data.from / data.to). Die Geometrie wird dann aus der
// Lage der Objekte abgeleitet – bei jeder lokalen Änderung rechnen wir die betroffenen Linien neu.

/** Zieht angedockte Linien nach, nachdem `ops` angewendet wurden. */
function reconnect(ops: Op[]) {
  const changed = touchedIds(ops);
  if (!changed.size) return;
  // Linien, deren Weg in `ops` schon mitkam (Aufräumen, Rückgängig), bleiben so
  const derived = connectorOps(S().items, changed, routedIds(ops));
  if (!derived.length) return;
  applyState(derived);
  enqueue(derived);
}

// ───────────────────────── Verlauf (Rückgängig) ─────────────────────────

interface Entry { undo: Op[]; redo: Op[] }
let undoStack: Entry[] = [];
let redoStack: Entry[] = [];
const syncHistoryFlags = () => useBoard.setState({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });

function invert(ops: Op[], items: Record<string, Item>): Op[] {
  const out: Op[] = [];
  for (const op of ops) {
    if (op.op === 'put') {
      const prev = items[op.item.id];
      out.push(prev ? { op: 'put', item: prev } : { op: 'del', id: op.item.id });
    } else if (op.op === 'del') {
      const prev = items[op.id];
      if (prev) out.push({ op: 'put', item: prev });
    } else {
      const prev = items[op.id];
      if (!prev) continue;
      const patch: ItemPatch = {};
      for (const k of ['x', 'y', 'w', 'h', 'z'] as const) if (op.patch[k] !== undefined) patch[k] = prev[k];
      if (op.patch.data) {
        patch.data = {};
        for (const k of Object.keys(op.patch.data)) patch.data[k] = prev.data[k] ?? null;
      }
      // Knicke hängen an der Lage der Linie: wer sie zurückschiebt, holt auch die Knicke zurück
      if (prev.type === 'line' && prev.data.bends && (op.patch.x !== undefined || op.patch.y !== undefined) && !(op.patch.data && 'bends' in op.patch.data)) {
        patch.data = { ...(patch.data ?? {}), bends: prev.data.bends };
      }
      out.push({ op: 'patch', id: op.id, patch });
    }
  }
  return out.reverse();
}

export function pushHistory(entry: Entry) {
  if (!entry.undo.length && !entry.redo.length) return;
  undoStack.push(entry);
  if (undoStack.length > 300) undoStack.shift();
  redoStack = [];
  syncHistoryFlags();
}

/**
 * Wendet lokale Änderungen an, sendet sie und merkt sie (standardmäßig) für „Rückgängig“.
 * Neue Elemente blenden ein – außer mit `enter: false` (schon als Entwurf oder Tinte sichtbar gewesen).
 */
export function commit(ops: Op[], opts: { history?: boolean; enter?: boolean } = {}) {
  if (!ops.length) return;
  if (opts.history !== false) pushHistory({ undo: invert(ops, S().items), redo: ops });
  applyState(ops, opts.enter === false ? 'quiet' : 'local');
  enqueue(ops);
  reconnect(ops);
}

// Rückgängig und Wiederholen springen – sofort und vorhersehbar, auch bei schnellem mehrfachem Drücken
export function undo() {
  const e = undoStack.pop();
  if (!e) return;
  cancelMotion();
  redoStack.push(e);
  applyState(e.undo, 'history');
  enqueue(e.undo);
  reconnect(e.undo);
  useBoard.setState({ editingId: null });
  syncHistoryFlags();
}
export function redo() {
  const e = redoStack.pop();
  if (!e) return;
  cancelMotion();
  undoStack.push(e);
  applyState(e.redo, 'history');
  enqueue(e.redo);
  reconnect(e.redo);
  useBoard.setState({ editingId: null });
  syncHistoryFlags();
}

// ───────────────────────── Live-Verbindung ─────────────────────────

live.on((msg) => {
  const s = S();
  if (!s.boardId) return;
  switch (msg.t) {
    case 'init': {
      if (msg.board !== s.boardId) return;
      const items: Record<string, Item> = {};
      const sorted: Item[] = [...msg.items].sort((a: Item, b: Item) => a.z - b.z);
      for (const it of sorted) items[it.id] = it;
      // Noch nicht gesendete eigene Änderungen bleiben erhalten
      const r = reduce(items, sorted.map((i) => i.id), outbox);
      const first = !s.ready;
      useBoard.setState({
        items: r.items, ids: r.ids, ready: true, cid: msg.cid,
        selection: s.selection.filter((id) => r.items[id]),
        editingId: s.editingId && r.items[s.editingId] ? s.editingId : null,
      });
      joined = true;
      flush();
      if (first && !loadView(s.boardId)) fitView();
      break;
    }
    case 'ops':
      if (s.ready) applyState(msg.ops, 'remote');
      break;
    case 'peers': {
      const peers: Peer[] = (msg.peers as Peer[]).filter((p) => p.cid !== S().cid);
      const cursors: Record<string, Pt> = {};
      for (const p of peers) if (s.cursors[p.cid]) cursors[p.cid] = s.cursors[p.cid];
      useBoard.setState({ peers, cursors });
      break;
    }
    case 'cur':
      useBoard.setState((st) => ({ cursors: { ...st.cursors, [msg.c]: { x: msg.x, y: msg.y } } }));
      break;
    case 'gone':
      if (msg.board === s.boardId) useBoard.setState({ gone: true });
      break;
    case 'kicked':
      useBoard.setState({ gone: true });
      break;
  }
});
live.onStatus((status) => {
  if (status !== 'online') joined = false;
});

// Der Claude-Chat bleibt offen, wenn man in einen anderen Bereich wechselt
let assistantWanted = false;
export function setAssistant(open: boolean) {
  assistantWanted = open;
  useBoard.setState(open ? { assistant: true, panel: null, outline: false } : { assistant: false });
}

/** Notizbücher brauchen vom Board-Zustand nur den Claude-Chat: offen, wenn man ihn zuletzt offen hatte. */
export function openNotebook() {
  useBoard.setState({ assistant: assistantWanted });
}

export function closeNotebook() {
  useBoard.setState({ assistant: false });
}

/** Öffnet oder schließt die Ebenen-Leiste (merkt sich die Wahl für alle Bereiche). */
export function setOutline(open: boolean) {
  if (open) assistantWanted = false;
  useBoard.setState(open ? { outline: true, panel: null, assistant: false } : { outline: false, hover: null });
  try {
    localStorage.setItem('qb-outline', open ? '1' : '0');
  } catch { /* kein Speicherzugriff */ }
}

function resetMotion() {
  cancelMotion();
  goneAt.clear();
  lastMove.clear();
  flightTarget = null;
}

export function openBoard(boardId: string) {
  resetMotion();
  outbox = [];
  pendingPatch.clear();
  undoStack = [];
  redoStack = [];
  joined = false;
  const view = loadView(boardId) ?? { x: viewport.w / 2, y: viewport.h / 2, k: 1 };
  useBoard.setState({ ...initial, boardId, view, assistant: assistantWanted, outline: !assistantWanted && S().outline, lineRoute: S().lineRoute });
  live.setBoard(boardId);
}

export function closeBoard() {
  resetMotion();
  flush();
  live.setBoard(null);
  joined = false;
  useBoard.setState({ ...initial, lineRoute: S().lineRoute, outline: S().outline });
}

let lastCursor = 0;
export function sendCursor(p: Pt) {
  const now = performance.now();
  if (now - lastCursor < 50 || !joined || !S().peers.length) return;
  lastCursor = now;
  live.send({ t: 'cur', x: Math.round(p.x), y: Math.round(p.y) });
}

// ───────────────────────── Ansicht ─────────────────────────

let viewSaveTimer: ReturnType<typeof setTimeout> | undefined;
function loadView(boardId: string): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(`qb-view-${boardId}`) || 'null');
    if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.k)) return { x: v.x, y: v.y, k: clamp(v.k, MIN_ZOOM, MAX_ZOOM) };
  } catch { /* kein Speicherzugriff */ }
  return null;
}
export function setView(view: View) {
  useBoard.setState({ view });
  clearTimeout(viewSaveTimer);
  viewSaveTimer = setTimeout(() => {
    const id = S().boardId;
    if (!id) return;
    try {
      localStorage.setItem(`qb-view-${id}`, JSON.stringify(S().view));
    } catch { /* egal */ }
  }, 400);
}

/** Zoomt um einen Bildschirmpunkt (Standard: Mitte). */
export function zoomAt(k: number, sx = viewport.w / 2, sy = viewport.h / 2) {
  const v = S().view;
  const nk = clamp(k, MIN_ZOOM, MAX_ZOOM);
  const wx = (sx - v.x) / v.k;
  const wy = (sy - v.y) / v.k;
  setView({ k: nk, x: sx - wx * nk, y: sy - wy * nk });
}

export function bboxOf(list: Rect[]): Rect | null {
  if (!list.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of list) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Zeigt alles (oder die Auswahl) passend im Fenster. */
export function fitView(ids?: string[]) {
  const target = fitTarget(ids);
  if (target) setView(target);
}

/** Ansicht, die alles (oder die Auswahl) passend zeigt – Ränder für Leisten eingerechnet. */
function fitTarget(ids?: string[]): View | null {
  const s = S();
  const list = (ids?.length ? ids : s.ids).map((id) => s.items[id]).filter(Boolean);
  const box = bboxOf(list);
  if (!box) return { x: viewport.w / 2, y: viewport.h / 2, k: 1 };
  // Ränder: links die Werkzeugleiste, oben die Kopfzeile, unten die Zoom-Leiste
  const narrow = viewport.w < 700;
  const left = narrow ? 24 : 96, right = !narrow && (s.panel || s.assistant) ? 400 : !narrow && s.outline ? 344 : 40, top = 84, bottom = narrow ? 130 : 76;
  const availW = Math.max(120, viewport.w - left - right);
  const availH = Math.max(120, viewport.h - top - bottom);
  const k = clamp(Math.min(availW / Math.max(box.w, 1), availH / Math.max(box.h, 1)), MIN_ZOOM, 1.25);
  return { k, x: left + availW / 2 - (box.x + box.w / 2) * k, y: top + availH / 2 - (box.y + box.h / 2) * k };
}

let flight = 0;
/** Ziel des laufenden Flugs – was erst dort zu sehen ist, blendet beim Ankommen ein (motion.ts) */
let flightTarget: View | null = null;
/** Fliegt sanft zu den Elementen (wie fitView, nur animiert). */
export function flyTo(ids: string[]) {
  const target = fitTarget(ids);
  if (!target) return;
  const from = S().view;
  const id = ++flight;
  // Ohne Bewegung (Wunsch des Systems, Schalter in der App) oder im Hintergrund, wo keine Bilder gezeichnet werden: direkt hin
  if (!motionOn()) {
    flightTarget = null;
    setView(target);
    return;
  }
  flightTarget = target;
  const start = performance.now();
  const ms = 320;
  // Zoom auf logarithmischer Skala, damit große Sprünge nicht ruckeln
  const lk0 = Math.log(from.k), lk1 = Math.log(target.k);
  let last: View | null = null;
  const step = (now: number) => {
    if (id !== flight) return;
    // Abbrechen, wenn jemand inzwischen selbst verschoben oder gezoomt hat
    if (last && S().view !== last) {
      flightTarget = null;
      return;
    }
    const t = Math.min(1, (now - start) / ms);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const k = Math.exp(lk0 + (lk1 - lk0) * e);
    // Den Bildmittelpunkt in Board-Koordinaten gleichmäßig bewegen
    const cx0 = (viewport.w / 2 - from.x) / from.k, cy0 = (viewport.h / 2 - from.y) / from.k;
    const cx1 = (viewport.w / 2 - target.x) / target.k, cy1 = (viewport.h / 2 - target.y) / target.k;
    const cx = cx0 + (cx1 - cx0) * e, cy = cy0 + (cy1 - cy0) * e;
    last = t >= 1 ? target : { k, x: viewport.w / 2 - cx * k, y: viewport.h / 2 - cy * k };
    setView(last);
    if (t < 1) requestAnimationFrame(step);
    else flightTarget = null;
  };
  requestAnimationFrame(step);
  // Falls Bilder ausfallen: am Ende sicher am Ziel ankommen (außer jemand hat inzwischen selbst bewegt)
  setTimeout(() => {
    if (id !== flight) return;
    if ((!last || S().view === last) && S().view !== target) setView(target);
    flightTarget = null;
  }, ms + 120);
}

export const viewCenter = (): Pt => {
  const v = S().view;
  return { x: (viewport.w / 2 - v.x) / v.k, y: (viewport.h / 2 - v.y) / v.k };
};

// ───────────────────────── Aktionen ─────────────────────────

export const setTool = (tool: Tool) => useBoard.setState({ tool, draft: null, ...(tool !== 'select' ? { selection: [], editingId: null } : {}) });
export const setSelection = (selection: string[]) => useBoard.setState({ selection });
export const setEditing = (editingId: string | null) => useBoard.setState({ editingId });

const isBack = (type: ItemType) => type === 'frame';
/** Nächste Ebene ganz oben (Rahmen haben ihre eigene Reihenfolge hinter allem anderen). */
export function topZ(type: ItemType): number {
  let max = 0;
  const s = S();
  for (const id of s.ids) {
    const it = s.items[id];
    if (isBack(it.type) === isBack(type) && it.z > max) max = it.z;
  }
  return max + 1;
}
function bottomZ(type: ItemType): number {
  let min = 0;
  const s = S();
  for (const id of s.ids) {
    const it = s.items[id];
    if (isBack(it.type) === isBack(type) && it.z < min) min = it.z;
  }
  return min - 1;
}

export function makeItem(type: ItemType, rect: Rect, data: Record<string, any>, by?: string | null): Item {
  return { id: nanoid(12), type, x: r1(rect.x), y: r1(rect.y), w: r1(rect.w), h: r1(rect.h), z: topZ(type), data, by: by ?? null };
}

/** Legt ein Element an (mit Verlauf) und gibt es zurück. Es blendet ein, außer mit `enter: false`. */
export function addItem(type: ItemType, rect: Rect, data: Record<string, any>, opts: { select?: boolean; edit?: boolean; enter?: boolean } = {}): Item {
  const item = makeItem(type, rect, data);
  commit([{ op: 'put', item }], { enter: opts.enter });
  if (opts.select !== false) useBoard.setState({ selection: [item.id], editingId: opts.edit ? item.id : null, tool: 'select' });
  return item;
}

export function patchData(id: string, data: Record<string, any>, history = true) {
  commit([{ op: 'patch', id, patch: { data } }], { history });
}

export function deleteSelection() {
  const s = S();
  if (!s.selection.length) return;
  commit(s.selection.map((id) => ({ op: 'del', id }) as Op));
  useBoard.setState({ selection: [], editingId: null });
}

export function bringToFront() {
  const s = S();
  const list = s.selection.map((id) => s.items[id]).filter(Boolean).sort((a, b) => a.z - b.z);
  const ops: Op[] = [];
  const next: Partial<Record<'back' | 'front', number>> = {};
  for (const it of list) {
    const group = isBack(it.type) ? 'back' : 'front';
    const z = (next[group] ?? topZ(it.type));
    next[group] = z + 1;
    ops.push({ op: 'patch', id: it.id, patch: { z } });
  }
  commit(ops);
}
export function sendToBack() {
  const s = S();
  const list = s.selection.map((id) => s.items[id]).filter(Boolean).sort((a, b) => b.z - a.z);
  const ops: Op[] = [];
  const next: Partial<Record<'back' | 'front', number>> = {};
  for (const it of list) {
    const group = isBack(it.type) ? 'back' : 'front';
    const z = (next[group] ?? bottomZ(it.type));
    next[group] = z - 1;
    ops.push({ op: 'patch', id: it.id, patch: { z } });
  }
  commit(ops);
}

export function selectAll() {
  useBoard.setState((s) => ({ selection: [...s.ids], tool: 'select', editingId: null }));
}

export function nudge(dx: number, dy: number) {
  const s = S();
  commit(s.selection.filter((id) => s.items[id]).map((id) => ({
    op: 'patch', id, patch: { x: s.items[id].x + dx, y: s.items[id].y + dy },
  }) as Op));
}

// ───────────────────────── Ausrichten, Verteilen, Anordnen ─────────────────────────

/**
 * Was beim Ausrichten und Anordnen einzeln bewegt wird: Gruppen (Rahmen samt Inhalt) zählen als ein Objekt,
 * angedockte Linien folgen ihren Objekten von selbst.
 */
function movable(): Item[] {
  const s = S();
  return unitsOf(s.selection, s.items);
}

/** Verschiebt Elemente auf neue Positionen; Inhalte von Rahmen wandern mit. */
function moveTo(targets: Map<string, Pt>) {
  const s = S();
  const ops: Op[] = [];
  const done = new Set<string>();
  for (const [id, pos] of targets) {
    const it = s.items[id];
    if (!it) continue;
    const dx = r1(pos.x) - it.x;
    const dy = r1(pos.y) - it.y;
    if (!dx && !dy) continue;
    ops.push({ op: 'patch', id, patch: { x: r1(pos.x), y: r1(pos.y) } });
    done.add(id);
    if (it.type === 'frame') {
      for (const child of withFrameChildren([id], s.items)) {
        if (child === id || targets.has(child) || done.has(child)) continue;
        done.add(child);
        ops.push({ op: 'patch', id: child, patch: { x: r1(s.items[child].x + dx), y: r1(s.items[child].y + dy) } });
      }
    }
  }
  commit(ops);
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export function alignSelection(mode: AlignMode) {
  const list = movable();
  const box = bboxOf(list);
  if (!box || list.length < 2) return;
  const targets = new Map<string, Pt>();
  for (const it of list) {
    let { x, y } = it;
    if (mode === 'left') x = box.x;
    else if (mode === 'hcenter') x = box.x + box.w / 2 - it.w / 2;
    else if (mode === 'right') x = box.x + box.w - it.w;
    else if (mode === 'top') y = box.y;
    else if (mode === 'vcenter') y = box.y + box.h / 2 - it.h / 2;
    else y = box.y + box.h - it.h;
    targets.set(it.id, { x, y });
  }
  moveTo(targets);
}

/** Gleiche Abstände zwischen den Elementen (äußere bleiben stehen). */
export function distributeSelection(axis: 'x' | 'y') {
  const list = movable();
  if (list.length < 3) return;
  const size = (it: Item) => (axis === 'x' ? it.w : it.h);
  const sorted = [...list].sort((a, b) => a[axis] - b[axis]);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const free = last[axis] + size(last) - first[axis] - sorted.reduce((n, it) => n + size(it), 0);
  const gap = free / (sorted.length - 1);
  const targets = new Map<string, Pt>();
  let pos = first[axis];
  for (const it of sorted) {
    targets.set(it.id, axis === 'x' ? { x: pos, y: it.y } : { x: it.x, y: pos });
    pos += size(it) + gap;
  }
  moveTo(targets);
}

/** Leserichtung: Zeile für Zeile von oben links. */
function readingOrder(list: Item[]): Item[] {
  const rowTolerance = Math.max(24, list.reduce((n, it) => n + it.h, 0) / list.length / 2);
  return [...list].sort((a, b) => (Math.abs(a.y - b.y) > rowTolerance ? a.y - b.y : a.x - b.x));
}

export type ArrangeMode = 'grid' | 'row' | 'column';

/** Räumt die Auswahl auf: als Raster, in eine Reihe oder untereinander – mit gleichmäßigen Abständen. */
export function arrangeSelection(mode: ArrangeMode, gap = 24) {
  const list = movable();
  const box = bboxOf(list);
  if (!box || list.length < 2) return;
  const sorted = mode === 'column' ? [...list].sort((a, b) => a.y - b.y || a.x - b.x) : readingOrder(list);
  const cols = mode === 'row' ? sorted.length : mode === 'column' ? 1 : Math.ceil(Math.sqrt(sorted.length));
  const colW: number[] = [];
  const rowH: number[] = [];
  sorted.forEach((it, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    colW[c] = Math.max(colW[c] ?? 0, it.w);
    rowH[r] = Math.max(rowH[r] ?? 0, it.h);
  });
  const targets = new Map<string, Pt>();
  sorted.forEach((it, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    let x = box.x;
    for (let k = 0; k < c; k++) x += colW[k] + gap;
    let y = box.y;
    for (let k = 0; k < r; k++) y += rowH[k] + gap;
    targets.set(it.id, { x, y });
  });
  moveTo(targets);
}

// ───────────────────────── Gruppen ─────────────────────────
// Ein Rahmen ist eine Gruppe: Alles darin bewegt sich mit ihm und zählt beim Ausrichten und Anordnen als ein Objekt.

/**
 * Was ein Klick auf `id` auswählt: die Gruppe drum herum – solange man nicht schon in ihr arbeitet (sie selbst oder etwas
 * aus ihr ist ausgewählt). Rahmen selbst lassen sich immer direkt anklicken.
 */
export function clickTarget(id: string): string {
  const s = S();
  const it = s.items[id];
  if (!it || it.type === 'frame') return id;
  const [group] = groupsOf(it, s.items);
  if (!group) return id;
  const entered = s.selection.some((x) => x === group.id || (s.items[x] && inGroup(s.items[x], group)));
  return entered ? id : group.id;
}

/** Liegt `id` in einer gerade ausgewählten Gruppe (ohne selbst ausgewählt zu sein)? */
export function inSelectedGroup(id: string): boolean {
  const s = S();
  const it = s.items[id];
  return !!it && !s.selection.includes(id) && s.selection.some((x) => s.items[x]?.type === 'frame' && inGroup(it, s.items[x]));
}

/**
 * Packt die Auswahl in einen neuen Rahmen – so entsteht eine Gruppe. Gibt den Rahmen zurück und wie viele andere
 * Objekte (nicht ausgewählt) dabei mit in den Rahmen geraten sind und jetzt auch dazugehören.
 */
export function groupSelection(): { frame: Item; extra: number } | null {
  const s = S();
  const units = unitsOf(s.selection, s.items);
  const rect = wrapRect(units);
  if (!rect || (units.length < 2 && units[0]?.type === 'frame')) return null;
  // Ebene: über den Rahmen, die die neue Gruppe umschließen, und unter denen, die sie selbst umschließt
  const frame = makeItem('frame', rect, { title: '', color: 'gray' });
  const frames = s.ids.map((id) => s.items[id]).filter((it) => it.type === 'frame');
  const inner = frames.filter((it) => inGroup(it, frame)).map((it) => it.z);
  const outer = frames.filter((it) => inGroup(frame, it)).map((it) => it.z);
  if (inner.length) {
    const lo = Math.min(...inner);
    frame.z = outer.length ? (Math.max(...outer) + lo) / 2 : lo - 1;
  }
  commit([{ op: 'put', item: frame }]);
  useBoard.setState({ selection: [frame.id], editingId: null, tool: 'select' });
  const chosen = new Set(withFrameChildren(units.map((u) => u.id), s.items));
  const inside = unitsOf(withFrameChildren([frame.id], S().items).filter((id) => id !== frame.id), S().items);
  return { frame, extra: inside.filter((it) => !chosen.has(it.id)).length };
}

/** Löst die ausgewählten Gruppen auf: Die Rahmen verschwinden, ihr Inhalt bleibt und wird ausgewählt. */
export function ungroupSelection(): number {
  const s = S();
  const frames = s.selection.map((id) => s.items[id]).filter((it) => it?.type === 'frame');
  if (!frames.length) return 0;
  const gone = new Set(frames.map((f) => f.id));
  const rest = Object.fromEntries(Object.entries(s.items).filter(([id]) => !gone.has(id)));
  const members = withFrameChildren(frames.map((f) => f.id), s.items).filter((id) => !gone.has(id));
  commit(frames.map((f) => ({ op: 'del', id: f.id }) as Op));
  useBoard.setState({ selection: unitsOf(members, rest).map((it) => it.id), editingId: null });
  return frames.length;
}

// ───────────────────────── Verbindungen führen, Diagramme aufräumen ─────────────────────────

/** Merkt sich, wie neue Linien geführt werden. */
export function setLineRouteDefault(route: Route) {
  useBoard.setState({ lineRoute: route });
  try {
    localStorage.setItem('qb-line-route', route);
  } catch { /* kein Speicherzugriff */ }
}

/** Stellt die ausgewählten Linien auf gerade oder rechtwinklig (mit Knicken) um. */
export function setSelectionRoute(route: Route) {
  const s = S();
  const ops: Op[] = [];
  for (const id of s.selection) {
    const line = s.items[id];
    if (line?.type !== 'line' || routeOf(line) === route) continue;
    const ends = lineEnds(line);
    const from = line.data.from && s.items[line.data.from] ? line.data.from : null;
    const to = line.data.to && s.items[line.data.to] ? line.data.to : null;
    const g = routeGeometry(s.items, { ...lineSpec(line, s.items), from, to, route }, ends.a, ends.b);
    ops.push({ op: 'patch', id, patch: { x: g.x, y: g.y, w: g.w, h: g.h, data: { ...geoData(line, g), pts: g.pts, route: route === 'elbow' ? 'elbow' : null } } });
  }
  commit(ops);
}

/** Nimmt selbst gesetzte Knicke von den ausgewählten Linien (oder `ids`) – sie laufen wieder automatisch. */
export function clearBends(ids: string[] = S().selection) {
  const s = S();
  const ops: Op[] = [];
  for (const id of ids) {
    const line = s.items[id];
    if (line?.type === 'line' && bendsOf(line).length) ops.push({ op: 'patch', id, patch: { data: { bends: null } } });
  }
  commit(ops);
}

/**
 * Räumt Diagramme auf: Was mit Pfeilen zusammenhängt, kommt in Ebenen, die Pfeile laufen rechtwinklig.
 * Ohne `ids` der ganze Bereich. Ein Schritt im Verlauf – Strg+Z macht alles wieder rückgängig.
 */
export function tidyBoard(ids?: string[], opts: { colors?: boolean } = {}): TidyResult {
  cancelMotion();
  const before = S().items;
  const res = tidy(before, { ids, colors: opts.colors });
  // Die Elemente gleiten von der alten an die neue Stelle (ItemView spielt den Plan nach dem Commit ab)
  if (res.ops.length) armGlides(planTidyGlides(before, res.ops, res.moved, res.lines), before);
  commit(res.ops, { enter: false });
  return res;
}

// ───────────────────────── Kopieren & Einfügen ─────────────────────────

const CLIP_PREFIX = 'INCUZIO/1:';

export function serializeSelection(): string | null {
  const s = S();
  // Eine Gruppe wird samt Inhalt kopiert
  const list = withFrameChildren(s.selection, s.items).map((id) => s.items[id]).filter(Boolean);
  if (!list.length) return null;
  return CLIP_PREFIX + JSON.stringify(list);
}

/** Fügt kopierte Elemente ein; `at` ist die gewünschte Mitte. Gibt false zurück, wenn der Text nicht von uns stammt. */
export function pasteSerialized(text: string, at?: Pt): boolean {
  if (!text.startsWith(CLIP_PREFIX)) return false;
  let list: Item[];
  try {
    list = JSON.parse(text.slice(CLIP_PREFIX.length));
  } catch {
    return false;
  }
  if (!Array.isArray(list) || !list.length) return false;
  insertCopies(list, at);
  return true;
}

function insertCopies(list: Item[], at?: Pt, offset = 0) {
  const box = bboxOf(list)!;
  const dx = at ? at.x - (box.x + box.w / 2) : offset;
  const dy = at ? at.y - (box.y + box.h / 2) : offset;
  const zFront = topZ('note');
  const zBack = topZ('frame');
  const sorted = [...list].sort((a, b) => a.z - b.z);
  const newId = new Map(sorted.map((it) => [it.id, nanoid(12)]));
  const ops: Op[] = sorted.map((it, i) => {
    const data = structuredClone(it.data);
    // Zähler gehören zum Original; Verbindungen zeigen auf mitkopierte Objekte oder werden gelöst
    delete data.cc;
    delete data.tc;
    if (it.type === 'line') {
      data.from = newId.get(data.from) ?? null;
      data.to = newId.get(data.to) ?? null;
    }
    return {
      op: 'put',
      item: {
        ...it, id: newId.get(it.id)!, x: r1(it.x + dx), y: r1(it.y + dy),
        z: (isBack(it.type) ? zBack : zFront) + i, data, by: null,
      },
    };
  });
  commit(ops);
  // Ausgewählt sind danach die Kopien – Gruppen als Ganzes
  const copies = ops.map((o) => (o as any).item.id as string);
  useBoard.setState({ selection: unitsOf(copies, S().items).map((it) => it.id), tool: 'select', editingId: null });
}

export function duplicateSelection() {
  const s = S();
  const list = withFrameChildren(s.selection, s.items).map((id) => s.items[id]).filter(Boolean);
  if (list.length) insertCopies(list, undefined, 24);
}

/** Misst die echte Höhe eines Elements mit automatischer Höhe (Text, Checkliste) und speichert sie. */
export function syncHeight(id: string) {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`.world [data-id="${id}"]`);
    const it = S().items[id];
    if (!el || !it) return;
    const h = el.offsetHeight;
    if (h > 0 && Math.abs(h - it.h) > 0.5) commit([{ op: 'patch', id, patch: { h } }], { history: false });
  });
}

// Die Detail-Leiste zeigt immer das gerade ausgewählte Element, solange sie offen ist
useBoard.subscribe((st, prev) => {
  if (!st.panel) return;
  // Details und Claude-Chat teilen sich den Platz: wer zuletzt geöffnet wurde, gewinnt
  if (!prev.panel && st.assistant) setAssistant(false);
  if (!prev.panel && st.outline) useBoard.setState({ outline: false, hover: null });
  // Beim Öffnen die Ansicht so schieben, dass das Element nicht unter der Leiste liegt
  if (st.panel !== prev.panel && viewport.w >= 760) {
    const it = st.items[st.panel];
    if (it) {
      const right = (it.x + it.w) * st.view.k + st.view.x;
      const left = it.x * st.view.k + st.view.x;
      const shift = Math.min(right - (viewport.w - 376), Math.max(0, left - 96));
      if (shift > 0) setView({ ...st.view, x: st.view.x - shift });
    }
  }
  if (!st.items[st.panel]) {
    useBoard.setState({ panel: null });
  } else if (st.selection !== prev.selection && st.selection.length === 1 && st.selection[0] !== st.panel) {
    useBoard.setState({ panel: st.selection[0] });
  }
});

// Bewegung: motion.ts liest Elemente, Ansicht und Flugziel über diese Brücke (es importiert den Store nicht)
bindMotion({ items: () => S().items, view: () => S().view, viewport, flight: () => flightTarget });
