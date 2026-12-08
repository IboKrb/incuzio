// ER-Modell in der App: Beziehungen einstellen, Fremdschlüssel und Zwischentabellen anlegen, SQL ein- und ausgeben.
import { nanoid } from 'nanoid';
import type { Item, Op } from '../../shared/types.ts';
import { buildEr } from '../../shared/er-build.ts';
import { entityFields, entityHeight, entityWidth, erIssueKey, isCard, isMany, parseSql, toSql } from '../../shared/er.ts';
import type { Card, ErField, ErIssue, Notation } from '../../shared/er.ts';
import { i18n } from '../i18n/index.ts';
import { toast } from '../ui.tsx';
import { commit, flyTo, makeItem, topZ, useBoard, viewCenter } from './store.ts';

const S = () => useBoard.getState();
/** Name für Tabellen ohne Namen – in der Sprache der Oberfläche (de „tabelle“). */
const defaultTable = () => i18n.t('items:er.defaultTable');
const nameOf = (it: Item) => String(it.data.name || defaultTable()).trim() || defaultTable();
const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '') || defaultTable();
/** Text eines SQL-Hinweises aus shared/er.ts. */
const issueText = (issue: ErIssue) => i18n.t(erIssueKey(issue), issue.params);

interface Box { x: number; y: number; w: number; h: number }
const hits = (a: Box, b: Box, pad = 24) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/**
 * Nächster freier Platz für ein Rechteck: erst die Wunschstelle, dann in Ringen drum herum. Frei heißt: kein anderes
 * Element (außer Linien) im Weg – auch kein Rahmen, damit Neues nicht ungewollt in eine Gruppe rutscht.
 */
function freeSpot(want: Box, ignore = new Set<string>()): { x: number; y: number } {
  const others = Object.values(S().items).filter((it) => it.type !== 'line' && !ignore.has(it.id));
  const free = (b: Box) => !others.some((o) => hits(b, o));
  if (free(want)) return { x: want.x, y: want.y };
  const step = Math.max(80, Math.min(want.w, want.h) / 2);
  for (let ring = 1; ring <= 40; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
        const b = { ...want, x: want.x + dx * step, y: want.y + dy * step };
        if (free(b)) return { x: b.x, y: b.y };
      }
    }
  }
  return { x: want.x, y: want.y };
}

export const PRESETS: { label: string; a: Card; b: Card }[] = [
  { label: '1:1', a: 'one', b: 'zero-one' },
  { label: '1:n', a: 'one', b: 'zero-many' },
  { label: 'n:1', a: 'zero-many', b: 'one' },
  { label: 'n:m', a: 'zero-many', b: 'zero-many' },
];

/** Stellt eine Linie als Beziehung ein (oder mit `null` zurück auf einen normalen Pfeil). */
export function setRelation(lineId: string, patch: { cardA?: Card; cardB?: Card; notation?: Notation } | null) {
  const line = S().items[lineId];
  if (!line) return;
  if (!patch) {
    commit([{ op: 'patch', id: lineId, patch: { data: { cardA: null, cardB: null, notation: null, arrow: true } } }]);
    return;
  }
  commit([{ op: 'patch', id: lineId, patch: { data: { ...patch, arrow: false, ...(line.data.route === 'elbow' ? {} : { route: 'elbow' }) } } }]);
}

/** Erster Primärschlüssel einer Tabelle – fehlt er, wird ein Feld „id“ vorgeschlagen. */
function primaryKey(it: Item): { field: ErField; added: boolean } {
  const pk = entityFields(it).find((f) => f.pk);
  return pk ? { field: pk, added: false } : { field: { id: nanoid(8), name: 'id', type: 'INT', pk: true }, added: true };
}

/**
 * Legt zur Beziehung den Fremdschlüssel an: Auf der „vielen“ Seite kommt ein Feld „tabelle_id“ dazu (bei 1:1 mit UNIQUE),
 * und die Beziehung dockt an Primär- und Fremdschlüssel an.
 */
export function addForeignKey(lineId: string) {
  const s = S();
  const line = s.items[lineId];
  const A = line && s.items[line.data.from];
  const B = line && s.items[line.data.to];
  if (!line || A?.type !== 'entity' || B?.type !== 'entity') return;
  const cardA: Card = isCard(line.data.cardA) ? line.data.cardA : 'one';
  const cardB: Card = isCard(line.data.cardB) ? line.data.cardB : 'zero-many';
  if (isMany(cardA) && isMany(cardB)) {
    toast(i18n.t('items:er.nmNoForeignKey'), 'info');
    return;
  }
  // Die „eine“ Seite ist die Eltern-Tabelle, der Fremdschlüssel kommt auf die andere
  const parentIsA = !isMany(cardA);
  const parent = parentIsA ? A : B;
  const child = parentIsA ? B : A;
  const parentCard = parentIsA ? cardA : cardB;
  const oneToOne = !isMany(cardA) && !isMany(cardB);
  const { field: pk, added } = primaryKey(parent);
  const fkName = `${slug(nameOf(parent))}_${pk.name || 'id'}`;
  const childFields = entityFields(child);
  let fk = childFields.find((f) => f.name.toLowerCase() === fkName.toLowerCase());
  const ref = `${nameOf(parent)}.${pk.name || 'id'}`;
  let nextChild: ErField[];
  if (fk) {
    nextChild = childFields.map((f) => (f.id === fk!.id ? { ...f, fk: true, ref } : f));
  } else {
    fk = { id: nanoid(8), name: fkName, type: pk.type || 'INT', fk: true, ref, ...(parentCard === 'one' ? { nn: true } : {}), ...(oneToOne ? { uq: true } : {}) };
    nextChild = [...childFields, fk];
  }
  const ops: Op[] = [];
  if (added) {
    const nextParent = [pk, ...entityFields(parent)];
    ops.push({ op: 'patch', id: parent.id, patch: { h: entityHeight(nextParent.length), data: { fields: nextParent } } });
  }
  ops.push({ op: 'patch', id: child.id, patch: { h: entityHeight(nextChild.length), w: Math.max(child.w, entityWidth(nameOf(child), nextChild)), data: { fields: nextChild } } });
  ops.push({ op: 'patch', id: line.id, patch: { data: parentIsA ? { fromField: pk.id, toField: fk.id } : { fromField: fk.id, toField: pk.id } } });
  commit(ops);
  toast(i18n.t('items:er.foreignKeyAdded', { field: `${nameOf(child)}.${fk.name}`, ref }), 'ok');
}

/** Löst eine n:m-Beziehung in eine Zwischentabelle mit zwei 1:n-Beziehungen auf. */
export function makeJunction(lineId: string) {
  const s = S();
  const line = s.items[lineId];
  const A = line && s.items[line.data.from];
  const B = line && s.items[line.data.to];
  if (!line || A?.type !== 'entity' || B?.type !== 'entity') return;
  const pa = primaryKey(A);
  const pb = primaryKey(B);
  const fa: ErField = { id: nanoid(8), name: `${slug(nameOf(A))}_${pa.field.name}`, type: pa.field.type || 'INT', pk: true, fk: true, ref: `${nameOf(A)}.${pa.field.name}` };
  const fb: ErField = { id: nanoid(8), name: `${slug(nameOf(B))}_${pb.field.name}`, type: pb.field.type || 'INT', pk: true, fk: true, ref: `${nameOf(B)}.${pb.field.name}` };
  const name = `${slug(nameOf(A))}_${slug(nameOf(B))}`;
  const fields = [fa, fb];
  const w = entityWidth(name, fields);
  const h = entityHeight(fields.length);
  // Mittig zwischen die beiden Tabellen, etwas versetzt, damit sie nicht auf der alten Linie liegt
  // Zwischen die beiden Tabellen, wenn dort Platz ist – sonst daneben auf den nächsten freien Platz
  const cx = (A.x + A.w / 2 + B.x + B.w / 2) / 2;
  const cy = (A.y + A.h / 2 + B.y + B.h / 2) / 2;
  const spot = freeSpot({ x: cx - w / 2, y: cy - h / 2, w, h }, new Set([line.id]));
  const junction = makeItem('entity', { x: spot.x, y: spot.y, w, h }, { name, color: 'gray', fields });
  const ops: Op[] = [];
  if (pa.added) ops.push({ op: 'patch', id: A.id, patch: { h: entityHeight(entityFields(A).length + 1), data: { fields: [pa.field, ...entityFields(A)] } } });
  if (pb.added) ops.push({ op: 'patch', id: B.id, patch: { h: entityHeight(entityFields(B).length + 1), data: { fields: [pb.field, ...entityFields(B)] } } });
  ops.push({ op: 'put', item: junction });
  const rel = (parent: Item, pkId: string, fkId: string): Item => ({
    ...makeItem('line', { x: 0, y: 0, w: 1, h: 1 }, {
      a: [0, 0], b: [1, 1], from: parent.id, to: junction.id, fromField: pkId, toField: fkId,
      cardA: 'one', cardB: 'zero-many', notation: line.data.notation ?? 'crow', arrow: false, color: line.data.color ?? 'auto', width: 2, route: 'elbow',
    }),
    z: topZ('line') + 1,
  });
  ops.push({ op: 'put', item: rel(A, pa.field.id, fa.id) }, { op: 'put', item: rel(B, pb.field.id, fb.id) });
  ops.push({ op: 'del', id: line.id });
  commit(ops);
  useBoard.setState({ selection: [junction.id] });
  toast(i18n.t('items:er.junctionAdded', { name }), 'ok');
}

/** Neues Feld am Ende einer Tabelle. */
export function addField(entityId: string) {
  const it = S().items[entityId];
  if (it?.type !== 'entity') return;
  const next = [...entityFields(it), { id: nanoid(8), name: i18n.t('items:er.newFieldName', { n: entityFields(it).length + 1 }), type: 'VARCHAR(100)' }];
  commit([{ op: 'patch', id: entityId, patch: { h: entityHeight(next.length), data: { fields: next } } }]);
  useBoard.setState({ selection: [entityId], editingId: entityId });
}

/** Kopiert die Tabellen (Auswahl oder alle) als SQL in die Zwischenablage. */
export async function copySql(ids?: string[]) {
  const items = S().items;
  const list = (ids?.length ? ids : Object.keys(items)).filter((id) => items[id]?.type === 'entity');
  if (!list.length) {
    toast(i18n.t('items:er.noTables'), 'info');
    return;
  }
  const sql = toSql(items, list, {
    table: defaultTable(),
    field: i18n.t('items:er.defaultField'),
    manyToMany: (a, b) => i18n.t('items:sql.manyToManyNote', { a, b }),
  });
  try {
    await navigator.clipboard.writeText(sql);
    toast(i18n.t('items:er.sqlCopied', { count: list.length }), 'ok');
  } catch {
    toast(i18n.t('items:er.copyFailed'), 'error');
  }
}

/** Baut aus CREATE-TABLE-Anweisungen ein ER-Modell auf dem Board (Tabellen, Schlüssel, Beziehungen). */
export function importSql(text: string, at?: { x: number; y: number }): boolean {
  const model = parseSql(text);
  if (!model.tables.length) {
    toast(model.issues[0] ? issueText(model.issues[0]) : i18n.t('items:er.noSql'), 'error');
    return false;
  }
  const s = S();
  const center = at ?? viewCenter();
  const built = buildEr(model, {
    origin: { x: 0, y: 0 }, makeId: (len = 12) => nanoid(len), zFront: topZ('note'), existing: s.items,
  });
  // Um den gewünschten Mittelpunkt legen – auf freien Platz, damit nichts übereinanderliegt
  const spot = freeSpot({ x: Math.round(center.x - built.w / 2), y: Math.round(center.y - built.h / 2), w: built.w, h: built.h });
  const dx = Math.round(spot.x), dy = Math.round(spot.y);
  const placed = buildEr(model, { origin: { x: dx, y: dy }, makeId: (len = 12) => nanoid(len), zFront: topZ('note'), existing: s.items });
  commit(placed.items.map((item) => ({ op: 'put', item }) as Op));
  const tables = [...placed.tables.values()].map((t) => t.id);
  useBoard.setState({ selection: tables, tool: 'select', editingId: null });
  flyTo(tables);
  const counts = {
    tables: i18n.t('items:er.tableCount', { count: tables.length }),
    relations: i18n.t('items:er.relationCount', { count: placed.lines.length }),
  };
  const hint = model.issues[0];
  toast(
    hint ? i18n.t('items:er.importedWithHint', { ...counts, hint: issueText(hint) }) : i18n.t('items:er.imported', counts),
    hint ? 'info' : 'ok',
    6000,
  );
  void built;
  return true;
}

/** Sieht ein eingefügter Text nach SQL-Tabellen aus? */
export const looksLikeSql = (text: string) => /\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\b/i.test(text);
