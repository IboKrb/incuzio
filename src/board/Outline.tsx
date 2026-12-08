// Ebenen-Leiste rechts: alle Elemente des Bereichs als Baum – Rahmen (Gruppen) zum Aufklappen, darin ihre Elemente.
// Ein Klick wählt das Element und fliegt hin, die Maus darüber hebt es auf dem Board hervor.
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useTeam } from '../state/team.ts';
import { findKind } from '../../shared/structure.ts';
import { KindIcon } from '../lib/kind-icons.tsx';
import {
  ChevronRight, ChevronsDownUp, ChevronsUpDown, Circle, Diamond, File as FileIcon, Film, Frame, Globe, Image as ImageIcon,
  Link2, ListChecks, ListTree, PenLine, Search, Square, StickyNote, Table2, Type, X,
} from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { cx, ink, pastel } from '../lib/util.ts';
import { locale } from '../i18n/format.ts';
import { flyTo, patchData, pushHistory, setOutline, useBoard } from './store.ts';
import { usePresence } from '../lib/presence.ts';

/** `fallback`: Das Element hat keinen eigenen Namen, die Zeile zeigt seinen Typ (bei Rahmen „Gruppe“). */
interface Node { item: Item; label: string; fallback: boolean; children: Node[]; count: number; depth: number }

/** Name eines Elementtyps in der Leiste – Rahmen heißen hier „Gruppe“. */
function typeName(type: Item['type'], t: TFunction<'items'>): string {
  if (type === 'frame') return t('outline.group');
  const key = `type.${type}` as const;
  return t(key);
}

const firstLine = (v: unknown) => (typeof v === 'string' ? v.trim().split('\n')[0].trim() : '');
const clip = (s: string, n = 70) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Eigener Name eines Elements (Titel, Text, Dateiname …) – leer, wenn es keinen hat. */
function labelOf(it: Item, heading?: string): string {
  const d = it.data;
  let s = '';
  switch (it.type) {
    case 'frame': s = firstLine(d.title) || heading || ''; break;
    case 'checklist': s = firstLine(d.title); break;
    case 'image': case 'video': case 'file': s = firstLine(d.title) || firstLine(d.name); break;
    case 'link': case 'embed': s = firstLine(d.title) || firstLine(d.url).replace(/^https?:\/\/(www\.)?/, ''); break;
    case 'draw': break;
    default: s = firstLine(d.title) || firstLine(d.text) || firstLine(d.name);
  }
  return clip(s);
}

function iconOf(it: Item) {
  const size = 14;
  switch (it.type) {
    case 'frame': return <Frame size={size} />;
    case 'note': return <StickyNote size={size} />;
    case 'text': return <Type size={size} />;
    case 'shape': return it.data.kind === 'ellipse' ? <Circle size={size} /> : it.data.kind === 'diamond' ? <Diamond size={size} /> : <Square size={size} />;
    case 'checklist': return <ListChecks size={size} />;
    case 'image': return <ImageIcon size={size} />;
    case 'video': return <Film size={size} />;
    case 'file': return <FileIcon size={size} />;
    case 'link': return <Link2 size={size} />;
    case 'embed': return <Globe size={size} />;
    case 'draw': return <PenLine size={size} />;
    default: return it.type === ('entity' as Item['type']) ? <Table2 size={size} /> : <Square size={size} />;
  }
}

const area = (r: Item) => r.w * r.h;
/** Liegt der Mittelpunkt von a in b? Rahmen gehören nur zu einem Rahmen, wenn sie ganz darin liegen. */
function belongs(it: Item, f: Item): boolean {
  if (it.id === f.id) return false;
  if (it.type === 'frame') {
    return area(it) < area(f) && it.x >= f.x - 2 && it.y >= f.y - 2 && it.x + it.w <= f.x + f.w + 2 && it.y + it.h <= f.y + f.h + 2;
  }
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  return cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h;
}

/** Baut den Baum: jedes Element hängt am kleinsten Rahmen, in dem es liegt. Angedockte Pfeile zählen nicht mit. */
function buildTree(items: Record<string, Item>, t: TFunction<'items'>): { roots: Node[]; parent: Map<string, string> } {
  const list = Object.values(items).filter((it) => it.type !== 'line');
  const frames = list.filter((it) => it.type === 'frame').sort((a, b) => area(a) - area(b));
  const parent = new Map<string, string>();
  for (const it of list) {
    const host = frames.find((f) => belongs(it, f));
    if (host) parent.set(it.id, host.id);
  }
  const kids = new Map<string, Item[]>();
  const roots: Item[] = [];
  for (const it of list) {
    const p = parent.get(it.id);
    if (p) {
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p)!.push(it);
    } else roots.push(it);
  }
  // Leserichtung: Zeile für Zeile von oben links; Gruppen und Elemente gemischt, wie sie auf dem Board liegen
  const order = (a: Item, b: Item) => (Math.abs(a.y - b.y) > 24 ? a.y - b.y : a.x - b.x);
  const make = (it: Item, depth: number): Node => {
    const children = (kids.get(it.id) ?? []).sort(order).map((c) => make(c, depth + 1));
    // Rahmen ohne Titel heißen wie ihre größte Überschrift
    let heading: string | undefined;
    if (it.type === 'frame' && !firstLine(it.data.title)) {
      const texts = children.filter((c) => c.item.type === 'text').sort((a, b) => (Number(b.item.data.size) || 24) - (Number(a.item.data.size) || 24));
      heading = texts[0] ? firstLine(texts[0].item.data.text) : undefined;
    }
    const count = children.reduce((n, c) => n + (c.item.type === 'frame' ? c.count : 1), 0);
    const own = labelOf(it, heading);
    return { item: it, label: own || typeName(it.type, t), fallback: !own, children, count, depth };
  };
  return { roots: roots.sort(order).map((r) => make(r, 0)), parent };
}

function useExpanded(boardId: string | null, roots: Node[]) {
  const key = 'qb-outline-open-' + (boardId ?? '');
  // null = noch nicht festgelegt: gemerkter Stand, sonst die oberste Ebene aufgeklappt (sobald der Bereich geladen ist)
  const [open, setOpen] = useState<Set<string> | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (Array.isArray(saved)) return new Set(saved);
    } catch { /* egal */ }
    return null;
  });
  useEffect(() => {
    if (open === null && roots.length) setOpen(new Set(roots.filter((r) => r.item.type === 'frame').map((r) => r.item.id)));
  }, [open, roots]);
  useEffect(() => {
    if (!open) return;
    try {
      localStorage.setItem(key, JSON.stringify([...open]));
    } catch { /* egal */ }
  }, [key, open]);
  const set = (fn: Set<string> | ((cur: Set<string>) => Set<string>)) => setOpen((cur) => (typeof fn === 'function' ? fn(cur ?? new Set()) : fn));
  return [open ?? new Set<string>(), set] as const;
}

/** Symbol einer Zeile: die Art aus der Team-Struktur (farbig), sonst der Elementtyp. */
function RowIcon({ item }: { item: Item }) {
  const kind = useTeam((st) => findKind(st.structure, item.data.role));
  if (kind) return <span className="ol-icon role" style={{ background: pastel(kind.color), color: ink(kind.color) }} title={kind.name}><KindIcon name={kind.icon} size={12} /></span>;
  return <span className={cx('ol-icon', `t-${item.type}`)}>{iconOf(item)}</span>;
}

const Row = memo(function Row({ node, open, selected, onToggle, onPick }: {
  node: Node; open: boolean; selected: boolean; onToggle: (id: string) => void; onPick: (id: string) => void;
}) {
  const { t } = useTranslation('items');
  const it = node.item;
  const isGroup = it.type === 'frame';
  const [renaming, setRenaming] = useState(false);
  const before = useRef('');
  return (
    <div
      className={cx('ol-row', selected && 'sel', isGroup && 'group')}
      style={{ paddingLeft: 6 + node.depth * 14 }}
      data-row={it.id}
      onMouseEnter={() => useBoard.setState({ hover: it.id })}
      onMouseLeave={() => useBoard.getState().hover === it.id && useBoard.setState({ hover: null })}
      onClick={() => onPick(it.id)}
      onDoubleClick={() => {
        if (!isGroup) return;
        before.current = typeof it.data.title === 'string' ? it.data.title : '';
        setRenaming(true);
      }}
      title={isGroup ? t('outline.rowHintGroup') : t('outline.rowHint')}
    >
      {node.children.length ? (
        <button
          className={cx('ol-caret', open && 'open')}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(it.id);
          }}
          aria-label={open ? t('outline.collapse') : t('outline.expand')}
          aria-expanded={open}
        >
          <ChevronRight size={13} />
        </button>
      ) : <span className="ol-caret" />}
      <RowIcon item={it} />
      {renaming ? (
        <input
          className="ol-rename"
          defaultValue={before.current}
          autoFocus
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              (e.target as HTMLInputElement).value = before.current;
              (e.target as HTMLInputElement).blur();
            }
          }}
          onBlur={(e) => {
            setRenaming(false);
            const next = e.target.value.trim().slice(0, 120);
            if (next === before.current) return;
            patchData(it.id, { title: next }, false);
            pushHistory({ undo: [{ op: 'patch', id: it.id, patch: { data: { title: before.current } } }], redo: [{ op: 'patch', id: it.id, patch: { data: { title: next } } }] });
          }}
        />
      ) : (
        <span className={cx('ol-label', !firstLine(it.data.title) && isGroup && node.fallback && 'faint')}>{node.label}</span>
      )}
      {isGroup && node.count > 0 && <span className="ol-count">{node.count}</span>}
    </div>
  );
});

function flatten(nodes: Node[], open: Set<string>, out: Node[] = []): Node[] {
  for (const n of nodes) {
    out.push(n);
    if (n.children.length && open.has(n.item.id)) flatten(n.children, open, out);
  }
  return out;
}

function Panel({ leaving = false }: { leaving?: boolean }) {
  const { t, i18n } = useTranslation(['items', 'common']);
  const { t: ti } = useTranslation('items');
  const lang = i18n.resolvedLanguage ?? i18n.language;
  const boardId = useBoard((s) => s.boardId);
  const live = useBoard((s) => s.items);
  // Beim Ziehen ändern sich die Elemente laufend – der Baum darf hinterherhinken
  const items = useDeferredValue(live);
  const selection = useBoard((s) => s.selection);
  // Namen ohne Titel („Gruppe“, „Notiz“ …) hängen an der Sprache – bei einem Wechsel neu bauen
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { roots, parent } = useMemo(() => buildTree(items, ti), [items, ti, lang]);
  const [open, setOpen] = useExpanded(boardId, roots);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<string | null>(null);
  const structure = useTeam((st) => st.structure);
  const listRef = useRef<HTMLDivElement>(null);
  // Legende: welche Arten auf diesem Board vorkommen und wie oft – ein Klick filtert die Liste
  const legend = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of Object.values(items)) if (it.type !== 'line' && typeof it.data.role === 'string') counts.set(it.data.role, (counts.get(it.data.role) ?? 0) + 1);
    return structure.kinds.filter((k) => counts.has(k.id)).map((k) => ({ kind: k, count: counts.get(k.id)! }));
  }, [items, structure]);
  const activeRole = role && legend.some((l) => l.kind.id === role) ? role : null;

  const toggle = (id: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const pick = (id: string) => {
    useBoard.setState({ selection: [id], tool: 'select', editingId: null });
    flyTo([id]);
  };

  // Was auf dem Board ausgewählt wird, klappt die Leiste auf und rückt es ins Bild
  const focus = selection.length === 1 ? selection[0] : null;
  useEffect(() => {
    if (!focus) return;
    const chain: string[] = [];
    for (let p = parent.get(focus); p; p = parent.get(p)) chain.push(p);
    if (chain.some((id) => !open.has(id))) setOpen((cur) => new Set([...cur, ...chain]));
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-row="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'nearest' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, parent]);

  const q = query.trim().toLocaleLowerCase(locale());
  const filtering = !!q || !!activeRole;
  const rows = useMemo(() => {
    if (!q && !activeRole) return flatten(roots, open);
    // Suche: flache Liste aller Treffer, Titel und Text werden durchsucht
    const hits: Node[] = [];
    const walk = (nodes: Node[], path: string[]) => {
      for (const n of nodes) {
        const d = n.item.data;
        const hay = [n.label, d.title, d.text, d.name, d.desc].filter((v) => typeof v === 'string').join(' ').toLocaleLowerCase(locale());
        if ((!q || hay.includes(q)) && (!activeRole || d.role === activeRole)) hits.push({ ...n, depth: 0, children: [], label: n.label, count: 0, path } as Node & { path: string[] });
        walk(n.children, n.item.type === 'frame' ? [...path, n.label] : path);
      }
    };
    walk(roots, []);
    return hits.slice(0, 300);
  }, [q, activeRole, roots, open]);

  const groups = useMemo(() => {
    const ids: string[] = [];
    const walk = (nodes: Node[]) => nodes.forEach((n) => { if (n.children.length) { ids.push(n.item.id); walk(n.children); } });
    walk(roots);
    return ids;
  }, [roots]);
  const allOpen = groups.length > 0 && groups.every((id) => open.has(id));
  const sel = new Set(selection);
  const total = Object.values(items).filter((it) => it.type !== 'line').length;

  return (
    <aside
      className={cx('outline panel', leaving && 'leaving')} aria-label={t('outline.title')} inert={leaving}
      onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}
    >
      <header className="ol-head">
        <ListTree size={16} />
        <b>{t('outline.title')}</b>
        <span className="faint ol-total">{total}</span>
        {groups.length > 0 && (
          <button className="tool-btn" onClick={() => setOpen(allOpen ? new Set() : new Set(groups))} aria-label={allOpen ? t('outline.collapseAll') : t('outline.expandAll')} title={allOpen ? t('outline.collapseAll') : t('outline.expandAll')}>
            {allOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
          </button>
        )}
        <button className="tool-btn" onClick={() => setOutline(false)} aria-label={t('common:actions.close')}><X size={16} /></button>
      </header>
      <label className="ol-search">
        <Search size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setQuery('');
            if (e.key === 'Enter' && rows[0]) pick(rows[0].item.id);
          }}
          placeholder={t('outline.searchPlaceholder')}
          aria-label={t('outline.searchAria')}
        />
      </label>
      {legend.length > 0 && (
        <div className="ol-legend" aria-label={t('outline.legendAria')}>
          {legend.map(({ kind, count }) => (
            <button
              key={kind.id} className={cx('ol-chip', activeRole === kind.id && 'on')} title={kind.description || kind.name}
              onClick={() => setRole(activeRole === kind.id ? null : kind.id)} aria-pressed={activeRole === kind.id}
            >
              <span className="ol-chip-icon" style={{ background: pastel(kind.color), color: ink(kind.color) }}><KindIcon name={kind.icon} size={11} /></span>
              {kind.name}<span className="ol-chip-n">{count}</span>
            </button>
          ))}
        </div>
      )}
      <div className="ol-list" ref={listRef} onMouseLeave={() => useBoard.setState({ hover: null })}>
        {rows.length === 0 ? (
          <p className="ol-empty">{filtering ? t('outline.noResults') : t('outline.empty')}</p>
        ) : filtering ? (
          rows.map((n) => (
            <div key={n.item.id} className="ol-hit">
              <Row node={n} open={false} selected={sel.has(n.item.id)} onToggle={toggle} onPick={pick} />
              {(n as Node & { path: string[] }).path.length > 0 && <small className="ol-path">{(n as Node & { path: string[] }).path.join(' › ')}</small>}
            </div>
          ))
        ) : (
          rows.map((n) => <Row key={n.item.id} node={n} open={open.has(n.item.id)} selected={sel.has(n.item.id)} onToggle={toggle} onPick={pick} />)
        )}
      </div>
    </aside>
  );
}

export function OutlinePanel() {
  const open = useBoard((s) => s.outline);
  const boardId = useBoard((s) => s.boardId);
  // Beim Schließen kurz hinausgleiten (motion.css .leaving), dann aushängen
  const { mounted, leaving } = usePresence(open, 160);
  return mounted ? <Panel key={boardId ?? ''} leaving={leaving} /> : null;
}
