// Aufgaben als Datei: Hier wird nur ausgewählt – gebaut wird die Datei auf dem Server (server/task-export.ts),
// damit App, REST und MCP dieselbe Übersicht liefern.
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';
import { nameFrom, save } from '../board/export.ts';
import { langHeaders } from '../i18n/index.ts';
import { useTeam } from '../state/team.ts';
import { Modal, toast } from '../ui.tsx';

type Format = 'pdf' | 'csv' | 'txt' | 'json';
type Which = 'all' | 'open' | 'done';
type Group = 'status' | 'person' | 'sprint';

/** Formatnamen sind Kennungen und bleiben in jeder Sprache gleich; die Erklärung steht unter export.hint.<id> */
const FORMATS: { id: Format; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'csv', label: 'CSV' },
  { id: 'txt', label: 'TXT' },
  { id: 'json', label: 'JSON' },
];
const WHICH = ['all', 'open', 'done'] as const satisfies readonly Which[];
const GROUPS = ['status', 'person', 'sprint'] as const satisfies readonly Group[];

function savedFormat(): Format {
  try {
    const v = localStorage.getItem('qb-task-export');
    return v === 'csv' || v === 'txt' || v === 'json' ? v : 'pdf';
  } catch {
    return 'pdf';
  }
}

/**
 * Dialog „Aufgaben exportieren“. `sprint` ('all' | 'none' | Sprint-ID) und `person` (Nutzer-ID oder null) kommen aus den
 * Filtern der Aufgaben-Seite – so steht im Dialog schon, was man gerade vor sich hat.
 */
export function TaskExportModal({ sprint, person, onClose }: { sprint: string; person: string | null; onClose: () => void }) {
  const { t } = useTranslation(['tasks', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const tasks = useTeam((s) => s.tasks);
  const sprints = useTeam((s) => s.sprints);
  const members = useTeam((s) => s.members);

  const [format, setFormat] = useState<Format>(savedFormat);
  const [which, setWhich] = useState<Which>('all');
  const [assignee, setAssignee] = useState(person ?? 'all');
  const [sprintId, setSprintId] = useState(sprint);
  const [group, setGroup] = useState<Group>('status');
  const [details, setDetails] = useState(true);
  const [busy, setBusy] = useState(false);

  /** Was die Auswahl trifft – dieselben Regeln wie auf dem Server, damit die Zahl zur Datei passt */
  const hit = useMemo(() => {
    const list = tasks.filter((t) =>
      (which === 'all' || (which === 'done') === (t.status === 'done'))
      && (assignee === 'all' || (assignee === 'none' ? !t.assigneeId : t.assigneeId === assignee))
      && (sprintId === 'all' || (sprintId === 'none' ? !t.sprintId : t.sprintId === sprintId)));
    return { total: list.length, open: list.filter((t) => t.status !== 'done').length, nobody: list.filter((t) => !t.assigneeId).length };
  }, [tasks, which, assignee, sprintId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !hit.total) return;
    setBusy(true);
    try {
      localStorage.setItem('qb-task-export', format);
    } catch { /* egal */ }
    const q = new URLSearchParams({
      format, status: which, assignee, sprint: sprintId, group,
      details: details ? '1' : '0',
      tz: String(new Date().getTimezoneOffset()),
    });
    try {
      let res: Response;
      try {
        res = await fetch(`/api/teams/${teamId}/tasks/export?${q}`, { credentials: 'same-origin', headers: langHeaders() });
      } catch {
        throw new Error(t('common:errors.network'));
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || t('export.failed'));
      }
      const name = nameFrom(res.headers.get('Content-Disposition')) ?? `${t('export.fileName')}.${format}`;
      save(await res.blob(), name);
      toast(t('export.saved', { name }), 'ok');
      onClose();
    } catch (err) {
      toast((err as { message?: string })?.message || t('export.failed'), 'error', 6000);
      setBusy(false);
    }
  }

  const fmt = FORMATS.find((f) => f.id === format)!;
  return (
    <Modal title={t('export.title')} onClose={onClose} width={520}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span>{t('export.format')}</span>
          <div className="seg kb-seg" role="group" aria-label={t('export.format')}>
            {FORMATS.map((f) => (
              <button key={f.id} type="button" aria-pressed={format === f.id} onClick={() => setFormat(f.id)}>{f.label}</button>
            ))}
          </div>
          <small>{t(`export.hint.${fmt.id}`)}</small>
        </div>

        <div className="field">
          <span>{t('export.which')}</span>
          <div className="seg kb-seg" role="group" aria-label={t('export.which')}>
            {WHICH.map((w) => (
              <button key={w} type="button" aria-pressed={which === w} onClick={() => setWhich(w)}>{t(`export.whichOption.${w}`)}</button>
            ))}
          </div>
        </div>

        <div className="form-row">
          <label className="field">
            <span>{t('export.assignee')}</span>
            <select className="select" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="all">{t('export.all')}</option>
              <option value="none">{t('export.unassigned')}</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('export.sprint')}</span>
            <select className="select" value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
              <option value="all">{t('export.all')}</option>
              <option value="none">{t('export.noSprint')}</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.status !== 'planned' ? ` (${t(`common:sprintStatus.${s.status}`)})` : ''}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span>{t('export.groupBy')}</span>
          <div className="seg kb-seg" role="group" aria-label={t('export.groupBy')}>
            {GROUPS.map((g) => (
              <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>{t(`export.group.${g}`)}</button>
            ))}
          </div>
          <small>{t(`export.groupHint.${group}`)}</small>
        </div>

        <label className="kb-export-check">
          <input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} />
          <span>{t('export.details')}</span>
        </label>

        <p className="kb-export-hit" role="status">
          {hit.total === 0 ? t('export.none') : (
            <>
              <Trans t={t} i18nKey="export.hit" count={hit.total} values={{ open: hit.open, done: hit.total - hit.open }} components={{ b: <b /> }} />
              {hit.nobody > 0 && <> · {t('export.nobody', { n: hit.nobody })}</>}
            </>
          )}
        </p>

        <div className="kb-modal-foot">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy || !hit.total}>
            <Download size={15} />{busy ? t('export.creating') : t('export.download', { format: fmt.label })}
          </button>
        </div>
      </form>
    </Modal>
  );
}
