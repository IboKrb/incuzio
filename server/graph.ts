// Wissensgraph: die Bausteine aller Bereiche eines Teams als Knoten, ihre Pfeile als Kanten mit Verbindungs-Art –
// bei jedem Abruf frisch aus der Tabelle items gebildet (nichts gespeichert, kein Cache, Papierkorb nie). Dazu
// „gleicher Name“: gleiche Art und gleicher Name auf verschiedenen Bereichen, vom Server abgeleitet (niemand hat diese
// Linie gezeichnet). Drei Formen: Überblick, Umgebung eines Elements (focus) und Weg zwischen zweien (focus + to).
// Nutzer: die App (graph-route.ts), Claude im Chat, REST und MCP (Werkzeug get_knowledge_graph in ai-tools.ts).
// Hier steht bewusst keine Route, weil ai-tools.ts diese Datei importiert. Texte für KIs sind englisch.
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { all, get } from './db.ts';
import { getStructure } from './structure.ts';
import { checkKey, checkOf, checkText } from './briefing.ts';
import type { Check } from './briefing.ts';
import { appUrl } from './activity.ts';
import { findKind, findRelation, findStatus, itemCodePaths } from '../shared/structure.ts';
import type { Structure } from '../shared/structure.ts';
import { groupOf } from '../shared/geometry.ts';
import { isCard, ratioOf } from '../shared/er.ts';
import { adjacency, islands, neighborhood, PATH_MAX, shortestPath } from '../shared/graph.ts';
import type { GraphCheck, GraphEdge, GraphFilter, GraphMissing, GraphNode, GraphPathStep, Item, ItemType, KnowledgeGraph } from '../shared/types.ts';

/** Bedienfehler (unbekannte Art, Fokus nicht gefunden oder mehrdeutig) – die Meldung ist für KIs und englisch */
export class GraphError extends Error {}

/** So viele Knoten bekommt die App höchstens (die am stärksten verbundenen zuerst) */
export const GRAPH_APP_MAX = 5000;
/** Größere „gleicher Name“-Gruppen sind zu allgemein (z. B. „TODO“) und bekommen keine Linien */
const SAME_NAME_MAX = 8;
const HUBS_MAX = 10;

export interface GraphOpts {
  /** 'core' (Standard): nur Bausteine; 'all': auch Notizen, Texte und Links ohne Art und Pfeil */
  scope?: 'core' | 'all';
  /** Nur dieser Bereich (vorher auf das Team geprüft) */
  boardId?: string;
  /** Ein Element: 'boardId:itemId', Element-ID oder exakter Name */
  focus?: string;
  /** Nur mit focus: Ziel für den Weg */
  to?: string;
  /** 1–3, Standard 1 (focus ohne to) */
  depth?: number;
  /** Nur Weg: Pfeile nur in ihrer Richtung gehen */
  directed?: boolean;
  /** Nur Elemente dieser Arten (Name oder ID); focus und to bleiben immer */
  roles?: string[];
  /** Linien für „gleicher Name“ (Standard true) */
  sameName?: boolean;
  /** Höchstens so viele Knoten (Standard 200) */
  limit?: number;
  /** Sprache der Namen in den Legenden (App: Sprache der Person; KIs: Englisch) */
  lang?: string | null;
}

// ───────── Namen und Regeln ─────────

/** Wie v1.ts die Typen nennt – für Knoten ohne eigenen Namen */
const TYPE_NAME: Record<ItemType, string> = {
  note: 'Note', text: 'Text', image: 'Image', video: 'Video', file: 'File', link: 'Link', embed: 'Embed', shape: 'Shape',
  line: 'Line', draw: 'Drawing', frame: 'Frame', checklist: 'Checklist', entity: 'Table',
};
/** Kennung des Prüfstands → Wert von checkOf (für den englischen Text aus checkText) */
const CHECK_OF: Record<GraphCheck, Exclude<Check, null>> = {
  verified: 'geprüft', unverifiedAi: 'ungeprüft (KI)', changedSinceVerification: 'seit Prüfung geändert', verificationOutdated: 'Prüfung veraltet',
};

const firstLine = (v: unknown): string => (typeof v === 'string' ? v.trim().split('\n')[0].trim() : '');
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clip = (v: unknown, n: number): string | undefined => {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  return cut(v.trim().replace(/\s+/g, ' '), n);
};
/** Für Namensvergleiche: klein, ohne Rand, Leerräume zusammengezogen */
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const hostOf = (url: unknown) => firstLine(url).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0];

/** So lang wird ein Name in der Antwort höchstens (mit „…“) – verglichen wird immer mit dem ungekürzten */
const NAME_MAX = 60;

/** Eigener Name eines Elements (Muster labelOf in src/board/Outline.tsx): erste Zeile, ungekürzt; '' = keiner */
function graphName(it: Item): string {
  const d = it.data;
  switch (it.type) {
    case 'frame': return firstLine(d.title);
    case 'checklist': return firstLine(d.title) || firstLine(Array.isArray(d.items) ? d.items[0]?.text : '');
    // Ein Dateiname allein ist kein Wissen – er zählt nur für die Anzeige (fullName)
    case 'image': case 'video': case 'file': return firstLine(d.title);
    case 'link': case 'embed': return firstLine(d.title) || hostOf(d.url);
    default: return firstLine(d.title) || firstLine(d.name) || firstLine(d.text);
  }
}
/**
 * Voller Name für Anzeige und Vergleich: bei Bildern, Videos und Dateien ohne Titel der Dateiname. Ungekürzt, damit
 * „exakter Name“ und „gleicher Name“ auch bei langen Titeln (ganze Sätze bei Entscheidungen) stimmen; gekürzt wird erst
 * für `name` in der Antwort.
 */
function fullName(it: Item): string {
  const name = graphName(it);
  if (name || (it.type !== 'image' && it.type !== 'video' && it.type !== 'file')) return name;
  return firstLine(it.data.name);
}

type Cls = 'core' | 'extra' | null;
/** Wird ein Element von sich aus zum Knoten? core = Baustein, extra = nur mit scope 'all', null = nur mit einem Pfeil daran */
function classify(it: Item, st: Structure): Cls {
  if (it.type === 'line' || it.type === 'draw') return null;
  if (findKind(st, it.data.role)) return 'core';
  if (it.type === 'entity') return 'core';
  switch (it.type) {
    case 'frame': return null;
    case 'image': case 'video': case 'file':
      return firstLine(it.data.title) || (typeof it.data.desc === 'string' && it.data.desc.trim()) ? 'extra' : null;
    case 'shape': case 'note': case 'text': case 'checklist': case 'link': case 'embed':
      return graphName(it) ? 'extra' : null;
    default: return null;
  }
}

function edgeOf(boardId: string, line: Item, st: Structure): GraphEdge {
  const d = line.data;
  const rel = findRelation(st, d.rel);
  const title = cut(firstLine(d.title), 60);
  return {
    id: `${boardId}:${line.id}`,
    from: `${boardId}:${d.from}`,
    to: `${boardId}:${d.to}`,
    ...(rel ? { rel: rel.id } : {}),
    // Beim Anlegen setzt der Server den Namen der Verbindungs-Art als Titel – der ist keine eigene Beschriftung
    ...(title && !(rel && findRelation(st, title)?.id === rel.id) ? { label: title } : {}),
    ...(isCard(d.cardA) || isCard(d.cardB) ? { card: ratioOf(isCard(d.cardA) ? d.cardA : 'one', isCard(d.cardB) ? d.cardB : 'many') } : {}),
    arrow: !!d.arrow,
    dashed: !!d.dash || !!rel?.dashed,
  };
}

/**
 * „Gleicher Name“: Knoten mit gleicher Art und gleichem (ungekürztem) Namen auf mehreren Bereichen – ein Stern je Gruppe,
 * ein Vertreter je Bereich. `full` liefert den ungekürzten Namen je Knoten-ID.
 */
function sameNameEdges(nodes: GraphNode[], full: Map<string, string>): GraphEdge[] {
  const groups = new Map<string, GraphNode[]>();
  for (const n of nodes) {
    if (!n.kind) continue;
    const name = norm(full.get(n.id) ?? n.name);
    if (name.length < 3) continue;
    const key = `${n.kind}|${name}`;
    const list = groups.get(key);
    if (list) list.push(n);
    else groups.set(key, [n]);
  }
  const out: GraphEdge[] = [];
  for (const list of groups.values()) {
    if (list.length > SAME_NAME_MAX) continue;
    const reps: GraphNode[] = [];
    for (const n of list) if (!reps.some((r) => r.board === n.board)) reps.push(n);
    for (const other of reps.slice(1)) {
      out.push({ id: `same:${reps[0].id}|${other.id}`, from: reps[0].id, to: other.id, arrow: false, dashed: true, derived: 'same_name' });
    }
  }
  return out;
}

// ───────── Bauen ─────────

interface Row { board_id: string; id: string; type: ItemType; x: number; y: number; w: number; h: number; z: number; data: string; content_at: number | null }

export function buildGraph(teamId: string, o: GraphOpts = {}): KnowledgeGraph {
  const now = Date.now();
  const st = getStructure(teamId, o.lang ?? undefined).structure;
  const team = get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId)?.name ?? '';
  const where = o.boardId ? 'AND id = ?' : '';
  const boards = all<{ id: string; name: string; color: string }>(
    `SELECT id, name, color FROM boards WHERE team_id = ? ${where} ORDER BY created_at, id`, ...(o.boardId ? [teamId, o.boardId] : [teamId]),
  );
  const scope = o.scope === 'all' ? 'all' : 'core';
  const sameName = o.sameName !== false;
  const depth = Math.min(3, Math.max(1, Math.floor(Number(o.depth) || 1)));
  const limit = Math.max(1, Math.floor(Number(o.limit) || 200));

  // Arten für den Filter
  let roleIds: Set<string> | null = null;
  const roleNames: string[] = [];
  if (o.roles?.length) {
    roleIds = new Set();
    for (const r of o.roles) {
      const kind = findKind(st, r);
      if (!kind) throw new GraphError(`Unknown item type “${r}”. Possible: ${st.kinds.map((k) => k.name).join(', ')}.`);
      if (!roleIds.has(kind.id)) roleNames.push(kind.name);
      roleIds.add(kind.id);
    }
  }

  // Eine Abfrage für alle Elemente – ohne Zeichnungen (deren Punkte sind groß und nie Teil des Graphen)
  const rows = all<Row>(
    `SELECT i.board_id, i.id, i.type, i.x, i.y, i.w, i.h, i.z, i.data, i.content_at
     FROM items i JOIN boards b ON b.id = i.board_id
     WHERE b.team_id = ? AND i.type <> 'draw' ${o.boardId ? 'AND b.id = ?' : ''}
     ORDER BY b.created_at, i.board_id, i.id`,
    ...(o.boardId ? [teamId, o.boardId] : [teamId]),
  );
  interface Loaded { items: Map<string, Item>; frames: Record<string, Item>; order: Item[]; at: Map<string, number | null> }
  const loaded = new Map<string, Loaded>();
  for (const r of rows) {
    let b = loaded.get(r.board_id);
    if (!b) loaded.set(r.board_id, (b = { items: new Map(), frames: {}, order: [], at: new Map() }));
    let data: unknown;
    try { data = JSON.parse(r.data); } catch { data = {}; }
    const it: Item = { id: r.id, type: r.type, x: r.x, y: r.y, w: r.w, h: r.h, z: r.z, data: data && typeof data === 'object' ? data as Record<string, any> : {} };
    b.items.set(it.id, it);
    b.order.push(it);
    b.at.set(it.id, r.content_at);
    if (it.type === 'frame') b.frames[it.id] = it;
  }

  // Knoten und echte Kanten je Bereich; Enden eines gültigen Pfeils werden zu Knoten befördert
  const picked: { boardId: string; it: Item; cls: Cls; b: Loaded }[] = [];
  const real: GraphEdge[] = [];
  let danglingLines = 0;
  for (const board of boards) {
    const b = loaded.get(board.id);
    if (!b) continue;
    const cls = new Map<string, Cls>();
    const keep = new Set<string>();
    for (const it of b.order) {
      if (it.type === 'line') continue;
      const c = classify(it, st);
      cls.set(it.id, c);
      if (c) keep.add(it.id);
    }
    for (const it of b.order) {
      if (it.type !== 'line') continue;
      const { from, to } = it.data;
      const a = typeof from === 'string' ? b.items.get(from) : undefined;
      const z = typeof to === 'string' ? b.items.get(to) : undefined;
      if (!a || !z || a.id === z.id || a.type === 'line' || z.type === 'line') {
        danglingLines++;
        continue;
      }
      keep.add(a.id);
      keep.add(z.id);
      real.push(edgeOf(board.id, it, st));
    }
    for (const it of b.order) if (keep.has(it.id)) picked.push({ boardId: board.id, it, cls: cls.get(it.id) ?? null, b });
  }

  const degree = new Map<string, number>();
  for (const e of real) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  // F: alle Knoten in fester Reihenfolge (Bereich nach created_at, dann Element-ID) – die Anordnung in der App hängt davon ab.
  // Hier nur, was Filter, Fokus und „gleicher Name“ brauchen; Rahmen, Beschreibung, Code-Pfade und Prüfstand kosten mehr
  // (Rahmen-Suche, Code-Felder bis 400 KB) und werden erst für die Knoten im Ergebnis berechnet (detail unten).
  const source = new Map<string, { it: Item; b: Loaded }>();
  /** Ungekürzter Name je Knoten-ID – nur zum Vergleichen, nicht in der Antwort */
  const full = new Map<string, string>();
  const F: GraphNode[] = picked.map(({ boardId, it, cls, b }) => {
    const id = `${boardId}:${it.id}`;
    const deg = degree.get(id) ?? 0;
    const kind = findKind(st, it.data.role);
    const state = findStatus(st, it.data.state);
    const whole = fullName(it);
    source.set(id, { it, b });
    full.set(id, whole);
    return {
      id, board: boardId, item: it.id, type: it.type, name: cut(whole, NAME_MAX),
      ...(kind ? { kind: kind.id } : {}),
      ...(state ? { state: state.id } : {}),
      degree: deg,
      core: cls === 'core' || deg > 0,
    };
  });
  // „Gleicher Name“ immer ermitteln: als Linien nur mit sameName, gezählt aber auch ohne (für den Text an Fokus und Ziel)
  const sameAll = sameNameEdges(F, full);
  const derived = sameName ? sameAll : [];

  // Fokus und Ziel auflösen
  const boardName = new Map(boards.map((b) => [b.id, b.name]));
  const resolve = (ref: string): GraphNode => {
    const r = ref.trim();
    let hits = r.includes(':') ? F.filter((n) => n.id === r) : F.filter((n) => n.item === r);
    // Exakter Name: der volle Titel (aus get_item oder search_items) oder der gekürzte aus diesem Graphen
    if (!hits.length && r) {
      const want = norm(r);
      hits = F.filter((n) => norm(full.get(n.id) ?? n.name) === want || norm(n.name) === want);
    }
    if (!hits.length) {
      throw new GraphError(`No item “${r}” in the knowledge graph – arrows, drawings and empty items are not part of it. search_items finds items by text.`);
    }
    if (hits.length > 1) {
      const list = hits.slice(0, 5).map((n) => `${n.name || TYPE_NAME[n.type]} [${n.id}] (${boardName.get(n.board) ?? n.board})`).join(', ');
      throw new GraphError(`“${r}” matches several items: ${list}${hits.length > 5 ? ` and ${hits.length - 5} more` : ''} – give it as boardId:itemId.`);
    }
    return hits[0];
  };
  const focusNode = o.focus !== undefined && o.focus.trim() ? resolve(o.focus) : undefined;
  const toNode = focusNode && o.to !== undefined && o.to.trim() ? resolve(o.to) : undefined;

  // Basismenge: Bausteine (oder alles), gefiltert nach Arten – Fokus und Ziel bleiben immer
  const base = F.filter((n) =>
    n.id === focusNode?.id || n.id === toNode?.id ||
    ((scope === 'all' || n.core) && (!roleIds || (!!n.kind && roleIds.has(n.kind)))));
  const baseIds = new Set(base.map((n) => n.id));
  const baseEdges = [...real, ...derived].filter((e) => baseIds.has(e.from) && baseIds.has(e.to));

  // Form wählen
  let chosen: Set<string>;
  let hop: Map<string, number> | null = null;
  let onlyEdges: Set<string> | null = null;
  let focus: KnowledgeGraph['focus'] = null;
  let path: KnowledgeGraph['path'] = null;
  if (focusNode && toNode) {
    const directed = o.directed === true;
    focus = { id: focusNode.id, depth: 0 };
    const found = shortestPath(adjacency(baseEdges, { derived: sameName, directed }), focusNode.id, toNode.id, PATH_MAX);
    if (found) {
      chosen = new Set(found.nodes);
      hop = new Map(found.nodes.map((id, i) => [id, i]));
      onlyEdges = new Set(found.hops.map((h) => h.edge));
      const steps: GraphPathStep[] = [{ node: focusNode.id }, ...found.hops.map((h) => ({ node: h.to, edge: h.edge, forward: h.forward }))];
      path = { from: focusNode.id, to: toNode.id, directed, found: true, steps };
    } else {
      chosen = new Set([focusNode.id, toNode.id]);
      hop = new Map([[focusNode.id, 0]]);
      onlyEdges = new Set();
      const isl = islands(base.map((n) => n.id), baseEdges.filter((e) => !e.derived));
      const a = isl.of.get(focusNode.id)!;
      const z = isl.of.get(toNode.id)!;
      path = { from: focusNode.id, to: toNode.id, directed, found: false, steps: [], islands: { from: isl.sizes[a], to: isl.sizes[z], same: a === z } };
    }
  } else if (focusNode) {
    focus = { id: focusNode.id, depth };
    const around = neighborhood(adjacency(baseEdges, { derived: sameName }), focusNode.id, depth);
    chosen = new Set(around.keys());
    hop = new Map([...around].map(([id, x]) => [id, x.hop]));
  } else {
    chosen = baseIds;
  }

  // Begrenzen: ohne Fokus die am stärksten verbundenen (Knoten mit Art vor ohne), mit Fokus die nächsten; ein Weg nie
  let list = base.filter((n) => chosen.has(n.id));
  const totalNodes = list.length;
  let truncated = false;
  if (!path && list.length > limit) {
    const index = new Map(list.map((n, i) => [n.id, i]));
    const ranked = [...list].sort(hop
      ? (a, b) => hop!.get(a.id)! - hop!.get(b.id)! || b.degree - a.degree || index.get(a.id)! - index.get(b.id)!
      : (a, b) => b.degree - a.degree || Number(!!b.kind) - Number(!!a.kind) || index.get(a.id)! - index.get(b.id)!);
    const kept = new Set(ranked.slice(0, limit).map((n) => n.id));
    list = list.filter((n) => kept.has(n.id));
    truncated = true;
  }
  /** Volle Angaben eines Knotens im Ergebnis (Reihenfolge der Felder wie in GraphNode) */
  const detail = (n: GraphNode): GraphNode => {
    const { it, b } = source.get(n.id)!;
    const about = clip(it.data.desc, 160) ?? (firstLine(it.data.title) && typeof it.data.text === 'string' ? clip(it.data.text, 160) : undefined);
    const frame = groupOf(it, b.frames);
    const group = frame ? cut(firstLine(frame.data.title), NAME_MAX) : '';
    const code = itemCodePaths(st, it.data).slice(0, 3).map((p) => cut(p, 120));
    const check = checkKey(checkOf(it, { version: 0, actor: null, at: b.at.get(it.id) ?? null }, st, now));
    return {
      id: n.id, board: n.board, item: n.item, type: n.type, name: n.name,
      ...(n.kind ? { kind: n.kind } : {}),
      ...(n.state ? { state: n.state } : {}),
      ...(about && about !== n.name ? { about } : {}),
      ...(group ? { group } : {}),
      ...(code.length ? { code } : {}),
      ...(check ? { check } : {}),
      degree: n.degree,
      core: n.core,
      ...(hop?.has(n.id) ? { hop: hop.get(n.id)! } : {}),
    };
  };
  const nodes: GraphNode[] = list.map(detail);
  const keptIds = new Set(nodes.map((n) => n.id));
  const edges = baseEdges.filter((e) => (onlyEdges ? onlyEdges.has(e.id) : keptIds.has(e.from) && keptIds.has(e.to)));
  const realOut = edges.filter((e) => !e.derived);

  // Legenden: nur, was im Ergebnis vorkommt
  const count = <K extends string>(keys: (K | undefined)[]) => {
    const m = new Map<string, number>();
    for (const k of keys) if (k) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  };
  const perBoard = count(nodes.map((n) => n.board));
  const perKind = count(nodes.map((n) => n.kind));
  const perStatus = count(nodes.map((n) => n.state));
  const perRel = count(realOut.map((e) => e.rel));
  const hubs = nodes.filter((n) => n.degree > 0)
    .sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, HUBS_MAX).map((n) => n.id);
  const isl = islands(nodes.map((n) => n.id), realOut);
  const big = isl.sizes.filter((s) => s >= 2);
  // Mit Fokus: welcher Filter galt und wie viele „gleicher Name“-Linien Fokus und Ziel ohne ihn hätten – sonst liest sich
  // ein leeres Ergebnis wie „keine Verbindung“, obwohl roles oder same_name sie nur ausblenden
  let filter: GraphFilter | undefined;
  if (focusNode) {
    const sameNameLinks: Record<string, number> = {};
    for (const n of [focusNode, toNode]) {
      if (n) sameNameLinks[n.id] = sameAll.filter((e) => e.from === n.id || e.to === n.id).length;
    }
    filter = { roles: roleNames, sameName, board: o.boardId ?? null, sameNameLinks };
  }

  return {
    generatedAt: new Date(now).toISOString(),
    team,
    scope,
    focus,
    path,
    ...(filter ? { filter } : {}),
    boards: boards.filter((b) => perBoard.has(b.id)).map((b) => ({ id: b.id, name: b.name, color: b.color, nodes: perBoard.get(b.id)! })),
    kinds: st.kinds.filter((k) => perKind.has(k.id)).map((k) => ({ id: k.id, name: k.name, icon: k.icon, color: k.color, count: perKind.get(k.id)! })),
    relations: st.relations.filter((r) => perRel.has(r.id)).map((r) => ({ id: r.id, name: r.name, dashed: !!r.dashed, count: perRel.get(r.id)! })),
    statuses: st.statuses.filter((s) => perStatus.has(s.id)).map((s) => ({ id: s.id, name: s.name, color: s.color, count: perStatus.get(s.id)! })),
    nodes,
    edges,
    hubs,
    counts: {
      nodes: nodes.length,
      edges: realOut.length,
      derived: edges.length - realOut.length,
      isolated: nodes.filter((n) => n.kind && n.degree === 0).length,
      islands: big.length,
      largestIsland: big.length ? Math.max(...big) : 0,
      totalNodes,
      truncated,
      danglingLines,
    },
  };
}

// ───────── Text für KIs ─────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Der Graph als knapper englischer Text – so lesen ihn Claude im Chat und Agenten über MCP. Jede Kante steht genau einmal. */
export function graphText(g: KnowledgeGraph, teamId: string): string {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const edgeById = new Map(g.edges.map((e) => [e.id, e]));
  const kindName = new Map(g.kinds.map((k) => [k.id, k.name]));
  const relName = new Map(g.relations.map((r) => [r.id, r.name]));
  const statusName = new Map(g.statuses.map((s) => [s.id, s.name]));
  const boardName = new Map(g.boards.map((b) => [b.id, b.name]));
  const c = g.counts;

  const label = (n: GraphNode) => n.name || TYPE_NAME[n.type];
  const what = (n: GraphNode) => (n.kind ? kindName.get(n.kind) ?? n.kind : TYPE_NAME[n.type]);
  /** Art, Status, Prüfstand, Rahmen, Code – und der Bereich, wenn er nicht der von `home` ist */
  const bits = (n: GraphNode, home?: string) => [
    what(n),
    n.state ? statusName.get(n.state) : undefined,
    n.check ? checkText(CHECK_OF[n.check]) : undefined,
    n.group ? `frame “${n.group}”` : undefined,
    n.code?.length ? `code: ${n.code.join(', ')}` : undefined,
    home !== undefined && n.board !== home ? `board “${boardName.get(n.board) ?? n.board}”` : undefined,
  ].filter(Boolean).join(' · ');
  const relText = (e: GraphEdge) => (e.derived ? 'same name' : (e.rel && relName.get(e.rel)) || e.label || e.card || 'connected');
  /** „A → calls → B“, ohne Pfeilspitze „A — calls — B“, abgeleitet „A ≡ same name ≡ B“ */
  const edgeLine = (e: GraphEdge) => {
    const a = byId.get(e.from);
    const z = byId.get(e.to);
    const mid = e.derived ? '≡ same name ≡' : e.arrow ? `→ ${relText(e)} →` : `— ${relText(e)} —`;
    return `${a ? label(a) : e.from} ${mid} ${z ? label(z) : e.to}`;
  };
  const truncatedHint = () => (c.truncated
    ? [`(Truncated: the ${c.nodes} ${g.focus ? 'closest' : 'most connected'} of ${c.totalNodes} items. Narrow it down with board_id, roles${g.focus ? ' or depth' : ' or focus'}.)`]
    : []);
  const appLink = (focusId?: string) => {
    const url = appUrl(`/t/${teamId}/graph${focusId ? `?node=${encodeURIComponent(focusId)}` : ''}`);
    return url ? [`Open in the app: ${url}`] : [];
  };
  // Was der Filter ausblendet: Ohne diese Angaben würde ein leeres Ergebnis als „keine Verbindung“ gelesen
  const fl = g.filter;
  const filterText = fl ? [...(fl.roles.length ? [`roles: ${fl.roles.join(', ')}`] : []), ...(fl.sameName ? [] : ['same_name off'])].join('; ') : '';
  const inFilter = filterText ? ` (${filterText})` : '';
  const sameLinks = (n: GraphNode) => fl?.sameNameLinks[n.id] ?? 0;
  const otherBoards = (k: number) => (k === 1 ? 'an item on another board' : `${k} items on other boards`);
  const lines: string[] = [];

  // ── Weg zwischen zwei Elementen
  if (g.path) {
    const p = g.path;
    const a = byId.get(p.from)!;
    const z = byId.get(p.to)!;
    const dir = p.directed ? ' following the arrow direction' : '';
    if (p.found && p.steps.length > 1) {
      lines.push(`Path from “${label(a)}” to “${label(z)}”${dir} – ${plural(p.steps.length - 1, 'step', 'steps')}:`);
      let walk = `${label(a)} [${a.id}]`;
      for (const step of p.steps.slice(1)) {
        const e = edgeById.get(step.edge!)!;
        const n = byId.get(step.node)!;
        const arrow = e.derived ? '≈same name≈' : !e.arrow ? `—${relText(e)}—` : step.forward ? `—${relText(e)}→` : `←${relText(e)}—`;
        walk += ` ${arrow} ${label(n)} [${n.id}]`;
      }
      lines.push(walk, 'Items on the path:');
      for (const step of p.steps) {
        const n = byId.get(step.node)!;
        lines.push(`- ${label(n)} [${n.id}] · ${bits(n)} · board “${boardName.get(n.board) ?? n.board}”`);
      }
    } else if (p.found) {
      lines.push(`“${label(a)}” and “${label(z)}” are the same item [${a.id}].`);
    } else {
      const isl = p.islands;
      // Inseln zählen nur echte Pfeile innerhalb des Filters; „no connection at all“ nur, wenn es wirklich keine gibt
      const part = (n: GraphNode, size: number) => {
        if (size >= 2) return `“${label(n)}” is in an island of ${size} items${fl?.roles.length ? ' within the filter' : ''}`;
        if (n.degree > 0) {
          return `“${label(n)}” is not connected to anything inside the filter (${filterText ? `${filterText}; ` : ''}its ${plural(n.degree, 'arrow leads', 'arrows lead')} to items outside it)`;
        }
        const same = sameLinks(n);
        if (same) return `“${label(n)}” has no arrow and is only linked by same name to ${otherBoards(same)}`;
        return fl?.board ? `“${label(n)}” has no arrow` : `“${label(n)}” has no connection at all`;
      };
      lines.push(`No connection between “${label(a)}” [${a.id}] and “${label(z)}” [${z.id}] within ${PATH_MAX} steps${dir}` +
        (isl && !isl.same ? ` – ${part(a, isl.from)}, ${part(z, isl.to)}.` : '.'));
    }
    lines.push(...appLink(p.from));
    return lines.join('\n');
  }

  // ── Umgebung eines Elements
  if (g.focus) {
    const f = byId.get(g.focus.id)!;
    lines.push(`Neighborhood of “${label(f)}” [${f.id}] · ${bits(f)} – ${plural(g.focus.depth, 'step', 'steps')}: ` +
      `${plural(c.nodes, 'item', 'items')}, ${plural(c.edges, 'connection', 'connections')}${c.derived ? ` (+${c.derived} derived: same name on another board)` : ''}.`);
    if (f.about) lines.push(`About: ${f.about}`);
    const incident = new Map<string, GraphEdge[]>();
    for (const e of g.edges) for (const id of [e.from, e.to]) {
      const l = incident.get(id);
      if (l) l.push(e);
      else incident.set(id, [e]);
    }
    const used = new Set<string>();
    for (let h = 1; h <= g.focus.depth; h++) {
      const ring = g.nodes.filter((n) => n.hop === h);
      if (!ring.length) continue;
      lines.push(`Step ${h} (${ring.length}):`);
      for (const n of ring) {
        const via = (incident.get(n.id) ?? []).find((e) => !used.has(e.id) && byId.get(e.from === n.id ? e.to : e.from)?.hop === h - 1);
        if (via) used.add(via.id);
        lines.push(`- ${label(n)} [${n.id}] · ${bits(n, f.board)}${via ? ` – via ${edgeLine(via)}` : ''}`);
      }
    }
    // Nichts drumherum im Ergebnis: am echten Stand sagen, ob es keine Verbindung gibt oder der Filter sie ausblendet
    // (bei Kürzung sagt das schon der Hinweis am Ende)
    if (c.nodes <= 1 && !c.truncated) {
      const same = sameLinks(f);
      if (!f.degree && !same) {
        lines.push(fl?.board
          ? 'No arrow is attached to it (only this board was read – items with the same name on other boards were not checked).'
          : 'Nothing is connected to it – no arrow and no item with the same name on another board.');
      } else {
        const why = [
          f.degree ? `its ${plural(f.degree, 'arrow leads', 'arrows lead')} to items outside the filter` : '',
          same ? `its same-name ${same === 1 ? 'link' : 'links'} to ${otherBoards(same)} ${same === 1 ? 'is' : 'are'} hidden by the filter` : '',
        ].filter(Boolean).join('; ');
        lines.push(`Nothing within this filter${inFilter} is connected to it – ${why}.`);
      }
    }
    const rest = g.edges.filter((e) => !used.has(e.id));
    if (rest.length) {
      lines.push('Also connected:');
      for (const e of rest) lines.push(`- ${edgeLine(e)}`);
    }
    lines.push(...truncatedHint(), ...appLink(f.id));
    return lines.join('\n');
  }

  // ── Überblick
  const scopeText = g.scope === 'all'
    ? 'everything (building blocks plus notes, texts and links without a type or connection)'
    : 'building blocks (items with a type, tables and everything an arrow is attached to)';
  lines.push(`Knowledge graph of “${g.team}”: ${plural(c.nodes, 'item', 'items')}, ${plural(c.edges, 'connection', 'connections')}` +
    `${c.derived ? ` (+${c.derived} derived: same name on several boards)` : ''} on ${plural(g.boards.length, 'board', 'boards')}. Scope: ${scopeText}.`);
  if (!c.nodes) {
    lines.push('Nothing in it yet – items appear as soon as they have an item type from the structure or an arrow is attached to them.', ...appLink());
    return lines.join('\n');
  }
  lines.push(`Islands: ${c.islands ? `${c.islands} (largest: ${plural(c.largestIsland, 'item', 'items')})` : 'none'} · ` +
    `Not connected: ${c.isolated ? `${plural(c.isolated, 'item', 'items')} with a type` : 'none'}.`);
  if (g.hubs.length) lines.push(`Hubs: ${g.hubs.map((id) => byId.get(id)!).map((n) => `${label(n)} [${n.id}] ${n.degree}`).join(' · ')}`);
  const legend: string[] = [];
  if (g.kinds.length) legend.push(`Item types: ${[...g.kinds].sort((a, b) => b.count - a.count).map((k) => `${k.name} ${k.count}`).join(', ')}`);
  if (c.edges) {
    const untyped = g.edges.filter((e) => !e.derived && !e.rel).length;
    const rels = [...g.relations].sort((a, b) => b.count - a.count).map((r) => `${r.name} ${r.count}`);
    legend.push(`Connection types: ${[...rels, ...(untyped ? [`(no type) ${untyped}`] : [])].join(', ')}`);
  }
  if (legend.length) lines.push(legend.join(' · '));

  const outgoing = new Map<string, GraphEdge[]>();
  for (const e of g.edges) {
    const l = outgoing.get(e.from);
    if (l) l.push(e);
    else outgoing.set(e.from, [e]);
  }
  for (const b of g.boards) {
    lines.push('', `## ${b.name} [${b.id}]`);
    const lonely: string[] = [];
    const others: string[] = [];
    const targetOf = (n: GraphNode, e: GraphEdge) => {
      const t = byId.get(e.to)!;
      return t.board === n.board ? `${label(t)} [${t.item}]` : `${label(t)} [${t.id}] (${boardName.get(t.board) ?? t.board})`;
    };
    for (const n of g.nodes) {
      if (n.board !== b.id) continue;
      // Ohne Pfeil: nur kurz am Ende des Bereichs. „Not connected“ heißt wie in der Kopfzeile: Art und kein echter Pfeil –
      // eine „gleicher Name“-Linie (nur die gibt es bei Grad 0) steht dann in der Klammer, damit sie genau einmal vorkommt
      if (n.degree === 0) {
        if (n.kind) {
          const same = (outgoing.get(n.id) ?? []).map((e) => targetOf(n, e));
          lonely.push(`${label(n)} [${n.item}] (${what(n)}${same.length ? `; same name as ${same.join(', ')}` : ''})`);
        } else others.push(`${label(n)} [${n.item}] (${TYPE_NAME[n.type]})`);
        continue;
      }
      lines.push(`- ${label(n)} [${n.item}] · ${bits(n)}`);
      for (const e of outgoing.get(n.id) ?? []) {
        lines.push(`  ${e.derived ? '≡ same name →' : e.arrow ? `→ ${relText(e)} →` : `— ${relText(e)} —`} ${targetOf(n, e)}`);
      }
    }
    if (others.length) lines.push(`Other items without a connection: ${others.join(', ')}`);
    if (lonely.length) lines.push(`Not connected: ${lonely.join(', ')}`);
  }
  const tail = [...truncatedHint(), ...appLink()];
  if (tail.length) lines.push('', ...tail);
  return lines.join('\n');
}

// ───────── Antwort ─────────

/**
 * Warum ein Knoten in einem Ergebnis fehlt: 'hidden' = er ist Teil des Graphen, aber nicht in diesem Ergebnis (Umfang
 * „Bausteine“ oder gekürzt), 'notInGraph' = das Element gibt es, es ist aber kein Knoten (Rahmen ohne Pfeil, leere Notiz,
 * Bild ohne Titel, Pfeil, Zeichnung …), 'gone' = das Element gibt es im Team nicht (mehr).
 */
export function missingNode(teamId: string, nodeId: string): GraphMissing {
  const at = nodeId.indexOf(':');
  const boardId = at > 0 ? nodeId.slice(0, at) : '';
  const itemId = at > 0 ? nodeId.slice(at + 1) : '';
  if (!boardId || !itemId) return 'gone';
  const exists = get<{ one: number }>(
    'SELECT 1 AS one FROM items i JOIN boards b ON b.id = i.board_id WHERE b.team_id = ? AND i.board_id = ? AND i.id = ?', teamId, boardId, itemId,
  );
  if (!exists) return 'gone';
  // Gleiche Regeln wie oben: Ist es unter „Alles“ auf seinem Bereich ein Knoten? (Fokus wirft, wenn nicht)
  try {
    buildGraph(teamId, { boardId, scope: 'all', focus: nodeId, sameName: false, limit: 1 });
    return 'hidden';
  } catch (err) {
    if (err instanceof GraphError) return 'notInGraph';
    throw err;
  }
}

/**
 * JSON-Antwort, ab 32 KB gzip-komprimiert, wenn der Aufrufer das annimmt (der Server komprimiert sonst nichts;
 * 1 000 Knoten ≈ 440 KB roh, ≈ 60–90 KB gzip). Ohne neue Abhängigkeit.
 * Das ETag entsteht aus dem Inhalt ohne `generatedAt` (der Zeitpunkt ändert sich bei jedem Abruf) – so antwortet ein
 * unveränderter Graph mit 304 statt der vollen Antwort. Gerechnet wird trotzdem; gespart wird die Übertragung.
 */
export function sendJson(req: Request, res: Response, body: unknown): void {
  const json = JSON.stringify(body);
  const stable = body && typeof body === 'object' && 'generatedAt' in body ? JSON.stringify({ ...body, generatedAt: undefined }) : json;
  res.set('ETag', `W/"${createHash('sha1').update(stable).digest('base64url')}"`);
  const large = json.length > 32_768;
  // Ob komprimiert wird, hängt an Accept-Encoding – Zwischenspeicher müssen das wissen, auch bei unkomprimierter Antwort
  if (large) res.vary('Accept-Encoding');
  if (req.fresh) {
    res.status(304).end();
    return;
  }
  // q-Werte beachten („gzip;q=0“ heißt nein); ohne Accept-Encoding unkomprimiert
  if (large && req.acceptsEncodings('gzip', 'identity') === 'gzip') {
    res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip' });
    res.send(gzipSync(json));
    return;
  }
  res.type('application/json; charset=utf-8').send(json);
}
