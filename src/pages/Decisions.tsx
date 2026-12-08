// Seite „Entscheidungen“: alle offenen und getroffenen Entscheidungen des Teams an einem Ort – mit Begründung
// und dem, was sie betreffen. Die Entscheidungen selbst sind Elemente der Art „Entscheidung“ auf den Boards.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CircleCheck, CircleDashed, CircleSlash, FileCode, Search, Signpost } from 'lucide-react';
import type { DecisionEntry } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx, formatDate } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { Spinner } from '../ui.tsx';

type Filter = 'all' | 'offen' | 'entschieden' | 'verworfen';
/** Stand (Wert aus dem Feld der Art, bleibt deutsch als Kennung) → Schlüssel des Textes */
const STATE_KEY = { offen: 'open', entschieden: 'decided', verworfen: 'rejected', '': 'none' } as const satisfies Record<DecisionEntry['state'], string>;
/** Prüfstand vom Server (Kennung, siehe server/briefing.ts) → Schlüssel des Textes; Unbekanntes wird so angezeigt, wie es kommt */
const CHECK_KEY: Record<string, 'verified' | 'unverifiedAi' | 'changedSinceCheck' | 'checkOutdated'> = {
  'geprüft': 'verified',
  'ungeprüft (KI)': 'unverifiedAi',
  'seit Prüfung geändert': 'changedSinceCheck',
  'Prüfung veraltet': 'checkOutdated',
};

function StateChip({ state }: { state: DecisionEntry['state'] }) {
  const { t } = useTranslation('decisions');
  const Icon = state === 'entschieden' ? CircleCheck : state === 'verworfen' ? CircleSlash : CircleDashed;
  return <span className={cx('chip', 'dc-state', state === 'entschieden' && 'ok', state === 'offen' && 'accent')}><Icon size={12} />{t(`state.${STATE_KEY[state]}`)}</span>;
}

export function DecisionsPage() {
  const { t } = useTranslation('decisions');
  const teamId = useTeam((s) => s.teamId)!;
  const hasKind = useTeam((s) => s.structure.kinds.some((k) => k.id === 'decision'));
  const [list, setList] = useState<DecisionEntry[] | null>(null);
  const [failed, setFailed] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    let alive = true;
    api.get<{ decisions: DecisionEntry[] }>(`/teams/${teamId}/decisions`)
      .then((r) => alive && setList(r.decisions))
      .catch((err) => alive && setFailed((err as { message?: string })?.message || t('loadFailed')));
    return () => { alive = false; };
  }, [teamId, t]);

  const count = (f: Filter) => (list ?? []).filter((d) => f === 'all' || d.state === f).length;
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list ?? []).filter((d) => (filter === 'all' || d.state === filter)
      && (!needle || [d.name, d.reason, d.about, d.boardName, ...d.related.flatMap((r) => [r.name, ...r.code])].join(' ').toLowerCase().includes(needle)));
  }, [list, filter, q]);

  return (
    <div className="page dc-page">
      <div className="page-head">
        <div>
          <h1>{t('title')}</h1>
          <p className="muted">{t('intro')}</p>
        </div>
      </div>
      {failed ? <p className="form-error">{failed}</p> : !list ? <Spinner /> : !list.length ? (
        <div className="empty">
          <Signpost size={28} />
          <h3>{t('emptyTitle')}</h3>
          <p>{hasKind ? t('emptyHasKind') : t('emptyNoKind')}</p>
        </div>
      ) : (
        <>
          <div className="dc-bar">
            <div className="seg" role="group" aria-label={t('stateAria')}>
              {(['all', 'offen', 'entschieden', 'verworfen'] as const).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {t(`filter.${f === 'all' ? 'all' : STATE_KEY[f]}`)}<i className="dc-count">{count(f)}</i>
                </button>
              ))}
            </div>
            <label className="dc-search">
              <Search size={14} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPlaceholder')} aria-label={t('searchAria')} />
            </label>
          </div>
          {!shown.length ? <p className="faint">{t('noMatch')}</p> : (
            <ul className="dc-list">
              {shown.map((d) => (
                <li key={d.id} className={cx('card', 'dc-card', `is-${d.state || 'none'}`)}>
                  <header>
                    <Link className="dc-name" to={`/t/${teamId}/b/${d.boardId}?item=${d.id}`} title={t('showOnBoard')}>{d.name}</Link>
                    <StateChip state={d.state} />
                  </header>
                  {d.reason ? <p className="dc-reason"><b>{t('reason')}</b> {d.reason}</p> : <p className="faint dc-reason">{t('noReason')}</p>}
                  {d.about && <p className="dc-about">{d.about}</p>}
                  {d.related.length > 0 && (
                    <div className="dc-related">
                      <span className="faint">{t('affects')}</span>
                      {d.related.map((r) => (
                        <Link key={r.id} to={`/t/${teamId}/b/${d.boardId}?item=${r.id}`} className="dc-rel" title={r.kind ? t('relatedTitle', { kind: r.kind, name: r.name }) : r.name}>
                          {r.name}{r.code.length > 0 && <small><FileCode size={11} />{r.code.slice(0, 2).join(', ')}{r.code.length > 2 ? ` +${r.code.length - 2}` : ''}</small>}
                        </Link>
                      ))}
                    </div>
                  )}
                  <footer className="faint">
                    <span>{t('board', { name: d.boardName })}</span>
                    {d.date && <span>{formatDate(d.date, true)}</span>}
                    {d.check && <span className={cx(d.check === 'geprüft' && 'dc-ok')}>{CHECK_KEY[d.check] ? t(`check.${CHECK_KEY[d.check]}`) : d.check}</span>}
                  </footer>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
