import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import type http from 'node:http';
import { nanoid } from 'nanoid';
import { all, get, run, tx } from './db.ts';
import { sameOrigin, userFromCookies } from './auth.ts';
import type { UserRow } from './auth.ts';
import { trackItems } from './activity.ts';
import type { ItemStats } from './activity.ts';
import { langOf } from './i18n.ts';
import type { Lang } from './i18n.ts';
import { ITEM_TYPES } from '../shared/types.ts';
import type { Item, ItemPatch, Op, Peer } from '../shared/types.ts';

interface Client {
  ws: WebSocket;
  cid: string;
  uid: string;
  name: string;
  color: string;
  teams: Set<string>;
  boardId: string | null;
  boardTeam: string | null;
  alive: boolean;
  /** Interface language of this connection (?lang= in the URL) – for the stored sentence of board changes (trackItems) */
  lang: Lang;
}

const MAX_ITEMS_PER_BOARD = 8000;
const MAX_DATA_BYTES = 400_000;
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

const boardRooms = new Map<string, Set<Client>>();
const teamRooms = new Map<string, Set<Client>>();

const isMember = (teamId: string, uid: string) =>
  !!get('SELECT 1 AS ok FROM team_members WHERE team_id = ? AND user_id = ?', teamId, uid);

function send(c: Client, msg: unknown) {
  if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
}
function broadcast(room: Set<Client> | undefined, msg: unknown, except?: Client) {
  if (!room) return;
  const raw = JSON.stringify(msg);
  for (const c of room) if (c !== except && c.ws.readyState === 1) c.ws.send(raw);
}

/** Sagt allen verbundenen Team-Mitgliedern, dass sich etwas geändert hat (sie laden dann neu). */
export function notifyTeam(teamId: string, what: 'team' | 'boards' | 'members' | 'tasks' | 'activity' | 'marks' | 'ai' | 'code' | 'reports') {
  broadcast(teamRooms.get(teamId), { t: 'team', team: teamId, what });
}

/** Nachricht an alle, die gerade in einem Bereich sind (z. B. „Thread hat sich geändert“). */
export function broadcastBoard(boardId: string, msg: unknown) {
  broadcast(boardRooms.get(boardId), msg);
}

/** Entfernt einen Nutzer aus allen Live-Räumen eines Teams (z. B. nach dem Rauswurf). */
export function kickUser(teamId: string, uid: string) {
  for (const c of [...(teamRooms.get(teamId) ?? [])]) {
    if (c.uid !== uid) continue;
    teamRooms.get(teamId)?.delete(c);
    c.teams.delete(teamId);
    if (c.boardTeam === teamId) leaveBoard(c);
    send(c, { t: 'kicked', team: teamId });
  }
}

/** Schließt den Live-Raum eines gelöschten Bereichs. */
export function closeBoard(boardId: string) {
  const room = boardRooms.get(boardId);
  if (!room) return;
  for (const c of room) {
    c.boardId = null;
    c.boardTeam = null;
    send(c, { t: 'gone', board: boardId });
  }
  boardRooms.delete(boardId);
}

function peersOf(boardId: string): Peer[] {
  return [...(boardRooms.get(boardId) ?? [])].map((c) => ({ cid: c.cid, uid: c.uid, name: c.name, color: c.color }));
}

function leaveBoard(c: Client) {
  const id = c.boardId;
  if (!id) return;
  c.boardId = null;
  c.boardTeam = null;
  const room = boardRooms.get(id);
  if (!room) return;
  room.delete(c);
  if (room.size === 0) boardRooms.delete(id);
  else broadcast(room, { t: 'peers', peers: peersOf(id) });
}

function cleanItem(raw: any): Item | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null;
  if (!ITEM_TYPES.includes(raw.type)) return null;
  const n = ['x', 'y', 'w', 'h', 'z'].map((k) => Number(raw[k]));
  if (n.some((v) => !Number.isFinite(v))) return null;
  const data = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : {};
  if (JSON.stringify(data).length > MAX_DATA_BYTES) return null;
  return {
    id: raw.id, type: raw.type, x: n[0], y: n[1], w: Math.max(1, n[2]), h: Math.max(1, n[3]), z: n[4], data,
    by: typeof raw.by === 'string' && ID_RE.test(raw.by) ? raw.by : null,
  };
}

/** Prüft und speichert Änderungen; gibt die tatsächlich angewendeten zurück – plus eine Zählung fürs Protokoll. */
/** Daten-Felder, deren Änderung den Inhalt nicht berührt: Lage von Linien, Zähler, Prüfvermerk, Herkunft. */
const NOT_CONTENT = new Set(['a', 'b', 'pts', 'bends', 'cc', 'tc', 'verified', 'aiEdit', 'bw', 'bh']);
/** Ändert dieser Patch den Inhalt eines Elements (nicht nur Lage, Größe oder Reihenfolge)? */
export const touchesContent = (data: unknown) => !!data && typeof data === 'object' && Object.keys(data).some((k) => !NOT_CONTENT.has(k));

function persist(boardId: string, ops: unknown[], uid: string | null, actor: string | null = null): { applied: Op[]; stats: ItemStats } {
  const applied: Op[] = [];
  const stats: ItemStats = { added: [], edited: [], deleted: [] };
  const now = Date.now();
  tx(() => {
    let count = -1;
    for (const raw of ops as any[]) {
      if (!raw || typeof raw !== 'object') continue;
      if (raw.op === 'put') {
        const item = cleanItem(raw.item);
        if (!item) continue;
        if (count < 0) count = get<{ n: number }>('SELECT COUNT(*) AS n FROM items WHERE board_id = ?', boardId)!.n;
        const exists = !!get('SELECT 1 AS ok FROM items WHERE board_id = ? AND id = ?', boardId, item.id);
        if (!exists && count >= MAX_ITEMS_PER_BOARD) continue;
        if (!exists) count++;
        item.by = item.by ?? uid;
        run(
          `INSERT INTO items (board_id, id, type, x, y, w, h, z, data, created_by, updated_at, content_at, content_by, content_actor)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (board_id, id) DO UPDATE SET
             type = excluded.type, x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h,
             z = excluded.z, data = excluded.data, updated_at = excluded.updated_at,
             content_at = excluded.content_at, content_by = excluded.content_by, content_actor = excluded.content_actor`,
          boardId, item.id, item.type, item.x, item.y, item.w, item.h, item.z, JSON.stringify(item.data), item.by, now, now, uid, actor,
        );
        applied.push({ op: 'put', item });
        if (exists) stats.edited.push(item.id);
        else stats.added.push({ id: item.id, type: item.type });
      } else if (raw.op === 'patch') {
        if (typeof raw.id !== 'string' || !ID_RE.test(raw.id) || !raw.patch || typeof raw.patch !== 'object') continue;
        const row = get<any>('SELECT type, x, y, w, h, z, data FROM items WHERE board_id = ? AND id = ?', boardId, raw.id);
        if (!row) continue;
        const patch: ItemPatch = {};
        for (const k of ['x', 'y', 'w', 'h', 'z'] as const) {
          if (raw.patch[k] === undefined) continue;
          const v = Number(raw.patch[k]);
          if (Number.isFinite(v)) patch[k] = k === 'w' || k === 'h' ? Math.max(1, v) : v;
        }
        let dataJson: string = row.data;
        if (raw.patch.data && typeof raw.patch.data === 'object' && !Array.isArray(raw.patch.data)) {
          const merged = { ...JSON.parse(row.data), ...raw.patch.data };
          const json = JSON.stringify(merged);
          if (json.length <= MAX_DATA_BYTES) {
            dataJson = json;
            patch.data = raw.patch.data;
          }
        }
        const content = touchesContent(patch.data);
        run(
          `UPDATE items SET x = ?, y = ?, w = ?, h = ?, z = ?, data = ?, updated_at = ?,
             content_at = CASE WHEN ? = 1 THEN ? ELSE content_at END,
             content_by = CASE WHEN ? = 1 THEN ? ELSE content_by END,
             content_actor = CASE WHEN ? = 1 THEN ? ELSE content_actor END
           WHERE board_id = ? AND id = ?`,
          patch.x ?? row.x, patch.y ?? row.y, patch.w ?? row.w, patch.h ?? row.h, patch.z ?? row.z, dataJson, now,
          content ? 1 : 0, now, content ? 1 : 0, uid, content ? 1 : 0, actor,
          boardId, raw.id,
        );
        applied.push({ op: 'patch', id: raw.id, patch });
        // Verbindungslinien folgen ihren Objekten automatisch – das ist keine eigene „Bearbeitung“
        const follows = row.type === 'line' && !patch.data?.color && (patch.data?.a !== undefined || patch.data?.b !== undefined || patch.x !== undefined);
        if (!follows) stats.edited.push(raw.id);
      } else if (raw.op === 'del') {
        if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) continue;
        const row = get<{ type: string }>('SELECT type FROM items WHERE board_id = ? AND id = ?', boardId, raw.id);
        if (!row) continue;
        run('DELETE FROM items WHERE board_id = ? AND id = ?', boardId, raw.id);
        applied.push({ op: 'del', id: raw.id });
        stats.deleted.push({ id: raw.id, type: row.type });
      }
    }
    run('UPDATE boards SET updated_at = ? WHERE id = ?', now, boardId);
  });
  return { applied, stats };
}

/**
 * Änderungen im Namen eines Menschen, die der Server ausführt (z. B. KI-Änderung rückgängig machen, Prüfvermerk setzen):
 * Herkunft ist die Person, kein KI-Stempel. Gehen live an alle im Bereich.
 */
export function userOps(boardId: string, ops: Op[], userId: string): Op[] {
  const { applied } = persist(boardId, ops, userId, null);
  if (applied.length) broadcast(boardRooms.get(boardId), { t: 'ops', ops: applied });
  return applied;
}

/** Änderungen, die der Server selbst anstößt (API-Upload, Zähler für Kommentare …) – gehen an alle im Bereich. */
export function serverOps(
  boardId: string, ops: Op[], track?: { teamId: string; actor: string; userId?: string | null; lang?: string | null },
): Op[] {
  // Inhalte von KIs und Skripten bekommen einen Zeitstempel: bis ein Mensch sie prüft, gelten sie als ungeprüft
  if (track) {
    const at = Date.now();
    ops = ops.map((op) => (op.op === 'put' ? { ...op, item: { ...op.item, data: { ...op.item.data, aiEdit: at } } }
      : op.op === 'patch' && touchesContent(op.patch.data) ? { ...op, patch: { ...op.patch, data: { ...op.patch.data, aiEdit: at } } } : op));
  }
  const { applied, stats } = persist(boardId, ops, track?.userId ?? null, track?.actor ?? null);
  if (applied.length) broadcast(boardRooms.get(boardId), { t: 'ops', ops: applied });
  // Mit `track` landen die Änderungen (gebündelt) im Aktivitäts-Protokoll, z. B. als „Claude (für Mia)“
  // (gespeichert in der Sprache des Werkzeug-Aufrufs, angezeigt in der Sprache des Betrachters)
  if (track) trackItems(track.teamId, boardId, null, track.actor, stats, track.lang);
  return applied;
}

function loadItems(boardId: string): Item[] {
  return all<any>('SELECT id, type, x, y, w, h, z, data, created_by FROM items WHERE board_id = ?', boardId).map((r) => ({
    id: r.id, type: r.type, x: r.x, y: r.y, w: r.w, h: r.h, z: r.z, data: JSON.parse(r.data), by: r.created_by,
  }));
}

function onMessage(c: Client, msg: any) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.t) {
    case 'sub': {
      const teamId = String(msg.team || '');
      if (!ID_RE.test(teamId) || !isMember(teamId, c.uid)) return;
      c.teams.add(teamId);
      if (!teamRooms.has(teamId)) teamRooms.set(teamId, new Set());
      teamRooms.get(teamId)!.add(c);
      break;
    }
    case 'unsub': {
      const teamId = String(msg.team || '');
      c.teams.delete(teamId);
      teamRooms.get(teamId)?.delete(c);
      break;
    }
    case 'join': {
      const boardId = String(msg.board || '');
      if (!ID_RE.test(boardId)) return;
      const board = get<{ team_id: string }>('SELECT team_id FROM boards WHERE id = ?', boardId);
      if (!board || !isMember(board.team_id, c.uid)) {
        send(c, { t: 'gone', board: boardId });
        return;
      }
      leaveBoard(c);
      c.boardId = boardId;
      c.boardTeam = board.team_id;
      if (!boardRooms.has(boardId)) boardRooms.set(boardId, new Set());
      const room = boardRooms.get(boardId)!;
      room.add(c);
      send(c, { t: 'init', board: boardId, cid: c.cid, items: loadItems(boardId) });
      broadcast(room, { t: 'peers', peers: peersOf(boardId) });
      break;
    }
    case 'leave':
      leaveBoard(c);
      break;
    case 'ops': {
      if (!c.boardId || !Array.isArray(msg.ops) || msg.ops.length > 2000) return;
      // Mitgliedschaft kann sich seit dem Beitritt geändert haben
      if (!c.boardTeam || !isMember(c.boardTeam, c.uid)) return;
      const { applied, stats } = persist(c.boardId, msg.ops, c.uid);
      if (applied.length) broadcast(boardRooms.get(c.boardId), { t: 'ops', ops: applied }, c);
      trackItems(c.boardTeam, c.boardId, c.uid, c.name, stats, c.lang);
      break;
    }
    case 'cur': {
      if (!c.boardId) return;
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      broadcast(boardRooms.get(c.boardId), { t: 'cur', c: c.cid, x, y }, c);
      break;
    }
  }
}

export function attachWs(server: http.Server, prod: boolean) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const clients = new Set<Client>();

  server.on('upgrade', (req, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch { /* ungültige URL */ }
    if (pathname !== '/ws') {
      // Im Dev-Modus gehört alles andere dem Vite-HMR-Socket
      if (prod) socket.destroy();
      return;
    }
    const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    const user: UserRow | null = sameOrigin(req.headers.origin, host) ? userFromCookies(req.headers.cookie) : null;
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const c: Client = {
        ws, cid: nanoid(8), uid: user.id, name: user.display_name, color: user.color,
        teams: new Set(), boardId: null, boardTeam: null, alive: true, lang: langOf(req),
      };
      ws.on('pong', () => (c.alive = true));
      ws.on('message', (raw) => {
        try {
          onMessage(c, JSON.parse(raw.toString()));
        } catch (err) {
          console.error('[ws] Fehler bei Nachricht:', err);
        }
      });
      ws.on('close', () => {
        leaveBoard(c);
        for (const t of c.teams) teamRooms.get(t)?.delete(c);
        clients.delete(c);
      });
      ws.on('error', () => ws.terminate());
      clients.add(c);
    });
  });

  setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, 30_000).unref();
}
