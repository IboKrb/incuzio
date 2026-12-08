// Bewegung: ein gemeinsamer Schalter für alle Animationen der App.
// Abgeschaltet wird durch den Wunsch des Systems (prefers-reduced-motion), durch den Schalter „Bewegung reduzieren“ im
// Benutzermenü (localStorage 'qb-motion', gespiegelt als <html data-motion="reduce">) und im verdeckten Tab.
// Die CSS-Regel für reduzierte Bewegung (base.css, motion.css) wirkt nicht auf el.animate() – jede JS-Animation fragt
// deshalb selbst motionOn().
import { create } from 'zustand';

/** Ruhig und matt: weich zum Stehen, ohne Überschwingen (alle y-Werte in [0, 1]). Wie --ease-calm in motion.css. */
export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

const KEY = 'qb-motion';
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function readPref(): boolean {
  try {
    return localStorage.getItem(KEY) === 'reduce';
  } catch {
    return false;
  }
}

function apply(reduced: boolean) {
  if (typeof document === 'undefined') return;
  if (reduced) document.documentElement.dataset.motion = 'reduce';
  else delete document.documentElement.dataset.motion;
}

export const useMotion = create<{
  /** Schalter in der App */
  reduced: boolean;
  /** Das System wünscht weniger Bewegung (dann ist der Schalter gesperrt) */
  system: boolean;
  toggle: () => void;
}>((set, get) => ({
  reduced: readPref(),
  system: !!mq?.matches,
  toggle() {
    const reduced = !get().reduced;
    apply(reduced);
    try {
      if (reduced) localStorage.setItem(KEY, 'reduce');
      else localStorage.removeItem(KEY);
    } catch { /* kein Speicherzugriff – gilt dann bis zum Neuladen */ }
    set({ reduced });
  },
}));

mq?.addEventListener?.('change', (e) => useMotion.setState({ system: e.matches }));
// In einem anderen Tab umgeschaltet: hier mitziehen
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    const reduced = readPref();
    apply(reduced);
    useMotion.setState({ reduced });
  });
}
apply(readPref());

/** Darf sich gerade etwas bewegen? Systemwunsch, App-Schalter und verdeckter Tab schalten ab. */
export function motionOn(): boolean {
  if (typeof document === 'undefined' || document.hidden) return false;
  return !(mq?.matches || document.documentElement.dataset.motion === 'reduce');
}
