import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, Columns3, CornerDownRight, Spline, Group, LayoutGrid, PanelRight, Rows3,
  Database, ListTree, Network, Table2, Ungroup, Workflow,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft, Plus, Braces, BringToFront, Circle, CircleHelp, ClipboardList, Copy, Diamond, Download, Eraser, Expand, ExternalLink, FileDown, FileText,
  Frame, Hand, Highlighter, Image as ImageIcon, Link2, ListChecks, Maximize, Minus, MousePointer2, MoveUpRight, Palette, Pencil, Redo2, Repeat,
  SendToBack, Shapes, Sparkles, Square, SquareKanban, StickyNote, Trash2, Type, Undo2, Upload, WifiOff, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { i18n } from '../i18n/index.ts';
import { api, fileUrl } from '../lib/api.ts';
import { live } from '../lib/socket.ts';
import type { LiveStatus } from '../lib/socket.ts';
import { findRepo, isMulti, qualifyRef } from '../lib/repos.ts';
import { cx, HUES, looksLikeUrl, PASTEL, pastel, safeUrl, VIVID } from '../lib/util.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { Avatar, BoardIcon, Menu, MenuItem, Modal, Spinner, toast } from '../ui.tsx';
import { CARD_KEY, CARDS, isCard, isMany, isRelation, notationOf, ratioOf } from '../../shared/er.ts';
import type { Card, Notation } from '../../shared/er.ts';
import { addField, addForeignKey, copySql, importSql, makeJunction, PRESETS, setRelation } from './er-actions.ts';
import { Canvas } from './Canvas.tsx';
import { AssistantPanel } from './Assistant.tsx';
import NotebookPage from '../notebook/NotebookPage.tsx';
import { OutlinePanel } from './Outline.tsx';
import { DetailsPanel } from './Details.tsx';
import { BoardMarksButton } from './marks.tsx';
import { RepoButton } from './code.tsx';
import { PlayButton } from './player.tsx';
import { addFiles, addLink } from './media.ts';
import { RoleMenu } from './RoleMenu.tsx';
import { groupWithNotice, ungroupWithNotice } from './group-actions.ts';
import { exportBoard } from './export.ts';
import type { ExportFormat } from './export.ts';
import {
  addItem, alignSelection, arrangeSelection, bboxOf, bendsOf, bringToFront, clearBends, closeBoard, commit, deleteSelection, distributeSelection,
  duplicateSelection, fitView, flyTo, openBoard, redo, routeOf, sendToBack, setAssistant, setLineRouteDefault, setOutline, setSelectionRoute, setTool,
  syncHeight, tidyBoard, undo, unitsOf, useBoard, viewCenter, viewport, withFrameChildren, zoomAt,
} from './store.ts';
import type { ShapeKind, Tool } from './store.ts';

// ───────────────────────── Kleinteile ─────────────────────────

function useLiveStatus(): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>(live.status);
  useEffect(() => live.onStatus(setStatus), []);
  return status;
}

function Swatches({ value, onPick, kind }: { value?: string; onPick: (hue: string) => void; kind: 'pastel' | 'ink' }) {
  const { t } = useTranslation('board');
  const hues: string[] = kind === 'ink' ? ['auto', ...HUES.filter((h) => h !== 'gray'), 'gray'] : [...HUES];
  return (
    <div className="swatches">
      {hues.map((h) => (
        <button
          key={h}
          type="button"
          className={cx('swatch', value === h && 'on')}
          style={{ background: h === 'auto' ? 'var(--ink)' : kind === 'ink' ? VIVID[h] : PASTEL[h] }}
          onClick={() => onPick(h)}
          aria-label={t('swatch.color', { color: h === 'auto' ? t('swatch.default') : h })}
          title={h === 'auto' ? t('swatch.default') : undefined}
        />
      ))}
    </div>
  );
}

function TipButton({ label, hint, active, onClick, children, disabled }: {
  label: string; hint?: string; active?: boolean; onClick: () => void; children: ReactNode; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={cx('tool-btn', active && 'on')}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      data-tip={hint ? `${label}  ${hint}` : label}
    >
      {children}
    </button>
  );
}

// ───────────────────────── Aufräumen ─────────────────────────

/** Räumt Diagramme auf (ohne `ids` den ganzen Bereich) und sagt, was passiert ist. Mit `colors` bekommen die Pfeile Farben. */
function runTidy(ids?: string[], colors = false) {
  const res = tidyBoard(ids, { colors });
  if (!res.diagrams) {
    toast(i18n.t(ids ? 'board:tidy.nothingSelection' : 'board:tidy.nothingBoard'), 'info', 5200);
  } else if (!res.ops.length) {
    toast(i18n.t(colors ? 'board:tidy.alreadyColors' : 'board:tidy.already'), 'ok');
  } else {
    // Zwei Zahlen: Diagramme (eins oder mehrere) und – mit Farben – wie viele Farben (Mehrzahl über count)
    const text = !colors
      ? i18n.t('board:tidy.done', { count: res.diagrams })
      : res.diagrams === 1
        ? i18n.t('board:tidy.doneColorsOne', { count: res.colors })
        : i18n.t('board:tidy.doneColorsMany', { count: res.colors, diagrams: res.diagrams });
    toast(text, 'ok', 5200);
    // Die Kamera fliegt zum aufgeräumten Bereich, während die Elemente an ihren Platz gleiten (ohne Bewegung: Sprung)
    if (!ids) flyTo(useBoard.getState().ids);
  }
}

/** Was „Aufräumen“ oben rechts erfasst: die Auswahl, wenn mehr als ein Objekt oder ein Rahmen gewählt ist, sonst den ganzen Bereich. */
function tidyScope(): string[] | undefined {
  const s = useBoard.getState();
  return unitsOf(s.selection, s.items).length > 1 || s.selection.some((id) => s.items[id]?.type === 'frame') ? s.selection : undefined;
}

/** Knopf „Aufräumen“ mit kleinem Menü: einfach ordnen oder dazu die Pfeile einfärben. */
function TidyMenu({ ids, size = 18, className = 'tool-btn', align = 'right' }: {
  ids?: () => string[] | undefined; size?: number; className?: string; align?: 'left' | 'right';
}) {
  const { t } = useTranslation('board');
  const scope = () => (ids ? ids() : tidyScope());
  return (
    <Menu button={<Workflow size={size} />} label={t('tidy.label')} className={className} align={align}>
      <div className="menu-label">{scope() ? t('tidy.scopeSelection') : t('tidy.scopeBoard')}</div>
      <MenuItem icon={<Workflow size={16} />} onClick={() => runTidy(scope())}>{t('tidy.sort')}</MenuItem>
      <MenuItem icon={<Palette size={16} />} onClick={() => runTidy(scope(), true)}>{t('tidy.sortColors')}</MenuItem>
      <p className="menu-note">{t('tidy.colorsNote')}</p>
    </Menu>
  );
}

// ───────────────────────── Exportieren ─────────────────────────

// Beschriftungen sind Formatnamen (bleiben gleich); der Hinweis kommt beim Anzeigen aus board:export.hints.<format>
const EXPORTS: { format: ExportFormat; label: string; icon: ReactNode }[] = [
  { format: 'png', label: 'PNG', icon: <ImageIcon size={16} /> },
  { format: 'pdf', label: 'PDF', icon: <FileText size={16} /> },
  { format: 'svg', label: 'SVG', icon: <Shapes size={16} /> },
  { format: 'json', label: 'JSON', icon: <Braces size={16} /> },
];

/** Inhalt des Export-Menüs: Was (ganzer Bereich oder Auswahl) und in welchem Format. */
function ExportChoices({ boardId, start }: { boardId: string; start: 'board' | 'selection' }) {
  const { t } = useTranslation('board');
  const selection = useBoard((s) => s.selection);
  const empty = useBoard((s) => s.ids.length === 0);
  const [what, setWhat] = useState(start);
  const only = what === 'selection' && selection.length > 0;
  return (
    <>
      {selection.length > 0 ? (
        // Ein Klick hier soll das Menü nicht schließen
        <div className="seg export-scope" onClick={(e) => e.stopPropagation()}>
          <button type="button" aria-pressed={!only} onClick={() => setWhat('board')}>{t('export.wholeBoard')}</button>
          <button type="button" aria-pressed={only} onClick={() => setWhat('selection')}>{t('export.onlySelection')}</button>
        </div>
      ) : (
        <div className="menu-label">{t('export.exportBoard')}</div>
      )}
      {EXPORTS.map((x) => (
        <MenuItem
          key={x.format}
          icon={x.icon}
          onClick={() => {
            if (empty) toast(t('export.empty'), 'info');
            else void exportBoard(boardId, x.format, only ? selection : undefined);
          }}
        >
          <b>{x.label}</b><span className="export-hint">{t(`export.hints.${x.format}`)}</span>
        </MenuItem>
      ))}
      <p className="menu-note">
        {only ? t('export.noteSelection') : t('export.noteTip')}
        {' '}{t('export.noteTheme')}
      </p>
    </>
  );
}

/** Knopf „Exportieren“: in der Kopfzeile mit Beschriftung, in der Leiste über der Auswahl als Symbol. */
function ExportMenu({ boardId, start = 'board', compact = false }: { boardId: string; start?: 'board' | 'selection'; compact?: boolean }) {
  const { t } = useTranslation(['board', 'common']);
  return (
    <Menu
      button={compact ? <FileDown size={17} /> : <><FileDown size={16} /><span>{t('common:actions.export')}</span></>}
      label={start === 'selection' ? t('export.selectionLabel') : t('export.menuLabel')}
      className={compact ? 'tool-btn' : 'export-toggle'}
      align={compact ? 'left' : 'right'}
    >
      <ExportChoices boardId={boardId} start={start} />
    </Menu>
  );
}

// ───────────────────────── Kopfzeile ─────────────────────────

function TopBar({ teamId, boardId }: { teamId: string; boardId: string }) {
  const { t } = useTranslation(['board', 'common']);
  const board = useTeam((s) => s.boards.find((b) => b.id === boardId));
  const peers = useBoard((s) => s.peers);
  const me = useAuth((s) => s.me)!;
  const status = useLiveStatus();
  const assistant = useBoard((s) => s.assistant);
  const outline = useBoard((s) => s.outline);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');

  async function saveName(e?: FormEvent) {
    e?.preventDefault();
    setRenaming(false);
    const next = name.trim();
    if (!board || !next || next === board.name) return;
    try {
      await api.patch(`/boards/${board.id}`, { name: next });
      await useTeam.getState().reload();
    } catch (err: any) {
      toast(err?.message || t('top.renameFailed'), 'error');
    }
  }

  // Mehrere Tabs derselben Person nur einmal zeigen
  const others = peers.filter((p, i) => p.uid !== me.id && peers.findIndex((q) => q.uid === p.uid) === i);

  return (
    <header className="board-top">
      <div className="board-top-left panel">
        <Link to={`/t/${teamId}`} className="tool-btn" aria-label={t('top.backToBoards')} data-tip={t('top.allBoards')} data-tip-pos="bottom">
          <ArrowLeft size={18} />
        </Link>
        {board && (
          <>
            <span className="board-dot" style={{ background: pastel(board.color) }}><BoardIcon name={board.icon} size={13} /></span>
            {renaming ? (
              <form onSubmit={saveName}>
                <input
                  className="board-name-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => saveName()}
                  onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)}
                  maxLength={60}
                  autoFocus
                />
              </form>
            ) : (
              <button className="board-name" title={t('common:actions.rename')} onClick={() => { setName(board.name); setRenaming(true); }}>
                {board.name}
              </button>
            )}
          </>
        )}
      </div>

      <div className="board-top-right panel">
        {status !== 'online' && (
          <span className="chip danger" title={t('top.offlineHint')}>
            <WifiOff size={13} />{t('top.offline')}
          </span>
        )}
        <div className="avatar-stack">
          {others.slice(0, 5).map((p) => <Avatar key={p.cid} name={p.name} color={p.color} size={28} title={t('top.peerHere', { name: p.name })} userId={p.uid} />)}
          <Avatar name={me.displayName} color={me.color} size={28} title={t('top.you')} userId={me.id} />
        </div>
        <PlayButton />
        <RepoButton />
        <BoardMarksButton boardId={boardId} />
        <TidyMenu />
        <button
          className={cx('tool-btn', outline && 'on')}
          onClick={() => setOutline(!outline)}
          aria-pressed={outline}
          aria-label={t('top.layers')}
          data-tip={`${t('top.layersTip')}  O`}
          data-tip-pos="bottom"
        >
          <ListTree size={18} />
        </button>
        <ExportMenu boardId={boardId} />
        <Link to={`/t/${teamId}/tasks`} className="tool-btn" aria-label={t('top.tasks')} data-tip={t('top.taskBoard')} data-tip-pos="bottom">
          <SquareKanban size={18} />
        </Link>
        <button
          className={cx('ai-toggle', assistant && 'on')}
          onClick={() => setAssistant(!assistant)}
          aria-pressed={assistant}
          aria-label={t('top.planWithClaude')}
          data-tip={t('top.planWithClaude')}
          data-tip-pos="bottom"
        >
          <Sparkles size={16} /><span>Claude</span>
        </button>
      </div>
    </header>
  );
}

// ───────────────────────── Werkzeugleiste ─────────────────────────

// Beschriftung beim Anzeigen: board:shapes.<kind>
const SHAPES: { kind: ShapeKind; icon: ReactNode }[] = [
  { kind: 'rect', icon: <Square size={17} /> },
  { kind: 'ellipse', icon: <Circle size={17} /> },
  { kind: 'diamond', icon: <Diamond size={17} /> },
];

/** Knopf mit Dialog: CREATE-TABLE-Anweisungen einfügen und daraus ein ER-Modell bauen. */
function SqlImport({ label }: { label?: string }) {
  const { t } = useTranslation(['board', 'common']);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  return (
    <>
      <button className="btn sm" onClick={() => setOpen(true)}><Database size={14} />{label ?? t('sql.paste')}</button>
      {open && (
        <Modal title={t('sql.title')} onClose={() => setOpen(false)} width={620}
          footer={(
            <>
              <button className="btn ghost" onClick={() => setOpen(false)}>{t('common:actions.cancel')}</button>
              <button className="btn primary" disabled={!text.trim()} onClick={() => { if (importSql(text)) { setOpen(false); setText(''); } }}>{t('sql.create')}</button>
            </>
          )}
        >
          <p className="muted" style={{ marginTop: 0 }}>
            {t('sql.intro')}
          </p>
          <textarea
            className="textarea sql-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={t('sql.placeholder')}
            rows={14}
            autoFocus
            spellCheck={false}
          />
        </Modal>
      )}
    </>
  );
}

/** Beziehung zwischen zwei Tabellen einstellen: Kardinalität je Ende, Darstellung, Fremdschlüssel, Zwischentabelle. */
function RelationMenu({ line }: { line: Item }) {
  // Kardinalitäten: Schlüssel aus shared/er.ts (CARD_KEY, Namensraum items)
  const { t } = useTranslation(['board', 'items']);
  const items = useBoard.getState().items;
  const A = items[line.data.from];
  const B = items[line.data.to];
  const cardA: Card | null = isCard(line.data.cardA) ? line.data.cardA : null;
  const cardB: Card | null = isCard(line.data.cardB) ? line.data.cardB : null;
  const notation = notationOf(line);
  const relation = isRelation(line);
  const name = (it?: Item) => (it?.type === 'entity' ? String(it.data.name || t('relation.table')) : t('relation.start'));
  const nm = relation && cardA && cardB && isMany(cardA) && isMany(cardB);
  return (
    <Menu
      button={<Network size={17} />}
      label={relation && cardA && cardB ? t('relation.labelRatio', { ratio: ratioOf(cardA, cardB) }) : t('relation.asRelation')}
      className={cx('tool-btn', relation && 'on')}
      align="left"
    >
      <div className="rel-menu" onClick={(e) => e.stopPropagation()}>
        <div className="menu-label">{t('relation.title')}</div>
        <div className="opt-row rel-presets">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              className={cx('btn sm', cardA === p.a && cardB === p.b && 'on')}
              onClick={() => setRelation(line.id, { cardA: p.a, cardB: p.b, notation })}
            >
              {p.label}
            </button>
          ))}
        </div>
        {relation && (
          <>
            <label className="rel-end">
              <span>{t('relation.atEnd', { name: name(A) })}</span>
              <select className="select sm" value={cardA ?? ''} onChange={(e) => setRelation(line.id, { cardA: e.target.value as Card, cardB: cardB ?? 'zero-many', notation })}>
                {CARDS.map((c) => <option key={c} value={c}>{t(CARD_KEY[c])}</option>)}
              </select>
            </label>
            <label className="rel-end">
              <span>{t('relation.atEnd', { name: line.data.to && B?.type === 'entity' ? name(B) : t('relation.end') })}</span>
              <select className="select sm" value={cardB ?? ''} onChange={(e) => setRelation(line.id, { cardA: cardA ?? 'one', cardB: e.target.value as Card, notation })}>
                {CARDS.map((c) => <option key={c} value={c}>{t(CARD_KEY[c])}</option>)}
              </select>
            </label>
            <div className="menu-label">{t('relation.notation')}</div>
            <div className="seg rel-notation">
              {([['crow', t('relation.crowFoot')], ['chen', '1 : n'], ['minmax', '(min,max)']] as [Notation, string][]).map(([n, label]) => (
                <button key={n} className={notation === n ? 'on' : ''} onClick={() => setRelation(line.id, { cardA: cardA ?? 'one', cardB: cardB ?? 'zero-many', notation: n })}>{label}</button>
              ))}
            </div>
            {A?.type === 'entity' && B?.type === 'entity' && (
              nm
                ? <button className="btn sm block" onClick={() => makeJunction(line.id)}><Table2 size={14} />{t('relation.junction')}</button>
                : <button className="btn sm block" onClick={() => addForeignKey(line.id)}><Network size={14} />{t('relation.foreignKey')}</button>
            )}
            <button className="btn sm ghost block" onClick={() => setRelation(line.id, null)}>{t('relation.plainArrow')}</button>
          </>
        )}
      </div>
    </Menu>
  );
}

function ToolOptions() {
  const { t } = useTranslation('board');
  const tool = useBoard((s) => s.tool);
  const penColor = useBoard((s) => s.penColor);
  const penSize = useBoard((s) => s.penSize);
  const marker = useBoard((s) => s.marker);
  const shapeKind = useBoard((s) => s.shapeKind);
  const noteColor = useBoard((s) => s.noteColor);
  const lineRoute = useBoard((s) => s.lineRoute);

  if (tool === 'note') {
    return (
      <div className="tool-options panel">
        <Swatches kind="pastel" value={noteColor} onPick={(noteColor) => useBoard.setState({ noteColor })} />
      </div>
    );
  }
  if (tool === 'pen') {
    return (
      <div className="tool-options panel">
        <Swatches kind="ink" value={penColor} onPick={(penColor) => useBoard.setState({ penColor })} />
        <div className="opt-row">
          {[2, 4, 8, 14].map((s) => (
            <button key={s} className={cx('size-btn', penSize === s && 'on')} onClick={() => useBoard.setState({ penSize: s })} aria-label={t('options.strokeWidth', { size: s })}>
              <i style={{ width: s + 2, height: s + 2 }} />
            </button>
          ))}
          <span className="opt-sep" />
          <button className={cx('tool-btn', marker && 'on')} onClick={() => useBoard.setState({ marker: !marker })} aria-pressed={marker} aria-label={t('options.highlighter')} data-tip={t('options.highlighter')} data-tip-pos="bottom">
            <Highlighter size={17} />
          </button>
        </div>
      </div>
    );
  }
  if (tool === 'shape') {
    return (
      <div className="tool-options panel">
        <div className="opt-row">
          {SHAPES.map((s) => (
            <button key={s.kind} className={cx('tool-btn', shapeKind === s.kind && 'on')} onClick={() => useBoard.setState({ shapeKind: s.kind })} aria-label={t(`shapes.${s.kind}`)} aria-pressed={shapeKind === s.kind}>
              {s.icon}
            </button>
          ))}
        </div>
        <Swatches kind="ink" value={penColor} onPick={(penColor) => useBoard.setState({ penColor })} />
      </div>
    );
  }
  if (tool === 'entity') {
    return (
      <div className="tool-options panel">
        <span className="opt-hint">{t('options.entityHint')}</span>
        <SqlImport />
      </div>
    );
  }
  if (tool === 'line' || tool === 'arrow') {
    return (
      <div className="tool-options panel">
        <div className="opt-row">
          <button className={cx('tool-btn', lineRoute === 'straight' && 'on')} onClick={() => setLineRouteDefault('straight')} aria-label={t('options.straight')} aria-pressed={lineRoute === 'straight'} data-tip={t('options.straight')} data-tip-pos="bottom">
            <Minus size={17} />
          </button>
          <button className={cx('tool-btn', lineRoute === 'elbow' && 'on')} onClick={() => setLineRouteDefault('elbow')} aria-label={t('options.elbow')} aria-pressed={lineRoute === 'elbow'} data-tip={t('options.elbowTip')} data-tip-pos="bottom">
            <CornerDownRight size={17} />
          </button>
        </div>
        <Swatches kind="ink" value={penColor} onPick={(penColor) => useBoard.setState({ penColor })} />
      </div>
    );
  }
  return null;
}

function Toolbar({ teamId }: { teamId: string }) {
  const { t } = useTranslation(['board', 'common']);
  const tool = useBoard((s) => s.tool);
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const maxUpload = useAuth((s) => s.config?.maxUploadMb ?? 200);

  // Beschriftung aus board:tools.<werkzeug>, dazu die Taste
  const btn = (which: Tool, key: string, icon: ReactNode) => (
    <TipButton label={t(`tools.${which}`)} hint={key} active={tool === which} onClick={() => { setLinkOpen(false); setTool(tool === which && which !== 'select' ? 'select' : which); }}>
      {icon}
    </TipButton>
  );

  function submitLink(e: FormEvent) {
    e.preventDefault();
    const url = looksLikeUrl(link);
    if (!url) {
      toast(t('toolbar.notALink'), 'error');
      return;
    }
    void addLink(url, viewCenter());
    setLink('');
    setLinkOpen(false);
  }

  return (
    <div className="toolbar-wrap">
      <nav className="toolbar panel" aria-label={t('toolbar.label')}>
        {btn('select', 'V', <MousePointer2 size={18} />)}
        {btn('hand', 'H', <Hand size={18} />)}
        <span className="tool-sep" />
        {btn('note', 'N', <StickyNote size={18} />)}
        {btn('text', 'T', <Type size={18} />)}
        {btn('checklist', 'C', <ListChecks size={18} />)}
        {btn('shape', 'R', <Shapes size={18} />)}
        {btn('arrow', 'A', <MoveUpRight size={18} />)}
        {btn('line', 'L', <Minus size={18} />)}
        {btn('pen', 'P', <Pencil size={18} />)}
        {btn('eraser', 'E', <Eraser size={18} />)}
        {btn('frame', 'F', <Frame size={18} />)}
        {btn('entity', 'D', <Table2 size={18} />)}
        <span className="tool-sep" />
        <TipButton label={t('toolbar.upload')} onClick={() => fileInput.current?.click()}>
          <Upload size={18} />
        </TipButton>
        <TipButton label={t('toolbar.link')} active={linkOpen} onClick={() => setLinkOpen((o) => !o)}>
          <Link2 size={18} />
        </TipButton>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void addFiles(teamId, files, viewCenter(), maxUpload);
          }}
        />
      </nav>
      {linkOpen ? (
        <form className="tool-options panel link-form" onSubmit={submitLink}>
          <input className="input sm" value={link} onChange={(e) => setLink(e.target.value)} placeholder={t('toolbar.linkPlaceholder')} autoFocus onKeyDown={(e) => e.key === 'Escape' && setLinkOpen(false)} />
          <button className="btn primary sm">{t('common:actions.add')}</button>
        </form>
      ) : (
        <ToolOptions />
      )}
    </div>
  );
}

// ───────────────────────── Leiste über der Auswahl ─────────────────────────

const COLOR_KIND: Partial<Record<Item['type'], 'pastel' | 'ink'>> = {
  note: 'pastel', frame: 'pastel', shape: 'ink', draw: 'ink', line: 'ink', text: 'ink',
};
const TEXT_SIZES: [string, number][] = [['S', 16], ['M', 24], ['L', 40], ['XL', 64]];

function SelectionBar({ boardId }: { boardId: string }) {
  const { t } = useTranslation(['board', 'common']);
  const sel = useBoard(useShallow((s) => s.selection.map((id) => s.items[id]).filter(Boolean)));
  const view = useBoard((s) => s.view);
  const editingId = useBoard((s) => s.editingId);
  const tool = useBoard((s) => s.tool);
  const [colors, setColors] = useState(false);
  const [align, setAlign] = useState(false);
  const panel = useBoard((s) => s.panel);
  const selKey = sel.map((i) => i.id).join(',');
  useEffect(() => {
    setColors(false);
    setAlign(false);
  }, [selKey]);

  if (!sel.length || editingId || tool !== 'select') return null;
  const box = bboxOf(sel)!;
  const one = sel.length === 1 ? sel[0] : null;
  const colorable = sel.filter((i) => COLOR_KIND[i.type]);
  const colorKind = colorable.length && colorable.every((i) => COLOR_KIND[i.type] === COLOR_KIND[colorable[0].type]) ? COLOR_KIND[colorable[0].type]! : null;

  const hasFrame = sel.some((i) => i.type === 'frame');
  const cxScreen = (box.x + box.w / 2) * view.k + view.x;
  let top = box.y * view.k + view.y - (hasFrame ? 80 : 56);
  if (top < 64) top = Math.min((box.y + box.h) * view.k + view.y + 16, viewport.h - 120);
  const left = Math.min(Math.max(cxScreen, 190), Math.max(190, viewport.w - 190));

  const setColor = (hue: string) => {
    commit(colorable.map((i) => ({ op: 'patch', id: i.id, patch: { data: { color: hue } } })));
  };

  async function toTask(note: Item) {
    const title = String(note.data.text ?? '').trim().split('\n')[0].slice(0, 200);
    if (!title) {
      toast(t('selection.noteEmpty'), 'error');
      return;
    }
    try {
      await useTeam.getState().createTask({ title, description: String(note.data.text ?? '').trim(), boardId, status: 'backlog' });
      toast(i18n.t('board:selection.taskCreated'), 'ok');
    } catch (err: any) {
      toast(err?.message || i18n.t('board:selection.taskFailed'), 'error');
    }
  }

  const fileId = one?.data.fileId as string | undefined;
  const url = one && (one.type === 'link' || one.type === 'embed') ? safeUrl(one.data.url) : null;
  const lines = sel.filter((i) => i.type === 'line');
  const allElbow = lines.length > 0 && lines.every((l) => routeOf(l) === 'elbow');
  const bent = lines.some((l) => bendsOf(l).length > 0);
  const allItems = useBoard.getState().items;
  const units = unitsOf(sel.map((i) => i.id), allItems).length;
  const frames = sel.filter((i) => i.type === 'frame').length;
  const groupSize = one?.type === 'frame' ? withFrameChildren([one.id], allItems).length - 1 : 0;

  return (
    <div className="selbar panel" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      {colorKind && (
        <div className="selbar-pop-wrap">
          <button className={cx('tool-btn', colors && 'on')} onClick={() => { setColors((c) => !c); setAlign(false); }} aria-label={t('selection.color')} data-tip={t('selection.color')}>
            <Palette size={17} />
          </button>
          {colors && (
            <div className="selbar-pop panel">
              <Swatches kind={colorKind} value={colorable.length === 1 ? colorable[0].data.color : undefined} onPick={setColor} />
            </div>
          )}
        </div>
      )}
      {one?.type === 'text' && (
        <div className="selbar-sizes">
          {TEXT_SIZES.map(([label, size]) => (
            <button
              key={label}
              className={cx('size-label', (Number(one.data.size) || 24) === size && 'on')}
              onClick={() => {
                commit([{ op: 'patch', id: one.id, patch: { data: { size } } }]);
                syncHeight(one.id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {lines.length > 0 && (
        <button
          className={cx('tool-btn', allElbow && 'on')}
          onClick={() => setSelectionRoute(allElbow ? 'straight' : 'elbow')}
          aria-label={t('selection.elbow')}
          aria-pressed={allElbow}
          data-tip={allElbow ? t('selection.elbowOn') : t('selection.elbowOff')}
        >
          <CornerDownRight size={17} />
        </button>
      )}
      <RoleMenu items={sel} />
      {bent && (
        <button className="tool-btn" onClick={() => clearBends()} aria-label={t('selection.clearBends')} data-tip={t('selection.clearBendsTip')}>
          <Spline size={17} />
        </button>
      )}
      {one?.type === 'frame' && <TidyMenu ids={() => [one.id]} size={17} align="left" />}
      {one?.type === 'line' && <RelationMenu line={one} />}
      {one?.type === 'entity' && (
        <button className="tool-btn" onClick={() => addField(one.id)} aria-label={t('selection.addField')} data-tip={t('selection.addField')}>
          <Plus size={17} />
        </button>
      )}
      {sel.some((i) => i.type === 'entity') && (
        <button className="tool-btn" onClick={() => void copySql(sel.map((i) => i.id))} aria-label={t('selection.copySql')} data-tip={t('selection.copySqlTip')}>
          <Database size={17} />
        </button>
      )}
      {units > 1 && (
        <button className="tool-btn" onClick={groupWithNotice} aria-label={t('selection.group')} data-tip={`${t('selection.group')}  ${t('keys.group')}`}>
          <Group size={17} />
        </button>
      )}
      {frames > 0 && (
        <button className="tool-btn" onClick={ungroupWithNotice} aria-label={t('selection.ungroup')} data-tip={`${t('selection.ungroup')}  ${t('keys.ungroup')}`}>
          <Ungroup size={17} />
        </button>
      )}
      {one?.type === 'note' && (
        <button className="tool-btn" onClick={() => toTask(one)} aria-label={t('selection.toTask')} data-tip={t('selection.toTask')}>
          <ClipboardList size={17} />
        </button>
      )}
      {one?.type === 'image' && (
        <button className="tool-btn" onClick={() => useBoard.setState({ lightbox: one.id })} aria-label={t('selection.viewLarge')} data-tip={t('selection.viewLarge')}>
          <Expand size={17} />
        </button>
      )}
      {one?.type === 'video' && (
        <button
          className={cx('tool-btn', one.data.loop && 'on')}
          onClick={() => commit([{ op: 'patch', id: one.id, patch: { data: { loop: !one.data.loop } } }])}
          aria-label={t('selection.loop')}
          aria-pressed={!!one.data.loop}
          data-tip={t('selection.loopTip')}
        >
          <Repeat size={17} />
        </button>
      )}
      {fileId && (
        <a className="tool-btn" href={fileUrl(fileId, true)} aria-label={t('common:actions.download')} data-tip={t('common:actions.download')}>
          <Download size={17} />
        </a>
      )}
      {url && (
        <a className="tool-btn" href={url} target="_blank" rel="noopener noreferrer" aria-label={t('selection.openLink')} data-tip={t('selection.openLink')}>
          <ExternalLink size={17} />
        </a>
      )}
      {units > 1 && (
        <div className="selbar-pop-wrap">
          <button className={cx('tool-btn', align && 'on')} onClick={() => { setAlign((a) => !a); setColors(false); }} aria-label={t('selection.align')} data-tip={t('selection.alignTip')}>
            <AlignStartVertical size={17} />
          </button>
          {align && (
            <div className="selbar-pop panel align-pop">
              <div className="align-label">{t('align.title')}</div>
              <div className="opt-row">
                <button className="tool-btn" onClick={() => alignSelection('left')} aria-label={t('align.left')} data-tip={t('align.leftTip')}><AlignStartVertical size={17} /></button>
                <button className="tool-btn" onClick={() => alignSelection('hcenter')} aria-label={t('align.hcenter')} data-tip={t('align.hcenterTip')}><AlignCenterVertical size={17} /></button>
                <button className="tool-btn" onClick={() => alignSelection('right')} aria-label={t('align.right')} data-tip={t('align.rightTip')}><AlignEndVertical size={17} /></button>
                <span className="opt-sep" />
                <button className="tool-btn" onClick={() => alignSelection('top')} aria-label={t('align.top')} data-tip={t('align.topTip')}><AlignStartHorizontal size={17} /></button>
                <button className="tool-btn" onClick={() => alignSelection('vcenter')} aria-label={t('align.vcenter')} data-tip={t('align.vcenterTip')}><AlignCenterHorizontal size={17} /></button>
                <button className="tool-btn" onClick={() => alignSelection('bottom')} aria-label={t('align.bottom')} data-tip={t('align.bottomTip')}><AlignEndHorizontal size={17} /></button>
              </div>
              <div className="align-label">{t('align.distribute')}</div>
              <div className="opt-row">
                <button className="tool-btn" disabled={sel.length < 3} onClick={() => distributeSelection('x')} aria-label={t('align.distributeX')} data-tip={t('align.distributeX')}><AlignHorizontalDistributeCenter size={17} /></button>
                <button className="tool-btn" disabled={sel.length < 3} onClick={() => distributeSelection('y')} aria-label={t('align.distributeY')} data-tip={t('align.distributeY')}><AlignVerticalDistributeCenter size={17} /></button>
              </div>
              <div className="align-label">{t('tidy.label')}</div>
              <div className="opt-row">
                <button className="btn sm" onClick={() => arrangeSelection('grid')}><LayoutGrid size={15} />{t('align.grid')}</button>
                <button className="btn sm" onClick={() => arrangeSelection('row')}><Columns3 size={15} />{t('align.row')}</button>
                <button className="btn sm" onClick={() => arrangeSelection('column')}><Rows3 size={15} />{t('align.column')}</button>
              </div>
              <div className="opt-row">
                <button className="btn sm" onClick={() => runTidy(sel.map((i) => i.id))} data-tip={t('align.diagramTip')}><Workflow size={15} />{t('align.diagram')}</button>
                <button className="btn sm" onClick={() => runTidy(sel.map((i) => i.id), true)} data-tip={t('align.colorsTip')}><Palette size={15} />{t('align.colors')}</button>
              </div>
            </div>
          )}
        </div>
      )}
      <ExportMenu boardId={boardId} start="selection" compact />
      {one && (
        <button
          className={cx('tool-btn', panel === one.id && 'on')}
          onClick={() => useBoard.setState({ panel: panel === one.id ? null : one.id })}
          aria-label={t('selection.details')}
          data-tip={t('selection.detailsTip')}
        >
          <PanelRight size={17} />
        </button>
      )}
      {(colorKind || one) && <span className="opt-sep" />}
      <button className="tool-btn" onClick={bringToFront} aria-label={t('selection.toFront')} data-tip={t('selection.toFront')}><BringToFront size={17} /></button>
      <button className="tool-btn" onClick={sendToBack} aria-label={t('selection.toBack')} data-tip={t('selection.toBack')}><SendToBack size={17} /></button>
      <button className="tool-btn" onClick={duplicateSelection} aria-label={t('selection.duplicate')} data-tip={`${t('selection.duplicate')}  ${t('keys.duplicate')}`}><Copy size={17} /></button>
      <button className="tool-btn danger" onClick={deleteSelection} aria-label={t('common:actions.delete')} data-tip={`${t('common:actions.delete')}  ${t('keys.delete')}`}><Trash2 size={17} /></button>
      {units > 1 ? <span className="selbar-count">{units}</span> : groupSize > 0 && <span className="selbar-count" title={t('selection.groupSize', { count: groupSize })}>{groupSize}</span>}
    </div>
  );
}

// ───────────────────────── Fußleisten ─────────────────────────

// Reihenfolge der Hilfe; Taste und Text stehen in board:shortcuts.<id>.key / .text
const SHORTCUTS = [
  'doubleClick', 'paste', 'dropFiles', 'wheel', 'spaceDrag', 'undoRedo', 'duplicate', 'group', 'ungroup', 'clickFrame', 'ctrlClick',
  'escape', 'ctrlDrag', 'arrowDock', 'bendHandle', 'tidy', 'export', 'clickImage', 'outline', 'entity', 'sql', 'selectAll', 'fit',
  'delete', 'tools',
] as const;

function BottomBars() {
  const { t } = useTranslation(['board', 'common']);
  const k = useBoard((s) => s.view.k);
  const canUndo = useBoard((s) => s.canUndo);
  const canRedo = useBoard((s) => s.canRedo);
  const [help, setHelp] = useState(false);
  return (
    <>
      <div className="board-bottom-left panel">
        <TipButton label={t('bottom.undo')} hint={t('keys.undo')} onClick={undo} disabled={!canUndo}><Undo2 size={17} /></TipButton>
        <TipButton label={t('bottom.redo')} hint={t('keys.redo')} onClick={redo} disabled={!canRedo}><Redo2 size={17} /></TipButton>
      </div>
      <div className="board-bottom-right panel">
        <TipButton label={t('bottom.zoomOut')} onClick={() => zoomAt(k / 1.25)}><ZoomOut size={17} /></TipButton>
        <button className="zoom-label num" onClick={() => zoomAt(1)} title={t('bottom.zoomReset')}>{t('bottom.zoomValue', { value: Math.round(k * 100) })}</button>
        <TipButton label={t('bottom.zoomIn')} onClick={() => zoomAt(k * 1.25)}><ZoomIn size={17} /></TipButton>
        <TipButton label={t('bottom.fit')} hint={t('keys.fit')} onClick={() => fitView()}><Maximize size={17} /></TipButton>
        <span className="opt-sep" />
        <TipButton label={t('bottom.shortcuts')} active={help} onClick={() => setHelp((h) => !h)}><CircleHelp size={17} /></TipButton>
        {help && (
          <div className="help panel">
            <div className="help-head">
              <b>{t('bottom.shortcutsTitle')}</b>
              <button className="tool-btn" onClick={() => setHelp(false)} aria-label={t('common:actions.close')}><X size={15} /></button>
            </div>
            <dl>
              {SHORTCUTS.map((id) => (
                <div key={id}><dt>{t(`shortcuts.${id}.key`)}</dt><dd>{t(`shortcuts.${id}.text`)}</dd></div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </>
  );
}

function Lightbox() {
  const { t } = useTranslation('common');
  const item = useBoard((s) => (s.lightbox ? s.items[s.lightbox] : null));
  if (!item) return null;
  const src = item.data.fileId ? fileUrl(item.data.fileId) : safeUrl(item.data.src);
  if (!src) return null;
  const close = () => useBoard.setState({ lightbox: null });
  return (
    <div className="lightbox" onClick={close}>
      <img src={src} alt={item.data.name ?? ''} referrerPolicy="no-referrer" />
      <div className="lightbox-bar panel" onClick={(e) => e.stopPropagation()}>
        <span className="lightbox-name">{item.data.name}</span>
        {item.data.fileId && (
          <a className="tool-btn" href={fileUrl(item.data.fileId, true)} aria-label={t('actions.download')}><Download size={17} /></a>
        )}
        <button className="tool-btn" onClick={close} aria-label={t('actions.close')}><X size={17} /></button>
      </div>
    </div>
  );
}

// ───────────────────────── Seite ─────────────────────────

/** Ein Bereich ist entweder eine freie Fläche oder ein Notizbuch aus Seiten – hier wird entschieden, was gezeigt wird. */
export default function BoardPage() {
  const { teamId = '', boardId = '' } = useParams();
  const kind = useTeam((s) => s.boards.find((b) => b.id === boardId)?.kind);
  if (kind === 'notebook') return <NotebookPage key={boardId} teamId={teamId} boardId={boardId} />;
  return <CanvasPage />;
}

function CanvasPage() {
  const { t } = useTranslation('board');
  const { teamId = '', boardId = '' } = useParams();
  const exists = useTeam((s) => s.boards.some((b) => b.id === boardId));
  const ready = useBoard((s) => s.ready);
  const gone = useBoard((s) => s.gone);
  const empty = useBoard((s) => s.ready && s.ids.length === 0 && s.tool === 'select');
  const [params, setParams] = useSearchParams();
  const focusItem = params.get('item');

  useEffect(() => {
    openBoard(boardId);
    return () => closeBoard();
  }, [boardId]);

  // Link auf ein bestimmtes Element (aus Aufgaben, Aktivität, Discord): hinspringen und Details öffnen
  useEffect(() => {
    if (!ready || !focusItem) return;
    if (useBoard.getState().items[focusItem]) {
      useBoard.setState({ selection: [focusItem], panel: focusItem, tool: 'select', editingId: null });
      fitView([focusItem]);
    }
    setParams({}, { replace: true });
  }, [ready, focusItem, setParams]);

  // Von der Seite „Code“ (Abgleich): vorgeschlagene Bausteine als Elemente aufs Board legen – als Art mit Code-Pfad
  // (im Normalfall „Modul“), damit Karte und Code zusammenfinden. Danach kann man sie benennen, beschreiben, verbinden.
  // Bei mehreren Repos nennt der Link das Repo (?repo=alias): Die Felder bekommen dann „web:src/…/“.
  const addCode = params.get('code');
  const addCodeRepo = params.get('repo');
  useEffect(() => {
    if (!ready || !addCode) return;
    const paths = [...new Set(addCode.split(',').map((p) => p.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean))].slice(0, 40);
    const gh = useTeam.getState().github;
    const repo = isMulti(gh) ? findRepo(gh, addCodeRepo) : undefined;
    const st = useTeam.getState().structure;
    const kind = st.kinds.find((k) => k.id === 'module' && k.fields.some((f) => f.type === 'code')) ?? st.kinds.find((k) => k.fields.some((f) => f.type === 'code'));
    const field = kind?.fields.find((f) => f.type === 'code');
    const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(paths.length))));
    // Platz suchen: unter allem, was schon da ist – auf einem leeren Board in der Mitte der Ansicht
    const existing = Object.values(useBoard.getState().items);
    const center = viewCenter();
    const origin = existing.length
      ? { x: Math.min(...existing.map((it) => it.x)), y: Math.max(...existing.map((it) => it.y + it.h)) + 90 }
      : { x: center.x - (cols * 250 - 30) / 2, y: center.y - 48 };
    const ids = paths.map((p, i) => {
      const rect = { x: origin.x + (i % cols) * 250, y: origin.y + Math.floor(i / cols) * 130, w: 220, h: 96 };
      const data = kind && field
        ? { kind: kind.shape === 'note' ? 'rect' : kind.shape, text: p, color: kind.color, role: kind.id, props: { [field.id]: `${qualifyRef(repo?.alias, p)}/` } }
        : { kind: 'rect', text: p, color: 'teal', code: { repo: repo?.fullName ?? '', path: p, ref: '' } };
      return addItem('shape', rect, data, { select: false }).id;
    });
    if (ids.length) {
      useBoard.setState({ selection: ids, tool: 'select', editingId: null, ...(ids.length === 1 ? { panel: ids[0] } : {}) });
      fitView(ids);
      toast(ids.length === 1
        ? i18n.t('board:codeImport.placedOne', { path: paths[0], kind: kind?.name ?? i18n.t('board:codeImport.item') })
        : i18n.t('board:codeImport.placedMany', { count: ids.length, kind: kind?.name ?? i18n.t('board:codeImport.items') }), 'ok', 5200);
    }
    setParams({}, { replace: true });
  }, [ready, addCode, addCodeRepo, setParams]);

  if (gone || !exists) {
    return (
      <div className="splash">
        <div className="empty" style={{ border: 0 }}>
          <h3>{t('gone.title')}</h3>
          <p>{t('gone.text')}</p>
          <Link className="btn primary" to={`/t/${teamId}`}>{t('gone.back')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="board-page">
      <Canvas teamId={teamId} />
      <TopBar teamId={teamId} boardId={boardId} />
      <Toolbar teamId={teamId} />
      <SelectionBar boardId={boardId} />
      <DetailsPanel boardId={boardId} />
      <AssistantPanel teamId={teamId} boardId={boardId} />
      <OutlinePanel />
      <BottomBars />
      {empty && (
        <div className="board-hint">
          <h3>{t('empty.title')}</h3>
          <p><Trans t={t} i18nKey="empty.text" components={{ kbd: <kbd /> }} /></p>
        </div>
      )}
      {!ready && <div className="board-loading"><Spinner /></div>}
      <Lightbox />
    </div>
  );
}
