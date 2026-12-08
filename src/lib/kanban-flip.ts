// Kanban: Karten gleiten, wenn sich die Aufgaben ändern – Statuswechsel live von anderen, von einer KI oder einem
// Webhook, eigenes Ablegen (dann gleiten die Nachbarn), neue Karten blenden ein.
// FLIP: „First“ misst ein Abonnent des Team-Stores. Er läuft synchron in set(), also bevor React die neue Liste
// rendert. „Last/Invert/Play“ folgen im nächsten Animationsbild, wenn React fertig ist.
// Ein Spaltenwechsel läuft über eine Geist-Karte (position: fixed), weil .kb-list mit overflow eine verschobene Karte
// abschneiden würde. Eigenes Modul, eingebunden in main.tsx – Tasks.tsx, team.ts und tasks.css bleiben unverändert.
import { useTeam } from '../state/team.ts';
import { EASE, motionOn } from './motion.ts';
import { planFlip } from './flip-plan.ts';
import type { CardBox } from './flip-plan.ts';

const MOVE_MS = 260;
const ENTER_MS = 160;
/** So lange nach dem Loslassen gilt die gezogene Karte noch als „selbst abgelegt“ (die Antwort des Servers folgt) */
const DRAG_GRACE_MS = 800;

interface Box extends CardBox { w: number; h: number; el: HTMLElement }
interface Ghost { el: HTMLElement; anim: Animation; end: () => void }

let dragged: { id: string; until: number } | null = null;
let scheduled = false;
const anims = new Set<Animation>();
const ghosts = new Map<string, Ghost>();

/** Misst alle Karten. Läuft eine Geist-Karte, zählt ihre jetzige Lage (so setzt eine neue Bewegung dort an). */
function measure(board: HTMLElement): Map<string, Box> {
  const out = new Map<string, Box>();
  const cols = [...board.children];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (const el of board.querySelectorAll<HTMLElement>('[data-task]')) {
    const id = el.dataset.task;
    if (!id) continue;
    const ghost = ghosts.get(id);
    const r = (ghost ? ghost.el : el).getBoundingClientRect();
    const col = el.closest('.kb-col');
    let visible = r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
    if (visible && !ghost) {
      const list = el.closest('.kb-list')?.getBoundingClientRect();
      if (list) visible = r.bottom > list.top && r.top < list.bottom && r.right > list.left && r.left < list.right;
    }
    out.set(id, { x: r.left, y: r.top, w: r.width, h: r.height, col: col ? cols.indexOf(col) : -1, visible, el });
  }
  return out;
}

/** Bricht alles Laufende ab und räumt Geister sofort weg (die Karten stehen danach an ihrem echten Platz). */
function finishAll() {
  const list = [...anims];
  anims.clear();
  for (const a of list) a.cancel();
  const gs = [...ghosts.values()];
  ghosts.clear();
  for (const g of gs) {
    g.anim.cancel();
    g.end();
  }
}

function track(anim: Animation) {
  anims.add(anim);
  anim.onfinish = anim.oncancel = () => anims.delete(anim);
}

/** Spaltenwechsel: eine Kopie fliegt von der alten zur neuen Lage, die echte Karte wartet unsichtbar. */
function flyGhost(id: string, from: Box, to: Box) {
  const ghost = to.el.cloneNode(true) as HTMLElement;
  ghost.classList.remove('kb-flip-hidden', 'dragging');
  ghost.classList.add('kb-flip-ghost');
  ghost.removeAttribute('data-task');
  ghost.removeAttribute('draggable');
  ghost.removeAttribute('tabindex');
  ghost.removeAttribute('role');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, { left: `${from.x}px`, top: `${from.y}px`, width: `${to.w}px`, height: `${to.h}px` });
  document.body.appendChild(ghost);
  to.el.classList.add('kb-flip-hidden');
  const anim = ghost.animate(
    [{ transform: 'none' }, { transform: `translate(${to.x - from.x}px, ${to.y - from.y}px)` }],
    { duration: MOVE_MS, easing: EASE },
  );
  let ended = false;
  const entry: Ghost = {
    el: ghost,
    anim,
    end() {
      if (ended) return;
      ended = true;
      ghost.remove();
      to.el.classList.remove('kb-flip-hidden');
      if (ghosts.get(id) === entry) ghosts.delete(id);
    },
  };
  ghosts.set(id, entry);
  anim.onfinish = anim.oncancel = () => entry.end();
}

function play(board: HTMLElement, before: Map<string, Box>) {
  finishAll();
  if (!board.isConnected || !motionOn()) return;
  const after = measure(board);
  const skip = dragged && performance.now() <= dragged.until ? dragged.id : undefined;
  const plan = planFlip(before, after, { skip });
  for (const m of plan.moves) {
    const now = after.get(m.id)!;
    if (m.cross) flyGhost(m.id, before.get(m.id)!, now);
    else track(now.el.animate([{ transform: `translate(${m.dx}px, ${m.dy}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: EASE }));
  }
  for (const id of plan.enters) track(after.get(id)!.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ENTER_MS, easing: EASE }));
}

if (typeof document !== 'undefined') {
  // Eigenes Ziehen erkennen: Die gezogene Karte liegt beim Loslassen schon an ihrem Platz und gleitet nicht noch einmal
  document.addEventListener('dragstart', (e) => {
    const card = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-task]') : null;
    dragged = card?.dataset.task ? { id: card.dataset.task, until: Infinity } : null;
  }, true);
  document.addEventListener('dragend', () => {
    if (dragged) dragged.until = performance.now() + DRAG_GRACE_MS;
  }, true);

  useTeam.subscribe((s, prev) => {
    if (s.tasks === prev.tasks || scheduled || !motionOn()) return;
    const board = document.querySelector<HTMLElement>('.kb-board');
    if (!board) return; // andere Seite oder andere Ansicht
    const before = measure(board);
    if (!before.size) return; // Erstladen, Teamwechsel
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      play(board, before);
    });
  });
}
