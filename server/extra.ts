// Zusatz-Routen: Threads an Board-Elementen, Aufgaben-Verknüpfungen, Aktivität, Integrationen.
import crypto from 'node:crypto';
import { nanoid } from 'nanoid';
import { all, get, run } from './db.ts';
import { act, api, auth, boardRow, fail, me, param, requireAdmin, requireMember, str } from './routes.ts';
import { broadcastBoard, notifyTeam, serverOps } from './ws.ts';
import { activityTextOf, COLORS, DISCORD_WEBHOOK_RE, itemText, postDiscord, t18 } from './activity.ts';
import { aiSettings } from './ai-config.ts';
import { codeChanges, codeRefs, reposOf } from './github.ts';
import { getStructure } from './structure.ts';
import { itemCodeRefs } from '../shared/code-ref.ts';
import { tr } from './i18n.ts';
import { ACTIVITY_CATEGORIES } from '../shared/types.ts';
import type { Activity, ActivityCategory, ApiTokenInfo, Integrations, ItemThread } from '../shared/types.ts';

function itemRow(boardId: string, itemId: string) {
  const r = get<{ type: string; data: string }>('SELECT type, data FROM items WHERE board_id = ? AND id = ?', boardId, itemId);
  if (!r) fail(404, 'server-errors:item.gone');
  return { type: r!.type, data: JSON.parse(r!.data) as Record<string, any> };
}

/** Hält die kleinen Zähler am Element aktuell (Kommentare, verknüpfte Aufgaben) – sichtbar für alle im Bereich. */
export function syncCounters(boardId: string, itemId: string) {
  const cc = get<{ n: number }>('SELECT COUNT(*) AS n FROM comments WHERE board_id = ? AND item_id = ?', boardId, itemId)!.n;
  const tc = get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE r.board_id = ? AND r.item_id = ?',
    boardId, itemId,
  )!.n;
  serverOps(boardId, [{ op: 'patch', id: itemId, patch: { data: { cc, tc } } }]);
  broadcastBoard(boardId, { t: 'thread', item: itemId });
}

// ───────────────────────── Threads ─────────────────────────

api.get('/boards/:boardId/items/:itemId/thread', auth, (req, res) => {
  const { board } = boardRow(param(req, 'boardId'), res);
  const itemId = param(req, 'itemId');
  const thread: ItemThread = {
    comments: all<any>(
      `SELECT c.id, c.user_id, c.text, c.created_at, c.author, u.display_name, u.color
       FROM comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.board_id = ? AND c.item_id = ? ORDER BY c.created_at`,
      board.id, itemId,
    ).map((c) => ({
      id: c.id, userId: c.user_id, name: c.display_name ?? c.author ?? tr(req.lang, 'server-errors:common.unknownPerson'), color: c.color ?? '#8b90a0', text: c.text,
      createdAt: c.created_at,
    })),
    tasks: all<any>(
      `SELECT t.id, t.title, t.status, t.assignee_id FROM task_refs r JOIN tasks t ON t.id = r.task_id
       WHERE r.board_id = ? AND r.item_id = ? ORDER BY r.created_at`,
      board.id, itemId,
    ).map((t) => ({ id: t.id, title: t.title, status: t.status, assigneeId: t.assignee_id })),
  };
  const o = get<any>(
    `SELECT i.content_at, COALESCE(i.content_actor, cu.display_name) AS changed_by, au.display_name AS created_by
     FROM items i LEFT JOIN users cu ON cu.id = i.content_by LEFT JOIN users au ON au.id = i.created_by
     WHERE i.board_id = ? AND i.id = ?`, board.id, itemId,
  );
  if (o) thread.origin = { createdBy: o.created_by ?? null, changedBy: o.changed_by ?? null, changedAt: o.content_at ?? null };
  // Code-Verweise: gibt es die Dateien noch, und hat sich ihr Code seit der Prüfung geändert? (GitHub-Anbindung)
  const row = get<{ data: string }>('SELECT data FROM items WHERE board_id = ? AND id = ?', board.id, itemId);
  if (row) {
    const d = JSON.parse(row.data);
    // Je Verweis mit seiner Herkunft: Feld (zum Festlegen des Repos) und Repo einer Code-Karte als Hinweis
    const refs = itemCodeRefs(getStructure(board.team_id, req.lang).structure, d);
    if (refs.length) {
      const verifiedAt = typeof d.verified?.at === 'number' ? d.verified.at : 0;
      const inp = refs.map((r) => ({ ref: r.raw, repo: r.repo }));
      const multi = reposOf(board.team_id).length > 1;
      thread.code = {
        refs: codeRefs(board.team_id, inp).map((x, i) => (multi ? { ...x, field: refs[i].field } : x)),
        changed: verifiedAt ? codeChanges(board.team_id, inp, verifiedAt) : null,
      };
    }
  }
  res.json(thread);
});

api.post('/boards/:boardId/items/:itemId/comments', auth, (req, res) => {
  const { board } = boardRow(param(req, 'boardId'), res);
  const itemId = param(req, 'itemId');
  const item = itemRow(board.id, itemId);
  const text = str(req.body?.text, 2000);
  if (!text) fail(400, 'server-errors:comment.empty');
  run(
    'INSERT INTO comments (id, board_id, item_id, user_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    nanoid(12), board.id, itemId, me(res).id, text, Date.now(),
  );
  syncCounters(board.id, itemId);
  const short = text.length > 160 ? text.slice(0, 157) + '…' : text;
  act(res, board.team_id, 'comments', 'comment.added', t18('server-content:activity.commentAdded', { item: itemText(item), board: board.name, text: short }), {
    boardId: board.id, meta: { itemId }, path: `/t/${board.team_id}/b/${board.id}?item=${itemId}`, color: COLORS.info,
  });
  res.json({ ok: true });
});

api.delete('/comments/:commentId', auth, (req, res) => {
  const c = get<any>(
    'SELECT c.*, b.team_id FROM comments c JOIN boards b ON b.id = c.board_id WHERE c.id = ?', param(req, 'commentId'),
  );
  if (!c) fail(404, 'server-errors:comment.notFound');
  const role = requireMember(c.team_id, res);
  if (c.user_id !== me(res).id && role === 'member') fail(403, 'server-errors:comment.ownOnly');
  run('DELETE FROM comments WHERE id = ?', c.id);
  syncCounters(c.board_id, c.item_id);
  res.json({ ok: true });
});

// ───────────────────────── Aufgaben an Elemente hängen ─────────────────────────

api.post('/boards/:boardId/items/:itemId/tasks', auth, (req, res) => {
  const { board } = boardRow(param(req, 'boardId'), res);
  const itemId = param(req, 'itemId');
  const item = itemRow(board.id, itemId);
  const task = get<any>('SELECT id, title FROM tasks WHERE id = ? AND team_id = ?', str(req.body?.taskId, 40), board.team_id);
  if (!task) fail(404, 'server-errors:task.notFound');
  const info = run(
    'INSERT OR IGNORE INTO task_refs (task_id, board_id, item_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
    task.id, board.id, itemId, me(res).id, Date.now(),
  );
  syncCounters(board.id, itemId);
  notifyTeam(board.team_id, 'tasks');
  if (Number(info.changes) > 0) {
    act(res, board.team_id, 'tasks', 'task.ref', t18('server-content:activity.taskRef', { item: itemText(item), task: task.title }), {
      boardId: board.id, meta: { taskId: task.id, itemId }, path: `/t/${board.team_id}/b/${board.id}?item=${itemId}`,
    });
  }
  res.json({ ok: true });
});

api.delete('/boards/:boardId/items/:itemId/tasks/:taskId', auth, (req, res) => {
  const { board } = boardRow(param(req, 'boardId'), res);
  const itemId = param(req, 'itemId');
  run('DELETE FROM task_refs WHERE task_id = ? AND board_id = ? AND item_id = ?', param(req, 'taskId'), board.id, itemId);
  if (get('SELECT 1 AS ok FROM items WHERE board_id = ? AND id = ?', board.id, itemId)) syncCounters(board.id, itemId);
  notifyTeam(board.team_id, 'tasks');
  res.json({ ok: true });
});

// ───────────────────────── Aktivität ─────────────────────────

/** Einträge des Protokolls, neueste zuerst. Mit `lang` steht `text` in dieser Sprache (aus meta.i18n, sonst wie gespeichert). */
export function activityRows(
  teamId: string, opts: { limit?: number; before?: number; since?: number; category?: string }, lang?: string | null,
): Activity[] {
  const limit = Math.min(200, Math.max(1, Math.floor(opts.limit || 60)));
  const where = ['a.team_id = ?'];
  const params: (string | number)[] = [teamId];
  if (opts.before) { where.push('a.id < ?'); params.push(opts.before); }
  if (opts.since) { where.push('a.created_at > ?'); params.push(opts.since); }
  if (opts.category && (ACTIVITY_CATEGORIES as readonly string[]).includes(opts.category)) { where.push('a.category = ?'); params.push(opts.category); }
  return all<any>(
    `SELECT a.*, u.color FROM activity a LEFT JOIN users u ON u.id = a.user_id
     WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ${limit}`,
    ...params,
  ).map((a) => {
    const meta = safeJson(a.meta);
    return {
      id: a.id, category: a.category, kind: a.kind, text: lang ? activityTextOf(lang, a.text, meta) : a.text, actor: a.actor,
      userId: a.user_id, color: a.color ?? null, boardId: a.board_id, meta, createdAt: a.created_at,
    };
  });
}
function safeJson(s: string): Record<string, any> {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

api.get('/teams/:teamId/activity', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({
    activity: activityRows(teamId, {
      limit: Number(req.query.limit) || 60,
      before: Number(req.query.before) || undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
    }, req.lang),
  });
});

// ───────────────────────── Integrationen: Discord + API-Schlüssel ─────────────────────────

const maskWebhook = (url: string | null) => {
  const m = url?.match(/^(https:\/\/[^/]+\/api\/webhooks\/\d+)\//);
  return m ? `${m[1]}/…` : null;
};
const tokenInfo = (r: any): ApiTokenInfo => ({
  id: r.id, name: r.name, prefix: r.prefix, createdAt: r.created_at, lastUsedAt: r.last_used_at, canDelete: !!r.can_delete,
});
export function integrationsOf(teamId: string): Integrations {
  const t = get<any>('SELECT discord_webhook, discord_events FROM teams WHERE id = ?', teamId)!;
  let events: ActivityCategory[] = [];
  try {
    events = (JSON.parse(t.discord_events) as string[]).filter((e): e is ActivityCategory =>
      (ACTIVITY_CATEGORIES as readonly string[]).includes(e));
  } catch { /* leer */ }
  return {
    discordWebhook: maskWebhook(t.discord_webhook),
    discordEvents: events,
    tokens: all('SELECT * FROM api_tokens WHERE team_id = ? ORDER BY created_at', teamId).map(tokenInfo),
    claude: aiSettings(teamId),
  };
}

api.get('/teams/:teamId/integrations', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  res.json(integrationsOf(teamId));
});

api.put('/teams/:teamId/integrations/discord', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const body = req.body ?? {};
  if (body.webhook !== undefined) {
    const url = typeof body.webhook === 'string' ? body.webhook.trim() : '';
    if (url && !DISCORD_WEBHOOK_RE.test(url)) {
      fail(400, 'server-errors:integrations.discordInvalid');
    }
    run('UPDATE teams SET discord_webhook = ? WHERE id = ?', url || null, teamId);
  }
  if (Array.isArray(body.events)) {
    const events = ACTIVITY_CATEGORIES.filter((c) => body.events.includes(c));
    run('UPDATE teams SET discord_events = ? WHERE id = ?', JSON.stringify(events), teamId);
  }
  res.json(integrationsOf(teamId));
});

api.post('/teams/:teamId/integrations/discord/test', auth, async (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const t = get<any>('SELECT name, discord_webhook FROM teams WHERE id = ?', teamId)!;
  if (!t.discord_webhook) fail(400, 'server-errors:integrations.discordMissing');
  const ok = await postDiscord(t.discord_webhook, {
    embeds: [{
      description: tr(req.lang, 'server-errors:integrations.discordTestMessage', { name: `**${me(res).display_name}**` }),
      color: COLORS.accent, footer: { text: t.name }, timestamp: new Date().toISOString(),
    }],
  });
  if (!ok) fail(502, 'server-errors:integrations.discordRejected');
  res.json({ ok: true });
});

api.post('/teams/:teamId/tokens', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const name = str(req.body?.name, 40);
  if (!name) fail(400, 'server-errors:integrations.tokenNameRequired');
  if (get<{ n: number }>('SELECT COUNT(*) AS n FROM api_tokens WHERE team_id = ?', teamId)!.n >= 20) {
    fail(400, 'server-errors:integrations.tokenLimit', { max: 20 });
  }
  const token = 'qb_' + crypto.randomBytes(30).toString('base64url');
  const id = nanoid(12);
  run(
    'INSERT INTO api_tokens (id, team_id, name, token_hash, prefix, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, teamId, name, crypto.createHash('sha256').update(token).digest('hex'), token.slice(0, 9), me(res).id, Date.now(),
  );
  // Der volle Schlüssel wird nur dieses eine Mal ausgeliefert
  res.json({ token, info: tokenInfo(get('SELECT * FROM api_tokens WHERE id = ?', id)) });
});

// Löschen über die API ist je Schlüssel abschaltbar – und von Haus aus aus
api.patch('/teams/:teamId/tokens/:tokenId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  const row = get<any>('SELECT * FROM api_tokens WHERE id = ? AND team_id = ?', param(req, 'tokenId'), teamId);
  if (!row) fail(404, 'server-errors:integrations.tokenNotFound');
  if (typeof req.body?.canDelete === 'boolean') run('UPDATE api_tokens SET can_delete = ? WHERE id = ?', req.body.canDelete ? 1 : 0, row.id);
  res.json({ info: tokenInfo(get('SELECT * FROM api_tokens WHERE id = ?', row.id)) });
});

api.delete('/teams/:teamId/tokens/:tokenId', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireAdmin(teamId, res);
  run('DELETE FROM api_tokens WHERE id = ? AND team_id = ?', param(req, 'tokenId'), teamId);
  res.json({ ok: true });
});
