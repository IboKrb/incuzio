// Rechte Leiste des Wissensgraphen: ohne Auswahl der Überblick (Zahlen, zentrale Bausteine, Unverbundenes), mit Auswahl
// das Element mit Art, Status, Prüfstand, Ort, Code-Pfaden und Verbindungen, mit Ziel der Weg Schritt für Schritt.
// Alles kommt aus der einen Antwort des Servers – die Leiste lädt nichts nach.
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, ChevronRight, CircleCheck, ExternalLink, FileCode, History, LayoutGrid, PencilLine, Route, Sparkles, SquareDashed, X } from 'lucide-react';
import type { GraphCheck, GraphEdge, GraphNode, KnowledgeGraph } from '../../shared/types.ts';
import { PATH_MAX } from '../../shared/graph.ts';
import type { Hop, Route as FoundRoute } from '../../shared/graph.ts';
import { KindIcon } from '../lib/kind-icons.tsx';
import { cx, ink } from '../lib/util.ts';
import { fmtNumber } from '../i18n/format.ts';

export type NeighborDir = 'out' | 'in' | 'undirected' | 'same';
export interface Neighbor { id: string; edge: GraphEdge; dir: NeighborDir }
/** Ergebnis der Weg-Suche (findRoute in shared/graph.ts) */
export type GraphRoute = FoundRoute;
/** Wohin der Fokus in der Leiste soll: auf den Namen des Elements oder die Überschrift des Überblicks; n zählt die Aufträge */
export interface PanelFocus { to: 'head' | 'overview'; n: number }
export interface GraphOverview {
  nodes: number; edges: number; boards: number; islands: number;
  hubs: GraphNode[];
  isolated: GraphNode[];
  perKind: { id: string; count: number }[];
}
type KindLegend = KnowledgeGraph['kinds'][number];
type StatusLegend = KnowledgeGraph['statuses'][number];

const SYMBOL: Record<NeighborDir, string> = { out: '→', in: '←', undirected: '—', same: '≡' };
const DIR_KEY = { out: 'out', in: 'in', undirected: 'undirected', same: 'sameName' } as const satisfies Record<NeighborDir, string>;
const CHECK_ICON: Record<GraphCheck, typeof BadgeCheck> = { verified: BadgeCheck, unverifiedAi: Sparkles, changedSinceVerification: PencilLine, verificationOutdated: History };
const CHECK_CHIP: Record<GraphCheck, string> = { verified: 'ok', unverifiedAi: 'accent', changedSinceVerification: 'info', verificationOutdated: '' };

export interface GraphPanelProps {
  teamId: string;
  node: GraphNode | null;
  neighbors: Neighbor[];
  route: GraphRoute | null;
  overview: GraphOverview;
  byId: Map<string, GraphNode>;
  edgeById: Map<string, GraphEdge>;
  kinds: Map<string, KindLegend>;
  statuses: Map<string, StatusLegend>;
  boardName: (id: string) => string;
  nodeName: (n: GraphNode) => string;
  /** Name der Verbindungs-Art, sonst eigene Beschriftung oder Kardinalität; '' = nichts davon */
  relText: (e: GraphEdge) => string;
  picking: boolean;
  directed: boolean;
  /** Auftrag, den Fokus in die Leiste zu setzen (Auswahl per Suche oder aus der Leiste, Schließen, Weg schließen) */
  focus: PanelFocus;
  /** Zählt hoch, wenn sich die Leiste ins Bild holen soll (schmale Ansicht, Auswahl auf der Fläche) */
  revealTick: number;
  onPick: (id: string) => void;
  onCenter: (id: string) => void;
  onClose: () => void;
  onPathTo: () => void;
  onClearPath: () => void;
  onDirected: (value: boolean) => void;
}

function Dot({ color }: { color?: string }) {
  return <span className={cx('kg-dot', !color && 'nokind')} style={color ? { background: ink(color) } : undefined} aria-hidden="true" />;
}

export function GraphPanel(p: GraphPanelProps) {
  const { t } = useTranslation(['graph', 'items']);
  const asideRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const overviewRef = useRef<HTMLHeadingElement>(null);
  // Fokus setzen: nach Auswahl über die Suche auf den Namen; nach Schließen (X, Esc) auf den Überblick, nach „Weg
  // schließen“ zurück auf den Namen – sonst fiele er mit dem verschwundenen Knopf an den Seitenanfang. Die Adresse (und
  // damit die Auswahl) kommt einen Moment später als der Auftrag an – deshalb wird er aufgehoben, bis das Ziel wirklich
  // da ist, und nur einmal ausgeführt.
  const focusDone = useRef(0);
  useEffect(() => {
    const f = p.focus;
    if (!f.n || f.n === focusDone.current) return;
    const el = f.to === 'head' ? (p.node ? headRef.current : null) : (p.node ? null : overviewRef.current);
    if (!el) return;
    focusDone.current = f.n;
    el.focus();
  }, [p.focus, p.node?.id]);

  // Schmale Ansicht: Die Leiste steht unter der Fläche – nach einer Auswahl dort ins Bild holen (ohne Animation)
  const revealDone = useRef(0);
  useEffect(() => {
    if (!p.revealTick || p.revealTick === revealDone.current) return;
    revealDone.current = p.revealTick;
    // Der obere Rand der Leiste (mit dem Namen) hängt nicht am Inhalt – ob die Auswahl schon angekommen ist, ist egal
    asideRef.current?.scrollIntoView({ block: 'nearest' });
  }, [p.revealTick]);

  const colorOf = (n: GraphNode) => (n.kind ? p.kinds.get(n.kind)?.color : undefined);

  if (!p.node) {
    return <aside ref={asideRef} className="kg-panel" aria-label={t('panel.aria')}><OverviewBox {...p} colorOf={colorOf} headingRef={overviewRef} /></aside>;
  }

  const node = p.node;
  const kind = node.kind ? p.kinds.get(node.kind) : undefined;
  const status = node.state ? p.statuses.get(node.state) : undefined;
  const CheckIcon = node.check ? CHECK_ICON[node.check] : null;

  const hopText = (hop: Hop) => {
    const e = p.edgeById.get(hop.edge);
    if (!e) return '';
    if (e.derived) return `≈ ${t('panel.sameName')} ≈`;
    const rel = p.relText(e) || t('panel.connected');
    if (!e.arrow) return `— ${rel} —`;
    return hop.forward ? `— ${rel} →` : `← ${rel} —`;
  };

  return (
    <aside ref={asideRef} className="kg-panel" aria-label={t('panel.aria')}>
      <header className="kg-panel-head">
        <div className="kg-tags">
          {kind ? (
            <span className="kg-kind" style={{ color: ink(kind.color) }}><KindIcon name={kind.icon} size={13} /><span>{kind.name}</span></span>
          ) : (
            <span className="chip">{t(`items:type.${node.type}`)}</span>
          )}
          {status && <span className="chip kg-state"><i style={{ background: ink(status.color) }} />{status.name}</span>}
          {node.check && CheckIcon && <span className={cx('chip', CHECK_CHIP[node.check])}><CheckIcon size={12} />{t(`check.${node.check}`)}</span>}
        </div>
        <button type="button" className="tool-btn sm" onClick={p.onClose} aria-label={t('panel.close')} title={t('panel.close')}><X size={16} /></button>
      </header>

      <h2 ref={headRef} tabIndex={-1} className="kg-name">{p.nodeName(node)}</h2>
      <p className="kg-where">
        <span title={t('panel.board')}><LayoutGrid size={13} />{p.boardName(node.board)}</span>
        {node.group && (
          <>
            <ChevronRight size={13} className="kg-where-sep" aria-hidden="true" />
            <span title={t('panel.group')}><SquareDashed size={13} />{node.group}</span>
          </>
        )}
      </p>
      {node.about && <p className="kg-about">{node.about}</p>}

      <div className="kg-actions">
        <Link className="btn sm primary" to={`/t/${p.teamId}/b/${node.board}?item=${node.item}`}><ExternalLink size={14} />{t('panel.open')}</Link>
        <button type="button" className={cx('btn sm', p.picking && 'on')} aria-pressed={p.picking} onClick={p.onPathTo}><Route size={14} />{t('panel.pathTo')}</button>
      </div>
      {p.picking && <p className="kg-hint kg-pick" role="status">{t('path.pickHint')}</p>}

      {node.code && node.code.length > 0 && (
        <section className="kg-sec">
          <h4><FileCode size={13} />{t('panel.code')}</h4>
          <ul className="kg-code">
            {node.code.map((c) => <li key={c}><Link to={`/t/${p.teamId}/code?file=${encodeURIComponent(c)}`}>{c}</Link></li>)}
          </ul>
        </section>
      )}

      {p.route ? (
        <section className="kg-sec kg-path">
          <div className="kg-sec-head">
            <h4><Route size={13} />{t('path.title')}</h4>
            {p.route.found && <span className="chip accent">{t('path.steps', { count: p.route.hops.length })}</span>}
          </div>
          <label className="kg-check">
            <input type="checkbox" checked={p.directed} onChange={(e) => p.onDirected(e.target.checked)} />
            {t('path.directed')}
          </label>
          {p.route.found ? (
            <ol className="kg-steps">
              {p.route.nodes.map((id, i) => {
                const n = p.byId.get(id);
                if (!n) return null;
                const name = p.nodeName(n);
                return (
                  <li key={id}>
                    {i > 0 && <span className="kg-step-edge">{hopText(p.route!.hops[i - 1])}</span>}
                    <button type="button" onClick={() => p.onCenter(id)} title={t('path.showStep', { name })}>
                      <Dot color={colorOf(n)} /><span>{name}</span>
                      {n.board !== node.board && <small>{p.boardName(n.board)}</small>}
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="kg-none">
              {p.route.against ? t('path.noneDirected') : p.route.apart ? t('path.differentIslands') : t('path.none', { max: PATH_MAX })}
            </p>
          )}
          <button type="button" className="btn sm ghost kg-path-close" onClick={p.onClearPath}><X size={14} />{t('path.clear')}</button>
        </section>
      ) : (
        <section className="kg-sec">
          <h4>{t('panel.connections', { count: p.neighbors.length })}</h4>
          {p.neighbors.length ? (
            <ul className="kg-conns">
              {p.neighbors.map((nb) => {
                const other = p.byId.get(nb.id);
                if (!other) return null;
                const name = p.nodeName(other);
                const elsewhere = other.board !== node.board;
                const rel = nb.dir === 'same' ? t('panel.sameName') : p.relText(nb.edge) || t('panel.connected');
                const label = nb.dir === 'same'
                  ? t('panel.connAria', { dir: t('panel.sameName'), rel: p.boardName(other.board), name })
                  : t('panel.connAria', { dir: t(`panel.${DIR_KEY[nb.dir]}`), rel, name });
                return (
                  <li key={nb.edge.id}>
                    <button type="button" onClick={() => p.onPick(nb.id)} aria-label={label} title={label}>
                      <span className={cx('kg-dir', `is-${nb.dir}`)} aria-hidden="true">{SYMBOL[nb.dir]}</span>
                      <span className="kg-rel">{rel}</span>
                      <span className="kg-conn-target">
                        <Dot color={colorOf(other)} />
                        <b>{name}</b>
                        {elsewhere && <small>({p.boardName(other.board)})</small>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="faint kg-none">{t('panel.none')}</p>
          )}
        </section>
      )}
    </aside>
  );
}

function OverviewBox(p: GraphPanelProps & { colorOf: (n: GraphNode) => string | undefined; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const { t } = useTranslation('graph');
  const o = p.overview;
  const max = o.hubs.reduce((m, n) => Math.max(m, n.degree), 1);
  // Bei mehreren Bereichen steht der Bereich unter dem Namen – gleichnamige Elemente sind sonst nicht zu unterscheiden
  const several = o.boards > 1;
  const nameAndBoard = (n: GraphNode) => (
    <span className="kg-name-board">
      <span>{p.nodeName(n)}</span>
      {several && <small className="kg-from">{p.boardName(n.board)}</small>}
    </span>
  );
  const tiles = [
    { key: 'nodes', value: o.nodes, label: t('overview.nodes') },
    { key: 'edges', value: o.edges, label: t('overview.edges') },
    { key: 'boards', value: o.boards, label: t('overview.boards') },
    { key: 'islands', value: o.islands, label: t('overview.islands'), hint: t('overview.islandsHint') },
  ];
  return (
    <>
      <h2 ref={p.headingRef} tabIndex={-1} className="kg-name">{t('overview.title')}</h2>
      <dl className="kg-tiles">
        {tiles.map((tile) => (
          <div key={tile.key} className="kg-tile" title={tile.hint}>
            <dt>{tile.label}</dt>
            <dd className="num">{fmtNumber(tile.value)}</dd>
          </div>
        ))}
      </dl>

      <section className="kg-sec">
        <h4>{t('overview.hubs')}</h4>
        <p className="kg-hint">{t('overview.hubsHint')}</p>
        {o.hubs.length ? (
          <ul className="kg-hubs">
            {o.hubs.map((n) => (
              <li key={n.id}>
                <button
                  type="button" onClick={() => p.onPick(n.id)}
                  title={`${p.nodeName(n)} · ${p.boardName(n.board)} · ${t('panel.connections', { count: n.degree })}`}
                >
                  <Dot color={p.colorOf(n)} />
                  {nameAndBoard(n)}
                  <span className="kg-meter" aria-hidden="true"><i style={{ width: `${Math.max(6, Math.round((n.degree / max) * 100))}%` }} /></span>
                  <small className="num">{n.degree}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="faint">{t('panel.none')}</p>
        )}
      </section>

      <section className="kg-sec">
        <h4>{t('overview.isolated')}</h4>
        <p className="kg-hint">{t('overview.isolatedHint')}</p>
        {o.isolated.length ? (
          <>
            <div className="kg-kindcounts">
              {o.perKind.map(({ id, count }) => {
                const k = p.kinds.get(id);
                if (!k) return null;
                return (
                  // Nur das Symbol trägt die Farbe der Art, der Name steht in Textfarbe (helle Arten wären sonst kaum lesbar)
                  <span key={id} className="chip kg-kindcount" style={{ color: ink(k.color) }}>
                    <KindIcon name={k.icon} size={12} /><span>{k.name}</span><b className="num">{fmtNumber(count)}</b>
                  </span>
                );
              })}
            </div>
            <ul className="kg-iso">
              {o.isolated.slice(0, 12).map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => p.onPick(n.id)} title={`${p.nodeName(n)} · ${p.boardName(n.board)}`}>
                    <Dot color={p.colorOf(n)} />{nameAndBoard(n)}
                  </button>
                </li>
              ))}
            </ul>
            {o.isolated.length > 12 && <p className="faint kg-more">{t('overview.more', { n: fmtNumber(o.isolated.length - 12) })}</p>}
          </>
        ) : (
          <p className="kg-fine"><CircleCheck size={14} />{t('overview.isolatedNone')}</p>
        )}
      </section>
    </>
  );
}
