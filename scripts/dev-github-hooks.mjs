// Entwicklung: schickt nachgestellte GitHub-Meldungen (mit gültiger Unterschrift) an den Testserver aus scripts/dev-github.mjs.
// Aufruf: node scripts/dev-github-hooks.mjs <Port> <push|branch|pr|bad>
import crypto from 'node:crypto';
const [port, what] = process.argv.slice(2);
async function hook(event, payload) {
  const raw = JSON.stringify({ installation: { id: 77 }, repository: { id: 501 }, ...payload });
  const sig = `sha256=${crypto.createHmac('sha256', 'hook-secret').update(raw).digest('hex')}`;
  const r = await fetch(`http://localhost:${port}/github/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-Hub-Signature-256': sig }, body: raw });
  console.log(event, r.status, await r.text());
}
const now = () => new Date().toISOString();
if (what === 'push') {
  await hook('push', { ref: 'refs/heads/main', after: 'head0002', head_commit: { timestamp: now() }, commits: [
    { id: 'c1', timestamp: now(), modified: ['server/auth.ts'] }, { id: 'c2', timestamp: now(), modified: ['server/auth.ts', 'server/routes.ts', 'src/pages/Tasks.tsx'] },
    { id: 'c3', timestamp: now(), modified: ['server/github.ts', 'src/pages/Tasks.tsx'] },
  ] });
}
if (what === 'branch') {
  await hook('create', { ref: 'qb-1-login-bauen', ref_type: 'branch' });
  await hook('push', { ref: 'refs/heads/qb-1-login-bauen', after: 'br000001' });
}
if (what === 'pr') {
  await hook('pull_request', { action: 'opened', pull_request: { number: 5, state: 'open', title: 'Login bauen', html_url: 'https://example.invalid/pr/5', head: { ref: 'qb-1-login-bauen', sha: 'br000001' } } });
  await hook('check_suite', { check_suite: { head_branch: 'qb-1-login-bauen', status: 'completed', conclusion: 'success' } });
}
if (what === 'bad') {
  const r = await fetch(`http://localhost:${port}/github/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'push', 'X-Hub-Signature-256': 'sha256=00' }, body: '{}' });
  console.log('bad signature →', r.status);
}
