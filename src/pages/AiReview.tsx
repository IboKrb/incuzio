// KI-Änderungen, Reiter im Bereich „Aktivität“ (ActivityHub.tsx): Vorschläge für große Umbauten annehmen oder ablehnen, und die Tagesübersicht
// „Das haben die KIs heute geändert“ mit Übernehmen (setzt den Prüfvermerk) und Rückgängig.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { Bot, Check, ChevronDown, Lightbulb, Undo2, X } from 'lucide-react';
import type { AiChangeBatch, AiProposal } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/util.ts';
import { i18n } from '../i18n/index.ts';
import { fmtAgo, fmtTime } from '../i18n/format.ts';
import { useTeam } from '../state/team.ts';
import { confirmDialog, Spinner, toast } from '../ui.tsx';

type Range = 'today' | 'yesterday' | 'week';
const RANGES: readonly Range[] = ['today', 'yesterday', 'week'];
const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

/** Beginn des Zeitraums in der Zeit des Browsers (Mitternacht heute, gestern oder vor 7 Tagen). */
function sinceOf(range: Range): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (range === 'yesterday') d.setDate(d.getDate() - 1);
  if (range === 'week') d.setDate(d.getDate() - 6);
  return d.getTime();
}

function ProposalCard({ p, teamId, onDone }: { p: AiProposal; teamId: string; onDone: () => void }) {
  const { t } = useTranslation('ai');
  const [busy, setBusy] = useState(false);
  async function decide(accept: boolean) {
    if (!accept) {
      const ok = await confirmDialog({ title: t('proposal.rejectTitle'), text: t('proposal.rejectText'), confirmLabel: t('proposal.reject') });
      if (!ok) return;
    }
    setBusy(true);
    try {
      if (accept) {
        const r = await api.post<{ applied: number }>(`/teams/${teamId}/ai-proposals/${p.id}/${'accept'}`);
        toast(i18n.t('ai:proposal.acceptedToast', { count: r.applied }), 'ok', 6000);
      } else {
        await api.post(`/teams/${teamId}/ai-proposals/${p.id}/reject`);
        toast(i18n.t('ai:proposal.rejectedToast'), 'ok');
      }
      onDone();
    } catch (err) {
      toast(errText(err, i18n.t('ai:failed')), 'error', 6000);
    } finally {
      setBusy(false);
    }
  }
  const decided = p.status === 'accepted'
    ? (p.reviewedBy ? t('proposal.acceptedBy', { name: p.reviewedBy }) : t('proposal.accepted'))
    : (p.reviewedBy ? t('proposal.rejectedBy', { name: p.reviewedBy }) : t('proposal.rejected'));
  return (
    <article className={cx('card ar-proposal', p.status !== 'open' && 'done')}>
      <header className="ar-head">
        <span className="ar-ico"><Lightbulb size={16} /></span>
        <div className="grow">
          <b>{p.actor}</b> <span className="muted">{t('proposal.suggests')}</span>
          <small className="faint">
            <Trans
              t={t} i18nKey="proposal.meta" values={{ ago: fmtAgo(p.createdAt), name: p.boardName ?? p.boardId }}
              components={{ board: <Link to={`/t/${teamId}/b/${p.boardId}`} /> }}
            />
            {p.tool ? ` · ${p.tool}` : ''}
          </small>
        </div>
        {p.status !== 'open' && <span className={cx('chip', p.status === 'accepted' ? 'ok' : 'danger')}>{decided}</span>}
      </header>
      <p className="ar-summary">{p.summary}</p>
      <ul className="ar-reasons">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {p.status === 'open' && (
        <div className="ar-actions">
          <button className="btn primary small" onClick={() => decide(true)} disabled={busy}><Check size={14} />{t('proposal.accept')}</button>
          <button className="btn ghost small" onClick={() => decide(false)} disabled={busy}><X size={14} />{t('proposal.reject')}</button>
        </div>
      )}
    </article>
  );
}

function BatchRow({ b, teamId, onAccept, onRevert }: { b: AiChangeBatch; teamId: string; onAccept: () => void; onRevert: () => void }) {
  const { t } = useTranslation('ai');
  const [open, setOpen] = useState(false);
  const pending = b.changes.some((c) => c.status === 'open');
  const revertable = b.changes.some((c) => c.status !== 'reverted');
  return (
    <li className={cx('ar-batch', b.status === 'reverted' && 'reverted')}>
      <div className="ar-batch-main">
        <span className="ar-ico"><Bot size={15} /></span>
        <div className="grow">
          <span><b>{b.actor}</b> {b.summary}</span>
          <small className="faint">
            {fmtTime(b.at)}
            {b.boardId && <> · <Link to={`/t/${teamId}/b/${b.boardId}`}>{b.boardName ?? t('batch.board')}</Link></>}
            {b.tool ? ` · ${b.tool}` : ''}
          </small>
        </div>
        <span className={cx('chip', b.status === 'accepted' && 'ok', b.status === 'reverted' && 'danger')}>{t(`status.${b.status}`)}</span>
        {pending && <button className="btn icon sm ghost" onClick={onAccept} title={t('batch.acceptHint')} aria-label={t('batch.accept')}><Check size={15} /></button>}
        {revertable && <button className="btn icon sm ghost" onClick={onRevert} title={t('batch.revert')} aria-label={t('batch.revert')}><Undo2 size={15} /></button>}
        <button className="btn icon sm ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? t('batch.collapse') : t('batch.details')}>
          <ChevronDown size={15} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>
      {open && (
        <ul className="ar-changes">
          {b.changes.map((c) => (
            <li key={c.id} className={cx(c.status === 'reverted' && 'reverted')}>
              <span className={cx('chip', c.op === 'deleted' && 'danger', c.op === 'created' && 'ok')}>{t(`op.${c.op}`)}</span>
              <span className="grow">{c.name}</span>
              {c.kind === 'item' && c.op !== 'deleted' && b.boardId && <Link to={`/t/${teamId}/b/${b.boardId}?item=${c.targetId}`}>{t('batch.show')}</Link>}
              {c.kind === 'task' && <Link to={`/t/${teamId}/tasks`}>{t('batch.tasks')}</Link>}
              {c.status !== 'open' && <small className="faint">{t(`status.${c.status}`)}</small>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function AiReviewPage() {
  const { t } = useTranslation('ai');
  const teamId = useTeam((s) => s.teamId)!;
  const tick = useTeam((s) => s.aiTick);
  const [range, setRange] = useState<Range>('today');
  const [data, setData] = useState<{ proposals: AiProposal[]; batches: AiChangeBatch[] } | null>(null);
  const [skipped, setSkipped] = useState<{ name: string; reason: string }[]>([]);

  const load = useCallback(async () => {
    try {
      setData(await api.get(`/teams/${teamId}/ai-review?since=${sinceOf(range)}`));
    } catch (err) {
      toast(errText(err, i18n.t('ai:loadFailed')), 'error');
    }
  }, [teamId, range]);
  useEffect(() => { void load(); }, [load, tick]);

  async function accept(batch?: string) {
    try {
      const r = await api.post<{ accepted: number }>(`/teams/${teamId}/ai-review/accept`, batch ? { batch } : { since: sinceOf(range) });
      toast(r.accepted ? t('accepted', { count: r.accepted }) : t('nothingOpen'), 'ok');
      void load();
    } catch (err) {
      toast(errText(err, t('failed')), 'error');
    }
  }

  async function revert(batch?: string) {
    const ok = await confirmDialog({
      title: batch ? t('revert.titleBatch') : t('revert.titleAll'),
      text: t('revert.text'),
      confirmLabel: t('revert.confirm'),
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await api.post<{ reverted: number; skipped: { name: string; reason: string }[] }>(`/teams/${teamId}/ai-review/revert`, batch ? { batch } : { since: sinceOf(range) });
      setSkipped(r.skipped);
      toast(
        r.skipped.length ? t('revert.doneSkipped', { reverted: r.reverted, skipped: r.skipped.length }) : t('revert.done', { reverted: r.reverted }),
        r.skipped.length ? 'info' : 'ok', 6000,
      );
      void load();
    } catch (err) {
      toast(errText(err, t('failed')), 'error');
    }
  }

  const openCount = data?.batches.reduce((n, b) => n + b.changes.filter((c) => c.status === 'open').length, 0) ?? 0;
  const proposalsOpen = data?.proposals.filter((p) => p.status === 'open') ?? [];
  const proposalsDone = data?.proposals.filter((p) => p.status !== 'open') ?? [];

  return (
    <>
      {!data ? (
        <div className="splash" style={{ height: 200 }}><Spinner /></div>
      ) : (
        <>
          <section className="ar-section">
            <h2>{t('proposals.title')} {proposalsOpen.length > 0 && <span className="chip accent">{t('proposals.open', { n: proposalsOpen.length })}</span>}</h2>
            {proposalsOpen.length === 0 && <p className="faint">{t('proposals.none')}</p>}
            {proposalsOpen.map((p) => <ProposalCard key={p.id} p={p} teamId={teamId} onDone={load} />)}
            {proposalsDone.length > 0 && (
              <details className="ar-done">
                <summary>{t('proposals.decided', { n: proposalsDone.length })}</summary>
                {proposalsDone.map((p) => <ProposalCard key={p.id} p={p} teamId={teamId} onDone={load} />)}
              </details>
            )}
          </section>

          <section className="ar-section">
            <div className="ar-bar">
              <h2>{t('changes.title')}</h2>
              <div className="seg" role="group" aria-label={t('changes.range')}>
                {RANGES.map((r) => (
                  <button key={r} className={cx(range === r && 'on')} onClick={() => setRange(r)}>{t(`range.${r}`)}</button>
                ))}
              </div>
              <span className="grow" />
              {openCount > 0 && (
                <>
                  <button className="btn small" onClick={() => accept()}><Check size={14} />{t('changes.acceptAll', { n: openCount })}</button>
                  <button className="btn ghost small" onClick={() => revert()}><Undo2 size={14} />{t('changes.revertAll')}</button>
                </>
              )}
            </div>
            {skipped.length > 0 && (
              <div className="ar-skipped" role="status">
                <b>{t('skipped.title')}</b>
                <ul>{skipped.map((s, i) => <li key={i}>{t('skipped.item', { name: s.name, reason: s.reason })}</li>)}</ul>
                <button className="btn ghost small" onClick={() => setSkipped([])}>{t('skipped.hide')}</button>
              </div>
            )}
            {data.batches.length === 0 ? (
              <p className="faint">{t('changes.none')}</p>
            ) : (
              <ul className="ar-batches card">
                {data.batches.map((b) => <BatchRow key={b.batch} b={b} teamId={teamId} onAccept={() => accept(b.batch)} onRevert={() => revert(b.batch)} />)}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
