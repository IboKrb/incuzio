// Tests für „Repos aus mehreren GitHub-Konten“ (server/github.ts, Etappe 8): `npm test`.
// Aufbau wie tests/github-repos.test.ts: GitHub wird nachgestellt (kleiner HTTP-Server), die Datenbank liegt in einem frischen
// Ordner. Zwei Installationen der App: 77 (Konto „studio“, Schlüssel inst-token) und 88 (Konto „ops“, Schlüssel inst-token-88).
// Das nachgestellte GitHub prüft bei jedem Zugriff auf ein Repo, ob der Schlüssel zum Konto des Repos passt.
// Die Fälle bauen aufeinander auf.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-github-accounts-test-'));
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

// ── Die Repos der beiden Konten ──
interface FakeRepo { id: number; name: string; inst: 77 | 88; files: Record<string, string>; branches: string[] }
const REPOS: FakeRepo[] = [
  { id: 601, name: 'studio/web', inst: 77, branches: ['main', 'qb-3-web'], files: { 'README.md': '# Web\n', 'src/index.ts': 'export const start = () => 1;\n' } },
  { id: 602, name: 'studio/api', inst: 77, branches: ['main'], files: { 'README.md': '# API\n', 'server/auth.ts': 'export function check() { return true; }\n' } },
  { id: 701, name: 'ops/deploy', inst: 88, branches: ['main', 'qb-5-rollout'], files: { 'README.md': '# Deploy\n', 'deploy.sh': 'echo deploy\n', 'src/rollout.ts': 'export function rollout() { return 1; }\n' } },
];
const repoJson = (r: FakeRepo) => ({ id: r.id, full_name: r.name, default_branch: 'main', private: true });
const ACCOUNTS: Record<number, string> = { 77: 'studio', 88: 'ops' };
const TOKENS: Record<string, number> = { 'Bearer inst-token': 77, 'Bearer inst-token-88': 88 };

// ── Nachgestelltes GitHub ──
/** Was /installation/repositories je Installation liefert; fail: Antwort 500 */
const listOf: Record<number, number[]> = { 77: [601, 602], 88: [701] };
const fail: Record<number, boolean> = { 77: false, 88: false };
/** Jeder Zugriff auf ein Repo: „GET /repos/… <Installation des Schlüssels>“ */
const seen: string[] = [];
/** Zugriffe auf ein Repo mit dem Schlüssel des falschen Kontos */
let wrong = 0;
const jwtOk = (header: unknown) => {
  const [h, b, s] = String(header).replace('Bearer ', '').split('.');
  try { return crypto.createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s, 'base64url')); } catch { return false; }
};
const fake = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const json = (o: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const auth = String(req.headers.authorization ?? '');
  // Zugangs-Schlüssel je Installation – nur mit dem Ausweis der App
  const tokenOf = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(url.pathname);
  if (req.method === 'POST' && tokenOf) {
    if (!jwtOk(auth)) return json({ message: 'bad jwt' }, 401);
    const id = Number(tokenOf[1]);
    if (!ACCOUNTS[id]) return json({ message: 'Not Found' }, 404);
    return json({ token: id === 77 ? 'inst-token' : `inst-token-${id}`, expires_at: new Date(Date.now() + 3600_000).toISOString() });
  }
  // Der Ablauf beim Installieren: wer ist die Person, welche Installationen sieht sie, zu welchem Konto gehört eine Installation
  if (req.method === 'POST' && url.pathname === '/login/oauth/access_token') return json({ access_token: 'user-token' });
  if (url.pathname === '/user/installations') return auth === 'Bearer user-token' ? json({ installations: [{ id: 77 }, { id: 88 }] }) : json({ message: 'no' }, 401);
  const instOf = /^\/app\/installations\/(\d+)$/.exec(url.pathname);
  if (instOf) return jwtOk(auth) && ACCOUNTS[Number(instOf[1])] ? json({ id: Number(instOf[1]), account: { login: ACCOUNTS[Number(instOf[1])] } }) : json({ message: 'Not Found' }, 404);

  const inst = TOKENS[auth];
  if (!inst) return json({ message: 'no token' }, 401);
  if (url.pathname === '/installation/repositories') {
    if (fail[inst]) return json({ message: 'boom' }, 500);
    return json({ repositories: listOf[inst].map((id) => repoJson(REPOS.find((r) => r.id === id)!)), repository_selection: 'selected' });
  }
  const m = /^\/repos\/([^/]+\/[^/]+)\/(git\/trees|branches|tarball|commits|contents|compare)(?:\/(.+))?$/.exec(url.pathname);
  const repo = m ? REPOS.find((r) => r.name === m[1]) : undefined;
  if (!m || !repo) return json({ message: 'Not Found' }, 404);
  seen.push(`${req.method} ${url.pathname} ${inst}`);
  if (repo.inst !== inst) { wrong++; return json({ message: 'wrong installation' }, 404); }
  if (m[2] === 'git/trees') {
    const dirs = new Set<string>();
    for (const p of Object.keys(repo.files)) for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) dirs.add(p.slice(0, i));
    return json({ sha: `head${repo.id}`, truncated: false, tree: [...[...dirs].map((d) => ({ path: d, type: 'tree' })), ...Object.entries(repo.files).map(([p, t]) => ({ path: p, type: 'blob', size: t.length }))] });
  }
  if (m[2] === 'contents') {
    const text = repo.files[decodeURIComponent(m[3] ?? '')];
    if (text === undefined) return json({ message: 'Not Found' }, 404);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(text);
    return;
  }
  if (m[2] === 'branches') return json(repo.branches.map((name) => ({ name, commit: { sha: name === 'main' ? `head${repo.id}` : `${name}-${repo.id}` } })));
  if (m[2] === 'commits') return json({ commit: { committer: { date: '2026-12-01T09:00:00Z' } } });
  if (m[2] === 'compare') return json({ ahead_by: 2, behind_by: 0, files: [{ filename: Object.keys(repo.files).at(-1) }, { filename: '.env' }] });
  if (m[2] === 'tarball') {
    res.writeHead(200, { 'Content-Type': 'application/gzip' });
    res.end(archive(`${repo.name.replace('/', '-')}-${m[3] ?? 'x'}`, repo.files));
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

// Die App wie in server/index.ts: /api mit Sitzung, /github für Webhook und Rücksprung
const { api, finishApi } = await import('../server/routes.ts');
const { langMiddleware } = await import('../server/i18n.ts');
finishApi();
const app = express();
app.use(langMiddleware);
app.use('/api', api);
app.use('/github', gh.github);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test.after(() => {
  server.close();
  fake.close();
  db.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

const T = 'team01';
const now = Date.now();
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', 1), ('user02', 'ben', 'Ben', 'x', '#fff', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Studio', 'inv0001', 1), ('team02', 'Anderes Team', 'inv0002', 1)");
run("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES ('team01', 'user01', 'owner', 1), ('team01', 'user02', 'member', 1)");
const session = (token: string, userId: string) => {
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', crypto.createHash('sha256').update(token).digest('hex'), userId, now, now + 3_600_000);
  return `qb_session=${token}`;
};
const anna = session('sess-anna-accounts', 'user01');
const ben = session('sess-ben-accounts', 'user02');

/** Anfrage an die App mit Sitzung */
async function call(method: string, url: string, cookie: string, body?: unknown) {
  const res = await fetch(origin + url, {
    method,
    headers: { 'Accept-Language': 'en', Cookie: cookie, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() as any };
}
/** Eine Meldung von GitHub, unterschrieben mit dem Webhook-Geheimnis */
async function hook(event: string, payload: object) {
  const raw = JSON.stringify(payload);
  const res = await fetch(`${origin}/github/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-Hub-Signature-256': `sha256=${crypto.createHmac('sha256', 'hook-secret').update(raw).digest('hex')}` },
    body: raw,
  });
  return { status: res.status, body: await res.json() as { ok: boolean; teams: number } };
}
/** Der Rücksprung nach dem Installieren auf GitHub – mit einer frisch geholten, unterschriebenen Rücksprung-Angabe */
async function install(installationId: number): Promise<string> {
  const c = await call('POST', `/api/teams/${T}/github/connect`, anna);
  assert.equal(c.status, 200);
  const state = new URL(c.body.url).searchParams.get('state')!;
  const res = await fetch(`${origin}/github/callback?installation_id=${installationId}&setup_action=install&code=c0de&state=${encodeURIComponent(state)}`, { headers: { Cookie: anna }, redirect: 'manual' });
  assert.equal(res.status, 302);
  return res.headers.get('location') ?? '';
}
const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok(), 'Zeitüberschreitung beim Warten'); };
const repoRows = () => all<{ repo_id: number; installation_id: number | null }>('SELECT repo_id, installation_id FROM github_repos WHERE team_id = ? ORDER BY repo_id', T).map((r) => [r.repo_id, r.installation_id]);
const extraRows = () => all<{ installation_id: number; account: string }>('SELECT installation_id, account FROM github_team_installs WHERE team_id = ? ORDER BY installation_id', T).map((r) => [r.installation_id, r.account]);
const mainRow = () => get<{ installation_id: number; account: string; ai_access: number; auto_status: number; primary_repo_id: number | null }>('SELECT * FROM github_installs WHERE team_id = ?', T);
const lastActivity = (kind: string) => get<{ actor: string; meta: string }>('SELECT actor, meta FROM activity WHERE team_id = ? AND kind = ? ORDER BY rowid DESC LIMIT 1', T, kind);
const count = (sql: string, ...p: (string | number)[]) => get<{ n: number }>(`SELECT COUNT(*) AS n FROM (${sql})`, ...p)!.n;
const treeDone = (repoId: number) => () => !!get<{ t: number | null }>('SELECT tree_at AS t FROM github_repos WHERE team_id = ? AND repo_id = ?', T, repoId)?.t;

test('1 · Ein Konto: Repos ohne eigene Installation, githubStatus nennt das Konto, sonst bleibt die Antwort gleich', async () => {
  const loc = await install(77);
  assert.match(loc, /github=ok$/);
  assert.deepEqual([mainRow()!.installation_id, mainRow()!.account], [77, 'studio']);
  assert.deepEqual(repoRows(), [[601, null], [602, null]]);
  assert.deepEqual(extraRows(), []);
  const st = gh.githubStatus(T);
  assert.deepEqual(st.accounts, [{ installationId: 77, account: 'studio', repos: 2 }]);
  assert.ok(st.repos.every((r) => !('installationId' in r)), 'mit einem Konto kein neues Feld an den Repos');
  assert.equal(lastActivity('github.connected')?.actor, 'Anna');
  await until(() => treeDone(601)() && treeDone(602)());
});

test('2 · Weiteres Konto über den Rücksprung: kommt dazu, statt die erste Installation zu ersetzen', async () => {
  const loc = await install(88);
  assert.match(loc, /github=konto-hinzugefuegt$/);
  assert.deepEqual([mainRow()!.installation_id, mainRow()!.account], [77, 'studio']); // die Haupt-Installation bleibt
  assert.deepEqual(extraRows(), [[88, 'ops']]);
  assert.deepEqual(repoRows(), [[601, null], [602, null], [701, 88]]);
  const st = gh.githubStatus(T);
  assert.equal(st.connected?.account, 'studio');
  assert.deepEqual(st.accounts, [{ installationId: 77, account: 'studio', repos: 2 }, { installationId: 88, account: 'ops', repos: 1 }]);
  // Haupt-Repo zuerst (bei der ersten Verbindung das alphabetisch erste: studio/api), dann nach Namen
  assert.deepEqual(st.repos.map((r) => [r.alias, r.installationId, r.active]), [['api', 77, true], ['deploy', 88, true], ['web', 77, true]]);
  const act = lastActivity('github.accountAdded')!;
  assert.deepEqual([act.actor, JSON.parse(act.meta).i18n], ['Anna', { key: 'server-content:activity.githubAccountAdded', params: { account: 'ops' } }]);
  await until(treeDone(701));
});

test('3 · Jeder Zugriff für ops/deploy geht mit dem Schlüssel von Installation 88', async () => {
  const repo = gh.repoOf(T, 701)!;
  assert.equal(gh.instIdOf(T, repo), 88);
  assert.equal(gh.instIdOf(T, gh.repoOf(T, 601)!), 77);
  seen.length = 0;
  await gh.treeOf(T, repo, undefined, true);
  assert.equal((await gh.fileOf(T, repo, 'deploy.sh')).text, 'echo deploy\n');
  assert.equal(await gh.syncBranches(T, repo, true), true); // Branches und Datum des letzten Commits
  assert.deepEqual(await gh.branchFiles(T, 701, 'qb-5-rollout'), ['src/rollout.ts']);
  // Vergleich mit dem Hauptzweig (compareBranches) läuft über die Branch-Liste der App – auch für die Repos von studio
  const br = await call('GET', `/api/teams/${T}/github/branches`, anna);
  assert.equal(br.status, 200);
  const rollout = br.body.branches.find((b: { repoId: number; name: string }) => b.repoId === 701 && b.name === 'qb-5-rollout');
  assert.deepEqual([rollout.ahead, rollout.behind, rollout.repo], [2, 0, 'ops/deploy']);
  assert.ok(br.body.branches.some((b: { repoId: number; ahead: number | null }) => b.repoId === 601 && b.ahead === 2));
  // Die Landkarte holt das Archiv ebenfalls über Installation 88
  await cm.buildCodeMap(T, gh.repoOf(T, 701)!);
  assert.equal(get<{ s: string }>('SELECT status AS s FROM github_codemap WHERE team_id = ? AND repo_id = 701', T)!.s, 'ready');
  for (const kind of ['git/trees/main', 'contents/deploy.sh', 'branches', 'commits/qb-5-rollout-701', 'compare/main...qb-5-rollout', 'tarball/head701']) {
    assert.ok(seen.includes(`GET /repos/ops/deploy/${kind} 88`), kind);
  }
  assert.ok(seen.some((s) => s.startsWith('GET /repos/studio/web/') && s.endsWith(' 77')));
  assert.equal(wrong, 0, 'kein Zugriff mit dem Schlüssel des falschen Kontos');
});

test('4 · Webhooks beider Installationen erreichen das Team (jedes Team einmal)', async () => {
  const push = (inst: number, repoId: number, file: string, sha: string) => hook('push', {
    installation: { id: inst }, ref: 'refs/heads/main', after: sha, repository: { id: repoId, default_branch: 'main' }, commits: [{ id: sha, modified: [file] }],
  });
  assert.deepEqual((await push(88, 701, 'deploy.sh', 'c88')).body, { ok: true, teams: 1 });
  assert.deepEqual((await push(77, 601, 'src/index.ts', 'c77')).body, { ok: true, teams: 1 });
  assert.equal(count("SELECT 1 FROM github_file_changes WHERE team_id = ? AND repo_id = 701 AND path = 'deploy.sh' AND branch IS NULL", T), 1);
  assert.equal(count("SELECT 1 FROM github_file_changes WHERE team_id = ? AND repo_id = 601 AND path = 'src/index.ts' AND branch IS NULL", T), 1);
  assert.equal((await push(99, 701, 'deploy.sh', 'c99')).body.teams, 0); // fremde Installation
  // Ein anderes Team hat Installation 88 als Haupt-Installation: Beide bekommen die Meldung
  run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team02', 88, 'ops', 'user01', ?)", now);
  assert.equal((await push(88, 701, 'deploy.sh', 'c88b')).body.teams, 2);
  run("DELETE FROM github_installs WHERE team_id = 'team02'");
  await until(() => treeDone(601)() && treeDone(701)()); // die Pushes lesen die Dateiliste neu
  assert.equal(wrong, 0);
});

test('5 · Scheitert eine Installation, bleiben genau ihre Repos; vergessen wird nur, was eine gelesene Installation nicht mehr nennt', async () => {
  fail[88] = true;
  await gh.refreshRepos(T);
  assert.deepEqual(repoRows(), [[601, null], [602, null], [701, 88]]);
  // studio gibt api nicht mehr frei, 88 antwortet weiter nicht: nur api fällt weg, ops/deploy bleibt
  listOf[77] = [601];
  await gh.refreshRepos(T);
  assert.deepEqual(repoRows(), [[601, null], [701, 88]]);
  assert.equal(count('SELECT 1 FROM github_repo_settings WHERE team_id = ? AND repo_id = 602', T), 1); // Einstellungen bleiben
  // Alle Installationen scheitern: ein Fehler wie bisher, nichts wird angefasst
  fail[77] = true;
  await assert.rejects(() => gh.refreshRepos(T));
  assert.deepEqual(repoRows(), [[601, null], [701, 88]]);
  fail[77] = false;
  fail[88] = false;
  listOf[77] = [601, 602];
  await gh.refreshRepos(T);
  assert.deepEqual(repoRows(), [[601, null], [602, null], [701, 88]]);
  // Solange api fehlte, galt ersatzweise ops/deploy (alphabetisch vorn) als Haupt-Repo. Gespeichert blieb api – seit es wieder
  // freigegeben ist, ist es wieder Haupt-Repo, und Verweise ohne Repo zeigen wieder dorthin, wohin sie vorher zeigten.
  assert.deepEqual(gh.githubStatus(T).repos.map((r) => r.alias), ['api', 'deploy', 'web']);
});

test('6 · Konto entfernen in der App: nur dessen Repo-Zeilen gehen, abgeleitete Daten bleiben liegen', async () => {
  assert.equal((await call('DELETE', `/api/teams/${T}/github/installations/88`, ben)).status, 403); // nur Admins
  const unknown = await call('DELETE', `/api/teams/${T}/github/installations/99`, anna);
  assert.equal(unknown.status, 404);
  assert.match(unknown.body.error, /isn't connected to the team/);
  assert.equal((await call('DELETE', `/api/teams/${T}/github/installations/abc`, anna)).status, 404);
  const branchesBefore = count('SELECT 1 FROM github_branches WHERE team_id = ? AND repo_id = 701', T);
  assert.ok(branchesBefore > 0);

  const r = await call('DELETE', `/api/teams/${T}/github/installations/88`, anna);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.accounts, [{ installationId: 77, account: 'studio', repos: 2 }]);
  assert.deepEqual(r.body.repos.map((x: { id: number }) => x.id).sort(), [601, 602]);
  assert.equal(r.body.connected.account, 'studio');
  assert.deepEqual(repoRows(), [[601, null], [602, null]]);
  assert.deepEqual(extraRows(), []);
  // Nachtrag Regel 2: Branches, Änderungsspur, Landkarte und Einstellungen von ops/deploy bleiben in der Datenbank …
  assert.equal(count('SELECT 1 FROM github_branches WHERE team_id = ? AND repo_id = 701', T), branchesBefore);
  assert.equal(count('SELECT 1 FROM github_file_changes WHERE team_id = ? AND repo_id = 701', T), 2);
  assert.equal(count('SELECT 1 FROM github_codemap WHERE team_id = ? AND repo_id = 701', T), 1);
  assert.equal(count('SELECT 1 FROM github_repo_settings WHERE team_id = ? AND repo_id = 701', T), 1);
  // … werden aber nirgends mehr gezeigt
  assert.ok(!gh.branchesOut(T).some((b) => b.repoId === 701));
  await gh.ensureTrees(T); // studio/api kam in Fall 5 ohne Dateiliste zurück
  assert.deepEqual([gh.codeRefs(T, ['deploy.sh'])[0].exists, gh.codeRefs(T, ['deploy.sh'])[0].repo], [false, null]);
  const act = lastActivity('github.accountRemoved')!;
  assert.deepEqual([act.actor, JSON.parse(act.meta).i18n], ['Anna', { key: 'server-content:activity.githubAccountRemoved', params: { account: 'ops' } }]);
});

test('7 · Wieder verbunden: Kurzname, Branches und Landkarte von ops/deploy sind wieder da', async () => {
  run('INSERT INTO github_team_installs (team_id, installation_id, account, created_by, created_at) VALUES (?, 88, ?, ?, ?)', T, 'ops', 'user01', Date.now());
  await gh.refreshRepos(T);
  assert.deepEqual(repoRows(), [[601, null], [602, null], [701, 88]]);
  assert.equal(gh.repoOf(T, 701)?.alias, 'deploy');
  assert.ok(gh.branchesOut(T).some((b) => b.repoId === 701 && b.name === 'qb-5-rollout'));
  assert.equal(get<{ s: string }>('SELECT status AS s FROM github_codemap WHERE team_id = ? AND repo_id = 701', T)!.s, 'ready');
  await gh.ensureTrees(T);
  assert.equal(gh.codeRefs(T, ['deploy.sh'])[0].repo, 'ops/deploy');
});

test('8 · App auf GitHub von Konto 88 entfernt: nur ops/deploy fällt weg, das Team bleibt verbunden', async () => {
  assert.deepEqual((await hook('installation', { action: 'deleted', installation: { id: 88, account: { login: 'ops' } } })).body, { ok: true, teams: 1 });
  assert.deepEqual(repoRows(), [[601, null], [602, null]]);
  assert.deepEqual(extraRows(), []);
  assert.equal(gh.githubStatus(T).connected?.account, 'studio');
  const act = lastActivity('github.accountRemoved')!;
  assert.deepEqual([act.actor, JSON.parse(act.meta).i18n], ['GitHub', { key: 'server-content:activity.githubAccountAppRemoved', params: { account: 'ops' } }]);
  // Meldungen dieser Installation erreichen das Team nicht mehr
  assert.equal((await hook('push', { installation: { id: 88 }, ref: 'refs/heads/main', after: 'x', repository: { id: 701 } })).body.teams, 0);
});

test('9 · Haupt-Installation entfernt, ein weiteres Konto ist da: Es wird Haupt-Konto, die Team-Schalter bleiben', async () => {
  assert.match(await install(88), /github=konto-hinzugefuegt$/);
  assert.deepEqual(repoRows(), [[601, null], [602, null], [701, 88]]);
  run('UPDATE github_installs SET ai_access = 0, auto_status = 0 WHERE team_id = ?', T);
  await until(treeDone(701));
  assert.deepEqual((await hook('installation', { action: 'deleted', installation: { id: 77 } })).body.teams, 1);
  const main = mainRow()!;
  assert.deepEqual([main.installation_id, main.account, main.ai_access, main.auto_status, main.primary_repo_id], [88, 'ops', 0, 0, 701]);
  assert.deepEqual(repoRows(), [[701, null]]); // gehört jetzt zur Haupt-Installation
  assert.deepEqual(extraRows(), []);
  const st = gh.githubStatus(T);
  assert.deepEqual([st.connected?.account, st.accounts], ['ops', [{ installationId: 88, account: 'ops', repos: 1 }]]);
  assert.equal(count('SELECT 1 FROM github_repo_settings WHERE team_id = ? AND repo_id IN (601, 602)', T), 2); // Einstellungen bleiben
  seen.length = 0;
  await gh.treeOf(T, gh.repoOf(T, 701)!, undefined, true);
  assert.deepEqual(seen, ['GET /repos/ops/deploy/git/trees/main 88']);
  assert.equal(lastActivity('github.accountRemoved')!.actor, 'GitHub');
  run('UPDATE github_installs SET ai_access = 1, auto_status = 1 WHERE team_id = ?', T);
});

test('10 · Die letzte Installation entfernt: Das Team ist getrennt wie bisher', async () => {
  assert.equal((await hook('installation', { action: 'deleted', installation: { id: 88 } })).body.teams, 1);
  const st = gh.githubStatus(T);
  assert.deepEqual([st.connected, st.accounts, st.repos], [null, [], []]);
  assert.deepEqual([repoRows(), extraRows(), mainRow()], [[], [], undefined]);
  assert.ok(lastActivity('github.removed'));
});

test('11 · Haupt-Konto in der App entfernen: das weitere wird Haupt-Konto; das letzte trennt', async () => {
  assert.match(await install(77), /github=ok$/);
  assert.match(await install(77), /github=ok$/); // dieselbe Installation noch einmal: bleibt Haupt-Installation, kein weiteres Konto
  assert.deepEqual(extraRows(), []);
  assert.match(await install(88), /github=konto-hinzugefuegt$/);
  const added = count("SELECT 1 FROM activity WHERE team_id = ? AND kind = 'github.accountAdded'", T);
  assert.match(await install(88), /github=konto-hinzugefuegt$/); // schon verbunden: keine zweite Zeile, kein zweiter Eintrag
  assert.deepEqual(extraRows(), [[88, 'ops']]);
  assert.equal(count("SELECT 1 FROM activity WHERE team_id = ? AND kind = 'github.accountAdded'", T), added);
  await until(() => treeDone(601)() && treeDone(602)() && treeDone(701)());

  const r = await call('DELETE', `/api/teams/${T}/github/installations/77`, anna);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.connected.account, r.body.accounts, r.body.repos.map((x: { id: number }) => x.id)], ['ops', [{ installationId: 88, account: 'ops', repos: 1 }], [701]]);
  assert.deepEqual(JSON.parse(lastActivity('github.accountRemoved')!.meta).i18n.params, { account: 'studio' });
  const last = await call('DELETE', `/api/teams/${T}/github/installations/88`, anna);
  assert.equal(last.body.connected, null);
  assert.deepEqual(JSON.parse(lastActivity('github.disconnected')!.meta).i18n, { key: 'server-content:activity.githubDisconnected', params: { account: 'ops' } });
});

test('12 · Trennen vergisst auch die weiteren Konten', async () => {
  assert.match(await install(77), /github=ok$/);
  assert.match(await install(88), /github=konto-hinzugefuegt$/);
  await until(() => treeDone(601)() && treeDone(602)() && treeDone(701)());
  assert.deepEqual(extraRows(), [[88, 'ops']]);
  const r = await call('DELETE', `/api/teams/${T}/github`, anna);
  assert.equal(r.status, 200);
  assert.deepEqual([extraRows(), repoRows()], [[], []]);
  assert.equal((await hook('push', { installation: { id: 88 }, ref: 'refs/heads/main', after: 'x', repository: { id: 701 } })).body.teams, 0);
  assert.equal(wrong, 0);
});
