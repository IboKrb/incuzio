import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { ArrowRight, Check, Ellipsis, FileText, NotebookText, Pencil, Plus, Shapes, Sparkles, Trash2 } from 'lucide-react';
import type { Board, BoardKind, BoardTemplate, NotebookTemplate, PreviewRect, TeamNews } from '../../shared/types.ts';
import { NOTEBOOK_TEMPLATES } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { BOARD_ICONS, BoardIcon, boardIconLabel, confirmDialog, HuePicker, Menu, MenuItem, Modal, toast } from '../ui.tsx';
import { cx, pastel } from '../lib/util.ts';
import { fmtAgo } from '../i18n/format.ts';
import { activityText } from '../lib/activity-text.ts';
import { StatsSummary } from './Stats.tsx';

// Reihenfolge der Vorlagen; Name und Hinweis stehen in locales/<lang>/teams.json → templates.<id>
const TEMPLATES = ['blank', 'project', 'brainstorm', 'sprint', 'moodboard', 'gdd', 'level'] as const satisfies readonly BoardTemplate[];

/** Notizbuch: die ersten Seitentitel wie ein Inhaltsverzeichnis. */
function NotebookPreview({ board }: { board: Board }) {
  const titles = board.pageTitles ?? [];
  return (
    <div className="board-cover notebook" style={{ ['--nb-accent' as string]: pastel(board.color) }}>
      {titles.length ? (
        <ul>
          {titles.slice(0, 5).map((title, i) => <li key={i}><FileText size={11} />{title || '…'}</li>)}
        </ul>
      ) : <NotebookText size={40} style={{ color: pastel(board.color) }} />}
    </div>
  );
}

/** Schematische Mini-Ansicht des Bereichs: Rahmen, Notizen und Medien als farbige Flächen. */
function BoardPreview({ board }: { board: Board }) {
  if (board.kind === 'notebook') return <NotebookPreview board={board} />;
  const rects = board.preview;
  if (!rects.length) {
    return (
      <div className="board-cover blank" style={{ color: pastel(board.color) }}>
        <BoardIcon name={board.icon} size={40} />
      </div>
    );
  }
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [, x, y, w, h] of rects) {
    x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x + w); y2 = Math.max(y2, y + h);
  }
  const pad = Math.max(x2 - x1, y2 - y1) * 0.07 + 10;
  const unit = Math.max(x2 - x1, y2 - y1) / 100;
  return (
    <div className="board-cover">
      <svg viewBox={`${x1 - pad} ${y1 - pad} ${x2 - x1 + pad * 2} ${y2 - y1 + pad * 2}`} preserveAspectRatio="xMidYMid meet">
        {rects.map((r: PreviewRect, i) => {
          const [type, x, y, w, h, color] = r;
          const c = pastel(color ?? undefined);
          const p = { x, y, width: w, height: h, rx: unit * 1.2 };
          if (type === 'frame') return <rect key={i} {...p} fill={c} fillOpacity={0.1} stroke={c} strokeOpacity={0.55} strokeWidth={unit * 0.6} />;
          if (type === 'note') return <rect key={i} {...p} fill={c} />;
          if (type === 'text') return <rect key={i} {...p} height={Math.min(h, unit * 6)} fill="var(--text-2)" fillOpacity={0.55} />;
          if (type === 'draw' || type === 'line') return <line key={i} x1={x} y1={y + h} x2={x + w} y2={y} stroke="var(--text-2)" strokeWidth={unit * 0.9} strokeLinecap="round" />;
          if (type === 'shape') return <rect key={i} {...p} fill="none" stroke="var(--text-2)" strokeWidth={unit * 0.7} />;
          if (type === 'checklist') return <rect key={i} {...p} fill="var(--surface-3)" stroke="var(--line-strong)" strokeWidth={unit * 0.4} />;
          return <rect key={i} {...p} fill="var(--line-strong)" />;
        })}
      </svg>
    </div>
  );
}

function BoardModal({ board, onClose }: { board?: Board; onClose: () => void }) {
  const { t } = useTranslation(['teams', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const navigate = useNavigate();
  const [name, setName] = useState(board?.name ?? '');
  const [icon, setIcon] = useState(board?.icon ?? 'map');
  const [color, setColor] = useState(board?.color ?? 'yellow');
  const [description, setDescription] = useState(board?.description ?? '');
  const [template, setTemplate] = useState<BoardTemplate>('blank');
  const [kind, setKind] = useState<BoardKind>('canvas');
  const [notebookTemplate, setNotebookTemplate] = useState<NotebookTemplate>('blank');
  const [busy, setBusy] = useState(false);

  function pickKind(next: BoardKind) {
    setKind(next);
    // Symbol mitwechseln, solange man noch keins selbst gewählt hat
    if (icon === 'map' || icon === 'notebook') setIcon(next === 'notebook' ? 'notebook' : 'map');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (board) {
        await api.patch(`/boards/${board.id}`, { name: name.trim(), icon, color, description });
        await useTeam.getState().reload();
        onClose();
      } else {
        const { id } = await api.post<{ id: string }>(`/teams/${teamId}/boards`, {
          name: name.trim(), icon, color, description, kind, template: kind === 'notebook' ? notebookTemplate : template,
        });
        await useTeam.getState().reload();
        navigate(`/t/${teamId}/b/${id}`);
      }
    } catch (err: any) {
      toast(err?.message || t('common:errors.saveFailed'), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title={board ? t('boardModal.editTitle') : t('boardModal.newTitle')} onClose={onClose} width={540}>
      <form className="form" onSubmit={submit}>
        {!board && (
          <div className="kind-grid" role="radiogroup" aria-label={t('boardModal.kind')}>
            <button type="button" role="radio" className={cx('kind-pick', kind === 'canvas' && 'on')} onClick={() => pickKind('canvas')} aria-checked={kind === 'canvas'}>
              <Shapes size={20} />
              <b>{t('boardModal.kindCanvas')}</b>
              <small>{t('boardModal.kindCanvasHint')}</small>
            </button>
            <button type="button" role="radio" className={cx('kind-pick', kind === 'notebook' && 'on')} onClick={() => pickKind('notebook')} aria-checked={kind === 'notebook'}>
              <NotebookText size={20} />
              <b>{t('boardModal.kindNotebook')}</b>
              <small>{t('boardModal.kindNotebookHint')}</small>
            </button>
          </div>
        )}
        <label className="field">
          <span>{t('boardModal.name')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('boardModal.namePlaceholder')} maxLength={60} autoFocus required />
        </label>
        <label className="field">
          <span>{t('boardModal.description')} <span className="faint">{t('common:ui.optional')}</span></span>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </label>
        <div className="field">
          <span>{t('common:ui.color')}</span>
          <HuePicker value={color} onChange={setColor} />
        </div>
        <div className="field">
          <span>{t('boardModal.icon')}</span>
          <div className="icon-grid">
            {Object.keys(BOARD_ICONS).map((key) => (
              <button key={key} type="button" className={cx('icon-pick', icon === key && 'on')} onClick={() => setIcon(key)} aria-label={boardIconLabel(key)} title={boardIconLabel(key)} aria-pressed={icon === key}>
                <BoardIcon name={key} size={17} />
              </button>
            ))}
          </div>
        </div>
        {!board && kind === 'notebook' && (
          <div className="field">
            <span>{t('boardModal.template')}</span>
            <div className="template-grid">
              {NOTEBOOK_TEMPLATES.map((id) => (
                <button key={id} type="button" className={cx('template', notebookTemplate === id && 'on')} onClick={() => setNotebookTemplate(id)} aria-pressed={notebookTemplate === id}>
                  <b>{t(`notebookTemplates.${id}.name`)}</b>
                  <small>{t(`notebookTemplates.${id}.hint`)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {!board && kind === 'canvas' && (
          <div className="field">
            <span>{t('boardModal.template')}</span>
            <div className="template-grid">
              {TEMPLATES.map((id) => (
                <button key={id} type="button" className={cx('template', template === id && 'on')} onClick={() => setTemplate(id)} aria-pressed={template === id}>
                  <b>{t(`templates.${id}.name`)}</b>
                  <small>{t(`templates.${id}.hint`)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy || !name.trim()}>{board ? t('common:actions.save') : t('boardModal.create')}</button>
        </div>
      </form>
    </Modal>
  );
}

/** „Neu seit deinem letzten Besuch“: was andere seither getan haben. Verschwindet mit „Gelesen“. */
function NewsCard({ teamId }: { teamId: string }) {
  const { t } = useTranslation('teams');
  const [news, setNews] = useState<TeamNews | null>(null);
  useEffect(() => {
    let alive = true;
    setNews(null);
    api.get<TeamNews>(`/teams/${teamId}/news`).then((n) => alive && setNews(n)).catch(() => {});
    return () => { alive = false; };
  }, [teamId]);
  if (!news || news.since === null || (!news.total && !news.code)) return null;
  const seen = () => {
    setNews(null);
    void api.post(`/teams/${teamId}/news/seen`, {}).catch(() => {});
  };
  const boardList = (
    <>
      {news.boards.map((b, i) => <span key={b.id}>{i > 0 && ', '}<Link to={`/t/${teamId}/b/${b.id}`}>{b.name}</Link> ({b.count})</span>)}
    </>
  );
  return (
    <section className="news card" aria-label={t('news.title')}>
      <header>
        <h2><Sparkles size={16} />{t('news.title')}</h2>
        <span className="faint">{fmtAgo(news.since)}</span>
        <button type="button" className="btn sm" onClick={seen} title={t('news.markReadHint')}><Check size={14} />{t('news.markRead')}</button>
      </header>
      <div className="news-facts">
        {news.categories.map((c) => <span key={c.category} className="chip"><b>{c.count}</b>{t(`news.category.${c.category}`, { count: c.count })}</span>)}
        {news.code && <Link className="chip accent" to={`/t/${teamId}/code`}><b>{news.code.commits}</b>{t('news.commits', { count: news.code.commits })}</Link>}
      </div>
      {(news.boards.length > 0 || news.people.length > 0) && (
        <p className="news-where muted">
          {news.boards.length > 0 && <><Trans t={t} i18nKey="news.inBoards" components={{ boards: boardList }} />{' '}</>}
          {news.people.length > 0 && t('news.byPeople', { people: news.people.map((p) => `${p.name} (${p.count})`).join(', ') })}
        </p>
      )}
      {news.code && news.code.files.length > 0 && <p className="news-code faint">{t('news.codeChanged')} {news.code.files.map((f) => <code key={f}>{f}</code>)}</p>}
      {news.latest.length > 0 && (
        <ul className="news-list">
          {news.latest.map((a) => (
            <li key={a.id}>
              <span><b>{a.actor}</b> {activityText(a)}</span>
              <small className="faint">{fmtAgo(a.createdAt)}</small>
            </li>
          ))}
        </ul>
      )}
      {news.total > news.latest.length && <Link className="news-more" to={`/t/${teamId}/activity`}>{t('news.seeAll')}</Link>}
    </section>
  );
}

export default function BoardsPage() {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const boards = useTeam((s) => s.boards);
  const tasks = useTeam((s) => s.tasks);
  const sprints = useTeam((s) => s.sprints);
  const me = useAuth((s) => s.me)!;
  const [modal, setModal] = useState<{ board?: Board } | null>(null);

  const sprint = sprints.find((s) => s.status === 'active');
  const sprintTasks = sprint ? tasks.filter((task) => task.sprintId === sprint.id) : [];
  const sprintDone = sprintTasks.filter((task) => task.status === 'done').length;
  const myOpen = tasks.filter((task) => task.assigneeId === me.id && task.status !== 'done');

  async function remove(board: Board) {
    const ok = await confirmDialog({
      title: t('boards.deleteTitle', { name: board.name }),
      text: t('boards.deleteText'),
      confirmLabel: t('boards.deleteConfirm'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/boards/${board.id}`);
      await useTeam.getState().reload();
      toast(t('boards.deleted'), 'ok');
    } catch (err: any) {
      toast(err?.message || t('common:errors.deleteFailed'), 'error');
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('boards.title')}</h1>
          <p className="muted">{t('boards.intro')}</p>
        </div>
        <button className="btn primary" onClick={() => setModal({})}><Plus size={16} />{t('boardModal.newTitle')}</button>
      </div>

      <NewsCard teamId={team.id} />
      <StatsSummary />

      {(sprint || myOpen.length > 0) && (
        <div className="summary">
          {sprint && (
            <Link to={`/t/${team.id}/tasks`} className="summary-card card">
              <div className="summary-top">
                <span className="chip accent">{t('boards.activeSprint')}</span>
                <span className="muted num">{t('boards.sprintDone', { done: sprintDone, total: sprintTasks.length })}</span>
              </div>
              <b>{sprint.name}</b>
              <div className="progress"><i style={{ width: `${sprintTasks.length ? (sprintDone / sprintTasks.length) * 100 : 0}%` }} /></div>
            </Link>
          )}
          {myOpen.length > 0 && (
            <Link to={`/t/${team.id}/tasks`} className="summary-card card">
              <div className="summary-top">
                <span className="chip">{t('boards.myTasks')}</span>
                <span className="muted num">{t('boards.openCount', { count: myOpen.length })}</span>
              </div>
              <b className="summary-next">{myOpen[0].title}</b>
              <span className="muted summary-more">{myOpen.length > 1 ? t('boards.andMore', { count: myOpen.length - 1 }) : t('boards.toTaskBoard')} <ArrowRight size={13} /></span>
            </Link>
          )}
        </div>
      )}

      {boards.length === 0 ? (
        <div className="empty">
          <h3>{t('boards.emptyTitle')}</h3>
          <p>{t('boards.emptyText')}</p>
          <button className="btn primary lg" onClick={() => setModal({})}><Plus size={17} />{t('boards.firstBoard')}</button>
        </div>
      ) : (
        <div className="board-grid">
          {boards.map((b) => (
            <Link key={b.id} to={`/t/${team.id}/b/${b.id}`} className="board-card card">
              <BoardPreview board={b} />
              <div className="board-info">
                <span className="board-dot lg" style={{ background: pastel(b.color) }}><BoardIcon name={b.icon} size={16} /></span>
                <div className="grow">
                  <h3>{b.name}</h3>
                  <p className="faint">
                    {b.description || (b.kind === 'notebook'
                      ? t('boards.cardMetaNotebook', { count: b.pageCount ?? 0, ago: fmtAgo(b.updatedAt) })
                      : t('boards.cardMeta', { count: b.itemCount, ago: fmtAgo(b.updatedAt) }))}
                  </p>
                </div>
                <Menu button={<Ellipsis size={17} />} label={t('boards.options')} className="btn icon sm ghost">
                  <MenuItem icon={<Pencil size={15} />} onClick={() => setModal({ board: b })}>{t('common:actions.edit')}</MenuItem>
                  <MenuItem icon={<Trash2 size={15} />} danger onClick={() => remove(b)}>{t('common:actions.delete')}</MenuItem>
                </Menu>
              </div>
            </Link>
          ))}
          <button className="board-card new" onClick={() => setModal({})}>
            <Plus size={22} />
            <span>{t('boardModal.newTitle')}</span>
          </button>
        </div>
      )}

      {modal && <BoardModal board={modal.board} onClose={() => setModal(null)} />}
    </div>
  );
}
