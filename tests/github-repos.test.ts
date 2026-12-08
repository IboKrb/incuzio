// Tests für „Ein Projekt, mehrere Repos“ (server/github.ts, codemap.ts, briefing.ts, news.ts): `npm test`.
// Aufbau wie tests/github.test.ts: GitHub wird nachgestellt (kleiner HTTP-Server), die Datenbank liegt in einem frischen Ordner.
// Die Fälle bauen aufeinander auf (ein Team mit fünf freigegebenen Repos, höchstens vier im Projekt).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-github-repos-test-'));
process.env.GITHUB_MAX_REPOS = '4';
process.env.CODEMAP_BUILD_SLOTS = '1';
process.env.GITHUB_SYNC_REPOS = '2';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

// Ein Archiv, wie GitHub es für einen Zweig liefert: alles in einem Ordner „owner-repo-sha/“, als tar.gz
function archive(root: string, files: Record<string, string>): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, text] of Object.entries(files)) {
    const h = Buffer.alloc(512);
    h.write(`${root}/${name}`, 0, 100, 'utf8');
    h.write(Buffer.byteLength(text).toString(8).padStart(11, '0'), 124, 12, 'utf8');
    h.write('0', 156, 1, 'utf8');
    const body = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512);
    body.write(text, 0, 'utf8');
    blocks.push(h, body);
  }
  return zlib.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

// ── Die Repos des Studios (Inhalt der Dateien nur für die Archive) ──
interface FakeRepo { id: number; names: string[]; files: Record<string, string>; branches: string[] }
const REPOS: FakeRepo[] = [
  {
    id: 601, names: ['studio/web'], branches: ['main', 'qb-12-login', 'qb-13-x'],
    files: {
      'README.md': '# Web\n', 'package.json': '{"name":"@studio/web"}\n', 'src/index.ts': "export const start = () => 1;\n",
      'src/pages/Login.tsx': 'export function Login() { return null; }\n',
      'src/lib/api.ts': "import { x } from '@studio/shared';\nexport const login = (body: unknown) => api.post('/auth/login', body);\n",
    },
  },
  {
    id: 602, names: ['studio/api'], branches: ['main', 'qb-12-login'],
    files: {
      'README.md': '# API\n', 'package.json': '{"name":"@studio/api"}\n', 'src/index.ts': "export const boot = () => 2;\n",
      'server/auth.ts': 'export function check() { return true; }\n',
      'server/routes.ts': "app.post('/auth/login', async (req, res) => { res.json({}); });\n",
      'db/schema.sql': 'CREATE TABLE users (id INTEGER PRIMARY KEY);\n',
    },
  },
  { id: 603, names: ['studio/shared', 'studio/common'], branches: ['main'], files: { 'package.json': '{"name":"@studio/shared"}\n', 'lib/x.ts': 'export const x = 1;\n' } },
  { id: 604, names: ['studio/infra'], branches: ['main'], files: { Dockerfile: 'FROM node\n', 'migrations/001.sql': 'CREATE TABLE users (id INTEGER);\n' } },
  { id: 605, names: ['studio/docs'], branches: ['main'], files: { 'README.md': '# Docs\n' } },
];
const byName = (full: string) => REPOS.find((r) => r.names.includes(full));
const repoJson = (r: FakeRepo, name = r.names[0]) => ({ id: r.id, full_name: name, default_branch: 'main', private: true });

// ── Nachgestelltes GitHub ──
/** Was /installation/repositories für Installation 77 liefert */
let listMode: { id: number; full_name: string; default_branch: string; private: boolean }[] = [];
const treeCalls = new Map<number, number>();
const branchCalls = new Map<number, number>();
const archiveCalls = new Map<number, number>();
let archiveActive = 0;
let archiveMax = 0;
const fake = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const json = (o: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const tokenOf = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(url.pathname);
  if (req.method === 'POST' && tokenOf) {
    const [h, b, s] = String(req.headers.authorization).replace('Bearer ', '').split('.');
    const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s, 'base64url'));
    if (!ok) return json({ message: 'bad jwt' }, 401);
    return json({ token: `inst-token-${tokenOf[1]}`, expires_at: new Date(Date.now() + 3600_000).toISOString() });
  }
  const auth = String(req.headers.authorization ?? '');
  if (!/^Bearer inst-token-(77|78)$/.test(auth)) return json({ message: 'no token' }, 401);
  if (url.pathname === '/installation/repositories') {
    return json({ repositories: auth.endsWith('-78') ? REPOS.map((r) => repoJson(r)) : listMode, repository_selection: 'selected' });
  }
  const m = /^\/repos\/([^/]+\/[^/]+)\/(git\/trees|branches|tarball|commits|contents)(?:\/(.+))?$/.exec(url.pathname);
  const repo = m ? byName(m[1]) : undefined;
  if (!m || !repo) return json({ message: 'Not Found' }, 404);
  if (m[2] === 'contents') {
    // Eine Datei roh (read_code); nur der Hauptzweig, das genügt hier
    const text = repo.files[decodeURIComponent(m[3] ?? '')];
    if (text === undefined) return json({ message: 'Not Found' }, 404);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(text);
    return;
  }
  if (m[2] === 'git/trees') {
    treeCalls.set(repo.id, (treeCalls.get(repo.id) ?? 0) + 1);
    const dirs = new Set<string>();
    for (const p of Object.keys(repo.files)) for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) dirs.add(p.slice(0, i));
    return json({ sha: `head${repo.id}`, truncated: false, tree: [...[...dirs].map((d) => ({ path: d, type: 'tree' })), ...Object.entries(repo.files).map(([p, t]) => ({ path: p, type: 'blob', size: t.length }))] });
  }
  if (m[2] === 'branches') {
    branchCalls.set(repo.id, (branchCalls.get(repo.id) ?? 0) + 1);
    return json(repo.branches.map((name) => ({ name, commit: { sha: name === 'main' ? `head${repo.id}` : `${name}-${repo.id}` } })));
  }
  if (m[2] === 'tarball') {
    if (repo.id === 605) return json({ message: 'docs must never be fetched' }, 500);
    archiveCalls.set(repo.id, (archiveCalls.get(repo.id) ?? 0) + 1);
    archiveActive++;
    archiveMax = Math.max(archiveMax, archiveActive);
    setTimeout(() => {
      archiveActive--;
      res.writeHead(200, { 'Content-Type': 'application/gzip' });
      res.end(archive(`${m[1].replace('/', '-')}-${m[3] ?? 'x'}`, repo.files));
    }, 50);
    return;
  }
  return json({ message: 'Not Found' }, 404);
});
await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
Object.assign(process.env, {
  GITHUB_API_URL: base, GITHUB_WEB_URL: base, GITHUB_APP_ID: '4711', GITHUB_APP_SLUG: 'incuzio-test',
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n'),
  GITHUB_APP_CLIENT_ID: 'cid', GITHUB_APP_CLIENT_SECRET: 'csecret', GITHUB_WEBHOOK_SECRET: 'hook-secret',
});

const { db, all, get, run } = await import('../server/db.ts');
const gh = await import('../server/github.ts');
const cm = await import('../server/codemap.ts');
const co = await import('../server/code-overview.ts');
const { runTool } = await import('../server/ai-tools.ts');
const { buildBriefing } = await import('../server/briefing.ts');

// Die App wie in server/index.ts (REST v1 mit Schlüssel, /api mit Sitzung) – für die Routen ab Fall 23
const { api, finishApi } = await import('../server/routes.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');
finishApi();
const app = express();
app.use(langMiddleware);
app.use('/api/v1', v1);
app.use('/api', api);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
/** Anfrage an die App: mit Sitzung (cookie) oder API-Schlüssel (key) */
async function call(method: string, url: string, o: { cookie?: string; key?: string; body?: unknown } = {}) {
  const res = await fetch(origin + url, {
    method,
    headers: {
      ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(o.cookie ? { Cookie: o.cookie } : {}), ...(o.key ? { Authorization: `Bearer ${o.key}` } : {}),
    },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
  });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
}

test.after(() => {
  server.close();
  fake.close();
  db.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

const T = 'team01';
const now = Date.now();
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Studio', 'inv0001', 1), ('team02', 'Zweites Team', 'inv0002', 1)");
run("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES ('team01', 'user01', 'owner', 1)");
run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team01', 77, 'studio', 'user01', ?), ('team02', 78, 'studio', 'user01', ?)", now, now);

const who = { userId: 'user01', actor: 'Anna', lang: 'en' };
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok(), 'Zeitüberschreitung beim Warten'); };
const keyOf = (fn: () => unknown) => { try { fn(); } catch (err) { return (err as { key?: string }).key; } return undefined; };
const all5 = () => REPOS.map((r) => repoJson(r));

test('1 · Haupt-Repo bleibt eingefroren, wenn ein alphabetisch früheres Repo dazukommt', async () => {
  listMode = [repoJson(REPOS[0])];
  await gh.refreshRepos(T);
  assert.equal(get<{ p: number }>('SELECT primary_repo_id AS p FROM github_installs WHERE team_id = ?', T)!.p, 601);
  listMode = all5();
  await gh.refreshRepos(T);
  assert.equal(get<{ p: number }>('SELECT primary_repo_id AS p FROM github_installs WHERE team_id = ?', T)!.p, 601); // obwohl „api“ vorne läge
  const st = gh.githubStatus(T);
  assert.deepEqual(st.repos.map((r) => r.alias), ['web', 'api', 'infra', 'shared']);
  assert.deepEqual(st.repos.map((r) => r.primary), [true, false, false, false]);
  assert.ok(st.repos.every((r) => r.active && r.aiAccess));
  assert.equal(st.maxRepos, 4);
});

test('2 · Auswahl und Grenze: höchstens vier im Projekt, nicht aktive werden nie gelesen', async () => {
  const st = gh.githubStatus(T);
  assert.deepEqual(st.otherRepos.map((r) => [r.alias, r.active]), [['docs', false]]);
  await gh.ensureTrees(T);
  assert.deepEqual([601, 602, 603, 604].map((id) => treeCalls.get(id)), [1, 1, 1, 1]);
  assert.equal(treeCalls.get(605), undefined);
  // Erstverbindung mit mehr Repos als erlaubt: keins gehört zum Projekt, der Admin wählt
  await gh.refreshRepos('team02');
  const two = gh.githubStatus('team02');
  assert.deepEqual([two.repos.length, two.otherRepos.length], [0, 5]);
  assert.equal(get<{ p: number | null }>("SELECT primary_repo_id AS p FROM github_installs WHERE team_id = 'team02'")!.p, null);
  assert.deepEqual(gh.reposOf('team02'), []);
});

test('3 · Auflösung: eindeutig, Haupt-Repo bei mehreren, Vorsilbe, Hinweis der Code-Karte', () => {
  const one = (ref: string | { ref: string; repo?: string | null }) => gh.codeRefs(T, [ref])[0];
  assert.deepEqual([one('README.md').repo, one('README.md').also, one('README.md').alias, one('README.md').pinned], ['studio/web', ['studio/api'], 'web', false]);
  assert.deepEqual([one('server/auth.ts').repo, one('server/auth.ts').also, one('server/auth.ts').exists], ['studio/api', undefined, true]);
  for (const ref of ['api:src/index.ts', 'studio/api:src/index.ts', 'API:src/index.ts']) {
    const r = one(ref);
    assert.deepEqual([r.repo, r.path, r.pinned, r.raw, r.url], ['studio/api', 'src/index.ts', true, ref, `${base}/studio/api/blob/main/src/index.ts`], ref);
  }
  const unknown = one('nix:src/index.ts');
  assert.deepEqual([unknown.repo, unknown.problem, unknown.prefix, unknown.also, unknown.path], ['studio/web', 'unknownRepo', 'nix', ['studio/api'], 'src/index.ts']);
  assert.equal(one('web:src/pages').url, `${base}/studio/web/tree/main/src/pages`);
  assert.equal(one('api:server/auth.ts:59').url, `${base}/studio/api/blob/main/server/auth.ts`);
  const card = one({ ref: 'src/index.ts', repo: 'studio/api' });
  assert.deepEqual([card.repo, card.pinned], ['studio/api', true]);
  const gone = one({ ref: 'src/index.ts', repo: 'weg/repo' }); // Repo der Code-Karte nicht (mehr) verbunden: still wie ohne Angabe
  assert.deepEqual([gone.repo, gone.pinned, gone.problem], ['studio/web', false, undefined]);
  assert.equal(one('C:/x/web/src/a.ts').problem, undefined); // ein Zeichen ist ein Laufwerk, keine Vorsilbe
  assert.equal(one('infra:./Dockerfile').repo, 'studio/infra');
  // Nicht aktive Repos zählen nicht: README.md gibt es auch in docs
  assert.ok(!(one('README.md').also ?? []).includes('studio/docs'));
});

test('4 · Abgeschnittene und fehlende Dateilisten: „nicht da“ nur, wenn es sicher ist', () => {
  const exists = (ref: string) => gh.codeRefs(T, [ref])[0].exists;
  assert.equal(exists('weg.ts'), false);
  run('UPDATE github_repos SET tree_truncated = 1 WHERE team_id = ? AND repo_id = 603', T);
  assert.equal(exists('api:server/weg.ts'), false); // gezielt in api gesucht – dass shared abgeschnitten ist, ändert daran nichts
  assert.equal(exists('weg.ts'), null);
  assert.equal(exists('shared:weg.ts'), null);
  run('UPDATE github_repos SET tree_truncated = 0 WHERE team_id = ? AND repo_id = 603', T);
  const tree = get<{ tree: string; at: number }>('SELECT tree, tree_at AS at FROM github_repos WHERE team_id = ? AND repo_id = 604', T)!;
  run('UPDATE github_repos SET tree = NULL WHERE team_id = ? AND repo_id = 604', T);
  assert.equal(exists('weg.ts'), null); // infra hat noch keine Liste
  assert.equal(exists('infra:Dockerfile'), null);
  run('UPDATE github_repos SET tree = ?, tree_at = ? WHERE team_id = ? AND repo_id = 604', tree.tree, tree.at, T);
  assert.equal(exists('weg.ts'), false);
});

let pushedAt = 0;
test('5 · Prüfvermerk und Wärmebild zählen nur Commits des eigenen Repos', async () => {
  pushedAt = Date.now() - 1000;
  const before = treeCalls.get(602)!;
  gh.handleEvent(T, 'push', {
    ref: 'refs/heads/main', after: 'head602', repository: { id: 602, default_branch: 'main' }, head_commit: { timestamp: new Date().toISOString() },
    commits: [{ id: 'a1', timestamp: new Date().toISOString(), modified: ['src/index.ts'] }],
  });
  await until(() => treeCalls.get(602) === before + 1);
  assert.equal(gh.codeChanges(T, ['src/index.ts'], pushedAt), null); // gemeint ist web (Haupt-Repo) – geändert wurde api
  assert.deepEqual(gh.codeChanges(T, ['api:src/index.ts'], pushedAt), { commits: 1, files: ['api:src/index.ts'] });
  assert.deepEqual(gh.codeChanges(T, [{ ref: 'src/index.ts', repo: 'studio/api' }], pushedAt)?.commits, 1);
  assert.deepEqual(gh.codeChanges(T, ['server/'], pushedAt), null);
  assert.equal(gh.heatOf(T, 30, { repoId: 601 }).has('src/index.ts'), false);
  assert.equal(gh.heatOf(T, 30, { repoId: 602 }).get('src/index.ts'), 1);
  assert.equal(gh.heatOf(T).get('src/index.ts'), 1); // ohne Repo: alle wie bisher
});

test('6 · Nach einem Push wird nur das gepushte Repo neu gelistet', async () => {
  const before = new Map(treeCalls);
  gh.handleEvent(T, 'push', { ref: 'refs/heads/main', after: 'head602', repository: { id: 602, default_branch: 'main' }, commits: [{ id: 'a2', modified: ['server/auth.ts'] }] });
  await until(() => treeCalls.get(602) === before.get(602)! + 1);
  await new Promise((r) => setTimeout(r, 50));
  for (const id of [601, 603, 604]) assert.equal(treeCalls.get(id), before.get(id), String(id));
  assert.equal(treeCalls.get(605), undefined);
});

test('7 · Entfernen und wieder freigeben: Kurzname und Daten bleiben, unsichtbar solange das Repo fehlt', async () => {
  gh.handleEvent(T, 'create', { ref: 'feature-x', ref_type: 'branch', repository: { id: 602 } });
  assert.ok(gh.branchesOut(T).some((b) => b.repoId === 602 && b.name === 'feature-x'));
  gh.saveRepoSettings(T, 602, { alias: 'backend' }, who);
  assert.equal(gh.repoOf(T, 602)?.alias, 'backend');
  assert.deepEqual(gh.repoOf(T, 602)?.former, ['api']);
  listMode = all5().filter((r) => r.id !== 602);
  await gh.refreshRepos(T);
  assert.equal(all('SELECT 1 FROM github_repos WHERE team_id = ? AND repo_id = 602', T).length, 0);
  // Nichts geht verloren: Branches und Änderungsspur bleiben liegen – sie werden nur nicht mehr gezeigt
  assert.ok(all('SELECT 1 FROM github_branches WHERE team_id = ? AND repo_id = 602', T).length > 0);
  assert.ok(all('SELECT 1 FROM github_file_changes WHERE team_id = ? AND repo_id = 602', T).length > 0);
  assert.equal(get<{ alias: string }>('SELECT alias FROM github_repo_settings WHERE team_id = ? AND repo_id = 602', T)?.alias, 'backend');
  assert.ok(!gh.branchesOut(T).some((b) => b.repoId === 602));
  assert.equal(gh.codeChanges(T, ['server/auth.ts'], pushedAt), null);
  assert.equal(gh.codeRefs(T, ['server/auth.ts'])[0].exists, false);
  assert.deepEqual(gh.githubStatus(T).repos.map((r) => r.alias), ['web', 'infra', 'shared']);
  // Wieder freigegeben: gleicher Kurzname, wieder im Projekt, die alten Daten gelten wieder
  listMode = all5();
  await gh.refreshRepos(T);
  await gh.ensureTrees(T);
  const api = gh.githubStatus(T).repos.find((r) => r.id === 602);
  assert.deepEqual([api?.alias, api?.active], ['backend', true]);
  assert.ok(gh.branchesOut(T).some((b) => b.repoId === 602 && b.name === 'feature-x'));
  assert.deepEqual(gh.codeChanges(T, ['backend:server/auth.ts'], pushedAt), { commits: 1, files: ['backend:server/auth.ts'] });
  assert.equal(gh.githubStatus(T).otherRepos.map((r) => r.alias).join(), 'docs');
});

test('8 · Umbenennung auf GitHub: Kurzname bleibt, der alte Name passt weiter', async () => {
  listMode = all5().map((r) => (r.id === 603 ? { ...r, full_name: 'studio/common' } : r));
  await gh.refreshRepos(T);
  const shared = gh.repoOf(T, 603)!;
  assert.deepEqual([shared.full_name, shared.alias], ['studio/common', 'shared']);
  assert.ok(shared.former.includes('studio/shared'));
  for (const ref of ['shared:lib/x.ts', 'studio/shared:lib/x.ts', 'studio/common:lib/x.ts', 'common:lib/x.ts']) {
    const r = gh.codeRefs(T, [ref])[0];
    assert.deepEqual([r.repo, r.exists, r.url], ['studio/common', true, `${base}/studio/common/blob/main/lib/x.ts`], ref);
  }
});

test('20 · Repo-Einstellungen: Prüfungen, Grenze, Haupt-Repo, Abwählen', async () => {
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 601, { alias: 'Web!' }, who)), 'server-errors:github.aliasInvalid');
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 601, { alias: 'backend' }, who)), 'server-errors:github.aliasTaken');
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 601, { alias: 'api' }, who)), 'server-errors:github.aliasTaken'); // Name hinter „/“ von studio/api
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 605, { active: true }, who)), 'server-errors:github.tooManyRepos');
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 605, { primary: true }, who)), 'server-errors:github.primaryInactive');
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 601, { role: 'koch' }, who)), 'server-errors:github.badRole');
  assert.equal(keyOf(() => gh.saveRepoSettings(T, 999, { role: 'backend' }, who)), 'server-errors:github.repoNotConnected');
  // Kurzname zurück auf „api“: der alte landet bei den früheren Namen, alte Verweise passen weiter
  gh.saveRepoSettings(T, 602, { alias: ' API ', role: 'backend', about: '  REST-Schnittstelle  ' }, who);
  const api = gh.repoOf(T, 602)!;
  assert.deepEqual([api.alias, api.role, api.about], ['api', 'backend', 'REST-Schnittstelle']);
  assert.deepEqual(api.former, ['backend', 'api']);
  assert.equal(gh.codeRefs(T, ['backend:server/auth.ts'])[0].repo, 'studio/api');
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM activity WHERE team_id = ? AND kind = 'github.repoSettings'", T)!.n, 2);
  gh.saveRepoSettings(T, 602, { role: '', about: null }, who);
  assert.deepEqual([gh.repoOf(T, 602)!.role, gh.repoOf(T, 602)!.about], [null, null]);
  // Haupt-Repo wechseln und zurück
  let st = gh.saveRepoSettings(T, 602, { primary: true }, who);
  assert.deepEqual(st.repos.map((r) => r.alias), ['api', 'shared', 'infra', 'web']); // Haupt-Repo, dann nach vollem Namen (shared heißt jetzt studio/common)
  assert.equal(gh.codeRefs(T, ['README.md'])[0].repo, 'studio/api');
  st = gh.saveRepoSettings(T, 601, { primary: true }, who);
  assert.equal(st.repos[0].alias, 'web');
  // KI-Zugriff je Repo
  st = gh.saveRepoSettings(T, 604, { aiAccess: false }, who);
  assert.equal(st.repos.find((r) => r.alias === 'infra')?.aiAccess, false);
  gh.saveRepoSettings(T, 604, { aiAccess: true }, who);
  // Abwählen: shared verschwindet aus Projekt, Karte und Branch-Liste – die Daten bleiben liegen
  run("INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, at) VALUES (?, 603, 'head603', '{\"files\":[],\"tables\":[],\"skipped\":0}', 'ready', ?)", T, now);
  st = gh.saveRepoSettings(T, 603, { active: false }, who);
  assert.ok(st.otherRepos.some((r) => r.alias === 'shared'));
  assert.ok(!st.repos.some((r) => r.alias === 'shared'));
  assert.equal(gh.repoOf(T, 603), undefined);
  assert.equal(gh.anyRepoOf(T, 603)?.alias, 'shared');
  assert.equal(all('SELECT 1 FROM github_codemap WHERE team_id = ? AND repo_id = 603', T).length, 1);
  assert.equal(gh.codeRefs(T, ['lib/x.ts'])[0].exists, false);
  assert.deepEqual(gh.findFiles(T, 'lib/x'), []);
  // Wieder ins Projekt: Dateiliste und Branches werden im Hintergrund frisch geholt
  const trees = treeCalls.get(603)!;
  const branches = branchCalls.get(603) ?? 0;
  gh.saveRepoSettings(T, 603, { active: true }, who);
  assert.equal(gh.githubStatus(T).repos.length, 4);
  assert.equal(gh.codeRefs(T, ['lib/x.ts'])[0].exists, true);
  await until(() => treeCalls.get(603) === trees + 1 && branchCalls.get(603) === branches + 1);
  await new Promise((r) => setTimeout(r, 30));
  // Haupt-Repo abwählen: das nächste Repo im Projekt wird Haupt-Repo; danach zurück
  st = gh.saveRepoSettings(T, 601, { active: false }, who);
  assert.equal(st.repos[0].alias, 'api');
  assert.equal(get<{ p: number }>('SELECT primary_repo_id AS p FROM github_installs WHERE team_id = ?', T)!.p, 602);
  run('UPDATE github_repo_settings SET active = 1 WHERE team_id = ? AND repo_id = 601', T); // ohne Hintergrund-Abgleich zurück
  gh.saveRepoSettings(T, 601, { primary: true }, who);
  assert.deepEqual(gh.githubStatus(T).repos.map((r) => r.alias), ['web', 'api', 'shared', 'infra']);
  // Suche über alle Repos im Projekt (Haupt-Repo zuerst)
  assert.deepEqual(gh.findFiles(T, 'INDEX'), [{ repoId: 601, path: 'src/index.ts' }, { repoId: 602, path: 'src/index.ts' }]);
  assert.deepEqual(gh.findFiles(T, 'x'), []); // zu kurz
  assert.equal(gh.findFiles(T, '.ts', 3).length, 3);
});

// Ab hier (Fälle 9 ff.) wieder mit dem Kurznamen „api“ für studio/api – deshalb steht Fall 20 vor ihnen.
const put = (id: string, type: string, data: Record<string, unknown>) =>
  run('INSERT INTO items (board_id, id, type, x, y, w, h, z, data, updated_at, content_at) VALUES (?, ?, ?, 0, 0, 200, 100, 0, ?, ?, ?)', 'board01', id, type, JSON.stringify(data), now, now);
const mapRow = (repoId: number) => {
  const r = REPOS.find((x) => x.id === repoId)!;
  const graph = cm.analyzeFiles(Object.entries(r.files).map(([p, text]) => ({ path: p, text })));
  run(`INSERT INTO github_codemap (team_id, repo_id, sha, graph, status, at) VALUES (?, ?, ?, ?, 'ready', ?)
       ON CONFLICT (team_id, repo_id) DO UPDATE SET sha = excluded.sha, graph = excluded.graph, status = 'ready', error = NULL, at = excluded.at`,
    T, repoId, gh.repoOf(T, repoId)!.head_sha, JSON.stringify(graph), Date.now());
};

test('9 · Board-Verweise je Repo: jede Karte zeigt nur die Elemente, die in ihr Repo führen', () => {
  run("INSERT INTO boards (id, team_id, name, created_at, updated_at) VALUES ('board01', ?, 'Technik', ?, ?)", T, now, now);
  put('mod1', 'shape', { text: 'Oberfläche', role: 'module', props: { code: 'src/' } });
  put('mod2', 'shape', { text: 'Anmeldung', role: 'module', props: { code: 'api:server/' } });
  mapRow(601);
  mapRow(602);
  const web = cm.codeMapOf(T, 601);
  assert.equal(web.status, 'ready');
  assert.deepEqual(web.modules.find((m) => m.key === 'src')!.elements.map((e) => e.itemId), ['mod1']);
  assert.ok(!web.modules.some((m) => m.elements.some((e) => e.itemId === 'mod2')));
  const api = cm.codeMapOf(T, 602);
  assert.deepEqual(api.modules.find((m) => m.key === 'src')!.elements, []); // src/ gibt es in beiden – gemeint ist das Haupt-Repo
  assert.ok(api.unmapped.includes('src'));
  const server = api.modules.find((m) => m.key === 'server')!;
  assert.deepEqual(server.elements.map((e) => [e.itemId, e.path, e.repo, e.alias]), [['mod2', 'server', 'studio/api', 'api']]);
  assert.deepEqual([web.dead, api.dead], [[], []]);
  // Wärme je Repo: der Push aus Fall 5 hat src/index.ts nur in api geändert
  assert.deepEqual([web.files.find((f) => f.path === 'src/index.ts')!.heat, api.files.find((f) => f.path === 'src/index.ts')!.heat], [0, 1]);
  // Repo außerhalb des Projekts oder unbekannt: leere Antwort, kein Rückfall auf das Haupt-Repo
  assert.deepEqual([cm.codeMapOf(T, 605).repo, cm.codeMapOf(T, 605).status], [null, 'none']);
  assert.equal(cm.codeMapOf(T, 999).repo, null);
  assert.deepEqual(cm.searchCode(T, 'index', 605), { files: [], symbols: [], routes: [], tables: [] });
  assert.deepEqual(cm.searchCode(T, 'index', 602).files, ['src/index.ts']);
  // repoFor: leer → Haupt-Repo, Zahl oder Kurzname → dieses, sonst missing
  assert.equal(cm.repoFor(T, '').repo?.repo_id, 601);
  assert.equal(cm.repoFor(T, '602').repo?.repo_id, 602);
  assert.equal(cm.repoFor(T, 'api').repo?.repo_id, 602);
  assert.deepEqual([cm.repoFor(T, 'nix').missing, cm.repoFor(T, 605).missing], [true, true]);
});

test('10 · Datei-Info: Adresse immer aus dem Repo der Karte, Entscheidungen und Elemente je Repo', async () => {
  put('dec1', 'note', { text: 'JWT statt Sitzung', role: 'decision', props: { state: 'entschieden' } });
  put('dec2', 'note', { text: 'Seiten als Ordner', role: 'decision', props: { state: 'offen' } });
  put('line1', 'line', { from: 'dec1', to: 'mod2' });
  put('line2', 'line', { from: 'dec2', to: 'mod1' });
  const api = cm.codeFileInfo(T, 'src/index.ts', 602)!;
  assert.match(api.url ?? '', /\/studio\/api\/blob\/main\/src\/index\.ts$/);
  assert.deepEqual([api.elements, api.decisions], [[], []]);
  const web = cm.codeFileInfo(T, 'src/index.ts', 601)!;
  assert.match(web.url ?? '', /\/studio\/web\/blob\/main\/src\/index\.ts$/);
  assert.deepEqual([web.elements.map((e) => e.itemId), web.decisions.map((d) => d.id)], [['mod1'], ['dec2']]);
  const auth = cm.codeFileInfo(T, 'server/auth.ts', 602)!;
  assert.deepEqual([auth.elements.map((e) => e.itemId), auth.decisions.map((d) => d.id), auth.heat], [['mod2'], ['dec1'], 1]);
  assert.equal(cm.codeFileInfo(T, 'src/index.ts', 605), null);
  // Entscheidungen nennen ab zwei Repos das Repo einer Code-Karte vor dem Pfad
  const { teamDecisions } = await import('../server/briefing.ts');
  assert.deepEqual(teamDecisions(T).find((d) => d.id === 'dec1')!.related.map((r) => r.code), [['api:server/']]);
});

test('11 · Datei nachschlagen und Projektkarte mit Repo', async () => {
  const { lookupFiles, buildProjectMap } = await import('../server/briefing.ts');
  const { connectionsOf } = await import('../server/ai-tools.ts');
  const files = (r: { data: { files: unknown[] } }) => r.data.files as { path: string; alias?: string; matches: { id: string; repo?: string; alias?: string }[] }[];
  const pre = lookupFiles(T, ['api:server/auth.ts'], connectionsOf);
  assert.deepEqual(files(pre)[0].matches.map((m) => [m.id, m.repo, m.alias]), [['mod2', 'studio/api', 'api']]);
  assert.match(pre.text, /## api:server\/auth\.ts\nInside the building block: Module Anmeldung \[mod2 · Technik\].*\(Code path: api:server\/ · repo api\)\n {2}In the code: exists in api\n/);
  assert.match(pre.text, /Rules and decisions: Decision “JWT statt Sitzung” \[dec1\]/);
  // Absoluter Pfad (so schickt ihn Claude Code): der Ordner „api“ verrät das Repo
  const abs = lookupFiles(T, ['D:/arbeit/api/server/auth.ts'], connectionsOf);
  assert.deepEqual([files(abs)[0].path, files(abs)[0].alias, files(abs)[0].matches.map((m) => m.id)], ['D:/arbeit/api/server/auth.ts', 'api', ['mod2']]);
  assert.match(abs.text, /^## api:server\/auth\.ts\n/);
  // src/ gibt es in web und api: Hinweis zum Festlegen; mit Repo außerhalb der Kandidaten kein Treffer
  const both = lookupFiles(T, ['src/index.ts'], connectionsOf);
  assert.match(both.text, /In the code: exists in web, api – write web:src or api:src to be sure/);
  assert.deepEqual(files(lookupFiles(T, ['src/index.ts'], connectionsOf, { repo: 'api' }))[0].matches.map((m) => m.id), ['mod1']);
  assert.deepEqual(files(lookupFiles(T, ['src/index.ts'], connectionsOf, { repo: 'infra' }))[0].matches, []);
  const unknown = lookupFiles(T, ['src/index.ts'], connectionsOf, { repo: 'nix' });
  assert.match(unknown.text, /^The repo “nix” isn't connected \(repos: web, api, shared, infra\) – looked in all repos\./);
  assert.deepEqual([(unknown.data as { unknownRepo?: string }).unknownRepo, files(unknown)[0].matches.map((m) => m.id)], ['nix', ['mod1']]);

  const map = buildProjectMap(T);
  assert.match(map, /\| Repo \| Path \| Building block \| Kind \| Board \| Verification \|/);
  assert.match(map, /\| web \| `src` \| Oberfläche \| Module \| Technik \|/);
  assert.match(map, /\| api \| `server` \| Anmeldung \| Module \| Technik \|/);
  const one = buildProjectMap(T, { repo: 'api' });
  assert.match(one, /^# Project map: Studio – repo api \(studio\/api\)$/m);
  assert.match(one, /\| Path \| Building block \| Kind \| Board \| Verification \|/);
  assert.doesNotMatch(one, /\| Repo \|/);
  assert.match(one, /## File → building block \(1\)\n\n\| Path .*\n\|---.*\n\| `server` \| Anmeldung /);
  assert.match(one, /Other repos of this project: web, shared, infra\.\n$/);
  assert.equal(keyOf(() => buildProjectMap(T, { repo: 'nix' })), 'server-errors:github.repoNotConnected');
});

test('12 · Neuigkeiten mit Repo; das Briefing nennt (seit Etappe 6) die Repos', async () => {
  const news = await import('../server/news.ts');
  news.teamNews(T, 'user01', 'Anna', pushedAt - 5000); // erster Besuch: ab hier wird gezählt
  run("INSERT INTO github_file_changes (team_id, repo_id, path, sha, at) VALUES (?, 601, 'src/pages/Login.tsx', 'w1', ?), (?, 605, 'README.md', 'd1', ?)", T, Date.now(), T, Date.now());
  const n = news.teamNews(T, 'user01', 'Anna');
  assert.deepEqual(n.code, {
    commits: 4,
    files: ['README.md', 'api:server/auth.ts', 'api:src/index.ts', 'web:src/pages/Login.tsx'], // docs gehört nicht zum Projekt: ohne Kurznamen
    repos: [{ alias: 'web', commits: 1 }, { alias: 'api', commits: 2 }],
  });
  // Bis Etappe 5 stand hier „kein ## Code“; seit Etappe 6 hat das Briefing den Abschnitt (Einzelheiten in Fall 28)
  assert.match(buildBriefing(T).text, /\n## Code \(GitHub\)\n/);
});

test('13 · Aufgabenstatus über zwei Repos: fertig erst, wenn kein Branch der Aufgabe mehr offen ist', async () => {
  const t0 = Date.now();
  for (const [id, num, title] of [['task12', 12, 'Login'], ['task13', 13, 'Suche'], ['task14', 14, 'Profil'], ['task15', 15, 'Passwort'], ['task16', 16, 'Abmelden']] as const) {
    run("INSERT INTO tasks (id, team_id, title, status, num, created_at, updated_at) VALUES (?, ?, ?, 'todo', ?, ?, ?)", id, T, title, num, t0, t0);
  }
  const status = (id: string) => get<{ status: string }>('SELECT status FROM tasks WHERE id = ?', id)!.status;
  const ev = (repoId: number, event: string, p: Record<string, unknown>) => gh.handleEvent(T, event, { repository: { id: repoId }, ...p });
  const create = (repoId: number, ref: string) => ev(repoId, 'create', { ref, ref_type: 'branch' });
  const pr = (repoId: number, number: number, ref: string, end?: 'merged' | 'closed') => ev(repoId, 'pull_request', {
    action: end ? 'closed' : 'opened',
    pull_request: { number, state: end ? 'closed' : 'open', merged: end === 'merged', ...(end === 'merged' && { merged_at: new Date().toISOString() }), title: ref, html_url: `${base}/pr/${number}`, head: { ref, sha: `${ref}-${repoId}` } },
  });
  // #12: Branch in web und api – der erste Merge lässt die Aufgabe in Review und sagt, was noch offen ist
  create(601, 'qb-12-login');
  create(602, 'qb-12-login');
  assert.equal(status('task12'), 'doing');
  pr(601, 21, 'qb-12-login');
  assert.equal(status('task12'), 'review');
  pr(602, 31, 'qb-12-login');
  pr(601, 21, 'qb-12-login', 'merged');
  assert.equal(status('task12'), 'review');
  assert.match(get<{ text: string }>("SELECT text FROM activity WHERE team_id = ? AND kind = 'task.status' ORDER BY id DESC LIMIT 1", T)!.text, /api: qb-12-login/);
  pr(602, 31, 'qb-12-login', 'merged');
  assert.equal(status('task12'), 'done');
  // #13: zwei Branches nur in web – der erste Merge macht fertig (wie mit einem Repo)
  create(601, 'qb-13-x');
  create(601, 'qb-13-y');
  pr(601, 22, 'qb-13-x', 'merged');
  assert.equal(status('task13'), 'done');
  // #14: web gemerged, api-Branch noch ohne Pull Request → Review; api-Branch gelöscht → fertig
  create(601, 'qb-14-profil');
  create(602, 'qb-14-profil');
  pr(601, 23, 'qb-14-profil', 'merged');
  assert.equal(status('task14'), 'review');
  ev(602, 'delete', { ref: 'qb-14-profil', ref_type: 'branch' });
  assert.equal(status('task14'), 'done');
  // #15: web gemerged, der Pull Request in api wird ohne Merge geschlossen → fertig
  create(601, 'qb-15-pw');
  create(602, 'qb-15-pw');
  pr(602, 32, 'qb-15-pw');
  pr(601, 24, 'qb-15-pw', 'merged');
  assert.equal(status('task15'), 'review');
  pr(602, 32, 'qb-15-pw', 'closed');
  assert.equal(status('task15'), 'done');
  // Datei nachschlagen nennt alle offenen Branches einer Aufgabe, je mit Repo
  create(602, 'qb-16-logout');
  create(601, 'qb-16-logout');
  pr(601, 25, 'qb-16-logout');
  run("INSERT INTO task_refs (task_id, board_id, item_id, created_at) VALUES ('task16', 'board01', 'mod2', ?)", t0);
  const { lookupFiles } = await import('../server/briefing.ts');
  const { connectionsOf } = await import('../server/ai-tools.ts');
  const text = lookupFiles(T, ['api:server/auth.ts'], connectionsOf).text;
  assert.match(text, /Open tasks: “Abmelden” \(review · /);
  assert.match(text, /web: branch qb-16-logout · pull request #25 open/);
  assert.match(text, /api: branch qb-16-logout[;)]/);
});

test('14 · Releases: ab zwei Repos mit Repo im Titel; schon eingetragen, wenn ein Eintrag die Adresse nennt', async () => {
  const { insertEvent } = await import('../server/events.ts');
  const rel = (repoId: number, date: string) => gh.handleEvent(T, 'release', {
    action: 'published', repository: { id: repoId }, release: { tag_name: 'v1.0', name: 'v1.0', published_at: `${date}T10:00:00Z`, html_url: `${base}/r/${repoId}/v1.0` },
  });
  const titles = (date: string) => all<{ title: string }>('SELECT title FROM events WHERE team_id = ? AND date = ? ORDER BY title', T, date).map((e) => e.title);
  rel(601, '2026-11-01');
  rel(602, '2026-11-01');
  rel(601, '2026-11-01');
  assert.deepEqual(titles('2026-11-01'), ['Release v1.0 (api)', 'Release v1.0 (web)']);
  // Von Hand (oder aus der Zeit mit einem Repo) eingetragen: für web kein zweites
  insertEvent(T, { title: 'Release v1.0', description: `studio/web · ${base}/r/601/v1.0`, date: '2026-11-02', endDate: null, kind: 'milestone', color: 'green' }, null);
  rel(601, '2026-11-02');
  rel(602, '2026-11-02');
  assert.deepEqual(titles('2026-11-02'), ['Release v1.0', 'Release v1.0 (api)']);
});

test('15 · Branch-Abgleich gedeckelt: je Aufruf höchstens GITHUB_SYNC_REPOS Repos, die am längsten nicht abgeglichenen zuerst', async () => {
  const before = new Map(branchCalls);
  const asked = () => [601, 602, 603, 604, 605].filter((id) => (branchCalls.get(id) ?? 0) > (before.get(id) ?? 0));
  await gh.syncAllBranches(T);
  assert.deepEqual(asked(), [601, 602]); // shared wurde in Fall 20 gerade erst abgeglichen, docs gehört nicht zum Projekt
  assert.ok(gh.branchesOut(T).some((b) => b.repoId === 601 && b.name === 'qb-13-x' && !b.deleted));
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 61_000 }); // eine Minute später
  try {
    for (const [k, v] of branchCalls) before.set(k, v);
    await gh.syncAllBranches(T);
    assert.deepEqual(asked(), [603, 604]);
  } finally {
    mock.timers.reset();
  }
});

// ── Etappe 4: Grenzen ──

test('16 · Bauplätze: mit CODEMAP_BUILD_SLOTS=1 liest nur eine Karte zugleich, die wartende meldet queued', async () => {
  await until(() => archiveActive === 0);
  archiveMax = 0;
  const before = [archiveCalls.get(601) ?? 0, archiveCalls.get(602) ?? 0];
  const web = cm.buildCodeMap(T, gh.repoOf(T, 601)!);
  const api = cm.buildCodeMap(T, gh.repoOf(T, 602)!);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cm.codeMapOf(T, 602).queued, true);
  assert.equal(cm.mapStateOf(T, gh.repoOf(T, 602)!).queued, true);
  assert.equal(cm.codeMapOf(T, 601).queued, undefined); // liest gerade
  await Promise.all([web, api]);
  assert.equal(archiveMax, 1);
  assert.deepEqual([archiveCalls.get(601), archiveCalls.get(602)], [before[0] + 1, before[1] + 1]);
  assert.deepEqual([cm.codeMapOf(T, 601).status, cm.codeMapOf(T, 602).status], ['ready', 'ready']);
  assert.equal(cm.codeMapOf(T, 602).queued, undefined);
});

test('17 · Neubau nach einem Push nur für Karten, die in den letzten 14 Tagen jemand angesehen hat', async () => {
  assert.equal(cm.pushBuildWanted(T, 604), false); // infra hat noch keine Karte
  const before = archiveCalls.get(604) ?? 0;
  cm.codeMapOf(T, 604); // das Ansehen stößt das Einlesen an
  await until(() => cm.codeMapOf(T, 604).status === 'ready');
  assert.equal(archiveCalls.get(604), before + 1);
  assert.equal(cm.pushBuildWanted(T, 604), true);
  const row = get<{ at: number; used_at: number | null }>('SELECT at, used_at FROM github_codemap WHERE team_id = ? AND repo_id = 604', T)!;
  const old = Date.now() - 20 * 86_400_000;
  run('UPDATE github_codemap SET used_at = ?, at = ? WHERE team_id = ? AND repo_id = 604', old, old, T);
  assert.equal(cm.pushBuildWanted(T, 604), false);
  run('UPDATE github_codemap SET used_at = ?, at = ? WHERE team_id = ? AND repo_id = 604', row.used_at, row.at, T);
});

test('18 · graphMemo nach Größe: bei kleiner Grenze bleibt nur die zuletzt gelesene Karte im Speicher', () => {
  process.env.CODEMAP_MEMO_CHARS = '10';
  // Neue Stände der drei Karten (at ändert sich): Jedes Lesen parst neu – erst dabei wird der Speicher begrenzt
  run('UPDATE github_codemap SET at = at + 1 WHERE team_id = ? AND repo_id IN (601, 602, 604)', T);
  try {
    for (const id of [601, 602, 604]) assert.equal(cm.codeMapOf(T, id).status, 'ready');
    assert.deepEqual(cm.graphMemoKeys(), ['team01:604:']);
  } finally {
    delete process.env.CODEMAP_MEMO_CHARS;
  }
  assert.equal(cm.codeMapOf(T, 601).status, 'ready');
  assert.deepEqual(cm.graphMemoKeys(), ['team01:604:', 'team01:601:']);
});

test('19 · Geteilter Graph: ein anderes Team mit demselben Stand übernimmt die Karte ohne Archiv', async () => {
  run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team03', 'Drittes Team', 'inv0003', 1)");
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team03', 78, 'studio', 'user01', ?)", now);
  run("INSERT INTO github_repos (team_id, repo_id, full_name, head_sha) VALUES ('team03', 602, 'studio/api', 'head602')");
  const before = archiveCalls.get(602) ?? 0;
  const map = cm.codeMapOf('team03', 602);
  assert.equal(map.status, 'ready');
  assert.ok(map.files.some((f) => f.path === 'server/auth.ts'));
  assert.equal(archiveCalls.get(602) ?? 0, before);
  // Anderer Stand: normales Einlesen
  run("UPDATE github_repos SET head_sha = 'head602b' WHERE team_id = 'team03' AND repo_id = 602");
  cm.codeMapOf('team03', 602);
  await until(() => (archiveCalls.get(602) ?? 0) === before + 1 && cm.codeMapOf('team03', 602).status === 'ready');
  assert.equal(get<{ sha: string }>("SELECT sha FROM github_codemap WHERE team_id = 'team03' AND repo_id = 602")!.sha, 'head602b');
});

// ── Etappe 5: Übersicht „Alle Repos“ ──

test('21 · normRoute: Adressen in vergleichbarer Form', () => {
  assert.equal(co.normRoute('/api/v1/Users/:id'), '/users/*');
  assert.equal(co.normRoute('/teams/{teamId}/code'), '/teams/*/code');
  assert.equal(co.normRoute('/health'), '/health');
  assert.equal(co.normRoute('/'), '/');
  assert.equal(co.normRoute('/auth/login?next=1'), '/auth/login');
});

test('22 · Übersicht: Pakete, Adressen und Tabellen verbinden die Repos; eine fehlende Zusammenfassung wird nachgetragen', async () => {
  await cm.buildCodeMap(T, gh.repoOf(T, 603)!); // die Karte aus Fall 20 war nur ein Platzhalter
  run('UPDATE github_codemap SET summary = NULL WHERE team_id = ? AND repo_id = 603', T); // wie eine Karte aus der Zeit davor
  const ov = co.codeOverview(T);
  assert.deepEqual(ov.repos.map((r) => [r.repo.alias, r.map.status]), [['web', 'ready'], ['api', 'ready'], ['shared', 'ready'], ['infra', 'ready']]);
  const link = (from: number, to: number, kind: string) => ov.links.find((l) => l.from === from && l.to === to && l.kind === kind)?.names;
  assert.deepEqual(link(601, 603, 'package'), ['@studio/shared']);
  assert.deepEqual(link(601, 602, 'address'), ['POST /auth/login']);
  assert.deepEqual(link(602, 604, 'table'), ['users']);
  assert.deepEqual(ov.ambiguous.find((a) => a.itemId === 'mod1')?.candidates, ['studio/web', 'studio/api']);
  assert.ok(!ov.ambiguous.some((a) => a.itemId === 'mod2')); // api:server/ nennt sein Repo
  assert.equal(ov.hiddenForAi, undefined);
  assert.notEqual(get<{ s: string | null }>('SELECT summary AS s FROM github_codemap WHERE team_id = ? AND repo_id = 603', T)!.s, null);
});

const cookie = 'qb_session=sess-anna-repos';
run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', crypto.createHash('sha256').update('sess-anna-repos').digest('hex'), 'user01', now, now + 3_600_000);

test('23 · Suche über alle Karten, auch über die Route mit repo=all; Übersicht als Route', async () => {
  const hits = cm.searchAll(T, 'index');
  assert.deepEqual(hits.files.map((f) => [f.alias, f.repoId, f.path]), [['web', 601, 'src/index.ts'], ['api', 602, 'src/index.ts']]);
  assert.deepEqual(cm.searchAll(T, 'index', 12, [gh.repoOf(T, 602)!]).files.map((f) => f.alias), ['api']);
  const all = await call('GET', `/api/teams/${T}/code/search?repo=all&q=index`, { cookie });
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.files.map((f: { alias: string }) => f.alias), ['web', 'api']);
  const one = await call('GET', `/api/teams/${T}/code/search?q=index`, { cookie }); // ohne repo: Haupt-Repo wie bisher
  assert.deepEqual(one.body.files, ['src/index.ts']);
  const ov = await call('GET', `/api/teams/${T}/code/overview`, { cookie });
  assert.equal(ov.status, 200);
  assert.deepEqual(ov.body.repos.map((r: { repo: { alias: string } }) => r.repo.alias), ['web', 'api', 'shared', 'infra']);
  assert.equal((await call('GET', `/api/teams/${T}/code/overview`)).status, 401);
});

// ── Etappe 6: KI, REST, MCP ──

test('24 · KI ohne repo: Liste über alle Repos, Lesen im Repo, das den Pfad hat', async () => {
  const list = await gh.aiListCode(T, { search: 'index' });
  const files = (list.data as { files: { repo: string; alias: string; path: string }[] }).files;
  assert.ok(files.some((f) => f.repo === 'studio/web' && f.alias === 'web' && f.path === 'src/index.ts'));
  assert.ok(files.some((f) => f.repo === 'studio/api' && f.alias === 'api' && f.path === 'src/index.ts'));
  assert.match(list.text, /^web:src\/index\.ts {2}\(\d+ B\)$/m);
  const auth = await gh.aiReadCode(T, { path: 'server/auth.ts' });
  assert.equal((auth.data as { repo?: string }).repo, 'studio/api');
  assert.match(auth.text, /export function check/);
  const idx = await gh.aiReadCode(T, { path: 'src/index.ts' });
  assert.equal((idx.data as { repo?: string }).repo, 'studio/web');
  assert.match(idx.text, /also in api/);
  assert.match(idx.text, /export const start/);
  const pinned = await gh.aiReadCode(T, { path: 'api:src/index.ts' });
  assert.deepEqual([(pinned.data as { repo?: string }).repo, (pinned.data as { path: string }).path], ['studio/api', 'src/index.ts']);
  assert.doesNotMatch(pinned.text, /also in/);
});

test('25 · KI-Namen: Kurzname vor dem Namen hinter „/“, mehrdeutige Namen werden abgelehnt', async () => {
  run("INSERT INTO github_repos (team_id, repo_id, full_name, head_sha) VALUES (?, 699, 'fork/web', 'head699')", T);
  run("INSERT INTO github_repo_settings (team_id, repo_id, alias, active, updated_at) VALUES (?, 699, 'fork-web', 1, ?)", T, now);
  try {
    assert.equal((await gh.aiListCode(T, { repo: 'web' })).data.repo, 'studio/web'); // Kurzname eindeutig
    run("UPDATE github_repo_settings SET alias = 'studio-web' WHERE team_id = ? AND repo_id = 601", T);
    await assert.rejects(gh.aiListCode(T, { repo: 'web' }), (err: { key?: string }) => err.key === 'server-errors:githubCode.repoAmbiguous');
    assert.equal(gh.aiTarget(T, { repo: 'fork/web' }).repo.repo_id, 699);
    assert.equal(gh.aiTarget(T, { repo: 'studio/web' }).repo.repo_id, 601);
  } finally {
    run("UPDATE github_repo_settings SET alias = 'web' WHERE team_id = ? AND repo_id = 601", T);
    run('UPDATE github_repo_settings SET active = 0 WHERE team_id = ? AND repo_id = 699', T); // nicht mehr im Projekt
  }
  assert.deepEqual(gh.reposOf(T).map((r) => r.alias), ['web', 'api', 'shared', 'infra']);
});

test('26 · KI-Sperre je Repo: gesperrte Repos nennt keine Antwort, nur ihre Zahl', async () => {
  run('UPDATE github_repo_settings SET ai_access = 0 WHERE team_id = ? AND repo_id = 604', T);
  await assert.rejects(gh.aiListCode(T, { repo: 'infra' }), (err: { key?: string }) => err.key === 'server-errors:githubCode.repoAiOff');
  const list = await gh.aiListCode(T, {});
  assert.doesNotMatch(list.text, /\binfra\b/);
  assert.match(list.text, /1 more repo isn't shared with AIs\.$/);
  const ov = co.codeOverview(T, 'en', { ai: true });
  assert.deepEqual([ov.repos.map((r) => r.repo.alias), ov.hiddenForAi], [['web', 'api', 'shared'], 1]);
  assert.doesNotMatch(cm.aiCodeMap(T, {}).text, /\binfra\b/);
  assert.doesNotMatch(buildBriefing(T).text, /\binfra\b/);
});

test('27 · Branch ohne repo: eindeutig → dieses Repo, in mehreren → Rückfrage', async () => {
  await assert.rejects(cm.prepareCodeMap(T, { branch: 'qb-12-login' }), (err: { key?: string }) => err.key === 'server-errors:githubCode.branchInSeveral');
  await cm.prepareCodeMap(T, { branch: 'qb-13-x' });
  assert.equal(get<{ status: string }>("SELECT status FROM github_codemap_branches WHERE team_id = ? AND repo_id = 601 AND branch = 'qb-13-x'", T)?.status, 'ready');
  assert.match(cm.aiCodeMap(T, { branch: 'qb-13-x' }).text, /^# Code map studio\/web \(web\) – branch qb-13-x/m);
});

test('28 · Werkzeuge und Zugänge: list_repos, update_repo, Briefing, MCP und REST v1', async () => {
  run('UPDATE github_repo_settings SET ai_access = 1 WHERE team_id = ? AND repo_id = 604', T);
  const ctx = () => ({ teamId: T, boardId: '', userId: null, actor: 'Bot (API)', via: 'api' as const, images: { count: 0, bytes: 0 }, lang: 'en' });
  const list = await runTool('list_repos', {}, ctx());
  assert.equal(list.error, undefined, String(list.content));
  assert.match(String(list.content), /^4 repos in this project \(main repo: web\)/);
  assert.equal(list.summary, '4 repos');
  assert.deepEqual((list.data as { repos: { alias: string }[] }).repos.map((r) => r.alias), ['web', 'api', 'shared', 'infra']);
  const brief = buildBriefing(T);
  assert.match(brief.text, /\n## Code \(GitHub\)\nMain repo: web \(studio\/web\)\. /);
  assert.match(brief.text, /^- web = studio\/web$/m);
  // Rolle und Zweck beschreiben
  const upd = await runTool('update_repo', { repo: 'api', role: 'backend', about: 'REST API' }, ctx());
  assert.equal(upd.error, undefined, String(upd.content));
  assert.equal(upd.summary, 'Repo api described');
  assert.deepEqual({ ...get<{ role: string; about: string }>('SELECT role, about FROM github_repo_settings WHERE team_id = ? AND repo_id = 602', T) }, { role: 'backend', about: 'REST API' });
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM activity WHERE team_id = ? AND kind = 'github.repoDescribed'", T)!.n, 1);
  assert.match(buildBriefing(T).text, /^- api = studio\/api · backend · REST API$/m);
  assert.equal((await runTool('update_repo', { repo: 'api', role: 'foo' }, ctx())).error, true);
  assert.equal((await runTool('update_repo', { repo: 'api' }, ctx())).error, true); // weder Rolle noch Beschreibung
  assert.match(String((await runTool('update_repo', { repo: 'nix', role: 'backend' }, ctx())).content), /isn't connected|not connected/i);
  // lookup_file und get_project_map mit repo
  const look = await runTool('lookup_file', { paths: ['src/index.ts'], repo: 'api' }, ctx());
  assert.deepEqual((look.data as { files: { matches: { id: string }[] }[] }).files[0].matches.map((m) => m.id), ['mod1']);
  const pm = await runTool('get_project_map', { repo: 'api' }, ctx());
  assert.match(String(pm.content), /^# Project map: Studio – repo api \(studio\/api\)$/m);
  assert.equal((await runTool('get_project_map', { repo: 'nix' }, ctx())).error, true);
  // MCP: list_repos braucht keinen Bereich, die Code-Landkarte greift nach außen
  const { mcpToolDocs } = await import('../server/mcp.ts');
  const doc = (name: string) => mcpToolDocs().find((t) => t.name === name)!;
  assert.ok(!(doc('incuzio_list_repos').schema.required ?? []).includes('board_id'));
  assert.equal(doc('incuzio_get_code_map').annotations.openWorldHint, true);
  assert.deepEqual([doc('incuzio_update_repo').annotations.readOnlyHint, doc('incuzio_update_repo').annotations.idempotentHint], [false, true]);
  // REST v1 mit einem Schlüssel (ohne Löschrecht)
  run('INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)', 'key001', T, 'Bot', crypto.createHash('sha256').update('qb_test_repos01').digest('hex'), 'qb_test', now);
  const key = 'qb_test_repos01';
  const repos = await call('GET', '/api/v1/code/repos', { key });
  assert.equal(repos.status, 200);
  assert.equal(repos.body.primary, 'web');
  assert.deepEqual(repos.body.repos.map((r: { alias: string }) => r.alias), ['web', 'api', 'shared', 'infra']);
  assert.match(repos.body.text, /^4 repos in this project/);
  const patched = await call('PATCH', '/api/v1/code/repos/api', { key, body: { about: 'REST API and webhooks' } });
  assert.equal(patched.status, 200);
  assert.deepEqual([patched.body.alias, patched.body.role, patched.body.about], ['api', 'backend', 'REST API and webhooks']);
  assert.equal((await call('PATCH', '/api/v1/code/repos/api', { key, body: { role: 'koch' } })).status, 400);
  const map = await call('GET', '/api/v1/project-map?repo=api', { key });
  assert.match(String(map.body), /^# Project map: Studio – repo api \(studio\/api\)$/m);
  const lookup = await call('GET', '/api/v1/lookup?path=src/index.ts&repo=api', { key });
  assert.deepEqual(lookup.body.files[0].matches.map((m: { id: string }) => m.id), ['mod1']);
  // Mit einem Repo bleibt der Text der Werkzeuge wie bisher: team03 hat nur studio/api
  const solo = await runTool('list_code', { search: 'auth' }, { ...ctx(), teamId: 'team03' });
  assert.equal(solo.error, undefined, String(solo.content));
  assert.deepEqual(Object.keys(solo.data as object).sort(), ['files', 'ref', 'repo', 'total']);
});
