// Code auf dem Board (GitHub-Anbindung): Code-Verweise in der Detail-Leiste (klickbar, „veraltet“, „Code seit
// Prüfung geändert“) und die Repo-Ansicht – Ordner, Dateien, Suche, Branch-Auswahl, Datei ansehen, als Karte aufs Board.
// Bei mehreren Repos: Repo-Schild vor jedem Verweis, „mehrdeutig“ mit „… festlegen“, Repo-Wahl und Suche über alle Repos.
import { useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ChevronRight, ExternalLink, File as FileIcon, FileCode, Folder, FolderGit2, History, Pin, Plus, Search, Sparkles } from 'lucide-react';
import type { CodeRefInfo, GithubRepo, ItemThread } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { aliasForPrefix, aliasOf, qualifyRef, repoLabel } from '../lib/repos.ts';
import { cx, formatBytes } from '../lib/util.ts';
import { i18n } from '../i18n/index.ts';
import { compareText } from '../i18n/format.ts';
import { useTeam } from '../state/team.ts';
import { Modal, Spinner, toast } from '../ui.tsx';
import { askAssistant } from './assistant.ts';
import { addItem, useBoard, viewCenter } from './store.ts';

const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;
/** Zeilenbereich wie „12“ oder „12–30“ */
const rangeText = (lines: [number, number]) => `${lines[0]}${lines[1] > lines[0] ? `–${lines[1]}` : ''}`;

/** In der Detail-Leiste: die Code-Verweise des Elements mit Link zu GitHub, „veraltet“ und „Code seit Prüfung geändert“. */
/** Bittet Claude im Board-Chat um einen Erklärungs-Entwurf für das Element – anhand seines Codes. Ein Mensch prüft ihn danach. */
function explain(itemId: string, paths: string[]) {
  useBoard.setState({ selection: [itemId], editingId: null });
  askAssistant(i18n.t('assistant:prompts.explainItem', { paths: paths.slice(0, 6).join(', ') }));
}

/**
 * `onPin`: „… festlegen“ bei einem mehrdeutigen Verweis (den Pfad gibt es in mehreren Repos) – die Detail-Leiste schreibt
 * dann das Repo fest (im Code-Feld „api:pfad“, bei einer Code-Karte deren Repo). Ohne `onPin` nur der Hinweis.
 */
export function CodeBox({ code, itemId, onPin }: { code?: ItemThread['code']; itemId?: string; onPin?: (ref: CodeRefInfo, alias: string) => void }) {
  const { t } = useTranslation('items');
  const canExplain = useTeam((s) => !!s.github?.connected?.aiAccess);
  const github = useTeam((s) => s.github);
  if (!code || !code.refs.length) return null;
  const missing = code.refs.some((r) => r.exists === false);
  return (
    <div className={cx('code-box', (missing || code.changed) && 'warn')}>
      <div className="code-box-head"><FileCode size={13} />{t('code.head')}</div>
      {code.changed && (
        <div className="code-changed">
          <History size={13} />
          <span>{t('code.changed', { count: code.changed.commits, files: code.changed.files.join(', ') })}</span>
        </div>
      )}
      <ul className="code-refs">
        {code.refs.map((r, i) => {
          // Mehrdeutig: ohne Repo geschrieben, und den Pfad gibt es in mehreren Repos
          const cands = r.also?.length && !r.pinned && r.repo ? [r.repo, ...r.also] : [];
          return (
            <li key={`${i}:${r.raw ?? r.path}`} className={cx(r.alias && 'has-repo')}>
              {r.alias && <span className="chip repo-tag" title={t('code.repoTip', { repo: r.repo ?? r.alias })}>{r.alias}</span>}
              {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" title={t('code.openOnGithub')}>{r.path}<ExternalLink size={11} /></a> : <code>{r.path}</code>}
              {r.exists === false && <span className="chip danger" title={r.repo && r.pinned ? t('code.missingHintRepo', { repo: r.repo }) : t('code.missingHint')}>{t('code.outdated')}</span>}
              {r.problem === 'unknownRepo' && <span className="chip accent code-unknown">{t('code.unknownRepo', { repo: r.prefix ?? '' })}</span>}
              {r.problem === 'ambiguousRepo' && (
                <span className="chip accent code-unknown">
                  {t('code.ambiguousRepo', { repo: r.prefix ?? '', example: qualifyRef(aliasForPrefix(github, r.prefix) ?? r.prefix ?? '', r.path) })}
                </span>
              )}
              {cands.length > 0 && (
                <>
                  <span className="chip accent code-ambiguous" title={t('code.ambiguousHint', { repos: cands.join(', '), repo: r.repo })}>{t('code.ambiguous')}</span>
                  {onPin && (
                    <span className="code-pins">
                      {cands.map((full) => {
                        const alias = aliasOf(github, full);
                        return alias && (
                          <button key={full} type="button" className="code-pin" onClick={() => onPin(r, alias)} title={full}>
                            <Pin size={11} />{t('code.pinTo', { alias })}
                          </button>
                        );
                      })}
                    </span>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {itemId && canExplain && code.refs.some((r) => r.exists !== false) && (
        <button type="button" className="code-explain" onClick={() => explain(itemId, code.refs.filter((r) => r.exists !== false).map((r) => qualifyRef(r.alias, r.path)))} title={t('code.explainHint')}>
          <Sparkles size={13} />{t('code.explain')}
        </button>
      )}
    </div>
  );
}

interface Tree { repo: GithubRepo; ref: string; files: [string, number][]; truncated: boolean }
interface FileView { path: string; ref: string; text: string; size: number; binary: boolean; truncated: boolean; url: string }

/**
 * Legt eine Code-Karte in die Mitte des sichtbaren Ausschnitts: ein Link zur Datei oder zum Ordner, der „veraltet“ zeigen kann.
 * `multi`: Bei mehreren Repos trägt der Titel den Kurznamen (web:src/App.tsx:12–30); das Repo steht ohnehin in code.repo.
 */
function addCodeCard(repo: GithubRepo, ref: string, path: string, isDir: boolean, lines?: [number, number], multi = false) {
  const at = viewCenter();
  const url = `${repo.url}/${isDir ? 'tree' : 'blob'}/${ref}/${path.split('/').map(encodeURIComponent).join('/')}${lines ? `#L${lines[0]}${lines[1] > lines[0] ? `-L${lines[1]}` : ''}` : ''}`;
  const range = lines ? `:${rangeText(lines)}` : '';
  const name = `${qualifyRef(multi ? repo.alias : null, path)}${range}`;
  const description = [
    repo.fullName, ref, isDir ? i18n.t('items:code.cardFolder') : '', lines ? i18n.t('items:code.cardLines', { range: rangeText(lines) }) : '',
  ].filter(Boolean).join(' · ');
  addItem('link', { x: at.x - 160, y: at.y - 50, w: 320, h: 100 }, {
    url, title: name, description, image: null, site: 'GitHub',
    code: { repo: repo.fullName, path, ref, ...(lines ? { lines } : {}) },
  }, { select: true });
  toast(i18n.t('items:code.cardAdded', { name }), 'ok');
}

/** Zuletzt in der Repo-Ansicht gewähltes Repo – je Team in diesem Browser */
const repoModalKey = (teamId: string) => `qb-repo-modal-${teamId}`;
function savedModalRepo(teamId: string, repos: GithubRepo[]): number | null {
  try {
    const id = Number(localStorage.getItem(repoModalKey(teamId)));
    if (repos.some((r) => r.id === id)) return id;
  } catch { /* ohne Speicher: Haupt-Repo */ }
  return repos[0]?.id ?? null;
}

function RepoModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['items', 'code']);
  const teamId = useTeam((s) => s.teamId)!;
  const github = useTeam((s) => s.github);
  const branches = useTeam((s) => s.branches);
  const repos = useMemo(() => github?.repos ?? [], [github]);
  const multi = repos.length > 1;
  const [repoId, setRepoId] = useState<number | null>(() => savedModalRepo(teamId, repos));
  const repo = repos.find((r) => r.id === repoId) ?? repos[0];
  const [ref, setRef] = useState('');
  const [tree, setTree] = useState<Tree | null>(null);
  const [failed, setFailed] = useState('');
  const [dir, setDir] = useState('');
  const [q, setQ] = useState('');
  const [file, setFile] = useState<FileView | 'loading' | null>(null);
  const [range, setRange] = useState<[number, number] | null>(null);
  // Suche „in allen Repos“ (nur bei mehreren): Treffer aus den gespeicherten Dateilisten aller Repos
  const [everywhere, setEverywhere] = useState(false);
  const [found, setFound] = useState<{ repoId: number; path: string }[] | null>(null);
  const needle = q.trim();
  const searchAll = multi && everywhere && needle.length >= 2;
  useEffect(() => {
    if (!searchAll) { setFound(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      api.get<{ hits: { repoId: number; path: string }[] }>(`/teams/${teamId}/github/find?q=${encodeURIComponent(needle)}&limit=200`)
        .then((r) => alive && setFound(r.hits)).catch(() => alive && setFound([]));
    }, 180);
    return () => { alive = false; clearTimeout(timer); };
  }, [teamId, needle, searchAll]);
  /** Repo wechseln: Ordner, Branch und offene Datei gehören zum alten; die Wahl wird gemerkt */
  const pickRepo = (id: number) => {
    setRepoId(id);
    setDir('');
    setRef('');
    setFile(null);
    try { localStorage.setItem(repoModalKey(teamId), String(id)); } catch { /* ohne Speicher gilt die Wahl bis zum Schließen */ }
  };

  useEffect(() => {
    if (!repo) return;
    let alive = true;
    setTree(null);
    setFailed('');
    api.get<Tree>(`/teams/${teamId}/github/tree?repo=${repo.id}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}`)
      .then((t) => alive && setTree(t))
      .catch((err) => alive && setFailed(errText(err, i18n.t('items:repo.treeFailed'))));
    return () => { alive = false; };
  }, [teamId, repo?.id, ref]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Einträge des aktuellen Ordners (Ordner zuerst) oder, bei einer Suche, passende Dateien aus dem ganzen Repo */
  const entries = useMemo(() => {
    if (!tree) return [];
    const needle = q.trim().toLowerCase();
    if (needle) return tree.files.filter(([p]) => p.toLowerCase().includes(needle)).slice(0, 200).map(([p, size]) => ({ name: p, path: p, dir: false, size }));
    const prefix = dir ? `${dir}/` : '';
    const dirs = new Map<string, number>();
    const files: { name: string; path: string; dir: boolean; size: number }[] = [];
    for (const [p, size] of tree.files) {
      if (!p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length);
      const cut = rest.indexOf('/');
      if (cut >= 0) dirs.set(rest.slice(0, cut), (dirs.get(rest.slice(0, cut)) ?? 0) + 1);
      else files.push({ name: rest, path: p, dir: false, size });
    }
    return [...[...dirs].sort((a, b) => compareText(a[0], b[0])).map(([name, n]) => ({ name, path: prefix + name, dir: true, size: n })), ...files.sort((a, b) => compareText(a.name, b.name))];
  }, [tree, dir, q]);

  /** Eine Datei ansehen; `inRepo`: ein Treffer der Suche über alle Repos aus einem anderen Repo – dann wechselt das Repo mit */
  async function open(path: string, inRepo?: number) {
    if (!repo) return;
    const other = inRepo !== undefined && inRepo !== repo.id;
    if (other) pickRepo(inRepo);
    const id = other ? inRepo : repo.id;
    const at = other ? '' : ref;
    setFile('loading');
    setRange(null);
    try {
      setFile(await api.get<FileView>(`/teams/${teamId}/github/file?repo=${id}&path=${encodeURIComponent(path)}${at ? `&ref=${encodeURIComponent(at)}` : ''}`));
    } catch (err) {
      setFile(null);
      toast(errText(err, t('repo.fileFailed')), 'error');
    }
  }

  const crumbs = dir ? dir.split('/') : [];
  const refName = ref || repo?.defaultBranch || 'main';
  const repoBranches = branches.filter((b) => b.repoId === repo?.id && !b.deleted);

  return (
    <Modal title={t('repo.title')} onClose={onClose} width={980}>
      {!repo ? (
        <p className="muted">{t('repo.noRepo')}</p>
      ) : (
        <div className="repo">
          <div className="repo-side">
            <div className="repo-pick">
              {multi && (
                <select className="select" value={repo.id} onChange={(e) => pickRepo(Number(e.target.value))} aria-label={t('repo.repoAria')}>
                  {repos.map((r) => <option key={r.id} value={r.id}>{repoLabel(r)}</option>)}
                </select>
              )}
              <select className="select" value={ref} onChange={(e) => { setRef(e.target.value); setFile(null); }} aria-label={t('repo.branchAria')}>
                <option value="">{t('repo.defaultBranch', { name: repo.defaultBranch })}</option>
                {repoBranches.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
              </select>
            </div>
            <div className={cx('repo-search-row', multi && 'with-all')}>
              <label className="repo-search">
                <Search size={14} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('repo.searchPlaceholder')} aria-label={t('repo.searchAria')} />
              </label>
              {multi && (
                <label className="repo-all">
                  <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
                  {t('repo.searchAll')}
                </label>
              )}
            </div>
            {!q.trim() && (
              <div className="repo-crumbs">
                <button type="button" onClick={() => setDir('')}>{multi ? repo.alias : repo.fullName.split('/')[1]}</button>
                {crumbs.map((c, i) => (
                  <span key={i}><ChevronRight size={12} /><button type="button" onClick={() => setDir(crumbs.slice(0, i + 1).join('/'))}>{c}</button></span>
                ))}
                {dir && <button type="button" className="repo-add" title={t('repo.addFolderHint')} onClick={() => addCodeCard(repo, refName, dir, true, undefined, multi)}><Plus size={12} />{t('repo.card')}</button>}
              </div>
            )}
            {searchAll ? (
              !found ? <Spinner /> : (
                <ul className="repo-list">
                  {found.map((h) => {
                    const alias = repos.find((r) => r.id === h.repoId)?.alias ?? '';
                    return (
                      <li key={`${h.repoId}:${h.path}`}>
                        <button
                          type="button" className={cx(file && file !== 'loading' && file.path === h.path && h.repoId === repo.id && 'on')}
                          onClick={() => void open(h.path, h.repoId)} title={qualifyRef(alias, h.path)}
                        >
                          <FileIcon size={14} />
                          <span><i className="repo-hit-alias">{alias}</i>{h.path}</span>
                        </button>
                      </li>
                    );
                  })}
                  {!found.length && <li className="faint repo-empty">{t('repo.noMatch')}</li>}
                </ul>
              )
            ) : failed ? <p className="form-error">{failed}</p> : !tree ? <Spinner /> : (
              <ul className="repo-list">
                {entries.map((e) => (
                  <li key={e.path}>
                    <button type="button" className={cx(file && file !== 'loading' && file.path === e.path && 'on')} onClick={() => (e.dir ? setDir(e.path) : void open(e.path))} title={e.path}>
                      {e.dir ? <Folder size={14} /> : <FileIcon size={14} />}
                      <span>{e.name}</span>
                      <small>{e.dir ? e.size : formatBytes(e.size)}</small>
                    </button>
                  </li>
                ))}
                {!entries.length && <li className="faint repo-empty">{q.trim() ? t('repo.noMatch') : t('repo.emptyDir')}</li>}
              </ul>
            )}
            <p className="faint repo-note">
              {tree?.truncated ? `${t('repo.truncated')} ` : ''}
              <Trans t={t} i18nKey="repo.secretsHidden" components={{ code: <code /> }} />
            </p>
          </div>
          <div className="repo-file">
            {file === 'loading' ? <Spinner /> : !file ? (
              <p className="muted repo-hint">{t('repo.hint')}</p>
            ) : (
              <>
                <header className="repo-file-head">
                  <b title={file.path}>{multi && <i className="repo-hit-alias">{repo.alias}</i>}{file.path}</b>
                  <button type="button" className="btn sm" onClick={() => addCodeCard(repo, refName, file.path, false, range ?? undefined, multi)}><Plus size={14} />{range ? t('repo.linesAsCard', { range: rangeText(range) }) : t('repo.addAsCard')}</button>
                  <a className="btn ghost sm" href={file.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />GitHub</a>
                </header>
                {file.binary ? <p className="muted">{t('repo.binary', { size: formatBytes(file.size) })}</p> : (
                  <pre className="repo-code">{file.text.split('\n').slice(0, 1500).map((l, i) => (
                    <span key={i} className={cx(range && i + 1 >= range[0] && i + 1 <= range[1] && 'on')}>
                      <i
                        role="button" tabIndex={-1} title={t('repo.lineHint')}
                        onClick={(e) => setRange((r) => (e.shiftKey && r ? [Math.min(r[0], i + 1), Math.max(r[0], i + 1)] : r && r[0] === i + 1 && r[1] === i + 1 ? null : [i + 1, i + 1]))}
                      >{i + 1}</i>{l}{'\n'}
                    </span>
                  ))}</pre>
                )}
                {file.truncated && <p className="faint">{t('repo.fileTruncated')}</p>}
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Knopf im Board-Kopf: öffnet die Repo-Ansicht. Nur sichtbar, wenn das Team ein Repo verbunden hat. */
export function RepoButton() {
  const { t } = useTranslation('items');
  const github = useTeam((s) => s.github);
  const [open, setOpen] = useState(false);
  if (!github?.connected) return null;
  return (
    <>
      <button className="tool-btn" onClick={() => setOpen(true)} aria-label={t('repo.buttonAria')} data-tip={t('repo.buttonTip')} data-tip-pos="bottom">
        <FolderGit2 size={18} />
      </button>
      {open && <RepoModal onClose={() => setOpen(false)} />}
    </>
  );
}
