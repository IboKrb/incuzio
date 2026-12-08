// „Hier arbeite ich gerade“ in der App: Markierungen auf dem Board, in der Detail-Leiste, im Board-Kopf und an
// Aufgabenkarten. Sie sind ein Signal für Menschen und KIs, keine Sperre, und laufen von selbst ab.
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, Hammer, X } from 'lucide-react';
import type { WorkMark } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/util.ts';
import { i18n } from '../i18n/index.ts';
import { fmtTime } from '../i18n/format.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { Modal, toast } from '../ui.tsx';
import { useBoard } from './store.ts';

/** Wählbare Dauer einer Markierung in Minuten */
const DURATIONS = [30, 60, 120, 240, 480] as const;
const durationLabel = (minutes: number) =>
  minutes < 60 ? i18n.t('items:marks.minutes', { count: minutes }) : i18n.t('items:marks.hours', { count: minutes / 60 });
const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

const MarkIcon = ({ mark, size }: { mark: WorkMark; size: number }) => (mark.ai ? <Bot size={size} /> : <Hammer size={size} />);
// Wird beim Zeichnen aufgerufen; die Eltern (Element, Aufgabenkarte) zeichnen bei einem Sprachwechsel neu
const tip = (m: WorkMark) => i18n.t('items:marks.tip', { actor: m.actor, note: m.note, time: fmtTime(m.expiresAt) });

/** Kleines Schild unter einem Element auf dem Board, wenn jemand daran arbeitet. */
export function MarkChip({ itemId }: { itemId: string }) {
  const mark = useTeam((s) => s.marks.find((m) => m.itemId === itemId));
  if (!mark) return null;
  return <span className={cx('item-mark', mark.ai && 'ai')} title={tip(mark)}><MarkIcon mark={mark} size={11} />{mark.actor}</span>;
}

/** Schild an einer Aufgabenkarte. */
export function TaskMarkChip({ taskId }: { taskId: string }) {
  const mark = useTeam((s) => s.marks.find((m) => m.taskId === taskId));
  if (!mark) return null;
  return <span className={cx('chip', 'kb-mark', mark.ai && 'ai')} title={tip(mark)}><MarkIcon mark={mark} size={12} />{mark.actor}</span>;
}

/** Name eines markierten Elements im aktuellen Bereich (für die Liste im Board-Kopf). */
function itemName(id: string): string | null {
  const it = useBoard.getState().items[id];
  if (!it) return null;
  const raw = [it.data.title, it.data.name, it.data.text].find((v) => typeof v === 'string' && v.trim());
  return raw ? String(raw).trim().split('\n')[0].slice(0, 50) : it.type === 'frame' ? i18n.t('items:type.frame') : i18n.t('items:marks.item');
}

function MarkList({ marks, showWhere = false }: { marks: WorkMark[]; showWhere?: boolean }) {
  const { t } = useTranslation('items');
  const me = useAuth((s) => s.me)!;
  const team = useTeam((s) => s.team)!;
  const admin = team.myRole !== 'member';
  async function end(m: WorkMark) {
    try {
      const d = await api.del<{ marks: WorkMark[] }>(`/teams/${team.id}/marks/${m.id}`);
      useTeam.setState({ marks: d.marks });
    } catch (err) {
      toast(errText(err, i18n.t('items:marks.failed')), 'error');
    }
  }
  return (
    <ul className="mark-list">
      {marks.map((m) => {
        const where = showWhere && m.itemId ? itemName(m.itemId) : null;
        return (
          <li key={m.id}>
            <span className={cx('mark-ico', m.ai && 'ai')}><MarkIcon mark={m} size={13} /></span>
            <div className="mark-main">
              <span><b>{m.actor}</b> {m.note}</span>
              <small>
                {where && <button type="button" className="link-btn" onClick={() => useBoard.setState({ selection: [m.itemId!], panel: m.itemId! })}>{t('marks.quoted', { name: where })}</button>}
                {where ? ' · ' : showWhere ? `${t('marks.wholeBoard')} · ` : ''}{t('marks.until', { time: fmtTime(m.expiresAt) })}
              </small>
            </div>
            {(m.userId === me.id || admin) && (
              <button type="button" className="btn icon sm ghost" onClick={() => end(m)} aria-label={t('marks.endAria')} title={m.userId === me.id ? t('marks.end') : t('marks.removeAsAdmin')}>
                <X size={14} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function MarkForm({ target, onDone }: { target: { boardId?: string; itemId?: string; taskId?: string }; onDone?: () => void }) {
  const { t } = useTranslation('items');
  const team = useTeam((s) => s.team)!;
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState(120);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    setBusy(true);
    try {
      const d = await api.post<{ marks: WorkMark[] }>(`/teams/${team.id}/marks`, { ...target, note: note.trim(), minutes });
      useTeam.setState({ marks: d.marks });
      setNote('');
      toast(t('marks.marked'), 'ok');
      onDone?.();
    } catch (err) {
      toast(errText(err, t('marks.markFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="mark-form" onSubmit={submit}>
      <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('marks.notePlaceholder')} maxLength={200} autoFocus aria-label={t('marks.noteAria')} />
      <div className="mark-form-row">
        <select className="select" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label={t('marks.durationAria')}>
          {DURATIONS.map((v) => <option key={v} value={v}>{durationLabel(v)}</option>)}
        </select>
        <button className="btn small primary" disabled={busy || !note.trim()}><Hammer size={14} />{t('marks.mark')}</button>
      </div>
    </form>
  );
}

/** In der Detail-Leiste: wer an diesem Element arbeitet, und selbst markieren. */
export function WorkBox({ boardId, itemId }: { boardId: string; itemId: string }) {
  const { t } = useTranslation('items');
  const marks = useTeam((s) => s.marks);
  const here = marks.filter((m) => m.boardId === boardId && m.itemId === itemId);
  const [open, setOpen] = useState(false);
  return (
    <div className={cx('work-box', here.length > 0 && 'on')}>
      {here.length > 0 && <MarkList marks={here} />}
      {open ? (
        <MarkForm target={{ boardId, itemId }} onDone={() => setOpen(false)} />
      ) : (
        <button type="button" className="btn ghost small" onClick={() => setOpen(true)} title={t('marks.workHereHint')}>
          <Hammer size={14} />{t('marks.workHere')}
        </button>
      )}
    </div>
  );
}

/** Knopf im Board-Kopf: wer in diesem Bereich gerade arbeitet, und den ganzen Bereich markieren. */
export function BoardMarksButton({ boardId }: { boardId: string }) {
  const { t } = useTranslation('items');
  const marks = useTeam((s) => s.marks);
  const here = marks.filter((m) => m.boardId === boardId);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={cx('tool-btn', 'marks-btn', here.length > 0 && 'on')}
        onClick={() => setOpen(true)}
        aria-label={t('marks.whoAria')}
        data-tip={here.length ? t('marks.activeTip', { n: here.length }) : t('marks.markTip')}
        data-tip-pos="bottom"
      >
        <Hammer size={17} />
        {here.length > 0 && <span className="marks-count">{here.length}</span>}
      </button>
      {open && (
        <Modal title={t('marks.modalTitle')} onClose={() => setOpen(false)} width={520}>
          <p className="muted mark-intro">{t('marks.intro')}</p>
          {here.length ? <MarkList marks={here} showWhere /> : <p className="faint">{t('marks.none')}</p>}
          <h3 className="mark-h">{t('marks.markBoard')}</h3>
          <MarkForm target={{ boardId }} onDone={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}
