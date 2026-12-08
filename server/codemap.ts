// Code-Landkarte: Die Karte entsteht aus dem Code selbst.
// Incuzio holt das Archiv des Hauptzweigs von GitHub, wertet es im Speicher aus und merkt sich nur den Graphen:
// welche Datei welche benutzt, welche Funktionen, Schnittstellen und Tabellen es gibt und was Kommentare, README- und
// Paket-Dateien darüber sagen (kurze wörtliche Auszüge). Der Code selbst wird nicht gespeichert. Aus Ordnern entstehen
// vorgeschlagene Bausteine; der Abgleich mit den Boards zeigt, welche Bausteine noch auf keiner Karte stehen und welche
// Verweise ins Leere zeigen. Menschen sehen das auf der Seite „Code“, KIs fragen dasselbe mit get_code_map ab.
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { get, run } from './db.ts';
import { api, auth, fail, param, requireAdmin, requireMember, str } from './routes.ts';
import { notifyTeam } from './ws.ts';
import {
  aiRepos, aiTarget, branchNames, findRepo, ghDownload, GitHubError, heatOf, hiddenPath, installOf, instIdOf, knownBranch, onMainPush, onRepoPurge, refreshRepos, relay, repoOf, repoOut, reposOf,
  aiResolveRefs, resolveRefs, roleEn, syncAllBranches, syncBranches, treeOf,
} from './github.ts';
import type { RepoRow } from './github.ts';
import { resolvedTeamRefs, teamDecisions } from './briefing.ts';
import { tr } from './i18n.ts';
import { optionText } from './option-text.ts';
import { decodeText, encodeText, t18 } from './activity.ts';
import { analyzable, analyzeFilesGently, describesFolder, dirDesc, dirOf, GRAPH_V, layoutOf, moduleName, pathOk, roleOfFile } from './code-read.ts';
import type { CodeExtra, CodeGraph, GraphFile } from './code-read.ts';
import { CODE_DESC_FROM, CODE_ROLES } from '../shared/types.ts';
import type { CodeDescFrom, CodeElementRef, CodeFileInfo, CodeMap, CodeMapArea, CodeMapFile, CodeMapModule } from '../shared/types.ts';

const gunzip = promisify(zlib.gunzip);

// Die Auswertung selbst (welche Datei benutzt welche, Funktionen, Kommentare, README) steht in code-read.ts
export { analyzable, analyzeFiles, cleanDoc, layoutOf, moduleName, modulesOf, readReadme, roleOfFile, tablesIn } from './code-read.ts';

const MAX_ANALYZE = 300_000;
const MAX_FILES = 5000;
const MAX_EXTRAS = 1500;

// ───────── Archiv lesen ─────────

/** Liest ein tar-Archiv (wie GitHub es liefert) und gibt die Dateien mit Pfad heraus. */
export function* untar(buf: Buffer): Generator<{ path: string; data: Buffer }> {
  const cstr = (b: Buffer, from: number, len: number) => {
    const end = b.indexOf(0, from);
    return b.toString('utf8', from, end < 0 || end > from + len ? from + len : end);
  };
  let off = 0;
  let longName: string | null = null;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h[0] === 0) break;
    const size = parseInt(cstr(h, 124, 12).trim() || '0', 8) || 0;
    const type = h[156] ? String.fromCharCode(h[156]) : '0';
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = data.toString('utf8').replace(/\0+$/, ''); continue; }
    if (type === 'x') {
      const m = /(?:^|\n)\d+ path=([^\n]+)\n/.exec(data.toString('utf8'));
      if (m) longName = m[1];
      continue;
    }
    if (type === 'g') continue;
    const prefix = cstr(h, 345, 155);
    const name = cstr(h, 0, 100);
    const full: string = longName ?? (prefix ? `${prefix}/${name}` : name);
    longName = null;
    if (type === '0') yield { path: full, data };
  }
}

// ───────── Einlesen von GitHub ─────────

interface MapRow { team_id: string; repo_id: number; branch?: string; sha: string | null; graph: string | null; tree?: string | null; status: string; error: string | null; at: number; used_at?: number }
/**
 * Welche Landkarte gemeint ist: '' = der Hauptzweig (eigene Tabelle, bleibt bei jedem Push aktuell), sonst der Name eines
 * Branches, in den jemand hineinschaut (Tabelle github_codemap_branches, wird beim Ansehen aktualisiert).
 */
export const branchKey = (repo: RepoRow, branch?: unknown): string => {
  const b = typeof branch === 'string' ? branch.trim().slice(0, 250) : '';
  return b && b !== repo.default_branch ? b : '';
};
const rowOf = (teamId: string, repoId: number, br = '') => (br
  ? get<MapRow>('SELECT * FROM github_codemap_branches WHERE team_id = ? AND repo_id = ? AND branch = ?', teamId, repoId, br)
  : get<MapRow>('SELECT * FROM github_codemap WHERE team_id = ? AND repo_id = ?', teamId, repoId));
const keyOf = (teamId: string, repoId: number, br = '') => `${teamId}:${repoId}:${br}`;
const building = new Map<string, Promise<void>>();
/** So lange wartet ein gescheitertes oder abgebrochenes Einlesen, bis das Ansehen den nächsten Versuch anstößt */
const RETRY_MS = 5 * 60_000;
/** Wann dieser Server gestartet ist: Was da schon auf „building“ stand, wurde spätestens in diesem Moment abgebrochen */
const bootAt = Date.now();
/** Was Seite und KIs über ein abgebrochenes Einlesen erfahren, solange es auf den nächsten Versuch wartet (siehe ensureCodeMap) */
const orphanNote = (lang?: string | null) => tr(lang, 'server-content:codemap.errors.orphan');
/** Gespeicherte Fehlermeldungen: als übersetzbarer Wert, damit jeder sie in seiner Sprache liest (decodeText in codeMapOf) */
const storedError = (key: string, params?: Record<string, string>) => encodeText(t18(`server-content:codemap.errors.${key}`, params));
/** Gelesene Graphen im Speicher (zuletzt gelesene zuletzt). size = Länge des JSON – ein Maß dafür, wie viel Speicher er belegt. */
const graphMemo = new Map<string, { at: number; graph: CodeGraph; size: number }>();
/** So viele Zeichen (JSON) dürfen die Graphen im Speicher zusammen haben – mehrere große Repos sprengten sonst den Server */
const MEMO_CHARS = () => Number(process.env.CODEMAP_MEMO_CHARS) || 150_000_000;
const pathsMemo = new Map<string, { at: number; files: Set<string>; dirs: Set<string> }>();
const summaryMemo = new Map<string, { at: number; summary: RepoSummary }>();
// Verlässt ein Repo das Projekt, sind seine Graphen und Branch-Dateilisten im Speicher nicht mehr gefragt (die Zeilen bleiben)
onRepoPurge((teamId, repoId) => {
  for (const m of [graphMemo, pathsMemo, summaryMemo] as Map<string, unknown>[]) for (const k of [...m.keys()]) if (k.startsWith(`${teamId}:${repoId}:`)) m.delete(k);
});
/** Für Tests: welche Graphen gerade im Speicher liegen (Schlüssel team:repo:branch, älteste zuerst) */
export const graphMemoKeys = (): string[] => [...graphMemo.keys()];
/** So viele Branch-Landkarten bleiben je Repo gespeichert (die zuletzt angesehenen) – und so viele je Team über alle Repos */
const KEEP_BRANCHES = 6;
const KEEP_BRANCHES_TEAM = 12;
const MAX_TREE = 20_000;
/**
 * So groß darf eine Landkarte als JSON höchstens werden (Zeichen). Echte Repos liegen bei rund 1,3 KB je Datei. Was
 * darüber liegt, wird nicht gespeichert – sonst kostete jede Kartenanfrage danach dauerhaft Sekunden. Die Umgebungsvariable
 * ist nur für Tests da.
 */
export const GRAPH_MAX = 40 * 1024 * 1024;
// Ob eine ältere Karte zu sehen ist, sagen Seite und KI-Text selbst – hier stünde es auch dann, wenn es keine gibt.
// Nur eine Kennung für den Fehler; gespeichert wird server-content:codemap.errors.tooBig.
const GRAPH_TOO_BIG = 'codemap: graph too big to store';
/** Der Graph als JSON – oder ein Fehler mit GRAPH_TOO_BIG, wenn er zu groß ist (auch wenn JSON.stringify selbst daran scheitert) */
function graphJson(graph: CodeGraph): string {
  let json: string;
  try {
    json = JSON.stringify(graph);
  } catch (err) {
    if (err instanceof RangeError) throw new Error(GRAPH_TOO_BIG); // „Invalid string length“
    throw err;
  }
  if (json.length > (Number(process.env.CODEMAP_GRAPH_MAX) || GRAPH_MAX)) throw new Error(GRAPH_TOO_BIG);
  return json;
}
const refPath = (ref: string) => ref.split('/').map(encodeURIComponent).join('/');

function graphOf(row: MapRow | undefined): CodeGraph | null {
  if (!row?.graph) return null;
  const key = keyOf(row.team_id, row.repo_id, row.branch);
  const hit = graphMemo.get(key);
  if (hit && hit.at === row.at) {
    // ans Ende: zuletzt gelesen
    graphMemo.delete(key);
    graphMemo.set(key, hit);
    return hit.graph;
  }
  const graph = JSON.parse(row.graph) as CodeGraph;
  graphMemo.delete(key);
  graphMemo.set(key, { at: row.at, graph, size: row.graph.length });
  // Die ältesten fallen heraus: höchstens 30 Graphen und zusammen höchstens MEMO_CHARS Zeichen – der gerade gelesene bleibt
  let total = 0;
  for (const m of graphMemo.values()) total += m.size;
  for (const [k, m] of graphMemo) {
    if (graphMemo.size <= 1 || (graphMemo.size <= 30 && total <= MEMO_CHARS())) break;
    graphMemo.delete(k);
    total -= m.size;
  }
  return graph;
}

/** Alle Dateien und Ordner eines Branches (nicht nur der ausgewertete Code) – für den Abgleich: Gibt es den Pfad dort? */
function pathsOf(row: MapRow | undefined): { files: Set<string>; dirs: Set<string> } | null {
  if (!row?.tree) return null;
  const key = keyOf(row.team_id, row.repo_id, row.branch);
  const hit = pathsMemo.get(key);
  if (hit && hit.at === row.at) return hit;
  const files = new Set<string>(JSON.parse(row.tree) as string[]);
  const dirs = new Set<string>();
  // Zu lange oder zu tiefe Pfade (pathOk) bringen keine Ordner mit: Jeder Ordner-Schritt kostet sonst Zeit und Speicher
  for (const p of files) if (pathOk(p)) for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) dirs.add(p.slice(0, i));
  const out = { at: row.at, files, dirs };
  pathsMemo.set(key, out);
  if (pathsMemo.size > 12) pathsMemo.delete(pathsMemo.keys().next().value!);
  return out;
}

// ───────── Bauplätze ─────────
// Jedes Einlesen hält ein Archiv (bis 120 MB) und den entpackten Inhalt (bis 600 MB) im Speicher. Mit mehreren Repos und
// Teams dürfen deshalb nur wenige gleichzeitig laufen (CODEMAP_BUILD_SLOTS, Vorgabe 2; auf kleinen Servern 1). Wer eine Karte
// ansehen will (prio 0), kommt vor dem Neubau nach einem Push (prio 1).
const BUILD_SLOTS = () => Math.max(1, Number(process.env.CODEMAP_BUILD_SLOTS) || 2);
let busy = 0;
const waiting: { prio: 0 | 1; go: () => void }[] = [];
/** Karten, die auf einen freien Bauplatz warten (Schlüssel wie keyOf) */
const queuedKeys = new Set<string>();
/** Wartet auf einen freien Bauplatz (Ansehen vor Push). Gibt die Freigabe zurück – genau einmal aufrufen. */
function slot(prio: 0 | 1): Promise<() => void> {
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    const i = waiting.findIndex((w) => w.prio === 0);
    const next = waiting.splice(i >= 0 ? i : 0, 1)[0];
    if (next) next.go();
    else busy--;
  };
  if (busy < BUILD_SLOTS()) {
    busy++;
    return Promise.resolve(release);
  }
  return new Promise((r) => waiting.push({ prio, go: () => r(release) }));
}

/**
 * Holt das Archiv eines Zweigs und wertet es aus – ohne `branch` den Hauptzweig. Läuft im Hintergrund; nie zweimal
 * gleichzeitig für denselben Zweig. `prio`: 0 = jemand will die Karte sehen, 1 = Neubau nach einem Push (wartet dahinter).
 */
export function buildCodeMap(teamId: string, repo: RepoRow, branch = '', prio: 0 | 1 = 0): Promise<void> {
  const br = branchKey(repo, branch);
  const key = keyOf(teamId, repo.repo_id, br);
  const running = building.get(key);
  if (running) return running;
  const table = br ? 'github_codemap_branches' : 'github_codemap';
  const where = br ? 'team_id = ? AND repo_id = ? AND branch = ?' : 'team_id = ? AND repo_id = ?';
  const whose: (string | number)[] = br ? [teamId, repo.repo_id, br] : [teamId, repo.repo_id];
  // Ohne Installation gibt es nichts zu holen – und nichts in „building“, das hängen bleiben könnte
  const inst = installOf(teamId);
  if (!inst) return Promise.resolve();
  const job = (async () => {
    const start = Date.now();
    if (br) {
      run(
        `INSERT INTO github_codemap_branches (team_id, repo_id, branch, status, at, used_at) VALUES (?, ?, ?, 'building', ?, ?)
         ON CONFLICT (team_id, repo_id, branch) DO UPDATE SET status = 'building', error = NULL, used_at = excluded.used_at`,
        teamId, repo.repo_id, br, start, start,
      );
    } else {
      run(
        `INSERT INTO github_codemap (team_id, repo_id, status, at) VALUES (?, ?, 'building', ?)
         ON CONFLICT (team_id, repo_id) DO UPDATE SET status = 'building', error = NULL`,
        teamId, repo.repo_id, start,
      );
    }
    // Auf einen freien Bauplatz warten – solange steht die Zeile auf „building“ und gilt nicht als verwaist (building.has(key))
    queuedKeys.add(key);
    const release = await slot(prio);
    queuedKeys.delete(key);
    try {
      // Der feste Stand (sha) statt des Namens: So passt die Karte genau zu dem Commit, den sie nennt
      const sha = br ? (knownBranch(teamId, repo.repo_id, br)?.sha ?? null) : repo.head_sha;
      const ref = sha || (br ? refPath(br) : encodeURIComponent(repo.default_branch));
      const archive = await ghDownload(instIdOf(teamId, repo), `/repos/${repo.full_name}/tarball/${ref}`, 120 * 1024 * 1024);
      const tar = await gunzip(archive, { maxOutputLength: 600 * 1024 * 1024 });
      const input: { path: string; text: string }[] = [];
      const extras: CodeExtra[] = [];
      const tree: string[] = [];
      let skipped = 0;
      let seen = 0;
      for (const entry of untar(tar)) {
        // Ein Archiv kann über eine Million Einträge haben: zwischendurch die Kontrolle abgeben, damit anderes drankommt
        if (++seen % 5000 === 0) await new Promise((r) => setImmediate(r));
        const path = entry.path.slice(entry.path.indexOf('/') + 1); // GitHub packt alles in einen Ordner „owner-repo-sha/“
        if (!path) continue;
        // Zu lange oder zu tiefe Pfade gibt es in echten Repos nicht: weder lesen noch merken (Code zählt als übersprungen)
        if (!pathOk(path)) { if (analyzable(path) && !describesFolder(path)) skipped++; continue; }
        if (br && tree.length < MAX_TREE && !hiddenPath(path)) tree.push(path);
        // README und Paket-Dateien sind kein Code, sagen aber, wozu ein Ordner da ist
        if (describesFolder(path)) {
          if (extras.length < MAX_EXTRAS && entry.data.length <= MAX_ANALYZE && !entry.data.subarray(0, 4000).includes(0)) extras.push({ path, text: entry.data.toString('utf8') });
          continue;
        }
        if (!analyzable(path)) continue;
        if (entry.data.length > MAX_ANALYZE || input.length >= MAX_FILES || entry.data.subarray(0, 4000).includes(0)) { skipped++; continue; }
        input.push({ path, text: entry.data.toString('utf8') });
      }
      await new Promise((r) => setImmediate(r));
      const graph = await analyzeFilesGently(input, skipped, extras);
      // Hat der Leser seine Zeitgrenze erreicht, fehlen in diesen Dateien Methoden und Kommentare – das soll niemand erraten müssen
      if (graph.rough) console.warn('[codemap]', repo.full_name, br || repo.default_branch, `${graph.rough} of ${input.length} files read with search patterns only (parser time limit)`);
      if (br) {
        run(`UPDATE github_codemap_branches SET sha = ?, graph = ?, tree = ?, status = 'ready', error = NULL, at = ? WHERE ${where}`, sha, graphJson(graph), JSON.stringify(tree), Date.now(), ...whose);
        // Nur die zuletzt angesehenen Branches behalten – je Repo und über alle Repos des Teams
        run(
          `DELETE FROM github_codemap_branches WHERE team_id = ? AND repo_id = ? AND status != 'building' AND branch NOT IN
             (SELECT branch FROM github_codemap_branches WHERE team_id = ? AND repo_id = ? ORDER BY used_at DESC, at DESC LIMIT ${KEEP_BRANCHES})`,
          teamId, repo.repo_id, teamId, repo.repo_id,
        );
        run(
          `DELETE FROM github_codemap_branches WHERE team_id = ? AND status != 'building' AND rowid NOT IN
             (SELECT rowid FROM github_codemap_branches WHERE team_id = ? ORDER BY used_at DESC, at DESC LIMIT ${KEEP_BRANCHES_TEAM})`,
          teamId, teamId,
        );
      } else {
        // Dazu die kleine Zusammenfassung für die Übersicht „Alle Repos“ (summaryOf) – so muss dort kein großer Graph geparst werden
        run(`UPDATE github_codemap SET sha = ?, graph = ?, summary = ?, status = 'ready', error = NULL, at = ? WHERE ${where}`, sha, graphJson(graph), JSON.stringify(summarize(graph)), Date.now(), ...whose);
      }
    } catch (err) {
      const message = (err as Error)?.message === GRAPH_TOO_BIG ? storedError('tooBig')
        : err instanceof GitHubError
        ? (br && err.status === 404 ? storedError('branchGone', { branch: br }) : err.message)
        : /maxOutputLength|Cannot create a Buffer/.test(String((err as Error).message)) ? storedError('repoTooBig') : storedError('failed');
      console.error('[codemap]', repo.full_name, br || repo.default_branch, (err as Error).message);
      run(`UPDATE ${table} SET status = 'error', error = ?, at = ? WHERE ${where}`, message, Date.now(), ...whose);
    } finally {
      release();
      building.delete(key);
      notifyTeam(teamId, 'code');
    }
  })();
  building.set(key, job);
  return job;
}

/** Nach einem Push nur neu bauen, wenn die Karte in den letzten 14 Tagen jemand angesehen hat. Sonst baut das nächste Ansehen. */
export function pushBuildWanted(teamId: string, repoId: number): boolean {
  const row = get<{ used_at: number | null; at: number }>('SELECT used_at, at FROM github_codemap WHERE team_id = ? AND repo_id = ?', teamId, repoId);
  return !!row && (row.used_at ?? row.at) > Date.now() - 14 * 86_400_000;
}

/**
 * Hat ein anderes Team genau diesen Stand dieses Repos schon fertig eingelesen? Dann den Graphen übernehmen statt das Archiv
 * neu zu holen. Nur für den Hauptzweig – und nur, weil das Repo in github_repos dieses Teams steht (die eigene Installation hat
 * Zugriff darauf, sonst stünde es dort nicht).
 */
function adoptGraph(teamId: string, repo: RepoRow): boolean {
  if (!repo.head_sha) return false;
  // Version in SQL prüfen, damit kein großer Graph geparst wird (json_extract ist in node:sqlite eingebaut)
  const other = get<{ graph: string; summary: string | null }>(`SELECT graph, summary FROM github_codemap WHERE repo_id = ? AND sha = ? AND status = 'ready'
      AND team_id != ? AND graph IS NOT NULL AND COALESCE(json_extract(graph, '$.v'), 1) >= ? LIMIT 1`,
  repo.repo_id, repo.head_sha, teamId, GRAPH_V);
  if (!other) return false;
  run(`INSERT INTO github_codemap (team_id, repo_id, sha, graph, summary, status, at) VALUES (?, ?, ?, ?, ?, 'ready', ?)
       ON CONFLICT (team_id, repo_id) DO UPDATE SET sha = excluded.sha, graph = excluded.graph, summary = excluded.summary, status = 'ready', error = NULL, at = excluded.at`,
  teamId, repo.repo_id, repo.head_sha, other.graph, other.summary, Date.now());
  return true;
}

// Nach einem Push auf den Hauptzweig: kurz warten (oft kommen mehrere Pushes hintereinander), dann neu einlesen – aber nur
// Karten, die jemand benutzt, und hinter allem, was gerade jemand ansehen will
const pending = new Map<string, NodeJS.Timeout>();
onMainPush((teamId, repoId) => {
  const key = keyOf(teamId, repoId);
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    const repo = repoOf(teamId, repoId);
    if (repo && pushBuildWanted(teamId, repoId)) void buildCodeMap(teamId, repo, '', 1);
  }, 20_000).unref());
});

/**
 * Sorgt dafür, dass es eine aktuelle Landkarte gibt (stößt das Einlesen an, wartet aber nicht darauf). Ein Branch wird
 * eingelesen, sobald jemand hineinschaut, und wieder, wenn er seitdem einen neuen Stand hat.
 */
function ensureCodeMap(teamId: string, repo: RepoRow, br = ''): MapRow | undefined {
  const row = rowOf(teamId, repo.repo_id, br);
  const key = keyOf(teamId, repo.repo_id, br);
  // „building“ ohne laufende Arbeit: der Server wurde währenddessen neu gestartet
  const orphan = row?.status === 'building' && !building.has(key);
  const known = br ? knownBranch(teamId, repo.repo_id, br) : undefined;
  if (br && !known) {
    // Den Branch gibt es nicht (mehr): nichts holen. Eine fertige Karte bleibt sichtbar, eine halbfertige wird zum Fehler.
    if (orphan) run(`UPDATE github_codemap_branches SET status = 'error', error = ?, at = ? WHERE team_id = ? AND repo_id = ? AND branch = ?`, storedError('branchGone', { branch: br }), Date.now(), teamId, repo.repo_id, br);
    return rowOf(teamId, repo.repo_id, br);
  }
  const head = br ? known!.sha : repo.head_sha;
  // Eine Karte aus einer älteren Fassung von Incuzio kennt noch keine Beschreibungen, Methoden und Pakete: neu einlesen
  const oldFormat = !!row?.graph && row.status !== 'building' && (graphOf(row)?.v ?? 1) < GRAPH_V;
  const outdated = !row || oldFormat || (!!head && row.sha !== head && row.status !== 'building');
  const retryOk = !row || row.status !== 'error' || row.at < Date.now() - RETRY_MS;
  // Ein abgebrochenes Einlesen wartet genauso lange wie ein gescheitertes – gemessen am Start dieses Servers, denn wann es
  // abbrach, konnte niemand mehr aufschreiben. Sonst risse ein Einlesen, das den Server abstürzen oder hängen lässt, ihn nach
  // jedem Neustart beim ersten Ansehen gleich wieder mit. „Neu einlesen“ und ein neuer Push warten nicht (sie rufen buildCodeMap selbst).
  // Solange es wartet, meldet codeMapOf den Zustand als Fehler (ORPHAN_NOTE) – „wird eingelesen“ wäre gelogen, und der Knopf wäre gesperrt.
  const orphanOk = orphan && bootAt < Date.now() - RETRY_MS;
  if ((outdated && retryOk && !pending.has(key)) || orphanOk) {
    // Hauptzweig: Hat ein anderes Team genau diesen Stand schon gelesen, gilt dessen Graph – ohne Archiv
    if (!(!br && outdated && retryOk && adoptGraph(teamId, repo))) void buildCodeMap(teamId, repo, br);
  } else if (br && row && (row.used_at ?? 0) < Date.now() - 10 * 60_000) run('UPDATE github_codemap_branches SET used_at = ? WHERE team_id = ? AND repo_id = ? AND branch = ?', Date.now(), teamId, repo.repo_id, br);
  // Hauptzweig: wann zuletzt angesehen (höchstens alle 10 Minuten geschrieben) – danach richtet sich der Neubau nach einem Push
  if (!br && row && (row.used_at ?? 0) < Date.now() - 10 * 60_000) run('UPDATE github_codemap SET used_at = ? WHERE team_id = ? AND repo_id = ?', Date.now(), teamId, repo.repo_id);
  return rowOf(teamId, repo.repo_id, br);
}

/**
 * Prüft vor dem Hineinschauen, ob es den Branch gibt. Kennt Incuzio ihn nicht, fragt es erst GitHub (er kann älter sein
 * als die Verbindung). Gibt es ihn auch dort nicht und liegt keine Karte von früher vor: verständlicher Fehler in `lang`
 * (der Anfrage; ohne Angabe Englisch, etwa für KIs).
 */
export async function checkBranch(teamId: string, repo: RepoRow, branch: unknown, lang?: string | null): Promise<string> {
  const br = branchKey(repo, branch);
  if (!br || knownBranch(teamId, repo.repo_id, br)) return br;
  await syncBranches(teamId, repo, true);
  if (knownBranch(teamId, repo.repo_id, br) || rowOf(teamId, repo.repo_id, br)?.graph) return br;
  const names = branchNames(teamId, repo, 12);
  throw new GitHubError(404, names.length
    ? tr(lang, 'server-content:codemap.errors.branchNotInList', { branch: br, repo: repo.full_name, names: names.join(', ') })
    : tr(lang, 'server-content:codemap.errors.branchNotIn', { branch: br, repo: repo.full_name }));
}

// ───────── Die Karte, wie die App und KIs sie bekommen ─────────

const HEAT_DAYS = 30;
const under = (path: string, ref: string) => path === ref || path.startsWith(`${ref}/`);

/** Ein Element mit mehreren Code-Pfaden zählt nur einmal. */
const uniqueItems = (refs: CodeElementRef[]) => refs.filter((r, i) => refs.findIndex((x) => x.itemId === r.itemId) === i);

/**
 * Die Code-Verweise der Boards für die Karte eines Repos – nach der einen Regel (resolveRefs): Verweise, die in ein anderes
 * Repo des Projekts führen, gehören nicht hierher. Unaufgelöste zählen beim Haupt-Repo (wohin sie schon immer zeigten) – und
 * in einem Branch auch dort, wo es den Pfad gibt. Ohne `inBranch`: im Hauptzweig; mit `inBranch`: in diesem Branch. Ohne repo: alle.
 * `lang`: Sprache der Art-Namen. `ai`: für Antworten an KIs – Verweise in gesperrte Repos fallen weg, die übrigen werden nur in
 * den lesbaren Repos gesucht (aiResolveRefs), damit „ins Leere“ nichts über gesperrte verrät.
 */
function elementRefs(teamId: string, repo?: RepoRow, inBranch?: { files: Set<string>; dirs: Set<string> } | null, lang?: string | null, ai = false): CodeElementRef[] {
  const refs = resolvedTeamRefs(teamId, lang, { ai }).filter((r) => !r.res.hidden);
  if (!repo) return refs.map(({ res, ...r }) => ({ ...r, path: res.path, exists: res.exists !== false }));
  const primary = reposOf(teamId)[0]?.repo_id === repo.repo_id;
  const inB = (p: string) => !!inBranch && (inBranch.files.has(p) || inBranch.dirs.has(p));
  return refs.flatMap(({ res, ...r }) => {
    const mine = res.repo ? res.repo.repo_id === repo.repo_id : primary || (!!inBranch && !res.pinned && inB(res.path));
    return mine ? [{ ...r, path: res.path, exists: inBranch ? inB(res.path) : res.exists !== false }] : [];
  });
}

/**
 * Welches Repo eine Anfrage meint: leer → Haupt-Repo; Zahl → Repo im Projekt mit dieser ID; Text → Kurzname oder Name
 * (findRepo). Kein Treffer: `missing` (kein stilles Zurückfallen auf das erste Repo).
 */
export function repoFor(teamId: string, key: unknown): { repos: RepoRow[]; repo: RepoRow | undefined; missing: boolean } {
  const repos = reposOf(teamId);
  const k = typeof key === 'string' ? key.trim() : key;
  if (k == null || k === '' || k === 0) return { repos, repo: repos[0], missing: false };
  const id = typeof k === 'number' ? k : typeof k === 'string' && /^\d+$/.test(k) ? Number(k) : NaN;
  const repo = Number.isFinite(id) ? repos.find((r) => r.repo_id === id) : (() => { const h = findRepo(repos, k); return h === 'ambiguous' ? undefined : h; })();
  return { repos, repo, missing: !repo };
}

/**
 * Ein Eintrag aus einem Objekt, dessen Schlüssel Namen aus dem Repo sind (Ordner, Dateien) – nur, wenn das Objekt ihn selbst
 * hat. Ein Ordner darf auch „__proto__“, „constructor“ oder „toString“ heißen; ohne die Prüfung käme dafür ein geerbtes
 * Mitglied von Object zurück.
 */
const ownOf = <T>(obj: Record<string, T> | undefined, key: string): T | undefined => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined);

/**
 * Was ein Ordner über sich sagt, in dieser Reihenfolge: Paket-Beschreibung, README, der Kommentar seiner wichtigsten Datei
 * (index, main, gleichnamige Datei, …module, …service – direkt im Ordner, sonst in src/ darunter) und zuletzt die Zeile über
 * ihn in der README darüber.
 */
function describeFolder(graph: CodeGraph, key: string, own: { path: string; doc?: string }[]): { desc: string; from: CodeDescFrom } | null {
  const n = ownOf(graph.dirs, key);
  if (n?.pd) return { desc: n.pd, from: 'package' };
  if (n?.rd) return { desc: n.rd, from: 'readme' };
  const last = key.slice(key.lastIndexOf('/') + 1).toLowerCase();
  const stems = ['index', 'main', 'mod', '__init__', 'lib', last, `${last}.module`, `${last}.service`, `${last}.controller`];
  const rank = (path: string) => {
    const dir = dirOf(path);
    if (dir !== key && dir !== `${key}/src`) return -1; // direkt im Ordner – bei Paketen liegt die Hauptdatei oft in src/ darunter
    const stem = path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z0-9]+$/i, '').toLowerCase();
    const i = stems.indexOf(stem);
    return i < 0 ? -1 : i + (dir === key ? 0 : stems.length); // direkt im Ordner geht vor
  };
  const main = own.filter((f) => f.doc && rank(f.path) >= 0).sort((a, b) => rank(a.path) - rank(b.path))[0];
  if (main?.doc) return { desc: main.doc, from: 'file' };
  if (n?.ld) return { desc: n.ld, from: 'list' };
  return null;
}

/**
 * Die Karte für App und KIs. `lang`: Sprache der Meldungen und Art-Namen (der Anfrage; ohne Angabe Englisch). `o.ai`: für
 * eine KI – Board-Verweise ohne die Repos, die KIs nicht lesen dürfen (elementRefs).
 */
export function codeMapOf(teamId: string, repoId?: number, branch?: unknown, lang?: string | null, o: { ai?: boolean } = {}): CodeMap {
  const { repos, repo } = repoFor(teamId, repoId);
  const br = repo ? branchKey(repo, branch) : '';
  const empty: CodeMap = {
    status: 'none', error: null, at: null, stale: false, repo: repo ? repoOut(repo) : null, repos: repos.map((r) => repoOut(r)), branch: repo ? br || repo.default_branch : null, fileCount: null,
    areas: [], files: [], modules: [], tables: [], routes: [], packages: [], unmapped: [], dead: [], skipped: 0, heatDays: HEAT_DAYS,
  };
  if (!repo) return empty;
  const row = ensureCodeMap(teamId, repo, br);
  const graph = graphOf(row);
  const paths = br ? pathsOf(row) : null;
  const fileCount = br ? (paths?.files.size ?? null) : repoOut(repo).files;
  const elements = elementRefs(teamId, repo, paths, lang, !!o.ai);
  // Solange ein Branch noch nicht gelesen ist, weiß niemand, welche Verweise dort ins Leere zeigen
  const dead = br && !paths ? [] : elements.filter((e) => !e.exists);
  if (!row && br && !knownBranch(teamId, repo.repo_id, br)) return { ...empty, status: 'error', error: tr(lang, 'server-content:codemap.errors.branchGone', { branch: br }) };
  // „building“ in der Zeile, aber niemand liest: abgebrochen, der nächste Versuch wartet noch. Nach außen ist das ein Fehler
  // mit dem Zeitpunkt, zu dem er spätestens geschah – die Zeile selbst bleibt, wie sie ist.
  const waiting = row?.status === 'building' && !building.has(keyOf(teamId, repo.repo_id, br));
  // Wartet das Einlesen auf einen freien Bauplatz? (nur dann gesetzt – sonst bleibt die Antwort, wie sie war)
  const queued = queuedKeys.has(keyOf(teamId, repo.repo_id, br)) ? { queued: true } : {};
  if (!row || !graph) return { ...empty, status: waiting || row?.status === 'error' ? 'error' : 'building', error: waiting ? orphanNote(lang) : decodeText(lang, row?.error), ...(waiting && { at: bootAt }), dead, fileCount, ...queued };

  // Wärme nur aus den Commits dieses Repos (gleichnamige Dateien anderer Repos zählen nicht mit)
  const heat = heatOf(teamId, HEAT_DAYS, { repoId: repo.repo_id, ...(br && { branch: br }) });
  const { moduleOf, areaOf } = layoutOf(graph.files.map((f) => f.path), graph.roots);
  const files: CodeMapFile[] = graph.files.map((f) => ({
    path: f.path, lang: f.lang, lines: f.lines, module: moduleOf.get(f.path) ?? '', imports: f.imports, symbols: f.symbols.length, routes: f.routes.length, heat: heat.get(f.path) ?? 0,
    role: roleOfFile(f), ...(f.doc && { doc: f.doc }),
  }));
  const mods = new Map<string, CodeMapModule & { u: Map<string, number>; b: Map<string, number> }>();
  const mod = (key: string) => {
    let m = mods.get(key);
    if (!m) mods.set(key, (m = { key, area: areaOf.get(key) ?? '', files: 0, lines: 0, heat: 0, uses: [], usedBy: [], elements: [], u: new Map(), b: new Map() }));
    return m;
  };
  for (const f of files) {
    const m = mod(f.module);
    m.files++;
    m.lines += f.lines;
    m.heat += f.heat;
    for (const imp of f.imports) {
      const other = moduleOf.get(imp);
      if (other === undefined || other === f.module) continue;
      m.u.set(other, (m.u.get(other) ?? 0) + 1);
      const o = mod(other);
      o.b.set(f.module, (o.b.get(f.module) ?? 0) + 1);
    }
  }
  // Welche Board-Elemente zeigen in diesen Baustein? (auf den Ordner, einen Ordner darüber oder eine Datei darin)
  const filesByModule = new Map<string, CodeMapFile[]>();
  for (const f of files) filesByModule.set(f.module, [...(filesByModule.get(f.module) ?? []), f]);
  const modules: CodeMapModule[] = [...mods.values()].map(({ u, b, ...m }) => {
    const own = filesByModule.get(m.key) ?? [];
    const hits = elements.filter((e) => e.exists && (m.key && under(m.key, e.path) ? true : own.some((f) => under(f.path, e.path))));
    const out: CodeMapModule = { ...m, uses: [...u].sort((x, y) => y[1] - x[1]), usedBy: [...b].sort((x, y) => y[1] - x[1]), elements: uniqueItems(hits).slice(0, 12) };
    const said = describeFolder(graph, m.key, own);
    if (said) { out.desc = said.desc; out.descFrom = said.from; }
    if (own.length && own.every((f) => f.role === 'test')) out.tests = true;
    return out;
  }).sort((a, b) => a.key.localeCompare(b.key));
  // Bereiche: ein Paket (apps/api) oder ein Ordner ganz oben – mit dem, was Paket-Datei und README über sie sagen
  // Einmal nach Bereich gruppiert (nicht je Bereich alle Dateien durchsehen): die Dateien aller Bausteine, die zum Bereich gehören
  const filesByArea = new Map<string, CodeMapFile[]>();
  for (const f of files) {
    const a = areaOf.get(f.module) ?? '';
    const l = filesByArea.get(a);
    if (l) l.push(f);
    else filesByArea.set(a, [f]);
  }
  const areas: CodeMapArea[] = [...new Set(modules.map((m) => m.area))].sort().map((key) => {
    const pkg = ownOf(graph.dirs, key)?.pkg;
    // Alle Dateien des Bereichs, nicht nur die des gleichnamigen Bausteins: Die Hauptdatei eines Pakets liegt meist in src/.
    // Was zu einem eigenen Bereich darunter gehört (ein Paket in <Bereich>/src), beschreibt nur diesen.
    const said = describeFolder(graph, key, key === '' ? [] : (filesByArea.get(key) ?? []));
    return {
      key, name: key.slice(key.lastIndexOf('/') + 1) || tr(lang, 'server-content:codemap.root'), group: graph.roots?.includes(key) ? dirOf(key) : '',
      ...(pkg && key && { pkg }), ...(said && key && { desc: said.desc, descFrom: said.from }),
    };
  });
  // Ordner zwischen Bereich und Baustein, in denen selbst keine Datei liegt (z. B. src/modules): Auch sie können etwas über sich sagen
  const moduleKeys = new Set(modules.map((m) => m.key));
  // Gesammelt in einer Map, erst am Ende ein Objekt: So ist jeder Ordnername ein gewöhnlicher eigener Schlüssel, auch „__proto__“
  const folders = new Map<string, { desc: string; descFrom: CodeDescFrom }>();
  for (const m of modules) {
    const up = dirOf(m.key);
    if (!up || up === m.area || !under(up, m.area) || moduleKeys.has(up) || folders.has(up)) continue;
    const said = describeFolder(graph, up, []);
    if (said) folders.set(up, { desc: said.desc, descFrom: said.from });
  }
  const about = dirDesc(graph, '');
  const packages = new Map<string, number>();
  for (const f of graph.files) for (const p of f.packages) packages.set(p, (packages.get(p) ?? 0) + 1);
  // Höchstens 1500 Schnittstellen – beim Sammeln aufhören, statt erst alle zu bauen und dann abzuschneiden
  const routes: CodeMap['routes'] = [];
  collect: for (const f of graph.files) for (const r of f.routes) {
    if (routes.length >= 1500) break collect;
    routes.push({ ...r, file: f.path });
  }
  const head = br ? (knownBranch(teamId, repo.repo_id, br)?.sha ?? null) : repo.head_sha;
  return {
    status: waiting ? 'error' : row.status === 'building' ? 'building' : row.status === 'error' ? 'error' : 'ready', error: waiting ? orphanNote(lang) : decodeText(lang, row.error), at: waiting ? bootAt : row.at,
    stale: !!head && row.sha !== head, repo: repoOut(repo), repos: repos.map((r) => repoOut(r)), branch: br || repo.default_branch, fileCount,
    ...(about && { about: { desc: about.desc, descFrom: about.from } }),
    areas, ...(folders.size > 0 && { folders: Object.fromEntries(folders) }), files, modules, tables: graph.tables,
    routes,
    packages: [...packages].sort((a, b) => b[1] - a[1]).slice(0, 40),
    unmapped: modules.filter((m) => !m.elements.length && m.files > 0 && !m.tests).map((m) => m.key),
    dead, skipped: graph.skipped, heatDays: HEAT_DAYS, ...queued,
  };
}

// ───────── Zusammenfassung je Repo und Zustand (für die Übersicht „Alle Repos“, code-overview.ts) ─────────

/** Was die Übersicht über ein Repo braucht – klein genug, um sie neben dem Graphen zu speichern (Spalte summary). */
export interface RepoSummary {
  v: 1;
  files: number;
  lines: number;
  /** höchstens 5, häufigste zuerst */
  langs: [lang: string, files: number][];
  /** höchstens 8 (die mit den meisten Dateien), nach Pfad sortiert – wie codeMapOf sie bildet, ohne den Bereich ganz oben */
  areas: { key: string; name: string; desc?: string }[];
  about?: { desc: string; descFrom: CodeDescFrom };
  /** eigene Paketnamen: das Repo selbst und jedes Paket darin */
  pkgNames: string[];
  /** genutzte externe Pakete (höchstens 300, meistgenutzte zuerst) */
  packages: string[];
  /** Tabellennamen (höchstens 300) */
  tables: string[];
  /** Schnittstellen (höchstens 1500) */
  routes: [method: string, path: string, file: string, line: number][];
}

/** Die Zusammenfassung eines Graphen (beim Einlesen des Hauptzweigs gespeichert). */
export function summarize(graph: CodeGraph): RepoSummary {
  const langs = new Map<string, number>();
  const packages = new Map<string, number>();
  let lines = 0;
  for (const f of graph.files) {
    langs.set(f.lang, (langs.get(f.lang) ?? 0) + 1);
    lines += f.lines;
    for (const p of f.packages) packages.set(p, (packages.get(p) ?? 0) + 1);
  }
  const { moduleOf, areaOf } = layoutOf(graph.files.map((f) => f.path), graph.roots);
  const byArea = new Map<string, GraphFile[]>();
  for (const f of graph.files) {
    const a = areaOf.get(moduleOf.get(f.path) ?? '') ?? '';
    const l = byArea.get(a);
    if (l) l.push(f);
    else byArea.set(a, [f]);
  }
  const areas = [...byArea].filter(([key]) => key).sort((a, b) => b[1].length - a[1].length).slice(0, 8).map(([key, own]) => {
    const said = describeFolder(graph, key, own);
    return { key, name: key.slice(key.lastIndexOf('/') + 1), ...(said && { desc: said.desc }) };
  }).sort((a, b) => a.key.localeCompare(b.key));
  const about = dirDesc(graph, '');
  const pkgNames = [...new Set(['', ...(graph.roots ?? [])].map((d) => ownOf(graph.dirs, d)?.pkg).filter((p): p is string => !!p))];
  const routes: RepoSummary['routes'] = [];
  collect: for (const f of graph.files) for (const r of f.routes) {
    if (routes.length >= 1500) break collect;
    routes.push([r.method, r.path, f.path, r.line]);
  }
  return {
    v: 1, files: graph.files.length, lines, langs: [...langs].sort((a, b) => b[1] - a[1]).slice(0, 5),
    areas, ...(about && { about: { desc: about.desc, descFrom: about.from } }), pkgNames,
    packages: [...packages].sort((a, b) => b[1] - a[1]).slice(0, 300).map(([n]) => n),
    tables: [...new Set(graph.tables.map((t) => t.name))].slice(0, 300),
    routes,
  };
}

/**
 * Die Zusammenfassung der Karte eines Repos (Hauptzweig) – null, solange es keine Karte gibt. Fehlt sie (Karte aus der Zeit
 * davor), wird sie aus dem Graphen berechnet und nachgetragen (eine abgeleitete Spalte, nichts anderes ändert sich).
 */
export function summaryOf(teamId: string, repo: RepoRow): RepoSummary | null {
  const row = get<{ summary: string | null; at: number; has: number }>('SELECT summary, at, graph IS NOT NULL AS has FROM github_codemap WHERE team_id = ? AND repo_id = ?', teamId, repo.repo_id);
  if (!row?.has) return null;
  const key = keyOf(teamId, repo.repo_id);
  const hit = summaryMemo.get(key);
  if (hit && hit.at === row.at) return hit.summary;
  let summary: RepoSummary | null = null;
  try {
    summary = row.summary ? JSON.parse(row.summary) as RepoSummary : null;
  } catch { /* neu berechnen */ }
  if (summary?.v !== 1) {
    const graph = graphOf(rowOf(teamId, repo.repo_id));
    if (!graph) return null;
    summary = summarize(graph);
    run('UPDATE github_codemap SET summary = ? WHERE team_id = ? AND repo_id = ? AND at = ?', JSON.stringify(summary), teamId, repo.repo_id, row.at);
  }
  summaryMemo.set(key, { at: row.at, summary: summary! });
  if (summaryMemo.size > 60) summaryMemo.delete(summaryMemo.keys().next().value!);
  return summary;
}

/**
 * Zustand der Karte eines Repos (Hauptzweig) für die Übersicht – stößt das Einlesen an wie das Ansehen, wartet aber nicht.
 * Dieselben Regeln wie codeMapOf: abgebrochen und wartend gilt als Fehler, ohne Zeile wird gerade gelesen.
 */
export function mapStateOf(teamId: string, repo: RepoRow): { status: CodeMap['status']; at: number | null; stale: boolean; queued: boolean } {
  const key = keyOf(teamId, repo.repo_id);
  const row = ensureCodeMap(teamId, repo);
  const waiting = row?.status === 'building' && !building.has(key);
  const status: CodeMap['status'] = waiting || row?.status === 'error' ? 'error' : !row?.graph || row.status === 'building' ? 'building' : 'ready';
  return { status, at: waiting ? bootAt : row?.at ?? null, stale: !!row && !!repo.head_sha && row.sha !== repo.head_sha, queued: queuedKeys.has(key) };
}

/** Was die Karte über eine Datei weiß. `lang`: Sprache der Art-Namen; `o.ai`: für eine KI (ohne gesperrte Repos, wie codeMapOf). */
export function codeFileInfo(teamId: string, path: string, repoId?: number, branch?: unknown, lang?: string | null, o: { ai?: boolean } = {}): CodeFileInfo | null {
  const { repos, repo } = repoFor(teamId, repoId);
  const br = repo ? branchKey(repo, branch) : '';
  const row = repo ? rowOf(teamId, repo.repo_id, br) : undefined;
  const graph = graphOf(row);
  const f = graph?.files.find((x) => x.path === path);
  if (!repo || !graph || !f) return null;
  const { moduleOf } = layoutOf(graph.files.map((x) => x.path), graph.roots);
  // Entscheidungen: nur Code-Verweise, die in dieses Repo führen (unaufgelöste zählen beim Haupt-Repo)
  const decisions = teamDecisions(teamId);
  const codes = [...new Set(decisions.flatMap((d) => d.related.flatMap((r) => r.code)))];
  const resolved = new Map((o.ai ? aiResolveRefs(teamId, codes) : resolveRefs(teamId, codes)).filter((x) => !x.hidden).map((x) => [x.raw, x]));
  const primary = repos[0]?.repo_id === repo.repo_id;
  const mine = (p: string) => {
    const x = resolved.get(p);
    return !!x && !!x.path && (x.repo ? x.repo.repo_id === repo.repo_id : !x.pinned && primary) && under(f.path, x.path);
  };
  return {
    path: f.path, lang: f.lang, lines: f.lines, module: moduleOf.get(f.path) ?? '', role: roleOfFile(f), ...(f.doc && { doc: f.doc }),
    // Immer aus dem Repo der Karte: Gibt es denselben Pfad in mehreren Repos, zeigte die Auflösung sonst ins Haupt-Repo
    url: `${repoOut(repo).url}/blob/${refPath(br || repo.default_branch)}/${refPath(f.path)}`,
    symbols: f.symbols, routes: f.routes, tables: graph.tables.filter((t) => t.file === f.path),
    imports: f.imports, importedBy: graph.files.filter((x) => x.imports.includes(f.path)).map((x) => x.path), packages: f.packages,
    elements: uniqueItems(elementRefs(teamId, repo, br ? pathsOf(row) : null, lang, !!o.ai).filter((e) => e.exists && under(f.path, e.path))),
    decisions: decisions.filter((d) => d.related.some((r) => r.code.some(mine)))
      .slice(0, 12).map((d) => ({ id: d.id, boardId: d.boardId, name: d.name, state: d.state })),
    heat: heatOf(teamId, HEAT_DAYS, { repoId: repo.repo_id, ...(br && { branch: br }) }).get(f.path) ?? 0,
  };
}

export interface CodeHits {
  files: string[];
  symbols: { name: string; kind: string; file: string; line: number; parent?: string }[];
  routes: { method: string; path: string; file: string; line: number }[];
  tables: { name: string; file: string; line: number }[];
}

/** Sucht in der Landkarte: Dateinamen, Funktionen und Typen, Schnittstellen, Tabellen. Genaue Treffer zuerst. */
export function searchCode(teamId: string, query: string, repoId?: number, limit = 30, branch?: unknown): CodeHits {
  const { repo } = repoFor(teamId, repoId);
  const graph = repo ? graphOf(rowOf(teamId, repo.repo_id, branchKey(repo, branch))) : null;
  const q = query.trim().toLowerCase();
  const out: CodeHits = { files: [], symbols: [], routes: [], tables: [] };
  if (!graph || q.length < 2) return out;
  const rank = (s: string) => { const l = s.toLowerCase(); return l === q ? 0 : l.startsWith(q) ? 1 : 2; };
  const symbols: (CodeHits['symbols'][number] & { r: number })[] = [];
  for (const f of graph.files) {
    if (f.path.toLowerCase().includes(q)) out.files.push(f.path);
    for (const s of f.symbols) {
      // Methoden stehen in den Treffern als „Klasse.methode“ – mit einem Punkt in der Suche wird genau diese Schreibweise verglichen
      const hay = s.parent && q.includes('.') ? `${s.parent}.${s.name}` : s.name;
      // Der bessere der beiden Ränge: Ein Name kann selbst Punkte haben ('user.created'() {}) und soll dann wie bisher nach sich selbst geordnet sein
      if (hay.toLowerCase().includes(q)) symbols.push({ name: s.name, kind: s.kind, file: f.path, line: s.line, ...(s.parent && { parent: s.parent }), r: Math.min(rank(s.name), rank(hay)) });
    }
    for (const r of f.routes) if (r.path.toLowerCase().includes(q)) out.routes.push({ method: r.method, path: r.path, line: r.line, file: f.path });
  }
  out.symbols = symbols.sort((a, b) => a.r - b.r || a.name.length - b.name.length).slice(0, limit).map(({ r: _r, ...s }) => s);
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase();
  out.files = out.files.sort((a, b) => Number(!base(a).includes(q)) - Number(!base(b).includes(q)) || a.length - b.length).slice(0, limit);
  out.routes = out.routes.slice(0, limit);
  out.tables = graph.tables.filter((t) => t.name.toLowerCase().includes(q)).map((t) => ({ name: t.name, file: t.file, line: t.line })).slice(0, limit);
  return out;
}

/** Gibt es schon eine Karte des Hauptzweigs (auch eine ältere, während neu gelesen wird)? Ohne den Graphen zu laden. */
const hasGraph = (teamId: string, repoId: number) => !!get('SELECT 1 AS ok FROM github_codemap WHERE team_id = ? AND repo_id = ? AND graph IS NOT NULL', teamId, repoId);

/** Treffer über alle Repos: jeder mit dem Repo (ID und Kurzname), in dem er liegt */
type InRepo = { repoId: number; alias: string };
export interface CodeHitsAll {
  files: ({ path: string } & InRepo)[];
  symbols: (CodeHits['symbols'][number] & InRepo)[];
  routes: (CodeHits['routes'][number] & InRepo)[];
  tables: (CodeHits['tables'][number] & InRepo)[];
}

/**
 * Sucht in den Karten aller Repos im Projekt, die schon eine haben (Haupt-Repo zuerst, höchstens 8 Repos, je Repo `limit`
 * Treffer je Art). `only`: nur diese Repos (für KIs: die, die sie lesen dürfen).
 */
export function searchAll(teamId: string, query: string, limit = 12, only?: RepoRow[]): CodeHitsAll {
  const out: CodeHitsAll = { files: [], symbols: [], routes: [], tables: [] };
  const allowed = only ? new Set(only.map((r) => r.repo_id)) : null;
  const repos = reposOf(teamId)
    .filter((r) => (!allowed || allowed.has(r.repo_id)) && hasGraph(teamId, r.repo_id))
    .slice(0, 8);
  for (const repo of repos) {
    const hits = searchCode(teamId, query, repo.repo_id, limit);
    const at = { repoId: repo.repo_id, alias: repo.alias };
    out.files.push(...hits.files.map((path) => ({ path, ...at })));
    out.symbols.push(...hits.symbols.map((s) => ({ ...s, ...at })));
    out.routes.push(...hits.routes.map((r) => ({ ...r, ...at })));
    out.tables.push(...hits.tables.map((t) => ({ ...t, ...at })));
  }
  return out;
}

// ───────── In der App ─────────

/** Das Repo einer Anfrage aus der App (`repo` = ID oder Kurzname; ohne: Haupt-Repo) – unbekannt: 404 */
function requestRepo(teamId: string, key: unknown): RepoRow | undefined {
  const { repo, missing } = repoFor(teamId, typeof key === 'string' ? key.slice(0, 120) : key);
  if (missing) fail(404, 'server-errors:github.repoNotConnected');
  return repo;
}

// repo = all: über alle Repos des Projekts (jeder Treffer nennt sein Repo)
api.get('/teams/:teamId/code/search', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  if (req.query.repo === 'all') {
    res.json(searchAll(teamId, str(req.query.q, 80)));
    return;
  }
  const repo = requestRepo(teamId, req.query.repo);
  res.json(searchCode(teamId, str(req.query.q, 80), repo?.repo_id, 12, str(req.query.branch, 250)));
});

// Mit branch = Name: die Landkarte dieses Branches (wird beim ersten Hineinschauen eingelesen)
api.get('/teams/:teamId/code/map', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const repo = requestRepo(teamId, req.query.repo);
  let br = '';
  try {
    if (repo) br = await checkBranch(teamId, repo, str(req.query.branch, 250), req.lang);
  } catch (err) {
    relay(err);
  }
  res.json(codeMapOf(teamId, repo?.repo_id, br, req.lang));
});

api.get('/teams/:teamId/code/file-info', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const repo = requestRepo(teamId, req.query.repo);
  const info = codeFileInfo(teamId, str(req.query.path, 400), repo?.repo_id, str(req.query.branch, 250), req.lang);
  if (!info) fail(404, tr(req.lang, 'server-content:codemap.errors.fileNotOnMap'));
  res.json(info);
});

// Landkarte neu einlesen (Admins) – wartet, bis sie fertig ist
api.post('/teams/:teamId/code/rebuild', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const picked = requestRepo(teamId, req.body?.repo);
  if (!picked) fail(400, tr(req.lang, 'server-content:codemap.errors.noRepo'));
  let br = '';
  try {
    // Erst bei GitHub nachsehen: Ist der Hauptzweig noch derselbe, und wo steht er? Sonst läse „Neu einlesen“ nur den alten Stand noch einmal.
    await refreshRepos(teamId);
    const fresh = repoOf(teamId, picked.repo_id);
    if (!fresh) fail(400, tr(req.lang, 'server-content:codemap.errors.repoNotAllowed'));
    br = branchKey(fresh!, req.body?.branch);
    if (br) {
      // Ein Branch: bei GitHub nach seinem Stand fragen, dann genau den lesen
      await syncBranches(teamId, fresh!, true);
      if (!knownBranch(teamId, fresh!.repo_id, br)) throw new GitHubError(404, tr(req.lang, 'server-content:codemap.errors.branchGone', { branch: br }));
      await buildCodeMap(teamId, fresh!, br);
    } else {
      await treeOf(teamId, fresh!, undefined, true);
      await buildCodeMap(teamId, repoOf(teamId, picked.repo_id)!);
    }
  } catch (err) {
    relay(err);
  }
  res.json(codeMapOf(teamId, picked.repo_id, br, req.lang));
});

/// ───────── Für KIs ─────────
// Was hier entsteht, liest nur eine KI (get_code_map) – deshalb auf Englisch, gleich welche Sprache die Person eingestellt hat.

const list = (xs: string[], max: number) => (xs.length > max ? `${xs.slice(0, max).join(', ')} … (+${xs.length - max})` : xs.join(', '));
const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const roleLabel = (key: string) => {
  const role = CODE_ROLES.find((r) => r.key === key);
  return role ? tr('en', role.label) : key;
};
const descFrom = (from: CodeDescFrom) => tr('en', CODE_DESC_FROM[from]);

/** Die Eingaben von get_code_map als Text (leer = nicht angegeben) */
const textIn = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Die Übersicht „Alle Repos“ für KIs (aiOverviewText). code-overview.ts trägt sie hier ein, sobald es geladen ist – es
 * braucht dieses Modul, deshalb nicht umgekehrt importiert. Bewusst `var` ohne Startwert: Das Eintragen kann geschehen,
 * während dieses Modul noch lädt.
 */
// eslint-disable-next-line no-var
var overviewHook: ((teamId: string) => { text: string; data: unknown }) | undefined;
export function onAiOverview(fn: (teamId: string) => { text: string; data: unknown }): void {
  overviewHook = fn;
}

/**
 * Vor dem Lesen durch eine KI: die Branches mit GitHub abgleichen (höchstens einmal pro Minute), den gewünschten Branch
 * prüfen und – wenn er zum ersten Mal oder neu eingelesen wird – kurz darauf warten, damit die Antwort gleich die Karte ist.
 * Mit mehreren Repos und ohne `repo`: für Übersicht und Suche die Karten aller Repos anstoßen (ohne zu warten); mit `branch`
 * erst alle Repos abgleichen, damit das Repo nach dem Branch gewählt werden kann.
 */
export async function prepareCodeMap(teamId: string, input: { repo?: unknown; branch?: unknown; path?: unknown; search?: unknown }): Promise<void> {
  const name = textIn(input.repo) || undefined;
  const branch = textIn(input.branch);
  const path = textIn(input.path);
  const { repos } = aiRepos(teamId);
  if (repos.length > 1 && !name) {
    if (!path && !branch) {
      for (const r of repos) ensureCodeMap(teamId, r);
      return;
    }
    if (branch) await syncAllBranches(teamId).catch(() => {});
  }
  const repo = aiTarget(teamId, { repo: name, path, ref: branch || undefined }).repo;
  await syncBranches(teamId, repo).catch(() => {});
  const br = await checkBranch(teamId, repo, input.branch);
  if (!br) return;
  ensureCodeMap(teamId, repo, br);
  const job = building.get(keyOf(teamId, repo.repo_id, br));
  if (job) await Promise.race([job, new Promise((r) => { setTimeout(r, 25_000).unref(); })]);
}

/** Suche über die Karten aller Repos, die KIs lesen dürfen – jeder Treffer mit „alias:“ davor. */
function aiSearchAll(teamId: string, search: string, repos: RepoRow[], hidden: number): { text: string; data: unknown } {
  const hits = searchAll(teamId, search, 12, repos);
  const mapped = new Set([...hits.files, ...hits.symbols, ...hits.routes, ...hits.tables].map((h) => h.repoId));
  const without = repos.filter((r) => !hasGraph(teamId, r.repo_id)).map((r) => r.alias);
  const tail = [
    without.length ? `Not searched (no code map yet, ask again in a minute): ${without.join(', ')}.` : '',
    hidden ? tr('en', 'server-errors:githubCode.hiddenForAi', { count: hidden }) : '',
  ].filter(Boolean);
  const total = hits.files.length + hits.symbols.length + hits.routes.length + hits.tables.length;
  const names = repos.map((r) => r.alias).join(', ');
  if (!total) return { text: [`Nothing found for “${search}” in the code maps of ${names} (searched file names, functions and types, endpoints, tables). The code map does not search file contents.`, ...tail].join('\n'), data: hits };
  const t = [`# Search “${search}” in the code maps of ${plural(repos.length, 'repo', 'repos')} (${names}) · hits in ${[...mapped].length}`];
  if (hits.symbols.length) t.push('', 'Functions and types:', ...hits.symbols.map((s) => `- ${s.parent ? `${s.parent}.` : ''}${s.name} (${s.kind}) – ${s.alias}:${s.file}:${s.line}`));
  if (hits.routes.length) t.push('', 'Endpoints:', ...hits.routes.map((r) => `- ${r.method} ${r.path} – ${r.alias}:${r.file}:${r.line}`));
  if (hits.tables.length) t.push('', 'Tables:', ...hits.tables.map((x) => `- ${x.name} – ${x.alias}:${x.file}:${x.line}`));
  if (hits.files.length) t.push('', 'Files:', ...hits.files.map((f) => `- ${f.alias}:${f.path}`));
  t.push('', 'With path = "alias:file" you get functions and neighbors, with read_code the code from that line.', ...tail);
  return { text: t.join('\n'), data: hits };
}

/**
 * Die Landkarte als Text: ohne Pfad die Übersicht der Bausteine, mit Ordner dessen Dateien, mit Datei ihre Funktionen und
 * Nachbarn. Ohne `branch` der Hauptzweig, mit `branch` der Stand dieses Branches. Mit mehreren Repos (für KIs lesbar) und
 * weder repo noch path, search oder branch: die Übersicht aller Repos; search ohne repo sucht in allen. Sonst gilt das Repo,
 * das aiTarget wählt (genannt, Vorsilbe im Pfad, Branch, Repo mit dem Pfad, Haupt-Repo).
 */
export function aiCodeMap(teamId: string, input: { path?: unknown; search?: unknown; repo?: unknown; branch?: unknown }): { text: string; data: unknown } {
  const name = textIn(input.repo) || undefined;
  const search = textIn(input.search);
  const branch = textIn(input.branch);
  const { repos: readable, hidden } = aiRepos(teamId);
  const multiAi = readable.length > 1;
  if (multiAi && !name && !textIn(input.path) && !search && !branch && overviewHook) return overviewHook(teamId);
  if (multiAi && !name && search && !branch) return aiSearchAll(teamId, search, readable, hidden);
  const target = aiTarget(teamId, { repo: name, path: textIn(input.path), ref: branch || undefined });
  const repo = target.repo;
  const multi = reposOf(teamId).length > 1;
  const path = target.path;
  // Hat aiTarget das Repo selbst gewählt, steht am Ende, welche es noch gibt
  const otherRepos = multiAi && !target.explicit ? readable.filter((r) => r.repo_id !== repo.repo_id) : [];
  const othersLine = otherRepos.length
    ? `Other repos: ${otherRepos.map((r) => `${r.alias}${r.role ? ` (${roleEn(r.role)})` : ''}`).join(', ')} – repo = alias, or path = "${otherRepos[0].alias}:${path || '<folder>'}".`
    : '';
  const done = (out: { text: string; data: unknown }) => (othersLine ? { ...out, text: `${out.text}\n\n${othersLine}` } : out);
  const br = branchKey(repo, input.branch);
  const map = codeMapOf(teamId, repo.repo_id, br, 'en', { ai: true });
  const where = br ? `branch “${br}”` : `main branch “${repo.default_branch}”`;
  const others = branchNames(teamId, repo, 12).filter((n) => n !== br);
  if (map.status === 'building' && !map.files.length) return done({ text: `The code map (${where}${multi ? ` of ${repo.full_name}` : ''}) is being read for the first time. Ask again in a minute.`, data: { status: 'building', branch: map.branch } });
  if (!map.files.length && map.status === 'ready') {
    // Eingelesen, aber nichts gefunden – das ist kein „noch nicht fertig“, sondern ein Ergebnis
    const n = map.fileCount;
    return done({
      text: `The ${where} of ${repo.full_name} contains no code that the code map analyzes${n != null ? ` (${plural(n, 'file', 'files')}, none in an analyzed language)` : ''}. ` +
        (others.length
          ? `Is the code in another branch? With branch = name the code map reads it: ${others.join(', ')}.`
          : 'Incuzio knows no other branches of this repo.'),
      data: { status: 'ready', files: 0, branch: map.branch, branches: others },
    });
  }
  if (!map.files.length) return done({ text: map.error ?? 'There is no code map for this repo yet.', data: { status: map.status, branch: map.branch } });
  // Wird gerade neu eingelesen oder ist das letzte Einlesen gescheitert, zeigt die Antwort die ältere Karte – das steht am Stand dabei
  const note = map.status === 'error' ? ` (${map.error ? `${map.error.replace(/[.\s]+$/, '')} – ` : ''}this is the older map from before, descriptions may be missing)`
    : map.stale ? ' (the code is newer by now, the map is being updated)'
    : map.status === 'building' ? ' (the map is being read again – descriptions may still be missing; ask again in a minute)'
    : '';
  const when = `${new Date(map.at ?? 0).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  // Nach einem Fehlversuch ist „at“ dessen Zeitpunkt, nicht der Stand der gezeigten Karte – dann heißt die Zeit auch so
  const stamp = `${br ? `Branch ${br} · ` : ''}${map.status === 'error' ? `Reading failed at ${when}` : `As of: ${when}`}${note}`;
  const el = (e: CodeElementRef) => `${e.kind} “${e.name}” [${e.itemId}] in “${e.boardName}”${e.verified ? ' (verified)' : ' (unverified)'}`;

  if (search) {
    const hits = searchCode(teamId, search, repo.repo_id, 30, br);
    const total = hits.files.length + hits.symbols.length + hits.routes.length + hits.tables.length;
    if (!total) return done({ text: `Nothing found for “${search}”${multi ? ` in ${repo.alias}` : ''} (searched file names, functions and types, endpoints, tables). The code map does not search file contents.`, data: hits });
    const t = [`# Search “${search}” in the code map${multi ? ` of ${repo.alias} (${repo.full_name})` : ''} · ${stamp}`];
    if (hits.symbols.length) t.push('', 'Functions and types:', ...hits.symbols.map((s) => `- ${s.parent ? `${s.parent}.` : ''}${s.name} (${s.kind}) – ${s.file}:${s.line}`));
    if (hits.routes.length) t.push('', 'Endpoints:', ...hits.routes.map((r) => `- ${r.method} ${r.path} – ${r.file}:${r.line}`));
    if (hits.tables.length) t.push('', 'Tables:', ...hits.tables.map((x) => `- ${x.name} – ${x.file}:${x.line}`));
    if (hits.files.length) t.push('', 'Files:', ...hits.files.map((p) => `- ${p}`));
    t.push('', 'With path = file you get functions and neighbors, with read_code the code from that line.');
    return done({ text: t.join('\n'), data: hits });
  }

  const file = path ? codeFileInfo(teamId, path, repo.repo_id, br, 'en', { ai: true }) : null;
  if (file) {
    const t = [
      `# ${file.path}`, `${plural(file.lines, 'line', 'lines')} · module ${moduleName(file.module)} · ${roleLabel(file.role)} · ${stamp}`,
      file.doc ? `Says about itself (comment in the code): ${file.doc}` : '',
      file.elements.length ? `Belongs on the board to: ${file.elements.map(el).join('; ')}` : 'Not described on any board.',
      // Der Stand ist eine Kennung der Vorlage („entschieden“) – im englischen Text steht er als „decided“, in den Daten roh
      file.decisions.length ? `Decisions about it: ${file.decisions.map((d) => `“${d.name}”${d.state ? ` (${optionText('en', d.state)})` : ''} [${d.id}]`).join('; ')}` : '',
      file.heat ? `Recently changed: ${plural(file.heat, 'commit', 'commits')} in ${map.heatDays} days.` : '',
      // Eingerückt: die Methoden einer Klasse. Nach dem Strich steht der Kommentar aus dem Code.
      file.symbols.length ? `\nFunctions and types:\n${file.symbols.map((s) => `${s.parent ? '  ' : ''}- ${s.name} (${s.kind}${s.parent ? (s.exported ? '' : ', internal') : s.exported ? ', exported' : ''}) line ${s.line}${s.doc ? ` – ${s.doc}` : ''}`).join('\n')}` : '',
      file.routes.length ? `\nEndpoints:\n${file.routes.map((r) => `- ${r.method} ${r.path} (line ${r.line})${r.name ? ` → ${r.name}` : ''}${r.doc ? ` – ${r.doc}` : ''}`).join('\n')}` : '',
      file.tables.length ? `\nTables: ${file.tables.map((x) => `${x.name} (${x.columns.map((c) => c.name).join(', ')})`).join('; ')}` : '',
      `\nUses: ${file.imports.length ? list(file.imports, 40) : '–'}`,
      `Used by: ${file.importedBy.length ? list(file.importedBy, 40) : '–'}`,
      file.packages.length ? `External packages: ${list(file.packages, 20)}` : '',
    ];
    return done({ text: t.filter(Boolean).join('\n'), data: file });
  }
  const inDir = path ? map.files.filter((f) => under(f.path, path)) : [];
  if (path && !inDir.length) return done({ text: `“${path}” is not on the code map${multi ? ` of ${repo.alias}` : ''}${br ? ` of branch “${br}”` : ''} (no analyzed code under this path). list_code shows all files${br ? ` (with ref = ${br})` : ''}.`, data: { files: [] } });
  if (path) {
    const mods = map.modules.filter((m) => under(m.key, path) || under(path, m.key));
    const t = [`# ${path}/ – ${plural(inDir.length, 'file', 'files')} · ${stamp}`];
    for (const m of mods.filter((x) => x.desc)) t.push(`Module ${moduleName(m.key)} says about itself (${descFrom(m.descFrom!)}): ${m.desc}`);
    for (const m of mods.filter((x) => x.elements.length)) t.push(`Module ${moduleName(m.key)} belongs on the board to: ${m.elements.map(el).join('; ')}`);
    // Nach Rolle sortiert (Schnittstellen, Logik, Daten …); nach dem Strich steht, was die Datei über sich sagt
    const shown = inDir.slice(0, 200);
    for (const role of CODE_ROLES) {
      const part = shown.filter((f) => f.role === role.key);
      if (!part.length) continue;
      t.push('', `## ${tr('en', role.label)} – ${tr('en', role.hint)}`, ...part.map((f) => `- ${f.path} (${plural(f.lines, 'line', 'lines')}, ${f.symbols} functions/types${f.routes ? `, ${plural(f.routes, 'endpoint', 'endpoints')}` : ''}${f.heat ? `, ${plural(f.heat, 'recent commit', 'recent commits')}` : ''}) → uses ${f.imports.length}${f.doc ? ` – ${short(f.doc, 160)}` : ''}`));
    }
    if (inDir.length > 200) t.push(`… and ${inDir.length - 200} more`);
    t.push('', 'With path = file path you get the functions, methods, endpoints and neighbors of a file – with the comments from the code.');
    return done({ text: t.join('\n'), data: { files: inDir.slice(0, 200), modules: mods } });
  }
  const t = [
    `# Code map ${map.repo?.fullName ?? ''}${multi ? ` (${repo.alias}${repo.role ? `, ${roleEn(repo.role)}` : ''})` : ''}${br ? ` – branch ${br}` : ''}`,
    `${plural(map.files.length, 'file', 'files')}, ${plural(map.files.reduce((n, f) => n + f.lines, 0), 'line', 'lines')}, ${plural(map.modules.length, 'suggested module', 'suggested modules')}, ${plural(map.tables.length, 'table', 'tables')}, ${plural(map.routes.length, 'endpoint', 'endpoints')} · ${stamp}`,
  ];
  if (map.about) t.push(`What it is about (${descFrom(map.about.descFrom)}): ${map.about.desc}`);
  if (map.areas.length > 1 || map.areas.some((a) => a.desc)) {
    t.push('', '## Areas (packages and top-level folders)');
    for (const a of map.areas) {
      const n = map.modules.filter((m) => m.area === a.key).length;
      t.push(`- ${moduleName(a.key)}${a.pkg ? ` (package ${a.pkg})` : ''}: ${plural(n, 'module', 'modules')}${a.desc ? ` – ${short(a.desc, 200)}` : ''}`);
    }
  }
  t.push('', '## Modules (folders) – who uses whom');
  for (const m of map.modules) {
    t.push(`- ${moduleName(m.key)}: ${plural(m.files, 'file', 'files')}, ${plural(m.lines, 'line', 'lines')}${m.heat ? `, ${plural(m.heat, 'commit', 'commits')} in ${map.heatDays} days` : ''}`
      + `${m.uses.length ? ` → uses ${list(m.uses.map(([k]) => moduleName(k)), 8)}` : ''}`
      + `${m.elements.length ? ` | Board: ${m.elements.slice(0, 3).map(el).join('; ')}` : m.tests ? ' | tests only' : ' | not on any board'}`
      + `${m.desc ? ` | says about itself: ${short(m.desc, 140)}` : ''}`);
  }
  if (map.tables.length) t.push('', `## Tables\n${list(map.tables.map((x) => `${x.name} (${x.file})`), 60)}`);
  if (map.packages.length) t.push('', `## External packages\n${list(map.packages.map(([n]) => n), 30)}`);
  if (map.unmapped.length) t.push('', `## Check: modules without an item on any board\n${list(map.unmapped.map(moduleName), 40)}`);
  if (map.dead.length) t.push('', `## Check: references that point nowhere\n${map.dead.slice(0, 30).map((d) => `- ${el(d)} points to ${d.path}`).join('\n')}`);
  if (br) t.push('', `This is the state of branch “${br}”, not of the main branch “${repo.default_branch}”. The check above applies to this branch; the “outdated” badges on the boards still follow the main branch. read_code and list_code read it with ref = ${br}.`);
  else if (others.length) t.push('', `Other branches (with branch = name the code map shows their state): ${others.join(', ')}.`);
  // Hat der Leser seine Zeitgrenze erreicht, sind Dateien nur mit Suchmustern gelesen: Was dort fehlt, fehlt nicht unbedingt im Code
  const rough = graphOf(rowOf(teamId, repo.repo_id, br))?.rough ?? 0;
  if (rough) t.push('', `Note: ${rough} of ${plural(map.files.length, 'file', 'files')} were only read roughly (the reader's time limit was reached) – methods, comments and endpoints may be missing there. read_code shows the code itself.`);
  // „Wo es fehlt, steht im Code nichts dazu“ gilt nur für eine fertig und ganz eingelesene Karte – eine ältere kennt die Beschreibungen womöglich noch nicht
  t.push('', `With path = folder or file you go deeper. The modules are suggestions based on folders – combine them sensibly when you draw a map on the board. “Says about itself” is quoted verbatim from the code (comment, README, package description) and is as current as the code${map.status === 'ready' && !rough ? '; where it is missing, the code says nothing about it' : ''}.`);
  return done({ text: t.join('\n'), data: { branch: map.branch, ...(map.about && { about: map.about }), areas: map.areas, modules: map.modules, tables: map.tables.map((x) => ({ name: x.name, file: x.file })), packages: map.packages, unmapped: map.unmapped, dead: map.dead } });
}
