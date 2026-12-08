// Tests für die GitHub-Anbindung (server/github.ts): `npm test`.
// GitHub wird im Test nachgestellt (kleiner HTTP-Server). Die Datenbank liegt in einem frischen Ordner.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qb-github-test-'));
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
const APP_BRANCH = archive('studio-spiel-nnn999', {
  'app/main.ts': "import { helper } from './util.ts';\nexport function start() { return helper(1); }\n",
  'app/util.ts': 'export const helper = (a: number) => a;\n',
  'README.md': '# Spiel\n', '.env': 'GEHEIM=1\n',
});

// ── Nachgestelltes GitHub ──
const seen: string[] = [];
const fake = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  seen.push(`${req.method} ${url.pathname}`);
  const json = (o: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.method === 'POST' && url.pathname === '/app/installations/77/access_tokens') {
    // Der Ausweis der App muss mit ihrem Schlüssel unterschrieben sein
    const [h, b, s] = String(req.headers.authorization).replace('Bearer ', '').split('.');
    const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s, 'base64url'));
    const claims = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (!ok || claims.iss !== '4711') return json({ message: 'bad jwt' }, 401);
    return json({ token: 'inst-token', expires_at: new Date(Date.now() + 3600_000).toISOString() });
  }
  if (req.headers.authorization !== 'Bearer inst-token') return json({ message: 'no token' }, 401);
  if (url.pathname === '/installation/repositories') return json({ repositories: [{ id: 501, full_name: 'studio/spiel', default_branch: 'main', private: true }] });
  if (url.pathname === '/repos/studio/spiel/git/trees/main') {
    return json({ sha: 'aaa111', truncated: false, tree: [
      { path: 'server', type: 'tree' }, { path: 'server/auth.ts', type: 'blob', size: 30 }, { path: 'server/session/store.ts', type: 'blob', size: 10 },
      { path: '.env', type: 'blob', size: 5 }, { path: 'deploy/key.pem', type: 'blob', size: 5 }, { path: '.env.example', type: 'blob', size: 5 },
    ] });
  }
  if (url.pathname === '/repos/studio/spiel/git/trees/entwicklung') return json({ sha: 'fff666', truncated: false, tree: [{ path: 'app/main.ts', type: 'blob', size: 12 }] });
  if (url.pathname === '/repos/studio/spiel/contents/server/auth.ts') { res.writeHead(200); res.end('line one\nline two\nline three'); return; }
  // Alle Branches des Repos – auch solche, von denen Incuzio nie eine Meldung bekam
  if (url.pathname === '/repos/studio/spiel/branches') {
    return json([
      { name: 'main', commit: { sha: 'aaa111' } }, { name: 'qb-7-login', commit: { sha: 'eee555' } },
      { name: 'umbau/app', commit: { sha: 'nnn999' } }, { name: 'leer', commit: { sha: 'lll000' } }, { name: 'qb-8-neu', commit: { sha: 'mmm888' } },
    ]);
  }
  if (url.pathname === '/repos/studio/spiel/commits/nnn999') return json({ commit: { committer: { date: '2026-10-16T09:00:00Z' } } });
  if (url.pathname === '/repos/studio/spiel/tarball/nnn999' || url.pathname === '/repos/studio/spiel/tarball/nnn111') { res.writeHead(200, { 'Content-Type': 'application/gzip' }); res.end(APP_BRANCH); return; }
  if (url.pathname === '/repos/studio/spiel/tarball/lll000') { res.writeHead(200, { 'Content-Type': 'application/gzip' }); res.end(archive('studio-spiel-lll000', { 'README.md': '# nur Text\n', 'docs/plan.md': 'Plan\n' })); return; }
  if (url.pathname === '/repos/studio/spiel/compare/main...qb-7-login') return json({ ahead_by: 3, behind_by: 1, files: [{ filename: 'server/auth.ts' }, { filename: '.env' }] });
  json({ message: 'Not Found' }, 404);
});
await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
Object.assign(process.env, {
  GITHUB_API_URL: base, GITHUB_WEB_URL: base, GITHUB_APP_ID: '4711', GITHUB_APP_SLUG: 'incuzio-test',
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n'),
  GITHUB_APP_CLIENT_ID: 'cid', GITHUB_APP_CLIENT_SECRET: 'csecret', GITHUB_WEBHOOK_SECRET: 'hook-secret',
});

const { all, get, run } = await import('../server/db.ts');
const gh = await import('../server/github.ts');
const cm = await import('../server/codemap.ts');
const review = await import('../server/ai-review.ts');
test.after(() => fake.close());

const now = Date.now();
run("INSERT INTO users (id, username, display_name, pass_hash, color, created_at) VALUES ('user01', 'anna', 'Anna', 'x', '#fff', 1)");
run("INSERT INTO teams (id, name, invite_code, created_at) VALUES ('team01', 'Team', 'inv0001', 1)");
run("INSERT INTO github_installs (team_id, installation_id, account, created_by, created_at) VALUES ('team01', 77, 'studio', 'user01', ?)", now);
run("INSERT INTO tasks (id, team_id, title, status, num, created_at, updated_at) VALUES ('task07', 'team01', 'Login bauen', 'todo', 7, ?, ?)", now, now);

test('Geheimnisse bleiben draußen, Branch-Namen führen zur Aufgabe, Unterschriften werden geprüft', () => {
  for (const p of ['.env', 'apps/api/.env.local', 'deploy/key.pem', 'id_rsa', '.ssh/config', 'secrets.yaml', 'infra/prod.tfstate', '.npmrc']) assert.ok(gh.hiddenPath(p), p);
  for (const p of ['.env.example', 'server/auth.ts', 'docs/keys.md', 'src/environment.ts']) assert.ok(!gh.hiddenPath(p), p);
  assert.equal(gh.taskNumberOf('qb-123-login'), 123);
  assert.equal(gh.taskNumberOf('feature/QB_45/fix'), 45);
  assert.equal(gh.taskNumberOf('qb7'), 7);
  assert.equal(gh.taskNumberOf('subqb-9'), null);
  assert.equal(gh.taskNumberOf('main'), null);
  assert.equal(gh.branchNameFor(12, 'Login-Seite bauen: Größe prüfen!'), 'qb-12-login-seite-bauen-groesse-pruefen');
  const raw = Buffer.from('{"a":1}');
  const sig = `sha256=${crypto.createHmac('sha256', 'hook-secret').update(raw).digest('hex')}`;
  assert.ok(gh.signatureOk(raw, sig, 'hook-secret'));
  assert.ok(!gh.signatureOk(Buffer.from('{"a":2}'), sig, 'hook-secret'));
  assert.ok(!gh.signatureOk(raw, sig, 'anderes'));
  assert.ok(!gh.signatureOk(raw, undefined, 'hook-secret'));
  assert.equal(gh.githubConfig().ready, true);
});

test('Der private Schlüssel wird in jeder Form gelesen, in der er in ein einzeiliges Feld gerät', () => {
  const same = (key: crypto.KeyObject) => assert.deepEqual(crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }), publicKey.export({ type: 'spki', format: 'der' }));
  for (const type of ['pkcs1', 'pkcs8'] as const) {
    const pem = privateKey.export({ type, format: 'pem' }).toString();
    const body = pem.split('\n').filter((l) => l && !l.startsWith('-----'));
    same(gh.parsePrivateKey(pem)); // die Datei selbst
    same(gh.parsePrivateKey(pem.replace(/\n/g, '\\n'))); // mit \n statt Zeilenumbrüchen
    same(gh.parsePrivateKey(pem.trim().replace(/\n/g, ' '))); // in ein einzeiliges Feld eingefügt: Leerzeichen statt Umbrüche
    same(gh.parsePrivateKey(Buffer.from(pem).toString('base64'))); // die Datei als Base64 (so steht es in der Anleitung)
    same(gh.parsePrivateKey(body.join(' '))); // nur der Mittelteil, Zeilen mit Leerzeichen verbunden
    same(gh.parsePrivateKey(`"${body.join('')}"`)); // nur der Mittelteil, in Anführungszeichen
  }
  for (const bad of ['', 'HIER_EINFUEGEN', 'Iv23liabc', '-----BEGIN RSA PRIVATE KEY----- kaputt -----END RSA PRIVATE KEY-----']) assert.throws(() => gh.parsePrivateKey(bad), Error, `kein Schlüssel: „${bad}“`);

  // Ein unbrauchbarer Eintrag gilt nicht als „eingerichtet“ – und wird beim Namen genannt
  const good = process.env.GITHUB_APP_PRIVATE_KEY;
  process.env.GITHUB_APP_PRIVATE_KEY = 'HIER_EINFUEGEN';
  assert.deepEqual([gh.githubConfig().ready, gh.githubConfig().missing, gh.githubConfig().invalid], [false, [], ['GITHUB_APP_PRIVATE_KEY']]);
  assert.deepEqual(gh.githubStatus('team01').invalid, ['GITHUB_APP_PRIVATE_KEY']);
  process.env.GITHUB_APP_PRIVATE_KEY = '';
  assert.deepEqual([gh.githubConfig().ready, gh.githubConfig().missing, gh.githubConfig().invalid], [false, ['GITHUB_APP_PRIVATE_KEY'], []]);
  process.env.GITHUB_APP_PRIVATE_KEY = good;
  assert.deepEqual([gh.githubConfig().ready, gh.githubConfig().invalid], [true, []]);
});

test('Repos und Dateiliste lesen; Code-Verweise prüfen; Dateien holen', async () => {
  await gh.refreshRepos('team01');
  await gh.ensureTrees('team01');
  const st = gh.githubStatus('team01');
  assert.equal(st.connected?.account, 'studio');
  assert.deepEqual([st.repos[0].fullName, st.repos[0].files, st.repos[0].headSha], ['studio/spiel', 3, 'aaa111']); // ohne .env und key.pem
  const refs = gh.codeRefs('team01', ['server/auth.ts', 'server/session/', 'server/weg.ts', '.env']);
  assert.deepEqual(refs.map((r) => r.exists), [true, true, false, false]);
  assert.equal(refs[0].url, `${base}/studio/spiel/blob/main/server/auth.ts`);
  assert.equal(refs[1].url, `${base}/studio/spiel/tree/main/server/session`);
  const list = await gh.aiListCode('team01', { dir: 'server' });
  assert.equal(list.data.total, 2);
  assert.deepEqual(list.data.files.map((f: { path: string }) => f.path), ['server/auth.ts', 'server/session/store.ts']);
  assert.ok(!(await gh.aiListCode('team01', {})).data.files.some((f: { path: string }) => f.path === '.env' || f.path.endsWith('.pem')));
  const file = await gh.aiReadCode('team01', { path: 'server/auth.ts', from: 2 }, 'de');
  assert.match(file.text, /Zeilen 2–3 von 3\n {4}2 {2}line two\n {4}3 {2}line three/);
  assert.match((await gh.aiReadCode('team01', { path: 'server/auth.ts', from: 2 })).text, /lines 2–3 of 3\n/);
  assert.match((await gh.aiListCode('team01', { dir: 'server' }, 'de')).text, /: 2 Dateien unter server\//);
  // Fehler: err.message ist Englisch, textIn(lang) liefert die Sprache der Person
  await assert.rejects(() => gh.aiReadCode('team01', { path: '.env' }), (err: any) => /isn't shown/.test(err.message) && /nicht angezeigt/.test(err.textIn('de')));
  await assert.rejects(() => gh.aiReadCode('team01', { path: '../etc/passwd' }), /isn't shown/);
  // Das Team kann KIs das Lesen verbieten
  run("UPDATE github_installs SET ai_access = 0 WHERE team_id = 'team01'");
  await assert.rejects(() => gh.aiListCode('team01', {}), /turned off/);
  run("UPDATE github_installs SET ai_access = 1 WHERE team_id = 'team01'");
  assert.ok(!seen.includes('GET /repos/studio/spiel/contents/.env'));
});

test('Push auf den Hauptzweig: geänderte Dateien merken → „Code seit Prüfung geändert“', () => {
  const verifiedAt = now - 60_000;
  gh.handleEvent('team01', 'push', {
    ref: 'refs/heads/main', after: 'bbb222', repository: { id: 501 }, head_commit: { timestamp: new Date(now).toISOString() },
    commits: [
      { id: 'c1', timestamp: new Date(now).toISOString(), modified: ['server/auth.ts'], added: ['.env'] },
      { id: 'c2', timestamp: new Date(now).toISOString(), modified: ['server/auth.ts', 'README.md'] },
    ],
  });
  assert.deepEqual(gh.codeChanges('team01', ['server/auth.ts'], verifiedAt), { commits: 2, files: ['server/auth.ts'] });
  assert.deepEqual(gh.codeChanges('team01', ['server/'], verifiedAt)?.commits, 2);
  assert.equal(gh.codeChanges('team01', ['server/auth.ts'], now + 60_000), null);
  assert.equal(gh.codeChanges('team01', ['docs/'], verifiedAt), null);
  assert.equal(all("SELECT 1 FROM github_file_changes WHERE path = '.env'").length, 0);
  assert.equal(gh.heatOf('team01').get('server/auth.ts'), 2);
});

test('Der Aufgaben-Status wandert mit dem Branch und lässt sich zurücknehmen', async () => {
  const status = () => get<{ status: string }>("SELECT status FROM tasks WHERE id = 'task07'")!.status;
  gh.handleEvent('team01', 'create', { ref: 'qb-7-login', ref_type: 'branch', repository: { id: 501 } });
  assert.equal(status(), 'doing');
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/qb-7-login', after: 'ccc333', repository: { id: 501 } });
  const pr = { number: 5, state: 'open', title: 'Login', html_url: 'https://x/pr/5', head: { ref: 'qb-7-login', sha: 'ccc333' } };
  gh.handleEvent('team01', 'pull_request', { action: 'opened', repository: { id: 501 }, pull_request: pr });
  assert.equal(status(), 'review');
  gh.handleEvent('team01', 'check_suite', { repository: { id: 501 }, check_suite: { head_branch: 'qb-7-login', status: 'completed', conclusion: 'success' } });
  const b = gh.branchesOut('team01')[0];
  assert.deepEqual([b.name, b.pr?.state, b.checks, b.task?.num, b.task?.status], ['qb-7-login', 'open', 'success', 7, 'review']);
  gh.handleEvent('team01', 'pull_request', { action: 'closed', repository: { id: 501 }, pull_request: { ...pr, state: 'closed', merged: true, merged_at: new Date().toISOString() } });
  assert.equal(status(), 'done');
  assert.equal(gh.branchesOut('team01')[0].pr?.state, 'merged');
  // Nie rückwärts: ein neuer Push auf den Branch macht aus „Fertig“ nicht wieder „In Arbeit“
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/qb-7-login', after: 'ddd444', created: true, repository: { id: 501 } });
  assert.equal(status(), 'done');
  // Steht im Protokoll (wer: GitHub) und lässt sich zurücknehmen
  const rows = all<any>("SELECT * FROM ai_changes WHERE target_id = 'task07' ORDER BY id");
  assert.deepEqual(rows.map((r) => r.actor), ['GitHub', 'GitHub', 'GitHub']);
  const r = review.revertChanges('team01', { id: 'user01', name: 'Anna' }, [rows[2]]);
  assert.equal(r.reverted, 1);
  assert.equal(status(), 'review');
  // Automatik abschaltbar
  run("UPDATE github_installs SET auto_status = 0 WHERE team_id = 'team01'");
  run("INSERT INTO tasks (id, team_id, title, status, num, created_at, updated_at) VALUES ('task08', 'team01', 'Rangliste', 'todo', 8, ?, ?)", now, now);
  gh.handleEvent('team01', 'create', { ref: 'qb-8-rangliste', ref_type: 'branch', repository: { id: 501 } });
  assert.equal(get<{ status: string }>("SELECT status FROM tasks WHERE id = 'task08'")!.status, 'todo');
  assert.deepEqual(await gh.branchFiles('team01', 501, 'qb-7-login'), ['server/auth.ts']);
});

test('Hauptzweig auf GitHub umgestellt: Der nächste Push nennt ihn, Incuzio zieht nach', async () => {
  const repo = () => gh.githubStatus('team01').repos[0];
  const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); };
  // Ein Push auf irgendeinen Zweig nennt den neuen Hauptzweig – die Dateiliste kommt von dort
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/qb-7-login', after: 'eee555', repository: { id: 501, default_branch: 'entwicklung' } });
  assert.equal(repo().defaultBranch, 'entwicklung');
  await until(() => repo().headSha === 'fff666');
  assert.deepEqual([repo().headSha, repo().files], ['fff666', 1]);
  assert.deepEqual(gh.codeRefs('team01', ['app/main.ts', 'server/auth.ts']).map((r) => r.exists), [true, false]);
  // Ein Push auf den neuen Hauptzweig zählt jetzt als Hauptzweig, der alte ist ein gewöhnlicher Zweig
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/entwicklung', after: 'ggg777', repository: { id: 501, default_branch: 'entwicklung' }, commits: [{ id: 'c9', modified: ['app/main.ts'] }] });
  assert.equal(gh.heatOf('team01').get('app/main.ts'), 1);
  assert.ok(!gh.branchesOut('team01').some((b) => b.name === 'entwicklung'));
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/main', after: 'hhh888', repository: { id: 501, default_branch: 'entwicklung' } });
  assert.ok(gh.branchesOut('team01').some((b) => b.name === 'main'));
  // Und zurück
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/main', after: 'bbb222', repository: { id: 501, default_branch: 'main' } });
  assert.equal(repo().defaultBranch, 'main');
  await until(() => repo().headSha === 'aaa111');
  assert.equal(repo().files, 3);
});

test('Branches, die es schon vor dem Verbinden gab, stehen nach dem Abgleich in der Liste – ohne Aufgaben zu verschieben', async () => {
  const repo = gh.repoOf('team01', 501)!;
  run("UPDATE github_installs SET auto_status = 1 WHERE team_id = 'team01'");
  assert.equal(await gh.syncBranches('team01', repo, true), true);
  const out = new Map(gh.branchesOut('team01').map((b) => [b.name, b]));
  // Neu bekannt, mit dem Datum des letzten Commits statt „gerade eben“
  assert.deepEqual([out.get('umbau/app')?.sha, out.get('umbau/app')?.updatedAt, out.get('umbau/app')?.deleted], ['nnn999', Date.parse('2026-10-16T09:00:00Z'), false]);
  assert.equal(out.get('leer')?.sha, 'lll000'); // ohne Datum von GitHub: jetzt
  assert.ok((out.get('leer')?.updatedAt ?? 0) >= now);
  // Der Name führt zur Aufgabe, aber ihr Status bleibt: Das war keine Meldung „Branch angelegt“
  assert.equal(out.get('qb-8-neu')?.task?.num, 8);
  assert.equal(get<{ status: string }>("SELECT status FROM tasks WHERE id = 'task08'")!.status, 'todo');
  // Was GitHub nicht mehr nennt, gilt als gelöscht; Branches mit Pull Request bleiben, wie sie sind
  assert.equal(out.get('qb-8-rangliste')?.deleted, true);
  assert.deepEqual([out.get('qb-7-login')?.deleted, out.get('qb-7-login')?.pr?.state], [false, 'merged']);
  assert.ok(!out.has('main')); // der Hauptzweig ist kein Branch in der Liste
  // Höchstens einmal pro Minute: kein zweiter Aufruf bei GitHub
  const calls = seen.filter((x) => x === 'GET /repos/studio/spiel/branches').length;
  assert.equal(await gh.syncBranches('team01', repo), false);
  assert.equal(seen.filter((x) => x === 'GET /repos/studio/spiel/branches').length, calls);
  // Nichts Neues: Ein erzwungener Abgleich ändert nichts mehr
  assert.equal(await gh.syncBranches('team01', repo, true), false);
});

test('In einen Branch hineinschauen: eigene Landkarte mit dem Stand des Branches', async () => {
  const repo = gh.repoOf('team01', 501)!;
  const view = (branch?: string) => cm.codeMapOf('team01', 501, branch);
  // Einen Branch, den es nicht gibt, liest niemand ein – die Antwort nennt die vorhandenen
  await assert.rejects(() => cm.checkBranch('team01', repo, 'gibt-es-nicht', 'de'), /Den Branch „gibt-es-nicht“ gibt es in studio\/spiel nicht.*umbau\/app/);
  await assert.rejects(() => cm.checkBranch('team01', repo, 'gibt-es-nicht'), /The branch “gibt-es-nicht” doesn't exist in studio\/spiel.*umbau\/app/); // ohne Sprache englisch
  assert.equal(await cm.checkBranch('team01', repo, 'main'), ''); // der Hauptzweig ist kein „Branch“
  assert.equal(await cm.checkBranch('team01', repo, ' umbau/app '), 'umbau/app');

  // Das erste Hineinschauen stößt das Einlesen an
  assert.deepEqual([view('umbau/app').status, view('umbau/app').branch, view('umbau/app').files.length], ['building', 'umbau/app', 0]);
  await cm.buildCodeMap('team01', repo, 'umbau/app');
  assert.ok(seen.includes('GET /repos/studio/spiel/tarball/nnn999')); // genau der Stand des Branches, nicht der Hauptzweig
  const map = view('umbau/app');
  assert.deepEqual([map.status, map.stale, map.branch], ['ready', false, 'umbau/app']);
  assert.deepEqual(map.files.map((f) => f.path), ['app/main.ts', 'app/util.ts']);
  assert.deepEqual(map.files[0].imports, ['app/util.ts']);
  assert.equal(map.fileCount, 3); // mit README.md, ohne .env
  // Die Karte des Hauptzweigs ist eine andere
  assert.equal(view().branch, 'main');
  assert.ok(!view().files.some((f) => f.path === 'app/main.ts'));

  // Datei von innen und Suche, im Branch
  const info = cm.codeFileInfo('team01', 'app/main.ts', 501, 'umbau/app')!;
  assert.deepEqual([info.symbols.map((x) => x.name), info.imports, info.url], [['start'], ['app/util.ts'], `${base}/studio/spiel/blob/umbau/app/app/main.ts`]);
  assert.equal(cm.codeFileInfo('team01', 'app/main.ts', 501), null); // im Hauptzweig gibt es die Datei nicht
  assert.deepEqual(cm.searchCode('team01', 'helper', 501, 30, 'umbau/app').symbols.map((x) => x.file), ['app/util.ts']);
  assert.deepEqual(cm.searchCode('team01', 'helper', 501).symbols, []);

  // Wärmebild: Pushes auf den Branch zählen für ihn – nicht für den Hauptzweig und nicht als „Code seit Prüfung geändert“
  const mainHeat = gh.heatOf('team01').get('app/main.ts');
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/umbau/app', after: 'nnn999', repository: { id: 501, default_branch: 'main' }, commits: [{ id: 'k1', modified: ['app/main.ts', '.env'] }] });
  assert.equal(view('umbau/app').files.find((f) => f.path === 'app/main.ts')?.heat, 1);
  assert.equal(gh.heatOf('team01').get('app/main.ts'), mainHeat);
  assert.equal(gh.codeChanges('team01', ['app/util.ts'], now - 60_000), null);
  assert.equal(all("SELECT 1 FROM github_file_changes WHERE path = '.env'").length, 0);

  // Neuer Stand auf dem Branch: Die Karte gilt als alt und wird beim nächsten Blick neu eingelesen
  gh.handleEvent('team01', 'push', { ref: 'refs/heads/umbau/app', after: 'nnn111', repository: { id: 501, default_branch: 'main' } });
  assert.equal(view('umbau/app').stale, true);
  await cm.buildCodeMap('team01', repo, 'umbau/app');
  assert.ok(seen.includes('GET /repos/studio/spiel/tarball/nnn111'));
  assert.deepEqual([view('umbau/app').stale, view('umbau/app').status], [false, 'ready']);

  // Für KIs: dieselbe Karte mit branch = Name; ohne Code sagt sie das und nennt die anderen Branches
  await cm.prepareCodeMap('team01', { branch: 'umbau/app' });
  const ai = cm.aiCodeMap('team01', { branch: 'umbau/app' });
  assert.match(ai.text, /# Code map studio\/spiel – branch umbau\/app/);
  assert.match(ai.text, /2 files/);
  assert.match(cm.aiCodeMap('team01', { branch: 'umbau/app', path: 'app/main.ts' }).text, /# app\/main\.ts[\s\S]*Branch umbau\/app · As of/);
  await cm.prepareCodeMap('team01', { branch: 'leer' }); // wartet beim ersten Mal auf das Einlesen
  const none = cm.aiCodeMap('team01', { branch: 'leer' });
  assert.match(none.text, /The branch “leer” of studio\/spiel contains no code.*\(2 files/);
  assert.match(none.text, /branch = name.*umbau\/app/);
  await assert.rejects(() => cm.prepareCodeMap('team01', { branch: 'vertippt' }), /doesn't exist in studio\/spiel/);

  // Gespeichert bleiben nur die zuletzt angesehenen Branches
  for (let i = 1; i <= 6; i++) run("INSERT INTO github_codemap_branches (team_id, repo_id, branch, sha, graph, tree, status, at, used_at) VALUES ('team01', 501, ?, 'x', '{\"files\":[],\"tables\":[],\"skipped\":0}', '[]', 'ready', ?, ?)", `alt-${i}`, i, i);
  await cm.buildCodeMap('team01', repo, 'leer');
  assert.deepEqual(all<{ branch: string }>("SELECT branch FROM github_codemap_branches WHERE team_id = 'team01' ORDER BY branch").map((r) => r.branch), ['alt-3', 'alt-4', 'alt-5', 'alt-6', 'leer', 'umbau/app']);
});

test('Releases werden einmal als Meilenstein eingetragen; entfernte App trennt die Verbindung', () => {
  const rel = { action: 'published', repository: { id: 501 }, release: { tag_name: 'v1.0', name: 'v1.0', published_at: '2026-12-01T10:00:00Z', html_url: 'https://x/r/1' } };
  gh.handleEvent('team01', 'release', rel);
  gh.handleEvent('team01', 'release', rel);
  const events = all<any>("SELECT title, date, kind FROM events WHERE team_id = 'team01'");
  assert.deepEqual(events.map((e) => [e.title, e.date, e.kind]), [['Release v1.0', '2026-12-01', 'milestone']]);
  gh.handleEvent('team01', 'installation', { action: 'deleted' });
  assert.equal(gh.githubStatus('team01').connected, null);
  assert.equal(all("SELECT 1 FROM github_repos WHERE team_id = 'team01'").length, 0);
  assert.equal(all("SELECT 1 FROM github_codemap_branches WHERE team_id = 'team01'").length, 0);
  assert.deepEqual(gh.codeRefs('team01', ['server/auth.ts'])[0].exists, null);
});
