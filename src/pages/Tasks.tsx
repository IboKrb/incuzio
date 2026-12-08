import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarDays, ChartColumn, ChartGantt, Check, Copy, Diamond, Download, Ellipsis, ExternalLink, FileText, Film, Flag, Frame, Gauge, GitBranch, Globe, Image as ImageIcon, Link2, ListChecks, MoveUpRight, NotebookText, Paperclip, Pencil, Play, Plus, RefreshCw, Rocket, Shapes, SquareKanban, StickyNote, Table2, Target, Trash2, Type, Unlink } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Board, GithubBranch, GithubStatus, ItemType, Member, Priority, Sprint, Task, TaskRef, TaskStatus, TeamEvent } from '../../shared/types.ts';
import { branchStateParts, CalendarView, EventModal, TimelineView } from './TaskViews.tsx';
import { StatsView } from './Stats.tsx';
import { TaskExportModal } from './TaskExport.tsx';
import { branchNameFor } from '../../shared/branch.ts';
import { EFFORTS, PRIORITIES, TASK_STATUSES } from '../../shared/types.ts';
import { api, fileUrl } from '../lib/api.ts';
import { i18n } from '../i18n/index.ts';
import { fmtDate } from '../i18n/format.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { aliasById, isMulti } from '../lib/repos.ts';
import { TaskMarkChip } from '../board/marks.tsx';
import { Avatar, BoardIcon, confirmDialog, Menu, MenuItem, Modal, toast } from '../ui.tsx';
import { copyText, cx, formatDate, jobRoleSuggestions, safeUrl, todayIso } from '../lib/util.ts';

/** Zeitpunkt → '14. November 2026' in der Sprache der Oberfläche */
const longDate = (ms: number) => fmtDate(ms, { day: 'numeric', month: 'long', year: 'numeric' });

/** 'all' | 'none' | Sprint-ID */
type SprintFilter = string;

type ModalState =
  | { kind: 'task'; task?: Task; defaults?: Partial<Task> }
  | { kind: 'sprint'; sprint?: Sprint }
  | { kind: 'event'; event?: TeamEvent; defaults?: Partial<TeamEvent> }
  | { kind: 'export' }
  | null;

/** Ansichten im Aufgabenbereich (Beschriftung: tasks:views.<id>) */
type View = 'board' | 'calendar' | 'timeline' | 'stats';
const VIEWS = ['board', 'calendar', 'timeline', 'stats'] as const satisfies readonly View[];
function savedView(): View {
  try {
    const v = localStorage.getItem('qb-task-view');
    return v === 'calendar' || v === 'timeline' || v === 'stats' ? v : 'board';
  } catch {
    return 'board';
  }
}

const STATUS_TONE: Record<TaskStatus, string> = {
  backlog: 'var(--text-3)',
  todo: 'var(--info)',
  doing: 'var(--accent)',
  review: 'color-mix(in srgb, var(--info) 45%, var(--danger))',
  done: 'var(--ok)',
};

/** Aufwand in Worten (tasks:effortSize.<stufe>) – die Farbe der Plakette folgt derselben Stufe (grün → blau → orange → rot). */
const EFFORT_SIZE: Record<number, 'xs' | 's' | 'm' | 'l' | 'xl'> = { 1: 'xs', 2: 's', 3: 'm', 5: 'l', 8: 'xl' };

const pad =(n: number) => String(n).padStart(2, '0');
function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}
function daysBetween(from: string, to: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}
function sprintRange(s: Sprint): string {
  if (s.startDate && s.endDate) return i18n.t('tasks:sprint.range', { from: formatDate(s.startDate), to: formatDate(s.endDate, true) });
  if (s.startDate) return i18n.t('tasks:sprint.from', { date: formatDate(s.startDate, true) });
  if (s.endDate) return i18n.t('tasks:sprint.until', { date: formatDate(s.endDate, true) });
  return i18n.t('tasks:sprint.noRange');
}
const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

/** An welcher Stelle der Liste würde die gezogene Karte landen? (Zählt ohne die gezogene Karte selbst.) */
function dropIndex(list: HTMLElement, clientY: number, dragId: string | null): number {
  const cards = [...list.querySelectorAll<HTMLElement>('[data-task]')].filter((el) => el.dataset.task !== dragId);
  for (let i = 0; i < cards.length; i++) {
    const r = cards[i].getBoundingClientRect();
    if (clientY < r.top + r.height / 2) return i;
  }
  return cards.length;
}

// ───────── Referenzen vom Board ─────────
/** Symbol je Element-Art (und Seite eines Notizbuchs); die Beschriftung steht unter tasks:refType.<art> */
type RefType = ItemType | 'page';
const REF_ICON: Record<RefType, LucideIcon> = {
  note: StickyNote,
  text: Type,
  image: ImageIcon,
  video: Film,
  file: FileText,
  link: Link2,
  embed: Globe,
  shape: Shapes,
  line: MoveUpRight,
  draw: Pencil,
  frame: Frame,
  checklist: ListChecks,
  entity: Table2,
  page: NotebookText,
};
/** Unbekannte Arten (neuere Server) wie eine Notiz behandeln */
const refTypeOf = (type: RefType): RefType => (REF_ICON[type] ? type : 'note');
/** Adresse des Vorschaubilds einer Referenz – oder null, wenn es kein Bild ist. */
const refImage = (ref: TaskRef): string | null => (ref.fileId ? fileUrl(ref.fileId) : safeUrl(ref.src));
const refPath = (teamId: string, ref: TaskRef) => `/t/${teamId}/b/${ref.boardId}?${ref.type === 'page' ? 'page' : 'item'}=${ref.itemId}`;

function RefThumb({ taskRef }: { taskRef: TaskRef }) {
  const [broken, setBroken] = useState(false);
  const src = refImage(taskRef);
  const Icon = REF_ICON[refTypeOf(taskRef.type)];
  return (
    <span className="kb-refthumb">
      {src && !broken
        ? <img src={src} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        : <Icon size={18} />}
    </span>
  );
}

function TaskRefs({ taskId, fallback }: { taskId: string; fallback: TaskRef[] }) {
  const { t } = useTranslation('tasks');
  const teamId = useTeam((s) => s.teamId)!;
  // Live aus dem Speicher – so verschwindet eine gelöste Referenz sofort
  const refs = useTeam((s) => s.tasks.find((x) => x.id === taskId)?.refs) ?? fallback;
  const [busy, setBusy] = useState<string | null>(null);

  async function unlink(ref: TaskRef) {
    setBusy(ref.itemId);
    try {
      await api.del(`/boards/${ref.boardId}/items/${ref.itemId}/tasks/${taskId}`);
      await useTeam.getState().reloadTasks();
    } catch (err) {
      toast(errText(err, t('refs.unlinkFailed')), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="field">
      <span>{t('refs.title')}{refs.length > 0 && <span className="faint"> · {refs.length}</span>}</span>
      {refs.length === 0 ? (
        <p className="kb-refs-empty">
          <Paperclip size={14} />
          {t('refs.empty')}
        </p>
      ) : (
        <ul className="kb-refs">
          {refs.map((ref) => {
            const typeLabel = t(`refType.${refTypeOf(ref.type)}`);
            return (
              <li key={`${ref.boardId}:${ref.itemId}`} className="kb-refitem">
                <Link className="kb-reflink" to={refPath(teamId, ref)} title={t('refs.showOnBoard')}>
                  <RefThumb taskRef={ref} />
                  <span className="kb-reftext">
                    <b>{ref.title || typeLabel}</b>
                    <small>{typeLabel} · {ref.boardName}</small>
                  </span>
                  <ExternalLink size={14} className="kb-refgo" />
                </Link>
                <button
                  type="button"
                  className="btn icon sm ghost"
                  onClick={() => unlink(ref)}
                  disabled={busy === ref.itemId}
                  aria-label={t('refs.unlinkAria', { name: ref.title || typeLabel })}
                  title={t('refs.unlink')}
                >
                  <Unlink size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ───────── Karte ─────────
/** Name eines Branches – bei mehreren Repos mit Kurznamen davor („web: qb-12-login“) */
function branchName(github: GithubStatus | null, b: GithubBranch): string {
  const alias = isMulti(github) ? aliasById(github, b.repoId) : undefined;
  return alias ? i18n.t('tasks:branch.inRepo', { repo: alias, name: b.name }) : b.name;
}
/** Eine Zeile zum Branch: Name, Pull Request, Tests */
const branchLine = (github: GithubStatus | null, b: GithubBranch) => [i18n.t('tasks:branch.named', { name: branchName(github, b) }), ...branchStateParts(b)].join(' · ');

/** Mehrere Branches an einer Aufgabe (z. B. je Repo einer): „1/2 PRs“ bzw. „2 Branches“, grün wenn alle gemerged, rot bei roten Tests */
function ManyBranchesChip({ list, github }: { list: GithubBranch[]; github: GithubStatus | null }) {
  const { t } = useTranslation('tasks');
  const prs = list.filter((b) => b.pr);
  const merged = prs.filter((b) => b.pr!.state === 'merged').length;
  return (
    <span
      className={cx('chip', 'kb-branch', list.every((b) => b.pr?.state === 'merged') && 'ok', list.some((b) => b.checks === 'failure') && 'danger')}
      title={list.map((b) => branchLine(github, b)).join('\n')}
    >
      <GitBranch size={12} />{prs.length ? t('branch.prsShort', { merged, total: prs.length }) : t('branch.many', { count: list.length })}
    </span>
  );
}

function TaskCard({
  task, member, sprint, board, dragging, onOpen, onDragStart, onDragEnd,
}: {
  task: Task;
  member?: Member;
  sprint?: Sprint;
  board?: Board;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}) {
  const { t } = useTranslation(['tasks', 'common']);
  const overdue = !!task.dueDate && task.status !== 'done' && task.dueDate < todayIso();
  const refs = task.refs ?? [];
  const cover = refs.length > 0 ? refImage(refs[0]) : null;
  const [brokenCover, setBrokenCover] = useState<string | null>(null);
  const marked = useTeam((st) => st.marks.some((m) => m.taskId === task.id));
  // Branches der Aufgabe – bei mehreren Repos können es mehrere sein (je Repo einer)
  const allBranches = useTeam((st) => st.branches);
  const github = useTeam((st) => st.github);
  const linked = useMemo(() => allBranches.filter((b) => b.task?.id === task.id && !b.deleted), [allBranches, task.id]);
  const branch = linked[0];
  const hasMeta = task.priority !== 'medium' || !!task.label || !!task.dueDate || !!task.effort || !!board || !!sprint || !!member || refs.length > 0 || marked || !!branch;
  const effortSize = task.effort ? EFFORT_SIZE[task.effort] : undefined;
  return (
    <article
      className={cx('kb-card', task.status === 'done' && 'done', dragging && 'dragging')}
      data-task={task.id}
      draggable
      tabIndex={0}
      role="button"
      aria-label={t('card.aria', { title: task.title })}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      {cover && brokenCover !== cover && (
        <div className="kb-refcover">
          <img src={cover} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer" onError={() => setBrokenCover(cover)} />
        </div>
      )}
      <div className="kb-card-title">{task.num != null && <span className="kb-num">#{task.num}</span>}{task.title}</div>
      {hasMeta && (
        <div className="kb-card-meta">
          {task.priority !== 'medium' && (
            <span className={cx('kb-prio', task.priority)} title={t('card.priority', { priority: t(`common:priority.${task.priority}`) })}>
              <Flag size={13} fill={task.priority === 'high' ? 'currentColor' : 'none'} />
              {task.priority === 'high' && t('common:priority.high')}
            </span>
          )}
          {task.effort ? (
            <span className={cx('kb-effort', `e${task.effort}`)} title={t('card.effort', { count: task.effort, size: effortSize ? t(`effortSize.${effortSize}`) : '' })}>
              <Gauge size={12} />{task.effort}
            </span>
          ) : null}
          {task.label && <span className="chip">{task.label}</span>}
          <TaskMarkChip taskId={task.id} />
          {linked.length === 1 && (
            <span
              className={cx('chip', 'kb-branch', branch.pr?.state === 'merged' && 'ok', branch.checks === 'failure' && 'danger')}
              title={branchLine(github, branch)}
            >
              <GitBranch size={12} />{branch.pr ? t('branch.prShort', { number: branch.pr.number }) : t('branch.label')}
            </span>
          )}
          {linked.length > 1 && <ManyBranchesChip list={linked} github={github} />}
          {task.dueDate && (
            <span className={cx('kb-due', overdue && 'overdue')} title={overdue ? t('card.overdue') : t('card.due')}>
              <CalendarDays size={13} />{formatDate(task.dueDate)}
            </span>
          )}
          {sprint && <span className="kb-ref" title={t('card.sprint')}><Rocket size={12} /><span>{sprint.name}</span></span>}
          {board && <span className="kb-ref" title={t('modal.board')}><BoardIcon name={board.icon} size={12} /><span>{board.name}</span></span>}
          {refs.length > 0 && (
            <span className="kb-refclip" title={t('refs.count', { count: refs.length })}>
              <Paperclip size={12} />{refs.length}
            </span>
          )}
          {member && <Avatar name={member.displayName} color={member.color} size={22} title={t('card.assignee', { name: member.displayName })} src={member.avatar} />}
        </div>
      )}
    </article>
  );
}

// ───────── Schnell-Eingabe am Spaltenende ─────────
function QuickAdd({ onAdd }: { onAdd: (title: string) => void }) {
  const { t } = useTranslation('tasks');
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  if (!open) {
    return (
      <button className="kb-add" onClick={() => setOpen(true)}>
        <Plus size={15} />{t('quickAdd.button')}
      </button>
    );
  }
  return (
    <form
      className="kb-add-form"
      onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        setValue('');
        onAdd(title);
      }}
    >
      <input
        className="input sm"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => !value.trim() && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setValue('');
            setOpen(false);
          }
        }}
        placeholder={t('quickAdd.placeholder')}
        aria-label={t('page.newTask')}
        maxLength={200}
        autoFocus
      />
    </form>
  );
}

// ───────── Aufgaben-Modal ─────────
function TaskModal({ task, defaults, onClose }: { task?: Task; defaults?: Partial<Task>; onClose: () => void }) {
  const { t } = useTranslation(['tasks', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const members = useTeam((s) => s.members);
  const boards = useTeam((s) => s.boards);
  const sprints = useTeam((s) => s.sprints);
  const tasks = useTeam((s) => s.tasks);
  const init: Partial<Task> = task ?? defaults ?? {};

  const [title, setTitle] = useState(init.title ?? '');
  const [description, setDescription] = useState(init.description ?? '');
  const [status, setStatus] = useState<TaskStatus>(init.status ?? 'backlog');
  const [priority, setPriority] = useState<Priority>(init.priority ?? 'medium');
  const [assigneeId, setAssigneeId] = useState(init.assigneeId ?? '');
  const [label, setLabel] = useState(init.label ?? '');
  const [dueDate, setDueDate] = useState(init.dueDate ?? '');
  const [effort, setEffort] = useState<number | null>(init.effort ?? null);
  const [sprintId, setSprintId] = useState(init.sprintId ?? '');
  const [boardId, setBoardId] = useState(init.boardId ?? '');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const labelOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of [...jobRoleSuggestions(), ...members.flatMap((m) => m.jobRoles), ...tasks.map((x) => x.label)]) {
      const key = l.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(l.trim());
    }
    return out;
  }, [members, tasks, t]); // t ändert sich beim Sprachwechsel – dann die Vorschläge neu übersetzen

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmDelete]);

  const creator = task?.createdBy ? members.find((m) => m.userId === task.createdBy) : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      title: title.trim(),
      description,
      status,
      priority,
      assigneeId: assigneeId || null,
      label: label.trim(),
      dueDate: dueDate || null,
      sprintId: sprintId || null,
      boardId: boardId || null,
      effort,
    };
    if (!body.title) return;
    setBusy(true);
    try {
      if (task) {
        const patch: Partial<Task> = {};
        for (const key of Object.keys(body) as (keyof typeof body)[]) {
          if (body[key] !== task[key]) (patch as Record<string, unknown>)[key] = body[key];
        }
        if (patch.status) {
          // In der neuen Spalte unten einsortieren
          const max = Math.max(0, ...tasks.filter((x) => x.status === patch.status && x.id !== task.id).map((x) => x.position));
          patch.position = max + 1;
        }
        if (Object.keys(patch).length) await useTeam.getState().updateTask(task.id, patch);
      } else {
        await useTeam.getState().createTask(body);
      }
      onClose();
    } catch (err) {
      toast(errText(err, t('errors.saveFailed')), 'error');
      setBusy(false);
    }
  }

  async function remove() {
    if (!task) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await useTeam.getState().deleteTask(task.id);
      toast(t('modal.deleted'), 'ok');
      onClose();
    } catch (err) {
      toast(errText(err, t('errors.deleteFailed')), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title={task ? t('modal.editTitle') : t('page.newTask')} onClose={onClose} width={580}>
      <form className="form" onSubmit={submit}>
        {task?.num != null && (
          <div className="kb-branchname">
            <span className="kb-num">#{task.num}</span>
            <code>{branchNameFor(task.num, title || task.title)}</code>
            <button
              type="button" className="btn icon sm ghost" title={t('modal.copyBranch')} aria-label={t('modal.copyBranchAria')}
              onClick={() => void copyText(branchNameFor(task.num!, title || task.title)).then((ok) => toast(ok ? t('modal.branchCopied') : t('modal.copyFailed'), ok ? 'ok' : 'error'))}
            ><Copy size={14} /></button>
          </div>
        )}
        <label className="field">
          <span>{t('modal.title')}</span>
          <input className="input kb-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('modal.titlePlaceholder')} maxLength={200} autoFocus={!task} required />
        </label>
        <label className="field">
          <span>{t('modal.description')} <span className="faint">{t('general.optional')}</span></span>
          <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('modal.descriptionPlaceholder')} maxLength={5000} />
        </label>

        <div className="form-row">
          <label className="field">
            <span>{t('modal.status')}</span>
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
              {TASK_STATUSES.map((s) => <option key={s} value={s}>{t(`common:taskStatus.${s}`)}</option>)}
            </select>
          </label>
          <div className="field">
            <span>{t('modal.priority')}</span>
            <div className="seg kb-seg" role="group" aria-label={t('modal.priority')}>
              {PRIORITIES.map((p) => (
                <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)}>{t(`common:priority.${p}`)}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="form-row">
          <label className="field">
            <span>{t('modal.assignee')}</span>
            <select className="select" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">{t('modal.nobody')}</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('modal.label')}</span>
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} list="kb-labels" placeholder={t('modal.labelPlaceholder')} maxLength={30} />
            <datalist id="kb-labels">
              {labelOptions.map((l) => <option key={l} value={l} />)}
            </datalist>
          </label>
        </div>

        <div className="form-row">
          <label className="field">
            <span>{t('modal.dueDate')}</span>
            <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </label>
          <div className="field">
            <span className="kb-effort-label"><Gauge size={13} />{t('modal.effort')} <em className="kb-hint">{t('modal.points')}</em></span>
            <div className="seg kb-seg kb-effort-seg" role="group" aria-label={t('modal.effortAria')}>
              {EFFORTS.map((n) => (
                <button key={n} type="button" aria-pressed={effort === n} onClick={() => setEffort(effort === n ? null : n)} title={t('modal.effortButton', { count: n })}>{n}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="form-row">
          <label className="field">
            <span>{t('modal.sprint')}</span>
            <select className="select" value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
              <option value="">{t('modal.noSprint')}</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.status !== 'planned' ? ` (${t(`common:sprintStatus.${s.status}`)})` : ''}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span>{t('modal.board')}</span>
          <div className="row">
            <select className="select" aria-label={t('modal.board')} value={boardId} onChange={(e) => setBoardId(e.target.value)}>
              <option value="">{t('modal.noBoard')}</option>
              {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            {boardId && (
              <Link className="btn" to={`/t/${teamId}/b/${boardId}`} title={t('modal.openBoard')}>
                <ExternalLink size={15} />{t('common:actions.open')}
              </Link>
            )}
          </div>
        </div>

        {task && <TaskRefs taskId={task.id} fallback={task.refs ?? []} />}
        {task && <TaskBranches taskId={task.id} />}

        {task && (
          <p className="kb-modal-meta">
            {creator
              ? t('modal.createdBy', { date: longDate(task.createdAt), name: creator.displayName })
              : t('modal.created', { date: longDate(task.createdAt) })}
            {task.startedAt ? <> · {t('modal.started', { date: longDate(task.startedAt) })}</> : null}
            {task.doneAt ? <> · {t(task.doneGuess ? 'modal.doneApprox' : 'modal.doneOn', { date: longDate(task.doneAt) })}</> : null}
          </p>
        )}

        <div className="kb-modal-foot">
          {task && (
            <button type="button" className={cx('btn', confirmDelete ? 'danger' : 'ghost')} onClick={remove} disabled={busy}>
              <Trash2 size={15} />{confirmDelete ? t('modal.confirmDelete') : t('common:actions.delete')}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy || !title.trim()}>{task ? t('common:actions.save') : t('modal.create')}</button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Im Aufgaben-Fenster: Branches und Pull Requests der Aufgabe aus allen Repos – mit „Lösen“ und darunter „Branch
 * verknüpfen“ (Branches ohne Aufgabe). Nur mit verbundenem GitHub und wenn es Branches gibt.
 */
function TaskBranches({ taskId }: { taskId: string }) {
  const { t } = useTranslation('tasks');
  const teamId = useTeam((s) => s.teamId)!;
  const github = useTeam((s) => s.github);
  const all = useTeam((s) => s.branches);
  const [busy, setBusy] = useState(false);
  const multi = isMulti(github);
  const linked = useMemo(() => all.filter((b) => b.task?.id === taskId && !b.deleted), [all, taskId]);
  const free = useMemo(() => {
    const mains = new Set((github?.repos ?? []).map((r) => `${r.id}:${r.defaultBranch}`));
    return all.filter((b) => !b.task && !b.deleted && !mains.has(`${b.repoId}:${b.name}`)).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [all, github]);
  if (!github?.connected || (!linked.length && !free.length)) return null;

  async function setLink(b: GithubBranch, task: string | null) {
    setBusy(true);
    try {
      await api.post(`/teams/${teamId}/github/branches/link`, { repoId: b.repoId, name: b.name, taskId: task });
      await useTeam.getState().loadGithub();
    } catch (err) {
      toast(errText(err, t('modal.linkFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="field kb-branches">
      <span className="kb-branches-title"><GitBranch size={13} />{t('modal.branchesTitle')}</span>
      {linked.length ? (
        <ul className="kb-branch-list">
          {linked.map((b) => {
            const state = branchStateParts(b).join(' · ');
            return (
              <li key={`${b.repoId}:${b.name}`} className={cx(b.pr?.state === 'merged' && 'is-merged', b.checks === 'failure' && 'is-failing')}>
                {multi && <span className="chip repo-tag">{aliasById(github, b.repoId)}</span>}
                <a className="mono kb-branch-name" href={b.url} target="_blank" rel="noopener noreferrer" title={b.name}>{b.name}</a>
                {state && (b.pr ? <a className="faint kb-branch-state" href={b.pr.url} target="_blank" rel="noopener noreferrer" title={state}>{state}</a> : <span className="faint kb-branch-state" title={state}>{state}</span>)}
                <button type="button" className="btn sm ghost" onClick={() => void setLink(b, null)} disabled={busy}><Unlink size={13} />{t('modal.unlinkBranch')}</button>
              </li>
            );
          })}
        </ul>
      ) : <p className="faint kb-branch-none">{t('modal.noBranches')}</p>}
      {free.length > 0 && (
        <select
          className="select kb-branch-link" value="" disabled={busy} aria-label={t('modal.linkBranchAria')}
          onChange={(e) => { const b = free.find((x) => `${x.repoId}:${x.name}` === e.target.value); if (b) void setLink(b, taskId); }}
        >
          <option value="">{t('modal.linkBranch')}</option>
          {free.map((b) => <option key={`${b.repoId}:${b.name}`} value={`${b.repoId}:${b.name}`}>{branchName(github, b)}</option>)}
        </select>
      )}
    </div>
  );
}

// ───────── Sprint-Modal ─────────
function SprintModal({ sprint, onClose, onCreated }: { sprint?: Sprint; onClose: () => void; onCreated: (s: Sprint) => void }) {
  const { t } = useTranslation(['tasks', 'common']);
  const count = useTeam((s) => s.sprints.length);
  const [name, setName] = useState(() => sprint?.name ?? t('sprint.defaultName', { number: count + 1 }));
  const [goal, setGoal] = useState(sprint?.goal ?? '');
  const [startDate, setStartDate] = useState(sprint ? sprint.startDate ?? '' : todayIso());
  const [endDate, setEndDate] = useState(sprint ? sprint.endDate ?? '' : addDays(todayIso(), 13));
  const [busy, setBusy] = useState(false);
  const badRange = !!startDate && !!endDate && endDate < startDate;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (badRange || !name.trim()) return;
    setBusy(true);
    const body = { name: name.trim(), goal: goal.trim(), startDate: startDate || null, endDate: endDate || null };
    try {
      if (sprint) await useTeam.getState().updateSprint(sprint.id, body);
      else onCreated(await useTeam.getState().createSprint(body));
      onClose();
    } catch (err) {
      toast(errText(err, t('errors.saveFailed')), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title={sprint ? t('sprint.editTitle') : t('sprint.newTitle')} onClose={onClose} width={480}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>{t('sprint.name')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus required />
        </label>
        <label className="field">
          <span>{t('sprint.goal')} <span className="faint">{t('general.optional')}</span></span>
          <textarea className="textarea kb-goal-input" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={t('sprint.goalPlaceholder')} maxLength={500} />
        </label>
        <div className="form-row">
          <label className="field">
            <span>{t('sprint.startDate')}</span>
            <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="field">
            <span>{t('sprint.endDate')}</span>
            <input className="input" type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>
        {badRange && <p className="form-error">{t('sprint.badRange')}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy || badRange || !name.trim()}>{sprint ? t('common:actions.save') : t('sprint.create')}</button>
        </div>
      </form>
    </Modal>
  );
}

// ───────── Sprint-Banner ─────────
function SprintBanner({
  sprint, tasks, onEdit, onDeleted,
}: { sprint: Sprint; tasks: Task[]; onEdit: () => void; onDeleted: () => void }) {
  const { t } = useTranslation(['tasks', 'common']);
  const navigate = useNavigate();
  const total = tasks.length;
  const done = tasks.filter((x) => x.status === 'done').length;

  let timing = '';
  if (sprint.status === 'active' && sprint.endDate) {
    const d = daysBetween(todayIso(), sprint.endDate);
    timing = d >= 1 ? t('sprint.daysLeft', { count: d }) : d === 0 ? t('sprint.endsToday') : t('sprint.overdue', { count: -d });
  }

  async function setStatus(status: Sprint['status'], message: string) {
    try {
      await useTeam.getState().updateSprint(sprint.id, { status });
      toast(message, 'ok');
    } catch (err) {
      toast(errText(err, t('errors.failed')), 'error');
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: t('sprint.deleteTitle', { name: sprint.name }),
      text: t('sprint.deleteText'),
      confirmLabel: t('sprint.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await useTeam.getState().deleteSprint(sprint.id);
      onDeleted();
      toast(t('sprint.deleted'), 'ok');
    } catch (err) {
      toast(errText(err, t('errors.deleteFailed')), 'error');
    }
  }

  const open = total - done;
  return (
    <section className="sp-banner card" aria-label={t('sprint.aria', { name: sprint.name })}>
      <div className="sp-banner-main">
        <div className="sp-banner-head">
          <h2>{sprint.name}</h2>
          <span className={cx('chip', sprint.status === 'active' && 'accent', sprint.status === 'done' && 'ok')}>
            {t(`common:sprintStatus.${sprint.status}`)}
          </span>
          <span className="sp-range"><CalendarDays size={14} />{sprintRange(sprint)}</span>
          {timing && <span className="sp-range">· {timing}</span>}
        </div>
        {sprint.goal && <p className="sp-goal"><Target size={15} /><span>{sprint.goal}</span></p>}
      </div>

      <div className="sp-actions">
        {sprint.status === 'planned' && (
          <button className="btn primary sm" onClick={() => setStatus('active', t('sprint.started'))}>
            <Play size={14} />{t('sprint.startAction')}
          </button>
        )}
        {sprint.status === 'active' && (
          <button
            className="btn sm"
            onClick={() => setStatus('done', open > 0 ? t('sprint.completedOpen', { count: open }) : t('sprint.completed'))}
          >
            <Check size={14} />{t('sprint.complete')}
          </button>
        )}
        <Menu button={<Ellipsis size={17} />} label={t('sprint.options')} className="btn icon sm ghost">
          <MenuItem icon={<Pencil size={15} />} onClick={onEdit}>{t('common:actions.edit')}</MenuItem>
          {sprint.status !== 'planned' && (
            <MenuItem
              icon={<RefreshCw size={15} />}
              onClick={() => (sprint.status === 'done' ? setStatus('active', t('sprint.reopened')) : setStatus('planned', t('sprint.backInPlanning')))}
            >
              {sprint.status === 'done' ? t('sprint.reopen') : t('sprint.backToPlanning')}
            </MenuItem>
          )}
          {/* Öffnet auf der Berichtsseite den Dialog mit Art „Sprint“ und genau diesem Sprint */}
          <MenuItem icon={<FileText size={15} />} onClick={() => navigate(`/t/${sprint.teamId}/reports?new=sprint&sprint=${encodeURIComponent(sprint.id)}`)}>
            {t('sprint.report')}
          </MenuItem>
          <div className="menu-sep" />
          <MenuItem icon={<Trash2 size={15} />} danger onClick={remove}>{t('sprint.delete')}</MenuItem>
        </Menu>
      </div>

      <div className="sp-progress">
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t('sprint.progressAria')}>
          <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
        <span className="muted num">{t('sprint.progress', { done, total })}</span>
      </div>
    </section>
  );
}

// ───────── Seite ─────────
export default function TasksPage() {
  const { t } = useTranslation(['tasks', 'common']);
  const perPerson = useTeam((s) => s.team?.statsPerPerson ?? true);
  const me = useAuth((s) => s.me)!;
  const tasks = useTeam((s) => s.tasks);
  const sprints = useTeam((s) => s.sprints);
  const members = useTeam((s) => s.members);
  const boards = useTeam((s) => s.boards);
  const events = useTeam((s) => s.events);
  const [mode, setMode] = useState<View>(savedView);
  useEffect(() => {
    try {
      localStorage.setItem('qb-task-view', mode);
    } catch { /* egal */ }
  }, [mode]);

  // Startet auf dem aktiven Sprint, falls es einen gibt
  const [filter, setFilter] = useState<SprintFilter>(
    () => useTeam.getState().sprints.find((s) => s.status === 'active')?.id ?? 'all',
  );
  const autoApplied = useRef(useTeam.getState().sprints.length > 0);
  useEffect(() => {
    if (autoApplied.current || sprints.length === 0) return;
    autoApplied.current = true;
    const active = sprints.find((s) => s.status === 'active');
    if (active) setFilter((f) => (f === 'all' ? active.id : f));
  }, [sprints]);

  const [person, setPerson] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const dragRef = useRef<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ status: TaskStatus; index: number } | null>(null);

  const sprint = sprints.find((s) => s.id === filter);
  const view: SprintFilter = filter === 'all' || filter === 'none' || sprint ? filter : 'all';

  const memberById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members]);
  const boardById = useMemo(() => new Map(boards.map((b) => [b.id, b])), [boards]);
  const sprintById = useMemo(() => new Map(sprints.map((s) => [s.id, s])), [sprints]);

  const byStatus = useMemo(() => {
    const groups = Object.fromEntries(TASK_STATUSES.map((s) => [s, [] as Task[]])) as Record<TaskStatus, Task[]>;
    for (const x of tasks) {
      if (view === 'none' ? x.sprintId : view !== 'all' && x.sprintId !== view) continue;
      if (person && x.assigneeId !== person) continue;
      groups[x.status]?.push(x);
    }
    for (const s of TASK_STATUSES) groups[s].sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
    return groups;
  }, [tasks, view, person]);

  const sprintTasks = useMemo(() => (sprint ? tasks.filter((x) => x.sprintId === sprint.id) : []), [tasks, sprint]);
  /** Kalender und Zeitstrahl zeigen alle Aufgaben (Sprints haben dort ihre eigene Spur) – nur der Personen-Filter gilt */
  const visible = useMemo(() => (person ? tasks.filter((x) => x.assigneeId === person) : tasks), [tasks, person]);

  function newTask(status?: TaskStatus) {
    setModal({
      kind: 'task',
      defaults: { status: status ?? (sprint ? 'todo' : 'backlog'), sprintId: sprint?.id ?? null, assigneeId: person },
    });
  }

  function quickAdd(status: TaskStatus, title: string) {
    useTeam.getState()
      .createTask({ title, status, sprintId: sprint?.id ?? null, assigneeId: person })
      .catch((err) => toast(errText(err, t('page.createFailed')), 'error'));
  }

  function move(id: string, status: TaskStatus, index: number) {
    const task = tasks.find((x) => x.id === id);
    if (!task) return;
    const column = byStatus[status];
    if (task.status === status && column.findIndex((x) => x.id === id) === index) return; // liegt schon dort
    const list = column.filter((x) => x.id !== id);
    const prev = list[index - 1];
    const next = list[index];
    const position = prev && next ? (prev.position + next.position) / 2 : prev ? prev.position + 1 : next ? next.position - 1 : 1;
    useTeam.getState()
      .updateTask(id, { status, position })
      .catch((err) => toast(errText(err, t('page.moveFailed')), 'error'));
  }

  function endDrag() {
    dragRef.current = null;
    setDragId(null);
    setDrop(null);
  }

  const others = members.filter((m) => m.userId !== me.id);

  return (
    <div className="page kb-page">
      <div className="page-head">
        <div>
          <h1>{t('page.title')}</h1>
          <p className="muted">
            {mode === 'board' ? t('page.intro.board')
              : mode === 'calendar' ? t('page.intro.calendar')
                : mode === 'stats' ? (perPerson ? t('page.intro.statsPerPerson') : t('page.intro.stats'))
                : t('page.intro.timeline')}
          </p>
        </div>
        <div className="row">
          <div className="seg kb-views" role="tablist" aria-label={t('page.viewsAria')}>
            {VIEWS.map((v) => (
              <button key={v} role="tab" aria-selected={mode === v} className={mode === v ? 'on' : ''} onClick={() => setMode(v)}>
                {v === 'board' ? <SquareKanban size={14} /> : v === 'calendar' ? <CalendarDays size={14} /> : v === 'timeline' ? <ChartGantt size={14} /> : <ChartColumn size={14} />}
                {t(`views.${v}`)}
              </button>
            ))}
          </div>
          <button className="btn" onClick={() => setModal({ kind: 'export' })} title={t('page.exportTitle')}><Download size={15} />{t('common:actions.export')}</button>
          <button className="btn" onClick={() => setModal({ kind: 'event' })}><Diamond size={15} />{t('page.newEvent')}</button>
          <button className="btn" onClick={() => setModal({ kind: 'sprint' })}><Rocket size={16} />{t('page.newSprint')}</button>
          <button className="btn primary" onClick={() => newTask()}><Plus size={16} />{t('page.newTask')}</button>
        </div>
      </div>

      {mode !== 'stats' && <div className="kb-filters">
        {mode === 'board' ? <div className="sp-tabs" role="tablist" aria-label={t('filter.sprintAria')}>
          <button role="tab" aria-selected={view === 'all'} className={cx('sp-tab', view === 'all' && 'on')} onClick={() => setFilter('all')}>{t('filter.all')}</button>
          <button role="tab" aria-selected={view === 'none'} className={cx('sp-tab', view === 'none' && 'on')} onClick={() => setFilter('none')}>{t('filter.noSprint')}</button>
          {sprints.map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={view === s.id}
              className={cx('sp-tab', view === s.id && 'on', s.status === 'done' && 'done')}
              title={`${s.name} · ${t(`common:sprintStatus.${s.status}`)}`}
              onClick={() => setFilter(s.id)}
            >
              {s.status === 'active' && <i className="sp-dot" />}
              {s.status === 'done' && <Check size={13} />}
              {s.name}
            </button>
          ))}
        </div> : <span />}

        <div className="kb-people" role="group" aria-label={t('filter.personAria')}>
          <button className={cx('chip', !person && 'accent')} aria-pressed={!person} onClick={() => setPerson(null)}>{t('filter.all')}</button>
          <button className={cx('chip', person === me.id && 'accent')} aria-pressed={person === me.id} onClick={() => setPerson(person === me.id ? null : me.id)}>{t('filter.mine')}</button>
          {others.map((m) => (
            <button
              key={m.userId}
              className={cx('kb-person', person === m.userId && 'on')}
              aria-pressed={person === m.userId}
              aria-label={t('filter.tasksOf', { name: m.displayName })}
              onClick={() => setPerson(person === m.userId ? null : m.userId)}
            >
              <Avatar name={m.displayName} color={m.color} size={24} title={t('filter.tasksOf', { name: m.displayName })} src={m.avatar} />
            </button>
          ))}
        </div>
      </div>}

      {sprint && mode === 'board' && (
        <SprintBanner
          sprint={sprint}
          tasks={sprintTasks}
          onEdit={() => setModal({ kind: 'sprint', sprint })}
          onDeleted={() => setFilter('all')}
        />
      )}

      {mode === 'stats' ? (
        <StatsView />
      ) : mode === 'calendar' ? (
        <CalendarView
          tasks={visible} events={events} sprints={sprints} members={members}
          onOpenTask={(x) => setModal({ kind: 'task', task: x })}
          onOpenEvent={(e) => setModal({ kind: 'event', event: e })}
          onNewTask={(date) => setModal({ kind: 'task', defaults: { dueDate: date, status: sprint ? 'todo' : 'backlog', sprintId: sprint?.id ?? null, assigneeId: person } })}
          onNewEvent={(date) => setModal({ kind: 'event', defaults: { date } })}
        />
      ) : mode === 'timeline' ? (
        <TimelineView
          tasks={visible} events={events} sprints={sprints} members={members}
          onOpenTask={(x) => setModal({ kind: 'task', task: x })}
          onOpenEvent={(e) => setModal({ kind: 'event', event: e })}
          onNewTask={(date) => setModal({ kind: 'task', defaults: { dueDate: date } })}
          onNewEvent={(date) => setModal({ kind: 'event', defaults: { date } })}
        />
      ) : tasks.length === 0 ? (
        <div className="empty">
          <h3>{t('page.emptyTitle')}</h3>
          <p>{t('page.emptyText')}</p>
          <div className="row">
            <button className="btn primary lg" onClick={() => newTask()}><Plus size={17} />{t('page.firstTask')}</button>
            {sprints.length === 0 && <button className="btn lg" onClick={() => setModal({ kind: 'sprint' })}><Rocket size={17} />{t('page.planSprint')}</button>}
          </div>
        </div>
      ) : (
        <div className="kb-board">
          {TASK_STATUSES.map((status) => {
            const list = byStatus[status];
            const statusLabel = t(`common:taskStatus.${status}`);
            const dropAt = drop && drop.status === status ? drop.index : -1;
            const items: ReactNode[] = [];
            let n = 0;
            for (const x of list) {
              if (x.id !== dragId) {
                if (dropAt === n) items.push(<div key="drop" className="kb-drop" />);
                n++;
              }
              items.push(
                <TaskCard
                  key={x.id}
                  task={x}
                  member={x.assigneeId ? memberById.get(x.assigneeId) : undefined}
                  sprint={view === 'all' && x.sprintId ? sprintById.get(x.sprintId) : undefined}
                  board={x.boardId ? boardById.get(x.boardId) : undefined}
                  dragging={dragId === x.id}
                  onOpen={() => setModal({ kind: 'task', task: x })}
                  onDragStart={(e) => {
                    dragRef.current = x.id;
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', x.title);
                    // Erst nach dem Start umfärben, sonst bricht der Browser das Ziehen ab
                    setTimeout(() => dragRef.current === x.id && setDragId(x.id), 0);
                  }}
                  onDragEnd={endDrag}
                />,
              );
            }
            if (dropAt >= n) items.push(<div key="drop" className="kb-drop" />);

            return (
              <section
                key={status}
                className={cx('kb-col', dropAt >= 0 && 'over')}
                aria-label={statusLabel}
                onDragOver={(e) => {
                  if (!dragRef.current) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const listEl = e.currentTarget.querySelector<HTMLElement>('.kb-list');
                  const index = listEl ? dropIndex(listEl, e.clientY, dragRef.current) : 0;
                  setDrop((d) => (d && d.status === status && d.index === index ? d : { status, index }));
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop((d) => (d?.status === status ? null : d));
                }}
                onDrop={(e) => {
                  const id = dragRef.current;
                  if (!id) return;
                  e.preventDefault();
                  const listEl = e.currentTarget.querySelector<HTMLElement>('.kb-list');
                  move(id, status, listEl ? dropIndex(listEl, e.clientY, id) : 0);
                  endDrag();
                }}
              >
                <header className="kb-col-head">
                  <i className="kb-dot" style={{ background: STATUS_TONE[status] }} />
                  <span>{statusLabel}</span>
                  <span className="count">{list.length}</span>
                  <span className="grow" />
                  <button className="btn icon sm ghost" onClick={() => newTask(status)} aria-label={t('column.addAria', { status: statusLabel })} title={t('column.addTitle')}>
                    <Plus size={15} />
                  </button>
                </header>
                <div className="kb-list">{items}</div>
                <QuickAdd onAdd={(title) => quickAdd(status, title)} />
              </section>
            );
          })}
        </div>
      )}

      {modal?.kind === 'task' && (
        <TaskModal key={modal.task?.id ?? 'new'} task={modal.task} defaults={modal.defaults} onClose={() => setModal(null)} />
      )}
      {modal?.kind === 'event' && (
        <EventModal key={modal.event?.id ?? 'new'} event={modal.event} defaults={modal.defaults} onClose={() => setModal(null)} />
      )}
      {modal?.kind === 'export' && (
        <TaskExportModal sprint={mode === 'board' ? view : 'all'} person={mode === 'stats' ? null : person} onClose={() => setModal(null)} />
      )}
      {modal?.kind === 'sprint' && (
        <SprintModal sprint={modal.sprint} onClose={() => setModal(null)} onCreated={(s) => setFilter(s.id)} />
      )}
    </div>
  );
}
