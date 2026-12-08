// Seite „Wissensgraph“: die Bausteine aller Bereiche als Punkte, ihre Pfeile als Linien – nach Bereich gruppiert.
// Suchen, filtern, ein Element mit seinen Nachbarn ansehen, den Weg zwischen zwei Elementen finden und jedes Element auf
// seinem Board öffnen. Der Server baut den Graphen bei jedem Abruf neu (server/graph.ts); angeordnet wird hier im Browser
// (shared/graph-layout.ts, deterministisch). Die Auswahl steht in der Adresse (?node=boardId:itemId), damit „Zurück“
// vom Board sie wiederherstellt.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BellDot, Info, Network, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import type { GraphEdge, GraphNode, KnowledgeGraph } from '../../shared/types.ts';
import { findRoute, islands, PATH_MAX } from '../../shared/graph.ts';
import { arrangeBlocks, bestRowWidth, layoutParts } from '../../shared/graph-layout.ts';
import { api } from '../lib/api.ts';
import { live } from '../lib/socket.ts';
import { KindIcon } from '../lib/kind-icons.tsx';
import { cx, ink } from '../lib/util.ts';
import { compareText, fmtNumber, fmtTime, foldText } from '../i18n/format.ts';
import { useLang } from '../i18n/index.ts';
import { useTeam } from '../state/team.ts';
import { Spinner, toast } from '../ui.tsx';
import { GraphView, nodeRadius } from './GraphView.tsx';
import type { ViewGroup } from './GraphView.tsx';
import { GraphPanel } from './GraphPanel.tsx';
import type { GraphOverview, GraphRoute, Neighbor, NeighborDir, PanelFocus } from './GraphPanel.tsx';

type Scope = 'core' | 'all';
/** Ab hier steht die Leiste unter der Fläche (wie in src/styles/graph.css) */
const NARROW = '(max-width: 900px)';
/** Höchstens so viele Treffer in der Liste unter der Suche */
const SEARCH_MAX = 8;
const DIR_ORDER: Record<NeighborDir, number> = { out: 0, in: 1, undirected: 2, same: 3 };
const EMPTY: KnowledgeGraph = {
  generatedAt: '', team: '', scope: 'core', focus: null, path: null, boards: [], kinds: [], relations: [], statuses: [], nodes: [], edges: [], hubs: [],
  counts: { nodes: 0, edges: 0, derived: 0, isolated: 0, islands: 0, largestIsland: 0, totalNodes: 0, truncated: false, danglingLines: 0 },
};

export function GraphPage() {
  const { t } = useTranslation(['graph', 'items']);
  const teamId = useTeam((s) => s.teamId)!;
  const lang = useLang();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const selected = params.get('node');
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  /** Auswahl aus der Adresse beim Öffnen: Fehlt sie unter „Bausteine“, wird einmal „Alles“ geladen */
  const pendingNode = useRef(selected);

  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [failed, setFailed] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(0);
  const [stale, setStale] = useState(false);
  const [tick, setTick] = useState(0);
  const [scope, setScope] = useState<Scope>('core');
  const [board, setBoard] = useState('');
  const [sameName, setSameName] = useState(true);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [directed, setDirected] = useState(false);
  const [center, setCenter] = useState<{ id: string; n: number } | null>(null);
  /** Auftrag an die Leiste, den Fokus zu setzen – auf den Namen des Elements oder die Überschrift des Überblicks */
  const [panelFocus, setPanelFocus] = useState<PanelFocus>({ to: 'head', n: 0 });
  /** Auftrag an die Leiste, sich ins Bild zu holen (schmale Ansicht: Leiste unter der Fläche) */
  const [reveal, setReveal] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const centerOn = useCallback((id: string) => setCenter((c) => ({ id, n: (c?.n ?? 0) + 1 })), []);
  const focusPanel = useCallback((to: PanelFocus['to']) => setPanelFocus((f) => ({ to, n: f.n + 1 })), []);
  /** Wählt aus (oder ab); die Auswahl steht in der Adresse, ein Weg endet damit */
  const select = useCallback((id: string | null, toPanel = false) => {
    setParams(id ? { node: id } : {}, { replace: true });
    setTarget(null);
    setPicking(false);
    if (toPanel) focusPanel('head');
  }, [setParams, focusPanel]);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  // Laden – neu bei anderem Umfang, „Neu laden“ und anderer Sprache (die Namen der Arten kommen vom Server).
  // Mit der Auswahl als ?node=: Fehlt sie in der Antwort, sagt der Server warum (missing).
  useEffect(() => {
    let alive = true;
    setLoading(true);
    const sel0 = selectedRef.current;
    api.get<KnowledgeGraph>(`/teams/${teamId}/graph?scope=${scope}${sel0 ? `&node=${encodeURIComponent(sel0)}` : ''}`)
      .then((g) => {
        if (!alive) return;
        const sel = selectedRef.current;
        const found = !!sel && g.nodes.some((n) => n.id === sel);
        // Fragt die Antwort nach einer anderen Auswahl als der jetzigen, ist `missing` ohne Aussage
        const missing = sel && !found ? (sel === sel0 ? g.missing : undefined) : undefined;
        if (sel && !found && missing !== 'gone' && missing !== 'notInGraph' && scope === 'core' && pendingNode.current === sel) {
          // Ein Link auf eine Notiz ohne Art o. Ä.: einmal alles laden
          setScope('all');
          return;
        }
        pendingNode.current = null;
        setGraph(g);
        setFailed('');
        setLoadedAt(Date.now());
        setStale(false);
        if (sel && !found) {
          // Gelöscht, kein Teil des Graphen (Rahmen ohne Pfeil, leere Notiz …) oder unter „Alles“ wegen der Größe gekürzt.
          // Unter „Bausteine“ kann es nach „Neu laden“ einfach kein Baustein mehr sein – dann ohne Meldung.
          if (missing === 'gone') toast(t('nodeGone'));
          else if (missing === 'notInGraph') toast(t('nodeNotInGraph'));
          else if (scope === 'all') toast(missing === 'hidden' ? t('nodeCut') : t('nodeGone'));
          setParams({}, { replace: true });
          setTarget(null);
        } else if (sel) centerOn(sel);
      })
      .catch((err) => alive && setFailed((err as { message?: string })?.message || t('loadFailed')))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // Die Auswahl ist bewusst keine Abhängigkeit (sie ändert sich mit jedem Klick und lädt nichts neu) – gelesen wird sie über selectedRef
  }, [teamId, scope, tick, lang]);

  // Hat sich im Team etwas getan, zeigt ein Chip das an – neu angeordnet wird erst auf Wunsch
  useEffect(() => live.on((msg) => {
    if (msg?.t === 'team' && msg.team === teamId && (msg.what === 'activity' || msg.what === 'boards')) setStale(true);
  }), [teamId]);

  const g = graph ?? EMPTY;
  const kinds = useMemo(() => new Map(g.kinds.map((k) => [k.id, k])), [g]);
  const kindColor = useMemo(() => new Map(g.kinds.map((k) => [k.id, k.color])), [g]);
  const statuses = useMemo(() => new Map(g.statuses.map((s) => [s.id, s])), [g]);
  const relations = useMemo(() => new Map(g.relations.map((r) => [r.id, r])), [g]);
  const boards = useMemo(() => new Map(g.boards.map((b) => [b.id, b])), [g]);
  const byId = useMemo(() => new Map(g.nodes.map((n) => [n.id, n])), [g]);
  const edgeById = useMemo(() => new Map(g.edges.map((e) => [e.id, e])), [g]);

  const nodeName = useCallback((n: GraphNode) => n.name || t(`items:type.${n.type}`), [t]);
  const kindName = useCallback((n: GraphNode) => (n.kind && kinds.get(n.kind)?.name) || t(`items:type.${n.type}`), [kinds, t]);
  const boardName = useCallback((id: string) => boards.get(id)?.name ?? '', [boards]);
  const nodeMeta = useCallback((n: GraphNode) => `${kindName(n)} · ${boardName(n.board)}`, [kindName, boardName]);
  const relText = useCallback((e: GraphEdge) => (e.rel && relations.get(e.rel)?.name) || e.label || e.card || '', [relations]);

  // Sichtbar = nach Bereich gefiltert; nur das bestimmt die Anordnung. Ausgeblendete Arten und „gleicher Name“ ändern sie nicht.
  const visible = useMemo(() => (board ? g.nodes.filter((n) => n.board === board) : g.nodes), [g, board]);
  const visibleSet = useMemo(() => new Set(visible.map((n) => n.id)), [visible]);
  const realEdges = useMemo(() => g.edges.filter((e) => !e.derived && visibleSet.has(e.from) && visibleSet.has(e.to)), [g, visibleSet]);
  const derivedEdges = useMemo(() => g.edges.filter((e) => e.derived && visibleSet.has(e.from) && visibleSet.has(e.to)), [g, visibleSet]);
  // Anordnung in zwei Stufen: die Bereiche für sich (teuer, nur bei neuen Daten oder anderem Bereich), dann die Blöcke so
  // umbrochen, dass sie die Fläche füllen (billig). Bis die Fläche ihre Größe gemeldet hat, gibt es noch keine Anordnung.
  const parts = useMemo(
    () => layoutParts(visible.map((n) => ({ id: n.id, r: nodeRadius(n.degree), group: board ? undefined : n.board })), realEdges),
    [visible, realEdges, board],
  );
  const [viewAspect, setViewAspect] = useState(0);
  const onViewSize = useCallback((w: number, h: number) => {
    // Seitenverhältnis ohne den Rand beim Einpassen (GraphView: 2 × 40 px)
    setViewAspect(Math.round((Math.max(1, w - 80) / Math.max(1, h - 80)) * 100) / 100);
  }, []);
  const rowWidth = useMemo(() => (viewAspect ? bestRowWidth(parts, viewAspect) : 0), [parts, viewAspect]);
  const layout = useMemo(() => (rowWidth ? arrangeBlocks(parts, rowWidth) : null), [parts, rowWidth]);
  // Blöcke nur, wenn alle Bereiche gezeigt werden (gleiche Liste, solange sich nichts ändert – die Fläche hängt daran)
  const groups = useMemo<ViewGroup[]>(
    () => (board || !layout ? [] : layout.groups.map((b) => ({ ...b, name: boards.get(b.id)?.name ?? '', color: boards.get(b.id)?.color ?? 'gray' }))),
    [layout, boards, board],
  );

  const shown = useMemo(() => (hidden.size ? visible.filter((n) => !hidden.has(n.kind ?? '')) : visible), [visible, hidden]);
  const shownSet = useMemo(() => new Set(shown.map((n) => n.id)), [shown]);
  const shownEdges = useMemo(
    () => (sameName ? [...realEdges, ...derivedEdges] : realEdges).filter((e) => shownSet.has(e.from) && shownSet.has(e.to)),
    [realEdges, derivedEdges, sameName, shownSet],
  );

  // Arten als Chips (zugleich Legende) mit der Zahl im gezeigten Bereich
  const kindCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of visible) m.set(n.kind ?? '', (m.get(n.kind ?? '') ?? 0) + 1);
    return m;
  }, [visible]);

  // Ausgeblendet (Art, Bereich): Auswahl und Ziel fallen weg
  useEffect(() => {
    if (!graph) return;
    if (target && !shownSet.has(target)) setTarget(null);
    if (selected && byId.has(selected) && !shownSet.has(selected)) select(null);
    // Nur wenn sich das Gezeigte ändert – nicht bei jeder Auswahl
  }, [shownSet]);

  const selNode = selected && shownSet.has(selected) ? byId.get(selected) ?? null : null;

  const neighbors = useMemo<Neighbor[]>(() => {
    if (!selNode) return [];
    const out: Neighbor[] = [];
    for (const e of shownEdges) {
      if (e.from !== selNode.id && e.to !== selNode.id) continue;
      const dir: NeighborDir = e.derived ? 'same' : !e.arrow ? 'undirected' : e.from === selNode.id ? 'out' : 'in';
      out.push({ id: e.from === selNode.id ? e.to : e.from, edge: e, dir });
    }
    return out.sort((a, b) => DIR_ORDER[a.dir] - DIR_ORDER[b.dir]);
  }, [selNode, shownEdges]);
  const focusNodes = useMemo(() => new Set(selNode ? [selNode.id, ...neighbors.map((nb) => nb.id)] : []), [selNode, neighbors]);
  const focusEdges = useMemo(() => new Set(neighbors.map((nb) => nb.edge.id)), [neighbors]);

  // Weg über das Gezeigte; mit Pfeilrichtung sagt `against`, ob es ihn nur ohne Richtung gibt (shared/graph.ts)
  const route = useMemo<GraphRoute | null>(() => {
    if (!selNode || !target || !shownSet.has(target)) return null;
    return findRoute(shown.map((n) => n.id), shownEdges, selNode.id, target, { directed });
  }, [selNode, target, shownSet, shown, shownEdges, directed]);
  const pathView = useMemo(() => (route ? { nodes: route.nodes, edges: route.hops.map((h) => h.edge) } : null), [route]);

  // Überblick über das, was gerade gezeigt wird
  const overview = useMemo<GraphOverview>(() => {
    const real = shownEdges.filter((e) => !e.derived);
    const isl = islands(shown.map((n) => n.id), real);
    const hubs = shown.filter((n) => n.degree > 0)
      .sort((a, b) => b.degree - a.degree || compareText(nodeName(a), nodeName(b)) || (a.id < b.id ? -1 : 1))
      .slice(0, 8);
    const isolated = shown.filter((n) => n.kind && n.degree === 0);
    const perKind = new Map<string, number>();
    for (const n of isolated) perKind.set(n.kind!, (perKind.get(n.kind!) ?? 0) + 1);
    return {
      nodes: shown.length,
      edges: real.length,
      boards: new Set(shown.map((n) => n.board)).size,
      islands: isl.sizes.filter((s) => s >= 2).length,
      hubs,
      isolated,
      perKind: g.kinds.filter((k) => perKind.has(k.id)).map((k) => ({ id: k.id, count: perKind.get(k.id)! })),
    };
  }, [shown, shownEdges, g, nodeName]);

  // ───────── Suche ─────────
  // Beide Seiten gleich falten (foldText): sonst findet „api“ im Türkischen kein „API“ (dort klein „apı“)
  const haystack = useMemo(
    () => new Map(g.nodes.map((n) => [n.id, foldText([nodeName(n), n.about ?? '', n.group ?? '', kindName(n), boardName(n.board)].join('\n'))])),
    // lang: die Faltung hängt an der Sprache
    [g, nodeName, kindName, boardName, lang],
  );
  const needle = foldText(q.trim());
  const results = useMemo(() => {
    if (needle.length < 2) return null;
    const hits = shown.filter((n) => haystack.get(n.id)?.includes(needle));
    const rank = (n: GraphNode) => {
      const name = foldText(nodeName(n));
      return name === needle ? 0 : name.startsWith(needle) ? 1 : name.includes(needle) ? 2 : 3;
    };
    const list = hits.map((n) => ({ n, r: rank(n) }))
      .sort((a, b) => a.r - b.r || b.n.degree - a.n.degree || compareText(nodeName(a.n), nodeName(b.n)))
      .slice(0, SEARCH_MAX)
      .map((x) => x.n);
    return { match: new Set(hits.map((n) => n.id)), list };
  }, [needle, shown, haystack, nodeName]);
  useEffect(() => setActive(0), [needle]);

  const choose = (id: string) => {
    if (picking && selNode && id !== selNode.id) {
      setTarget(id);
      setPicking(false);
      focusPanel('head');
    } else select(id, true);
    centerOn(id);
    setQ('');
    setSearchOpen(false);
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const list = results?.list ?? [];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSearchOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(0, list.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      const hit = list[active];
      if (hit) {
        e.preventDefault();
        choose(hit.id);
      }
    } else if (e.key === 'Escape' && q) {
      e.preventDefault();
      setQ('');
    }
  };

  // ───────── Bedienung der Fläche ─────────
  const open = useCallback((id: string) => {
    const n = byId.get(id);
    if (!n) return;
    if (selectedRef.current !== id) setParams({ node: id }, { replace: true });
    navigate(`/t/${teamId}/b/${n.board}?item=${n.item}`);
  }, [byId, navigate, setParams, teamId]);

  const onViewSelect = useCallback((id: string | null, shift: boolean) => {
    if (!id) {
      if (picking) setPicking(false);
      else select(null);
      return;
    }
    // Schmal steht die Leiste unter der Fläche – sie kommt ins Bild, sonst ändert sie sich unbemerkt
    if (window.matchMedia(NARROW).matches) setReveal((n) => n + 1);
    if ((shift || picking) && selected && id !== selected) {
      setTarget(id);
      setPicking(false);
      return;
    }
    if (id !== selected) select(id);
  }, [picking, selected, select]);

  const startPicking = () => {
    setPicking((on) => !on);
    if (!picking) requestAnimationFrame(() => searchRef.current?.focus());
  };

  // Esc: zuerst den Weg, dann das Zielwählen, dann die Auswahl. Lag der Fokus in der Leiste, bleibt er dort (auf dem
  // Namen bzw. dem Überblick) – sonst fiele er mit dem verschwundenen Knopf an den Seitenanfang.
  const onPageKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const inPanel = e.target instanceof Element && !!e.target.closest('.kg-panel');
    if (target) {
      setTarget(null);
      if (inPanel) focusPanel('head');
    } else if (picking) setPicking(false);
    else if (selected) {
      select(null);
      if (inPanel) focusPanel('overview');
    } else return;
    e.preventDefault();
  };

  const toggleKind = (id: string) => setHidden((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const resetFilter = () => {
    setBoard('');
    setHidden(new Set());
  };

  // Für Screenreader: was gerade ausgewählt ist bzw. wie lang der Weg ist
  const liveText = route
    ? route.found ? t('aria.path', { count: route.hops.length }) : route.against ? t('path.noneDirected') : route.apart ? t('path.differentIslands') : t('path.none', { max: PATH_MAX })
    : selNode ? t('aria.selected', { name: nodeName(selNode), kind: kindName(selNode), count: neighbors.length }) : '';

  const list = searchOpen && results ? results.list : null;
  const activeId = list && list[active] ? `kg-opt-${active}` : undefined;

  return (
    <div className="page kg-page" onKeyDown={onPageKey}>
      <div className="page-head">
        <div>
          <h1>{t('title')}</h1>
          <p className="muted">{t('intro')}</p>
        </div>
        {graph && (
          <div className="kg-head-side">
            <span className="kg-stats">
              {t('stats.nodes', { count: g.counts.nodes, n: fmtNumber(g.counts.nodes) })} · {t('stats.edges', { count: g.counts.edges, n: fmtNumber(g.counts.edges) })} · {t('stats.boards', { count: g.boards.length, n: fmtNumber(g.boards.length) })}
            </span>
            <span className="faint">{t('updatedAt', { time: fmtTime(loadedAt) })}</span>
            {stale && (
              <button type="button" className="chip accent kg-stale" onClick={reload} title={t('staleHint')}>
                <BellDot size={13} />{t('stale')}
              </button>
            )}
            <button type="button" className="btn sm" onClick={reload} disabled={loading}>
              <RefreshCw size={14} className={cx(loading && 'kg-spin')} />{t('reload')}
            </button>
          </div>
        )}
      </div>

      {!graph ? (
        failed ? (
          <div className="empty">
            <TriangleAlert size={28} />
            <h3>{t('loadFailed')}</h3>
            <p>{failed}</p>
            <button type="button" className="btn" onClick={reload}>{t('retry')}</button>
          </div>
        ) : (
          <div className="kg-loading"><Spinner /></div>
        )
      ) : (
        <>
          {failed && (
            <p className="form-error kg-band">
              <span>{failed}</span>
              <button type="button" className="btn sm" onClick={reload}>{t('retry')}</button>
            </p>
          )}

          <div className="kg-bar" role="group" aria-label={t('filterAria')}>
            <div className="kg-bar-row">
              <div className="kg-field">
                <span id="kg-scope-label">{t('scope.label')}</span>
                <div className="seg" role="group" aria-labelledby="kg-scope-label">
                  <button type="button" aria-pressed={scope === 'core'} title={t('scope.coreHint')} onClick={() => setScope('core')}>{t('scope.core')}</button>
                  <button type="button" aria-pressed={scope === 'all'} title={t('scope.allHint')} onClick={() => setScope('all')}>{t('scope.all')}</button>
                </div>
              </div>
              <label className="kg-field">
                <span>{t('board.label')}</span>
                <select className="select sm kg-board" value={board} onChange={(e) => setBoard(e.target.value)}>
                  <option value="">{t('board.all')}</option>
                  {g.boards.map((b) => <option key={b.id} value={b.id}>{b.name} ({fmtNumber(b.nodes)})</option>)}
                </select>
              </label>
              <label className="kg-check" title={t('sameNameHint')}>
                <input type="checkbox" checked={sameName} onChange={(e) => setSameName(e.target.checked)} />
                {t('sameName')}
              </label>

              <div className="kg-search">
                <label className={cx('kg-search-box', picking && 'picking')}>
                  <Search size={14} />
                  <input
                    ref={searchRef} value={q} role="combobox" aria-autocomplete="list" aria-expanded={!!list} aria-controls="kg-results"
                    aria-activedescendant={activeId} aria-label={t('search.label')}
                    placeholder={picking ? t('search.pickTarget') : t('search.placeholder')}
                    onChange={(e) => { setQ(e.target.value); setSearchOpen(true); }}
                    onFocus={() => setSearchOpen(true)} onBlur={() => setSearchOpen(false)} onKeyDown={onSearchKey}
                  />
                </label>
                {list && (
                  <ul id="kg-results" role="listbox" aria-label={t('search.label')}>
                    {list.length ? list.map((n, i) => (
                      <li
                        key={n.id} id={`kg-opt-${i}`} role="option" aria-selected={i === active} className={cx(i === active && 'active')}
                        onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => choose(n.id)}
                      >
                        <span className="kg-dot" style={n.kind && kindColor.get(n.kind) ? { background: ink(kindColor.get(n.kind)) } : undefined} aria-hidden="true" />
                        <span className="kg-opt-text"><b>{nodeName(n)}</b><small>{nodeMeta(n)}</small></span>
                      </li>
                    )) : <li className="kg-opt-none" role="option" aria-selected={false} aria-disabled="true">{t('search.none')}</li>}
                  </ul>
                )}
              </div>
            </div>

            {kindCounts.size > 0 && (
              <div className="kg-kinds" role="group" aria-label={t('kinds.label')}>
                <span className="kg-kinds-label">{t('kinds.label')}</span>
                {g.kinds.filter((k) => kindCounts.has(k.id)).map((k) => (
                  <button
                    key={k.id} type="button" className={cx('kg-chip', hidden.has(k.id) && 'off')} aria-pressed={!hidden.has(k.id)}
                    title={t('kinds.toggle', { name: k.name })} onClick={() => toggleKind(k.id)} style={{ color: ink(k.color) }}
                  >
                    <KindIcon name={k.icon} size={13} /><span>{k.name}</span><i className="num">{fmtNumber(kindCounts.get(k.id) ?? 0)}</i>
                  </button>
                ))}
                {kindCounts.has('') && (
                  <button
                    type="button" className={cx('kg-chip', 'nokind', hidden.has('') && 'off')} aria-pressed={!hidden.has('')}
                    title={t('kinds.toggle', { name: t('kinds.none') })} onClick={() => toggleKind('')}
                  >
                    <span className="kg-dot nokind" aria-hidden="true" /><span>{t('kinds.none')}</span><i className="num">{fmtNumber(kindCounts.get('') ?? 0)}</i>
                  </button>
                )}
              </div>
            )}
          </div>

          {g.counts.truncated && (
            <p className="kg-band"><Info size={14} />{t('truncated', { shown: fmtNumber(g.counts.nodes), total: fmtNumber(g.counts.totalNodes) })}</p>
          )}
          {g.nodes.length > 0 && g.counts.edges === 0 && <p className="kg-band"><Info size={14} />{t('empty.noEdges')}</p>}

          {!g.nodes.length ? (
            <div className="empty kg-empty">
              <Network size={28} />
              <h3>{t('empty.title')}</h3>
              <p>{t('empty.text')}</p>
              <Link className="btn primary" to={`/t/${teamId}`}>{t('empty.toBoards')}</Link>
            </div>
          ) : !shown.length ? (
            <div className="empty kg-empty">
              <h3>{t('empty.filtered')}</h3>
              <button type="button" className="btn" onClick={resetFilter}>{t('empty.reset')}</button>
            </div>
          ) : (
            <div className="kg-stage with-panel">
              <GraphView
                nodes={shown} edges={shownEdges} layout={layout} onSize={onViewSize} groups={groups} kindColor={kindColor}
                match={results?.match ?? null} selected={selNode?.id ?? null} target={route ? target : null}
                focusNodes={focusNodes} focusEdges={focusEdges} path={pathView} center={center}
                nodeName={nodeName} nodeMeta={nodeMeta} edgeLabel={relText} onSelect={onViewSelect} onOpen={open}
              />
              <GraphPanel
                teamId={teamId} node={selNode} neighbors={neighbors} route={route} overview={overview}
                byId={byId} edgeById={edgeById} kinds={kinds} statuses={statuses}
                boardName={boardName} nodeName={nodeName} relText={relText}
                picking={picking} directed={directed} focus={panelFocus} revealTick={reveal}
                onPick={(id) => { select(id, true); centerOn(id); }}
                onCenter={centerOn}
                onClose={() => { select(null); focusPanel('overview'); }}
                onPathTo={startPicking}
                onClearPath={() => { setTarget(null); setPicking(false); focusPanel('head'); }}
                onDirected={setDirected}
              />
            </div>
          )}
          {shown.length > 0 && <p id="kg-help" className="kg-help faint">{t('help')}</p>}
        </>
      )}
      <p className="sr-only" aria-live="polite">{liveText}</p>
    </div>
  );
}
