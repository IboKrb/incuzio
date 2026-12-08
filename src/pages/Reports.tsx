// Seite „Berichte“: gespeicherte Momentaufnahmen (Sprint-Bericht, Wochenstatus, Projektstand) und der Dialog, mit dem
// man einen neuen anlegt. Gerechnet wird auf dem Server (server/reports.ts) – hier wird nur ausgewählt und angezeigt.
// Die Ansicht eines Berichts steht in ReportView.tsx.
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bot, CalendarDays, Compass, Ellipsis, FileDown, FileText, MessageSquareText, Plus, Rocket, Trash2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { REPORT_KINDS, REPORT_LIMITS } from '../../shared/types.ts';
import type { ReportDoc, ReportKind, ReportSummary, Sprint } from '../../shared/types.ts';
import { nameFrom, save } from '../board/export.ts';
import { i18n, langHeaders, useLang } from '../i18n/index.ts';
import { fmtDate, fmtShortDate } from '../i18n/format.ts';
import { activityText } from '../lib/activity-text.ts';
import { api } from '../lib/api.ts';
import { cx, todayIso } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { confirmDialog, Menu, MenuItem, Modal, Spinner, toast } from '../ui.tsx';

/** Was der Server beim Erstellen und Lesen zurückgibt */
export interface LoadedReport { report: ReportSummary; doc: ReportDoc }

export const KIND_ICON: Record<ReportKind, LucideIcon> = { sprint: Rocket, weekly: CalendarDays, project: Compass };

type Filter = 'all' | ReportKind;
const FILTERS = ['all', ...REPORT_KINDS] as const satisfies readonly Filter[];
type WeekChoice = 'current' | 'last' | 'pick';
const WEEK_CHOICES = ['current', 'last', 'pick'] as const satisfies readonly WeekChoice[];

// ───────── Tage (Ortszeit des Browsers – der Server bekommt dieselbe Zeitverschiebung mit) ─────────

/** 2026-11-30 als Ortsdatum (new Date('2026-11-30') wäre UTC und westlich von Greenwich der Vortag) */
const localDay = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) || 1);
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (iso: string, n: number) => {
  const d = localDay(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
/** Montag der Woche, in der der Tag liegt (die Woche läuft Mo–So, wie auf dem Server) */
const mondayOf = (iso: string) => addDays(iso, -((localDay(iso).getDay() + 6) % 7));
const FULL: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' };
const SHORT: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Zeitraum eines Berichts für die Liste: ein Tag oder „30.11. – 06.12.2026“ */
export function periodText(from: string | null, to: string | null): string {
  const f = from && DAY_RE.test(from) ? from : null;
  const e = to && DAY_RE.test(to) ? to : null;
  if (!f) return e ? fmtDate(localDay(e), FULL) : '';
  if (!e || e === f) return fmtDate(localDay(f), FULL);
  return i18n.t('reports:list.range', { from: f.slice(0, 4) === e.slice(0, 4) ? fmtShortDate(localDay(f), SHORT) : fmtDate(localDay(f), FULL), to: fmtDate(localDay(e), FULL) });
}

/**
 * Der automatische Titel, so wie ihn der Server bildet (server-content:activity.reportTitle.*). Die Texte kennt die App
 * schon, weil das Aktivitäts-Protokoll damit dieselben Titel in der Sprache des Betrachters zeigt.
 */
export function autoTitle(kind: ReportKind, o: { name?: string; from?: string; to?: string; day?: string }): string {
  const params = kind === 'sprint' ? { name: o.name ?? '' } : kind === 'weekly' ? { range: { day: o.from, end: o.to } } : { date: { day: o.day } };
  return activityText({ text: '', meta: { i18n: { key: `server-content:activity.reportTitle.${kind}`, params } } }) || i18n.t(`reports:kind.${kind}`);
}

// ───────── Aktionen, die Liste und Ansicht teilen ─────────

/** Holt die fertige Datei vom Server und reicht sie zum Speichern weiter (wie TaskExport.tsx). */
export async function downloadReport(id: string, format: 'md' | 'pdf', title: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/reports/${encodeURIComponent(id)}/export?format=${format}`, { credentials: 'same-origin', headers: langHeaders() });
  } catch {
    toast(i18n.t('common:errors.network'), 'error');
    return;
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    toast(data?.error || i18n.t('reports:view.failed'), 'error', 6000);
    return;
  }
  const name = nameFrom(res.headers.get('Content-Disposition')) ?? `${title.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 100)}.${format}`;
  save(await res.blob(), name);
  toast(i18n.t('reports:view.saved', { name }), 'ok');
}

/** Fragt nach und löscht. true = gelöscht. */
export async function deleteReport(report: ReportSummary): Promise<boolean> {
  const ok = await confirmDialog({
    title: i18n.t('reports:view.deleteTitle'),
    text: i18n.t('reports:view.deleteText', { title: report.title }),
    confirmLabel: i18n.t('reports:view.delete'),
    danger: true,
  });
  if (!ok) return false;
  try {
    await api.del(`/reports/${report.id}`);
    toast(i18n.t('reports:view.deleted'), 'ok');
    return true;
  } catch (err) {
    toast((err as { message?: string })?.message || i18n.t('common:errors.deleteFailed'), 'error');
    return false;
  }
}

/** Legt einen Bericht an. Fehler kommen als Text vom Server (Grenzen, unbekannter Sprint …). */
export function createReport(teamId: string, body: Record<string, unknown>): Promise<LoadedReport> {
  return api.post<LoadedReport>(`/teams/${teamId}/reports`, { ...body, tz: new Date().getTimezoneOffset() });
}

// ───────── Liste ─────────

export function ReportsPage() {
  const { t } = useTranslation(['reports', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const tick = useTeam((s) => s.reportsTick);
  const lang = useLang();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('all');
  const [list, setList] = useState<ReportSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [modal, setModal] = useState<null | { kind?: ReportKind; sprintId?: string }>(null);

  // Aus dem Sprint-Menü: ?new=sprint&sprint=<id> öffnet den Dialog mit diesem Sprint; danach ist die Adresse wieder sauber
  useEffect(() => {
    const kind = params.get('new');
    if (kind === null) return;
    setModal({ kind: REPORT_KINDS.find((k) => k === kind), sprintId: params.get('sprint') ?? undefined });
    setParams({}, { replace: true });
  }, [params, setParams]);

  // Neu laden, wenn jemand (auch eine KI) einen Bericht erstellt, ändert oder löscht – und bei Sprachwechsel (Titel)
  useEffect(() => {
    let alive = true;
    const kind = filter === 'all' ? '' : `&kind=${filter}`;
    api.get<{ reports: ReportSummary[]; more: boolean }>(`/teams/${teamId}/reports?limit=${REPORT_LIMITS.page}${kind}`)
      .then((r) => {
        if (!alive) return;
        setList(r.reports);
        setMore(r.more);
        setFailed('');
      })
      .catch((err) => alive && setFailed((err as { message?: string })?.message || t('view.loadFailed')));
    return () => { alive = false; };
    // t fehlt mit Absicht: es folgt der Sprache, und lang steht schon drin
  }, [teamId, filter, tick, lang]);

  async function loadOlder() {
    const last = list?.[list.length - 1];
    if (!last || loadingMore) return;
    setLoadingMore(true);
    try {
      const kind = filter === 'all' ? '' : `&kind=${filter}`;
      const r = await api.get<{ reports: ReportSummary[]; more: boolean }>(`/teams/${teamId}/reports?limit=${REPORT_LIMITS.page}&before=${last.createdAt}${kind}`);
      setList((prev) => [...(prev ?? []), ...r.reports.filter((x) => !(prev ?? []).some((p) => p.id === x.id))]);
      setMore(r.more);
    } catch (err) {
      toast((err as { message?: string })?.message || t('view.loadFailed'), 'error');
    } finally {
      setLoadingMore(false);
    }
  }

  const empty = !!list && !list.length && filter === 'all';
  return (
    <div className="page rp-page">
      <div className="page-head">
        <div>
          <h1>{t('title')}</h1>
          <p className="muted">{t('intro')}</p>
        </div>
        {!empty && (
          <button type="button" className="btn primary" onClick={() => setModal({})}>
            <Plus size={16} />{t('new')}
          </button>
        )}
      </div>

      {failed ? <p className="form-error" role="alert">{failed}</p> : !list ? <Spinner /> : empty ? (
        <div className="empty rp-empty">
          <FileText size={28} />
          <h3>{t('empty.title')}</h3>
          <p>{t('empty.text')}</p>
          <button type="button" className="btn primary" onClick={() => setModal({})}><Plus size={16} />{t('empty.action')}</button>
          <p className="rp-agents"><Bot size={14} /><span>{t('empty.agents')}</span></p>
        </div>
      ) : (
        <>
          <div className="rp-bar">
            <div className="seg" role="group" aria-label={t('filter.aria')}>
              {FILTERS.map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(`filter.${f}`)}</button>
              ))}
            </div>
          </div>
          {!list.length ? <p className="faint">{t('list.none')}</p> : (
            <ul className="rp-rows">
              {list.map((r) => (
                <ReportRow key={r.id} report={r} teamId={teamId} onDeleted={() => setList((prev) => (prev ?? []).filter((x) => x.id !== r.id))} />
              ))}
            </ul>
          )}
          {more && (
            <div className="rp-more-row">
              <button type="button" className="btn" onClick={loadOlder} disabled={loadingMore} aria-busy={loadingMore}>
                {loadingMore ? t('list.loadingMore') : t('list.more')}
              </button>
            </div>
          )}
        </>
      )}

      {modal && <NewReportModal initial={modal} onClose={() => setModal(null)} />}
    </div>
  );
}

function ReportRow({ report: r, teamId, onDeleted }: { report: ReportSummary; teamId: string; onDeleted: () => void }) {
  const { t } = useTranslation(['reports', 'common']);
  const Icon = KIND_ICON[r.kind] ?? FileText;
  const period = periodText(r.periodFrom, r.periodTo);
  // Zeitraum · von Anna [KI] · Datum · mit Fazit – die Art steht im automatischen Titel schon drin, bei einem eigenen vorn
  const parts: ReactNode[] = [];
  if (r.customTitle) parts.push(<span key="kind">{t(`kind.${r.kind}`)}</span>);
  if (period) parts.push(<span key="period">{period}</span>);
  parts.push(
    <span key="by" className="rp-by">
      {t('list.by', { name: r.actor })}
      {r.via !== 'app' && <span className="chip info" title={t('list.aiHint')}>{t('list.ai')}</span>}
    </span>,
  );
  parts.push(<span key="at">{fmtDate(r.createdAt)}</span>);
  if (r.note) parts.push(<span key="note" className="rp-has-note"><MessageSquareText size={12} aria-hidden="true" />{t('list.hasNote')}</span>);
  return (
    <li className="card rp-row">
      <span className={cx('rp-kind', `is-${r.kind}`)} aria-hidden="true"><Icon size={17} /></span>
      <div className="rp-row-main">
        <Link className="rp-row-title" to={`/t/${teamId}/reports/${r.id}`}>{r.title}</Link>
        <div className="rp-meta">
          {!r.customTitle && <span className="sr-only">{t(`kind.${r.kind}`)}</span>}
          {parts.flatMap((p, i) => (i ? [<span key={`dot${i}`} className="rp-dot" aria-hidden="true">·</span>, p] : [p]))}
        </div>
      </div>
      <Menu button={<Ellipsis size={17} />} label={t('list.options', { title: r.title })} className="btn icon sm ghost">
        <MenuItem icon={<FileDown size={15} />} onClick={() => void downloadReport(r.id, 'md', r.title)}>{t('view.markdown')}</MenuItem>
        <MenuItem icon={<FileDown size={15} />} onClick={() => void downloadReport(r.id, 'pdf', r.title)}>{t('view.pdf')}</MenuItem>
        {r.can?.delete && (
          <>
            <div className="menu-sep" />
            <MenuItem icon={<Trash2 size={15} />} danger onClick={() => void deleteReport(r).then((ok) => ok && onDeleted())}>{t('view.delete')}</MenuItem>
          </>
        )}
      </Menu>
    </li>
  );
}

// ───────── Dialog „Neuer Bericht“ ─────────

/** Vorauswahl: der laufende Sprint, sonst der zuletzt abgeschlossene, sonst der erste. */
function defaultSprint(sprints: Sprint[]): Sprint | undefined {
  const active = sprints.find((s) => s.status === 'active');
  if (active) return active;
  const done = sprints.filter((s) => s.status === 'done')
    .sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? '') || b.createdAt - a.createdAt);
  return done[0] ?? sprints[0];
}

export function NewReportModal({ initial, onClose }: { initial: { kind?: ReportKind; sprintId?: string }; onClose: () => void }) {
  const { t } = useTranslation(['reports', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const sprints = useTeam((s) => s.sprints);
  const navigate = useNavigate();
  const today = todayIso();

  const [kind, setKind] = useState<ReportKind>(initial.kind ?? (sprints.length ? 'sprint' : 'weekly'));
  const [sprintId, setSprintId] = useState(initial.sprintId ?? '');
  // Montags geht es meist um die Woche, die gerade zu Ende ging
  const [week, setWeek] = useState<WeekChoice>(() => (new Date().getDay() === 1 ? 'last' : 'current'));
  const [picked, setPicked] = useState(today);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // Gewählter Sprint – solange keiner gewählt ist (oder es ihn nicht gibt), die Vorauswahl
  const sprint = sprints.find((s) => s.id === sprintId) ?? defaultSprint(sprints);
  const range = useMemo(() => {
    const from = week === 'current' ? mondayOf(today) : week === 'last' ? addDays(mondayOf(today), -7) : DAY_RE.test(picked) ? mondayOf(picked) : null;
    return from ? { from, to: addDays(from, 6) } : null;
  }, [week, picked, today]);

  const placeholder = kind === 'sprint' ? (sprint ? autoTitle('sprint', { name: sprint.name }) : '')
    : kind === 'weekly' ? (range ? autoTitle('weekly', { from: range.from, to: range.to }) : '')
      : autoTitle('project', { day: today });
  const blocked = busy || (kind === 'sprint' && !sprint) || (kind === 'weekly' && !range);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (blocked) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = { kind };
      if (kind === 'sprint') body.sprint = sprint!.id;
      if (kind === 'weekly') body.week = week === 'pick' ? range!.from : week;
      if (title.trim()) body.title = title.trim();
      if (note.trim()) body.note = note.trim();
      const loaded = await createReport(teamId, body);
      toast(t('create.saved'), 'ok');
      onClose();
      navigate(`/t/${teamId}/reports/${loaded.report.id}`, { state: { loaded } });
    } catch (err) {
      // Dialog bleibt mit allen Eingaben offen
      toast((err as { message?: string })?.message || t('common:errors.generic'), 'error', 6000);
      setBusy(false);
    }
  }

  // Enter sendet auch aus der Auswahl heraus, Strg/Cmd+Enter auch aus dem Fazit
  function onKey(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'SELECT' || (tag === 'TEXTAREA' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      void submit();
    }
  }

  const fromMenu = !!initial.kind;
  return (
    <Modal title={t('create.title')} onClose={onClose} width={520}>
      <form className="form rp-create" onSubmit={submit} onKeyDown={onKey}>
        <div className="field">
          <span id="rp-kind-label">{t('create.kind')}</span>
          <div className="seg kb-seg rp-kinds" role="group" aria-labelledby="rp-kind-label">
            {REPORT_KINDS.map((k) => {
              const Icon = KIND_ICON[k];
              return (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} autoFocus={!fromMenu && kind === k}>
                  <Icon size={14} aria-hidden="true" />{t(`kind.${k}`)}
                </button>
              );
            })}
          </div>
          <small>{t(`kindHint.${kind}`)}</small>
        </div>

        {kind === 'sprint' && (sprints.length ? (
          <label className="field">
            <span>{t('create.sprint')}</span>
            <select className="select" value={sprint?.id ?? ''} onChange={(e) => setSprintId(e.target.value)} autoFocus={fromMenu}>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>{t('create.sprintOption', { name: s.name, status: t(`common:sprintStatus.${s.status}`) })}</option>
              ))}
            </select>
          </label>
        ) : <p className="rp-notice" role="status">{t('create.noSprints')}</p>)}

        {kind === 'weekly' && (
          <div className="field">
            <span id="rp-week-label">{t('create.week')}</span>
            <div className="rp-week-row">
              <div className="seg kb-seg" role="group" aria-labelledby="rp-week-label">
                {WEEK_CHOICES.map((w) => (
                  <button key={w} type="button" aria-pressed={week === w} onClick={() => setWeek(w)} autoFocus={fromMenu && week === w}>{t(`create.weekOption.${w}`)}</button>
                ))}
              </div>
              {week === 'pick' && (
                <input
                  type="date" className="input sm rp-week-date" value={picked} max={today} min={addDays(today, -730)}
                  onChange={(e) => setPicked(e.target.value)} aria-label={t('create.weekDay')} title={t('create.weekDay')}
                />
              )}
            </div>
            {range && (
              <small className="rp-range" aria-live="polite">
                {t('create.range', {
                  from: range.from.slice(0, 4) === range.to.slice(0, 4)
                    ? fmtShortDate(localDay(range.from), { weekday: 'short', ...SHORT })
                    : fmtDate(localDay(range.from), { weekday: 'short', ...FULL }),
                  to: fmtDate(localDay(range.to), { weekday: 'short', ...FULL }),
                })}
              </small>
            )}
          </div>
        )}

        {kind === 'project' && <p className="rp-notice">{t('create.project')}</p>}

        <label className="field">
          <span>{t('create.titleLabel')}</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={REPORT_LIMITS.title} placeholder={placeholder} />
        </label>

        <label className="field">
          <span>{t('create.noteLabel')}</span>
          <textarea
            className="textarea rp-create-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={REPORT_LIMITS.note}
            placeholder={t('create.notePlaceholder')} rows={3}
          />
          {note.length > 0 && <small className="rp-count">{t('note.count', { n: note.length, max: REPORT_LIMITS.note })}</small>}
        </label>

        <div className="kb-modal-foot">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={blocked} aria-busy={busy}>
            <FileText size={15} />{busy ? t('create.creating') : t('create.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
