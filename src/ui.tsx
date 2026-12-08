import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import {
  BookOpen, Box, Briefcase, Brush, Bug, CalendarDays, Castle, ChartColumn, CircleAlert, CircleCheck, Clapperboard, CodeXml, Compass,
  Dices, Flame, Gamepad2, Gem, Ghost, GraduationCap, House, Info, Layers, Lightbulb, Map as MapIcon, Megaphone, Mountain, Music, NotebookPen, Palette,
  Presentation, Puzzle, Rocket, Scroll, Skull, Sparkles, Swords, Target, Trophy, Users, WandSparkles, X, Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cx, hueLabel, HUES, initials, pastel } from './lib/util.ts';
import { i18n } from './i18n/index.ts';
import { useAuth } from './state/auth.ts';
import { useTeam } from './state/team.ts';

// ───────── Avatar ─────────
/** Profilbild einer Person: das eigene oder das eines Mitglieds im geöffneten Team (null = keins). */
function useAvatarOf(userId: string | null | undefined): string | null {
  const isMe = useAuth((s) => !!userId && s.me?.id === userId);
  const mine = useAuth((s) => s.me?.avatar ?? null);
  const theirs = useTeam((s) => (userId ? s.members.find((m) => m.userId === userId)?.avatar ?? null : null));
  return isMe ? mine : theirs;
}

/**
 * Runder Avatar. Mit `userId` sucht er das Profilbild der Person selbst heraus; `src` gibt ein Bild fest vor
 * (null = ausdrücklich keins). Ohne Bild stehen die Anfangsbuchstaben auf der Farbe der Person.
 */
export function Avatar({ name, color, size = 28, title, userId, src }: {
  name: string; color: string; size?: number; title?: string; userId?: string | null; src?: string | null;
}) {
  const found = useAvatarOf(src === undefined ? userId : null);
  const url = src === undefined ? found : src;
  const [broken, setBroken] = useState<string | null>(null);
  const image = url && broken !== url ? url : null;
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: image ? 'var(--surface-3)' : color, fontSize: Math.round(size * 0.4) }}
      title={title ?? name}
    >
      {image ? <img src={image} alt="" draggable={false} onError={() => setBroken(image)} /> : initials(name)}
    </span>
  );
}

/** Zeichen eines Teams: sein Bild, sonst ein Icon auf seiner Farbe, sonst die Anfangsbuchstaben. */
export function TeamBadge({ team, size = 44 }: { team: { name: string; icon: string; color: string; avatar: string | null }; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  const image = team.avatar && broken !== team.avatar ? team.avatar : null;
  const Icon = team.icon ? BOARD_ICONS[team.icon] : undefined;
  return (
    <span
      className="team-badge"
      style={{
        width: size, height: size, borderRadius: Math.round(size * 0.27), fontSize: Math.round(size * 0.37),
        ...(image ? { background: 'var(--surface-3)' } : team.color ? { background: pastel(team.color), color: '#1d1c16' } : {}),
      }}
    >
      {image ? <img src={image} alt="" draggable={false} onError={() => setBroken(image)} /> : Icon ? <Icon size={Math.round(size * 0.5)} /> : initials(team.name)}
    </span>
  );
}

// ───────── Modal ─────────
export function Modal({
  title, onClose, children, footer, width = 480,
}: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  const { t } = useTranslation('common');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return createPortal(
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="btn icon ghost" onClick={onClose} aria-label={t('actions.close')}>
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ───────── Menü ─────────
export function Menu({
  button, label, children, align = 'right', up = false, className = 'btn icon ghost',
}: { button: ReactNode; label: string; children: ReactNode; align?: 'left' | 'right'; up?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <button
        className={className}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setOpen((o) => !o);
        }}
      >
        {button}
      </button>
      {open && (
        <div className={cx('menu', align === 'left' && 'left', up && 'up')} role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  icon, children, onClick, danger,
}: { icon?: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      className={cx('menu-item', danger && 'danger')}
      role="menuitem"
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
    >
      {icon}
      {children}
    </button>
  );
}

// ───────── Toasts ─────────
interface Toast { id: number; text: string; kind: 'info' | 'ok' | 'error'; progress?: number }
const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let toastId = 0;

/** Zeigt eine kurze Meldung. ms = 0 lässt sie stehen, bis dismissToast aufgerufen wird. */
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3600): number {
  const id = ++toastId;
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
  if (ms > 0) setTimeout(() => dismissToast(id), ms);
  return id;
}
export function updateToast(id: number, patch: Partial<Omit<Toast, 'id'>>) {
  useToasts.setState((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
}
export function dismissToast(id: number) {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}
export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return createPortal(
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cx('toast', t.kind)}>
          {t.kind === 'error' ? <CircleAlert size={16} /> : t.kind === 'ok' ? <CircleCheck size={16} /> : <Info size={16} />}
          <span>{t.text}</span>
          {t.progress !== undefined && (
            <span className="bar">
              <i style={{ width: `${Math.round(t.progress * 100)}%` }} />
            </span>
          )}
        </div>
      ))}
    </div>,
    document.body,
  );
}

// ───────── Bestätigen ─────────
/**
 * link: optionaler Verweis unter dem Text (öffnet in neuem Tab), z. B. die Datenschutzerklärung.
 * warning: roter Kasten über dem Text – für Schritte, die Daten endgültig löschen.
 * hint: leiser Satz unter dem Text (z. B. ein Weg, der nichts löscht).
 * focusCancel: „Abbrechen“ statt des Bestätigungs-Knopfs bekommt den Fokus – ein versehentliches Enter löscht dann nichts.
 */
interface ConfirmOptions {
  title: string; text?: string; confirmLabel?: string; danger?: boolean; link?: { href: string; label: string };
  warning?: string; hint?: string; focusCancel?: boolean;
}
const useConfirm = create<{ current: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null }>(() => ({ current: null }));

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => useConfirm.setState({ current: { ...options, resolve } }));
}
export function ConfirmHost() {
  const { t } = useTranslation('common');
  const current = useConfirm((s) => s.current);
  if (!current) return null;
  const done = (ok: boolean) => {
    current.resolve(ok);
    useConfirm.setState({ current: null });
  };
  return (
    <Modal
      title={current.title}
      onClose={() => done(false)}
      width={420}
      footer={
        <>
          <button className="btn ghost" onClick={() => done(false)} autoFocus={!!current.focusCancel}>{t('actions.cancel')}</button>
          <button className={cx('btn', current.danger ? 'danger' : 'primary')} onClick={() => done(true)} autoFocus={!current.focusCancel}>
            {current.confirmLabel ?? t('actions.ok')}
          </button>
        </>
      }
    >
      {current.warning && (
        <p className="confirm-warning" role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{current.warning}</span></p>
      )}
      {current.text && <p className="muted">{current.text}</p>}
      {current.hint && <p className="confirm-hint">{current.hint}</p>}
      {current.link && (
        <p className="confirm-link">
          <a href={current.link.href} target="_blank" rel="noopener noreferrer">{current.link.label}</a>
        </p>
      )}
    </Modal>
  );
}

// ───────── Farben ─────────
export function HuePicker({ value, onChange, hues = HUES }: { value: string; onChange: (hue: string) => void; hues?: readonly string[] }) {
  const { t } = useTranslation('common');
  return (
    <div className="hue-row" role="radiogroup" aria-label={t('ui.color')}>
      {hues.map((h) => (
        <button
          key={h}
          type="button"
          role="radio"
          aria-checked={value === h}
          aria-label={hueLabel(h)}
          className={cx('hue-dot', value === h && 'on')}
          style={{ background: pastel(h) }}
          onClick={() => onChange(h)}
        />
      ))}
    </div>
  );
}

// ───────── Bereichs-Icons ─────────
export const BOARD_ICONS: Record<string, LucideIcon> = {
  map: MapIcon, briefcase: Briefcase, calendar: CalendarDays, chart: ChartColumn, target: Target, bulb: Lightbulb, rocket: Rocket,
  users: Users, presentation: Presentation, megaphone: Megaphone, book: BookOpen, school: GraduationCap, house: House, code: CodeXml,
  bug: Bug, layers: Layers, palette: Palette, brush: Brush, film: Clapperboard, music: Music, sparkles: Sparkles, compass: Compass,
  puzzle: Puzzle, box: Box, trophy: Trophy, flame: Flame, zap: Zap, gem: Gem, mountain: Mountain,
  gamepad: Gamepad2, swords: Swords, scroll: Scroll, castle: Castle, ghost: Ghost, skull: Skull, wand: WandSparkles, dice: Dices,
  notebook: NotebookPen,
};
/** Name eines Symbols aus BOARD_ICONS für Screenreader und Tooltips (common:boardIcon.*); unbekannte IDs bleiben, wie sie sind. */
export function boardIconLabel(name: string): string {
  const key = `common:boardIcon.${name}`;
  return i18n.exists(key as never) ? String(i18n.t(key as never)) : name;
}
export function BoardIcon({ name, size = 18 }: { name: string; size?: number }) {
  const Icon = BOARD_ICONS[name] ?? MapIcon;
  return <Icon size={size} />;
}

export function Spinner() {
  const { t } = useTranslation('common');
  return <span className="spinner" role="progressbar" aria-label={t('ui.loading')} />;
}

// ───────── Theme ─────────
type Theme = 'dark' | 'light';
function readTheme(): Theme {
  try {
    const t = localStorage.getItem('qb-theme');
    if (t === 'light' || t === 'dark') return t;
  } catch { /* kein Speicherzugriff */ }
  return 'dark';
}
export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: readTheme(),
  toggle() {
    const theme: Theme = get().theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('qb-theme', theme);
    } catch { /* egal */ }
    set({ theme });
  },
}));
document.documentElement.dataset.theme = readTheme();
