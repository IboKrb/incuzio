// Weitere Ansichten im Aufgabenbereich: Kalender (Monat) und Zeitstrahl. Beide zeigen Aufgaben mit Fälligkeit,
// Ereignisse (Meilensteine wie „Game-Release“, Termine mit Zeitraum) und Sprints. Ziehen verschiebt das Datum.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Diamond, Flag, GitBranch, Plus, Rocket, Target, Trash2 } from 'lucide-react';
import type { GithubBranch, Member, Sprint, StatsFeature, Task, TaskStatus, TeamEvent } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { i18n } from '../i18n/index.ts';
import { fmtDate, fmtNumber } from '../i18n/format.ts';
import { useTeam } from '../state/team.ts';
import { aliasById, isMulti } from '../lib/repos.ts';
import { motionOn } from '../lib/motion.ts';
import { Avatar, confirmDialog, HuePicker, Menu, MenuItem, Modal, toast } from '../ui.tsx';
import { cx, pastel, todayIso, VIVID } from '../lib/util.ts';

// ───────── Datum ohne Zeitzonen-Fallen: Tage als Zahl seit 1970 ─────────

const DAY = 86_400_000;
export const dayNum = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
};
export const isoOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
/** 0 = Montag … 6 = Sonntag */
const weekday = (n: number) => (new Date(n * DAY).getUTCDay() + 6) % 7;
// Namen von Monaten und Wochentagen kommen aus Intl – in der Sprache der Oberfläche (src/i18n/format.ts)
/** 'JJJJ-MM-TT' → '07.12.2026' / '12/07/2026' / '07.12.2026' */
const dayLabel = (iso: string) => fmtDate(dayNum(iso) * DAY, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
/** Monat mit Jahr: 'Dezember 2026' / 'December 2026' / 'Aralık 2026' */
const monthLabel = (y: number, m: number) => fmtDate(Date.UTC(y, m - 1, 1), { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Kurzer Monat mit Jahr für die Achse des Zeitstrahls */
const tickLabel = (n: number) => fmtDate(n * DAY, { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Wochentage ab Montag, kurz ('Mo' / 'Mon' / 'Pzt') – der 1.1.2024 war ein Montag */
const weekdayLabels = () => Array.from({ length: 7 }, (_, i) => fmtDate(Date.UTC(2024, 0, 1 + i), { weekday: 'short', timeZone: 'UTC' }).replace(/\.$/, ''));
/** Kalenderwoche nach ISO 8601 */
function isoWeek(n: number): number {
  const d = new Date(n * DAY);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - first.getTime()) / DAY - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
}

export const STATUS_COLOR: Record<TaskStatus, string> = {
  backlog: 'var(--text-3)', todo: 'var(--info)', doing: 'var(--accent)',
  review: 'color-mix(in srgb, var(--info) 45%, var(--danger))', done: 'var(--ok)',
};
const eventColor = (e: TeamEvent) => VIVID[e.color] ?? VIVID.purple;

/** Stand von Pull Request und Tests eines Branches als einzelne Angaben („Pull Request #3 offen“, „Tests grün“) – für Tooltips. */
export function branchStateParts(b: Pick<GithubBranch, 'pr' | 'checks'>): string[] {
  const parts: string[] = [];
  if (b.pr) {
    const key = b.pr.state === 'open' ? 'tasks:branch.prOpen' : b.pr.state === 'merged' ? 'tasks:branch.prMerged' : 'tasks:branch.prClosed';
    parts.push(i18n.t(key, { number: b.pr.number }));
  }
  if (b.checks) {
    parts.push(i18n.t(b.checks === 'success' ? 'tasks:branch.checksSuccess' : b.checks === 'failure' ? 'tasks:branch.checksFailure' : 'tasks:branch.checksPending'));
  }
  return parts;
}

export interface ViewProps {
  tasks: Task[];
  events: TeamEvent[];
  sprints: Sprint[];
  members: Member[];
  onOpenTask: (t: Task) => void;
  onOpenEvent: (e: TeamEvent) => void;
  onNewTask: (date: string) => void;
  onNewEvent: (date: string) => void;
}

const moveTask = (id: string, date: string | null) =>
  useTeam.getState().updateTask(id, { dueDate: date }).catch(() => toast(i18n.t('tasks:general.moveFailed'), 'error'));
function moveEvent(ev: TeamEvent, date: string) {
  const shift = dayNum(date) - dayNum(ev.date);
  if (!shift) return;
  void useTeam.getState()
    .updateEvent(ev.id, { date, endDate: ev.endDate ? isoOf(dayNum(ev.endDate) + shift) : null })
    .catch(() => toast(i18n.t('tasks:general.moveFailed'), 'error'));
}

// ───────────────────────── Kalender ─────────────────────────

type Drag = { kind: 'task' | 'event'; id: string };
const DRAG_TYPE = 'application/x-incuzio-date';

export function CalendarView({ tasks, events, sprints, members, onOpenTask, onOpenEvent, onNewTask, onNewEvent }: ViewProps) {
  const { t } = useTranslation(['tasks', 'common']);
  const today = todayIso();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [over, setOver] = useState<string | null>(null);
  const [dayList, setDayList] = useState<string | null>(null);
  const memberById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members]);

  const [y, m] = month.split('-').map(Number);
  const first = dayNum(`${month}-01`);
  const start = first - weekday(first);
  const days = Array.from({ length: 42 }, (_, i) => start + i);
  const shiftMonth = (by: number) => {
    const d = new Date(Date.UTC(y, m - 1 + by, 1));
    setMonth(d.toISOString().slice(0, 7));
  };
  const title = monthLabel(y, m);

  const byDay = useMemo(() => {
    const map = new Map<string, { events: TeamEvent[]; tasks: Task[]; sprints: { s: Sprint; edge: 'start' | 'end' }[] }>();
    const at = (iso: string) => {
      if (!map.has(iso)) map.set(iso, { events: [], tasks: [], sprints: [] });
      return map.get(iso)!;
    };
    for (const e of events) {
      const a = dayNum(e.date), b = e.endDate ? dayNum(e.endDate) : a;
      for (let n = Math.max(a, start); n <= Math.min(b, start + 41); n++) at(isoOf(n)).events.push(e);
    }
    for (const task of tasks) if (task.dueDate) at(task.dueDate).tasks.push(task);
    for (const s of sprints) {
      if (s.startDate) at(s.startDate).sprints.push({ s, edge: 'start' });
      if (s.endDate) at(s.endDate).sprints.push({ s, edge: 'end' });
    }
    return map;
  }, [events, tasks, sprints, start]);

  const undated = useMemo(() => tasks.filter((task) => !task.dueDate && task.status !== 'done'), [tasks]);
  const dragData = (e: ReactDragEvent, d: Drag) => {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(d));
    e.dataTransfer.setData('text/plain', d.id);
    e.dataTransfer.effectAllowed = 'move';
  };
  const dropOn = (e: ReactDragEvent, iso: string | null) => {
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    setOver(null);
    if (!raw) return;
    e.preventDefault();
    const d: Drag = JSON.parse(raw);
    if (d.kind === 'task') void moveTask(d.id, iso);
    else if (iso) {
      const ev = events.find((x) => x.id === d.id);
      if (ev) moveEvent(ev, iso);
    }
  };

  const chipTask = (task: Task) => {
    const who = task.assigneeId ? memberById.get(task.assigneeId) : undefined;
    const late = task.status !== 'done' && !!task.dueDate && task.dueDate < today;
    const info = [task.title, t(`common:taskStatus.${task.status}`), ...(who ? [who.displayName] : []), ...(late ? [t('general.overdue')] : [])];
    return (
      <button
        key={'t' + task.id}
        className={cx('cal-chip task', task.status === 'done' && 'done', late && 'late')}
        draggable
        onDragStart={(e) => dragData(e, { kind: 'task', id: task.id })}
        onClick={(e) => { e.stopPropagation(); onOpenTask(task); }}
        title={info.join(' · ')}
      >
        <i style={{ background: STATUS_COLOR[task.status] }} />
        <span>{task.title}</span>
        {who && <Avatar name={who.displayName} color={who.color} size={14} src={who.avatar} />}
      </button>
    );
  };
  const chipEvent = (e: TeamEvent, iso: string) => (
    <button
      key={'e' + e.id}
      className={cx('cal-chip event', e.kind, e.endDate && iso !== e.date && 'cont')}
      style={{ ['--ev' as string]: eventColor(e) }}
      draggable
      onDragStart={(ev) => dragData(ev, { kind: 'event', id: e.id })}
      onClick={(ev) => { ev.stopPropagation(); onOpenEvent(e); }}
      title={`${e.title}${e.endDate ? ` · ${dayLabel(e.date)}–${dayLabel(e.endDate)}` : ''}`}
    >
      {e.kind === 'milestone' ? <Diamond size={11} fill="currentColor" /> : <Flag size={11} />}
      <span>{e.title}</span>
    </button>
  );

  return (
    <div className="cal-wrap">
      <div className="cal">
        <div className="cal-head">
          <button className="btn icon sm ghost" onClick={() => shiftMonth(-1)} aria-label={t('calendar.prevMonth')}><ChevronLeft size={16} /></button>
          <h2>{title}</h2>
          <button className="btn icon sm ghost" onClick={() => shiftMonth(1)} aria-label={t('calendar.nextMonth')}><ChevronRight size={16} /></button>
          <button className="btn sm" onClick={() => setMonth(today.slice(0, 7))}>{t('general.today')}</button>
        </div>
        <div className="cal-grid" role="grid" aria-label={title}>
          {weekdayLabels().map((d, i) => <div key={i} className="cal-wd">{d}</div>)}
          {days.map((n) => {
            const iso = isoOf(n);
            const info = byDay.get(iso);
            const all = [
              ...(info?.events ?? []).map((e) => chipEvent(e, iso)),
              ...(info?.sprints ?? []).map(({ s, edge }) => {
                const label = edge === 'start' ? t('calendar.sprintStarts', { name: s.name }) : t('calendar.sprintEnds', { name: s.name });
                return (
                  <span key={'s' + s.id + edge} className="cal-sprint" title={label}>
                    <Rocket size={10} />{label}
                  </span>
                );
              }),
              ...(info?.tasks ?? []).map(chipTask),
            ];
            const shown = all.slice(0, 4);
            return (
              <div
                key={iso}
                className={cx('cal-day', iso.slice(0, 7) !== month && 'other', iso === today && 'today', weekday(n) >= 5 && 'weekend', over === iso && 'over')}
                onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver(iso); } }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === iso ? null : o)); }}
                onDrop={(e) => dropOn(e, iso)}
                onDoubleClick={() => onNewTask(iso)}
              >
                <div className="cal-num">
                  <span>{Number(iso.slice(8, 10))}</span>
                  <Menu button={<Plus size={13} />} label={t('calendar.addOn', { date: dayLabel(iso) })} className="cal-add" align="right">
                    <MenuItem icon={<CalendarDays size={15} />} onClick={() => onNewTask(iso)}>{t('calendar.taskOnDay')}</MenuItem>
                    <MenuItem icon={<Diamond size={15} />} onClick={() => onNewEvent(iso)}>{t('calendar.eventOnDay')}</MenuItem>
                  </Menu>
                </div>
                <div className="cal-items">
                  {shown}
                  {all.length > shown.length && (
                    <button className="cal-more" onClick={() => setDayList(iso)}>{t('calendar.more', { n: all.length - shown.length })}</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <aside
        className={cx('cal-side', over === 'none' && 'over')}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver('none'); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === 'none' ? null : o)); }}
        onDrop={(e) => dropOn(e, null)}
      >
        <h3>{t('calendar.undated')} <span className="count">{undated.length}</span></h3>
        <p className="muted">{t('calendar.undatedHint')}</p>
        <div className="cal-side-list">
          {undated.slice(0, 60).map(chipTask)}
          {undated.length > 60 && <span className="muted">{t('general.andMore', { n: undated.length - 60 })}</span>}
        </div>
      </aside>
      {dayList && (
        <Modal title={t('calendar.dayTitle', { date: dayLabel(dayList) })} onClose={() => setDayList(null)} width={420}>
          <div className="cal-daylist">
            {(byDay.get(dayList)?.events ?? []).map((e) => chipEvent(e, dayList))}
            {(byDay.get(dayList)?.tasks ?? []).map(chipTask)}
          </div>
        </Modal>
      )}
    </div>
  );
}

// ───────────────────────── Zeitstrahl ─────────────────────────

type Zoom = 'week' | 'month' | 'quarter';
const PX: Record<Zoom, number> = { week: 34, month: 11, quarter: 4 };

interface Placed<T> { item: T; x: number; w: number; row: number }
/** Verteilt Einträge auf Zeilen, damit sich Beschriftungen nicht überlappen. */
function pack<T>(list: { item: T; x: number; w: number }[]): Placed<T>[] {
  const rows: number[] = [];
  return [...list].sort((a, b) => a.x - b.x).map((p) => {
    let row = rows.findIndex((end) => end <= p.x - 6);
    if (row < 0) {
      row = rows.length;
      rows.push(0);
    }
    rows[row] = p.x + p.w;
    return { ...p, row };
  });
}
const labelWidth = (text: string) => Math.min(260, text.length * 6.9 + 34);
/**
 * Beschriftung eines Balkens (Branch, Feature): passt sie hinein, steht sie im Balken. Sonst steht sie daneben – ganz,
 * solange sie dort Platz hat; nur sehr lange Namen bleiben in einem breiten Balken und enden mit „…“. Der volle Text steht
 * im Tooltip. `w` ist der Platz, den der Eintrag in seiner Zeile braucht – nichts ragt in den Nachbarn.
 */
function barLabel(barW: number, text: string): { out: boolean; w: number } {
  const need = labelWidth(text);
  if (barW >= need || (need > 226 && barW >= 96)) return { out: false, w: barW };
  return { out: true, w: barW + need };
}

export function TimelineView({ tasks, events, sprints, members, onOpenTask, onOpenEvent, onNewEvent }: ViewProps) {
  const { t } = useTranslation(['tasks', 'common']);
  const today = todayIso();
  const [zoom, setZoom] = useState<Zoom>(() => {
    try {
      const z = localStorage.getItem('qb-timeline-zoom');
      return z === 'week' || z === 'month' || z === 'quarter' ? z : 'month';
    } catch {
      return 'month';
    }
  });
  const [focus, setFocus] = useState<string | null>(null); // Meilenstein, über dem die Maus steht
  const [drag, setDrag] = useState<{ kind: 'task' | 'event'; id: string; startX: number; dx: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const px = PX[zoom];
  useEffect(() => {
    try {
      localStorage.setItem('qb-timeline-zoom', zoom);
    } catch { /* egal */ }
  }, [zoom]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members]);
  // Branches aus dem verbundenen Repo: von „angelegt“ bis „gemerged“ – laufende reichen bis heute
  const allBranches = useTeam((s) => s.branches);
  // Bei mehreren Repos trägt jeder Balken den Kurznamen seines Repos: „web · qb-12-login“
  const github = useTeam((s) => s.github);
  const branchLabel = (b: GithubBranch) => {
    const alias = isMulti(github) ? aliasById(github, b.repoId) : undefined;
    return alias ? `${alias} · ${b.name}` : b.name;
  };
  const isoLocal = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const branchSpans = allBranches.filter((b) => !b.deleted || b.mergedAt).map((b) => ({ b, a: isoLocal(b.createdAt), end: b.mergedAt ? isoLocal(b.mergedAt) : today }));
  // Features: Elemente der Art Ziel/Feature – von der ersten angefangenen Aufgabe bis alle erledigt sind
  const teamId = useTeam((s) => s.teamId)!;
  const [features, setFeatures] = useState<StatsFeature[]>([]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      api.get<{ features: StatsFeature[] }>(`/teams/${teamId}/features?tz=${new Date().getTimezoneOffset()}`)
        .then((r) => { if (alive) setFeatures(r.features); })
        .catch(() => { /* ohne Features bleibt die Spur einfach weg */ });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [teamId, tasks]);
  const featureSpans = features.filter((x) => x.startedAt || x.doneAt).map((x) => {
    const a = x.startedAt ?? x.doneAt!;
    const end = x.doneAt ?? today;
    return { x, a, end: end < a ? a : end };
  });

  // Zeitraum: alles, was einen Termin hat, plus heute – mit etwas Luft
  const t0 = dayNum(today);
  const dates = [
    t0,
    ...events.flatMap((e) => [dayNum(e.date), e.endDate ? dayNum(e.endDate) : dayNum(e.date)]),
    ...tasks.filter((task) => task.dueDate).map((task) => dayNum(task.dueDate!)),
    ...sprints.flatMap((s) => [s.startDate, s.endDate].filter(Boolean).map((d) => dayNum(d!))),
    ...branchSpans.flatMap((x) => [dayNum(x.a), dayNum(x.end)]),
    ...featureSpans.flatMap((x) => [dayNum(x.a), dayNum(x.end)]),
  ];
  const from = Math.min(...dates) - 21;
  const to = Math.max(Math.max(...dates) + 45, from + 120);
  const width = (to - from + 1) * px;
  const xOf = (iso: string) => (dayNum(iso) - from) * px;

  // Beim Öffnen und beim Zoomen „heute“ ins Bild holen
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, (t0 - from) * px - el.clientWidth * 0.3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);
  // Wächst der Zeitraum nach vorn (z. B. wenn die Features nachladen), bleibt der sichtbare Ausschnitt stehen
  const lastFrom = useRef(from);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && from !== lastFrom.current) el.scrollLeft += (lastFrom.current - from) * px;
    lastFrom.current = from;
  }, [from, px]);

  const shift =(kind: 'task' | 'event', id: string) => (drag && drag.kind === kind && drag.id === id ? Math.round(drag.dx / px) * px : 0);

  const evPlaced = pack(events.map((e) => {
    const x = xOf(e.date);
    const bar = e.endDate ? (dayNum(e.endDate) - dayNum(e.date) + 1) * px : 0;
    return { item: e, x, w: Math.max(bar, (e.kind === 'milestone' ? 18 : 6) + labelWidth(e.title)) };
  }));
  const spPlaced = pack(sprints.filter((s) => s.startDate || s.endDate).map((s) => {
    const a = s.startDate ?? s.endDate!;
    const b = s.endDate ?? s.startDate!;
    const x = xOf(a);
    return { item: s, x, w: Math.max((dayNum(b) - dayNum(a) + 1) * px, labelWidth(s.name)) };
  }));
  // Branches und Features: Balken so lang wie die Laufzeit (mindestens 26 px), die Beschriftung im Balken oder daneben
  const brPlaced = pack(branchSpans.map((x) => {
    const bar = Math.max(26, (dayNum(x.end) - dayNum(x.a) + 1) * px);
    const lb = barLabel(bar, branchLabel(x.b));
    return { item: { ...x, bar, out: lb.out }, x: xOf(x.a), w: lb.w };
  }));
  const ftPlaced = pack(featureSpans.map((s) => {
    const bar = Math.max(26, (dayNum(s.end) - dayNum(s.a) + 1) * px);
    const lb = barLabel(bar, s.x.name);
    return { item: { ...s, bar, out: lb.out }, x: xOf(s.a), w: lb.w };
  }));
  const taskPlaced = pack(tasks.filter((task) => task.dueDate).map((task) => ({ item: task, x: xOf(task.dueDate!) - 6, w: labelWidth(task.title) + 12 })));

  const focusEvent = focus ? events.find((e) => e.id === focus) : null;
  const openBefore = (e: TeamEvent) => tasks.filter((task) => task.dueDate && task.dueDate <= e.date && task.status !== 'done');

  const ROW = 30;
  const laneH = (rows: number) => Math.max(1, rows) * ROW + 16;
  const evRows = Math.max(0, ...evPlaced.map((p) => p.row + 1));
  const spRows = Math.max(0, ...spPlaced.map((p) => p.row + 1));
  const tkRows = Math.max(0, ...taskPlaced.map((p) => p.row + 1));
  const brRows = Math.max(0, ...brPlaced.map((p) => p.row + 1));
  const ftRows = Math.max(0, ...ftPlaced.map((p) => p.row + 1));

  // Monate und Wochen für die Kopfzeile: der Monat oben, die Woche (nur in der Wochenansicht) in einer eigenen Zeile
  // darunter – so überlappen „KW 49“ und „Dez. 2026“ nicht, wenn der Monat kurz nach einem Montag beginnt
  const ticks: { x: number; month?: string; week?: string; major: boolean }[] = [];
  for (let n = from; n <= to; n++) {
    const first = isoOf(n).endsWith('-01');
    const monday = zoom !== 'quarter' && weekday(n) === 0;
    if (!first && !monday) continue;
    ticks.push({
      x: (n - from) * px,
      major: first,
      ...(first ? { month: tickLabel(n) } : {}),
      ...(monday && zoom === 'week' ? { week: t('timeline.week', { week: isoWeek(n) }) } : {}),
    });
  }

  const startDrag = (e: ReactPointerEvent, kind: 'task' | 'event', id: string) => {
    if (e.button !== 0) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch { /* Zeiger schon weg */ }
    setDrag({ kind, id, startX: e.clientX, dx: 0 });
  };
  const moveDrag = (e: ReactPointerEvent) => {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.startX });
  };
  /** true, wenn wirklich gezogen wurde (dann kein Klick) */
  const endDrag = (): boolean => {
    if (!drag) return false;
    const days = Math.round(drag.dx / px);
    setDrag(null);
    if (!days) return Math.abs(drag.dx) > 4;
    if (drag.kind === 'task') {
      const task = tasks.find((x) => x.id === drag.id);
      if (task?.dueDate) void moveTask(task.id, isoOf(dayNum(task.dueDate) + days));
    } else {
      const ev = events.find((x) => x.id === drag.id);
      if (ev) moveEvent(ev, isoOf(dayNum(ev.date) + days));
    }
    return true;
  };

  // Tooltips: einzelne Angaben mit „ · “ dazwischen
  const eventTitle = (e: TeamEvent) => t('timeline.dragTitle', {
    info: [
      e.title,
      `${dayLabel(e.date)}${e.endDate ? '–' + dayLabel(e.endDate) : ''}`,
      ...(e.kind === 'milestone' ? [t('timeline.openBefore', { count: openBefore(e).length })] : []),
    ].join(' · '),
  });
  const featureTitle = (ft: StatsFeature, a: string) => {
    const info = [`${ft.name}${ft.state ? ` (${ft.state})` : ''}`, t('timeline.feature.progress', { done: ft.done, total: ft.tasks })];
    if (ft.effort) info.push(t('timeline.feature.effort', { effort: ft.effort }));
    if (!ft.doneAt) info.push(t('timeline.feature.runningSince', { date: dayLabel(a) }));
    else if (ft.days !== null) info.push(t('timeline.feature.doneAfter', { date: dayLabel(ft.doneAt), days: fmtNumber(ft.days) }));
    else info.push(t('timeline.feature.doneOn', { date: dayLabel(ft.doneAt) }));
    return t('timeline.feature.title', { info: info.join(' · ') });
  };
  const branchTitle = (b: GithubBranch) => [
    isMulti(github) ? t('branch.inRepo', { repo: aliasById(github, b.repoId) ?? '', name: b.name }) : b.name,
    ...(b.task ? [b.task.num != null ? t('branch.task', { num: b.task.num, title: b.task.title }) : t('branch.taskNoNum', { title: b.task.title })] : []),
    ...branchStateParts(b),
    ...(b.mergedAt ? [] : [t('branch.running')]),
  ].join(' · ');

  const dated = tasks.filter((task) => task.dueDate).length;
  const summary = [
    t('timeline.events', { count: events.length }),
    t('timeline.dated', { count: dated }),
    ...(tasks.length > dated ? [t('timeline.undated', { n: tasks.length - dated })] : []),
  ].join(' · ');
  return (
    <div className="tl">
      <div className="tl-bar">
        <div className="seg">
          {(Object.keys(PX) as Zoom[]).map((z) => <button key={z} className={zoom === z ? 'on' : ''} onClick={() => setZoom(z)}>{t(`timeline.zoom.${z}`)}</button>)}
        </div>
        <button className="btn sm" onClick={() => {
          const el = scroller.current;
          // Weich nur, wenn Bewegung erlaubt ist (Systemeinstellung, Schalter im Benutzermenü, sichtbarer Tab)
          if (el) el.scrollTo({ left: Math.max(0, (t0 - from) * px - el.clientWidth * 0.3), behavior: motionOn() ? 'smooth' : 'auto' });
        }}>{t('general.today')}</button>
        <span className="muted tl-sum">{summary}</span>
        {focusEvent && (
          <span className="chip accent tl-focus">
            {t('timeline.openUntil', { title: focusEvent.title, n: openBefore(focusEvent).length })}
          </span>
        )}
      </div>
      <div className="tl-scroll" ref={scroller}>
        <div className={cx('tl-canvas', zoom === 'week' && 'weeks')} style={{ width }} onPointerMove={moveDrag}>
          <div className="tl-axis">
            {ticks.map((tick, i) => (
              <div key={i} className={cx('tl-tick', tick.major && 'major')} style={{ left: tick.x }}>
                {tick.month && <span className="tl-month">{tick.month}</span>}
                {tick.week && <span className="tl-week">{tick.week}</span>}
              </div>
            ))}
          </div>
          {/* Hilfslinien: Monate, Meilensteine, heute */}
          <div className="tl-guides">
            {ticks.filter((tick) => tick.major).map((tick, i) => <i key={i} className="tl-guide" style={{ left: tick.x }} />)}
            {events.filter((e) => e.kind === 'milestone').map((e) => (
              <i key={e.id} className={cx('tl-guide milestone', focus === e.id && 'on')} style={{ left: xOf(e.date) + px / 2 + shift('event', e.id), ['--ev' as string]: eventColor(e) }} />
            ))}
            <i className="tl-today" style={{ left: (t0 - from) * px + px / 2 }}><span>{t('general.today')}</span></i>
          </div>

          <section className="tl-lane" style={{ height: laneH(evRows) }}>
            <h4><Diamond size={12} />{t('timeline.lanes.events')}</h4>
            {evPlaced.map(({ item: e, x, row }) => {
              const bar = e.endDate ? (dayNum(e.endDate) - dayNum(e.date) + 1) * px : 0;
              return (
                <button
                  key={e.id}
                  className={cx('tl-ev', e.kind, drag?.id === e.id && 'dragging')}
                  style={{ left: x + shift('event', e.id), top: 22 + row * ROW, ['--ev' as string]: eventColor(e) }}
                  onPointerDown={(ev) => startDrag(ev, 'event', e.id)}
                  onPointerUp={(ev) => { if (!endDrag()) onOpenEvent(e); ev.stopPropagation(); }}
                  onMouseEnter={() => e.kind === 'milestone' && setFocus(e.id)}
                  onMouseLeave={() => setFocus((f) => (f === e.id ? null : f))}
                  title={eventTitle(e)}
                >
                  {e.kind === 'milestone'
                    ? <i className="tl-diamond" style={{ marginLeft: px / 2 - 7 }} />
                    : <i className="tl-range" style={{ width: Math.max(px, bar) }} />}
                  <span>{e.title}</span>
                </button>
              );
            })}
            {!events.length && <p className="tl-empty">{t('timeline.noEvents')}</p>}
          </section>

          {spPlaced.length > 0 && (
            <section className="tl-lane" style={{ height: laneH(spRows) }}>
              <h4><Rocket size={12} />{t('timeline.lanes.sprints')}</h4>
              {spPlaced.map(({ item: s, x, row }) => {
                const a = s.startDate ?? s.endDate!;
                const b = s.endDate ?? s.startDate!;
                return (
                  <div key={s.id} className={cx('tl-sprint', s.status)} style={{ left: x, top: 22 + row * ROW, width: (dayNum(b) - dayNum(a) + 1) * px }} title={`${s.name}${s.goal ? ' – ' + s.goal : ''}`}>
                    <span>{s.name}</span>
                  </div>
                );
              })}
            </section>
          )}

          {ftPlaced.length > 0 && (
            <section className="tl-lane" style={{ height: laneH(ftRows) }}>
              <h4><Target size={12} />{t('timeline.lanes.features')}</h4>
              {ftPlaced.map(({ item: { x: ft, a, bar, out }, x, row }) => (
                <Link
                  key={`${ft.boardId}:${ft.id}`} to={`/t/${teamId}/b/${ft.boardId}?item=${ft.id}`}
                  className={cx('tl-sprint', 'tl-feature', ft.doneAt ? 'done' : 'active', out && 'out')}
                  style={{ left: x, top: 22 + row * ROW, width: bar }}
                  title={featureTitle(ft, a)}
                >
                  {ft.doneAt && <Check size={11} />}
                  <span>{ft.name}</span>
                </Link>
              ))}
            </section>
          )}

          {brPlaced.length > 0 && (
            <section className="tl-lane" style={{ height: laneH(brRows) }}>
              <h4><GitBranch size={12} />{t('timeline.lanes.branches')}</h4>
              {brPlaced.map(({ item: { b, bar, out }, x, row }) => (
                <a
                  key={`${b.repoId}:${b.name}`} href={b.pr?.url ?? b.url} target="_blank" rel="noopener noreferrer"
                  className={cx('tl-sprint', 'tl-branch', b.mergedAt ? 'done' : 'active', b.checks === 'failure' && 'bad', out && 'out')}
                  style={{ left: x, top: 22 + row * ROW, width: bar }}
                  title={branchTitle(b)}
                >
                  <span>{branchLabel(b)}</span>
                </a>
              ))}
            </section>
          )}

          <section className="tl-lane tasks" style={{ height: laneH(tkRows) }}>
            <h4><CalendarDays size={12} />{t('timeline.lanes.tasks')}</h4>
            {taskPlaced.map(({ item: task, x, row }) => {
              const who = task.assigneeId ? memberById.get(task.assigneeId) : undefined;
              const late = task.status !== 'done' && task.dueDate! < today;
              const dim = !!focusEvent && !(task.dueDate! <= focusEvent.date && task.status !== 'done');
              const info = [
                task.title,
                t('timeline.dueOn', { date: dayLabel(task.dueDate!) }),
                t(`common:taskStatus.${task.status}`),
                ...(who ? [who.displayName] : []),
                ...(late ? [t('general.overdue')] : []),
              ].join(' · ');
              return (
                <button
                  key={task.id}
                  className={cx('tl-task', task.status === 'done' && 'done', late && 'late', dim && 'dim', drag?.id === task.id && 'dragging')}
                  style={{ left: x + px / 2 + shift('task', task.id), top: 22 + row * ROW }}
                  onPointerDown={(ev) => startDrag(ev, 'task', task.id)}
                  onPointerUp={(ev) => { if (!endDrag()) onOpenTask(task); ev.stopPropagation(); }}
                  title={t('timeline.dragTitle', { info })}
                >
                  <i style={{ background: STATUS_COLOR[task.status] }} />
                  <span>{task.title}</span>
                  {who && <Avatar name={who.displayName} color={who.color} size={14} src={who.avatar} />}
                </button>
              );
            })}
            {!dated && <p className="tl-empty">{t('timeline.noDated')}</p>}
          </section>
        </div>
      </div>
      <p className="muted tl-hint">{t('timeline.hint')}</p>
    </div>
  );
}

// ───────────────────────── Ereignis bearbeiten ─────────────────────────

export function EventModal({ event, defaults, onClose }: { event?: TeamEvent; defaults?: Partial<TeamEvent>; onClose: () => void }) {
  const { t } = useTranslation(['tasks', 'common']);
  const tasks = useTeam((s) => s.tasks);
  const init: Partial<TeamEvent> = event ?? defaults ?? {};
  const [title, setTitle] = useState(init.title ?? '');
  const [kind, setKind] = useState<TeamEvent['kind']>(init.kind ?? 'milestone');
  const [date, setDate] = useState(init.date ?? todayIso());
  const [endDate, setEndDate] = useState(init.endDate ?? '');
  const [color, setColor] = useState(init.color ?? 'purple');
  const [description, setDescription] = useState(init.description ?? '');
  const [busy, setBusy] = useState(false);
  const before = useMemo(() => (kind === 'milestone' && date ? tasks.filter((task) => task.dueDate && task.dueDate <= date) : []), [tasks, kind, date]);
  const open = before.filter((task) => task.status !== 'done');

  async function save() {
    if (!title.trim() || !date) return;
    if (kind === 'event' && endDate && endDate < date) {
      toast(t('event.endBeforeStart'), 'error');
      return;
    }
    setBusy(true);
    const body = { title: title.trim(), kind, date, endDate: kind === 'event' && endDate ? endDate : null, color, description };
    try {
      if (event) await useTeam.getState().updateEvent(event.id, body);
      else await useTeam.getState().createEvent(body);
      onClose();
    } catch (err: any) {
      toast(err?.message || t('event.saveFailed'), 'error');
      setBusy(false);
    }
  }
  async function remove() {
    if (!event) return;
    const ok = await confirmDialog({ title: t('event.deleteTitle'), text: t('event.deleteText', { title: event.title }), confirmLabel: t('common:actions.delete'), danger: true });
    if (!ok) return;
    await useTeam.getState().deleteEvent(event.id).catch(() => toast(t('event.deleteFailed'), 'error'));
    onClose();
  }

  return (
    <Modal
      title={event ? t('event.heading') : t('event.newTitle')}
      onClose={onClose}
      width={520}
      footer={(
        <>
          {event && <button className="btn ghost danger" onClick={remove} style={{ marginRight: 'auto' }}><Trash2 size={15} />{t('common:actions.delete')}</button>}
          <button className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy || !title.trim() || !date} onClick={save}>{event ? t('common:actions.save') : t('event.add')}</button>
        </>
      )}
    >
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="field">
          <span>{t('modal.title')}</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('event.titlePlaceholder')} maxLength={120} autoFocus required />
        </label>
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          <button type="button" className={kind === 'milestone' ? 'on' : ''} onClick={() => { setKind('milestone'); if (color === 'teal') setColor('purple'); }}><Diamond size={13} />{t('event.milestone')}</button>
          <button type="button" className={kind === 'event' ? 'on' : ''} onClick={() => { setKind('event'); if (color === 'purple') setColor('teal'); }}><Flag size={13} />{t('event.range')}</button>
        </div>
        <div className="form-row">
          <label className="field">
            <span>{kind === 'event' ? t('event.from') : t('event.date')}</span>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          {kind === 'event' && (
            <label className="field">
              <span>{t('event.until')} <span className="faint">{t('general.optional')}</span></span>
              <input className="input" type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          )}
        </div>
        <div className="field">
          <span>{t('event.color')}</span>
          <HuePicker value={color} onChange={setColor} />
        </div>
        <label className="field">
          <span>{t('modal.description')} <span className="faint">{t('general.optional')}</span></span>
          <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} />
        </label>
        {kind === 'milestone' && date && (
          <div className="ev-before">
            <b>{t('event.dueBefore', { count: before.length })}</b>
            {before.length > 0 && <span className={cx('chip', open.length ? 'danger' : 'ok')}>{open.length ? t('event.stillOpen', { n: open.length }) : t('event.allDone')}</span>}
            {open.length > 0 && (
              <ul>
                {open.slice(0, 8).map((task) => <li key={task.id}><i style={{ background: STATUS_COLOR[task.status] }} />{task.title}<span className="faint">{dayLabel(task.dueDate!)}</span></li>)}
                {open.length > 8 && <li className="faint">{t('general.andMore', { n: open.length - 8 })}</li>}
              </ul>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

export const eventPastel = (e: TeamEvent) => pastel(e.color);
