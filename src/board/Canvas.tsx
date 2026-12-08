import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { MousePointer2 } from 'lucide-react';
import type { Item, ItemPatch, Op } from '../../shared/types.ts';
import { i18n } from '../i18n/index.ts';
import { fileUrl } from '../lib/api.ts';
import { clamp, cx, ink, looksLikeUrl, safeUrl } from '../lib/util.ts';
import { useAuth } from '../state/auth.ts';
import { AUTO_HEIGHT, ItemShell, ItemView, KEEP_ASPECT } from './items.tsx';
import { addFiles, addLink } from './media.ts';
import { strokePath } from '../../shared/stroke.ts';
import { groupWithNotice, ungroupWithNotice } from './group-actions.ts';
import { entityHeight, fieldAt } from '../../shared/er.ts';
import { importSql, looksLikeSql } from './er-actions.ts';
import {
  addItem, bboxOf, bendsOf, canConnect, clearBends, clickTarget, commit, deleteSelection, duplicateSelection, fitView, groupOf, inSelectedGroup,
  lineEnds, linePath, lineSpec, makeItem, moveSegment, relBends, routeGeometry, routeOf, MAX_ZOOM, MIN_ZOOM, nudge, pasteSerialized, pushHistory, r1, redo, selectAll, sendCursor,
  serializeSelection, setEditing, setOutline, setSelection, setTool, setView, syncHeight, topZ, undo, useBoard, viewCenter, viewport,
  withFrameChildren, zoomAt,
} from './store.ts';
import type { Guide, Pt, Rect, Tool, View } from './store.ts';
import { cancelMotion } from './motion.ts';

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | {
    kind: 'move'; sx: number; sy: number; start: Pt; ids: string[]; origin: Record<string, Pt>; moved: boolean;
    /** Knicke der mitbewegten Linien beim Start – sie wandern mit der Linie */
    bends: Record<string, unknown>;
    /** angeklicktes Element und was der Klick auswählt (bei Elementen in einem Rahmen: die Gruppe) */
    clicked: string; pick: string;
    /** Klick in eine schon ausgewählte Gruppe: Ziehen bewegt die Gruppe, ein Klick wählt das Element darin */
    drill: boolean;
    wasSelected: boolean; shift: boolean; dbl: boolean; box: Rect | null; snap: SnapSet | null;
  }
  | { kind: 'marquee'; sx: number; sy: number; start: Pt; base: string[]; dbl: boolean }
  | { kind: 'resize'; handle: string; origin: Item }
  | { kind: 'lineEnd'; end: 'a' | 'b'; origin: Item }
  | {
    /** Knick setzen oder verschieben (gerade Linie) bzw. ein Stück quer verschieben (rechtwinklige Linie) */
    kind: 'bend'; origin: Item; mode: 'point' | 'segment'; insert: boolean; index: number; path: Pt[];
    start: Pt; sx: number; sy: number; moved: boolean; dbl: boolean;
    /** am Strich selbst gegriffen (nicht an einem Griff) – ein Doppelklick beschriftet dann */
    body: boolean;
  }
  | { kind: 'draw'; pts: number[]; size: number; marker: boolean; color: string }
  | { kind: 'create'; tool: 'shape' | 'frame' | 'line' | 'arrow'; start: Pt; id: string; from: string | null; fromField: string | null }
  | { kind: 'erase'; undo: Op[]; redo: Op[] };

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select', h: 'hand', p: 'pen', e: 'eraser', n: 'note', t: 'text', r: 'shape', l: 'line', a: 'arrow', f: 'frame', c: 'checklist', d: 'entity',
};

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const modalOpen = () => !!document.querySelector('.modal-backdrop');

function blurActive() {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body) el.blur();
}

/** Neue Größe beim Ziehen an einem Griff; die gegenüberliegende Seite bleibt stehen. */
function resizeRect(o: Rect, handle: string, p: Pt, aspect: number | null, min: number): Rect {
  let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
  if (handle.includes('w')) x1 = Math.min(p.x, x2 - min);
  if (handle.includes('e')) x2 = Math.max(p.x, x1 + min);
  if (handle.includes('n')) y1 = Math.min(p.y, y2 - min);
  if (handle.includes('s')) y2 = Math.max(p.y, y1 + min);
  let w = x2 - x1;
  let h = y2 - y1;
  if (aspect && handle.length === 2) {
    const scale = Math.max(w / o.w, h / o.h);
    w = Math.max(min, o.w * scale);
    h = w / aspect;
    if (handle.includes('w')) x1 = x2 - w;
    if (handle.includes('n')) y1 = y2 - h;
  }
  return { x: x1, y: y1, w, h };
}

// ───────── Einrasten an anderen Elementen ─────────

interface SnapLine { v: number; from: number; to: number }
interface SnapSet { xs: SnapLine[]; ys: SnapLine[] }

/** Kanten und Mitten aller sichtbaren, nicht mitbewegten Elemente. */
function buildSnap(items: Record<string, Item>, ids: string[], moving: Set<string>, view: View): SnapSet {
  const x1 = -view.x / view.k;
  const y1 = -view.y / view.k;
  const x2 = x1 + viewport.w / view.k;
  const y2 = y1 + viewport.h / view.k;
  const xs: SnapLine[] = [];
  const ys: SnapLine[] = [];
  for (const id of ids) {
    const it = items[id];
    if (moving.has(id) || it.type === 'line' || it.type === 'draw') continue;
    if (it.x > x2 || it.x + it.w < x1 || it.y > y2 || it.y + it.h < y1) continue;
    for (const v of [it.x, it.x + it.w / 2, it.x + it.w]) xs.push({ v, from: it.y, to: it.y + it.h });
    for (const v of [it.y, it.y + it.h / 2, it.y + it.h]) ys.push({ v, from: it.x, to: it.x + it.w });
  }
  return { xs, ys };
}

/** Korrigiert die Verschiebung, wenn eine Kante oder Mitte fast auf einer anderen liegt. */
function snapMove(box: Rect, dx: number, dy: number, snap: SnapSet, threshold: number) {
  let bx: { d: number; line: SnapLine } | null = null;
  let by: { d: number; line: SnapLine } | null = null;
  for (const off of [0, box.w / 2, box.w]) {
    const pos = box.x + dx + off;
    for (const line of snap.xs) {
      const d = line.v - pos;
      if (Math.abs(d) <= threshold && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, line };
    }
  }
  for (const off of [0, box.h / 2, box.h]) {
    const pos = box.y + dy + off;
    for (const line of snap.ys) {
      const d = line.v - pos;
      if (Math.abs(d) <= threshold && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, line };
    }
  }
  const ndx = dx + (bx?.d ?? 0);
  const ndy = dy + (by?.d ?? 0);
  const guides: Guide[] = [];
  if (bx) guides.push({ axis: 'x', pos: bx.line.v, from: Math.min(bx.line.from, box.y + ndy), to: Math.max(bx.line.to, box.y + ndy + box.h) });
  if (by) guides.push({ axis: 'y', pos: by.line.v, from: Math.min(by.line.from, box.x + ndx), to: Math.max(by.line.to, box.x + ndx + box.w) });
  return { dx: ndx, dy: ndy, guides };
}

/** Oberstes Objekt unter dem Punkt, an das ein Pfeil andocken kann. */
function findTarget(st: { ids: string[]; items: Record<string, Item> }, p: Pt, exclude: Set<string>): string | null {
  let best: Item | null = null;
  for (const id of st.ids) {
    const it = st.items[id];
    if (exclude.has(id) || !canConnect(it)) continue;
    if (p.x < it.x || p.x > it.x + it.w || p.y < it.y || p.y > it.y + it.h) continue;
    if (!best || it.z >= best.z) best = it;
  }
  return best?.id ?? null;
}

function snap45(from: Pt, to: Pt): Pt {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return { x: from.x + Math.cos(ang) * len, y: from.y + Math.sin(ang) * len };
}

/** Doppelklick-Aktion je nach Elementtyp. */
/** Index des Stücks von `path`, das `p` am nächsten liegt. */
function nearestSegment(path: Pt[], p: Pt): number {
  let best = 0;
  let dist = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2)) : 0;
    const d = Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
    if (d < dist) {
      dist = d;
      best = i;
    }
  }
  return best;
}

export function activate(id: string) {
  const it = useBoard.getState().items[id];
  if (!it) return;
  switch (it.type) {
    case 'image':
      useBoard.setState({ lightbox: id, selection: [id] });
      break;
    case 'link': {
      const u = safeUrl(it.data.url);
      if (u) window.open(u, '_blank', 'noopener,noreferrer');
      break;
    }
    case 'file':
      window.open(fileUrl(it.data.fileId), '_blank', 'noopener');
      break;
    case 'draw':
    case 'line':
      break;
    default:
      useBoard.setState({ selection: [id], editingId: id, tool: 'select' });
  }
}

function DraftLayer() {
  const draft = useBoard((s) => s.draft);
  return draft ? <ItemShell item={draft} draft /> : null;
}

function Guides() {
  const guides = useBoard((s) => s.guides);
  return (
    <>
      {guides.map((g, i) => (
        <i
          key={i}
          className={`guide ${g.axis}`}
          style={g.axis === 'x' ? { left: g.pos, top: g.from, height: g.to - g.from } : { top: g.pos, left: g.from, width: g.to - g.from }}
        />
      ))}
    </>
  );
}

function GroupBox() {
  const box = useBoard(useShallow((s) => {
    if (s.selection.length < 2) return null;
    const b = bboxOf(s.selection.map((id) => s.items[id]).filter(Boolean));
    return b ? [b.x, b.y, b.w, b.h] : null;
  }));
  if (!box) return null;
  return <div className="group-box" style={{ left: box[0], top: box[1], width: box[2], height: box[3] }} />;
}

function Cursors() {
  const peers = useBoard((s) => s.peers);
  const cursors = useBoard((s) => s.cursors);
  return (
    <>
      {peers.map((p) => {
        const c = cursors[p.cid];
        if (!c) return null;
        return (
          <div key={p.cid} className="peer-cursor" style={{ transform: `translate(${c.x}px, ${c.y}px) scale(calc(1 / var(--k)))`, color: p.color }}>
            <MousePointer2 size={18} fill="currentColor" />
            <span>{p.name}</span>
          </div>
        );
      })}
    </>
  );
}

export function Canvas({ teamId }: { teamId: string }) {
  const vpRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<SVGPathElement>(null);
  const ids = useBoard((s) => s.ids);
  const tool = useBoard((s) => s.tool);

  const g = useRef<Gesture | null>(null);
  const space = useRef(false);
  const last = useRef<{ id: string; t: number; x: number; y: number } | null>(null);
  const lastHandle = useRef<{ key: string; t: number } | null>(null);
  const pointer = useRef<Pt | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; cx: number; cy: number; view: View } | null>(null);

  const maxUpload = () => useAuth.getState().config?.maxUploadMb ?? 200;

  const toWorld = (clientX: number, clientY: number): Pt => {
    const r = vpRef.current!.getBoundingClientRect();
    const v = useBoard.getState().view;
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  };

  // Ansicht direkt aufs DOM anwenden – so rendert React beim Verschieben/Zoomen nichts neu
  useEffect(() => {
    const apply = (v: View) => {
      const world = worldRef.current;
      const vp = vpRef.current;
      if (!world || !vp) return;
      world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
      world.style.setProperty('--k', String(v.k));
      const step = 24 * v.k * (v.k < 0.2 ? 8 : v.k < 0.4 ? 4 : v.k < 0.75 ? 2 : 1);
      vp.style.backgroundSize = `${step}px ${step}px`;
      vp.style.backgroundPosition = `${v.x}px ${v.y}px`;
    };
    apply(useBoard.getState().view);
    return useBoard.subscribe((s, prev) => {
      if (s.view !== prev.view) apply(s.view);
    });
  }, []);

  useEffect(() => {
    const el = vpRef.current!;
    const measure = () => {
      viewport.w = el.clientWidth;
      viewport.h = el.clientHeight;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Mausrad zoomt, Touchpad verschiebt (Pinch/Strg+Rad zoomt)
  useEffect(() => {
    const el = vpRef.current!;
    let mode: 'zoom' | 'pan' | null = null;
    let lastT = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const v = useBoard.getState().view;
      if (e.ctrlKey || e.metaKey) {
        zoomAt(v.k * Math.exp(-e.deltaY * (e.deltaMode ? 0.08 : 0.01)), sx, sy);
        return;
      }
      const now = performance.now();
      if (!mode || now - lastT > 180) {
        const wheel = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
        mode = wheel ? 'zoom' : 'pan';
      }
      lastT = now;
      if (mode === 'zoom') {
        const dy = e.deltaMode ? e.deltaY * 33 : e.deltaY;
        zoomAt(v.k * Math.exp(-dy * 0.0016), sx, sy);
      } else {
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Tastatur, Kopieren & Einfügen
  useEffect(() => {
    const vp = vpRef.current!;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target) || modalOpen()) return;
      const st = useBoard.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space' && !mod) {
        e.preventDefault();
        space.current = true;
        vp.classList.add('grab');
        return;
      }
      if (mod) {
        switch (e.key.toLowerCase()) {
          case 'z': e.preventDefault(); if (e.shiftKey) redo(); else undo(); break;
          case 'y': e.preventDefault(); redo(); break;
          case 'a': e.preventDefault(); selectAll(); break;
          case 'd': e.preventDefault(); duplicateSelection(); break;
          case 'g': e.preventDefault(); if (e.shiftKey) ungroupWithNotice(); else groupWithNotice(); break;
          case '0': e.preventDefault(); zoomAt(1); break;
          case '=': case '+': e.preventDefault(); zoomAt(st.view.k * 1.25); break;
          case '-': e.preventDefault(); zoomAt(st.view.k / 1.25); break;
        }
        return;
      }
      if (e.altKey) return;
      if (e.code === 'Digit1' && e.shiftKey) {
        fitView();
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          if (st.selection.length) {
            e.preventDefault();
            deleteSelection();
          }
          return;
        case 'Escape':
          if (st.lightbox) useBoard.setState({ lightbox: null });
          else if (st.editingId) setEditing(null);
          else if (st.tool !== 'select') setTool('select');
          else {
            // Wie in Figma: aus einem Element in einer Gruppe geht es eine Ebene hinauf zur Gruppe
            const one = st.selection.length === 1 ? st.items[st.selection[0]] : null;
            const group = one && one.type !== 'frame' ? groupOf(one, st.items) : null;
            setSelection(group ? [group.id] : []);
          }
          return;
        case 'Enter':
          if (st.selection.length === 1 && !st.editingId) {
            e.preventDefault();
            activate(st.selection[0]);
          }
          return;
        case 'ArrowLeft': if (st.selection.length) { e.preventDefault(); nudge(-step, 0); } return;
        case 'ArrowRight': if (st.selection.length) { e.preventDefault(); nudge(step, 0); } return;
        case 'ArrowUp': if (st.selection.length) { e.preventDefault(); nudge(0, -step); } return;
        case 'ArrowDown': if (st.selection.length) { e.preventDefault(); nudge(0, step); } return;
      }
      if (e.key.toLowerCase() === 'o' && !e.shiftKey) {
        setOutline(!st.outline);
        return;
      }
      const next = TOOL_KEYS[e.key.toLowerCase()];
      if (next && !e.shiftKey) setTool(next);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        space.current = false;
        vp.classList.remove('grab');
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      if (isEditable(e.target) || modalOpen()) return;
      const text = serializeSelection();
      if (!text) return;
      e.clipboardData?.setData('text/plain', text);
      e.preventDefault();
      if (e.type === 'cut') deleteSelection();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target) || modalOpen() || !e.clipboardData) return;
      const at = pointer.current ?? viewCenter();
      const files = [...e.clipboardData.files];
      if (files.length) {
        e.preventDefault();
        void addFiles(teamId, files, at, maxUpload());
        return;
      }
      const text = e.clipboardData.getData('text/plain');
      if (!text.trim()) return;
      e.preventDefault();
      if (pasteSerialized(text, at)) return;
      // SQL mit CREATE TABLE wird zum ER-Modell
      if (looksLikeSql(text) && importSql(text, at)) return;
      const url = looksLikeUrl(text);
      if (url) {
        void addLink(url, at);
        return;
      }
      const body = text.trim().slice(0, 4000);
      const lines = body.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 24)), 0);
      addItem('note', { x: at.x - 110, y: at.y - 80, w: 220, h: Math.max(160, lines * 22 + 30) }, { text: body, color: useBoard.getState().noteColor });
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [teamId]);

  const capture = (e: ReactPointerEvent) => {
    try {
      vpRef.current!.setPointerCapture(e.pointerId);
    } catch { /* Zeiger schon weg */ }
  };

  const clearVisuals = () => {
    if (marqueeRef.current) marqueeRef.current.hidden = true;
    inkRef.current?.setAttribute('d', '');
    vpRef.current?.classList.remove('panning');
    const st = useBoard.getState();
    if (st.draft || st.guides.length || st.bindTarget) useBoard.setState({ draft: null, guides: [], bindTarget: null });
  };

  const eraseAt = (clientX: number, clientY: number, gesture: Extract<Gesture, { kind: 'erase' }>) => {
    const el = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-id]');
    const it = el?.dataset.id ? useBoard.getState().items[el.dataset.id] : undefined;
    if (!it || (it.type !== 'draw' && it.type !== 'line')) return;
    gesture.undo.unshift({ op: 'put', item: it });
    gesture.redo.push({ op: 'del', id: it.id });
    commit([{ op: 'del', id: it.id }], { history: false });
  };

  const bendGesture = (origin: Item, how: 'segment' | 'insert' | 'point', index: number, p: Pt, e: ReactPointerEvent, dbl: boolean, body: boolean): Gesture => ({
    kind: 'bend', origin, mode: how === 'segment' ? 'segment' : 'point', insert: how === 'insert', index, path: linePath(origin),
    start: p, sx: e.clientX, sy: e.clientY, moved: false, dbl, body,
  });

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Laufendes Gleiten würde sonst beim Ziehen gegen left/top arbeiten
    cancelMotion();
    const st = useBoard.getState();
    const target = e.target as HTMLElement;

    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) {
        g.current = null;
        clearVisuals();
        const [a, b] = [...touches.current.values()];
        pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, view: st.view };
        capture(e);
        return;
      }
    }
    if (g.current || pinch.current) return;

    const p = toWorld(e.clientX, e.clientY);
    pointer.current = p;

    if (e.button === 1 || (e.button === 0 && (st.tool === 'hand' || space.current))) {
      e.preventDefault();
      g.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: st.view.x, vy: st.view.y };
      vpRef.current!.classList.add('panning');
      capture(e);
      return;
    }
    if (e.button !== 0) return;

    const itemEl = target.closest<HTMLElement>('[data-id]');
    const id = itemEl?.dataset.id && st.items[itemEl.dataset.id] ? itemEl.dataset.id : null;

    if (st.tool === 'select') {
      const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle;
      if (handle && id) {
        e.preventDefault();
        const origin = st.items[id];
        const knee = /^(seg|bend)-(\d+)$/.exec(handle);
        if (knee && origin.type === 'line') {
          // Griffe an Linien: in der Mitte eines Stücks (Knick setzen / Stück verschieben) und an Knicken
          const now = performance.now();
          const key = `${id}:${handle}`;
          const dblHandle = lastHandle.current?.key === key && now - lastHandle.current.t < 380;
          lastHandle.current = dblHandle ? null : { key, t: now };
          const how = knee[1] === 'bend' ? 'point' : routeOf(origin) === 'elbow' ? 'segment' : 'insert';
          g.current = bendGesture(origin, how, Number(knee[2]), p, e, dblHandle, false);
          capture(e);
          return;
        }
        g.current = handle === 'a' || handle === 'b' ? { kind: 'lineEnd', end: handle, origin } : { kind: 'resize', handle, origin };
        capture(e);
        return;
      }

      const now = performance.now();
      const prev = last.current;
      const dbl = !!prev && prev.id === (id ?? '') && now - prev.t < 380 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 6;
      last.current = dbl ? null : { id: id ?? '', t: now, x: e.clientX, y: e.clientY };

      if (id) {
        if (st.editingId === id) return; // Bedienung im Element (Text, Video …)
        if (target.closest('[data-interactive]')) {
          if (!st.selection.includes(id)) setSelection([id]);
          if (st.editingId) setEditing(null);
          return;
        }
        const single = st.selection.length === 1 && st.selection[0] === id;
        if (single && target.closest('[data-edit]')) return; // zweiter Klick setzt den Textcursor

        e.preventDefault();
        blurActive();
        if (st.editingId) setEditing(null);
        // Gruppen: Ein Klick auf etwas in einem Rahmen wählt den ganzen Rahmen. Ist er schon gewählt, wählt der nächste Klick
        // das Element darin; Doppelklick bearbeitet es gleich, Strg/Cmd+Klick wählt es direkt.
        const deep = e.ctrlKey || e.metaKey;
        const drill = !deep && !e.shiftKey && inSelectedGroup(id);
        const pick = deep || drill ? id : clickTarget(id);
        const wasSelected = drill || st.selection.includes(pick);
        let sel = st.selection;
        if (e.shiftKey) {
          sel = wasSelected ? sel.filter((x) => x !== pick) : [...sel, pick];
          setSelection(sel);
          if (wasSelected) return;
        } else if (!wasSelected) {
          sel = [pick];
          setSelection(sel);
        }
        // Eine Linie, die an beiden Enden hängt, lässt sich nicht als Ganzes verschieben – Ziehen am Strich biegt sie
        const hit = st.items[id];
        if (hit.type === 'line' && hit.data.from && hit.data.to && sel.length === 1 && sel[0] === id && !e.shiftKey && !deep) {
          const path = linePath(hit);
          g.current = bendGesture(hit, routeOf(hit) === 'elbow' ? 'segment' : 'insert', nearestSegment(path, p), p, e, dbl, true);
          capture(e);
          return;
        }
        const moveIds = withFrameChildren(sel, st.items);
        const origin: Record<string, Pt> = {};
        const bends: Record<string, unknown> = {};
        for (const mid of moveIds) {
          const it = st.items[mid];
          origin[mid] = { x: it.x, y: it.y };
          if (it.type === 'line' && it.data.bends) bends[mid] = it.data.bends;
        }
        g.current = {
          kind: 'move', sx: e.clientX, sy: e.clientY, start: p, ids: moveIds, origin, bends, moved: false,
          clicked: id, pick, drill, wasSelected, shift: e.shiftKey, dbl, box: null, snap: null,
        };
        capture(e);
        return;
      }

      // Leere Fläche
      e.preventDefault();
      blurActive();
      if (st.editingId) setEditing(null);
      if (!e.shiftKey && st.selection.length) setSelection([]);
      g.current = { kind: 'marquee', sx: e.clientX, sy: e.clientY, start: p, base: e.shiftKey ? st.selection : [], dbl };
      capture(e);
      return;
    }

    e.preventDefault();
    blurActive();
    switch (st.tool) {
      case 'pen': {
        const color = ink(st.penColor);
        const size = st.marker ? st.penSize * 4 : st.penSize;
        g.current = { kind: 'draw', pts: [p.x, p.y], size, marker: st.marker, color: st.penColor };
        const path = inkRef.current!;
        path.style.fill = color;
        path.style.opacity = st.marker ? '0.42' : '1';
        path.setAttribute('d', strokePath([p.x, p.y], size, st.marker));
        capture(e);
        break;
      }
      case 'eraser': {
        const gesture: Extract<Gesture, { kind: 'erase' }> = { kind: 'erase', undo: [], redo: [] };
        g.current = gesture;
        eraseAt(e.clientX, e.clientY, gesture);
        capture(e);
        break;
      }
      case 'note':
        addItem('note', { x: p.x - 100, y: p.y - 80, w: 200, h: 160 }, { text: '', color: st.noteColor }, { edit: true });
        break;
      case 'text':
        addItem('text', { x: p.x, y: p.y - 16, w: 320, h: 32 }, { text: '', size: 24, color: 'auto' }, { edit: true });
        break;
      case 'entity': {
        const fields = [
          { id: Math.random().toString(36).slice(2, 10), name: 'id', type: 'INT', pk: true },
          { id: Math.random().toString(36).slice(2, 10), name: 'name', type: 'VARCHAR(100)' },
        ];
        addItem('entity', { x: p.x - 130, y: p.y - 20, w: 260, h: entityHeight(fields.length) }, { name: '', color: 'blue', fields }, { edit: true });
        break;
      }
      case 'checklist':
        addItem('checklist', { x: p.x - 140, y: p.y - 30, w: 280, h: 130 }, {
          title: i18n.t('board:canvas.checklistTitle'), items: [{ id: Math.random().toString(36).slice(2, 8), text: '', done: false }],
        });
        break;
      case 'shape':
      case 'frame':
      case 'line':
      case 'arrow':
        {
          const from = st.tool === 'line' || st.tool === 'arrow' ? findTarget(st, p, new Set()) : null;
          // Beginnt der Pfeil auf einer Zeile einer Tabelle, setzt er genau dort an (Schlüssel → Schlüssel)
          const fromField = from ? fieldAt(st.items[from], p.y) : null;
          g.current = { kind: 'create', tool: st.tool, start: p, id: '', from, fromField };
        }
        capture(e);
        break;
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && touches.current.size >= 2) {
      const [a, b] = [...touches.current.values()];
      const p0 = pinch.current;
      const r = vpRef.current!.getBoundingClientRect();
      const k = clamp((p0.view.k * Math.hypot(a.x - b.x, a.y - b.y)) / p0.d, MIN_ZOOM, MAX_ZOOM);
      const wx = (p0.cx - r.left - p0.view.x) / p0.view.k;
      const wy = (p0.cy - r.top - p0.view.y) / p0.view.k;
      setView({ k, x: (a.x + b.x) / 2 - r.left - wx * k, y: (a.y + b.y) / 2 - r.top - wy * k });
      return;
    }

    const p = toWorld(e.clientX, e.clientY);
    pointer.current = p;
    sendCursor(p);
    const gesture = g.current;
    const st = useBoard.getState();
    if (!gesture) {
      const hover = st.tool === 'line' || st.tool === 'arrow' ? findTarget(st, p, new Set()) : null;
      if (st.bindTarget !== hover) useBoard.setState({ bindTarget: hover });
      return;
    }

    switch (gesture.kind) {
      case 'pan':
        setView({ ...st.view, x: gesture.vx + e.clientX - gesture.sx, y: gesture.vy + e.clientY - gesture.sy });
        break;

      case 'move': {
        if (!gesture.moved) {
          if (Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) < 4) return;
          gesture.moved = true;
          const moving = new Set(gesture.ids);
          const boxItems = gesture.ids.map((id) => st.items[id]).filter((it) => it && !(it.type === 'line' && (it.data.from || it.data.to)));
          gesture.box = bboxOf(boxItems);
          gesture.snap = buildSnap(st.items, st.ids, moving, st.view);
        }
        let dx = p.x - gesture.start.x;
        let dy = p.y - gesture.start.y;
        // Einrasten an Kanten und Mitten anderer Elemente (Strg hält es kurz an)
        if (gesture.box && gesture.snap && !e.ctrlKey && !e.metaKey) {
          const r = snapMove(gesture.box, dx, dy, gesture.snap, 6 / st.view.k);
          dx = r.dx;
          dy = r.dy;
          if (r.guides.length || st.guides.length) useBoard.setState({ guides: r.guides });
        } else if (st.guides.length) {
          useBoard.setState({ guides: [] });
        }
        commit(gesture.ids.filter((id) => st.items[id]).map((id): Op => ({
          op: 'patch', id, patch: {
            x: r1(gesture.origin[id].x + dx), y: r1(gesture.origin[id].y + dy),
            // Knicke liegen relativ zur Linie: mit den Werten vom Start wandern sie genau mit
            ...(gesture.bends[id] ? { data: { bends: gesture.bends[id] } } : {}),
          },
        })), { history: false });
        break;
      }

      case 'marquee': {
        const r = vpRef.current!.getBoundingClientRect();
        const m = marqueeRef.current!;
        m.hidden = false;
        m.style.left = `${Math.min(gesture.sx, e.clientX) - r.left}px`;
        m.style.top = `${Math.min(gesture.sy, e.clientY) - r.top}px`;
        m.style.width = `${Math.abs(e.clientX - gesture.sx)}px`;
        m.style.height = `${Math.abs(e.clientY - gesture.sy)}px`;
        const x1 = Math.min(gesture.start.x, p.x), x2 = Math.max(gesture.start.x, p.x);
        const y1 = Math.min(gesture.start.y, p.y), y2 = Math.max(gesture.start.y, p.y);
        const hits = new Set(gesture.base);
        for (const id of st.ids) {
          const it = st.items[id];
          const inside = it.x >= x1 && it.y >= y1 && it.x + it.w <= x2 && it.y + it.h <= y2;
          const touch = it.x < x2 && it.x + it.w > x1 && it.y < y2 && it.y + it.h > y1;
          if (it.type === 'frame' ? inside : touch) hits.add(id);
        }
        const next = [...hits];
        if (next.length !== st.selection.length || next.some((id, i) => st.selection[i] !== id)) setSelection(next);
        break;
      }

      case 'resize': {
        const o = gesture.origin;
        const auto = AUTO_HEIGHT.has(o.type);
        const aspect = KEEP_ASPECT.has(o.type) && !e.shiftKey ? o.w / o.h : null;
        const min = o.type === 'frame' ? 80 : o.type === 'draw' ? 10 : auto ? 80 : 36;
        const r = resizeRect(o, gesture.handle, p, aspect, min);
        const patch: ItemPatch = auto ? { x: r1(r.x), w: r1(r.w) } : { x: r1(r.x), y: r1(r.y), w: r1(r.w), h: r1(r.h) };
        commit([{ op: 'patch', id: o.id, patch }], { history: false });
        if (auto) syncHeight(o.id);
        break;
      }

      case 'lineEnd': {
        const o = gesture.origin;
        const cur = st.items[o.id];
        if (!cur) break;
        let { a, b } = lineEnds(o);
        const other: string | null = (gesture.end === 'a' ? cur.data.to : cur.data.from) ?? null;
        const target = findTarget(st, p, new Set(other ? [o.id, other] : [o.id]));
        if (st.bindTarget !== target) useBoard.setState({ bindTarget: target });
        if (gesture.end === 'a') a = e.shiftKey && !target ? snap45(b, p) : p;
        else b = e.shiftKey && !target ? snap45(a, p) : p;
        const from: string | null = gesture.end === 'a' ? target : (cur.data.from ?? null);
        const to: string | null = gesture.end === 'b' ? target : (cur.data.to ?? null);
        const field = target ? fieldAt(st.items[target], p.y) : null;
        const fromField: string | null = gesture.end === 'a' ? field : (cur.data.fromField ?? null);
        const toField: string | null = gesture.end === 'b' ? field : (cur.data.toField ?? null);
        const bends = bendsOf(o);
        const geo = routeGeometry(st.items, { from, to, route: routeOf(cur), flow: cur.data.flow, bend: cur.data.bend, fromField, toField, bends }, a, b);
        const path = geo.pts || cur.data.pts ? { pts: geo.pts } : {};
        const knees = bends.length ? { bends: relBends(bends, geo) } : {};
        commit([{ op: 'patch', id: o.id, patch: { x: geo.x, y: geo.y, w: geo.w, h: geo.h, data: { a: geo.a, b: geo.b, from, to, fromField, toField, ...path, ...knees } } }], { history: false });
        break;
      }

      case 'bend': {
        if (!gesture.moved) {
          if (Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) < 3) return;
          gesture.moved = true;
        }
        const o = gesture.origin;
        const cur = st.items[o.id];
        if (!cur) break;
        const tol = 7 / st.view.k;
        const P = gesture.path;
        let bends: Pt[];
        if (gesture.mode === 'segment') {
          let dx = p.x - gesture.start.x;
          let dy = p.y - gesture.start.y;
          const k = gesture.index;
          if (k >= P.length - 1) break;
          // Einrasten auf der Höhe anderer Ecken – so wird aus einem Z mit einem Zug wieder eine Gerade
          const horizontal = Math.abs(P[k].y - P[k + 1].y) < 0.5;
          const base = horizontal ? P[k].y : P[k].x;
          const want = base + (horizontal ? dy : dx);
          let best: number | null = null;
          if (!e.ctrlKey && !e.metaKey) {
            for (let i = 0; i < P.length; i++) {
              if (i === k || i === k + 1) continue;
              const c = horizontal ? P[i].y : P[i].x;
              if (Math.abs(c - want) < tol && (best === null || Math.abs(c - want) < Math.abs(best - want))) best = c;
            }
          }
          if (best !== null) {
            if (horizontal) dy = best - base;
            else dx = best - base;
          }
          bends = moveSegment(st.items, o, P, k, dx, dy);
        } else {
          bends = bendsOf(o);
          const j = gesture.insert ? gesture.index : gesture.index - 1;
          const q = { x: p.x, y: p.y };
          // Einrasten: waagrecht oder senkrecht zum Nachbarpunkt – an einem Element auf dessen Mitte, dann setzt
          // die Linie genau in der Mitte der Seite an
          if (!e.ctrlKey && !e.metaKey) {
            const before = gesture.insert ? gesture.index : gesture.index - 1;
            const after = gesture.index + 1;
            const centre = (i: number, id: unknown) => {
              const it = typeof id === 'string' ? st.items[id] : undefined;
              return it ? { x: it.x + it.w / 2, y: it.y + it.h / 2 } : P[i];
            };
            const near = [
              before === 0 ? centre(0, cur.data.from) : P[before],
              after === P.length - 1 ? centre(after, cur.data.to) : P[after],
            ];
            for (const n of near) {
              if (!n) continue;
              if (Math.abs(q.x - n.x) < tol) q.x = n.x;
              if (Math.abs(q.y - n.y) < tol) q.y = n.y;
            }
          }
          if (gesture.insert) bends.splice(j, 0, q);
          else bends[j] = q;
        }
        const ends = lineEnds(cur);
        const geo = routeGeometry(st.items, { ...lineSpec(cur, st.items), bends }, ends.a, ends.b);
        commit([{ op: 'patch', id: o.id, patch: { x: geo.x, y: geo.y, w: geo.w, h: geo.h, data: { a: geo.a, b: geo.b, pts: geo.pts, bends: relBends(bends, geo) } } }], { history: false });
        break;
      }

      case 'draw': {
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
        const list = events.length ? events : [e.nativeEvent];
        const minDist = 1.2 / st.view.k;
        const pts = gesture.pts;
        for (const ev of list) {
          const q = toWorld(ev.clientX, ev.clientY);
          if (Math.hypot(q.x - pts[pts.length - 2], q.y - pts[pts.length - 1]) >= minDist) pts.push(q.x, q.y);
        }
        inkRef.current!.setAttribute('d', strokePath(pts, gesture.size, gesture.marker));
        break;
      }

      case 'create': {
        const s0 = gesture.start;
        if (!gesture.id && Math.hypot(p.x - s0.x, p.y - s0.y) * st.view.k < 4) return;
        gesture.id ||= 'draft';
        if (gesture.tool === 'line' || gesture.tool === 'arrow') {
          const to = findTarget(st, p, new Set(gesture.from ? [gesture.from] : []));
          const end = e.shiftKey && !to ? snap45(s0, p) : p;
          const toField = to ? fieldAt(st.items[to], p.y) : null;
          // Zwischen zwei Tabellen wird daraus eine Beziehung: rechtwinklig, 1 : n, ohne Pfeilspitze
          const relation = !!gesture.from && !!to && st.items[gesture.from]?.type === 'entity' && st.items[to]?.type === 'entity';
          const route = relation ? 'elbow' : st.lineRoute;
          const geo = routeGeometry(st.items, { from: gesture.from, to, route, fromField: gesture.fromField, toField }, s0, end);
          useBoard.setState({
            bindTarget: to,
            draft: {
              id: 'draft', type: 'line', x: geo.x, y: geo.y, w: geo.w, h: geo.h, z: 9e8,
              data: {
                a: geo.a, b: geo.b, from: gesture.from, to, arrow: gesture.tool === 'arrow' && !relation, color: relation ? 'auto' : st.penColor,
                width: relation ? 2 : 3,
                ...(route === 'elbow' ? { route: 'elbow', pts: geo.pts } : {}),
                ...(gesture.fromField ? { fromField: gesture.fromField } : {}),
                ...(toField ? { toField } : {}),
                ...(relation ? { cardA: 'one', cardB: 'zero-many', notation: 'crow' } : {}),
              },
            },
          });
        } else {
          const rect = { x: Math.min(s0.x, p.x), y: Math.min(s0.y, p.y), w: Math.abs(p.x - s0.x), h: Math.abs(p.y - s0.y) };
          useBoard.setState({
            draft: gesture.tool === 'frame'
              ? { id: 'draft', type: 'frame', ...rect, z: 9e8, data: { title: '', color: 'blue' } }
              : { id: 'draft', type: 'shape', ...rect, z: 9e8, data: { kind: st.shapeKind, color: st.penColor, text: '' } },
          });
        }
        break;
      }

      case 'erase':
        eraseAt(e.clientX, e.clientY, gesture);
        break;
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    touches.current.delete(e.pointerId);
    if (pinch.current) {
      if (touches.current.size < 2) pinch.current = null;
      return;
    }
    const gesture = g.current;
    g.current = null;
    if (!gesture) return;
    const st = useBoard.getState();
    const p = toWorld(e.clientX, e.clientY);

    switch (gesture.kind) {
      case 'pan':
        vpRef.current!.classList.remove('panning');
        break;

      case 'move': {
        if (st.guides.length) useBoard.setState({ guides: [] });
        if (!gesture.moved) {
          if (gesture.dbl && !gesture.shift) {
            // Doppelklick geht auch in einer Gruppe direkt aufs Element
            if (st.selection.length !== 1 || st.selection[0] !== gesture.clicked) setSelection([gesture.clicked]);
            activate(gesture.clicked);
          } else if (gesture.drill) setSelection([gesture.clicked]);
          else if (!gesture.shift && gesture.wasSelected && st.selection.length > 1) setSelection([gesture.pick]);
          // Ein Klick auf ein Bild öffnet seine Detail-Leiste
          // (nicht, solange der Claude-Chat offen ist – dort wählt man Bilder aus, um über sie zu sprechen)
          const picked = gesture.drill ? gesture.clicked : gesture.pick;
          if (!gesture.dbl && !gesture.shift && !st.assistant && !st.outline && picked === gesture.clicked && st.items[picked]?.type === 'image') useBoard.setState({ panel: picked });
          break;
        }
        const alive = gesture.ids.filter((id) => st.items[id]);
        const knees = (id: string, v: unknown) => (gesture.bends[id] ? { data: { bends: v ?? null } } : {});
        pushHistory({
          undo: alive.map((id) => ({ op: 'patch', id, patch: { x: gesture.origin[id].x, y: gesture.origin[id].y, ...knees(id, gesture.bends[id]) } })),
          redo: alive.map((id) => ({ op: 'patch', id, patch: { x: st.items[id].x, y: st.items[id].y, ...knees(id, st.items[id].data.bends) } })),
        });
        break;
      }

      case 'marquee':
        marqueeRef.current!.hidden = true;
        if (gesture.dbl && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) < 4) {
          addItem('note', { x: p.x - 100, y: p.y - 80, w: 200, h: 160 }, { text: '', color: st.noteColor }, { edit: true });
        }
        break;

      case 'resize':
      case 'lineEnd': {
        if (st.bindTarget) useBoard.setState({ bindTarget: null });
        const o = gesture.origin;
        const cur = st.items[o.id];
        const sameBinding = (o.data.from ?? null) === (cur?.data.from ?? null) && (o.data.to ?? null) === (cur?.data.to ?? null) &&
          (o.data.fromField ?? null) === (cur?.data.fromField ?? null) && (o.data.toField ?? null) === (cur?.data.toField ?? null);
        if (!cur || (cur.x === o.x && cur.y === o.y && cur.w === o.w && cur.h === o.h && sameBinding)) break;
        const data = (it: Item) => (o.type === 'line'
          ? { data: { a: it.data.a, b: it.data.b, from: it.data.from ?? null, to: it.data.to ?? null, fromField: it.data.fromField ?? null, toField: it.data.toField ?? null, ...(o.data.pts || cur?.data.pts ? { pts: it.data.pts ?? null } : {}), ...(o.data.bends || cur?.data.bends ? { bends: it.data.bends ?? null } : {}) } }
          : {});
        pushHistory({
          undo: [{ op: 'patch', id: o.id, patch: { x: o.x, y: o.y, w: o.w, h: o.h, ...data(o) } }],
          redo: [{ op: 'patch', id: o.id, patch: { x: cur.x, y: cur.y, w: cur.w, h: cur.h, ...data(cur) } }],
        });
        break;
      }

      case 'bend': {
        const o = gesture.origin;
        if (!gesture.moved) {
          if (!gesture.dbl) break;
          if (gesture.body) activate(o.id);
          else if (gesture.mode === 'point' && !gesture.insert) {
            // Doppelklick auf einen Knick nimmt ihn weg
            const bends = bendsOf(o);
            bends.splice(gesture.index - 1, 1);
            commit([{ op: 'patch', id: o.id, patch: { data: { bends: relBends(bends, o) } } }]);
          } else if (gesture.mode === 'segment') clearBends([o.id]);
          break;
        }
        const cur = st.items[o.id];
        if (!cur) break;
        const snap = (it: Item): ItemPatch => ({ x: it.x, y: it.y, w: it.w, h: it.h, data: { a: it.data.a, b: it.data.b, pts: it.data.pts ?? null, bends: it.data.bends ?? null } });
        pushHistory({ undo: [{ op: 'patch', id: o.id, patch: snap(o) }], redo: [{ op: 'patch', id: o.id, patch: snap(cur) }] });
        break;
      }

      case 'draw': {
        inkRef.current!.setAttribute('d', '');
        let pts = gesture.pts;
        while (pts.length > 6000) pts = pts.filter((_, i) => Math.floor(i / 2) % 2 === 0);
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (let i = 0; i < pts.length; i += 2) {
          x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]);
          y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]);
        }
        const pad = gesture.size / 2 + 2;
        const x = x1 - pad;
        const y = y1 - pad;
        const w = r1(x2 - x1 + pad * 2);
        const h = r1(y2 - y1 + pad * 2);
        const item = makeItem('draw', { x, y, w, h }, {
          pts: pts.map((v, i) => r1(v - (i % 2 === 0 ? x : y))),
          color: gesture.color, size: gesture.size, marker: gesture.marker, bw: w, bh: h,
        });
        // Die Tinte war schon zu sehen – kein Einblenden
        commit([{ op: 'put', item }], { enter: false });
        break;
      }

      case 'create': {
        const draft = st.draft;
        useBoard.setState({ draft: null, bindTarget: null });
        if (gesture.tool === 'line' || gesture.tool === 'arrow') {
          if (!draft || Math.hypot(draft.w, draft.h) < 6) break;
          const item = { ...draft, id: makeItem('line', draft, {}).id, z: topZ('line') };
          commit([{ op: 'put', item }], { enter: false });
          useBoard.setState({ selection: [item.id], tool: 'select' });
          break;
        }
        const frame = gesture.tool === 'frame';
        const big = draft && draft.w > 12 && draft.h > 12;
        const rect: Rect = big
          ? { x: draft.x, y: draft.y, w: draft.w, h: draft.h }
          : frame
            ? { x: p.x, y: p.y, w: 720, h: 460 }
            : { x: p.x - 90, y: p.y - 65, w: 180, h: 130 };
        addItem(frame ? 'frame' : 'shape', rect, frame
          ? { title: '', color: 'blue' }
          : { kind: st.shapeKind, color: st.penColor, text: '' }, { edit: frame, enter: !big }); // gezogen: war als Entwurf schon da
        break;
      }

      case 'erase':
        pushHistory({ undo: gesture.undo, redo: gesture.redo });
        break;
    }
  };

  return (
    <div
      ref={vpRef}
      className={cx('viewport', `tool-${tool}`)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => {
        e.preventDefault();
        const at = toWorld(e.clientX, e.clientY);
        const files = [...e.dataTransfer.files];
        if (files.length) {
          void addFiles(teamId, files, at, maxUpload());
          return;
        }
        const raw = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
        const url = looksLikeUrl(raw.split('\n')[0] ?? '');
        if (url) void addLink(url, at);
      }}
    >
      <div ref={worldRef} className="world">
        {ids.map((id) => <ItemView key={id} id={id} />)}
        <DraftLayer />
        <GroupBox />
        <Guides />
        <svg className="ink-live" width="1" height="1"><path ref={inkRef} /></svg>
        <Cursors />
      </div>
      <div ref={marqueeRef} className="marquee" hidden />
    </div>
  );
}
