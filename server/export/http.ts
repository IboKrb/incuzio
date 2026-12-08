// Export eines Bereichs über HTTP: lädt, was der Export braucht (Elemente, Bilder, Kommentare), und schickt die Datei.
// Zwei Zugänge führen hierher: die öffentliche API (GET /api/v1/boards/:boardId/export, mit API-Schlüssel) und die
// Web-App (POST /api/boards/:boardId/export, mit Anmeldung im Browser).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { all, get, UPLOAD_DIR } from '../db.ts';
import { rateLimit } from '../auth.ts';
import { tr } from '../i18n.ts';
import { api, auth, boardRow, fail, ID_RE, me, originOf, param } from '../routes.ts';
import { itemsOf } from '../ai-tools.ts';
import { imageSize } from '../lookup.ts';
import { download } from '../net-guard.ts';
import type { Item } from '../../shared/types.ts';
import { boardJson, EXPORT_FORMATS, exportScope, fileName, MIME, prepareImage, renderBoard } from './render.ts';
import type { CommentEntry, ExportFormat, FileEntry } from './render.ts';
import { imageRefs } from './scene.ts';
import type { ImageRef, SceneImage, ThemeName } from './scene.ts';

/** Was eine Anfrage angeben kann – als Abfrage (?format=…) oder im JSON-Körper. */
export interface ExportParams {
  format?: unknown;
  /** Nur diese Elemente: Liste oder mit Komma getrennt */
  ids?: unknown;
  /** Nur dieser Rahmen mit seinem Inhalt */
  frame?: unknown;
  theme?: unknown;
  scale?: unknown;
  background?: unknown;
}

// ───────── Bilder laden ─────────

const EMBEDDABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']);
/** Größere Dateien bleiben draußen (Platzhalter), ebenso alles über der Gesamtgrenze – ein Export soll den Server nicht lahmlegen. */
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_TOTAL_BYTES = 80 * 1024 * 1024;
/** Bilder aus dem Netz (Link-Vorschau, per Adresse eingebundene Bilder): wenige, kleine, mit kurzer Geduld */
const MAX_REMOTE = 24;
const MAX_REMOTE_BYTES = 8 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 6000;

async function loadImages(teamId: string, refs: ImageRef[], scale: number): Promise<Map<string, SceneImage>> {
  const out = new Map<string, SceneImage>();
  let total = 0;
  const add = async (ref: ImageRef, data: Buffer, mime: string) => {
    if (!EMBEDDABLE.has(mime) || total > MAX_TOTAL_BYTES) return;
    const image = await prepareImage(data, mime, imageSize(data.subarray(0, 768 * 1024)), { w: ref.w, h: ref.h }, scale);
    if (!image) return;
    total += image.data.length;
    out.set(ref.key, image);
  };

  for (const ref of refs.filter((r) => r.fileId)) {
    if (!ID_RE.test(ref.fileId!)) continue;
    const f = get<{ id: string; mime: string; size: number }>('SELECT id, mime, size FROM files WHERE id = ? AND team_id = ?', ref.fileId!, teamId);
    if (!f || f.size > MAX_IMAGE_BYTES) continue;
    try {
      await add(ref, await fs.promises.readFile(path.join(UPLOAD_DIR, teamId, f.id)), f.mime);
    } catch { /* Datei fehlt auf der Platte – dann zeigt der Export den Platzhalter */ }
  }

  const remote = refs.filter((r) => r.url).slice(0, MAX_REMOTE);
  if (remote.length) {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'incuzio-export-'));
    try {
      await Promise.all(remote.map(async (ref, i) => {
        const file = path.join(dir, String(i));
        try {
          const got = await download(ref.url!, file, MAX_REMOTE_BYTES, REMOTE_TIMEOUT_MS);
          await add(ref, await fs.promises.readFile(file), got.type);
        } catch { /* nicht erreichbar, zu groß, kein Bild – Platzhalter */ }
      }));
    } finally {
      fs.rm(dir, { recursive: true, force: true }, () => {});
    }
  }
  return out;
}

// ───────── Nicht zu viele auf einmal ─────────

// Ein großes Bild zu rechnen kostet Rechenzeit und Speicher. Zwei Exporte laufen gleichzeitig, weitere warten kurz.
// Die PDFs der Berichte (server/report-render.ts) teilen sich diese Grenze mit den Board-Exporten.
let running = 0;
const waiting: (() => void)[] = [];
export async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

// ───────── Die Anfrage ─────────

const list = (v: unknown): string[] | null => {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : null;
  if (!raw) return null;
  const ids = raw.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
  return ids.length ? ids : null;
};
const off = (v: unknown) => v === false || v === 'false' || v === '0' || v === 'none' || v === 'transparent';

/**
 * Baut den Export und schickt ihn als Datei. `board` ist die Zeile des Bereichs; ob die anfragende Seite ihn sehen darf,
 * hat der Aufrufer schon geprüft.
 */
export async function sendExport(res: Response, board: any, params: ExportParams, origin: string): Promise<void> {
  // Sprache der Anfrage für Meldungen, Dateiname und Platzhalter (ohne Anfrage Englisch)
  const lang = (res.req as Request | undefined)?.lang;
  const format = EXPORT_FORMATS.find((f) => f === params.format);
  if (!format) fail(400, tr(lang, 'server-content:export.errors.format', { values: EXPORT_FORMATS.join(', ') }));
  if (params.theme !== undefined && params.theme !== 'light' && params.theme !== 'dark') fail(400, tr(lang, 'server-content:export.errors.theme'));
  const theme: ThemeName = params.theme === 'dark' ? 'dark' : 'light';
  const scale = params.scale === undefined || params.scale === '' ? 2 : Number(params.scale);
  if (!Number.isFinite(scale) || scale <= 0) fail(400, tr(lang, 'server-content:export.errors.scale'));

  const items = itemsOf(board.id);
  let ids = list(params.ids);
  if (typeof params.frame === 'string' && params.frame) {
    const frame = Object.hasOwn(items, params.frame) ? items[params.frame] : undefined;
    if (frame?.type !== 'frame') fail(404, tr(lang, 'server-content:export.errors.frameNotFound'));
    ids = [...(ids ?? []), frame!.id];
  }
  if (ids && !ids.some((id) => Object.hasOwn(items, id))) fail(404, tr(lang, 'server-content:export.errors.noItems'));
  const scope: Item[] = exportScope(items, ids ?? undefined);
  const name = fileName(board.name, format!, !!ids, lang);

  let body: Buffer;
  if (format === 'json') {
    const fileIds = [...new Set(scope.map((it) => it.data.fileId).filter((id): id is string => typeof id === 'string' && ID_RE.test(id)))];
    const files: FileEntry[] = fileIds
      .map((id) => get<any>('SELECT id, name, mime, size FROM files WHERE id = ? AND team_id = ?', id, board.team_id))
      .filter(Boolean)
      .map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, url: `${origin}/api/v1/files/${f.id}` }));
    const inScope = new Set(scope.map((it) => it.id));
    const comments: CommentEntry[] = all<any>(
      `SELECT c.item_id, c.text, c.created_at, c.author, u.display_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.board_id = ? ORDER BY c.created_at`, board.id,
    ).filter((c) => inScope.has(c.item_id)).map((c) => ({ itemId: c.item_id, author: c.display_name ?? c.author ?? tr(lang, 'server-content:export.unknownAuthor'), text: c.text, createdAt: c.created_at }));
    const doc = boardJson({
      board: { id: board.id, name: board.name, description: board.description, color: board.color, icon: board.icon },
      items: scope, scope: ids ? 'selection' : 'board', app: origin, files, comments,
    });
    body = Buffer.from(JSON.stringify(doc, null, 2), 'utf8');
    res.setHeader('X-Export-Items', String(doc.count));
  } else {
    if (!scope.length) fail(400, tr(lang, 'server-content:export.errors.empty'));
    const out = await inTurn(async () => {
      const images = await loadImages(board.team_id, imageRefs(scope), scale);
      return renderBoard(format!, { title: board.name, items: scope, theme, images, scale, background: !off(params.background), lang });
    });
    body = out.body;
    res.setHeader('X-Export-Items', String(out.count));
    res.setHeader('X-Export-Size', `${out.width}x${out.height}`);
    if (out.scale !== undefined) res.setHeader('X-Export-Scale', String(out.scale));
  }

  res.setHeader('Content-Type', MIME[format!]);
  res.setHeader('Content-Disposition', `attachment; filename="export.${format}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'no-store');
  // Die Datei wird heruntergeladen, nie als Seite der App angezeigt – und könnte selbst dann nichts nachladen oder ausführen
  if (format === 'svg') res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox");
  res.end(body);
}

// ───────── Zugang der Web-App ─────────

api.post('/boards/:boardId/export', auth, async (req, res) => {
  const { board } = boardRow(param(req, 'boardId'), res);
  if (!rateLimit(`export:${me(res).id}`, 30, 60_000)) fail(429, tr(req.lang, 'server-content:export.errors.rateLimit'));
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  await sendExport(res, board, body, originOf(req));
});
