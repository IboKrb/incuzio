// Abspielen: Ein Ablauf oder eine Tour lässt sich Schritt für Schritt durchgehen.
// Die Reihenfolge ergibt sich aus den Pfeilen (vom Anfang den Pfeilen nach) – ohne Pfeile aus der Lage (von oben links
// nach unten rechts). Zu jedem Schritt zeigt eine Karte Name, Beschreibung, Felder und die Code-Stellen; die Ansicht
// fliegt zum Element. Eine KI kann solche Abläufe und Touren zeichnen (create_diagram), ein Mensch geht sie hier durch.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, CornerDownRight, FileCode, PanelRight, Play, X } from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { clip, firstLine, playOrder, stepLabel } from '../../shared/play.ts';
import type { PlayStep } from '../../shared/play.ts';
import { findKind, findRelation, itemCodePaths, propsByName } from '../../shared/structure.ts';
import { cx } from '../lib/util.ts';
import { optionKey } from '../lib/option-label.ts';
import { useTeam } from '../state/team.ts';
import { i18n } from '../i18n/index.ts';
import { toast } from '../ui.tsx';
import { flyTo, useBoard } from './store.ts';

function Player({ steps, onClose }: { steps: PlayStep[]; onClose: () => void }) {
  const { t } = useTranslation(['board', 'common', 'structure']);
  const [idx, setIdx] = useState(0);
  const items = useBoard((s) => s.items);
  const structure = useTeam((s) => s.structure);
  const step = steps[Math.min(idx, steps.length - 1)];
  const item = items[step.id] as Item | undefined;
  const go = useCallback((i: number) => setIdx(Math.max(0, Math.min(steps.length - 1, i))), [steps.length]);

  // Zum Schritt fliegen und ihn auswählen
  useEffect(() => {
    if (!useBoard.getState().items[step.id]) return;
    useBoard.setState({ selection: [step.id], editingId: null, tool: 'select' });
    flyTo([step.id]);
  }, [step.id]);

  // Pfeiltasten und Esc – vor dem Board abfangen, das mit Pfeiltasten sonst die Auswahl verschiebt
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') go(idx + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(idx - 1);
      else if (e.key === 'Escape') onClose();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [idx, go, onClose]);

  const kind = item ? findKind(structure, item.data.role) : undefined;
  const fields = useMemo(() => {
    if (!item || !kind) return [];
    const byName = propsByName(kind, item.data.props);
    // Auswahl-Werte der Vorlagen ('entschieden' …) in der Sprache der Oberfläche; gespeichert bleibt der Rohwert
    const show = (f: (typeof kind.fields)[number], v: string) => {
      const key = optionKey(f, v);
      return key ? t(key) : v;
    };
    return kind.fields.filter((f) => f.type !== 'code' && byName[f.name]).slice(0, 4).map((f) => ({ name: f.name, value: show(f, byName[f.name]) }));
  }, [item, kind, t]);
  const code = item ? itemCodePaths(structure, item.data) : [];
  const title = item ? stepLabel(item) || t('player.unnamed') : t('player.missing');
  // Beschreibung: das eigene Feld, sonst der Text nach der ersten Zeile
  const rest = item && typeof item.data.text === 'string' && !firstLine(item.data.title) ? item.data.text.trim().split('\n').slice(1).join('\n').trim() : item && firstLine(item.data.title) && typeof item.data.text === 'string' ? item.data.text.trim() : '';
  const desc = (item && typeof item.data.desc === 'string' && item.data.desc.trim()) || rest;
  const branches = step.next.filter((n) => steps.some((s) => s.id === n.to));

  return createPortal(
    <div className="fp" role="dialog" aria-label={t('player.label')}>
      <div className="fp-progress" aria-hidden="true"><i style={{ width: `${((idx + 1) / steps.length) * 100}%` }} /></div>
      <header>
        <span className="fp-count">{t('player.step', { n: idx + 1, total: steps.length })}</span>
        {kind && <span className="chip">{kind.name}</span>}
        <button type="button" className="btn icon sm ghost" onClick={() => useBoard.setState({ panel: step.id, assistant: false })} title={t('player.openDetails')} aria-label={t('player.openDetailsShort')} disabled={!item}><PanelRight size={15} /></button>
        <button type="button" className="btn icon sm ghost" onClick={onClose} title={t('player.stop')} aria-label={t('player.stopLabel')}><X size={15} /></button>
      </header>
      <h3>{title}</h3>
      {desc && <p className="fp-desc">{clip(desc, 700)}</p>}
      {fields.length > 0 && <dl className="fp-fields">{fields.map((f) => <div key={f.name}><dt>{f.name}</dt><dd>{clip(f.value, 300)}</dd></div>)}</dl>}
      {code.length > 0 && <p className="fp-code"><FileCode size={13} />{code.slice(0, 6).map((p) => <code key={p}>{p}</code>)}</p>}
      {branches.length > 1 && (
        <div className="fp-branches">
          <span className="faint">{t('player.branches')}</span>
          {branches.map((b) => {
            const target = items[b.to];
            return (
              <button key={b.to} type="button" onClick={() => go(steps.findIndex((s) => s.id === b.to))}>
                <CornerDownRight size={13} />{b.label && <b>{clip(b.label, 30)}</b>}<span>{target ? stepLabel(target) || t('player.unnamed') : '?'}</span>
              </button>
            );
          })}
        </div>
      )}
      {branches.length === 1 && branches[0].label && <p className="fp-via faint"><CornerDownRight size={13} />{t('player.via', { label: clip(branches[0].label, 60) })}</p>}
      <footer>
        <button type="button" className="btn sm" onClick={() => go(idx - 1)} disabled={idx === 0}><ChevronLeft size={15} />{t('common:actions.back')}</button>
        <span className="faint fp-hint">{t('player.keysHint')}</span>
        {idx < steps.length - 1
          ? <button type="button" className="btn sm primary" onClick={() => go(idx + 1)}>{t('common:actions.next')}<ChevronRight size={15} /></button>
          : <button type="button" className="btn sm primary" onClick={onClose}>{t('common:actions.done')}</button>}
      </footer>
    </div>,
    document.body,
  );
}

/** Knopf im Board-Kopf: spielt die Auswahl (Rahmen, Startelement) oder das ganze Board Schritt für Schritt ab. */
export function PlayButton() {
  const { t } = useTranslation('board');
  const [steps, setSteps] = useState<PlayStep[] | null>(null);
  // Nach dem Klick schweigt der Tooltip, bis der Zeiger den Knopf verlässt – sonst stünde „Abspielen: …“ weiter über
  // dem laufenden Abspielen. Läuft es, sagt der Tooltip, wie man es beendet.
  const [tipOff, setTipOff] = useState(false);
  function start() {
    const s = useBoard.getState();
    const structure = useTeam.getState().structure;
    const order = playOrder(s.items, s.selection, (line) => findRelation(structure, line.data.role)?.name ?? '');
    if (order.length < 2) {
      toast(i18n.t('board:player.tooFew'), 'info', 5200);
      return;
    }
    setSteps(order);
  }
  return (
    <>
      <button
        className={cx('tool-btn', steps && 'on')}
        onClick={() => {
          setTipOff(true);
          if (steps) setSteps(null);
          else start();
        }}
        onPointerLeave={() => setTipOff(false)}
        aria-label={t('player.label')} aria-pressed={!!steps}
        data-tip={tipOff ? undefined : steps ? t('player.stop') : t('player.tip')} data-tip-pos="bottom"
      >
        <Play size={18} />
      </button>
      {steps && <Player steps={steps} onClose={() => setSteps(null)} />}
    </>
  );
}
