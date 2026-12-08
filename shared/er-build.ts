// Baut aus einem ER-Modell (Tabellen, Spalten, Beziehungen) fertige Board-Elemente: angeordnet wie ein Diagramm,
// Beziehungen rechtwinklig an den Schlüssel-Zeilen. Genutzt beim SQL-Einfügen in der App und von API, MCP und Claude.
import type { Item } from './types.ts';
import { arrangeDiagram } from './tidy.ts';
import { r1, routeLines } from './geometry.ts';
import { entityHeight, entityWidth } from './er.ts';
import type { ErField, ErModel } from './er.ts';

export interface BuildErOptions {
  origin: { x: number; y: number };
  makeId: (len?: number) => string;
  /** Nächste freie Ebene für Elemente (über allem anderen) */
  zFront: number;
  by?: string | null;
  via?: string;
  direction?: 'right' | 'down';
  /** Was schon auf dem Board liegt – die Beziehungen laufen darum herum */
  existing?: Record<string, Item>;
}

export interface BuiltEr {
  items: Item[];
  /** Tabellenname (klein geschrieben) → Element */
  tables: Map<string, Item>;
  lines: Item[];
  w: number;
  h: number;
}

const key = (s: string) => s.trim().toLowerCase();

export function buildEr(model: ErModel, opts: BuildErOptions): BuiltEr {
  const dir = opts.direction ?? 'right';
  const tables = new Map<string, Item>();
  let z = opts.zFront;
  for (const t of model.tables) {
    const k = key(t.name);
    if (!k || tables.has(k)) continue;
    const fields: ErField[] = t.columns.map((c) => ({
      id: opts.makeId(8),
      name: c.name.trim().slice(0, 80),
      type: (c.type || 'TEXT').trim().slice(0, 60),
      ...(c.pk ? { pk: true } : {}),
      ...(c.ref ? { fk: true, ref: `${c.ref.table}.${c.ref.column}`.replace(/\.$/, '') } : {}),
      ...(c.nn && !c.pk ? { nn: true } : {}),
      ...(c.uq ? { uq: true } : {}),
    }));
    const name = t.name.trim().slice(0, 80);
    tables.set(k, {
      id: opts.makeId(12), type: 'entity', x: 0, y: 0, w: entityWidth(name, fields), h: entityHeight(fields.length), z: 0,
      data: { name, fields, color: t.color ?? 'blue', ...(opts.via ? { via: opts.via } : {}) }, by: opts.by ?? null,
    });
  }
  const rels = model.relations.filter((r) => tables.has(key(r.from)) && tables.has(key(r.to)));
  // Anordnen: die „eine“ Seite links bzw. oben, Platz für die Krähenfüße zwischen den Spalten
  const plan = arrangeDiagram(
    [...tables.entries()].map(([k, it]) => ({ id: k, w: it.w, h: it.h })),
    rels.map((r) => ({ from: key(r.from), to: key(r.to), label: Math.max(16, (r.label ?? '').length) })),
    [], dir, true,
  );
  for (const [k, r] of plan.nodes) {
    const it = tables.get(k)!;
    it.x = r1(opts.origin.x + r.x);
    it.y = r1(opts.origin.y + r.y);
    it.z = ++z;
  }
  const fieldId = (table: Item, column?: string) => {
    if (!column) return null;
    const fields = table.data.fields as ErField[];
    return fields.find((f) => f.name === column)?.id ?? fields.find((f) => key(f.name) === key(column))?.id ?? null;
  };
  const lines: Item[] = rels.map((r) => {
    const A = tables.get(key(r.from))!;
    const B = tables.get(key(r.to))!;
    return {
      id: opts.makeId(12), type: 'line', x: 0, y: 0, w: 1, h: 1, z: ++z, by: opts.by ?? null,
      data: {
        a: [0, 0], b: [1, 1], from: A.id, to: B.id, fromField: fieldId(A, r.fromColumn), toField: fieldId(B, r.toColumn),
        cardA: r.cardA, cardB: r.cardB, notation: 'crow', arrow: false, color: 'auto', width: 2, route: 'elbow', flow: dir,
        ...(r.label ? { title: r.label.trim().slice(0, 60) } : {}), ...(opts.via ? { via: opts.via } : {}),
      },
    } satisfies Item;
  });
  const all: Record<string, Item> = { ...(opts.existing ?? {}) };
  for (const it of [...tables.values(), ...lines]) all[it.id] = it;
  const geo = routeLines(all, lines.map((l) => l.id));
  for (const l of lines) {
    const g = geo.get(l.id);
    if (!g) continue;
    Object.assign(l, { x: g.x, y: g.y, w: g.w, h: g.h });
    l.data = { ...l.data, a: g.a, b: g.b, pts: g.pts };
  }
  return { items: [...tables.values(), ...lines], tables, lines, w: plan.w, h: plan.h };
}
