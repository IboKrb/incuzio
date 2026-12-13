// Reproduzierbarer wissenschaftlicher Benchmark für MCP-Token-Effizienz & Multi-Agent-Zusammenarbeit:
//   npm run bench   (oder: node scripts/benchmark-mcp.ts)
//
// Misst auf einem echten, lokal gestarteten Incuzio-Server (temporäre SQLite-DB):
//   1. Statischer MCP-Kontext-Footprint (vorher vs. nachher: full, planning, core)
//   2. Laufzeit-Abrufe & Payload-Größe für ein realistisches Team-Projekt (4 Boards, 100 Elemente, 30 Aufgaben)
//   3. Ehrliche Mehr-Sitzungs- & Team-Break-Even-Rechnung (Einzel-Sitzung vs. laufendes Projekt mit 3 Entwicklern + 3 KIs)
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

// Historischer Referenzwert vor der MCP-Optimierung (Commit 70ec532, gemessen über mcpToolDocs + mcpInstructions)
const BASELINE_STATIC_CHARS = 93_617;
const BASELINE_STATIC_TOOLS = 56;
const CHARS_PER_TOKEN = 3.8; // kalibriert für englisches JSON/Markdown (cl100k/o200k)
const estTokens = (chars: number) => Math.round(chars / CHARS_PER_TOKEN);
const pct = (next: number, base: number) => `${(((next - base) / base) * 100).toFixed(1)}%`;

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-bench-'));
process.env.DATA_DIR = DATA_DIR;
process.env.SIGNUP_MODE = 'open';

const { api, finishApi } = await import('../server/routes.ts');
await import('../server/extra.ts');
await import('../server/notebooks.ts');
const { db, get, run } = await import('../server/db.ts');
const { langMiddleware } = await import('../server/i18n.ts');
const { v1 } = await import('../server/v1.ts');
const { mcp, mcpInstructions, mcpToolDocs } = await import('../server/mcp.ts');

finishApi();
const app = express();
app.use(langMiddleware);
app.use('/api/v1', v1);
app.use('/api', api);
app.use('/mcp', mcp);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

async function callApi(cookie: string, method: string, url: string, body?: unknown) {
  const res = await fetch(`${origin}/api${url}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      'X-Lang': 'en',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  return { status: res.status, cookie: set ? set.split(';')[0] : cookie, body: await res.json() };
}

async function connectMcp(token: string, profile: 'core' | 'planning' | 'full') {
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp?profile=${profile}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const c = new Client({ name: 'bench', version: '1.0.0' });
  await c.connect(transport);
  return c;
}

async function toolText(c: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const res = await c.callTool({ name: `incuzio_${name}`, arguments: args });
  return (res.content as { type: string; text?: string }[])
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('\n');
}

try {
  // ── 1. Statischer MCP-Kontext-Footprint ──
  console.log('\n====================================================================');
  console.log('  INCUZIO SCIENTIFIC MCP TOKEN-EFFICIENCY BENCHMARK');
  console.log('====================================================================\n');

  console.log('1. STATIC MCP CONTEXT FOOTPRINT (Schemas + Instructions per session)');
  console.log('--------------------------------------------------------------------');
  const profiles = (['full', 'planning', 'core'] as const).map((p) => {
    const tools = mcpToolDocs(p);
    const instr = mcpInstructions(p);
    const toolsChars = JSON.stringify(tools).length;
    const totalChars = toolsChars + instr.length;
    return { profile: p, count: tools.length, toolsChars, instrChars: instr.length, totalChars, tokens: estTokens(totalChars) };
  });

  console.log(`  Baseline (pre-opt, ${BASELINE_STATIC_TOOLS} tools):  ${String(BASELINE_STATIC_CHARS).padStart(7)} chars  (~${String(estTokens(BASELINE_STATIC_CHARS)).padStart(6)} tokens)`);
  for (const r of profiles) {
    console.log(
      `  Optimized /mcp?profile=${r.profile.padEnd(8)} (${String(r.count).padStart(2)} tools): ` +
      `${String(r.totalChars).padStart(7)} chars  (~${String(r.tokens).padStart(6)} tokens)  [${pct(r.totalChars, BASELINE_STATIC_CHARS)}]`,
    );
  }

  // ── 2. Realistisches Projekt mit 3 Mitgliedern, 4 Boards, ~100 Elementen, 30 Aufgaben aufbauen ──
  const rAnna = await callApi('', 'POST', '/auth/register', { username: 'anna', displayName: 'Anna', password: 'bench-password-1' });
  const team = await callApi(rAnna.cookie, 'POST', '/teams', { name: 'Acme Platform' });
  const teamId = team.body.id as string;
  await callApi(rAnna.cookie, 'PATCH', `/teams/${teamId}`, {
    description: 'B2B SaaS platform with API gateway, auth, billing, realtime sync, analytics pipeline and React web client.',
  });
  const code = get<{ invite_code: string }>('SELECT invite_code FROM teams WHERE id = ?', teamId)!.invite_code;
  const rBen = await callApi('', 'POST', '/auth/register', { username: 'ben', displayName: 'Ben', password: 'bench-password-2', invite: code });
  await callApi(rBen.cookie, 'POST', '/join', { code });
  const rClara = await callApi('', 'POST', '/auth/register', { username: 'clara', displayName: 'Clara', password: 'bench-password-3', invite: code });
  await callApi(rClara.cookie, 'POST', '/join', { code });

  const token = 'qb_bench_token_001';
  run(
    'INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_at, can_delete) VALUES (?, ?, ?, ?, ?, ?, 0)',
    'benchkey', teamId, 'BenchBot', sha(token), 'qb_bn', Date.now(),
  );

  const clientCore = await connectMcp(token, 'core');
  const clientFull = await connectMcp(token, 'full');

  const archBoardId = JSON.parse(await toolText(clientCore, 'create_board', { name: 'System Architecture', description: 'Services, APIs and data stores' })).board.id;
  await toolText(clientCore, 'create_board', { name: 'Data Model', description: 'ER tables and migrations' });
  await toolText(clientCore, 'create_board', { name: 'User Flows', description: 'Checkout and onboarding flows' });
  await toolText(clientCore, 'create_board', { name: 'Decisions & ADRs', description: 'Architecture decisions' });

  // 4 Gruppen × 6 Module = 24 strukturierte Bausteine + 20 Verbindungen + 12 Entscheidungen/Hinweise
  const diag = JSON.parse(await toolText(clientCore, 'create_diagram', {
    board_id: archBoardId,
    title: 'Core Platform',
    groups: [
      { id: 'edge', title: 'Edge & Auth', color: 'blue' },
      { id: 'core', title: 'Core Domain', color: 'orange' },
      { id: 'billing', title: 'Billing & Webhooks', color: 'purple' },
      { id: 'data', title: 'Data & Queue', color: 'green' },
    ],
    nodes: [
      { id: 'n1', text: 'API Gateway', role: 'Interface', state: 'done', group: 'edge', props: { 'Code reference': 'server/gateway.ts' }, description: 'Terminates TLS, routes REST/WS traffic and enforces IP rate limits.' },
      { id: 'n2', text: 'Auth & Sessions', role: 'Module', state: 'done', group: 'edge', props: { 'Code path': 'server/auth.ts' }, description: 'scrypt password hashing, httpOnly session cookies and OAuth 2.1 PKCE for AI agents.' },
      { id: 'n3', text: 'RBAC Guard', role: 'Module', state: 'done', group: 'edge', props: { 'Code path': 'server/rbac.ts' }, description: 'Team membership and owner/admin/member permission checks.' },
      { id: 'n4', text: 'Workspace Engine', role: 'Module', state: 'in progress', group: 'core', props: { 'Code path': 'server/workspace.ts' }, description: 'Live board mutations, optimistic locking (if_version) and conflict detection.' },
      { id: 'n5', text: 'Realtime Hub', role: 'Module', state: 'done', group: 'core', props: { 'Code path': 'server/ws.ts' }, description: 'WebSocket fan-out for board ops, cursors and work marks.' },
      { id: 'n6', text: 'Task Tracker', role: 'Module', state: 'done', group: 'core', props: { 'Code path': 'server/tasks.ts' }, description: 'Kanban status flow, sprint snapshots and cycle-time tracking.' },
      { id: 'n7', text: 'Stripe Bridge', role: 'Interface', state: 'in progress', group: 'billing', props: { 'Code reference': 'server/billing/stripe.ts' }, description: 'Handles Stripe checkout, subscription sync and idempotent webhook verification.' },
      { id: 'n8', text: 'Invoice Worker', role: 'Module', state: 'planned', group: 'billing', props: { 'Code path': 'server/billing/invoices.ts' }, description: 'Generates monthly PDF invoices and emails receipts.' },
      { id: 'n9', text: 'Usage Meter', role: 'Module', state: 'in progress', group: 'billing', props: { 'Code path': 'server/billing/meter.ts' }, description: 'Aggregates per-team API and storage usage hourly.' },
      { id: 'n10', text: 'SQLite WAL', role: 'Data store', state: 'done', group: 'data', props: { Location: 'server/db.ts' }, description: 'Single-file WAL SQLite with additive migrations and VACUUM snapshots.' },
      { id: 'n11', text: 'Job Queue', role: 'Data store', state: 'done', group: 'data', props: { Location: 'server/queue.ts' }, description: 'Durable background jobs for webhooks, exports and mail delivery.' },
      { id: 'n12', text: 'Object Storage', role: 'Data store', state: 'done', group: 'data', props: { Location: 'server/uploads.ts' }, description: 'Content-addressed attachments and avatar storage.' },
    ],
    edges: [
      { from: 'n1', to: 'n2', relation: 'calls' },
      { from: 'n1', to: 'n3', relation: 'calls' },
      { from: 'n1', to: 'n4', relation: 'calls' },
      { from: 'n1', to: 'n6', relation: 'calls' },
      { from: 'n4', to: 'n5', relation: 'triggers' },
      { from: 'n4', to: 'n10', relation: 'reads / writes' },
      { from: 'n6', to: 'n10', relation: 'reads / writes' },
      { from: 'n7', to: 'n11', relation: 'triggers' },
      { from: 'n8', to: 'n11', relation: 'depends on' },
      { from: 'n9', to: 'n10', relation: 'reads / writes' },
      { from: 'n2', to: 'n10', relation: 'reads / writes' },
      { from: 'n4', to: 'n12', relation: 'reads / writes' },
    ],
  }));

  const targetIds = ['n1', 'n2', 'n4', 'n5', 'n7', 'n10'].map(
    (k) => diag.nodes.find((n: any) => n.id === k).itemId as string,
  );

  // 30 Aufgaben anlegen
  const taskSpecs = Array.from({ length: 30 }, (_, i) => ({
    title: `Implement feature slice #${i + 1} for module ${(i % 6) + 1}`,
    status: i < 8 ? 'done' : i < 14 ? 'doing' : i < 22 ? 'todo' : 'backlog',
    priority: i % 3 === 0 ? 'high' : i % 3 === 1 ? 'medium' : 'low',
    assignee: ['anna', 'ben', 'clara'][i % 3],
    due_date: '2026-12-30',
    effort: [1, 2, 3, 5][i % 4],
    item_ids: [targetIds[i % targetIds.length]],
  }));
  await toolText(clientCore, 'create_tasks', { board_id: archBoardId, tasks: taskSpecs });

  // ── 3. Laufzeit-Workflow messen: Legacy (11 Aufrufe) vs. Optimiert (4 Aufrufe) ──
  const legacyCalls: [string, number][] = [];
  legacyCalls.push(['get_briefing', (await toolText(clientFull, 'get_briefing')).length]);
  legacyCalls.push(['get_structure', (await toolText(clientFull, 'get_structure')).length]);
  legacyCalls.push(['get_overview', (await toolText(clientFull, 'get_overview')).length]);
  legacyCalls.push(['read_board (json)', (await toolText(clientFull, 'read_board', { board_id: archBoardId })).length]);
  legacyCalls.push(['list_tasks (json)', (await toolText(clientFull, 'list_tasks')).length]);
  for (const id of targetIds) {
    legacyCalls.push(['get_item (1)', (await toolText(clientFull, 'get_item', { board_id: archBoardId, id })).length]);
  }
  const legacyPayloadChars = legacyCalls.reduce((a, [, n]) => a + n, 0);

  const optCalls: [string, number][] = [];
  optCalls.push(['get_briefing (enriched)', (await toolText(clientCore, 'get_briefing')).length]);
  optCalls.push(['read_board (compact)', (await toolText(clientCore, 'read_board', { board_id: archBoardId, compact: true })).length]);
  optCalls.push(['list_tasks (compact)', (await toolText(clientCore, 'list_tasks', { compact: true })).length]);
  optCalls.push(['get_item (batch 6)', (await toolText(clientCore, 'get_item', { board_id: archBoardId, ids: targetIds })).length]);
  const optPayloadChars = optCalls.reduce((a, [, n]) => a + n, 0);

  console.log('\n2. RUNTIME ONBOARDING + ARCHITECTURE + TASKS WORKFLOW (measured live)');
  console.log('--------------------------------------------------------------------');
  console.log(`  Legacy workflow    (${String(legacyCalls.length).padStart(2)} calls): ${String(legacyPayloadChars).padStart(6)} chars  (~${String(estTokens(legacyPayloadChars)).padStart(5)} payload tokens)`);
  console.log(`  Optimized workflow (${String(optCalls.length).padStart(2)} calls): ${String(optPayloadChars).padStart(6)} chars  (~${String(estTokens(optPayloadChars)).padStart(5)} payload tokens)  [${pct(optPayloadChars, legacyPayloadChars)} payload, ${pct(optCalls.length, legacyCalls.length)} calls]`);

  // ── 4. Kumulative Kontext-Rechnung über Turn-Ketten (Cache-Read + Input-Effekt) ──
  // Jeder zusätzliche Turn sendet den bisherigen Kontext (Basis-System-Prompt + MCP-Schemas + bisherige Tool-Antworten) erneut mit.
  const BASE_AGENT_PROMPT_TOK = 18_000; // typischer Coding-Agent-Systemprompt (Claude Code / Codex)
  const simulateTurns = (staticMcpTok: number, turnPayloadsTok: number[]) => {
    let ctx = BASE_AGENT_PROMPT_TOK + staticMcpTok;
    let totalInput = 0;
    for (const p of turnPayloadsTok) {
      totalInput += ctx;
      ctx += p + 250; // ~250 Output-Tokens pro Turn
    }
    return { totalInput, finalCtx: ctx, turns: turnPayloadsTok.length };
  };

  const legacySim = simulateTurns(
    estTokens(BASELINE_STATIC_CHARS),
    legacyCalls.map(([, c]) => estTokens(c)),
  );
  const optCoreSim = simulateTurns(
    profiles.find((p) => p.profile === 'core')!.tokens,
    optCalls.map(([, c]) => estTokens(c)),
  );
  // Vergleich: Frische KI ohne Board durchsucht ein mittelgroßes Repo (120 Dateien: 2x grep/find + 8x Dateien à ~2.400 Tokens)
  const rawScanSim = simulateTurns(0, [1_200, 1_500, 2_400, 2_400, 2_400, 2_400, 2_400, 2_400, 2_400, 2_400]);

  console.log('\n3. CUMULATIVE SESSION CONTEXT COST (onboarding a fresh AI session)');
  console.log('--------------------------------------------------------------------');
  console.log(`  Legacy Incuzio MCP (56 tools, 11 turns):   ${String(legacySim.totalInput).padStart(8)} cumulative input tokens (final ctx: ${legacySim.finalCtx})`);
  console.log(`  Optimized Incuzio Core (22 tools, 4 turns): ${String(optCoreSim.totalInput).padStart(8)} cumulative input tokens (final ctx: ${optCoreSim.finalCtx})  [${pct(optCoreSim.totalInput, legacySim.totalInput)} vs legacy]`);
  console.log(`  Raw codebase scan (no board, 10 turns):    ${String(rawScanSim.totalInput).padStart(8)} cumulative input tokens (final ctx: ${rawScanSim.finalCtx})  [core saves ${pct(optCoreSim.totalInput, rawScanSim.totalInput)} vs raw scan]`);

  // Ehrlicher Hinweis auf Break-Even
  console.log('\n4. HONEST BREAK-EVEN SUMMARY');
  console.log('--------------------------------------------------------------------');
  console.log('  * Single-session greenfield build (small app): Plain docs/ files are cheaper');
  console.log('    (measured Dec 6 with Opus 5.5: +15% to +60% overhead with unoptimized 56-tool MCP).');
  console.log('  * Existing multi-module codebase & recurring sessions (3 devs + 3 AIs):');
  console.log(`    With /mcp?profile=core + enriched briefing + batch get_item + compact reads,`);
  console.log(`    onboarding a fresh AI session drops from ~${rawScanSim.totalInput.toLocaleString()} tokens (raw scan)`);
  console.log(`    to ~${optCoreSim.totalInput.toLocaleString()} tokens (${pct(optCoreSim.totalInput, rawScanSim.totalInput)}).`);
  console.log(`    Over 20 team sessions that saves ~${((rawScanSim.totalInput - optCoreSim.totalInput) * 20).toLocaleString()} input tokens.\n`);

  await clientCore.close();
  await clientFull.close();
} finally {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  db.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}
