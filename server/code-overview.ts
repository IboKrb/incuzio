// Übersicht „Alle Repos“: was in jedem Repo des Projekts steckt und wie die Repos zusammenhängen – ein Repo nutzt das Paket
// eines anderen, beide kennen dieselben Tabellen, beide nennen dieselben Adressen (meist ruft das eine das andere auf).
// Gelesen wird nur die kleine Zusammenfassung je Karte (codemap.ts: summaryOf), nie der ganze Graph. Menschen sehen das auf
// der Seite „Code“ (Route unten), KIs als Text (get_code_map ohne repo, list_repos).
// Dieses Modul braucht github.ts und codemap.ts – nicht umgekehrt. Deshalb steht auch aiListRepos hier und nicht in github.ts;
// codemap.ts bekommt aiOverviewText über onAiOverview.
import { get } from './db.ts';
import { api, auth, param, requireMember } from './routes.ts';
import { aiRepos, branchesOut, installOf, repoOut, reposOf, roleEn } from './github.ts';
import type { RepoRow } from './github.ts';
import { mapStateOf, onAiOverview, summaryOf } from './codemap.ts';
import type { RepoSummary } from './codemap.ts';
import { resolvedTeamRefs } from './briefing.ts';
import { tr } from './i18n.ts';
import type { CodeDescFrom, CodeElementRef, CodeOverview, CodeOverviewRepo, GithubBranch, RepoLink } from '../shared/types.ts';

// ───────── Gleiche Adressen ─────────

/** Ein Platzhalter im Pfad: :id, {id}, <id>, [id], ${id}, * */
const PARAM = /^(:\w+\??|\{[^}]*\}|<[^>]*>|\[[^\]]+\]|\$\{[^}]*\}|\*+)$/;
/** Adressen, die fast jeder Dienst hat – dass zwei Repos sie nennen, verbindet sie nicht */
const GENERIC = new Set(['health', 'healthz', 'ready', 'readyz', 'live', 'livez', 'metrics', 'ping', 'status', 'version', 'favicon.ico', 'robots.txt']);
/** Methoden, die auf jede passen (app.all, router.route, use …) */
const ANY_METHOD = new Set(['ALL', 'ROUTE', 'USE', 'ANY']);

/**
 * Eine Adresse in vergleichbarer Form: klein, ohne Abfrage, Platzhalter als „*“, ohne Vorsatz api/ und v1/ (der Aufrufer
 * schreibt oft die volle Adresse, der Dienst nur den Teil hinter seinem Präfix). `/api/v1/Users/:id` → `/users/*`.
 */
export function normRoute(path: string): string {
  const segs = path.split(/[?#]/)[0].toLowerCase().split('/').filter(Boolean).map((s) => (PARAM.test(s) ? '*' : s));
  while (segs.length > 1 && (segs[0] === 'api' || /^v\d+$/.test(segs[0]))) segs.shift();
  return `/${segs.join('/')}`;
}

/** Taugt die Adresse zum Verbinden? Nicht ohne festes Teil (/, /*) und nicht, wenn das einzige feste Teil allgemein ist (/health). */
function linkable(norm: string): boolean {
  const fixed = norm.split('/').filter((s) => s && s !== '*');
  return fixed.length > 0 && !(fixed.length === 1 && GENERIC.has(fixed[0]));
}

type Spot = { method: string; file: string; line: number };
/** Die Adressen eines Repos: normierter Pfad → wo sie mit welcher Methode stehen */
function addressesOf(s: RepoSummary): Map<string, Spot[]> {
  const out = new Map<string, Spot[]>();
  for (const [method, path, file, line] of s.routes) {
    const norm = normRoute(path);
    if (!linkable(norm)) continue;
    const spot = { method: method.toUpperCase(), file, line };
    const l = out.get(norm);
    if (l) l.push(spot);
    else out.set(norm, [spot]);
  }
  return out;
}

// ───────── Verbindungen ─────────

/** Verbindungen je Team, gemerkt bis sich eine Karte oder die Auswahl der Repos ändert */
const linkMemo = new Map<string, { stamp: string; links: RepoLink[] }>();

function linksOf(teamId: string, repos: RepoRow[], sums: Map<number, RepoSummary>, ai: boolean): RepoLink[] {
  const stamp = repos.map((r) => `${r.repo_id}:${get<{ at: number }>('SELECT at FROM github_codemap WHERE team_id = ? AND repo_id = ?', teamId, r.repo_id)?.at ?? 0}:${sums.has(r.repo_id) ? 1 : 0}`).join(',');
  const key = `${teamId}:${ai ? 'ai' : 'all'}`;
  const hit = linkMemo.get(key);
  if (hit && hit.stamp === stamp) return hit.links;
  const links: RepoLink[] = [];
  const addr = new Map<number, Map<string, Spot[]>>();
  for (const [id, s] of sums) addr.set(id, addressesOf(s));
  for (let i = 0; i < repos.length; i++) {
    const a = repos[i];
    const sa = sums.get(a.repo_id);
    if (!sa) continue;
    for (let j = 0; j < repos.length; j++) {
      if (i === j) continue;
      const b = repos[j];
      const sb = sums.get(b.repo_id);
      if (!sb) continue;
      // Paket: A nutzt ein Paket, das B selbst ist (gerichtet)
      const used = new Set(sa.packages);
      const pkgs = sb.pkgNames.filter((n) => used.has(n));
      if (pkgs.length) links.push({ from: a.repo_id, to: b.repo_id, kind: 'package', count: pkgs.length, names: pkgs.slice(0, 10) });
      if (j < i) continue; // Tabellen und Adressen sind ungerichtet: je Paar einmal (A vor B)
      // Gleiche Adressen (Methoden ALL/ROUTE/USE/ANY passen auf jede)
      const aa = addr.get(a.repo_id)!;
      const ab = addr.get(b.repo_id)!;
      const names: string[] = [];
      const samples: NonNullable<RepoLink['samples']> = [];
      for (const [norm, spotsA] of aa) {
        const spotsB = ab.get(norm);
        if (!spotsB) continue;
        const seen = new Set<string>();
        for (const x of spotsA) {
          for (const y of spotsB) {
            if (x.method !== y.method && !ANY_METHOD.has(x.method) && !ANY_METHOD.has(y.method)) continue;
            const method = ANY_METHOD.has(x.method) ? y.method : x.method;
            const name = `${method} ${norm}`;
            if (seen.has(name)) continue;
            seen.add(name);
            names.push(name);
            if (samples.length < 5) samples.push({ method, path: norm, a: { file: x.file, line: x.line }, b: { file: y.file, line: y.line } });
          }
        }
      }
      if (names.length) links.push({ from: a.repo_id, to: b.repo_id, kind: 'address', count: names.length, names: names.slice(0, 10), samples });
      // Gleiche Tabellen (ohne Groß/Klein)
      const tb = new Set(sb.tables.map((t) => t.toLowerCase()));
      const tables = [...new Set(sa.tables.filter((t) => tb.has(t.toLowerCase())))];
      if (tables.length) links.push({ from: a.repo_id, to: b.repo_id, kind: 'table', count: tables.length, names: tables.slice(0, 10) });
    }
  }
  linkMemo.set(key, { stamp, links });
  if (linkMemo.size > 200) linkMemo.delete(linkMemo.keys().next().value!);
  return links;
}

// ───────── Die Übersicht ─────────

/**
 * Die Übersicht „Alle Repos“. Mit `ai`: nur Repos, die KIs lesen dürfen (gesperrte nur als Zahl in hiddenForAi; wirft wie
 * aiRepos, wenn KIs gar nichts lesen dürfen). Stößt das Einlesen fehlender oder veralteter Karten an, wartet aber nicht.
 */
export function codeOverview(teamId: string, lang?: string | null, o: { ai?: boolean } = {}): CodeOverview {
  let repos: RepoRow[];
  let hidden = 0;
  if (o.ai) ({ repos, hidden } = aiRepos(teamId));
  else repos = reposOf(teamId);
  const inst = installOf(teamId);
  const ids = new Set(repos.map((r) => r.repo_id));
  const sums = new Map<number, RepoSummary>();
  const states = new Map<number, ReturnType<typeof mapStateOf>>();
  for (const r of repos) {
    states.set(r.repo_id, mapStateOf(teamId, r));
    const s = summaryOf(teamId, r);
    if (s) sums.set(r.repo_id, s);
  }
  // Board-Verweise: wie viele Elemente in jedes Repo führen, welche mehrdeutig sind und welche ins Leere zeigen
  // mit Sprache: Karten ohne Art aus der Struktur heißen dann „Code-Karte“ statt „Code card“. Für KIs ohne gesperrte Repos:
  // Verweise hinein fallen weg, alle anderen werden nur in den lesbaren gesucht – „ins Leere“ verrät so nichts über gesperrte.
  const refs = resolvedTeamRefs(teamId, lang, { ai: o.ai });
  const items = new Map<number, Set<string>>();
  const ambiguous: CodeOverview['ambiguous'] = [];
  const dead: CodeElementRef[] = [];
  for (const { res, ...r } of refs) {
    if (res.hidden) continue;
    const ref: CodeElementRef = { ...r, path: res.path, exists: res.exists !== false };
    if (res.repo && ids.has(res.repo.repo_id)) {
      const set = items.get(res.repo.repo_id) ?? new Set<string>();
      set.add(r.itemId);
      items.set(res.repo.repo_id, set);
    }
    if (res.also.length && !res.pinned && res.repo) {
      const candidates = [res.repo, ...res.also].filter((x) => ids.has(x.repo_id)).map((x) => x.full_name);
      if (candidates.length > 1 && ambiguous.length < 50) ambiguous.push({ ...ref, candidates });
    }
    if (res.exists === false && dead.length < 50 && (!res.repo || ids.has(res.repo.repo_id))) dead.push(ref);
  }
  const out: CodeOverviewRepo[] = repos.map((r) => {
    const s = sums.get(r.repo_id);
    // Offene Branches (ohne den Hauptzweig, den GitHub auch meldet) und offene Pull Requests
    const b = get<{ n: number; prs: number | null }>(
      `SELECT COUNT(*) AS n, SUM(CASE WHEN pr_state = 'open' THEN 1 ELSE 0 END) AS prs FROM github_branches
       WHERE team_id = ? AND repo_id = ? AND deleted_at IS NULL AND name != ?`, teamId, r.repo_id, r.default_branch,
    );
    const repo = repoOut(r, inst);
    return {
      repo, map: states.get(r.repo_id)!, files: repo.files, lines: s?.lines ?? 0, langs: s?.langs ?? [], areas: s?.areas ?? [],
      ...(s?.about && { about: s.about }),
      routes: s?.routes.length ?? 0, tables: s?.tables.length ?? 0, elements: items.get(r.repo_id)?.size ?? 0,
      branches: b?.n ?? 0, openPrs: b?.prs ?? 0,
    };
  });
  return { repos: out, links: linksOf(teamId, repos, sums, !!o.ai), ...(o.ai && { hiddenForAi: hidden }), ambiguous, dead };
}

// ───────── Für KIs (englisch, wie get_code_map) ─────────

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** Gekürzt und immer eine Zeile (Beschreibungen dürfen in Texten an KIs keinen eigenen Abschnitt anlegen) */
const short = (text: string, max: number) => {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const when = (at: number) => `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
/** Woher eine Beschreibung aus dem Code stammt – kurz, für „from the code (README): …“ */
const FROM_SHORT: Record<CodeDescFrom, string> = { package: 'package description', readme: 'README', list: 'README above', file: 'code comment' };
/** Was ein Repo über sich sagt: die Beschreibung im Team, sonst die aus dem Code (Paket, README) */
const aboutOf = (r: CodeOverviewRepo) => (r.repo.about ? `“${short(r.repo.about, 200)}”` : r.about ? `from the code (${FROM_SHORT[r.about.descFrom]}): “${short(r.about.desc, 160)}”` : '');
const mapText = (m: CodeOverviewRepo['map']) => {
  if (m.status === 'ready') return `map ready (${m.at ? when(m.at) : '–'}${m.stale ? ', being updated' : ''})`;
  if (m.status === 'building') return m.queued ? 'map waiting to be read' : 'map being read';
  if (m.status === 'error') return 'map failed (tried again later)';
  return 'no map yet';
};
/** „web ↔ api“ bzw. „web → shared“ */
function linkLine(l: RepoLink, alias: Map<number, string>, long: boolean): string {
  const a = alias.get(l.from) ?? String(l.from);
  const b = alias.get(l.to) ?? String(l.to);
  if (l.kind === 'package') return `${a} → ${b}${long ? ':' : ''} package ${l.names.join(', ')}`;
  if (l.kind === 'table') return `${a} ↔ ${b}${long ? ':' : ''} same tables${long ? '' : ':'} ${l.names.join(', ')}${l.count > l.names.length ? ' …' : ''}`;
  const s = l.samples?.[0];
  return long
    ? `${a} ↔ ${b}: same addresses (${l.count}), e.g. ${l.names[0]}${s ? ` (${a} ${s.a.file}:${s.a.line} ↔ ${b} ${s.b.file}:${s.b.line})` : ''} – usually one calls the other`
    : `${a} ↔ ${b} same addresses: ${l.count} (e.g. ${l.names[0]})`;
}

/** get_code_map ohne repo, path und search bei mehreren Repos: die Übersicht als Text. */
export function aiOverviewText(teamId: string): { text: string; data: CodeOverview } {
  const ov = codeOverview(teamId, 'en', { ai: true });
  const alias = new Map(ov.repos.map((r) => [r.repo.id, r.repo.alias]));
  const main = reposOf(teamId)[0];
  const mainShared = !!main && alias.has(main.repo_id);
  // Ein Beispiel für „alias:Ordner“ aus einem anderen Repo als dem Haupt-Repo (ein echter Ordner, wenn die Karte einen kennt)
  const other = ov.repos.find((r) => r.repo.id !== main?.repo_id) ?? ov.repos[0];
  const example = `${other?.repo.alias ?? 'alias'}:${other?.areas[0]?.key ?? 'folder'}`;
  const latest = Math.max(0, ...ov.repos.map((r) => (r.map.status === 'ready' && r.map.at) || 0));
  const t = [
    `# Code map – project with ${plural(ov.repos.length, 'repo', 'repos')}${latest ? ` · As of ${when(latest)}` : ''}`,
    mainShared
      ? `Code paths without a repo refer to the main repo ${main.alias} (${main.full_name}). Write "${example}" to name a repo.`
      : 'Code paths without a repo refer to the main repo, which isn\'t shared with AIs. Write "alias:path" to name a repo.',
    '## Repos',
  ];
  for (const r of ov.repos) {
    const parts = [`${r.repo.alias} = ${r.repo.fullName}`];
    if (r.repo.role) parts.push(roleEn(r.repo.role));
    const about = aboutOf(r);
    if (about) parts.push(about);
    const noCode = r.map.status === 'ready' && r.lines === 0;
    parts.push(r.files == null ? 'file list not read yet'
      : `${plural(r.files, 'file', 'files')}${noCode ? ' (no analyzed code)' : r.lines ? `, ${plural(r.lines, 'line', 'lines')}${r.langs.length ? ` (${r.langs.map(([l, n]) => `${l} ${n}`).join(', ')})` : ''}` : ''}`);
    if (r.areas.length) parts.push(`areas: ${r.areas.map((a) => a.key).join(', ')}`);
    if (r.elements) parts.push(`${plural(r.elements, 'item', 'items')} on the board`);
    if (r.openPrs) parts.push(plural(r.openPrs, 'open pull request', 'open pull requests'));
    parts.push(mapText(r.map));
    t.push(`- ${parts.join(' · ')}`);
  }
  t.push('## How they connect');
  if (ov.links.length) for (const l of ov.links) t.push(`- ${linkLine(l, alias, true)}`);
  else t.push(ov.repos.some((r) => r.map.status !== 'ready') ? '- Nothing found yet – some code maps are still being read.' : '- No shared packages, tables or addresses found.');
  if (ov.ambiguous.length || ov.dead.length) {
    t.push('## Check');
    const el = (e: CodeElementRef) => `${e.kind} “${e.name}” [${e.itemId}] → ${e.path}`;
    const short2 = (full: string) => ov.repos.find((r) => r.repo.fullName === full)?.repo.alias ?? full;
    if (ov.ambiguous.length) {
      t.push(`- ${ov.ambiguous.length === 1 ? '1 reference exists' : `${ov.ambiguous.length} references exist`} in several repos (resolved to the first – the main repo where it has the path): `
        + `${ov.ambiguous.slice(0, 8).map((a) => `${el(a)} (${a.candidates.map(short2).join(', ')})`).join('; ')}${ov.ambiguous.length > 8 ? ' …' : ''}. Write "alias:path" on the board to be sure.`);
    }
    if (ov.dead.length) t.push(`- ${ov.dead.length === 1 ? '1 reference points' : `${ov.dead.length} references point`} nowhere: ${ov.dead.slice(0, 8).map(el).join('; ')}${ov.dead.length > 8 ? ' …' : ''}.`);
  }
  if (ov.hiddenForAi) t.push(tr('en', 'server-errors:githubCode.hiddenForAi', { count: ov.hiddenForAi }));
  t.push(`With repo = alias you get the map of one repo; path = "${example}" goes straight into a folder; search works across all repos.`);
  return { text: t.join('\n'), data: ov };
}

const checksText: Record<NonNullable<GithubBranch['checks']>, string> = { success: 'tests green', failure: 'tests failing', pending: 'tests running' };
/** Eine Zeile je Branch: „qb-12-login · task #12 “Login” (review) · PR #5 open · tests green · 3 ahead / 1 behind“ */
const branchLine = (b: GithubBranch) => [
  b.name,
  b.task ? `task ${b.task.num != null ? `#${b.task.num} ` : ''}“${b.task.title}” (${b.task.status})` : '',
  b.pr ? `PR #${b.pr.number} ${b.pr.state}` : '',
  b.checks ? checksText[b.checks] : '',
  b.ahead != null && b.behind != null ? `${b.ahead} ahead / ${b.behind} behind` : '',
].filter(Boolean).join(' · ');

/**
 * Werkzeug list_repos: die Repos, die KIs lesen dürfen, mit Kurzname, Rolle, Beschreibung, Hauptzweig, Größe, Stand der
 * Karte und wie sie zusammenhängen. Mit `branches` je Repo die offenen Branches (aus der Datenbank, ohne GitHub zu fragen),
 * mit `task` nur die dieser Aufgabennummer.
 */
export function aiListRepos(teamId: string, o: { branches?: boolean; task?: number } = {}): { text: string; data: unknown } {
  const ov = codeOverview(teamId, 'en', { ai: true });
  const alias = new Map(ov.repos.map((r) => [r.repo.id, r.repo.alias]));
  const main = reposOf(teamId)[0];
  const primary = main && alias.has(main.repo_id) ? main.alias : null;
  const branches = o.branches || o.task ? branchesOut(teamId).filter((b) => !b.deleted && (!o.task || b.task?.num === o.task)) : [];
  const other = ov.repos.find((r) => r.repo.alias !== primary) ?? ov.repos[0];
  const example = `${other.repo.alias}:${other.areas[0]?.key ?? 'src'}`;
  const t = [`${plural(ov.repos.length, 'repo', 'repos')} in this project${primary ? ` (main repo: ${primary})` : ''}. Name a repo in paths as "alias:path", e.g. ${example}.`];
  const repos = ov.repos.map((r) => {
    const parts = [`${r.repo.alias} = ${r.repo.fullName}`];
    if (r.repo.role) parts.push(roleEn(r.repo.role));
    parts.push(`main branch ${r.repo.defaultBranch}`);
    if (r.files != null) parts.push(plural(r.files, 'file', 'files'));
    parts.push(`code ${mapText(r.map)}`);
    const about = aboutOf(r);
    if (about) parts.push(about);
    t.push(`- ${parts.join(' · ')}`);
    const own = branches.filter((b) => b.repoId === r.repo.id && b.name !== r.repo.defaultBranch);
    if (o.branches || o.task) {
      for (const b of own.slice(0, 30)) t.push(`  - ${branchLine(b)}`);
      if (own.length > 30) t.push(`  - … ${own.length - 30} more`);
      if (!own.length) t.push(o.task ? `  - no branch for task #${o.task}` : '  - no open branches');
    }
    return {
      alias: r.repo.alias, repo: r.repo.fullName, role: r.repo.role, about: r.repo.about,
      ...(!r.repo.about && r.about && { aboutFromCode: r.about.desc }),
      defaultBranch: r.repo.defaultBranch, private: r.repo.private, files: r.files,
      map: { status: r.map.status, at: r.map.at, stale: r.map.stale },
      ...((o.branches || o.task) && { branches: own.slice(0, 30).map((b) => ({ name: b.name, pr: b.pr, checks: b.checks, task: b.task, ahead: b.ahead, behind: b.behind, url: b.url })) }),
    };
  });
  if (ov.repos.length > 1) {
    t.push(ov.links.length
      ? `Connections: ${ov.links.map((l) => linkLine(l, alias, false)).join(' · ')}`
      : `Connections: none found${ov.repos.some((r) => r.map.status !== 'ready') ? ' yet (code maps are still being read)' : ''}.`);
  }
  if (ov.hiddenForAi) t.push(tr('en', 'server-errors:githubCode.hiddenForAi', { count: ov.hiddenForAi }));
  if (ov.repos.length > 1) t.push('Without repo, list_code, read_code, get_code_map, lookup_file and get_project_map work across repos (or use the repo that has the path); repo = alias picks one.');
  return { text: t.join('\n'), data: { primary, repos, links: ov.links, hidden: ov.hiddenForAi ?? 0 } };
}

// get_code_map ohne repo bei mehreren Repos liefert diese Übersicht (codemap.ts kennt dieses Modul nicht selbst)
onAiOverview(aiOverviewText);

// ───────── In der App ─────────

api.get('/teams/:teamId/code/overview', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json(codeOverview(teamId, req.lang));
});
