// Ausgang für Leisten: Beim Schließen bleibt die Komponente noch `ms` lang eingehängt und bekommt `leaving`
// (CSS .leaving spielt panel-out). Ohne Bewegung (motionOn) wird sofort ausgehängt. Gezählt wird mit einem Timer,
// nicht mit animationend – bei reduzierter Bewegung (0,01 ms) feuert das unzuverlässig.
import { useEffect, useState } from 'react';
import { motionOn } from './motion.ts';

export function usePresence(open: boolean, ms: number): { mounted: boolean; leaving: boolean } {
  const [state, setState] = useState({ mounted: open, leaving: false });
  // Während des Renderns angleichen (React rendert sofort neu) – so gibt es kein Bild mit falschem Zustand
  if (open && (!state.mounted || state.leaving)) setState({ mounted: true, leaving: false });
  else if (!open && state.mounted && !state.leaving) setState(motionOn() ? { mounted: true, leaving: true } : { mounted: false, leaving: false });
  useEffect(() => {
    if (!state.leaving) return;
    const timer = setTimeout(() => setState({ mounted: false, leaving: false }), ms);
    return () => clearTimeout(timer);
  }, [state.leaving, ms]);
  return state;
}
