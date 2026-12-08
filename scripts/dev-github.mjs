// Entwicklung: lokaler Testserver mit nachgestelltem GitHub – zum Prüfen der GitHub-Anbindung und der Code-Landkarte ohne echte GitHub App.
// Das „Repo“ ist dieses Projekt selbst (git ls-files / git archive). Meldungen von GitHub schickt scripts/dev-github-hooks.mjs.
// Aufruf: node scripts/dev-github.mjs <Projektordner> <Port> <leerer Datenordner>   – nie mit dem Datenordner der echten Instanz.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const [root, port, dataDir] = process.argv.slice(2);
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
const files = git('ls-files').toString('utf8').split('\n').filter(Boolean);
const FULL = 'demo/incuzio';
const branchFiles = { 'qb-1-login-bauen': ['server/auth.ts', 'server/routes.ts', 'src/pages/Login.tsx'] };

const fake = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const json = (o, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const p = url.pathname;
  // Web: Installieren → direkt zurück zu Incuzio, wie GitHub es nach „Install & Authorize“ tut
  if (p.startsWith('/apps/') && p.endsWith('/installations/new')) {
    res.writeHead(302, { Location: `http://localhost:${port}/github/callback?code=testcode&installation_id=77&setup_action=install&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}` });
    return res.end();
  }
  if (req.method === 'POST' && p === '/login/oauth/access_token') return json({ access_token: 'user-token' });
  if (p === '/user/installations') return json({ installations: [{ id: 77 }] });
  if (p === '/app/installations/77') return json({ account: { login: 'demo' } });
  if (req.method === 'POST' && p === '/app/installations/77/access_tokens') return json({ token: 'inst-token', expires_at: new Date(Date.now() + 3600_000).toISOString() });
  if (p === '/installation/repositories') return json({ repositories: [{ id: 501, full_name: FULL, default_branch: 'main', private: true }] });
  const base = `/repos/${FULL}`;
  if (p.startsWith(`${base}/git/trees/`)) {
    const tree = files.map((f) => ({ path: f, type: 'blob', size: fs.existsSync(path.join(root, f)) ? fs.statSync(path.join(root, f)).size : 0 }));
    tree.push({ path: '.env', type: 'blob', size: 12 });
    return json({ sha: 'head0001', truncated: false, tree });
  }
  if (p.startsWith(`${base}/contents/`)) {
    const f = decodeURIComponent(p.slice(`${base}/contents/`.length));
    const abs = path.join(root, f);
    if (!files.includes(f) || !fs.existsSync(abs)) return json({ message: 'Not Found' }, 404);
    res.writeHead(200);
    return res.end(fs.readFileSync(abs));
  }
  if (p.startsWith(`${base}/compare/`)) {
    const name = decodeURIComponent(p.split('...')[1] ?? '');
    return json({ ahead_by: 3, behind_by: 1, files: (branchFiles[name] ?? []).map((filename) => ({ filename })) });
  }
  if (p.startsWith(`${base}/tarball/`)) {
    const buf = git('archive', '--format=tar.gz', '--prefix=demo-incuzio-head0001/', 'HEAD');
    res.writeHead(200, { 'Content-Type': 'application/x-gzip', 'Content-Length': buf.length });
    return res.end(buf);
  }
  json({ message: 'Not Found' }, 404);
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const gh = `http://127.0.0.1:${fake.address().port}`;
Object.assign(process.env, {
  PORT: port, DATA_DIR: dataDir,
  GITHUB_API_URL: gh, GITHUB_WEB_URL: gh, GITHUB_APP_ID: '4711', GITHUB_APP_SLUG: 'incuzio-test',
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n'),
  GITHUB_APP_CLIENT_ID: 'cid', GITHUB_APP_CLIENT_SECRET: 'csecret', GITHUB_WEBHOOK_SECRET: 'hook-secret',
});
console.log('fake github', gh);
process.chdir(root);
await import(pathToFileURL(path.join(root, 'server/index.ts')).href);
