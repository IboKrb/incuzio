// Seite „Code“ bei mehreren Repos, Wahl „Alle Repos“: eine Karte je Repo (was darin liegt, Stand der Landkarte, offene
// Branches), darunter, wie die Repos zusammenhängen (gemeinsame Pakete, gleiche Tabellen, gleiche Adressen – mit Beispielen,
// die die Datei in der Landkarte des jeweiligen Repos öffnen), die Suche über alle Repos und der Abgleich über alle:
// Verweise, die in mehreren Repos passen, und Verweise ins Leere. Die Daten liefert GET /teams/:id/code/overview.
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { ArrowRight, Boxes, CircleAlert, CircleCheck, Database, ExternalLink, GitBranch, GitPullRequest, Package, Route, Split } from 'lucide-react';
import { CODE_DESC_FROM } from '../../shared/types.ts';
import type { CodeElementRef, CodeOverview, CodeOverviewRepo, GithubStatus, RepoLink } from '../../shared/types.ts';
import { fmtAgo, fmtNumber } from '../i18n/format.ts';
import { api } from '../lib/api.ts';
import { roleLabel } from '../lib/repos.ts';
import { cx } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { Spinner } from '../ui.tsx';

const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;
const many = (count: number) => ({ count, num: fmtNumber(count) });

const LINK_ICON = { package: Package, table: Database, address: Route } as const;

export function CodeOverviewView({ teamId, github, onOpenRepo, onOpenFile, search }: {
  teamId: string; github: GithubStatus;
  onOpenRepo: (repoId: number) => void;
  onOpenFile: (repoId: number, path: string) => void;
  /** Die Suche über alle Repos (kommt aus Code.tsx, dort lebt die Suche) */
  search: ReactNode;
}) {
  const { t } = useTranslation(['code', 'tasks']);
  const codeTick = useTeam((s) => s.codeTick);
  const [data, setData] = useState<CodeOverview | null>(null);
  const [failed, setFailed] = useState('');
  // Ändert sich die Auswahl der Repos (Kurzname, Rolle, Reihenfolge), die Übersicht neu holen
  const reposKey = github.repos.map((r) => `${r.id}:${r.alias}:${r.role ?? ''}:${r.about}:${r.headSha ?? ''}`).join(',');
  const load = useCallback(() => {
    api.get<CodeOverview>(`/teams/${teamId}/code/overview`).then((d) => { setData(d); setFailed(''); })
      .catch((err) => setFailed(errText(err, t('toast.mapFailed'))));
  }, [teamId, t]);
  useEffect(() => {
    const timer = setTimeout(load, codeTick ? 500 : 0);
    return () => clearTimeout(timer);
  }, [load, codeTick, reposKey]);
  // Solange eine Karte eingelesen wird, ab und zu nachsehen
  const busy = !!data?.repos.some((r) => r.map.status === 'building' || r.map.queued);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [busy, load]);

  if (!data) return failed ? <p className="form-error">{failed}</p> : <Spinner />;
  const aliasOf = (id: number) => data.repos.find((r) => r.repo.id === id)?.repo.alias ?? String(id);
  const aliasOfFull = (full: string | null | undefined) => (full ? data.repos.find((r) => r.repo.fullName === full)?.repo.alias ?? full : '');
  const idOfFull = (full: string | null | undefined) => (full ? data.repos.find((r) => r.repo.fullName === full)?.repo.id : undefined);

  return (
    <div className="co-page">
      <p className="muted co-intro">{t('overview.intro', { n: data.repos.length })}</p>
      <div className="co-repos">
        {data.repos.map((r) => <RepoCard key={r.repo.id} r={r} onOpen={() => onOpenRepo(r.repo.id)} />)}
      </div>

      <section className="co-section">
        <h3><Split size={16} />{t('overview.linksTitle')}</h3>
        <p className="muted">{t('overview.linksHint')}</p>
        {data.links.length ? (
          <ul className="co-links">
            {data.links.map((l) => <LinkRow key={`${l.kind}:${l.from}:${l.to}`} l={l} aliasOf={aliasOf} onOpenFile={onOpenFile} />)}
          </ul>
        ) : (
          <p className="faint">{data.repos.some((r) => r.map.status !== 'ready') ? t('overview.state.building') : t('overview.linksNone')}</p>
        )}
      </section>

      <section className="co-section co-search">{search}</section>

      {(data.ambiguous.length > 0 || data.dead.length > 0) && (
        <div className="cm-check co-check">
          {data.ambiguous.length > 0 && (
            <section className="card">
              <h3><Split size={16} />{t('check.ambiguousTitle')} <i className="cm-count">{data.ambiguous.length}</i></h3>
              <p className="muted">{t('check.ambiguousText')}</p>
              <ul className="cm-list">
                {data.ambiguous.map((a) => (
                  <li key={`${a.itemId}:${a.raw ?? a.path}`}>
                    <ElementLink teamId={teamId} e={a} />
                    <span className="co-cands">
                      {a.candidates.map((c, i) => {
                        const id = idOfFull(c);
                        return (
                          <button
                            key={c} type="button" className={cx('chip repo-tag', i === 0 && 'on')} title={c}
                            onClick={() => id && onOpenFile(id, a.path)} disabled={!id}
                          >
                            {aliasOfFull(c)}
                          </button>
                        );
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.dead.length > 0 && (
            <section className="card">
              <h3><CircleAlert size={16} />{t('check.deadTitle')} <i className="cm-count">{data.dead.length}</i></h3>
              <p className="muted">{t('check.deadMain')}</p>
              <ul className="cm-list">
                {data.dead.map((d) => (
                  <li key={`${d.itemId}:${d.raw ?? d.path}`}>
                    <ElementLink teamId={teamId} e={d} />
                    {d.repo && <span className="chip repo-tag" title={d.repo}>{aliasOfFull(d.repo)}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {!data.ambiguous.length && !data.dead.length && data.repos.every((r) => r.map.status === 'ready') && (
        <p className="cm-fine co-fine"><CircleCheck size={15} />{t('check.allAlive')}</p>
      )}
    </div>
  );
}

/** Eine Karte je Repo */
function RepoCard({ r, onOpen }: { r: CodeOverviewRepo; onOpen: () => void }) {
  const { t } = useTranslation(['code', 'tasks']);
  const about = r.repo.about ? { desc: r.repo.about, from: '' } : r.about ? { desc: r.about.desc, from: t(CODE_DESC_FROM[r.about.descFrom]) } : null;
  const m = r.map;
  const state = m.status === 'building' ? (m.queued ? t('overview.state.queued') : t('overview.state.building'))
    : m.status === 'error' ? t('overview.state.error')
    : m.status === 'none' ? t('overview.state.none')
    : `${t('overview.state.ready')}${m.at ? ` · ${fmtAgo(m.at)}` : ''}${m.stale ? ` · ${t('head.stale')}` : ''}`;
  const size = [
    r.files != null ? t('units.files', many(r.files)) : '',
    r.lines ? t('units.lines', many(r.lines)) : '',
  ].filter(Boolean).join(' · ');
  return (
    <article className={cx('card co-repo', r.repo.primary && 'is-primary')}>
      <header>
        <b className="mono co-alias">{r.repo.alias}</b>
        {r.repo.primary && <span className="chip ok">{t('overview.primary')}</span>}
        {r.repo.role && <span className="chip">{roleLabel(r.repo.role)}</span>}
      </header>
      <a className="co-name" href={r.repo.url} target="_blank" rel="noopener noreferrer">{r.repo.fullName}<ExternalLink size={11} /></a>
      {about && <p className="cm-said co-about" title={about.from || undefined}>{about.desc}</p>}
      {about?.from && <p className="cm-from">{about.from}</p>}
      {(size || r.langs.length > 0) && (
        <p className="faint co-size">
          {size}
          {r.langs.length > 0 && <span className="co-langs">{r.langs.slice(0, 4).map(([lang, n]) => <span key={lang} className="mono">{lang} <small>{fmtNumber(n)}</small></span>)}</span>}
        </p>
      )}
      {r.areas.length > 0 && (
        <p className="co-areas">
          {r.areas.slice(0, 6).map((a) => <span key={a.key} className="chip mono" title={a.desc || a.key}>{a.name || a.key}</span>)}
          {r.areas.length > 6 && <span className="faint">+{r.areas.length - 6}</span>}
        </p>
      )}
      <p className="co-facts">
        <span><Boxes size={13} />{t('overview.elements', { count: r.elements })}</span>
        {r.branches > 0 && <span><GitBranch size={13} />{t('tasks:branch.many', { count: r.branches })}</span>}
        {r.openPrs > 0 && <span><GitPullRequest size={13} />{t('overview.openPrs', { count: r.openPrs })}</span>}
      </p>
      <footer>
        <span className={cx('co-state', m.status === 'error' && 'cm-failed', m.status !== 'ready' && 'is-busy')}>
          {m.status === 'error' && <CircleAlert size={13} />}{state}
        </span>
        <button type="button" className="btn sm" onClick={onOpen}>{t('overview.open')}<ArrowRight size={13} /></button>
      </footer>
    </article>
  );
}

/** Eine Verbindung: „web → shared · nutzt Paket @studio/shared“, „web ↔ api · gleiche Adressen: 12, z. B. POST /auth/login“ */
function LinkRow({ l, aliasOf, onOpenFile }: { l: RepoLink; aliasOf: (id: number) => string; onOpenFile: (repoId: number, path: string) => void }) {
  const { t } = useTranslation('code');
  const Icon = LINK_ICON[l.kind];
  const more = l.count > l.names.length ? ' …' : '';
  const text = l.kind === 'package' ? t('overview.link.package', { names: l.names.join(', ') })
    : l.kind === 'table' ? `${t('overview.link.table', { names: l.names.join(', ') })}${more}`
    : t('overview.link.address', { count: l.count, names: l.count > 1 ? l.names[0] : l.names.join(', ') });
  const a = aliasOf(l.from);
  const b = aliasOf(l.to);
  const spot = (repoId: number, alias: string, s: { file: string; line: number }) => (
    <button type="button" className="mono cm-link" onClick={() => onOpenFile(repoId, s.file)} title={`${alias}:${s.file}:${s.line}`}>{alias}:{s.file}:{s.line}</button>
  );
  return (
    <li className="co-link">
      <div className="co-link-head">
        <Icon size={14} />
        <b className="mono">{a}</b>
        <span className="co-arrow" aria-hidden="true">{l.kind === 'package' ? '→' : '↔'}</span>
        <b className="mono">{b}</b>
        <span className="co-link-text">{text}</span>
      </div>
      {l.samples && l.samples.length > 0 && (
        <details className="co-samples">
          <summary>{t('overview.samples')}</summary>
          <ul>
            {l.samples.map((s) => (
              <li key={`${s.method}${s.path}${s.a.file}${s.a.line}${s.b.file}${s.b.line}`}>
                <i className={`m-${s.method.toLowerCase()}`}>{s.method}</i>
                <span className="mono">{s.path}</span>
                <span className="co-sample-sides">{spot(l.from, a, s.a)}<span aria-hidden="true">↔</span>{spot(l.to, b, s.b)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** Ein Element auf dem Board mit dem Verweis, wie er geschrieben steht */
function ElementLink({ teamId, e }: { teamId: string; e: CodeElementRef }) {
  const { t } = useTranslation('code');
  return (
    <>
      <Link to={`/t/${teamId}/b/${e.boardId}?item=${e.itemId}`}>{t('check.deadItem', { kind: e.kind, name: e.name })}</Link>
      <span className="faint"><Trans t={t} i18nKey="check.deadWhere" values={{ board: e.boardName, path: e.raw ?? e.path }} components={{ mono: <span className="mono" /> }} /></span>
    </>
  );
}
