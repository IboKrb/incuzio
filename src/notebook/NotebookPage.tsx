// Notizbuch: links die Seitenliste (Seiten mit Unterseiten), rechts die offene Seite mit formatiertem Text – für Ideen,
// Brainstorming und Besprechungsnotizen. Gespeichert wird Markdown (shared/notes-md.ts): Der Editor zeigt HTML, beim
// Speichern wird daraus wieder Markdown. So lesen und schreiben Menschen und KIs dieselben Seiten.
//
// - Speichern geschieht von selbst, kurz nachdem man aufhört zu tippen – mit dem Stand, den man gelesen hat
//   (baseVersion). Hat inzwischen jemand anderes (oder Claude) die Seite geändert, kommt 409: Dann entscheidet man,
//   welche Fassung gilt; die andere bleibt unter „Frühere Fassungen“.
// - Ändert jemand die offene Seite, während man selbst nichts Ungespeichertes hat, lädt sie neu.
// - Links: [[Seitentitel]] führt zu einer Seite dieses Notizbuchs (fehlt sie, entsteht sie beim Öffnen), Links in die
//   App öffnen das Element bzw. die Seite. Strg/⌘ + Klick öffnet einen Link im Text.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown, ArrowLeft, ArrowUp, BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Bold, ChevronDown, ChevronRight, Code, CornerDownRight, Download, Ellipsis, FileDown, FilePlus2, FileText, Heading1, Heading2, Heading3,
  History, IndentIncrease, IndentDecrease, Italic, Link2, List, ListChecks, ListOrdered, Minus, NotebookText, Pilcrow, Plus, Quote, RotateCcw, Search,
  Sparkles, SquareCode, SquareKanban, Strikethrough, Table, Trash2, TriangleAlert, Unlink, Users, WifiOff, X,
} from 'lucide-react';
import type { PageDoc, PageHit, PageInfo, PageTrashEntry, PageVersion, Task } from '../../shared/types.ts';
import { PAGE_LIMITS } from '../../shared/types.ts';
import { htmlToMd, mdToHtml } from '../../shared/notes-md.ts';
import type { DomLike } from '../../shared/notes-md.ts';
import { api, ApiError } from '../lib/api.ts';
import { live } from '../lib/socket.ts';
import type { LiveStatus } from '../lib/socket.ts';
import { cx, pastel, statusLabel } from '../lib/util.ts';
import { fmtAgo, fmtDateTime } from '../i18n/format.ts';
import { i18n, langHeaders } from '../i18n/index.ts';
import { nameFrom, save as saveFile } from '../board/export.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { Avatar, BoardIcon, confirmDialog, Menu, MenuItem, Modal, Spinner, toast } from '../ui.tsx';
import { AssistantPanel } from '../board/Assistant.tsx';
import { setAssistantPage } from '../board/assistant.ts';
import { closeNotebook, openNotebook, setAssistant, useBoard } from '../board/store.ts';

interface Peer { cid: string; uid: string; name: string; color: string }
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';
interface Row extends PageInfo { depth: number; hasKids: boolean; collapsed: boolean }

const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;
const asDom = (el: Element) => el as unknown as DomLike;

/** Seiten in der Reihenfolge der Liste – eingeklappte Seiten ohne ihre Unterseiten. */
function treeRows(pages: PageInfo[], collapsed: Set<string>): Row[] {
  const ids = new Set(pages.map((p) => p.id));
  const kids = new Map<string | null, PageInfo[]>();
  for (const p of pages) {
    const parent = p.parentId && ids.has(p.parentId) ? p.parentId : null;
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent)!.push(p);
  }
  const out: Row[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const p of kids.get(parent) ?? []) {
      const hasKids = (kids.get(p.id)?.length ?? 0) > 0;
      out.push({ ...p, depth, hasKids, collapsed: hasKids && collapsed.has(p.id) });
      if (hasKids && !collapsed.has(p.id) && depth < 6) walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

const siblingsOf = (pages: PageInfo[], page: PageInfo) => pages.filter((p) => p.parentId === page.parentId);

function useLiveStatus(): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>(live.status);
  useEffect(() => live.onStatus(setStatus), []);
  return status;
}

function savedCollapsed(boardId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(`qb-nb-collapsed-${boardId}`) ?? '[]'));
  } catch {
    return new Set();
  }
}

// ───────── Editor-Hilfen ─────────

const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE']);

function closestEl(node: Node | null, test: (el: Element) => boolean, stop: Element): Element | null {
  let cur: Node | null = node;
  while (cur && cur !== stop) {
    if (cur.nodeType === 1 && test(cur as Element)) return cur as Element;
    cur = cur.parentNode;
  }
  return null;
}

function firstText(el: Node): Node | null {
  if (el.nodeType === 3) return el;
  for (const c of Array.from(el.childNodes)) {
    const t = firstText(c);
    if (t) return t;
  }
  return null;
}

/** Fehlende Häkchen-Angaben in Checklisten ergänzen (neue Punkte entstehen beim Drücken von Enter). */
function fixChecklists(root: HTMLElement) {
  root.querySelectorAll('ul[data-check] > li').forEach((li) => {
    if (li.getAttribute('data-checked') !== 'true') li.setAttribute('data-checked', 'false');
  });
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const isCell = (x: Element) => x.nodeName === 'TD' || x.nodeName === 'TH';

/** Eine leere Zelle (mit <br>, damit sie eine Höhe hat und den Cursor nimmt) oder eine mit Text. */
function newCell(tag: 'td' | 'th', text = ''): HTMLTableCellElement {
  const c = document.createElement(tag);
  if (text) c.textContent = text;
  else c.appendChild(document.createElement('br'));
  return c;
}

/** Cursor in eine Zelle: ans Ende oder – für Spaltenköpfe, die man gleich überschreibt – den ganzen Inhalt markiert. */
function focusCell(cell: Element, selectAll = false) {
  const sel = window.getSelection();
  if (!sel) return;
  const r = document.createRange();
  r.selectNodeContents(cell);
  if (!selectAll) r.collapse(false);
  sel.removeAllRanges();
  sel.addRange(r);
}

/** Ein leerer Absatz, der den Cursor nimmt. */
function emptyPara(): HTMLParagraphElement {
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  return p;
}

/** Neue Zeile mit leeren Zellen hinter `row` (im Kopf: als erste Zeile des Körpers). */
function addRowAfter(table: HTMLTableElement, row: HTMLTableRowElement): HTMLTableRowElement {
  const width = Math.max(1, ...Array.from(table.rows).map((r) => r.cells.length));
  const tr = document.createElement('tr');
  for (let k = 0; k < width; k++) tr.appendChild(newCell('td'));
  if (row.parentElement?.nodeName === 'THEAD') {
    const body = table.tBodies[0] ?? table.createTBody();
    body.insertBefore(tr, body.firstChild);
  } else row.parentElement!.insertBefore(tr, row.nextSibling);
  return tr;
}

// ───────── Kleine Dialoge ─────────

function TrashModal({ boardId, onClose, onRestored }: { boardId: string; onClose: () => void; onRestored: (id: string) => void }) {
  const { t } = useTranslation(['notebook', 'common']);
  const [trash, setTrash] = useState<PageTrashEntry[] | null>(null);
  useEffect(() => {
    api.get<{ trash: PageTrashEntry[] }>(`/boards/${boardId}/pages/trash`).then((r) => setTrash(r.trash)).catch(() => setTrash([]));
  }, [boardId]);
  async function restore(id: string) {
    try {
      await api.post(`/pages/${id}/restore`);
      toast(t('trash.restored'), 'ok');
      onRestored(id);
    } catch (err) {
      toast(errText(err, t('common:errors.generic')), 'error');
    }
  }
  return (
    <Modal title={t('trash.title')} onClose={onClose} width={520}>
      <p className="muted nb-modal-intro">{t('trash.intro', { days: PAGE_LIMITS.trashDays })}</p>
      {!trash ? <div className="nb-center"><Spinner /></div> : !trash.length ? <p className="faint">{t('trash.empty')}</p> : (
        <ul className="nb-list">
          {trash.map((e) => (
            <li key={e.id}>
              <FileText size={15} className="faint" />
              <div className="grow">
                <b>{e.title || t('untitled')}</b>
                <small className="faint">
                  {e.children ? `${t('trash.children', { count: e.children })} · ` : ''}{t('trash.by', { name: e.deletedBy, ago: fmtAgo(e.deletedAt) })}
                </small>
              </div>
              <button className="btn sm" onClick={() => void restore(e.id)}><RotateCcw size={14} />{t('trash.restore')}</button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function VersionsModal({ page, onClose, onRestored }: { page: PageDoc; onClose: () => void; onRestored: (doc: PageDoc) => void }) {
  const { t } = useTranslation(['notebook', 'common']);
  const [versions, setVersions] = useState<PageVersion[] | null>(null);
  const [open, setOpen] = useState<PageVersion | null>(null);
  useEffect(() => {
    api.get<{ versions: PageVersion[] }>(`/pages/${page.id}/versions`).then((r) => setVersions(r.versions)).catch(() => setVersions([]));
  }, [page.id]);
  async function show(v: PageVersion) {
    try {
      const r = await api.get<{ version: PageVersion }>(`/pages/${page.id}/versions/${v.id}`);
      setOpen(r.version);
    } catch (err) {
      toast(errText(err, t('common:errors.generic')), 'error');
    }
  }
  async function restore(v: PageVersion) {
    try {
      const r = await api.post<{ page: PageDoc }>(`/pages/${page.id}/versions/${v.id}/restore`);
      toast(t('versions.restored'), 'ok');
      onRestored(r.page);
    } catch (err) {
      toast(errText(err, t('common:errors.generic')), 'error');
    }
  }
  return (
    <Modal title={t('versions.title')} onClose={onClose} width={open ? 760 : 520}>
      <p className="muted nb-modal-intro">{t('versions.intro')}</p>
      {!versions ? <div className="nb-center"><Spinner /></div> : !versions.length ? <p className="faint">{t('versions.empty')}</p> : (
        <div className={cx('nb-versions', open && 'split')}>
          <ul className="nb-list">
            {versions.map((v) => (
              <li key={v.id} className={cx(open?.id === v.id && 'on')}>
                <button className="nb-version" onClick={() => void show(v)}>
                  <b>{fmtDateTime(v.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</b>
                  <small className="faint">{fmtAgo(v.at)} · {v.actor || t('someone')}{v.ai && <span className="chip nb-ai-chip">{t('ai')}</span>}</small>
                </button>
              </li>
            ))}
          </ul>
          {open && (
            <div className="nb-version-view">
              <div className="nb-version-head">
                <b>{open.title || t('untitled')}</b>
                <button className="btn sm primary" onClick={() => void restore(open)}><RotateCcw size={14} />{t('versions.restore')}</button>
              </div>
              {/* mdToHtml maskiert jeden Text – sicher als HTML */}
              <div className="nb-content nb-readonly" dangerouslySetInnerHTML={{ __html: mdToHtml(open.body ?? '') }} />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function LinkModal({ pages, onClose, onPick }: { pages: PageInfo[]; onClose: () => void; onPick: (link: { url: string } | { page: PageInfo }) => void }) {
  const { t } = useTranslation(['notebook', 'common']);
  const [url, setUrl] = useState('');
  const [q, setQ] = useState('');
  const shown = pages.filter((p) => (p.title || t('untitled')).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12);
  return (
    <Modal title={t('link.title')} onClose={onClose} width={480}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = url.trim();
          if (v) onPick({ url: /^(https?:|mailto:|\/)/i.test(v) ? v : `https://${v}` });
        }}
      >
        <label className="field">
          <span>{t('link.url')}</span>
          <div className="row">
            <input className="input grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" autoFocus />
            <button className="btn primary" disabled={!url.trim()}>{t('link.insert')}</button>
          </div>
        </label>
      </form>
      <div className="field nb-link-pages">
        <span>{t('link.page')}</span>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('link.pageSearch')} />
        <ul className="nb-list compact">
          {shown.map((p) => (
            <li key={p.id}><button className="nb-version" onClick={() => onPick({ page: p })}><FileText size={14} className="faint" />{p.title || t('untitled')}</button></li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

function TaskModal({ teamId, page, initialTitle, onClose, onLinked }: {
  teamId: string; page: PageDoc; initialTitle: string; onClose: () => void; onLinked: (doc: PageDoc) => void;
}) {
  const { t } = useTranslation(['notebook', 'common']);
  const tasks = useTeam((s) => s.tasks);
  const [title, setTitle] = useState(initialTitle);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const linked = new Set(page.tasks.map((x) => x.id));
  const shown = tasks
    .filter((x) => !linked.has(x.id) && x.title.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.updatedAt - a.updatedAt)
    .slice(0, 10);
  async function link(taskId: string) {
    setBusy(true);
    try {
      const r = await api.post<{ page: PageDoc }>(`/pages/${page.id}/tasks`, { taskId });
      void useTeam.getState().reloadTasks();
      onLinked(r.page);
    } catch (err) {
      toast(errText(err, t('common:errors.generic')), 'error');
      setBusy(false);
    }
  }
  async function create() {
    const name = title.trim();
    if (!name) return;
    setBusy(true);
    try {
      const r = await api.post<{ task: Task }>(`/teams/${teamId}/tasks`, { title: name.slice(0, 200), status: 'todo' });
      await link(r.task.id);
    } catch (err) {
      toast(errText(err, t('common:errors.generic')), 'error');
      setBusy(false);
    }
  }
  return (
    <Modal title={t('tasks.modalTitle')} onClose={onClose} width={500}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <label className="field">
          <span>{t('tasks.newTask')}</span>
          <div className="row">
            <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('tasks.newPlaceholder')} maxLength={200} autoFocus />
            <button className="btn primary" disabled={busy || !title.trim()}><Plus size={15} />{t('tasks.create')}</button>
          </div>
        </label>
      </form>
      <div className="field nb-link-pages">
        <span>{t('tasks.existing')}</span>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('tasks.search')} />
        <ul className="nb-list compact">
          {shown.map((x) => (
            <li key={x.id}>
              <button className="nb-version" disabled={busy} onClick={() => void link(x.id)}>
                <SquareKanban size={14} className="faint" />
                <span className="grow">{x.num ? <span className="faint">#{x.num} </span> : null}{x.title}</span>
                <small className="faint">{statusLabel(x.status)}</small>
              </button>
            </li>
          ))}
          {!shown.length && <li className="faint">{t('tasks.none')}</li>}
        </ul>
      </div>
    </Modal>
  );
}

// ───────── Seitenliste ─────────

function PageRow({ row, current, pages, openUp, onOpen, onToggle, onAction }: {
  row: Row; current: boolean; pages: PageInfo[]; openUp: boolean; onOpen: (id: string) => void; onToggle: (id: string) => void;
  onAction: (kind: 'sub' | 'up' | 'down' | 'indent' | 'outdent' | 'exportMd' | 'exportPdf' | 'delete', page: PageInfo) => void;
}) {
  const { t } = useTranslation(['notebook', 'common']);
  const sibs = siblingsOf(pages, row);
  const i = sibs.findIndex((s) => s.id === row.id);
  return (
    <li className={cx('nb-row', current && 'on')} style={{ paddingLeft: 6 + row.depth * 16 }}>
      {row.hasKids ? (
        <button className="nb-twist" onClick={() => onToggle(row.id)} aria-label={t('tree.toggle')} aria-expanded={!row.collapsed}>
          {row.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
      ) : <span className="nb-twist-gap" />}
      <button className="nb-row-title" onClick={() => onOpen(row.id)} aria-current={current ? 'page' : undefined} title={row.title || t('untitled')}>
        {row.title || <span className="faint">{t('untitled')}</span>}
      </button>
      {row.changedByAi && <span className="nb-ai-dot" title={t('tree.aiChanged', { name: row.changedBy ?? '' })}><Sparkles size={11} /></span>}
      <Menu button={<Ellipsis size={15} />} label={t('tree.options')} className="nb-row-menu" align="right" up={openUp}>
        {row.depth < PAGE_LIMITS.depth - 1 && <MenuItem icon={<CornerDownRight size={15} />} onClick={() => onAction('sub', row)}>{t('tree.addSub')}</MenuItem>}
        {i > 0 && <MenuItem icon={<ArrowUp size={15} />} onClick={() => onAction('up', row)}>{t('tree.up')}</MenuItem>}
        {i < sibs.length - 1 && <MenuItem icon={<ArrowDown size={15} />} onClick={() => onAction('down', row)}>{t('tree.down')}</MenuItem>}
        {i > 0 && row.depth < PAGE_LIMITS.depth - 1 && <MenuItem icon={<IndentIncrease size={15} />} onClick={() => onAction('indent', row)}>{t('tree.indent')}</MenuItem>}
        {row.parentId && <MenuItem icon={<IndentDecrease size={15} />} onClick={() => onAction('outdent', row)}>{t('tree.outdent')}</MenuItem>}
        <div className="menu-sep" />
        <MenuItem icon={<FileDown size={15} />} onClick={() => onAction('exportMd', row)}>{t('export.markdown')}</MenuItem>
        <MenuItem icon={<FileDown size={15} />} onClick={() => onAction('exportPdf', row)}>{t('export.pdf')}</MenuItem>
        <div className="menu-sep" />
        <MenuItem icon={<Trash2 size={15} />} danger onClick={() => onAction('delete', row)}>{t('common:actions.delete')}</MenuItem>
      </Menu>
    </li>
  );
}

// ───────── Werkzeugleiste ─────────

function ToolButton({ label, onRun, children, keys }: { label: string; onRun: () => void; children: ReactNode; keys?: string }) {
  return (
    <button
      type="button"
      className="tool-btn sm"
      aria-label={label}
      data-tip={keys ? `${label}  ${keys}` : label}
      // Mausklick soll die Auswahl im Text nicht aufheben
      onMouseDown={(e) => e.preventDefault()}
      onClick={onRun}
    >
      {children}
    </button>
  );
}

// ───────── Seite ─────────

export default function NotebookPage({ teamId, boardId }: { teamId: string; boardId: string }) {
  const { t } = useTranslation(['notebook', 'common', 'board']);
  const navigate = useNavigate();
  const board = useTeam((s) => s.boards.find((b) => b.id === boardId));
  const me = useAuth((s) => s.me)!;
  const status = useLiveStatus();
  const assistant = useBoard((s) => s.assistant);
  const [params, setParams] = useSearchParams();

  const [pages, setPages] = useState<PageInfo[] | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => savedCollapsed(boardId));
  const [doc, setDoc] = useState<PageDoc | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [title, setTitle] = useState('');
  const [save, setSave] = useState<SaveState>('idle');
  const [conflict, setConflict] = useState<PageDoc | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PageHit[] | null>(null);
  const [modal, setModal] = useState<null | { kind: 'trash' } | { kind: 'versions' } | { kind: 'link' } | { kind: 'task'; title: string }>(null);
  const [empty, setEmpty] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** Cursor in einer Tabelle: null = nein, true = in der Kopfzeile, false = in einer anderen Zeile */
  const [cellHead, setCellHead] = useState<boolean | null>(null);

  const editorRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<PageDoc | null>(null);
  const titleText = useRef('');
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const inflight = useRef<Promise<void> | null>(null);
  const remoteVersion = useRef(0);
  const savedRange = useRef<Range | null>(null);
  const pagesRef = useRef<PageInfo[]>([]);
  pagesRef.current = pages ?? [];

  const currentId = doc?.id ?? null;
  const wanted = params.get('page') ?? params.get('item');

  // ── Laden ──

  const loadList = useCallback(async () => {
    try {
      const r = await api.get<{ pages: PageInfo[]; trash: number }>(`/boards/${boardId}/pages`);
      setPages(r.pages);
      setTrashCount(r.trash);
      return r.pages;
    } catch (err) {
      toast(errText(err, t('loadFailed')), 'error');
      setPages((p) => p ?? []);
      return null;
    }
  }, [boardId, t]);

  /** Wohin führt [[Titel]]? Zur Seite mit diesem Titel in diesem Notizbuch – fehlt sie, bleibt der Link „offen“. */
  const wikiHref = useCallback((name: string) => {
    const hit = pagesRef.current.find((p) => p.title.trim().toLowerCase() === name.trim().toLowerCase());
    return hit ? `/t/${teamId}/b/${boardId}?page=${hit.id}` : null;
  }, [teamId, boardId]);

  /** Zeigt eine Seite im Editor (ersetzt den ganzen Inhalt). */
  const showDoc = useCallback((next: PageDoc) => {
    docRef.current = next;
    dirty.current = false;
    remoteVersion.current = next.version;
    titleText.current = next.title;
    setDoc(next);
    setTitle(next.title);
    setConflict(null);
    setSave('idle');
    const el = editorRef.current;
    if (el) {
      el.innerHTML = mdToHtml(next.body, { wikiHref });
      // Endet die Seite mit einer Tabelle, braucht es darunter eine Zeile zum Weiterschreiben (bleibt im Markdown leer)
      if (el.lastElementChild?.nodeName === 'TABLE') el.appendChild(emptyPara());
      setEmpty(!next.body.trim());
    }
  }, [wikiHref]);

  const loadDoc = useCallback(async (id: string, keepScroll = false) => {
    setLoadingDoc(true);
    const scroller = editorRef.current?.closest('.nb-main');
    const top = scroller?.scrollTop ?? 0;
    try {
      const r = await api.get<{ page: PageDoc }>(`/pages/${id}`);
      showDoc(r.page);
      if (keepScroll && scroller) scroller.scrollTop = top;
      try { localStorage.setItem(`qb-nb-last-${boardId}`, id); } catch { /* egal */ }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        docRef.current = null;
        setDoc(null);
      } else toast(errText(err, t('loadFailed')), 'error');
    } finally {
      setLoadingDoc(false);
    }
  }, [boardId, showDoc, t]);

  // ── Speichern ──

  const saveNow = useCallback(async (opts: { force?: number } = {}): Promise<void> => {
    window.clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    const d = docRef.current;
    const el = editorRef.current;
    if (!d || !el || (!dirty.current && opts.force === undefined)) return;
    fixChecklists(el);
    const body = htmlToMd(asDom(el));
    if (body.length > PAGE_LIMITS.body) {
      setSave('error');
      toast(t('tooLong', { max: PAGE_LIMITS.body.toLocaleString() }), 'error', 6000);
      return;
    }
    dirty.current = false;
    setSave('saving');
    const run = (async () => {
      try {
        const r = await api.patch<{ page: PageInfo & { body: string } }>(`/pages/${d.id}`, {
          title: titleText.current, body, baseVersion: opts.force ?? d.version,
        });
        if (docRef.current?.id !== d.id) return;
        const next: PageDoc = { ...docRef.current!, ...r.page };
        docRef.current = next;
        setDoc(next);
        setConflict(null);
        setPages((ps) => ps?.map((p) => (p.id === d.id ? { ...p, title: r.page.title, version: r.page.version, changedBy: r.page.changedBy, changedByAi: r.page.changedByAi, updatedAt: r.page.updatedAt } : p)) ?? ps);
        setSave(dirty.current ? 'dirty' : 'saved');
      } catch (err) {
        dirty.current = true;
        if (err instanceof ApiError && err.status === 409 && err.data?.page) {
          setConflict(err.data.page as PageDoc);
          setSave('conflict');
        } else {
          setSave('error');
          toast(errText(err, t('saveFailed')), 'error');
        }
      }
    })();
    inflight.current = run;
    await run;
    inflight.current = null;
    // Kam während des Speicherns eine neuere Fassung von jemand anderem? Dann jetzt neu laden (nur ohne eigene Änderungen)
    const cur = docRef.current;
    if (cur && !dirty.current && remoteVersion.current > cur.version) void loadDoc(cur.id, true);
  }, [loadDoc, t]);

  const schedule = useCallback(() => {
    dirty.current = true;
    setSave((s) => (s === 'conflict' ? s : 'dirty'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveNow(), 900);
  }, [saveNow]);

  // ── Öffnen einer Seite ──

  const open = useCallback((id: string) => {
    setParams({ page: id }, { replace: false });
  }, [setParams]);

  // Liste laden und live dabei sein
  useEffect(() => {
    openNotebook();
    live.setBoard(boardId);
    void loadList();
    return () => {
      live.setBoard(null);
      setAssistantPage(null);
      closeNotebook();
    };
  }, [boardId, loadList]);

  // Welche Seite? ?page= (oder ?item= aus Aufgaben), sonst die zuletzt offene, sonst die erste
  useEffect(() => {
    if (!pages) return;
    const known = (id: string | null) => !!id && pages.some((p) => p.id === id);
    let target = wanted;
    if (!known(target)) {
      let last: string | null = null;
      try { last = localStorage.getItem(`qb-nb-last-${boardId}`); } catch { /* egal */ }
      target = known(currentId) ? currentId : known(last) ? last : pages[0]?.id ?? null;
    }
    if (params.get('item') || (wanted && wanted !== target)) setParams(target ? { page: target } : {}, { replace: true });
    if (!target) {
      docRef.current = null;
      setDoc(null);
      return;
    }
    if (target === docRef.current?.id) return;
    void (async () => {
      await saveNow();
      await loadDoc(target);
    })();
  }, [pages, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Claude bekommt die offene Seite als Zusammenhang
  useEffect(() => {
    setAssistantPage(currentId);
  }, [currentId]);

  // Beim Verlassen: noch Ungespeichertes sichern
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        void saveNow();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', before);
    return () => {
      window.removeEventListener('beforeunload', before);
      if (dirty.current) void saveNow();
    };
  }, [saveNow]);

  // Live: Änderungen an Seiten (auch von Claude und Schlüsseln) und wer gerade da ist
  useEffect(() => live.on((msg: any) => {
    if (msg.t === 'peers') {
      setPeers(msg.peers as Peer[]);
      return;
    }
    if (msg.t !== 'pages' || msg.board !== boardId) return;
    if (msg.tree) void loadList();
    const cur = docRef.current;
    if (!cur || msg.page !== cur.id) return;
    if (typeof msg.version === 'number') {
      remoteVersion.current = Math.max(remoteVersion.current, msg.version);
      if (msg.version <= cur.version || inflight.current) return;
      // Eigene Änderungen offen: beim Speichern kommt der Konflikt – sofort speichern, damit man es gleich sieht
      if (dirty.current) void saveNow();
      else void loadDoc(cur.id, true);
    } else {
      // Aufgaben verknüpft oder gelöst: nur die Randspalte neu
      api.get<{ page: PageDoc }>(`/pages/${cur.id}`).then((r) => {
        if (docRef.current?.id === cur.id) {
          docRef.current = { ...docRef.current, tasks: r.page.tasks, backlinks: r.page.backlinks };
          setDoc(docRef.current);
        }
      }).catch(() => {});
    }
  }), [boardId, loadList, loadDoc, saveNow]);

  // Nach einer Unterbrechung den Stand neu holen
  useEffect(() => live.onStatus((s) => {
    if (s !== 'online') return;
    void loadList();
    const cur = docRef.current;
    if (cur && !dirty.current) void loadDoc(cur.id, true);
  }), [loadList, loadDoc]);

  // Suche (kurz nach dem Tippen)
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits(null);
      return;
    }
    const h = window.setTimeout(() => {
      api.get<{ hits: PageHit[] }>(`/boards/${boardId}/pages/search?q=${encodeURIComponent(q)}`).then((r) => setHits(r.hits)).catch(() => setHits([]));
    }, 220);
    return () => window.clearTimeout(h);
  }, [query, boardId]);

  // ── Aktionen in der Seitenliste ──

  async function create(template: 'blank' | 'meeting' | 'table', parent?: string) {
    try {
      await saveNow();
      const day = new Date();
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const r = await api.post<{ page: PageDoc }>(`/boards/${boardId}/pages`, { template, day: iso, ...(parent ? { parent } : {}) });
      if (parent) setCollapsed((c) => { const n = new Set(c); n.delete(parent); return n; });
      const list = await loadList();
      if (list) {
        open(r.page.id);
        // Neue leere Seite bzw. Tabelle: gleich den Titel tippen (ein vorgegebener Titel ist markiert)
        if (template !== 'meeting') window.setTimeout(() => { titleRef.current?.focus(); titleRef.current?.select(); }, 120);
      }
    } catch (err) {
      toast(errText(err, t('common:errors.saveFailed')), 'error');
    }
  }

  async function move(page: PageInfo, body: { parent?: string; after?: string }) {
    try {
      await api.post(`/pages/${page.id}/move`, body);
      await loadList();
    } catch (err) {
      toast(errText(err, t('common:errors.saveFailed')), 'error');
    }
  }

  async function downloadExport(scope: 'page' | 'notebook', format: 'md' | 'pdf', targetPage?: { id: string; title: string }) {
    if (dirty.current && docRef.current) {
      await saveNow();
    }
    const url = scope === 'page'
      ? `/api/pages/${encodeURIComponent(targetPage?.id ?? docRef.current?.id ?? '')}/export?format=${format}`
      : `/api/boards/${encodeURIComponent(boardId)}/pages/export?format=${format}`;
    const fallbackTitle = scope === 'page'
      ? (targetPage?.title || titleText.current || t('untitled'))
      : (board?.name || t('kind'));
    let res: Response;
    try {
      res = await fetch(url, { credentials: 'same-origin', headers: langHeaders() });
    } catch {
      toast(t('common:errors.network'), 'error');
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      toast(data?.error || t('export.failed'), 'error', 6000);
      return;
    }
    const name = nameFrom(res.headers.get('Content-Disposition')) ?? `${fallbackTitle.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90)}.${format}`;
    saveFile(await res.blob(), name);
    toast(t('export.saved', { name }), 'ok');
  }

  async function action(kind: 'sub' | 'up' | 'down' | 'indent' | 'outdent' | 'exportMd' | 'exportPdf' | 'delete', page: PageInfo) {
    const all = pages ?? [];
    const sibs = siblingsOf(all, page);
    const i = sibs.findIndex((s) => s.id === page.id);
    if (kind === 'sub') return create('blank', page.id);
    if (kind === 'exportMd') return downloadExport('page', 'md', page);
    if (kind === 'exportPdf') return downloadExport('page', 'pdf', page);
    if (kind === 'up' && i > 0) return move(page, { after: i >= 2 ? sibs[i - 2].id : 'first' });
    if (kind === 'down' && i < sibs.length - 1) return move(page, { after: sibs[i + 1].id });
    if (kind === 'indent' && i > 0) {
      setCollapsed((c) => { const n = new Set(c); n.delete(sibs[i - 1].id); return n; });
      return move(page, { parent: sibs[i - 1].id });
    }
    if (kind === 'outdent' && page.parentId) {
      const parent = all.find((p) => p.id === page.parentId);
      return move(page, { parent: parent?.parentId ?? '', after: page.parentId });
    }
    if (kind === 'delete') {
      const kids = all.filter((p) => p.parentId === page.id).length;
      const ok = await confirmDialog({
        title: t('delete.title', { name: page.title || t('untitled') }),
        text: kids ? t('delete.textKids', { days: PAGE_LIMITS.trashDays }) : t('delete.text', { days: PAGE_LIMITS.trashDays }),
        confirmLabel: t('delete.confirm'),
        danger: true,
      });
      if (!ok) return;
      try {
        if (page.id === currentId) {
          window.clearTimeout(timer.current);
          dirty.current = false;
        }
        await api.del(`/pages/${page.id}`);
        toast(t('delete.done'), 'ok');
        const list = await loadList();
        if (page.id === currentId) {
          const next = list?.find((p) => p.id !== page.id);
          setParams(next ? { page: next.id } : {}, { replace: true });
          if (!next) { docRef.current = null; setDoc(null); }
        }
      } catch (err) {
        toast(errText(err, t('common:errors.deleteFailed')), 'error');
      }
    }
  }

  async function rename() {
    const next = renaming?.trim();
    setRenaming(null);
    if (!board || !next || next === board.name) return;
    try {
      await api.patch(`/boards/${board.id}`, { name: next });
      await useTeam.getState().reload();
    } catch (err) {
      toast(errText(err, t('board:top.renameFailed')), 'error');
    }
  }

  function toggle(id: string) {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id); else n.add(id);
      try { localStorage.setItem(`qb-nb-collapsed-${boardId}`, JSON.stringify([...n])); } catch { /* egal */ }
      return n;
    });
  }

  // ── Editor ──

  function exec(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    schedule();
  }

  function block(tag: 'h1' | 'h2' | 'h3' | 'p' | 'blockquote' | 'pre') {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    const cur = closestEl(sel?.anchorNode ?? null, (x) => BLOCKS.has(x.nodeName), el);
    // Noch einmal derselbe Knopf: zurück zum Absatz
    document.execCommand('formatBlock', false, cur?.nodeName.toLowerCase() === tag && tag !== 'p' ? 'p' : tag);
    schedule();
  }

  function checklist() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    let list = closestEl(window.getSelection()?.anchorNode ?? null, (x) => x.nodeName === 'UL' || x.nodeName === 'OL', el);
    if (list?.nodeName === 'UL' && list.hasAttribute('data-check')) {
      list.removeAttribute('data-check');
      list.querySelectorAll(':scope > li').forEach((li) => li.removeAttribute('data-checked'));
    } else {
      if (list?.nodeName !== 'UL') document.execCommand('insertUnorderedList');
      list = closestEl(window.getSelection()?.anchorNode ?? null, (x) => x.nodeName === 'UL', el);
      list?.setAttribute('data-check', '');
      fixChecklists(el);
    }
    schedule();
  }

  /** Kürzel „[] “: genau diese Zeile wird ein Punkt einer Checkliste (direkt darüber eine Checkliste: wird angehängt). */
  function checklistHere(blockEl: Element) {
    const el = editorRef.current;
    if (!el) return;
    const li = document.createElement('li');
    li.setAttribute('data-checked', 'false');
    while (blockEl !== el && blockEl.firstChild) li.appendChild(blockEl.firstChild);
    if (!li.textContent) li.replaceChildren(document.createElement('br'));
    const prev = blockEl !== el ? blockEl.previousElementSibling : null;
    if (prev?.matches('ul[data-check]')) {
      prev.appendChild(li);
      blockEl.remove();
    } else {
      const ul = document.createElement('ul');
      ul.setAttribute('data-check', '');
      ul.appendChild(li);
      if (blockEl === el) el.insertBefore(ul, el.firstChild);
      else blockEl.replaceWith(ul);
    }
    const sel = window.getSelection();
    const first = firstText(li);
    if (first) sel?.collapse(first, first.textContent?.length ?? 0);
    else sel?.collapse(li, 0);
  }

  function inlineCode() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    exec('insertHTML', `<code>${escHtml(sel.toString())}</code>&#8203;`);
  }

  function openLinkDialog() {
    const sel = window.getSelection();
    savedRange.current = sel && sel.rangeCount && editorRef.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setModal({ kind: 'link' });
  }

  function insertLink(link: { url: string } | { page: PageInfo }) {
    setModal(null);
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (savedRange.current && sel) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
    const text = sel?.toString() ?? '';
    if ('url' in link) {
      if (text) document.execCommand('createLink', false, link.url);
      else document.execCommand('insertHTML', false, `<a href="${escHtml(link.url)}">${escHtml(link.url)}</a>&nbsp;`);
    } else {
      const name = link.page.title || t('untitled');
      const href = `/t/${teamId}/b/${boardId}?page=${link.page.id}`;
      document.execCommand('insertHTML', false, `<a class="wiki" data-wiki="${escHtml(name)}" href="${escHtml(href)}">${escHtml(name)}</a>&nbsp;`);
    }
    schedule();
  }

  function taskFromSelection() {
    const text = window.getSelection()?.toString().replace(/\s+/g, ' ').trim() ?? '';
    setModal({ kind: 'task', title: text.slice(0, 200) });
  }

  // ── Tabellen ──

  function cellAt(): HTMLTableCellElement | null {
    const el = editorRef.current;
    return el ? closestEl(window.getSelection()?.anchorNode ?? null, isCell, el) as HTMLTableCellElement | null : null;
  }

  function updateEmpty() {
    const el = editorRef.current;
    if (el) setEmpty(!el.textContent?.trim() && !el.querySelector('li, hr, h1, h2, h3, blockquote, pre, table'));
  }

  /** Neue Tabelle (Kopf + zwei Zeilen, drei Spalten) unter der Zeile mit dem Cursor; eine leere Zeile wird ersetzt. */
  function insertTable() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (cellAt()) return;
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (let k = 0; k < 3; k++) head.appendChild(newCell('th', t('table.column', { n: k + 1 })));
    const body = table.createTBody();
    for (let r = 0; r < 2; r++) {
      const tr = body.insertRow();
      for (let k = 0; k < 3; k++) tr.appendChild(newCell('td'));
    }
    // Der Block auf oberster Ebene, in dem der Cursor steht
    let top: Node | null = window.getSelection()?.anchorNode ?? null;
    if (!top || !el.contains(top) || top === el) top = null;
    while (top && top.parentNode !== el) top = top.parentNode;
    const blank = top instanceof HTMLElement && top.nodeName === 'P' && !top.textContent?.trim() && !top.querySelector('img, table');
    if (blank) top!.parentNode!.replaceChild(table, top!);
    else if (top) el.insertBefore(table, top.nextSibling);
    else el.appendChild(table);
    // Darunter muss man weiterschreiben können
    if (!table.nextElementSibling) {
      el.appendChild(emptyPara());
    }
    focusCell(head.cells[0], true);
    updateEmpty();
    schedule();
  }

  function tableOp(op: 'rowAbove' | 'rowBelow' | 'colLeft' | 'colRight' | 'deleteRow' | 'deleteCol' | 'deleteTable') {
    const cell = cellAt();
    if (!cell) return;
    const row = cell.parentElement as HTMLTableRowElement;
    const table = cell.closest('table') as HTMLTableElement;
    const col = cell.cellIndex;
    const inHead = row.parentElement?.nodeName === 'THEAD';
    let focus: Element | null = null;
    if (op === 'rowAbove' || op === 'rowBelow') {
      // Die Kopfzeile bleibt oben: „darüber“ im Kopf heißt erste Zeile darunter
      const prev = row.previousElementSibling as HTMLTableRowElement | null;
      const tr = op === 'rowBelow' || inHead ? addRowAfter(table, row)
        : prev ? addRowAfter(table, prev) : addRowAfter(table, table.tHead?.rows[0] ?? row);
      focus = tr.cells[Math.min(col, tr.cells.length - 1)];
    } else if (op === 'colLeft' || op === 'colRight') {
      const at = op === 'colLeft' ? col : col + 1;
      for (const r of Array.from(table.rows)) {
        const head = r.parentElement?.nodeName === 'THEAD';
        const c = newCell(head ? 'th' : 'td', head ? t('table.column', { n: at + 1 }) : '');
        r.insertBefore(c, r.cells[at] ?? null);
        if (r === row) focus = c;
      }
    } else if (op === 'deleteRow') {
      if (inHead) return;
      const next = (row.nextElementSibling ?? row.previousElementSibling ?? table.tHead?.rows[0] ?? null) as HTMLTableRowElement | null;
      row.remove();
      focus = next?.cells[Math.min(col, next.cells.length - 1)] ?? null;
    } else if (op === 'deleteCol') {
      if (row.cells.length <= 1) return tableOp('deleteTable');
      for (const r of Array.from(table.rows)) r.cells[col]?.remove();
      focus = row.cells[Math.min(col, row.cells.length - 1)];
    } else {
      const p = emptyPara();
      table.replaceWith(p);
      focus = p;
    }
    if (focus) focusCell(focus, op === 'colLeft' || op === 'colRight' ? inHead : false);
    updateEmpty();
    schedule();
  }

  /** Tab: nächste Zelle (am Ende eine neue Zeile), Umschalt+Tab: vorige. Enter: dieselbe Spalte eine Zeile tiefer. */
  function cellKey(e: ReactKeyboardEvent<HTMLDivElement>, cell: HTMLTableCellElement) {
    e.preventDefault();
    if (e.key === 'Enter' && e.shiftKey) return;
    const table = cell.closest('table') as HTMLTableElement;
    const row = cell.parentElement as HTMLTableRowElement;
    const rows = Array.from(table.rows);
    if (e.key === 'Tab') {
      const cells = rows.flatMap((r) => Array.from(r.cells));
      const i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
      if (i < 0) return;
      if (i < cells.length) focusCell(cells[i], true);
      else {
        focusCell(addRowAfter(table, row).cells[0]);
        schedule();
      }
      return;
    }
    const below = rows[rows.indexOf(row) + 1];
    if (below) focusCell(below.cells[Math.min(cell.cellIndex, below.cells.length - 1)]);
    else {
      const tr = addRowAfter(table, row);
      focusCell(tr.cells[Math.min(cell.cellIndex, tr.cells.length - 1)]);
      schedule();
    }
  }

  /**
   * Markdown-Kürzel beim Tippen: „# “, „## “, „- “, „1. “, „[] “, „> “, „``` “ am Zeilenanfang. Läuft nach der Eingabe des
   * Leerzeichens (input-Ereignis) – so klappt es auch mit Handy-Tastaturen und Diktat, die keine Tastendrücke melden.
   */
  function shortcut(): boolean {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || !sel.isCollapsed || sel.anchorNode?.nodeType !== 3) return false;
    const node = sel.anchorNode;
    if (closestEl(node, isCell, el)) return false;
    const blockEl = closestEl(node, (x) => BLOCKS.has(x.nodeName), el) ?? el;
    if (blockEl !== el && firstText(blockEl) !== node) return false;
    if (blockEl === el && el.firstChild !== node) return false;
    const typed = (node.textContent ?? '').slice(0, sel.anchorOffset);
    if (!/[  ]$/.test(typed)) return false;
    const before = typed.slice(0, -1);
    const inList = !!closestEl(node, (x) => x.nodeName === 'LI', el);
    const actions: Record<string, () => void> = {
      '#': () => document.execCommand('formatBlock', false, 'h1'),
      '##': () => document.execCommand('formatBlock', false, 'h2'),
      '###': () => document.execCommand('formatBlock', false, 'h3'),
      '>': () => document.execCommand('formatBlock', false, 'blockquote'),
      '```': () => document.execCommand('formatBlock', false, 'pre'),
      ...(!inList ? {
        '-': () => document.execCommand('insertUnorderedList'),
        '*': () => document.execCommand('insertUnorderedList'),
        '1.': () => document.execCommand('insertOrderedList'),
        '[]': () => checklistHere(blockEl),
        '[ ]': () => checklistHere(blockEl),
      } : {}),
    };
    const run = actions[before];
    if (!run) return false;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, sel.anchorOffset);
    range.deleteContents();
    // Leere Zeile behält eine Höhe – sonst greifen die Befehle des Browsers auf den nächsten Absatz über
    if (blockEl !== el && !blockEl.textContent) {
      blockEl.appendChild(document.createElement('br'));
      sel.collapse(blockEl, 0);
    } else sel.collapse(node, 0);
    run();
    schedule();
    return true;
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void saveNow();
      return;
    }
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openLinkDialog();
      return;
    }
    const cell = (e.key === 'Tab' || e.key === 'Enter') && !e.nativeEvent.isComposing ? cellAt() : null;
    if (cell) return cellKey(e, cell);
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !mod) {
      // Aus einer Tabelle ganz oben bzw. ganz unten auf der Seite: dort entsteht eine Zeile zum Schreiben
      const c = cellAt();
      const table = c?.closest('table') as HTMLTableElement | null;
      const row = c?.parentElement as HTMLTableRowElement | undefined;
      if (table && row) {
        const rows = table.rows;
        const up = e.key === 'ArrowUp';
        if (up ? row === rows[0] && !table.previousElementSibling : row === rows[rows.length - 1] && !table.nextElementSibling) {
          e.preventDefault();
          const p = emptyPara();
          if (up) table.before(p); else table.after(p);
          focusCell(p);
        }
      }
      return;
    }
    if (e.key === 'Tab') {
      const el = editorRef.current!;
      if (closestEl(window.getSelection()?.anchorNode ?? null, (x) => x.nodeName === 'LI', el)) {
        e.preventDefault();
        document.execCommand(e.shiftKey ? 'outdent' : 'indent');
        schedule();
      }
      return;
    }
    if (e.key === 'Enter') {
      // Neuer Punkt in einer Checkliste: nie schon abgehakt
      const el = editorRef.current!;
      if (closestEl(window.getSelection()?.anchorNode ?? null, (x) => x.nodeName === 'LI' && x.parentElement?.hasAttribute('data-check') === true, el)) {
        window.setTimeout(() => {
          const li = closestEl(window.getSelection()?.anchorNode ?? null, (x) => x.nodeName === 'LI', el);
          li?.setAttribute('data-checked', 'false');
          fixChecklists(el);
        }, 0);
      }
    }
  }

  async function openLink(a: HTMLAnchorElement) {
    const wiki = a.getAttribute('data-wiki');
    if (wiki !== null) {
      const hit = pagesRef.current.find((p) => p.title.trim().toLowerCase() === wiki.trim().toLowerCase());
      if (hit) return open(hit.id);
      // Seite gibt es noch nicht: anlegen (wie in einem Wiki)
      try {
        await saveNow();
        const r = await api.post<{ page: PageDoc }>(`/boards/${boardId}/pages`, { title: wiki.slice(0, PAGE_LIMITS.title) });
        await loadList();
        open(r.page.id);
      } catch (err) {
        toast(errText(err, t('common:errors.saveFailed')), 'error');
      }
      return;
    }
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('/')) navigate(href);
    else if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
  }

  function onClick(e: ReactMouseEvent<HTMLDivElement>) {
    const el = editorRef.current!;
    const target = e.target as Element;
    const li = closestEl(target, (x) => x.nodeName === 'LI', el);
    if (li && li.parentElement?.hasAttribute('data-check')) {
      const box = li.getBoundingClientRect();
      if (e.clientX - box.left < 24) {
        li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true');
        schedule();
        return;
      }
    }
    const a = closestEl(target, (x) => x.nodeName === 'A', el) as HTMLAnchorElement | null;
    if (a && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void openLink(a);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    if (cellAt()) {
      // In einer Zelle gibt es nur eine Zeile Text – keine Absätze, Listen oder Tabellen in der Tabelle
      document.execCommand('insertText', false, text.replace(/\s*\n\s*/g, ' '));
    } else if (!html && !text.includes('\n')) {
      document.execCommand('insertText', false, text);
    } else {
      // Fremdes HTML (Webseiten, Word, Google Docs) über Markdown säubern; reiner Text wird als Markdown gelesen
      const md = html ? htmlToMd(asDom(new DOMParser().parseFromString(html, 'text/html').body)) : text;
      document.execCommand('insertHTML', false, mdToHtml(md, { wikiHref }));
    }
    schedule();
  }

  // Steht der Cursor in einer Tabelle? Dann zeigt sich die Tabellenleiste
  useEffect(() => {
    const onSelection = () => {
      const el = editorRef.current;
      const node = window.getSelection()?.anchorNode ?? null;
      const cell = el && node && el.contains(node) ? closestEl(node, isCell, el) : null;
      setCellHead(cell ? cell.parentElement?.parentElement?.nodeName === 'THEAD' : null);
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);

  // ── Anzeige ──

  const rows = useMemo(() => treeRows(pages ?? [], collapsed), [pages, collapsed]);
  const others = peers.filter((p, i) => p.uid !== me.id && peers.findIndex((q) => q.uid === p.uid) === i);
  const saveLabel = save === 'saving' ? t('save.saving') : save === 'dirty' ? t('save.dirty') : save === 'saved' ? t('save.saved') : save === 'error' ? t('save.error') : '';

  return (
    <div className="nb-page">
      <header className="board-top">
        <div className="board-top-left panel">
          <Link to={`/t/${teamId}`} className="tool-btn" aria-label={t('board:top.backToBoards')} data-tip={t('board:top.allBoards')} data-tip-pos="bottom">
            <ArrowLeft size={18} />
          </Link>
          {board && (
            <>
              <span className="board-dot" style={{ background: pastel(board.color) }}><BoardIcon name={board.icon} size={13} /></span>
              {renaming !== null ? (
                <form onSubmit={(e) => { e.preventDefault(); void rename(); }}>
                  <input
                    className="board-name-input"
                    value={renaming}
                    onChange={(e) => setRenaming(e.target.value)}
                    onBlur={() => void rename()}
                    onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                    maxLength={60}
                    autoFocus
                  />
                </form>
              ) : (
                <button className="board-name" title={t('common:actions.rename')} onClick={() => setRenaming(board.name)}>{board.name}</button>
              )}
              <span className="chip nb-kind"><NotebookText size={12} />{t('kind')}</span>
            </>
          )}
        </div>
        <div className="board-top-right panel">
          {status !== 'online' && (
            <span className="chip danger" title={t('board:top.offlineHint')}><WifiOff size={13} />{t('board:top.offline')}</span>
          )}
          <div className="avatar-stack">
            {others.slice(0, 5).map((p) => <Avatar key={p.cid} name={p.name} color={p.color} size={28} title={t('board:top.peerHere', { name: p.name })} userId={p.uid} />)}
            <Avatar name={me.displayName} color={me.color} size={28} title={t('board:top.you')} userId={me.id} />
          </div>
          <Link to={`/t/${teamId}/tasks`} className="tool-btn" aria-label={t('board:top.tasks')} data-tip={t('board:top.taskBoard')} data-tip-pos="bottom">
            <SquareKanban size={18} />
          </Link>
          {(doc || (pages && pages.length > 0)) && (
            <Menu button={<Download size={17} />} label={t('export.title')} className="tool-btn" align="right">
              {doc && (
                <>
                  <div className="menu-label">{t('export.currentPage')}</div>
                  <MenuItem icon={<FileDown size={15} />} onClick={() => void downloadExport('page', 'md')}>{t('export.markdown')}</MenuItem>
                  <MenuItem icon={<FileDown size={15} />} onClick={() => void downloadExport('page', 'pdf')}>{t('export.pdf')}</MenuItem>
                </>
              )}
              {doc && pages && pages.length > 0 && <div className="menu-sep" />}
              {pages && pages.length > 0 && (
                <>
                  <div className="menu-label">{t('export.wholeNotebook')}</div>
                  <MenuItem icon={<FileDown size={15} />} onClick={() => void downloadExport('notebook', 'md')}>{t('export.markdown')}</MenuItem>
                  <MenuItem icon={<FileDown size={15} />} onClick={() => void downloadExport('notebook', 'pdf')}>{t('export.pdf')}</MenuItem>
                </>
              )}
            </Menu>
          )}
          <button
            className={cx('ai-toggle', assistant && 'on')}
            onClick={() => setAssistant(!assistant)}
            aria-pressed={assistant}
            aria-label={t('askClaude')}
            data-tip={t('askClaude')}
            data-tip-pos="bottom"
          >
            <Sparkles size={16} /><span>Claude</span>
          </button>
        </div>
      </header>

      <div className={cx('nb-body', assistant && 'with-ai')}>
        <aside className="nb-side panel" aria-label={t('tree.label')}>
          <div className="nb-search">
            <Search size={14} className="faint" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search.placeholder')} aria-label={t('search.placeholder')} />
            {query && <button className="nb-clear" onClick={() => setQuery('')} aria-label={t('common:actions.close')}><X size={13} /></button>}
          </div>
          {hits ? (
            <ul className="nb-hits">
              {hits.map((h) => (
                <li key={h.id}>
                  <button onClick={() => { open(h.id); }} className={cx(h.id === currentId && 'on')}>
                    <b>{h.title || t('untitled')}</b>
                    {h.path && <small className="faint">{h.path}</small>}
                    <span className="nb-snippet">{h.snippet}</span>
                  </button>
                </li>
              ))}
              {!hits.length && <li className="faint nb-none">{t('search.none')}</li>}
            </ul>
          ) : !pages ? <div className="nb-center"><Spinner /></div> : (
            <ul className="nb-tree">
              {rows.map((r, idx) => (
                <PageRow key={r.id} row={r} current={r.id === currentId} pages={pages} openUp={idx >= rows.length - 2 && rows.length > 3} onOpen={open} onToggle={toggle} onAction={(k, p) => void action(k, p)} />
              ))}
              {!rows.length && <li className="faint nb-none">{t('tree.empty')}</li>}
            </ul>
          )}
          <div className="nb-side-foot">
            <button className="btn sm primary grow" onClick={() => void create('blank')}><FilePlus2 size={15} />{t('tree.newPage')}</button>
            <Menu button={<ChevronDown size={15} />} label={t('tree.moreNew')} className="btn sm icon" align="right" up>
              <MenuItem icon={<FileText size={15} />} onClick={() => void create('blank')}>{t('tree.blank')}</MenuItem>
              <MenuItem icon={<Users size={15} />} onClick={() => void create('meeting')}>{t('tree.meeting')}</MenuItem>
              <MenuItem icon={<Table size={15} />} onClick={() => void create('table')}>{t('tree.table')}</MenuItem>
            </Menu>
            <button className="btn sm icon ghost nb-trash" onClick={() => setModal({ kind: 'trash' })} aria-label={t('trash.title')} title={t('trash.title')}>
              <Trash2 size={15} />{trashCount > 0 && <span className="nb-count">{trashCount}</span>}
            </button>
          </div>
        </aside>

        <main className="nb-main">
          {doc || loadingDoc ? (
            <>
              <div className="nb-sticky">
              <div className="nb-toolbar panel" role="toolbar" aria-label={t('toolbar.label')}>
                <ToolButton label={t('toolbar.h1')} onRun={() => block('h1')}><Heading1 size={16} /></ToolButton>
                <ToolButton label={t('toolbar.h2')} onRun={() => block('h2')}><Heading2 size={16} /></ToolButton>
                <ToolButton label={t('toolbar.h3')} onRun={() => block('h3')}><Heading3 size={16} /></ToolButton>
                <ToolButton label={t('toolbar.paragraph')} onRun={() => block('p')}><Pilcrow size={16} /></ToolButton>
                <span className="nb-sep" />
                <ToolButton label={t('toolbar.bold')} keys="Ctrl+B" onRun={() => exec('bold')}><Bold size={16} /></ToolButton>
                <ToolButton label={t('toolbar.italic')} keys="Ctrl+I" onRun={() => exec('italic')}><Italic size={16} /></ToolButton>
                <ToolButton label={t('toolbar.strike')} onRun={() => exec('strikeThrough')}><Strikethrough size={16} /></ToolButton>
                <ToolButton label={t('toolbar.code')} onRun={inlineCode}><Code size={16} /></ToolButton>
                <span className="nb-sep" />
                <ToolButton label={t('toolbar.bullets')} keys="- " onRun={() => exec('insertUnorderedList')}><List size={16} /></ToolButton>
                <ToolButton label={t('toolbar.numbers')} keys="1. " onRun={() => exec('insertOrderedList')}><ListOrdered size={16} /></ToolButton>
                <ToolButton label={t('toolbar.checklist')} keys="[] " onRun={checklist}><ListChecks size={16} /></ToolButton>
                <ToolButton label={t('toolbar.quote')} keys="> " onRun={() => block('blockquote')}><Quote size={16} /></ToolButton>
                <ToolButton label={t('toolbar.codeBlock')} onRun={() => block('pre')}><SquareCode size={16} /></ToolButton>
                <ToolButton label={t('toolbar.line')} onRun={() => exec('insertHorizontalRule')}><Minus size={16} /></ToolButton>
                <ToolButton label={t('toolbar.table')} onRun={insertTable}><Table size={16} /></ToolButton>
                <span className="nb-sep" />
                <ToolButton label={t('toolbar.link')} keys="Ctrl+K" onRun={openLinkDialog}><Link2 size={16} /></ToolButton>
                <ToolButton label={t('toolbar.unlink')} onRun={() => exec('unlink')}><Unlink size={16} /></ToolButton>
                <ToolButton label={t('toolbar.task')} onRun={taskFromSelection}><SquareKanban size={16} /></ToolButton>
                <span className="grow" />
                <span className={cx('nb-save', save)} aria-live="polite">{saveLabel}</span>
                <ToolButton label={t('versions.title')} onRun={() => doc && setModal({ kind: 'versions' })}><History size={16} /></ToolButton>
              </div>

              {cellHead !== null && (
                <div className="nb-tablebar panel" role="toolbar" aria-label={t('table.label')}>
                  <span className="nb-tablebar-name"><Table size={14} />{t('table.label')}</span>
                  <ToolButton label={t('table.rowAbove')} onRun={() => tableOp('rowAbove')}><BetweenHorizontalStart size={16} /></ToolButton>
                  <ToolButton label={t('table.rowBelow')} onRun={() => tableOp('rowBelow')}><BetweenHorizontalEnd size={16} /></ToolButton>
                  <ToolButton label={t('table.colLeft')} onRun={() => tableOp('colLeft')}><BetweenVerticalStart size={16} /></ToolButton>
                  <ToolButton label={t('table.colRight')} onRun={() => tableOp('colRight')}><BetweenVerticalEnd size={16} /></ToolButton>
                  <span className="nb-sep" />
                  {!cellHead && <button type="button" className="btn sm ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('deleteRow')}>{t('table.deleteRow')}</button>}
                  <button type="button" className="btn sm ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('deleteCol')}>{t('table.deleteCol')}</button>
                  <button type="button" className="btn sm ghost danger" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('deleteTable')}>{t('table.deleteTable')}</button>
                  <span className="grow" />
                  <small className="faint nb-tablebar-hint">{t('table.hint')}</small>
                </div>
              )}

              {conflict && (
                <div className="nb-conflict" role="alert">
                  <TriangleAlert size={16} />
                  <span className="grow">{conflict.changedBy ? t('conflict.text', { name: conflict.changedBy }) : t('conflict.textAnon')}</span>
                  <button className="btn sm" onClick={() => showDoc(conflict)}>{t('conflict.theirs')}</button>
                  <button className="btn sm primary" onClick={() => void saveNow({ force: conflict.version })}>{t('conflict.mine')}</button>
                </div>
              )}
              </div>

              <article className="nb-sheet">
                <input
                  ref={titleRef}
                  className="nb-title"
                  value={title}
                  maxLength={PAGE_LIMITS.title}
                  placeholder={t('titlePlaceholder')}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    titleText.current = e.target.value;
                    schedule();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      editorRef.current?.focus();
                    }
                  }}
                  aria-label={t('titlePlaceholder')}
                />
                {doc && (
                  <p className="nb-meta faint">
                    {doc.changedBy ? t('meta.changed', { name: doc.changedBy, ago: fmtAgo(doc.updatedAt) }) : t('meta.created', { ago: fmtAgo(doc.createdAt) })}
                    {doc.changedByAi && <span className="chip nb-ai-chip"><Sparkles size={11} />{t('ai')}</span>}
                  </p>
                )}
                <div
                  ref={editorRef}
                  className={cx('nb-content nb-editor', empty && 'empty')}
                  contentEditable={!!doc}
                  suppressContentEditableWarning
                  role="textbox"
                  aria-multiline="true"
                  aria-label={t('editorLabel')}
                  data-placeholder={t('editorPlaceholder')}
                  spellCheck
                  onFocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
                  onInput={(e) => {
                    const ev = e.nativeEvent as InputEvent;
                    const converted = ev.inputType === 'insertText' && ev.data === ' ' && shortcut();
                    updateEmpty();
                    if (!converted) schedule();
                  }}
                  onBlur={() => { if (dirty.current) void saveNow(); }}
                  onKeyDown={onKeyDown}
                  onClick={onClick}
                  onPaste={onPaste}
                />
                <p className="nb-hint faint">{t('linkHint')}</p>
                {loadingDoc && !doc && <div className="nb-center"><Spinner /></div>}
              </article>

              {doc && (
                <section className="nb-extras">
                  <div className="nb-extra">
                    <h4><SquareKanban size={14} />{t('tasks.title')}</h4>
                    {doc.tasks.length ? (
                      <ul className="nb-chips">
                        {doc.tasks.map((x) => (
                          <li key={x.id} className={cx('nb-task', x.status === 'done' && 'done')}>
                            <Link to={`/t/${teamId}/tasks`}>{x.num ? <span className="faint">#{x.num}</span> : null} {x.title}</Link>
                            <small className="faint">{statusLabel(x.status)}</small>
                            <button
                              className="nb-unlink"
                              aria-label={t('tasks.unlink')}
                              title={t('tasks.unlink')}
                              onClick={async () => {
                                try {
                                  const r = await api.del<{ page: PageDoc }>(`/pages/${doc.id}/tasks/${x.id}`);
                                  docRef.current = { ...docRef.current!, tasks: r.page.tasks };
                                  setDoc(docRef.current);
                                } catch (err) {
                                  toast(errText(err, t('common:errors.generic')), 'error');
                                }
                              }}
                            ><X size={12} /></button>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="faint">{t('tasks.empty')}</p>}
                    <button className="btn sm ghost" onClick={() => setModal({ kind: 'task', title: '' })}><Plus size={14} />{t('tasks.link')}</button>
                  </div>
                  <div className="nb-extra">
                    <h4><CornerDownRight size={14} />{t('backlinks.title')}</h4>
                    {doc.backlinks.length ? (
                      <ul className="nb-chips">
                        {doc.backlinks.map((b) => (
                          <li key={`${b.kind}:${b.id}`}>
                            {b.kind === 'page' && b.boardId === boardId
                              ? <button className="nb-backlink" onClick={() => open(b.id)}><FileText size={13} />{b.title || t('untitled')}</button>
                              : <Link className="nb-backlink" to={`/t/${teamId}/b/${b.boardId}?${b.kind === 'page' ? 'page' : 'item'}=${b.id}`}>
                                {b.kind === 'page' ? <FileText size={13} /> : <NotebookText size={13} />}{b.title || t('untitled')} <small className="faint">· {b.boardName}</small>
                              </Link>}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="faint">{t('backlinks.empty')}</p>}
                  </div>
                </section>
              )}
            </>
          ) : pages ? (
            <div className="nb-center nb-start">
              <NotebookText size={34} className="faint" />
              <h3>{t('start.title')}</h3>
              <p className="muted">{t('start.text')}</p>
              <div className="row">
                <button className="btn primary" onClick={() => void create('blank')}><FilePlus2 size={15} />{t('tree.blank')}</button>
                <button className="btn" onClick={() => void create('meeting')}><Users size={15} />{t('tree.meeting')}</button>
                <button className="btn" onClick={() => void create('table')}><Table size={15} />{t('tree.table')}</button>
              </div>
            </div>
          ) : <div className="nb-center"><Spinner /></div>}
        </main>
      </div>

      <AssistantPanel teamId={teamId} boardId={boardId} notebook pageTitle={doc ? (title.trim() || t('untitled')) : null} />

      {modal?.kind === 'trash' && (
        <TrashModal boardId={boardId} onClose={() => setModal(null)} onRestored={(id) => { setModal(null); void loadList().then(() => open(id)); }} />
      )}
      {modal?.kind === 'versions' && doc && (
        <VersionsModal page={doc} onClose={() => setModal(null)} onRestored={(next) => { setModal(null); showDoc(next); void loadList(); }} />
      )}
      {modal?.kind === 'link' && pages && <LinkModal pages={pages.filter((p) => p.id !== currentId)} onClose={() => setModal(null)} onPick={insertLink} />}
      {modal?.kind === 'task' && doc && (
        <TaskModal
          teamId={teamId}
          page={doc}
          initialTitle={modal.title}
          onClose={() => setModal(null)}
          onLinked={(next) => {
            setModal(null);
            docRef.current = { ...docRef.current!, tasks: next.tasks };
            setDoc(docRef.current);
            toast(t('tasks.linked'), 'ok');
          }}
        />
      )}
    </div>
  );
}
