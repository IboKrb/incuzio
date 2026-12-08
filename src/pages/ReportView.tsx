// Ansicht eines Berichts: Kopf mit Downloads, Fazit, „Gut zu wissen“ und die Abschnitte. Das Dokument kommt fertig
// übersetzt vom Server (server/report-doc.ts) – hier werden nur seine Bausteine dargestellt: Kacheln, Tabellen, Listen,
// Texte und Linien. Dieselben Bausteine stehen in Markdown und PDF.
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, Bot, Ellipsis, FileDown, FileQuestion, FileText, Info, Network, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { REPORT_LIMITS } from '../../shared/types.ts';
import type { ReportBlock, ReportSection, ReportSummary } from '../../shared/types.ts';
import { useLang } from '../i18n/index.ts';
import { fmtDateTime } from '../i18n/format.ts';
import { api } from '../lib/api.ts';
import { Markdown } from '../lib/markdown.tsx';
import { cx } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { Menu, MenuItem, Modal, Spinner, toast } from '../ui.tsx';
import { ChartCard, drawLines, Tile, useChartTheme } from './Stats.tsx';
import { autoTitle, createReport, deleteReport, downloadReport, KIND_ICON } from './Reports.tsx';
import type { LoadedReport } from './Reports.tsx';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

/** Route /t/:teamId/reports/:reportId – je Bericht ein frischer Zustand (auch nach „Mit aktuellen Zahlen neu erstellen“). */
export function ReportPage() {
  const { reportId = '' } = useParams();
  return <ReportScreen key={reportId} reportId={reportId} />;
}

function ReportScreen({ reportId }: { reportId: string }) {
  const { t } = useTranslation(['reports', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const tick = useTeam((s) => s.reportsTick);
  const lang = useLang();
  const navigate = useNavigate();
  const location = useLocation();
  // Direkt nach dem Erstellen bringt die Navigation den Bericht schon mit – dann steht er sofort da
  const handed = (location.state as { loaded?: LoadedReport } | null)?.loaded;
  const [data, setData] = useState<LoadedReport | null>(handed?.report.id === reportId ? handed : null);
  const [gone, setGone] = useState(false);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState<'' | 'md' | 'pdf' | 'again'>('');
  const [renaming, setRenaming] = useState(false);
  // Beim eigenen Löschen kommt das Live-Ereignis vor dem Wegspringen an – dann nicht mehr neu laden
  const leaving = useRef(false);

  useEffect(() => {
    let alive = true;
    api.get<LoadedReport>(`/reports/${encodeURIComponent(reportId)}`)
      .then((r) => {
        if (!alive || leaving.current) return;
        setData(r);
        setGone(false);
        setFailed('');
      })
      .catch((err) => {
        if (!alive || leaving.current) return;
        if ((err as { status?: number })?.status === 404) setGone(true);
        else setFailed(errText(err, t('view.loadFailed')));
      });
    return () => { alive = false; };
    // t fehlt mit Absicht: es folgt der Sprache, und lang steht schon drin
  }, [reportId, lang, tick]);

  const back = (
    <Link className="rp-back" to={`/t/${teamId}/reports`}><ArrowLeft size={15} aria-hidden="true" />{t('view.back')}</Link>
  );

  if (gone) {
    return (
      <div className="page rp-page">
        {back}
        <div className="empty">
          <FileQuestion size={28} />
          <h3>{t('view.notFound')}</h3>
          <Link className="btn" to={`/t/${teamId}/reports`}>{t('view.back')}</Link>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="page rp-page">
        {back}
        {failed ? <p className="form-error" role="alert">{failed}</p> : <Spinner />}
      </div>
    );
  }

  const { report, doc } = data;
  const Icon = KIND_ICON[report.kind] ?? FileText;
  const setReport = (next: ReportSummary) => setData((d) => (d ? { ...d, report: next } : d));

  async function download(format: 'md' | 'pdf') {
    if (busy) return;
    setBusy(format);
    try {
      await downloadReport(report.id, format, report.title);
    } finally {
      setBusy('');
    }
  }

  async function again() {
    if (busy) return;
    setBusy('again');
    try {
      const loaded = await createReport(teamId, { kind: report.kind, ...report.params });
      toast(t('view.againDone'), 'ok');
      navigate(`/t/${teamId}/reports/${loaded.report.id}`, { state: { loaded } });
    } catch (err) {
      // z. B. der Sprint ist inzwischen gelöscht
      toast(errText(err, t('common:errors.generic')), 'error', 6000);
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    leaving.current = true;
    if (await deleteReport(report)) navigate(`/t/${teamId}/reports`);
    else leaving.current = false;
  }

  return (
    <div className="page rp-page">
      {back}
      <header className="rp-head">
        <div className="rp-head-text">
          <h1>{report.title}</h1>
          <div className="rp-chips">
            <span className={cx('chip', 'rp-kind-chip', `is-${report.kind}`)}><Icon size={12} aria-hidden="true" />{t(`kind.${report.kind}`)}</span>
            <span className="chip">{t('view.asOf', { date: doc.asOf })}</span>
            <span className="chip">{t('view.by', { name: report.actor })}</span>
            {report.via !== 'app' && <span className="chip info" title={t('list.aiHint')}><Bot size={12} aria-hidden="true" />{t('list.ai')}</span>}
          </div>
          {doc.subtitle && <p className="muted rp-subtitle">{doc.subtitle}</p>}
        </div>
        <div className="rp-actions">
          <button
            type="button" className="btn sm" onClick={() => void download('md')} disabled={!!busy} aria-busy={busy === 'md'}
            aria-label={t('view.downloadAria', { format: t('view.markdown') })} title={t('view.downloadAria', { format: t('view.markdown') })}
          >
            <FileDown size={15} aria-hidden="true" />{t('view.markdown')}
          </button>
          <button
            type="button" className="btn sm" onClick={() => void download('pdf')} disabled={!!busy} aria-busy={busy === 'pdf'}
            aria-label={t('view.downloadAria', { format: t('view.pdf') })} title={t('view.downloadAria', { format: t('view.pdf') })}
          >
            <FileDown size={15} aria-hidden="true" />{t('view.pdf')}
          </button>
          <button type="button" className="btn sm" onClick={() => void again()} disabled={!!busy} aria-busy={busy === 'again'} title={t('view.againHint')}>
            <RefreshCw size={15} aria-hidden="true" />{t('view.again')}
          </button>
          <Menu button={<Ellipsis size={17} />} label={t('view.more')} className="btn icon sm">
            <MenuItem icon={<Pencil size={15} />} onClick={() => setRenaming(true)}>{t('view.rename')}</MenuItem>
            {report.can?.delete && (
              <>
                <div className="menu-sep" />
                <MenuItem icon={<Trash2 size={15} />} danger onClick={() => void remove()}>{t('view.delete')}</MenuItem>
              </>
            )}
          </Menu>
        </div>
      </header>

      <NoteCard report={report} onSaved={setReport} />

      {doc.caveats.length > 0 && (
        <aside className="rp-caveats" aria-labelledby="rp-caveats-title">
          <h2 id="rp-caveats-title"><Info size={15} aria-hidden="true" />{t('view.caveats')}</h2>
          <ul>{doc.caveats.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </aside>
      )}

      <ReportBlocks sections={doc.sections} teamId={teamId} />

      {renaming && <RenameModal report={report} onClose={() => setRenaming(false)} onSaved={setReport} />}
    </div>
  );
}

// ───────── Bausteine ─────────

/** Die Abschnitte eines Berichts – je eine h2, darunter die Bausteine. */
export function ReportBlocks({ sections, teamId }: { sections: ReportSection[]; teamId: string }) {
  const { t } = useTranslation('reports');
  return (
    <div className="rp-sections">
      {sections.map((s) => (
        <section key={s.id} className={cx('rp-section', `rp-s-${s.id}`)} aria-labelledby={`rp-s-${s.id}`}>
          <h2 id={`rp-s-${s.id}`}>{s.title}</h2>
          {s.blocks.map((b, i) => <Block key={i} block={b} caption={s.title} />)}
          {s.id === 'build' && (
            <Link className="rp-graph-link" to={`/t/${teamId}/graph`}>
              <Network size={14} aria-hidden="true" />{t('view.graphLink')}<ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
        </section>
      ))}
    </div>
  );
}

/** Spalten für die Kacheln, damit keine einzelne Kachel in einer Reihe hängt: 6 → 3 × 2, 5 → 5, 10 → 5 × 2, sonst 4. */
const kpiColumns = (n: number) => (n % 5 === 0 ? 5 : n % 3 === 0 ? 3 : 4);

function Block({ block, caption }: { block: ReportBlock; caption: string }) {
  switch (block.type) {
    case 'kpis':
      return (
        <div className={cx('sx-tiles', 'rp-kpis', `rp-cols-${kpiColumns(block.items.length)}`)}>
          {block.items.map((k, i) => (
            <div key={i} className={cx('rp-kpi', k.tone && `is-${k.tone}`)}>
              <Tile label={k.label} value={k.value} sub={k.sub} alert={k.tone === 'alert'} />
            </div>
          ))}
        </div>
      );
    case 'table':
      return (
        <div className="card rp-table-card">
          <div className="sx-table-wrap">
            <table className="sx-table rp-table">
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr>
                  {block.columns.map((c, i) => <th key={i} scope="col" className={cx(c.align === 'right' && 'num', c.grow && 'rp-grow')}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((r, i) => (
                  <tr key={i} className={cx(r.tone === 'muted' && 'rp-muted', r.tone === 'alert' && 'rp-alert')}>
                    {r.cells.map((c, j) => (
                      <td key={j} className={cx(block.columns[j]?.align === 'right' && 'num', block.columns[j]?.grow && 'rp-grow')}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.more && <p className="faint rp-more">{block.more}</p>}
        </div>
      );
    case 'list':
      return (
        <div className="card rp-list-card">
          <ul className="rp-list">{block.items.map((x, i) => <li key={i}>{x}</li>)}</ul>
          {block.more && <p className="faint rp-more">{block.more}</p>}
        </div>
      );
    case 'text':
      return <p className={cx('rp-text', block.tone === 'muted' && 'faint')}>{block.text}</p>;
    case 'chart':
      return <ReportChart block={block} />;
    default:
      return null;
  }
}

/** Linien (Burndown) über die Diagramme der Statistik – mit „Als Tabelle“ und „Als Bild“. */
function ReportChart({ block }: { block: Extract<ReportBlock, { type: 'chart' }> }) {
  const th = useChartTheme();
  if (!block.dates.length) return null;
  const series = block.series.map((s, i) => ({ name: s.name, values: s.values, unit: '', color: s.ref ? th.muted : th.series[i % th.series.length] }));
  return (
    <ChartCard
      wide title={block.label}
      draw={drawLines(block.dates, series, block.label)}
      table={{ head: [block.dayHead, ...block.series.map((s) => s.name)], rows: block.labels.map((l, i) => [l, ...block.series.map((s) => s.values[i] ?? 0)]) }}
    />
  );
}

// ───────── Fazit ─────────

function NoteCard({ report, onSaved }: { report: ReportSummary; onSaved: (r: ReportSummary) => void }) {
  const { t } = useTranslation(['reports', 'common']);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  function start() {
    setDraft(report.note);
    setEditing(true);
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    const note = draft.trim();
    if (note === report.note) {
      setEditing(false);
      return;
    }
    setBusy(true);
    try {
      const { report: next } = await api.patch<{ report: ReportSummary }>(`/reports/${report.id}`, { note });
      onSaved(next);
      setEditing(false);
      toast(t(note ? 'note.saved' : 'note.removed'), 'ok');
    } catch (err) {
      toast(errText(err, t('common:errors.saveFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditing(false);
    }
  }

  return (
    <section className="card rp-note" aria-labelledby="rp-note-title">
      <header className="rp-note-head">
        <h2 id="rp-note-title">{t('note.title')}</h2>
        {!editing && (
          <button type="button" className="btn sm ghost" onClick={start}>
            <Pencil size={14} aria-hidden="true" />{report.note ? t('note.edit') : t('note.write')}
          </button>
        )}
      </header>
      {editing ? (
        <form className="rp-note-form" onSubmit={save}>
          <textarea
            className="textarea" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} autoFocus
            maxLength={REPORT_LIMITS.note} aria-label={t('note.label')} aria-describedby="rp-note-hint"
          />
          <div className="rp-note-foot">
            <small id="rp-note-hint" className="faint">{isMac ? t('note.hintMac') : t('note.hint')}</small>
            <span className="grow" />
            <small className="faint num">{t('note.count', { n: draft.length, max: REPORT_LIMITS.note })}</small>
            <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>{t('common:actions.cancel')}</button>
            <button className="btn sm primary" disabled={busy} aria-busy={busy}>{t('common:actions.save')}</button>
          </div>
        </form>
      ) : report.note ? (
        <>
          <div className="md rp-note-text"><Markdown text={report.note} /></div>
          {report.noteBy && (
            <p className="faint rp-note-by">
              {t('note.by', {
                name: report.noteBy,
                date: report.noteAt ? fmtDateTime(report.noteAt, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–',
              })}
            </p>
          )}
        </>
      ) : <p className="faint rp-note-empty">{t('note.empty')}</p>}
    </section>
  );
}

// ───────── Umbenennen ─────────

function RenameModal({ report, onClose, onSaved }: { report: ReportSummary; onClose: () => void; onSaved: (r: ReportSummary) => void }) {
  const { t } = useTranslation(['reports', 'common']);
  const [title, setTitle] = useState(report.customTitle ? report.title : '');
  const [busy, setBusy] = useState(false);
  // Was bei leerem Feld als Titel erscheint: ohne eigenen Titel der jetzige, sonst (wo ableitbar) der automatische
  const placeholder = !report.customTitle ? report.title
    : report.kind === 'weekly' && report.periodFrom ? autoTitle('weekly', { from: report.periodFrom, to: report.periodTo ?? undefined })
      : report.kind === 'project' && report.periodFrom ? autoTitle('project', { day: report.periodFrom }) : '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const { report: next } = await api.patch<{ report: ReportSummary }>(`/reports/${report.id}`, { title: title.trim() });
      onSaved(next);
      toast(t('view.renamed'), 'ok');
      onClose();
    } catch (err) {
      toast(errText(err, t('common:errors.saveFailed')), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title={t('view.renameTitle')} onClose={onClose} width={460}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>{t('view.renameLabel')}</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={REPORT_LIMITS.title} placeholder={placeholder} autoFocus />
          <small>{t('view.renameHint')}</small>
        </label>
        <div className="kb-modal-foot">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy} aria-busy={busy}>{t('common:actions.save')}</button>
        </div>
      </form>
    </Modal>
  );
}
