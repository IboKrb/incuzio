// Notizbücher in der Web-App: Seitenliste, Seite lesen und speichern, verschieben, löschen, Papierkorb, frühere Fassungen,
// Suche und Aufgaben. Die Logik steht in server/pages.ts – hier ist nur die Hülle für die angemeldete Person.
import { api, auth, fail, me, param, requireMember, str } from './routes.ts';
import { get } from './db.ts';
import { localeOf, tr } from './i18n.ts';
import { rateLimit } from './auth.ts';
import {
  createPage, deletePages, linkTask, listPages, listPagesWithBody, movePage, notebookRow, pageById, pageDoc, pageFromTemplate, pageInfo, pageTrash, pageVersion, pageVersions,
  conflictText, PageConflict, restorePage, restoreVersion, searchPages, unlinkTask, updatePage,
} from './pages.ts';
import { NOTEBOOK_EXPORT_FORMATS, sendNotebookExport, sendPageExport } from './notebook-export.ts';
import type { NotebookExportFormat } from './notebook-export.ts';
import type { NotebookRow, PageRow, PageWho } from './pages.ts';
import { PAGE_TEMPLATES } from '../shared/types.ts';
import type { PageTemplate } from '../shared/types.ts';
import type { Request, Response } from 'express';

const who = (res: Response, lang: string): PageWho => {
  const u = me(res);
  return { userId: u.id, actor: u.display_name || u.username, ai: false, lang };
};
const bad = (message: string): never => fail(400, message);

/** Ein Notizbuch, in dem die angemeldete Person Mitglied ist – sonst 404. */
function notebookOf(req: Request, res: Response): NotebookRow {
  const id = param(req, 'boardId');
  const b = get<{ team_id: string }>('SELECT team_id FROM boards WHERE id = ?', id);
  if (!b) fail(404, 'server-errors:board.notFound');
  requireMember(b!.team_id, res);
  const nb = notebookRow(b!.team_id, id);
  if (!nb) fail(400, 'server-errors:page.notNotebook');
  return nb!;
}

/** Eine Seite (nicht im Papierkorb), die die angemeldete Person sehen darf – sonst 404. */
function visiblePage(req: Request, res: Response): PageRow {
  const row = pageById(param(req, 'pageId'));
  if (!row || row.deleted_at) fail(404, 'server-errors:page.notFound');
  requireMember(row!.team_id, res);
  return row!;
}

const conflict = (res: Response, e: PageConflict, lang: string) =>
  res.status(409).json({ error: conflictText(lang, e.page.content_actor), page: pageDoc(e.page) });

api.get('/boards/:boardId/pages', auth, (req, res) => {
  const nb = notebookOf(req, res);
  res.json({ pages: listPages(nb.id).map(pageInfo), trash: pageTrash(nb.id).length });
});

api.post('/boards/:boardId/pages', auth, (req, res) => {
  const nb = notebookOf(req, res);
  if (!rateLimit(`pages:${me(res).id}`, 60, 60_000)) fail(429, 'server-errors:page.rateLimit');
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const template: PageTemplate = PAGE_TEMPLATES.find((t) => t === b.template) ?? 'blank';
  const preset = pageFromTemplate(template, localeOf(req), str(b.day, 10) || new Date().toISOString().slice(0, 10));
  const row = createPage(nb, {
    title: b.title ?? preset.title, body: b.body ?? preset.body, parent: b.parent ?? undefined, after: b.after ?? undefined,
  }, who(res, req.lang), bad);
  res.status(201).json({ page: pageDoc(row) });
});

api.get('/boards/:boardId/pages/trash', auth, (req, res) => {
  const nb = notebookOf(req, res);
  res.json({ trash: pageTrash(nb.id) });
});

api.get('/boards/:boardId/pages/search', auth, (req, res) => {
  const nb = notebookOf(req, res);
  res.json({ hits: searchPages(nb.team_id, req.query.q, { boardId: nb.id, untitled: tr(req.lang, 'server-content:notebook.untitled') }) });
});

const exportFormat = (v: unknown): NotebookExportFormat => {
  const f = typeof v === 'string' ? v.toLowerCase() : 'md';
  if (!NOTEBOOK_EXPORT_FORMATS.includes(f as NotebookExportFormat)) {
    fail(400, 'server-errors:common.invalidRequest');
  }
  return f as NotebookExportFormat;
};

api.get('/boards/:boardId/pages/export', auth, async (req, res) => {
  const nb = notebookOf(req, res);
  const format = exportFormat(req.query.format);
  const team = get<{ name: string }>('SELECT name FROM teams WHERE id = ?', nb.team_id)?.name ?? '';
  await sendNotebookExport(res, nb, listPagesWithBody(nb.id), team, format, req.lang);
});

api.get('/pages/:pageId/export', auth, async (req, res) => {
  const row = visiblePage(req, res);
  const format = exportFormat(req.query.format);
  const team = get<{ name: string }>('SELECT name FROM teams WHERE id = ?', row.team_id)?.name ?? '';
  await sendPageExport(res, row, team, format, req.lang);
});

api.get('/teams/:teamId/pages/search', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ hits: searchPages(teamId, req.query.q, { untitled: tr(req.lang, 'server-content:notebook.untitled') }) });
});

api.get('/pages/:pageId', auth, (req, res) => {
  res.json({ page: pageDoc(visiblePage(req, res)) });
});

api.patch('/pages/:pageId', auth, (req, res) => {
  const row = visiblePage(req, res);
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    const { row: next } = updatePage(row, { title: b.title, body: b.body, ifVersion: b.baseVersion }, who(res, req.lang), bad);
    res.json({ page: { ...pageInfo(next), body: next.body } });
  } catch (e) {
    if (e instanceof PageConflict) conflict(res, e, req.lang);
    else throw e;
  }
});

api.post('/pages/:pageId/move', auth, (req, res) => {
  const row = visiblePage(req, res);
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const next = movePage(row, { parent: b.parent, after: b.after ?? undefined }, who(res, req.lang), bad);
  res.json({ page: pageInfo(next) });
});

api.delete('/pages/:pageId', auth, (req, res) => {
  const row = visiblePage(req, res);
  const out = deletePages([row], who(res, req.lang));
  res.json({ ok: true, deleted: out.pages.length });
});

api.post('/pages/:pageId/restore', auth, (req, res) => {
  const row = pageById(param(req, 'pageId'));
  if (!row) fail(404, 'server-errors:page.notFound');
  requireMember(row!.team_id, res);
  res.json({ page: pageDoc(restorePage(row!.team_id, row!.id, who(res, req.lang), bad)) });
});

api.get('/pages/:pageId/versions', auth, (req, res) => {
  const row = visiblePage(req, res);
  res.json({ versions: pageVersions(row.id) });
});

api.get('/pages/:pageId/versions/:versionId', auth, (req, res) => {
  const row = visiblePage(req, res);
  const v = pageVersion(row.id, req.params.versionId);
  if (!v) fail(404, 'server-errors:page.versionUnknown');
  res.json({ version: v });
});

api.post('/pages/:pageId/versions/:versionId/restore', auth, (req, res) => {
  const row = visiblePage(req, res);
  res.json({ page: pageDoc(restoreVersion(row, req.params.versionId, who(res, req.lang), bad)) });
});

api.post('/pages/:pageId/tasks', auth, (req, res) => {
  const row = visiblePage(req, res);
  const task = get<{ id: string; title: string }>('SELECT id, title FROM tasks WHERE id = ? AND team_id = ?', str(req.body?.taskId, 40), row.team_id);
  if (!task) fail(404, 'server-errors:task.notFound');
  linkTask(row, task!, who(res, req.lang));
  res.json({ page: pageDoc(row) });
});

api.delete('/pages/:pageId/tasks/:taskId', auth, (req, res) => {
  const row = visiblePage(req, res);
  unlinkTask(row, param(req, 'taskId'));
  res.json({ page: pageDoc(row) });
});
