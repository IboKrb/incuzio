// Bewegung auf dem Board – abspielen.
// Der Store markiert, was neu ist (markEntering), und legt Gleitpläne an (armGlides); ItemView ruft im Layout-Effekt
// playEnter/playGlide – nach dem DOM-Commit und vor dem ersten Bild, also ohne Aufblitzen. Immer per el.animate()
// (WAAPI): abbrechbar, ohne React-Rendern, und es folgt der Dokument-Zeitleiste (auch der virtuellen Zeit beim Video).
// Nur transform und opacity. Dieses Modul kennt den Store nicht (bindMotion aus store.ts) – keine Ringabhängigkeit.
import type { Item } from '../../shared/types.ts';
import { EASE, motionOn } from '../lib/motion.ts';
import { ENTER_RUNNING_MAX, enterStyle, trimToVisible, visibleIn } from './motion-plan.ts';
import type { Glide, View, Viewport } from './motion-plan.ts';

interface Bound {
  items: () => Record<string, Item>;
  view: () => View;
  viewport: Viewport;
  /** Ziel eines laufenden flyTo – was erst dort sichtbar wird, blendet etwas später ein */
  flight: () => View | null;
}
let bound: Bound | null = null;
export function bindMotion(b: Bound) {
  bound = b;
}

const ENTER_MS = 220;
const GLIDE_MS = 280;
const LINE_MS = 300;
const FLIGHT_DELAY_MS = 120;
/** Marken und Pläne verfallen nach dieser Zeit – damit nichts Altes bei späteren Änderungen auslöst */
const MARK_MS = 1000;

// ── Marken und Pläne ──
const entering = new Map<string, number>(); // id → verfällt um (performance.now)
interface Batch { plan: Map<string, Glide>; before: Record<string, Item>; trimmed: boolean; until: number }
let batches: Batch[] = [];
let pruneTimer: ReturnType<typeof setTimeout> | undefined;

function schedulePrune() {
  if (pruneTimer !== undefined) return;
  pruneTimer = setTimeout(() => {
    pruneTimer = undefined;
    const now = performance.now();
    for (const [id, until] of entering) if (until < now) entering.delete(id);
    batches = batches.filter((b) => b.until >= now && b.plan.size > 0);
    if (entering.size || batches.length) schedulePrune();
  }, MARK_MS + 50);
}

// ── Laufende Animationen ──
const enters = new Set<Animation>();
/** Gleiten je Element; x/y = Lage, zu der es gleitet (kommt eine andere ohne Plan, wird abgebrochen) */
const glides = new Map<string, { anim: Animation; x: number; y: number }>();

const itemEl = (id: string) => document.querySelector<HTMLElement>(`.world > .item[data-id="${CSS.escape(id)}"]`);

/** Merkt neue IDs zum Einblenden vor. Aufruf vor setState – React rendert erst danach. */
export function markEntering(ids: string[]) {
  if (!ids.length) return;
  const until = performance.now() + MARK_MS;
  for (const id of ids) entering.set(id, until);
  schedulePrune();
}

/** Legt einen Gleitplan an; `before` ist der Stand vor der Änderung (alte Lagen für die Sichtbarkeit). */
export function armGlides(plan: Map<string, Glide>, before: Record<string, Item>) {
  if (!plan.size || !motionOn()) return;
  batches.push({ plan, before, trimmed: false, until: performance.now() + MARK_MS });
  schedulePrune();
}

/** Bricht alle laufenden Board-Animationen ab und verwirft Marken und Pläne. Endzustand = natürlicher Zustand. */
export function cancelMotion() {
  entering.clear();
  batches = [];
  const list = [...enters, ...[...glides.values()].map((g) => g.anim)];
  enters.clear();
  glides.clear();
  for (const anim of list) anim.cancel();
}

/** Im Layout-Effekt von ItemView beim Einhängen: blendet ein, wenn das Element markiert und zu sehen ist. */
export function playEnter(id: string) {
  if (!entering.size) return; // Erstladen von 1000 Elementen: nur diese eine Abfrage
  const until = entering.get(id);
  if (until === undefined) return;
  entering.delete(id);
  if (!bound || until < performance.now() || !motionOn() || enters.size >= ENTER_RUNNING_MAX) return;
  const it = bound.items()[id];
  const el = it && itemEl(id);
  if (!it || !el) return;
  let delay = 0;
  if (!visibleIn(it, bound.view(), bound.viewport)) {
    const target = bound.flight();
    if (!target || !visibleIn(it, target, bound.viewport)) return;
    delay = FLIGHT_DELAY_MS;
  }
  const frames = enterStyle(it.type) === 'pop'
    ? [{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }]
    : [{ opacity: 0 }, { opacity: 1 }];
  const anim = el.animate(frames, { duration: ENTER_MS, easing: EASE, delay, fill: 'backwards' });
  enters.add(anim);
  anim.onfinish = anim.oncancel = () => enters.delete(anim);
}

function takeGlide(id: string): { glide: Glide; batch: Batch } | null {
  const now = performance.now();
  for (let i = batches.length - 1; i >= 0; i--) {
    const b = batches[i];
    if (b.until < now) {
      batches.splice(i, 1);
      continue;
    }
    if (!b.plan.has(id)) continue;
    // Beim ersten Abspielen den ganzen Plan gegen die Ansicht prüfen (nach fitView/flyTo steht sie schon)
    if (!b.trimmed && bound) {
      b.trimmed = true;
      const items = bound.items();
      const target = bound.flight();
      const views = target ? [bound.view(), target] : [bound.view()];
      b.plan = trimToVisible(b.plan, (x) => b.before[x], (x) => items[x], views, bound.viewport);
      if (!b.plan.has(id)) return null;
    }
    const glide = b.plan.get(id)!;
    b.plan.delete(id);
    if (!b.plan.size) batches.splice(i, 1);
    return { glide, batch: b };
  }
  return null;
}

/** Im Layout-Effekt von ItemView bei jeder Änderung des Elements: gleitet nach Plan, sonst bricht es altes Gleiten ab. */
export function playGlide(id: string) {
  if (!batches.length && !glides.size) return; // der Normalfall: nichts zu tun
  const found = takeGlide(id);
  const it = bound?.items()[id];
  const running = glides.get(id);
  if (!found) {
    // Neue Lage ohne Plan (z. B. jemand zieht weiter): nicht gegen left/top anarbeiten
    if (running && (!it || it.x !== running.x || it.y !== running.y)) {
      glides.delete(id);
      running.anim.cancel();
    }
    return;
  }
  if (!it || !motionOn()) return;
  const el = itemEl(id);
  if (!el) return;
  const { glide } = found;
  let anim: Animation;
  if (glide.kind === 'move') {
    const dx = glide.fromX - it.x;
    const dy = glide.fromY - it.y;
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    // Versatz in Board-Koordinaten: das Element liegt in .world, das selbst skaliert ist
    anim = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: EASE });
  } else if (glide.kind === 'soft') {
    anim = el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: GLIDE_MS, easing: EASE });
  } else {
    // Pfeile haben sofort ihre neue Form: unsichtbar, solange die Kästen gleiten, dann weich zurück
    anim = el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6, easing: EASE }, { opacity: 1 }], { duration: LINE_MS, easing: 'linear' });
  }
  running?.anim.cancel();
  const entry = { anim, x: it.x, y: it.y };
  glides.set(id, entry);
  anim.onfinish = anim.oncancel = () => {
    if (glides.get(id) === entry) glides.delete(id);
  };
}
