// Seite „Code“: die Landkarte, die aus dem Code selbst entsteht.
// Vier Zoomstufen wie bei einer Karte – System → Bausteine → Dateien → Funktionen. Auf jeder Stufe steht, was die Dinge
// über sich sagen (Paket-Beschreibung, README, Kommentar im Code), und sie sind sortiert: Bereiche nach Sammelordner
// (apps, packages), Bausteine nach dem Ordner, in dem sie liegen, Dateien nach ihrer Rolle (Schnittstellen, Logik, Daten …).
// Dazu der Abgleich mit den Boards (was steht auf keiner Karte, welche Verweise zeigen ins Leere), das Wärmebild, die
// Branches („Was berührt dieser Branch?“), Tabellen und Schnittstellen. Oben wählt man, welchen Stand die Karte zeigt:
// den Hauptzweig oder einen Branch („hineinschauen“). KIs bekommen dieselben Inhalte über get_code_map.
// Gehören mehrere Repos zum Projekt, wählt man oben das Repo – oder „Alle Repos“: die Übersicht (CodeOverview.tsx) mit
// einer Karte je Repo und dem, was die Repos verbindet. Die Wahl steht in der Adresse (?repo=all, ?repo=<id>).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, Boxes, ChevronRight, CircleAlert, CircleCheck, Database, ExternalLink, Eye, FileCode, Flame, FolderGit2, GitBranch, GitPullRequest,
  Map as MapIcon, Plus, RefreshCw, Route, Scale, Search, X,
} from 'lucide-react';
import { presetOptionKey } from '../../shared/structure.ts';
import { CODE_DESC_FROM, CODE_ROLES } from '../../shared/types.ts';
import type { CodeDescFrom, CodeElementRef, CodeFileInfo, CodeMap, CodeMapArea, CodeMapFile, CodeMapModule, CodeSymbol, GithubBranch, GithubRepo, GithubStatus } from '../../shared/types.ts';
import { i18n } from '../i18n/index.ts';
import { compareText, fmtAgo, fmtNumber } from '../i18n/format.ts';
import { api, ApiError } from '../lib/api.ts';
import { findRepo, isMulti, repoById, repoLabel } from '../lib/repos.ts';
import { cx, statusLabel } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { Spinner, toast } from '../ui.tsx';
import { CodeOverviewView } from './CodeOverview.tsx';

const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;
const nameOf = (key: string) => key || i18n.t('code:root');
const num = (n: number) => fmtNumber(n);
/** Werte für Texte mit Mehrzahl: count wählt die Form, num ist die Zahl mit den Trennzeichen der Sprache („1.234 Dateien“) */
const many = (count: number) => ({ count, num: num(count) });
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const parentDir = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const under = (path: string, ref: string) => path === ref || path.startsWith(`${ref}/`);
/** Ein Pfad ohne den Ordner davor: apps/api/src/auth in apps/api → src/auth */
const relTo = (key: string, base: string) => (key === base ? '' : base && under(key, base) ? key.slice(base.length + 1) : key);
/** Woher eine Beschreibung stammt – für den Hinweis unter dem Text und am Mauszeiger */
const fromText = (from?: CodeDescFrom) => i18n.t(from ? CODE_DESC_FROM[from] : 'code:descFrom.fallback');
/** Ohne Beschreibung im Code: wenigstens sagen, was darin liegt – „Schnittstellen (2), Logik (4), Tests (3)“ */
function rolesLine(files: CodeMapFile[] | undefined): string {
  if (!files?.length) return '';
  const parts = CODE_ROLES.map((r) => [i18n.t(r.label), files.filter((f) => f.role === r.key).length] as const).filter(([, n]) => n > 0);
  return parts.length ? i18n.t('code:inside', { list: parts.map(([label, n]) => `${label} (${num(n)})`).join(', ') }) : '';
}

type Tab = 'map' | 'check' | 'branches' | 'data';

/**
 * In welchen Branch man hineinschaut ('' = Hauptzweig) – je Team und Repo in diesem Browser gemerkt. Aus der Zeit vor den
 * mehreren Repos gibt es den Schlüssel je Team: Er gilt einmal fürs Haupt-Repo und wird dabei übernommen.
 */
const branchKey = (teamId: string, repoId: number) => `qb-code-branch-${teamId}-${repoId}`;
function readBranch(teamId: string, repoId: number, isPrimary: boolean): string {
  if (!repoId) return '';
  try {
    const own = localStorage.getItem(branchKey(teamId, repoId));
    if (own !== null) return own;
    const old = isPrimary ? localStorage.getItem(`qb-code-branch-${teamId}`) : null;
    if (old) localStorage.setItem(branchKey(teamId, repoId), old);
    return old ?? '';
  } catch { return ''; }
}
/** '' wird ausdrücklich gespeichert – sonst käme beim Haupt-Repo der alte Schlüssel je Team wieder zum Zug */
function saveBranch(teamId: string, repoId: number, branch: string) {
  if (!repoId) return;
  try { localStorage.setItem(branchKey(teamId, repoId), branch); } catch { /* ohne Speicher gilt die Wahl nur bis zum Neuladen */ }
}
function useBranchChoice(teamId: string, repoId: number, isPrimary: boolean): [string, (branch: string) => void] {
  const key = branchKey(teamId, repoId);
  const read = () => readBranch(teamId, repoId, isPrimary);
  const [state, setState] = useState(() => ({ key, value: read() }));
  const value = state.key === key ? state.value : read();
  const set = useCallback((branch: string) => {
    setState({ key, value: branch });
    saveBranch(teamId, repoId, branch);
  }, [key, teamId, repoId]);
  return [value, set];
}
/** Hängt repo und branch an eine Adresse an (leere Werte fallen weg) */
function withQuery(url: string, q: { repo?: number | string; branch?: string }): string {
  const p = new URLSearchParams();
  if (q.repo !== undefined && q.repo !== '') p.set('repo', String(q.repo));
  if (q.branch) p.set('branch', q.branch);
  const s = p.toString();
  return s ? `${url}${url.includes('?') ? '&' : '?'}${s}` : url;
}
const TABS: Tab[] = ['map', 'check', 'branches', 'data'];

/** Gemerkte Repo-Wahl je Team ('all' oder Repo-ID) */
const repoMemKey = (teamId: string) => `qb-code-repo-${teamId}`;
/**
 * Welches Repo die Seite zeigt: 'all' (Übersicht), eine Repo-ID oder 'gone' (die Adresse nennt ein Repo, das nicht (mehr) zum
 * Projekt gehört). Mit nur einem Repo immer dieses. Nennt die Adresse einen Ort ohne Repo (alter Link), gilt das Haupt-Repo,
 * sonst die gemerkte Wahl, sonst „Alle Repos“.
 */
function repoChoice(teamId: string, github: GithubStatus | null, spot: Spot): number | 'all' | 'gone' | null {
  if (!github) return null;
  if (!isMulti(github)) return github.repos[0]?.id ?? null;
  if (spot.repo === 'all') return 'all';
  if (spot.repo) return findRepo(github, spot.repo)?.id ?? 'gone';
  if (spot.file || spot.module !== undefined || spot.area !== undefined) return github.repos[0].id;
  let saved: string | null = null;
  try { saved = localStorage.getItem(repoMemKey(teamId)); } catch { /* ohne Speicher keine gemerkte Wahl */ }
  return saved && saved !== 'all' ? repoById(github, saved)?.id ?? 'all' : 'all';
}
/**
 * Wo man auf der Code-Seite steht: die Ansicht und der Ort auf der Karte – nichts = System, area = Bausteine eines Bereichs,
 * module = Dateien eines Bausteins, file = eine Datei von innen. Das steht in der Adresse (?area=, ?module=, ?file=, ?tab=),
 * damit jeder Schritt ein Eintrag im Verlauf ist: „Zurück“ im Browser, an der Maus und der Knopf auf der Seite gehen genau
 * einen Schritt zurück, und nach dem Neuladen steht man wieder dort.
 */
interface Spot { tab?: Tab; area?: string; module?: string; file?: string; /** 'all' oder Repo-ID (nur bei mehreren Repos) */ repo?: string }
function readSpot(p: URLSearchParams): Spot {
  const spot: Spot = { tab: TABS.find((t) => t === p.get('tab')) ?? 'map' };
  const repo = p.get('repo');
  if (repo) spot.repo = repo;
  const file = p.get('file');
  if (file) spot.file = file;
  else if (p.has('module')) spot.module = p.get('module')!;
  else if (p.has('area')) spot.area = p.get('area')!;
  return spot;
}
function spotParams(spot: Spot): URLSearchParams {
  const p = new URLSearchParams();
  if (spot.repo) p.set('repo', spot.repo);
  if (spot.tab && spot.tab !== 'map') p.set('tab', spot.tab);
  if (spot.file) p.set('file', spot.file);
  else if (spot.module !== undefined) p.set('module', spot.module);
  else if (spot.area !== undefined) p.set('area', spot.area);
  return p;
}
interface Touched { branch: string; files: Set<string> }

/** Ein Bereich der obersten Stufe: ein Paket (apps/api) oder ein Ordner ganz oben, mit allen Bausteinen darin */
interface Area extends CodeMapArea { modules: CodeMapModule[]; files: number; lines: number; heat: number; uses: Set<string>; usedBy: Set<string>; elements: CodeElementRef[] }

function areasOf(map: CodeMap): Area[] {
  const out = new Map<string, Area>();
  // Name, Sammelordner und Beschreibung kommen vom Server; fehlt das (ältere Antwort), reicht der Ordnername
  const said = new Map((map.areas ?? []).map((a) => [a.key, a]));
  for (const m of map.modules) {
    let a = out.get(m.area);
    if (!a) out.set(m.area, (a = { name: baseName(m.area) || nameOf(''), group: '', ...said.get(m.area), key: m.area, modules: [], files: 0, lines: 0, heat: 0, uses: new Set(), usedBy: new Set(), elements: [] }));
    a.modules.push(m);
    a.files += m.files;
    a.lines += m.lines;
    a.heat += m.heat;
    for (const e of m.elements) if (!a.elements.some((x) => x.itemId === e.itemId)) a.elements.push(e);
  }
  const areaOfModule = new Map(map.modules.map((m) => [m.key, m.area]));
  for (const m of map.modules) {
    const a = out.get(m.area)!;
    for (const [k] of m.uses) if (areaOfModule.get(k) !== m.area) a.uses.add(areaOfModule.get(k) ?? '');
    for (const [k] of m.usedBy) if (areaOfModule.get(k) !== m.area) a.usedBy.add(areaOfModule.get(k) ?? '');
  }
  return [...out.values()].sort((a, b) => b.lines - a.lines);
}

/** Die Bereiche der obersten Stufe unter ihrem Sammelordner: erst „apps“, „packages“ …, zuletzt die einzelnen Ordner */
function areaGroupsOf(areas: Area[]): { key: string; areas: Area[] }[] {
  const keys = [...new Set(areas.map((a) => a.group))].sort((a, b) => Number(!a) - Number(!b) || compareText(a, b));
  return keys.map((key) => ({ key, areas: areas.filter((a) => a.group === key) }));
}

/**
 * Die Bausteine eines Bereichs, geordnet nach dem Ordner, in dem sie liegen: Unter „src/modules“ stehen alle Fachmodule
 * beieinander, unter „test“ die Tests. Liegen in so einem Ordner auch Dateien direkt, sind sie die erste Karte der Gruppe.
 */
interface ModuleGroup { key: string; label: string; own?: CodeMapModule; modules: CodeMapModule[]; desc?: string; descFrom?: CodeDescFrom }
function moduleGroupsOf(area: Area, folders: CodeMap['folders']): ModuleGroup[] {
  const keys = area.modules.map((m) => m.key);
  const hasBelow = (k: string) => keys.some((x) => x !== k && under(x, k));
  const out = new Map<string, ModuleGroup>();
  for (const m of area.modules) {
    const own = m.key === area.key || hasBelow(m.key);
    const key = own ? m.key : parentDir(m.key);
    let g = out.get(key);
    if (!g) out.set(key, (g = { key, label: relTo(key, area.key), modules: [] }));
    if (own) g.own = m; else g.modules.push(m);
  }
  for (const g of out.values()) {
    // Was der Ordner über sich sagt – beim Bereich selbst steht es schon oben in der Karte des Bereichs
    const said = g.key === area.key ? undefined : g.own?.desc ? { desc: g.own.desc, descFrom: g.own.descFrom } : folders?.[g.key];
    if (said) { g.desc = said.desc; g.descFrom = said.descFrom; }
  }
  return [...out.values()].sort((a, b) => compareText(a.key, b.key));
}

/** Tönung fürs Wärmebild: eine Farbe, je mehr Commits, desto kräftiger */
function heatStyle(heat: number, max: number, on: boolean) {
  if (!on || !heat || !max) return undefined;
  const pct = Math.round(8 + 26 * Math.min(1, heat / max));
  return { background: `color-mix(in srgb, var(--cm-heat) ${pct}%, var(--surface))`, borderColor: `color-mix(in srgb, var(--cm-heat) ${Math.min(90, pct + 30)}%, var(--line))` };
}

function ElementChips({ teamId, elements, max = 3 }: { teamId: string; elements: CodeElementRef[]; max?: number }) {
  const { t } = useTranslation('code');
  if (!elements.length) return <span className="cm-none" title={t('chips.noneTitle')}>{t('chips.none')}</span>;
  return (
    <span className="cm-els">
      {elements.slice(0, max).map((e) => (
        <Link
          key={`${e.itemId}:${e.path}`} to={`/t/${teamId}/b/${e.boardId}?item=${e.itemId}`} className={cx('cm-el', e.verified && 'ok')}
          title={t(e.verified ? 'chips.verified' : 'chips.unverified', { kind: e.kind, name: e.name, board: e.boardName })} onClick={(ev) => ev.stopPropagation()}
        >
          {e.verified ? <CircleCheck size={11} /> : <Boxes size={11} />}{e.name}
        </Link>
      ))}
      {elements.length > max && <span className="faint">+{elements.length - max}</span>}
    </span>
  );
}

/** Eine Karte auf der Landkarte: ein Bereich, ein Baustein oder eine Datei */
function MapCard(props: {
  title: string; sub: string; mono?: boolean; uses: number; usedBy: number; heat: number; heatMax: number; heatOn: boolean; touched: number;
  state: 'self' | 'uses' | 'usedby' | null; children?: React.ReactNode; onOpen: () => void; onHover: (on: boolean) => void; openLabel: string;
  /** Was die Karte über sich sagt (aus dem Code); `from` nennt die Quelle. Fehlt es, steht `inside` da: was darin liegt. */
  desc?: string; from?: CodeDescFrom; inside?: string; badge?: string;
}) {
  const { t } = useTranslation('code');
  return (
    <div
      className={cx('cm-card', props.state && `is-${props.state}`, props.touched > 0 && 'is-touched')} style={heatStyle(props.heat, props.heatMax, props.heatOn)}
      onMouseEnter={() => props.onHover(true)} onMouseLeave={() => props.onHover(false)}
    >
      <button type="button" className="cm-card-main" onClick={props.onOpen} onFocus={() => props.onHover(true)} onBlur={() => props.onHover(false)} title={props.openLabel}>
        <b className={cx(props.mono && 'mono')}>{props.title}{props.badge && <i className="cm-badge">{props.badge}</i>}</b>
        {props.desc
          ? <span className="cm-desc" title={`${props.desc}\n(${fromText(props.from)})`}>{props.desc}</span>
          : props.inside && <span className="cm-desc auto" title={t('card.autoTitle')}>{props.inside}</span>}
        <small>{props.sub}</small>
      </button>
      <div className="cm-card-meta">
        {props.uses > 0 && <span className="cm-dep out" title={t('card.usesTitle')}><ArrowUpRight size={12} />{t('card.uses', { n: props.uses })}</span>}
        {props.usedBy > 0 && <span className="cm-dep in" title={t('card.usedByTitle')}><ArrowDownLeft size={12} />{t('card.usedBy', { n: props.usedBy })}</span>}
        {props.heat > 0 && <span className="cm-dep heat" title={t('card.heatTitle')}><Flame size={12} />{props.heat}</span>}
        {props.touched > 0 && <span className="cm-dep touch"><GitBranch size={12} />{t('card.touched', many(props.touched))}</span>}
      </div>
      {props.children}
    </div>
  );
}

/** Stufe 4: eine Datei von innen – Funktionen, Schnittstellen, Nachbarn, zugehörige Board-Elemente */
const SYMBOL_KINDS = ['function', 'class', 'component', 'type', 'const', 'method'] as const satisfies readonly CodeSymbol['kind'][];

function FilePanel({ teamId, info, onClose, onOpenFile }: { teamId: string; info: CodeFileInfo | 'loading'; onClose: () => void; onOpenFile: (path: string) => void }) {
  const { t } = useTranslation(['code', 'common', 'structure']);
  if (info === 'loading') return <aside className="cm-panel"><Spinner /></aside>;
  const kindLabel = (kind: string) => (SYMBOL_KINDS.find((k) => k === kind) ? t(`symbolKind.${kind as CodeSymbol['kind']}`) : kind);
  // Der Stand einer Entscheidung ist ein gespeicherter Wert ('offen' …) – angezeigt in der Sprache der Oberfläche
  const stateLabel = (state: string) => { const key = presetOptionKey(state); return key ? t(`structure:${key}`) : state; };
  const role = CODE_ROLES.find((r) => r.key === info.role);
  // Methoden stehen eingerückt unter ihrer Klasse; darunter jeweils der Kommentar aus dem Code
  const tops = info.symbols.filter((s) => !s.parent || !info.symbols.some((t) => t.kind === 'class' && !t.parent && t.name === s.parent));
  const methodsOf = (s: CodeSymbol) => (s.kind === 'class' && !s.parent ? info.symbols.filter((m) => m.parent === s.name) : []);
  const symbol = (s: CodeSymbol) => (
    <li key={`${s.parent ?? ''}.${s.name}:${s.line}`}>
      <div className="cm-sym-head">
        {info.url ? <a className="mono" href={`${info.url}#L${s.line}`} target="_blank" rel="noopener noreferrer">{s.name}</a> : <span className="mono">{s.name}</span>}
        <small>{kindLabel(s.kind)}{s.exported ? '' : ` · ${t('file.internal')}`} · {t('file.line', { line: s.line })}</small>
      </div>
      {s.doc && s.doc !== info.doc && <p className="cm-sym-doc">{s.doc}</p>}
      {methodsOf(s).length > 0 && <ul className="cm-methods">{methodsOf(s).map(symbol)}</ul>}
    </li>
  );
  return (
    <aside className="cm-panel" aria-label={t('file.aria', { path: info.path })}>
      <header>
        <FileCode size={15} />
        <b className="mono" title={info.path}>{info.path}</b>
        <button type="button" className="btn icon sm ghost" onClick={onClose} aria-label={t('common:actions.close')}><X size={15} /></button>
      </header>
      <p className="faint cm-panel-sub">
        {role && <><span title={t(role.hint)}>{t(role.label)}</span> · </>}{t('units.lines', many(info.lines))} · <Trans t={t} i18nKey="file.inModule" values={{ name: nameOf(info.module) }} components={{ mono: <span className="mono" /> }} />
        {info.heat > 0 && <> · {t('file.heat', many(info.heat))}</>}
        {info.url && <> · <a href={info.url} target="_blank" rel="noopener noreferrer">GitHub <ExternalLink size={11} /></a></>}
      </p>
      {info.doc && (
        <section>
          <h4>{t('file.said')}</h4>
          <p className="cm-said">{info.doc}</p>
        </section>
      )}
      <section>
        <h4>{t('file.belongs')}</h4>
        {info.elements.length ? <ElementChips teamId={teamId} elements={info.elements} max={8} /> : <p className="faint">{t('file.noElements')}</p>}
      </section>
      {info.decisions.length > 0 && (
        <section>
          <h4>{t('file.decisions')}</h4>
          <ul className="cm-decisions">
            {info.decisions.map((d) => <li key={d.id}><Link to={`/t/${teamId}/b/${d.boardId}?item=${d.id}`}>{d.name}</Link>{d.state && <small>{stateLabel(d.state)}</small>}</li>)}
          </ul>
        </section>
      )}
      {info.symbols.length > 0 && (
        <section>
          <h4>{t('file.symbols', { n: info.symbols.length })}</h4>
          <ul className="cm-symbols">{tops.map(symbol)}</ul>
        </section>
      )}
      {info.routes.length > 0 && (
        <section>
          <h4>{t('file.routes', { n: info.routes.length })}</h4>
          <ul className="cm-routes">
            {info.routes.map((r) => (
              <li key={`${r.method}${r.path}${r.line}`}>
                <i className={`m-${r.method.toLowerCase()}`}>{r.method}</i>
                <span>
                  <span className="mono">{r.path}</span>
                  {(r.name || r.doc) && <small>{r.name && <Trans t={t} i18nKey="file.servedBy" values={{ name: r.name }} components={{ mono: <span className="mono" /> }} />}{r.name && r.doc && ' – '}{r.doc}</small>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {info.tables.length > 0 && <section><h4>{t('file.tables')}</h4><p className="mono cm-wrap">{info.tables.map((x) => x.name).join(', ')}</p></section>}
      <section>
        <h4><ArrowUpRight size={13} />{t('file.imports', { n: info.imports.length })}</h4>
        {info.imports.length ? <ul className="cm-files">{info.imports.map((p) => <li key={p}><button type="button" className="mono" onClick={() => onOpenFile(p)}>{p}</button></li>)}</ul> : <p className="faint">{t('file.noImports')}</p>}
        {info.packages.length > 0 && <p className="faint cm-wrap">{t('file.packages', { list: info.packages.join(', ') })}</p>}
      </section>
      <section>
        <h4><ArrowDownLeft size={13} />{t('file.importedBy', { n: info.importedBy.length })}</h4>
        {info.importedBy.length ? <ul className="cm-files">{info.importedBy.map((p) => <li key={p}><button type="button" className="mono" onClick={() => onOpenFile(p)}>{p}</button></li>)}</ul> : <p className="faint">{t('file.noImportedBy')}</p>}
      </section>
    </aside>
  );
}

/** Bei der Suche über alle Repos nennt jeder Treffer sein Repo */
interface InRepo { repoId?: number; alias?: string }
interface CodeHits {
  files: (string | ({ path: string } & InRepo))[];
  symbols: ({ name: string; kind: string; file: string; line: number; parent?: string } & InRepo)[];
  routes: ({ method: string; path: string; file: string; line: number } & InRepo)[];
  tables: ({ name: string; file: string; line: number } & InRepo)[];
}
const hitFile = (f: CodeHits['files'][number]): { path: string } & InRepo => (typeof f === 'string' ? { path: f } : f);

/**
 * Von der Datei oder Funktion zur Karte: Namen eintippen, Treffer wählen – die Karte springt zum Baustein und zeigt, wozu er gehört.
 * `repo`: die ID des Repos der Karte (nur bei mehreren Repos) oder 'all' – dann über alle Repos, jeder Treffer mit Kurzname.
 */
function CodeSearch({ teamId, repo, branch, onPick }: { teamId: string; repo?: number | 'all'; branch: string; onPick: (path: string, repoId?: number) => void }) {
  const { t } = useTranslation('code');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CodeHits | null>(null);
  const needle = q.trim();
  useEffect(() => {
    if (needle.length < 2) { setHits(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      api.get<CodeHits>(withQuery(`/teams/${teamId}/code/search?q=${encodeURIComponent(needle)}`, { repo, branch: repo === 'all' ? '' : branch }))
        .then((h) => alive && setHits(h)).catch(() => alive && setHits({ files: [], symbols: [], routes: [], tables: [] }));
    }, 180);
    return () => { alive = false; clearTimeout(timer); };
  }, [teamId, needle, branch, repo]);
  const pick = (path: string, repoId?: number) => { onPick(path, repoId); setQ(''); };
  const firstFile = hits?.files[0] ? hitFile(hits.files[0]) : undefined;
  const first = hits ? (hits.symbols[0] ? { path: hits.symbols[0].file, repoId: hits.symbols[0].repoId } : firstFile ?? (hits.routes[0] ? { path: hits.routes[0].file, repoId: hits.routes[0].repoId } : hits.tables[0] ? { path: hits.tables[0].file, repoId: hits.tables[0].repoId } : undefined)) : undefined;
  const empty = hits && !hits.files.length && !hits.symbols.length && !hits.routes.length && !hits.tables.length;
  const tag = (x: InRepo) => x.alias && <i className="cm-hit-repo">{x.alias}</i>;
  const all = repo === 'all';
  return (
    <div className={cx('cm-search', all && 'all')}>
      <label>
        <Search size={14} />
        <input
          value={q} onChange={(e) => setQ(e.target.value)} placeholder={all ? t('overview.searchPlaceholder') : t('search.placeholder')} aria-label={t('search.aria')}
          onKeyDown={(e) => { if (e.key === 'Enter' && first) pick(first.path, first.repoId); if (e.key === 'Escape') setQ(''); }}
        />
      </label>
      {needle.length >= 2 && hits && (
        <ul role="listbox" aria-label={t('search.hits')}>
          {hits.symbols.slice(0, all ? 10 : 6).map((x) => <li key={`s${x.repoId ?? ''}${x.file}${x.name}${x.line}`}><button type="button" onClick={() => pick(x.file, x.repoId)}><b className="mono">{tag(x)}{x.parent ? `${x.parent}.` : ''}{x.name}</b><small className="mono">{x.file}:{x.line}</small></button></li>)}
          {hits.routes.slice(0, all ? 6 : 4).map((x) => <li key={`r${x.repoId ?? ''}${x.file}${x.method}${x.path}${x.line}`}><button type="button" onClick={() => pick(x.file, x.repoId)}><b className="mono">{tag(x)}{x.method} {x.path}</b><small className="mono">{x.file}:{x.line}</small></button></li>)}
          {hits.tables.slice(0, all ? 5 : 3).map((x) => <li key={`t${x.repoId ?? ''}${x.name}`}><button type="button" onClick={() => pick(x.file, x.repoId)}><b className="mono">{tag(x)}{x.name}</b><small>{t('search.table')} · <span className="mono">{x.file}</span></small></button></li>)}
          {hits.files.slice(0, all ? 12 : 8).map(hitFile).map((f) => <li key={`f${f.repoId ?? ''}${f.path}`}><button type="button" className="mono" onClick={() => pick(f.path, f.repoId)}>{tag(f)}{f.path}</button></li>)}
          {empty && <li className="faint">{t('search.empty')}</li>}
        </ul>
      )}
    </div>
  );
}

/**
 * Die Branches. `repos`: bei mehreren Repos die Repos des Projekts – dann stehen die Branches des gezeigten Repos (`repoId`)
 * oben, die der anderen darunter je Repo; „Hineinschauen“ wechselt dort das Repo. `viewing` = `${repoId}:${name}`.
 */
function BranchList({ teamId, branches, touched, viewing, repoId, repos, onTouch, onView }: {
  teamId: string; branches: GithubBranch[]; touched: Touched | null; viewing: string; repoId: number; repos: GithubRepo[] | null;
  onTouch: (b: GithubBranch) => void; onView: (b: GithubBranch) => void;
}) {
  const { t } = useTranslation('code');
  const live = branches.filter((b) => !b.deleted || b.pr?.state === 'merged').sort((a, b) => Number(a.deleted) - Number(b.deleted) || b.updatedAt - a.updatedAt);
  if (!live.length) {
    return <div className="empty"><GitBranch size={26} /><h3>{t('branches.emptyTitle')}</h3><p><Trans t={t} i18nKey="branches.emptyText" components={{ code: <code /> }} /></p></div>;
  }
  if (!repos) return <BranchItems teamId={teamId} list={live} touched={touched} viewing={viewing} canTouch onTouch={onTouch} onView={onView} />;
  const own = live.filter((b) => b.repoId === repoId);
  const groups = repos.filter((r) => r.id !== repoId).map((r) => ({ repo: r, list: live.filter((b) => b.repoId === r.id) })).filter((g) => g.list.length);
  return (
    <div className="cm-branch-groups">
      {own.length
        ? <BranchItems teamId={teamId} list={own} touched={touched} viewing={viewing} canTouch onTouch={onTouch} onView={onView} />
        : <p className="faint cm-branch-none"><GitBranch size={14} />{t('branches.emptyTitle')}</p>}
      {groups.map((g) => (
        <section key={g.repo.id} className="cm-branch-group">
          <h3><b className="mono">{g.repo.alias}</b><small>{t('branches.otherRepo', { repo: g.repo.alias })}</small></h3>
          <BranchItems teamId={teamId} list={g.list} touched={touched} viewing={viewing} canTouch={false} onTouch={onTouch} onView={onView} />
        </section>
      ))}
    </div>
  );
}

/** Die Branch-Karten einer Liste. `canTouch`: „Was berührt dieser Branch?“ nur für Branches des gezeigten Repos (die Karte ist seine). */
function BranchItems({ teamId, list, touched, viewing, canTouch, onTouch, onView }: {
  teamId: string; list: GithubBranch[]; touched: Touched | null; viewing: string; canTouch: boolean; onTouch: (b: GithubBranch) => void; onView: (b: GithubBranch) => void;
}) {
  const { t } = useTranslation('code');
  return (
    <ul className="cm-branches">
      {list.map((b) => (
        <li key={`${b.repoId}:${b.name}`} className={cx('card', b.deleted && 'is-old')}>
          <div className="cm-branch-head">
            <GitBranch size={15} />
            <a className="mono" href={b.url} target="_blank" rel="noopener noreferrer">{b.name}</a>
            {b.pr && <a className={cx('chip', b.pr.state === 'merged' && 'ok', b.pr.state === 'closed' && 'danger')} href={b.pr.url} target="_blank" rel="noopener noreferrer"><GitPullRequest size={12} />{t(`pr.${b.pr.state}`, { n: b.pr.number })}</a>}
            {b.checks && <span className={cx('chip', b.checks === 'success' && 'ok', b.checks === 'failure' && 'danger')}>{t(`checks.${b.checks}`)}</span>}
            <span className="faint cm-branch-when">{fmtAgo(b.updatedAt)}</span>
          </div>
          <div className="cm-branch-meta">
            {b.task
              ? <Link to={`/t/${teamId}/tasks`} title={t('branches.toTasks')}>{b.task.num != null ? t('branches.task', { num: b.task.num, title: b.task.title }) : t('branches.taskNoNum', { title: b.task.title })} · {statusLabel(b.task.status)}</Link>
              : <span className="faint"><Trans t={t} i18nKey="branches.noTask" components={{ code: <code /> }} /></span>}
            {b.ahead != null && <span className="faint">{t('branches.aheadBehind', { ahead: b.ahead, behind: b.behind ?? 0 })}</span>}
            {!b.deleted && (
              <span className="cm-branch-actions">
                <button type="button" className={cx('btn sm', viewing === `${b.repoId}:${b.name}` && 'on')} onClick={() => onView(b)} title={t('branches.viewTitle')}>
                  <Eye size={13} />{viewing === `${b.repoId}:${b.name}` ? t('branches.viewing') : t('branches.view')}
                </button>
                {canTouch && (
                  <button type="button" className={cx('btn sm', touched?.branch === b.name && 'on')} onClick={() => onTouch(b)}>
                    <MapIcon size={13} />{touched?.branch === b.name ? t('branches.marked') : t('branches.touch')}
                  </button>
                )}
              </span>
            )}
          </div>
          {canTouch && touched?.branch === b.name && (
            <p className="mono cm-wrap cm-touch-files">{touched.files.size ? [...touched.files].slice(0, 40).join('  ·  ') : t('branches.noChanges')}{touched.files.size > 40 ? ` … +${touched.files.size - 40}` : ''}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function CodePage() {
  const { t } = useTranslation(['code', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const github = useTeam((s) => s.github);
  const branches = useTeam((s) => s.branches);
  const codeTick = useTeam((s) => s.codeTick);
  const admin = useTeam((s) => s.team?.myRole !== 'member');
  const [failed, setFailed] = useState('');
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const search = params.toString();
  const spot = useMemo(() => readSpot(new URLSearchParams(search)), [search]);
  const tab = spot.tab ?? 'map';
  /** Kam man mit einem Schritt auf dieser Seite hierher? Dann liegt der vorige Schritt im Verlauf direkt davor. */
  const cameFromHere = (location.state as { code?: boolean } | null)?.code === true;
  const [hover, setHover] = useState<string | null>(null);
  const [heatOn, setHeatOn] = useState(false);
  const [touched, setTouched] = useState<Touched | null>(null);
  const [busy, setBusy] = useState(false);
  const boards = useTeam((s) => s.boards);
  const [boardId, setBoardId] = useState('');
  const placeBoard = boards.some((b) => b.id === boardId) ? boardId : (boards[0]?.id ?? '');
  const connected = !!github?.connected;
  // Welches Repo: bei mehreren Repos aus der Adresse (oder gemerkt), sonst das einzige
  const multi = isMulti(github);
  const choice = repoChoice(teamId, github, spot);
  const overview = multi && (choice === 'all' || choice === 'gone');
  const repoId = typeof choice === 'number' ? choice : 0;
  /** repo für Anfragen an den Server – nur bei mehreren Repos (mit einem bleibt alles wie bisher) */
  const repoParam = multi && repoId ? repoId : undefined;
  const [branch, setBranch] = useBranchChoice(teamId, repoId, !multi || repoId === github?.repos[0]?.id);
  // Karte und Datei gehören zu Repo und Zweig: Wechselt eines davon, gilt die alte Antwort nicht mehr
  const loadKey = `${repoId}|${branch}`;
  const wanted = useRef(loadKey);
  wanted.current = loadKey;
  const [mapState, setMapState] = useState<{ key: string; map: CodeMap } | null>(null);
  const map = mapState && mapState.key === loadKey ? mapState.map : null;
  const [fileInfo, setFileInfo] = useState<{ path: string; key: string; info: CodeFileInfo } | null>(null);

  /** Einen Schritt gehen: Der neue Ort kommt in die Adresse (replace = den jetzigen Eintrag ersetzen statt einen neuen anzulegen). */
  const go = useCallback((next: Spot, replace = false) => {
    // Bei mehreren Repos bleibt das gewählte Repo in der Adresse, solange der Schritt kein anderes nennt
    const p = spotParams(multi && next.repo === undefined && choice !== null && choice !== 'gone' ? { ...next, repo: String(choice) } : next);
    if (p.toString() === spotParams(readSpot(new URLSearchParams(search))).toString()) return; // schon dort
    setParams(p, replace ? { replace: true, state: location.state } : { state: { code: true } });
  }, [search, setParams, location.state, multi, choice]);
  const setTab = (next: Tab) => go({ ...spot, tab: next });
  // Nach jedem Schritt: Die Hervorhebung gehört zur alten Stufe
  useEffect(() => setHover(null), [search]);
  // Anderes Repo oder anderer Zweig: Fehler und Markierungen gehören zum alten
  useEffect(() => { setFailed(''); setTouched(null); }, [loadKey]);

  // Bei mehreren Repos steht die Wahl immer in der Adresse (dann führen alle Schritte, Zurück und Neuladen ins selbe Repo)
  // und wird je Team gemerkt. Ein Repo, das nicht (mehr) zum Projekt gehört, führt einmal mit Hinweis zur Übersicht.
  const repoSeen = useRef('');
  useEffect(() => {
    if (!multi || choice === null) return;
    if (choice === 'gone') {
      if (repoSeen.current === search) return;
      repoSeen.current = search;
      toast(i18n.t('code:toast.repoGone'), 'error');
      go({ tab, repo: 'all' }, true);
      return;
    }
    if (!spot.repo) { go({ ...spot, repo: String(choice) }, true); return; }
    try { localStorage.setItem(repoMemKey(teamId), String(choice)); } catch { /* ohne Speicher gilt die Wahl nur hier */ }
  }, [multi, choice, spot, search, tab, go, teamId]);
  /** Repo wählen ('all' = Übersicht): Der Ort auf der Karte beginnt oben, die Ansicht bleibt. */
  const pickRepo = (key: string) => go({ tab: key === 'all' ? 'map' : tab, repo: key });

  /**
   * In einen Branch hineinschauen ('' = zurück zum Hauptzweig): Die Karte wird neu geholt, der Ort auf der Karte beginnt oben.
   * `inRepo`: ein Branch eines anderen Repos – dann wechseln Repo und Branch zugleich.
   */
  const viewBranch = useCallback((name: string, showTab: Tab = tab, inRepo?: number) => {
    if (inRepo && inRepo !== repoId) {
      saveBranch(teamId, inRepo, name);
      setHover(null);
      go({ tab: showTab, repo: String(inRepo) });
      return;
    }
    if (name === branch) return;
    setBranch(name);
    setMapState(null);
    setFailed('');
    go({ tab: showTab }, true);
    setHover(null);
    setTouched(null);
  }, [setBranch, go, tab, repoId, teamId, branch]);

  const load = useCallback(() => {
    const key = loadKey;
    api.get<CodeMap>(withQuery(`/teams/${teamId}/code/map`, { repo: repoParam, branch })).then((m) => {
      if (wanted.current !== key) return; // inzwischen wurde ein anderes Repo oder ein anderer Zweig gewählt
      setMapState({ key, map: m });
      setFailed('');
    }).catch((err) => {
      if (wanted.current !== key) return;
      // Den gemerkten Branch gibt es nicht mehr: zurück zum Hauptzweig statt einer Fehlerseite
      if (branch && err instanceof ApiError && err.status === 404) {
        wanted.current = `${repoId}|`; // sofort, damit eine zweite, gleichzeitig laufende Anfrage nicht noch einmal meldet
        toast(errText(err, i18n.t('code:toast.branchGone')), 'error');
        setBranch('');
        return;
      }
      setFailed(errText(err, i18n.t('code:toast.mapFailed')));
    });
  }, [teamId, branch, setBranch, loadKey, repoParam, repoId]);
  useEffect(() => {
    if (!connected || overview) return;
    const timer = setTimeout(load, codeTick ? 500 : 0);
    return () => clearTimeout(timer);
  }, [connected, overview, load, codeTick]);
  // Solange eingelesen wird, ab und zu nachsehen (falls das Live-Signal verloren geht)
  useEffect(() => {
    if (map?.status !== 'building') return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [map?.status, load]);

  const areas = useMemo(() => (map ? areasOf(map) : []), [map]);
  const areaGroups = useMemo(() => areaGroupsOf(areas), [areas]);
  const filesByModule = useMemo(() => {
    const out = new Map<string, CodeMapFile[]>();
    for (const f of map?.files ?? []) out.set(f.module, [...(out.get(f.module) ?? []), f]);
    return out;
  }, [map]);
  const touchedIn = useCallback((paths: CodeMapFile[] | undefined) => (touched && paths ? paths.filter((f) => touched.files.has(f.path)).length : 0), [touched]);

  /** Eine Datei von innen zeigen (Stufe 4): Die Karte springt zu ihrem Baustein, rechts steht, was in ihr steckt. `inRepo`: in einem anderen Repo. */
  const openFile = (path: string, inRepo?: number) => go({ tab: 'map', file: path, ...(multi && inRepo ? { repo: String(inRepo) } : {}) });
  const openModule = (key: string) => go({ tab: 'map', module: key });
  // Was in der Datei steckt, holt die Seite, sobald die Adresse eine Datei nennt (auch nach „Zurück“ und nach dem Neuladen)
  const filePath = spot.file;
  const dropFile = useRef(() => {});
  dropFile.current = () => go({ tab: 'map' }, true); // solange die Karte noch lädt; mit Karte führt es zum Baustein der Datei (siehe unten)
  // Wurde die Karte neu eingelesen (ihr Stand ändert sich), stimmt auch das Innere der offenen Datei nicht mehr: noch einmal holen.
  // Bis die Antwort da ist, bleibt das bisherige stehen. Der zuerst geladene Stand zählt nicht als „neu eingelesen“ – sonst
  // ginge beim Öffnen einer Adresse mit Datei dieselbe Anfrage zweimal hinaus, und die erste Antwort würde verworfen.
  const mapAt = map?.at ?? null;
  const firstAt = useRef<number | null>(null);
  if (mapAt === null) firstAt.current = null; // keine Karte (auch beim Wechsel des Zweigs): Der nächste Stand ist wieder der erste
  else if (firstAt.current === null) firstAt.current = mapAt;
  const fileStamp = mapAt === null || mapAt === firstAt.current ? 0 : mapAt;
  // Erst fragen, wenn eine Karte da ist. Wird sie gerade zum ersten Mal eingelesen (noch keine Dateien), warten:
  // Sonst käme „steht nicht auf der Landkarte“, und die Datei flöge aus der Adresse.
  const mapWait = !map || (!map.files.length && map.status !== 'ready');
  useEffect(() => {
    if (!filePath || !connected || mapWait || overview) return;
    let alive = true;
    const key = loadKey;
    api.get<CodeFileInfo>(withQuery(`/teams/${teamId}/code/file-info?path=${encodeURIComponent(filePath)}`, { repo: repoParam, branch })).then((info) => {
      if (alive) setFileInfo({ path: filePath, key, info });
    }).catch((err) => {
      if (!alive) return;
      toast(errText(err, i18n.t('code:toast.fileFailed')), 'error');
      dropFile.current();
    });
    return () => { alive = false; };
  }, [teamId, branch, filePath, connected, fileStamp, mapWait, overview, loadKey, repoParam]);
  const file: CodeFileInfo | 'loading' | null = !filePath ? null : fileInfo && fileInfo.path === filePath && fileInfo.key === loadKey ? fileInfo.info : 'loading';
  // Nennt die Adresse einen Bereich oder Baustein, den die fertig eingelesene Karte nicht (mehr) kennt – etwa weil die Bereiche
  // nach dem Neueinlesen anders heißen –, kommt er aus der Adresse, und die Seite sagt es kurz, statt wortlos beim System zu stehen.
  // Solange eingelesen wird oder die Karte als veraltet gilt, bleibt die Adresse, wie sie ist: Die neue Karte kennt den Ort vielleicht.
  const goneSeen = useRef('');
  useEffect(() => {
    if (!map?.files.length || map.status === 'building' || map.stale || filePath) return;
    const gone = spot.area !== undefined && !areas.some((a) => a.key === spot.area) ? spot.area
      : spot.module !== undefined && !map.modules.some((m) => m.key === spot.module) ? spot.module : undefined;
    if (gone === undefined) { goneSeen.current = ''; return; }
    if (goneSeen.current === search) return; // für diese Adresse schon erledigt, der Schritt ist nur noch nicht angekommen
    goneSeen.current = search;
    go({ tab }, true);
    if (tab === 'map') toast(i18n.t(spot.area !== undefined ? 'code:toast.areaGone' : 'code:toast.moduleGone', { name: nameOf(gone) }));
  }, [map, areas, spot.area, spot.module, filePath, tab, search, go]);

  async function rebuild() {
    setBusy(true);
    const key = loadKey;
    try {
      const m = await api.post<CodeMap>(`/teams/${teamId}/code/rebuild`, { ...(repoParam ? { repo: repoParam } : {}), ...(branch ? { branch } : {}) });
      if (wanted.current === key) setMapState({ key, map: m });
      // Die Antwort kommt auch dann ohne Fehler zurück, wenn das Einlesen selbst gescheitert ist – dann mit der älteren Karte
      if (m.status === 'error') toast(m.error || t('toast.scanFailed'), 'error');
      else toast(branch ? t('toast.branchRescanned', { name: branch }) : t('toast.mapRescanned'), 'ok');
    } catch (err) {
      toast(errText(err, t('toast.scanFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function touch(b: GithubBranch) {
    if (touched?.branch === b.name) return setTouched(null);
    try {
      const r = await api.get<{ files: string[] }>(`/teams/${teamId}/github/branch-files?repo=${b.repoId}&name=${encodeURIComponent(b.name)}`);
      setTouched({ branch: b.name, files: new Set(r.files) });
      if (r.files.length) go({ tab: 'map' });
    } catch (err) {
      toast(errText(err, t('toast.branchFilesFailed')), 'error');
    }
  }

  // Das gewählte Repo; solange die Karte lädt, steht es schon fest (damit Kopf und Branch-Auswahl stehen bleiben).
  // In der Übersicht „Alle Repos“ gibt es keins.
  const repo: GithubRepo | null = overview ? null : repoById(github, repoId) ?? map?.repo ?? github?.repos[0] ?? null;
  const mainName = repo?.defaultBranch ?? 'main';
  // Branches zum Hineinschauen: die des Repos, zuletzt bearbeitete zuerst; der gewählte steht immer dabei
  const others = useMemo(() => {
    const names = branches.filter((b) => b.repoId === repo?.id && !b.deleted && b.name !== mainName).sort((a, b) => b.updatedAt - a.updatedAt).map((b) => b.name);
    return branch && !names.includes(branch) ? [branch, ...names] : names;
  }, [branches, repo?.id, mainName, branch]);
  const branchButtons = (skip = '') => (
    <span className="cm-branch-picks">
      {others.filter((n) => n !== skip).slice(0, 10).map((n) => <button key={n} type="button" className="btn sm" onClick={() => viewBranch(n)}><GitBranch size={13} /><span className="mono">{n}</span></button>)}
    </span>
  );

  /** Branch-Wahl, Stand der Karte und „Neu einlesen“ – rechts im Kopf, für das gezeigte Repo */
  const headTools = (r: GithubRepo): ReactNode => (
    <>
      {(others.length > 0 || branch) && (
        <label className="cm-branch-pick" title={t('head.pickTitle')}>
          <GitBranch size={14} />
          <select className="select" value={branch} onChange={(e) => viewBranch(e.target.value)} aria-label={t('head.pickAria')}>
            <option value="">{t('head.mainOption', { name: r.defaultBranch })}</option>
            {others.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
      {map && (
        // Nach einem gescheiterten Einlesen ist „at“ der Zeitpunkt des Fehlschlags – kein Stand der Karte
        <span className={map.status === 'error' ? 'cm-failed' : 'faint'}>
          {map.status === 'building' ? t('head.building')
            : map.status === 'error' ? <><CircleAlert size={13} />{map.at ? t('head.failedAt', { when: fmtAgo(map.at) }) : t('head.failed')}</>
            : map.queued ? t('head.queued')
            : map.at ? `${t('head.stand', { when: fmtAgo(map.at) })}${map.stale ? ` · ${t('head.stale')}` : ''}` : ''}
        </span>
      )}
      {map && admin && <button type="button" className="btn sm" onClick={() => void rebuild()} disabled={busy || map.status === 'building'}><RefreshCw size={13} className={cx(busy && 'spin')} />{t('head.rescan')}</button>}
    </>
  );
  const head = (
    <div className="page-head">
      <div>
        <h1>{t('head.title')}</h1>
        <p className="muted">{t('head.intro')}</p>
      </div>
      {multi ? (
        // Mehrere Repos: vorne die Wahl des Repos (oder „Alle Repos“), daneben der Weg zu GitHub als kleines Zeichen
        <div className="cm-head-side is-multi">
          <label className="cm-repo-pick">
            <FolderGit2 size={15} />
            <select className="select" value={overview ? 'all' : String(repoId)} onChange={(e) => pickRepo(e.target.value)} aria-label={t('head.repoAria')}>
              <option value="all">{t('overview.option')}</option>
              {github!.repos.map((r) => <option key={r.id} value={String(r.id)}>{repoLabel(r, true)}</option>)}
            </select>
          </label>
          {repo && <a className="cm-repo-link" href={repo.url} target="_blank" rel="noopener noreferrer" title={repo.fullName} aria-label={repo.fullName}><ExternalLink size={14} /></a>}
          {repo && headTools(repo)}
        </div>
      ) : repo && (
        <div className="cm-head-side">
          <a className="cm-repo" href={repo.url} target="_blank" rel="noopener noreferrer"><FolderGit2 size={15} />{repo.fullName}</a>
          {headTools(repo)}
        </div>
      )}
    </div>
  );

  if (overview && connected) {
    return (
      <div className="page cm-page">
        {head}
        <CodeOverviewView
          teamId={teamId} github={github!}
          onOpenRepo={(id) => pickRepo(String(id))}
          onOpenFile={(id, path) => openFile(path, id)}
          search={<CodeSearch teamId={teamId} repo="all" branch="" onPick={(p, id) => openFile(p, id)} />}
        />
      </div>
    );
  }

  if (!connected) {
    return (
      <div className="page cm-page">
        {head}
        <div className="empty">
          <FolderGit2 size={28} />
          <h3>{t('noRepo.title')}</h3>
          <p>{t('noRepo.text')}</p>
          <Link className="btn primary" to={`/t/${teamId}/integrations`}>{t('noRepo.link')}</Link>
        </div>
      </div>
    );
  }
  if (failed && !map) return <div className="page cm-page">{head}<p className="form-error">{failed}</p></div>;
  if (!map) return <div className="page cm-page">{head}<Spinner /></div>;
  if (!map.files.length) {
    // Fertig eingelesen, aber kein Code gefunden: ein Ergebnis, kein Warten
    if (map.status === 'ready') {
      const n = map.fileCount;
      const more = others.filter((x) => x !== branch);
      return (
        <div className="page cm-page">
          {head}
          <div className="empty">
            <FolderGit2 size={28} />
            <h3>{branch ? t('empty.branchTitle', { name: branch }) : t('empty.mainTitle', { name: mainName })}</h3>
            <p>
              {n != null
                ? t('empty.readFiles', { ...many(n), ref: branch || mainName, repo: map.repo?.fullName ?? '' })
                : t('empty.read', { ref: branch || mainName, repo: map.repo?.fullName ?? '' })}
              {map.skipped > 0 && <> {t('empty.skipped', many(map.skipped))}</>}
              {' '}{t('empty.languages')}
            </p>
            {more.length > 0 ? (
              <>
                <p><Trans t={t} i18nKey="empty.inBranch" components={{ b: <b /> }} /></p>
                {branchButtons(branch)}
              </>
            ) : !branch && (
              <p>{admin ? t('empty.noOthersAdmin') : t('empty.noOthers')}</p>
            )}
            {branch
              ? <button type="button" className="btn" onClick={() => viewBranch('')}>{t('toMain', { name: mainName })}</button>
              : more.length > 0 && <p className="faint">{t('empty.defaultBranch')}</p>}
          </div>
        </div>
      );
    }
    return (
      <div className="page cm-page">
        {head}
        <div className="empty">
          {map.status === 'error' ? <CircleAlert size={28} /> : <Spinner />}
          <h3>{map.status === 'error' ? t('building.failed') : branch ? t('building.branch', { name: branch }) : t('building.map')}</h3>
          <p>{map.status === 'error' ? map.error : t('building.text')}</p>
          {branch && map.status === 'error' && <button type="button" className="btn" onClick={() => viewBranch('')}>{t('toMain', { name: mainName })}</button>}
        </div>
      </div>
    );
  }

  const totalLines = map.files.reduce((n, f) => n + f.lines, 0);
  const placeable = map.unmapped.filter(Boolean);
  // Bei mehreren Repos sagt der Link aufs Board, aus welchem Repo die Bausteine stammen
  const placeRepo = multi && repo ? `&repo=${encodeURIComponent(repo.alias)}` : '';
  // Der Ort ergibt sich von unten nach oben: Die Datei nennt ihren Baustein, der Baustein seinen Bereich
  const moduleKey = filePath !== undefined ? (map.files.find((f) => f.path === filePath)?.module ?? spot.module) : spot.module;
  const module = moduleKey !== undefined ? map.modules.find((m) => m.key === moduleKey) : undefined;
  const areaKey = module ? module.area : spot.area;
  const area = areaKey !== undefined ? areas.find((a) => a.key === areaKey) : undefined;
  const level = module ? 2 : area ? 1 : 0;
  const here = file ? 3 : level; // die Stufe, auf der man steht (0 = System … 3 = Funktionen)
  const moduleFiles = module ? (filesByModule.get(module.key) ?? []) : [];
  const moduleGroups = area && !module ? moduleGroupsOf(area, map.folders) : [];
  const areaFiles = (a: Area) => a.modules.flatMap((m) => filesByModule.get(m.key) ?? []);
  /** Ein Nachbar-Baustein kurz genannt: im selben Bereich ohne dessen Pfad davor (src/common statt apps/api/src/common) */
  const nearName = (k: string) => (area && k !== area.key && under(k, area.key) ? relTo(k, area.key) : nameOf(k));
  /** Eine Baustein-Karte der Stufe 2; `direct` = die Dateien, die unmittelbar im Ordner der Gruppe liegen */
  const moduleCard = (m: CodeMapModule, list: CodeMapModule[], direct = false) => {
    const h = hover !== null ? map.modules.find((x) => x.key === hover) : undefined;
    const own = filesByModule.get(m.key);
    return (
      <MapCard
        key={m.key} title={direct ? t('module.direct') : baseName(m.key) || nameOf(m.key)} mono={!direct} badge={m.tests ? t('badge.tests') : undefined}
        desc={direct ? undefined : m.desc} from={m.descFrom} inside={rolesLine(own)}
        sub={`${t('units.files', many(m.files))} · ${t('units.lines', many(m.lines))}`}
        uses={m.uses.length} usedBy={m.usedBy.length} heat={m.heat} heatMax={Math.max(...list.map((x) => x.heat))} heatOn={heatOn} touched={touchedIn(own)}
        state={!h ? null : h.key === m.key ? 'self' : h.uses.some(([k]) => k === m.key) ? 'uses' : h.usedBy.some(([k]) => k === m.key) ? 'usedby' : null}
        onOpen={() => openModule(m.key)} onHover={(on) => setHover(on ? m.key : null)}
        openLabel={t(direct ? 'module.openDirect' : 'module.open', { name: nameOf(m.key) })}
      >
        <ElementChips teamId={teamId} elements={m.elements} />
      </MapCard>
    );
  };
  const openArea = (a: Area) => go(a.modules.length === 1 ? { tab: 'map', module: a.modules[0].key } : { tab: 'map', area: a.key });
  // Eine Stufe höher: von der Datei zum Baustein, vom Baustein zu seinem Bereich (hat der nur diesen einen, gleich zum System)
  const moduleSpot: Spot = module ? { tab: 'map', module: module.key } : area ? { tab: 'map', area: area.key } : { tab: 'map' };
  const upSpot: Spot = file ? moduleSpot : module && area && area.modules.length > 1 ? { tab: 'map', area: area.key } : { tab: 'map' };
  dropFile.current = () => go(moduleSpot, true);
  /** „Zurück“: der vorige Schritt – wer ohne Schritt hier steht (Link, Lesezeichen), geht stattdessen eine Stufe höher. */
  const stepBack = () => { if (cameFromHere) void navigate(-1); else go(upSpot); };
  // Die vier Stufen: Wohin führt ein Klick auf eine Stufe, die man schon hinter sich hat?
  const steps: { id: 'system' | 'modules' | 'files' | 'symbols'; to?: Spot }[] = [
    { id: 'system', to: { tab: 'map' } },
    { id: 'modules', to: area ? { tab: 'map', area: area.key } : undefined },
    { id: 'files', to: module ? { tab: 'map', module: module.key } : undefined },
    { id: 'symbols' },
  ];
  // Wo bin ich? Vom Repo bis zur Datei; alles vor dem letzten Eintrag ist ein Weg zurück
  // Bei mehreren Repos beginnt der Weg bei „Alle Repos“, und das Repo heißt mit seinem Kurznamen
  const crumbs: { label: string; mono?: boolean; to: Spot }[] = multi && repo
    ? [{ label: t('crumbs.all'), to: { tab: 'map', repo: 'all' } }, { label: repo.alias, mono: true, to: { tab: 'map' } }]
    : [{ label: map.repo?.fullName.split('/')[1] ?? t('crumbs.repo'), to: { tab: 'map' } }];
  if (area) crumbs.push({ label: nameOf(area.key), mono: true, to: { tab: 'map', area: area.key } });
  if (module && module.key !== area?.key) crumbs.push({ label: relTo(module.key, area?.key ?? '') || nameOf(module.key), mono: true, to: { tab: 'map', module: module.key } });
  if (filePath) crumbs.push({ label: baseName(filePath), mono: true, to: { tab: 'map', file: filePath } });

  return (
    <div className="page cm-page">
      {head}
      {branch && (
        <div className="cm-branch-note" role="status">
          <GitBranch size={15} />
          <span><Trans t={t} i18nKey="branchNote" values={{ branch, main: mainName }} components={{ b: <b className="mono" /> }} /></span>
          <button type="button" className="btn sm" onClick={() => viewBranch('')}>{t('toMainShort')}</button>
        </div>
      )}
      {map.status === 'error' && (
        <div className="cm-branch-note is-failed" role="status">
          <CircleAlert size={15} />
          <span>{t('failedNote')}{map.error && <> {map.error}</>}</span>
        </div>
      )}
      <div className="cm-bar">
        <div className="seg" role="tablist" aria-label={t('tabs.aria')}>
          <button type="button" role="tab" aria-selected={tab === 'map'} className={cx(tab === 'map' && 'on')} onClick={() => setTab('map')}><MapIcon size={14} />{t('tabs.map')}</button>
          <button type="button" role="tab" aria-selected={tab === 'check'} className={cx(tab === 'check' && 'on')} onClick={() => setTab('check')}>
            <Scale size={14} />{t('tabs.check')}{map.unmapped.length + map.dead.length > 0 && <i className="cm-count">{map.unmapped.length + map.dead.length}</i>}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'branches'} className={cx(tab === 'branches' && 'on')} onClick={() => setTab('branches')}>
            <GitBranch size={14} />{t('tabs.branches')}{branches.filter((b) => !b.deleted).length > 0 && <i className="cm-count">{branches.filter((b) => !b.deleted).length}</i>}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'data'} className={cx(tab === 'data' && 'on')} onClick={() => setTab('data')}><Database size={14} />{t('tabs.data')}</button>
        </div>
        <CodeSearch teamId={teamId} repo={repoParam} branch={branch} onPick={(p, id) => openFile(p, id)} />
        <span className="faint cm-totals">{t('units.files', many(map.files.length))} · {t('units.lines', many(totalLines))} · {t('units.modules', many(map.modules.length))}{map.skipped ? ` · ${t('totals.skipped', { num: num(map.skipped) })}` : ''}</span>
      </div>

      {tab === 'map' && (
        <>
          <div className="cm-zoom">
            <button type="button" className="btn sm cm-back" onClick={stepBack} disabled={here === 0} title={here === 0 ? t('zoom.backTop') : cameFromHere ? t('zoom.backStep') : t('zoom.up')}>
              <ArrowLeft size={14} />{t('common:actions.back')}
            </button>
            <ol className="cm-steps" aria-label={t('zoom.aria')}>
              {steps.map((s, i) => (
                <li key={s.id} className={cx(i === here && 'on', i < here && 'done')} aria-current={i === here ? 'step' : undefined}>
                  {i < here && s.to
                    ? <button type="button" className="cm-step" onClick={() => go(s.to!)} title={t('zoom.stepTitle', { name: t(`steps.${s.id}`) })}><i>{i + 1}</i>{t(`steps.${s.id}`)}</button>
                    : <span className="cm-step"><i>{i + 1}</i>{t(`steps.${s.id}`)}</span>}
                </li>
              ))}
            </ol>
            <nav className="cm-crumbs" aria-label={t('crumbs.aria')}>
              {crumbs.map((c, i) => (
                <span key={i} className="cm-crumb">
                  {i > 0 && <ChevronRight size={13} />}
                  {i < crumbs.length - 1
                    ? <button type="button" className={cx(c.mono && 'mono')} onClick={() => go(c.to)} title={t('crumbs.here')}>{c.label}</button>
                    : <b className={cx(c.mono && 'mono')} aria-current="location">{c.label}</b>}
                </span>
              ))}
            </nav>
            <div className="cm-tools">
              {touched && <button type="button" className="chip accent cm-untouch" onClick={() => setTouched(null)} title={t('tools.untouch')}><GitBranch size={12} />{touched.branch}<X size={12} /></button>}
              <button type="button" className={cx('btn sm', heatOn && 'on')} aria-pressed={heatOn} onClick={() => setHeatOn(!heatOn)} title={t('tools.heatTitle', { days: map.heatDays })}><Flame size={13} />{t('tools.heat')}</button>
            </div>
          </div>

          <div className={cx('cm-stage', file && 'with-panel')}>
            <div>
              {level === 0 && (
                <div className={cx('cm-levels', hover !== null && 'has-hover')}>
                  {map.about && (
                    <div className="cm-module-info card">
                      <div><b>{t('about.title')}</b></div>
                      <p className="cm-said">{map.about.desc}</p>
                      <p className="cm-from">{t('about.from', { from: fromText(map.about.descFrom) })}</p>
                    </div>
                  )}
                  {areaGroups.map((g) => (
                    <section key={g.key} className="cm-group">
                      {areaGroups.length > 1 && (
                        <h3>
                          {g.key ? <b className="mono">{g.key}/</b> : <b>{t('groups.otherFolders')}</b>}
                          <small>{g.key ? t('units.packages', many(g.areas.length)) : t('units.folders', many(g.areas.length))}</small>
                        </h3>
                      )}
                      <div className="cm-grid">
                        {g.areas.map((a) => (
                          <MapCard
                            key={a.key} title={g.key ? a.name : nameOf(a.key)} mono desc={a.desc} from={a.descFrom} inside={rolesLine(areaFiles(a))}
                            sub={`${t('units.files', many(a.files))} · ${t('units.lines', many(a.lines))}${a.modules.length > 1 ? ` · ${t('units.modules', many(a.modules.length))}` : ''}`}
                            uses={a.uses.size} usedBy={a.usedBy.size} heat={a.heat} heatMax={Math.max(...areas.map((x) => x.heat))} heatOn={heatOn}
                            touched={a.modules.reduce((n, m) => n + touchedIn(filesByModule.get(m.key)), 0)}
                            state={hover === null ? null : hover === a.key ? 'self' : areas.find((x) => x.key === hover)?.uses.has(a.key) ? 'uses' : areas.find((x) => x.key === hover)?.usedBy.has(a.key) ? 'usedby' : null}
                            onOpen={() => openArea(a)} onHover={(on) => setHover(on ? a.key : null)} openLabel={t('area.open', { name: nameOf(a.key) })}
                          >
                            <ElementChips teamId={teamId} elements={a.elements} />
                          </MapCard>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
              {level === 1 && area && (
                <div className={cx('cm-levels', hover !== null && 'has-hover')}>
                  <div className="cm-module-info card">
                    <div>
                      <b className="mono">{nameOf(area.key)}</b>
                      {area.pkg && <span className="cm-badge" title={t('area.pkgTitle')}>{t('area.pkg', { name: area.pkg })}</span>}
                      <ElementChips teamId={teamId} elements={area.elements} max={6} />
                    </div>
                    {area.desc
                      ? <><p className="cm-said">{area.desc}</p><p className="cm-from">{fromText(area.descFrom)}</p></>
                      : <p className="cm-from">{t('area.noDesc')} {rolesLine(areaFiles(area))}</p>}
                  </div>
                  {moduleGroups.map((g) => (
                    <section key={g.key} className="cm-group">
                      {/* Ohne Überschrift nur, wenn die einzige Gruppe der Bereich selbst ist – sonst fehlt, welcher Ordner gemeint ist (z. B. src/) */}
                      {(moduleGroups.length > 1 || g.key !== area.key) && (
                        <h3>
                          {g.label ? <b className="mono">{g.label}/</b> : <b>{t('groups.top')}</b>}
                          <small>{t('units.modules', many(g.modules.length + (g.own ? 1 : 0)))}</small>
                        </h3>
                      )}
                      {g.desc && <p className="cm-group-said" title={fromText(g.descFrom)}>{g.desc}</p>}
                      <div className="cm-grid">
                        {g.own && moduleCard(g.own, area.modules, moduleGroups.length > 1 || g.modules.length > 0)}
                        {g.modules.map((m) => moduleCard(m, area.modules))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
              {level === 2 && module && (
                <div className={cx('cm-levels', hover !== null && 'has-hover')}>
                  <div className="cm-module-info card">
                    <div><b className="mono">{nameOf(module.key)}</b>{module.tests && <span className="cm-badge">{t('badge.tests')}</span>} <ElementChips teamId={teamId} elements={module.elements} max={6} /></div>
                    {module.desc
                      ? <><p className="cm-said">{module.desc}</p><p className="cm-from">{fromText(module.descFrom)}</p></>
                      : <p className="cm-from">{t('module.noDesc')} {rolesLine(moduleFiles)}</p>}
                    {module.uses.length > 0 && <p><ArrowUpRight size={13} />{t('module.uses')} {module.uses.map(([k, n]) => <button key={k} type="button" className="mono cm-link" onClick={() => openModule(k)} title={`${nameOf(k)} – ${t('units.connections', many(n))}`}>{nearName(k)}</button>)}</p>}
                    {module.usedBy.length > 0 && <p><ArrowDownLeft size={13} />{t('module.usedBy')} {module.usedBy.map(([k, n]) => <button key={k} type="button" className="mono cm-link" onClick={() => openModule(k)} title={`${nameOf(k)} – ${t('units.connections', many(n))}`}>{nearName(k)}</button>)}</p>}
                  </div>
                  {CODE_ROLES.map((role) => {
                    const part = moduleFiles.filter((f) => (f.role ?? 'other') === role.key);
                    if (!part.length) return null;
                    return (
                      <section key={role.key} className="cm-group">
                        <h3><b>{t(role.label)}</b><small>{t(role.hint)}</small><i className="cm-count">{part.length}</i></h3>
                        <div className="cm-grid files">
                          {part.map((f) => {
                            const h = hover !== null ? moduleFiles.find((x) => x.path === hover) : undefined;
                            const usedBy = moduleFiles.filter((x) => x.imports.includes(f.path)).length;
                            return (
                              <MapCard
                                key={f.path} title={f.path.slice(module.key ? module.key.length + 1 : 0)} mono desc={f.doc} from="file"
                                sub={`${t('units.lines', many(f.lines))}${f.symbols ? ` · ${t('units.symbols', many(f.symbols))}` : ''}${f.routes ? ` · ${t('units.routes', many(f.routes))}` : ''}`}
                                uses={f.imports.filter((p) => moduleFiles.some((x) => x.path === p)).length} usedBy={usedBy} heat={f.heat} heatMax={Math.max(...moduleFiles.map((x) => x.heat))} heatOn={heatOn}
                                touched={touched?.files.has(f.path) ? 1 : 0}
                                state={!h ? (file && file !== 'loading' && file.path === f.path ? 'self' : null) : h.path === f.path ? 'self' : h.imports.includes(f.path) ? 'uses' : f.imports.includes(h.path) ? 'usedby' : null}
                                onOpen={() => openFile(f.path)} onHover={(on) => setHover(on ? f.path : null)} openLabel={t('file.openLabel')}
                              />
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
              <p className="faint cm-legend">
                {t('legend.hover')} <span className="cm-key out" />{t('legend.out')} <span className="cm-key in" />{t('legend.in')}
                {heatOn && <><span className="cm-key heat" />{t('legend.heat', { days: map.heatDays })}</>}
              </p>
            </div>
            {file && <FilePanel teamId={teamId} info={file} onClose={() => go(moduleSpot)} onOpenFile={openFile} />}
          </div>
        </>
      )}

      {tab === 'check' && (
        <div className="cm-check">
          <section className="card">
            <h3><Boxes size={16} />{t('check.unmappedTitle')} <i className="cm-count">{map.unmapped.length}</i></h3>
            <p className="muted"><Trans t={t} i18nKey="check.unmappedText" components={{ code: <code /> }} /></p>
            {map.unmapped.length ? (
              <>
                {boards.length > 0 ? (
                  <div className="cm-place">
                    <label>
                      <span>{t('check.board')}</span>
                      <select className="select" value={placeBoard} onChange={(e) => setBoardId(e.target.value)} aria-label={t('check.boardAria')}>
                        {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                    </label>
                    {placeable.length > 1 && <Link className="btn sm" to={`/t/${teamId}/b/${placeBoard}?code=${encodeURIComponent(placeable.join(','))}${placeRepo}`}><Plus size={13} />{t('check.placeAll', { n: num(placeable.length) })}</Link>}
                  </div>
                ) : <p className="faint">{t('check.noBoards')}</p>}
                <ul className="cm-list">
                  {map.unmapped.map((k) => {
                    const m = map.modules.find((x) => x.key === k)!;
                    return (
                      <li key={k}>
                        <button type="button" className="mono cm-link" onClick={() => openModule(k)}>{nameOf(k)}</button>
                        <span className="cm-list-side">
                          <span className="faint">{t('units.files', many(m.files))} · {t('units.lines', many(m.lines))}</span>
                          {k && placeBoard && <Link className="btn sm ghost" to={`/t/${teamId}/b/${placeBoard}?code=${encodeURIComponent(k)}${placeRepo}`} title={t('check.placeTitle')}><Plus size={13} />{t('check.place')}</Link>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : <p className="cm-fine"><CircleCheck size={15} />{t('check.allMapped')}</p>}
          </section>
          <section className="card">
            <h3><CircleAlert size={16} />{t('check.deadTitle')} <i className="cm-count">{map.dead.length}</i></h3>
            <p className="muted">
              {branch ? t('check.deadBranch', { branch }) : multi && repo ? t('check.deadMainRepo', { repo: repo.fullName }) : t('check.deadMain')}
            </p>
            {map.dead.length ? (
              <ul className="cm-list">
                {map.dead.map((d) => <li key={`${d.itemId}:${d.raw ?? d.path}`}><Link to={`/t/${teamId}/b/${d.boardId}?item=${d.itemId}`}>{t('check.deadItem', { kind: d.kind, name: d.name })}</Link><span className="faint"><Trans t={t} i18nKey="check.deadWhere" values={{ board: d.boardName, path: d.raw ?? d.path }} components={{ mono: <span className="mono" /> }} /></span></li>)}
              </ul>
            ) : <p className="cm-fine"><CircleCheck size={15} />{t('check.allAlive')}</p>}
          </section>
        </div>
      )}

      {tab === 'branches' && (
        <BranchList
          teamId={teamId} branches={branches} touched={touched} viewing={`${repoId}:${branch}`} repoId={repoId} repos={multi ? github!.repos : null}
          onTouch={(b) => void touch(b)}
          onView={(b) => {
            if (b.repoId !== repoId) viewBranch(b.name, 'map', b.repoId);
            else if (b.name === branch) go({ ...spot, tab: 'map' });
            else viewBranch(b.name, 'map');
          }}
        />
      )}

      {tab === 'data' && (
        <div className="cm-data">
          <section>
            <h3><Database size={16} />{t('data.model')} <i className="cm-count">{map.tables.length}</i></h3>
            {map.tables.length ? (
              <div className="cm-tables">
                {map.tables.map((x) => (
                  <div key={x.name} className="card cm-table">
                    <header><b className="mono">{x.name}</b><button type="button" className="faint mono cm-link" onClick={() => openFile(x.file)} title={t('data.showFile')}>{baseName(x.file)}</button></header>
                    <ul>{x.columns.map((c) => <li key={c.name}><span className="mono">{c.name}</span><small>{c.type}</small></li>)}</ul>
                    {x.refs.length > 0 && <footer className="faint">{t('data.refs')} {x.refs.map((r) => <span key={r} className="mono">{r}</span>)}</footer>}
                  </div>
                ))}
              </div>
            ) : <p className="faint"><Trans t={t} i18nKey="data.noTables" components={{ code: <code /> }} /></p>}
          </section>
          <section>
            <h3><Route size={16} />{t('data.routes')} <i className="cm-count">{map.routes.length}</i></h3>
            {map.routes.length ? (
              <div className="cm-route-groups">
                {[...new Set(map.routes.map((r) => r.file))].map((f) => (
                  <div key={f} className="card">
                    <button type="button" className="mono cm-link cm-route-file" onClick={() => openFile(f)}>{f}</button>
                    <ul className="cm-routes">{map.routes.filter((r) => r.file === f).map((r) => <li key={`${r.method}${r.path}${r.line}`} title={[r.name && t('data.servedBy', { name: r.name }), r.doc].filter(Boolean).join(' – ') || undefined}><i className={`m-${r.method.toLowerCase()}`}>{r.method}</i><span className="mono">{r.path}</span></li>)}</ul>
                  </div>
                ))}
              </div>
            ) : <p className="faint">{t('data.noRoutes')}</p>}
            <p className="faint">{t('data.routesNote')}</p>
          </section>
          {map.packages.length > 0 && (
            <section>
              <h3><Boxes size={16} />{t('data.packages')} <i className="cm-count">{map.packages.length}</i></h3>
              <p className="cm-packages">{map.packages.map(([name, n]) => <span key={name} className="chip" title={t('data.packageUsed', many(n))}>{name}<small>{n}</small></span>)}</p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
