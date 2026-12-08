// ER-Modelle: Tabellen (Entitäten) mit Feldern und Beziehungen mit Kardinalität – für App, Server und Export gleich.
// Eine Tabelle ist ein Element vom Typ „entity“; eine Beziehung ist ein Pfeil mit `cardA`/`cardB` an den Enden.
import type { Item } from './types.ts';
import type { Pt } from './route.ts';

export interface ErField {
  id: string;
  name: string;
  /** Datentyp wie in SQL, z. B. INT, VARCHAR(100) */
  type: string;
  /** Primärschlüssel */
  pk?: boolean;
  /** Fremdschlüssel */
  fk?: boolean;
  /** NOT NULL */
  nn?: boolean;
  /** UNIQUE */
  uq?: boolean;
  /** Ziel eines Fremdschlüssels als „tabelle.feld“ (nur zur Anzeige und für SQL) */
  ref?: string;
}

/** Kopfzeile mit dem Tabellennamen, je Feld eine Zeile, unten etwas Luft. */
export const ER_HEAD = 38;
export const ER_ROW = 26;
export const ER_FOOT = 8;

export const entityFields = (it: Item): ErField[] =>
  Array.isArray(it.data.fields) ? it.data.fields.filter((f: any) => f && typeof f.id === 'string') : [];

export const entityHeight = (n: number) => ER_HEAD + Math.max(1, n) * ER_ROW + ER_FOOT;

/** Breite, in die Name und Felder passen. */
export function entityWidth(name: string, fields: Pick<ErField, 'name' | 'type'>[]): number {
  const longest = Math.max(name.length * 1.2 + 4, ...fields.map((f) => f.name.length + f.type.length + 4));
  return Math.max(200, Math.min(480, Math.round(longest * 7.4 + 60)));
}

/** Mitte der Zeile eines Feldes in Board-Koordinaten – dort setzt eine Beziehung an. */
export function fieldRowY(it: Item, fieldId: string | null | undefined): number | null {
  if (it.type !== 'entity' || !fieldId) return null;
  const i = entityFields(it).findIndex((f) => f.id === fieldId);
  return i < 0 ? null : it.y + ER_HEAD + i * ER_ROW + ER_ROW / 2;
}

/** Feld unter der Höhe `y` (null in der Kopfzeile oder außerhalb). */
export function fieldAt(it: Item, y: number): string | null {
  if (it.type !== 'entity') return null;
  const i = Math.floor((y - it.y - ER_HEAD) / ER_ROW);
  const fields = entityFields(it);
  return i >= 0 && i < fields.length ? fields[i].id : null;
}

// ───────── Kardinalität ─────────

/** one = genau eins, zero-one = keins oder eins, one-many = eins oder mehr, zero-many = keins oder mehr, many = viele */
export const CARDS = ['one', 'zero-one', 'one-many', 'zero-many', 'many'] as const;
export type Card = (typeof CARDS)[number];
/**
 * Schlüssel der Beschriftung je Kardinalität (Namensraum `items`, z. B. „genau 1“) – übersetzt wird erst beim Anzeigen:
 * App `t(CARD_KEY[c])` bzw. `i18n.t(CARD_KEY[c])`, Server `tr(lang, CARD_KEY[c])`.
 */
export const CARD_KEY = {
  one: 'items:card.one', 'zero-one': 'items:card.zeroOne', 'one-many': 'items:card.oneMany', 'zero-many': 'items:card.zeroMany', many: 'items:card.many',
} as const satisfies Record<Card, string>;
export const NOTATIONS = ['crow', 'chen', 'minmax'] as const;
export type Notation = (typeof NOTATIONS)[number];

export const isCard = (v: unknown): v is Card => typeof v === 'string' && (CARDS as readonly string[]).includes(v);
export const isMany = (c: Card) => c === 'many' || c === 'one-many' || c === 'zero-many';
export const isRelation = (line: Item) => line.type === 'line' && (isCard(line.data.cardA) || isCard(line.data.cardB));
export const notationOf = (line: Item): Notation => ((NOTATIONS as readonly string[]).includes(line.data.notation) ? line.data.notation : 'crow');

/** Kurzform wie „1:n“ für eine Beziehung. */
export function ratioOf(a: Card, b: Card): string {
  const ma = isMany(a), mb = isMany(b);
  return ma && mb ? 'n:m' : ma ? 'n:1' : mb ? '1:n' : '1:1';
}

/** Beschriftung an einem Ende (Chen: 1, n, m; Min-Max: (0,1), (1,n) …). */
export function cardText(card: Card, notation: Notation, bothMany: boolean, isB: boolean): string {
  if (notation === 'chen') return isMany(card) ? (bothMany && isB ? 'm' : 'n') : '1';
  return { one: '(1,1)', 'zero-one': '(0,1)', 'one-many': '(1,n)', 'zero-many': '(0,n)', many: '(0,n)' }[card];
}

export interface Mark {
  /** Linienzug als SVG-Pfad */
  d?: string;
  circle?: { cx: number; cy: number; r: number };
  text?: { x: number; y: number; s: string };
}

/**
 * Zeichen an den Enden einer Beziehung, in denselben Koordinaten wie die Punkte der Linie: Krähenfüße, Striche und
 * Kreise – oder bei Chen und Min-Max die Beschriftung neben dem Ende.
 */
export function relationMarks(pts: Pt[], cardA: Card | null, cardB: Card | null, notation: Notation): Mark[] {
  if (pts.length < 2) return [];
  const out: Mark[] = [];
  const both = !!cardA && !!cardB && isMany(cardA) && isMany(cardB);
  const end = (card: Card | null, e: Pt, next: Pt, isB: boolean) => {
    if (!card) return;
    const len = Math.hypot(next.x - e.x, next.y - e.y) || 1;
    const u = { x: (next.x - e.x) / len, y: (next.y - e.y) / len };
    const n = { x: -u.y, y: u.x };
    const at = (d: number, side = 0) => ({ x: e.x + u.x * d + n.x * side, y: e.y + u.y * d + n.y * side });
    const seg = (p: Pt, q: Pt) => `M${p.x},${p.y} L${q.x},${q.y}`;
    if (notation !== 'crow') {
      // Text neben dem Ende: bei waagrechten Linien darüber, bei senkrechten rechts daneben
      const side = Math.abs(u.x) > Math.abs(u.y) ? (n.y < 0 ? 1 : -1) * 12 : (n.x > 0 ? 1 : -1) * 14;
      const p = at(notation === 'chen' ? 14 : 24, side);
      out.push({ text: { x: p.x, y: p.y, s: cardText(card, notation, both, isB) } });
      return;
    }
    // Die Zehen des Krähenfußes reichen bis an den Rand der Tabelle (die Linie endet 7 px davor)
    const base = -6;
    const bar = (d: number) => out.push({ d: seg(at(d, -8), at(d, 8)) });
    const circle = (d: number) => out.push({ circle: { ...at(d), r: 5, cx: at(d).x, cy: at(d).y } });
    const crow = () => out.push({ d: `${seg(at(14), at(base, -9))} ${seg(at(14), at(base))} ${seg(at(14), at(base, 9))}` });
    switch (card) {
      case 'one': bar(8); bar(14); break;
      case 'zero-one': bar(8); circle(20); break;
      case 'one-many': crow(); bar(20); break;
      case 'zero-many': crow(); circle(24); break;
      case 'many': crow(); break;
    }
  };
  end(cardA, pts[0], pts[1], false);
  end(cardB, pts[pts.length - 1], pts[pts.length - 2], true);
  return out;
}

// ───────── SQL ─────────

export interface ErColumn { name: string; type: string; pk?: boolean; nn?: boolean; uq?: boolean; ref?: { table: string; column: string } }
export interface ErTable { name: string; columns: ErColumn[]; color?: string }
export interface ErRelation { from: string; to: string; fromColumn?: string; toColumn?: string; cardA: Card; cardB: Card; label?: string }
export interface ErModel { tables: ErTable[]; relations: ErRelation[] }

/**
 * Hinweis beim Lesen von SQL – als Code mit Werten, ohne Sprache. Den Text liefert der Schlüssel `erIssueKey(issue)`
 * (Namensraum `items`, Werte aus `params`): App `i18n.t(erIssueKey(i), i.params)`, Server `tr(lang, erIssueKey(i), i.params)`.
 */
export type ErIssue =
  | { code: 'duplicateTable'; params: { table: string } }
  | { code: 'unknownRef'; params: { column: string; target: string } }
  | { code: 'noCreateTable'; params: Record<string, never> };
export type ErIssueCode = ErIssue['code'];
export const erIssueKey = (issue: ErIssue) => `items:sqlIssue.${issue.code}` as const;
/** Kurzform eines Hinweises ohne Sprache (Code und Werte) – für Logs und KIs, nicht für die Oberfläche. */
export const erIssueCodeText = (issue: ErIssue): string =>
  issue.code === 'duplicateTable' ? `duplicateTable: ${issue.params.table}`
    : issue.code === 'unknownRef' ? `unknownRef: ${issue.params.column} → ${issue.params.target}`
      : issue.code;

const unquote = (s: string) => s.trim().replace(/^[`"[]|[`"\]]$/g, '');
const KEYWORDS = /^(NOT|NULL|PRIMARY|UNIQUE|REFERENCES|DEFAULT|AUTO_INCREMENT|AUTOINCREMENT|IDENTITY|CHECK|GENERATED|COLLATE|CONSTRAINT|COMMENT|ON|CHARACTER|CHARSET)$/i;

/** Teilt an Kommas der obersten Ebene (nicht in Klammern oder Anführungszeichen). */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = '', cur = '';
  for (const ch of s) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Ein Name, roh oder in Backticks, Anführungszeichen oder eckigen Klammern – auch mit Schema davor. */
/** Ein Name, roh oder in Backticks, Anführungszeichen oder eckigen Klammern – auch mit Schema davor („public.kunde“). */
const NAME = '(?:`[^`]+`|"[^"]+"|\\[[^\\]]+\\]|[\\w$]+)';
const IDENT = `(?:${NAME}\\.)?${NAME}`;
/** Letzter Teil eines Namens mit Schema, ohne Anführungszeichen. */
const lastPart = (s: string) => unquote(s.trim().match(new RegExp(`${NAME}$`))?.[0] ?? s);

const cols = (s: string) => s.split(',').map(unquote).filter(Boolean);

/**
 * Liest CREATE-TABLE-Anweisungen (MySQL, PostgreSQL, SQLite, SQL Server in den üblichen Formen) samt PRIMARY KEY,
 * FOREIGN KEY … REFERENCES, UNIQUE und NOT NULL – auch ALTER TABLE … ADD FOREIGN KEY. Was es nicht versteht, überspringt es.
 * Probleme stehen in `issues` (Code + Werte, Text über `erIssueKey`); `errors` enthält dieselben als Kurzform ohne Sprache.
 */
export function parseSql(input: string): ErModel & { issues: ErIssue[]; errors: string[] } {
  const sql = input.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const tables: ErTable[] = [];
  const issues: ErIssue[] = [];
  const byName = new Map<string, ErTable>();
  const create = new RegExp(String.raw`CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${IDENT})\s*\(`, 'gi');
  let m: RegExpExecArray | null;
  const fkLater: { table: string; columns: string[]; refTable: string; refColumns: string[] }[] = [];
  while ((m = create.exec(sql))) {
    // Körper bis zur passenden schließenden Klammer
    let depth = 1, i = create.lastIndex;
    for (; i < sql.length && depth > 0; i++) {
      if (sql[i] === '(') depth++;
      else if (sql[i] === ')') depth--;
    }
    const body = sql.slice(create.lastIndex, i - 1);
    create.lastIndex = i;
    const name = lastPart(m[1]);
    const table: ErTable = { name, columns: [] };
    for (let part of splitTop(body)) {
      part = part.replace(/^CONSTRAINT\s+\S+\s+/i, '');
      let k: RegExpMatchArray | null;
      if ((k = part.match(/^PRIMARY\s+KEY\s*(?:\w+\s*)?\(([^)]*)\)/i))) {
        for (const c of cols(k[1])) { const col = table.columns.find((x) => x.name === c); if (col) { col.pk = true; col.nn = true; } }
      } else if ((k = part.match(new RegExp(String.raw`^FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(${IDENT})\s*\(([^)]*)\)`, 'i')))) {
        fkLater.push({ table: name, columns: cols(k[1]), refTable: lastPart(k[2]), refColumns: cols(k[3]) });
      } else if ((k = part.match(/^UNIQUE\s*(?:KEY|INDEX)?\s*(?:[`"\w]+\s*)?\(([^)]*)\)/i))) {
        const list = cols(k[1]);
        if (list.length === 1) { const col = table.columns.find((x) => x.name === list[0]); if (col) col.uq = true; }
      } else if (/^(KEY|INDEX|CHECK|FULLTEXT|SPATIAL|EXCLUDE)\b/i.test(part)) {
        continue;
      } else {
        // Spalte: Name, Typ (bis zum ersten Schlüsselwort), Zusätze
        const nm = part.match(/^([`"[][^`"\]]+[`"\]]|\S+)\s*(.*)$/s);
        if (!nm) continue;
        const colName = unquote(nm[1]);
        const rest = nm[2];
        const tokens = rest.split(/\s+/);
        const typeParts: string[] = [];
        let depthT = 0;
        for (const t of tokens) {
          if (depthT === 0 && KEYWORDS.test(t)) break;
          typeParts.push(t);
          depthT += (t.match(/\(/g)?.length ?? 0) - (t.match(/\)/g)?.length ?? 0);
        }
        const col: ErColumn = { name: colName, type: typeParts.join(' ').replace(/\s+\(/g, '(').toUpperCase() || 'TEXT' };
        if (/\bPRIMARY\s+KEY\b/i.test(rest)) { col.pk = true; col.nn = true; }
        if (/\bNOT\s+NULL\b/i.test(rest)) col.nn = true;
        if (/\bUNIQUE\b/i.test(rest)) col.uq = true;
        const ref = rest.match(new RegExp(String.raw`\bREFERENCES\s+(${IDENT})\s*(?:\(([^)]*)\))?`, 'i'));
        if (ref) col.ref = { table: lastPart(ref[1]), column: ref[2] ? cols(ref[2])[0] : '' };
        table.columns.push(col);
      }
    }
    if (byName.has(name.toLowerCase())) issues.push({ code: 'duplicateTable', params: { table: name } });
    else {
      tables.push(table);
      byName.set(name.toLowerCase(), table);
    }
  }
  const alter = new RegExp(String.raw`ALTER\s+TABLE\s+(?:ONLY\s+)?(${IDENT})\s+ADD\s+(?:CONSTRAINT\s+\S+\s+)?FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(${IDENT})\s*\(([^)]*)\)`, 'gi');
  while ((m = alter.exec(sql))) fkLater.push({ table: lastPart(m[1]), columns: cols(m[2]), refTable: lastPart(m[3]), refColumns: cols(m[4]) });
  for (const fk of fkLater) {
    const t = byName.get(fk.table.toLowerCase());
    if (!t) continue;
    fk.columns.forEach((c, i) => {
      const col = t.columns.find((x) => x.name === c);
      if (col) col.ref = { table: fk.refTable, column: fk.refColumns[i] ?? fk.refColumns[0] ?? '' };
    });
  }
  // Beziehungen aus den Fremdschlüsseln: die referenzierte Tabelle ist die „eine“ Seite
  const relations: ErRelation[] = [];
  for (const t of tables) {
    for (const c of t.columns) {
      if (!c.ref) continue;
      const target = byName.get(c.ref.table.toLowerCase());
      if (!target) {
        issues.push({ code: 'unknownRef', params: { column: `${t.name}.${c.name}`, target: c.ref.table } });
        continue;
      }
      const toColumn = c.ref.column || target.columns.find((x) => x.pk)?.name || '';
      c.ref = { table: target.name, column: toColumn };
      relations.push({ from: target.name, fromColumn: toColumn || undefined, to: t.name, toColumn: c.name, cardA: c.nn ? 'one' : 'zero-one', cardB: c.uq || c.pk && t.columns.filter((x) => x.pk).length === 1 ? 'zero-one' : 'zero-many' });
    }
  }
  if (!tables.length) issues.push({ code: 'noCreateTable', params: {} });
  return { tables, relations, issues, errors: issues.map(erIssueCodeText) };
}

const sqlName = (s: string) => (/^[A-Za-z_][\w$]*$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`);

/** Was toSql in die Sprache der Oberfläche bringt – die App übergibt übersetzte Texte (Schlüssel `items:er.*`, `items:sql.*`). */
export interface SqlTexts {
  /** Name für Tabellen ohne Namen */
  table?: string;
  /** Name für Felder ohne Namen */
  field?: string;
  /** Kommentar (ohne „-- “) zu einer n:m-Beziehung ohne Zwischentabelle */
  manyToMany?: (a: string, b: string) => string;
}

/**
 * CREATE-TABLE-Anweisungen für Tabellen auf dem Board. Fremdschlüssel kommen aus den Feldern (`ref`) und aus
 * Beziehungen, die an einem Fremdschlüssel-Feld andocken. n:m-Beziehungen ohne Zwischentabelle stehen als Hinweis darunter.
 */
export function toSql(items: Record<string, Item>, ids?: string[], texts: SqlTexts = {}): string {
  const entities = (ids ? ids.map((id) => items[id]) : Object.values(items)).filter((it): it is Item => !!it && it.type === 'entity')
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const inSet = new Set(entities.map((e) => e.id));
  const tableName = texts.table || 'table';
  const fieldName = texts.field || 'field';
  const manyToMany = texts.manyToMany ?? ((a: string, b: string) => `n:m ${a} – ${b}`);
  const nameOf = (it: Item) => String(it.data.name || tableName).trim() || tableName;
  const refs = new Map<string, string>(); // entityId:fieldId → "table(field)"
  const notes: string[] = [];
  for (const id in items) {
    const l = items[id];
    if (!isRelation(l) || !inSet.has(l.data.from) || !inSet.has(l.data.to)) continue;
    const A = items[l.data.from], B = items[l.data.to];
    const fa = entityFields(A).find((f) => f.id === l.data.fromField);
    const fb = entityFields(B).find((f) => f.id === l.data.toField);
    const cardA: Card = isCard(l.data.cardA) ? l.data.cardA : 'one';
    const cardB: Card = isCard(l.data.cardB) ? l.data.cardB : 'many';
    if (isMany(cardA) && isMany(cardB)) {
      notes.push(`-- ${manyToMany(nameOf(A), nameOf(B))}`);
      continue;
    }
    if (fa && fb) {
      if (fb.fk && !fa.fk) refs.set(`${B.id}:${fb.id}`, `${sqlName(nameOf(A))}(${sqlName(fa.name)})`);
      else if (fa.fk && !fb.fk) refs.set(`${A.id}:${fa.id}`, `${sqlName(nameOf(B))}(${sqlName(fb.name)})`);
    }
  }
  // Reihenfolge: Tabellen, auf die verwiesen wird, zuerst – sonst lehnen Datenbanken die Fremdschlüssel ab
  const dependsOn = new Map<string, Set<string>>(entities.map((e) => [e.id, new Set<string>()]));
  const byName = new Map(entities.map((e) => [nameOf(e).toLowerCase(), e.id]));
  for (const e of entities) {
    for (const f of entityFields(e)) {
      const target = refs.get(`${e.id}:${f.id}`)?.split('(')[0].replace(/"/g, '') ?? (f.fk && f.ref ? f.ref.split('.')[0] : null);
      const dep = target ? byName.get(target.toLowerCase()) : undefined;
      if (dep && dep !== e.id) dependsOn.get(e.id)!.add(dep);
    }
  }
  const ordered: Item[] = [];
  const done = new Set<string>();
  while (ordered.length < entities.length) {
    const next = entities.find((e) => !done.has(e.id) && [...dependsOn.get(e.id)!].every((d) => done.has(d)))
      ?? entities.find((e) => !done.has(e.id))!; // Kreis: in Lage-Reihenfolge weiter
    ordered.push(next);
    done.add(next.id);
  }
  const blocks = ordered.map((e) => {
    const fields = entityFields(e);
    const lines: string[] = fields.map((f) => {
      const parts = [`  ${sqlName(f.name || fieldName)} ${(f.type || 'TEXT').trim()}`];
      if ((f.nn || f.pk) && !(fields.filter((x) => x.pk).length === 1 && f.pk)) parts.push('NOT NULL');
      if (f.pk && fields.filter((x) => x.pk).length === 1) parts.push('PRIMARY KEY');
      if (f.uq && !f.pk) parts.push('UNIQUE');
      return parts.join(' ');
    });
    const pks = fields.filter((f) => f.pk);
    if (pks.length > 1) lines.push(`  PRIMARY KEY (${pks.map((f) => sqlName(f.name)).join(', ')})`);
    for (const f of fields) {
      const target = refs.get(`${e.id}:${f.id}`) ?? (f.fk && f.ref && /^[^.]+\.[^.]+$/.test(f.ref) ? `${sqlName(f.ref.split('.')[0])}(${sqlName(f.ref.split('.')[1])})` : null);
      if (target) lines.push(`  FOREIGN KEY (${sqlName(f.name)}) REFERENCES ${target}`);
    }
    return `CREATE TABLE ${sqlName(nameOf(e))} (\n${lines.join(',\n')}\n);`;
  });
  return [...blocks, ...notes].join('\n\n') + '\n';
}
