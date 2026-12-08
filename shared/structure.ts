// Struktur eines Teams: der gemeinsame Wortschatz für Menschen und KIs.
// Element-Arten mit Feldern, Verbindungs-Arten und Status. Jedes Team hat genau eine Struktur; ohne eigene gilt
// die Vorlage „Software“. Elemente tragen ihre Art in data.role, Felder in data.props, den Status in data.state;
// Linien ihre Verbindungs-Art in data.rel. Reine Daten ohne Datenbank und Browser – Server und App prüfen gleich.
//
// Sprache: Die Vorlagen enthalten hier nur IDs, Symbole, Farben und Feld-Typen. Namen und Beschreibungen stehen in
// locales/<lang>/structure.json und werden erst beim Bauen einer Vorlage in der gewünschten Sprache eingesetzt
// (presetCopy(id, lang)). Woher die Texte kommen, legt setStructureTexts() fest (Server und App melden dort ihre
// Übersetzung an); ohne Anmeldung gelten die englischen Texte. Kennungen (Art-IDs wie 'decision', Feld-IDs und die
// gespeicherten Auswahl-Werte wie 'entschieden') bleiben in jeder Sprache gleich.
import { DEFAULT_LANG, LANG_CODES } from './i18n-config.ts';
import enTexts from '../locales/en/structure.json' with { type: 'json' };

export const HUES = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'] as const;
export type Hue = (typeof HUES)[number];

/** Symbole, die eine Element-Art haben kann (die App zeigt dazu ein passendes Icon). */
export const KIND_ICONS = [
  'app', 'module', 'api', 'database', 'flow', 'decision', 'goal', 'term', 'hint', 'mechanic', 'level', 'character',
  'asset', 'quest', 'package', 'risk', 'people', 'idea', 'doc', 'bug', 'service', 'screen', 'event', 'star',
] as const;
export type KindIcon = (typeof KIND_ICONS)[number];

/** Feld-Typen. Ihre Namen stehen in locales/<lang>/structure.json unter fieldTypes.<typ>. */
export const FIELD_TYPES = ['text', 'longtext', 'select', 'person', 'date', 'link', 'code'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const KIND_SHAPES = ['rect', 'ellipse', 'diamond', 'note'] as const;
export type KindShape = (typeof KIND_SHAPES)[number];

export interface StructField {
  id: string;
  name: string;
  type: FieldType;
  /** Auswahl-Möglichkeiten (nur bei type select) */
  options?: string[];
  required?: boolean;
}
export interface StructKind {
  id: string;
  name: string;
  icon: KindIcon;
  color: Hue;
  shape: KindShape;
  description: string;
  fields: StructField[];
}
export interface StructRelation { id: string; name: string; description: string; dashed?: boolean }
export interface StructStatus { id: string; name: string; color: Hue }

/** Vorlagen. Ihre Namen und Kurzbeschreibungen stehen in locales/<lang>/structure.json unter presets.<id>. */
export const PRESET_IDS = ['software', 'game', 'project'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export interface Structure {
  /** Vorlage, aus der die Struktur stammt ('custom', sobald sie verändert wurde) */
  preset: PresetId | 'custom';
  kinds: StructKind[];
  relations: StructRelation[];
  statuses: StructStatus[];
  /** Nach wie vielen Tagen ein Prüfvermerk als „lange nicht geprüft“ gilt (0 = nie; fehlt = REVIEW_DAYS_DEFAULT) */
  reviewDays?: number;
}

// ───────── Texte ─────────

type Params = Record<string, unknown>;
/**
 * Liefert einen Text aus dem Namensraum „structure“ in einer Sprache: (lang, key, params) → Text.
 * `key` ohne Namensraum, z. B. 'kinds.decision.name' oder 'errors.kindNeedsName'; Mehrzahl über params.count.
 */
export type StructureTexts = (lang: string, key: string, params?: Params) => string;

let source: StructureTexts | null = null;

/**
 * Meldet die Übersetzung an, aus der Vorlagen, Fehlermeldungen und die Namen in allen Sprachen kommen.
 *   Server: setStructureTexts((lang, key, p) => tr(lang, `structure:${key}`, p))
 *   App:    setStructureTexts((lang, key, p) => i18n.t(`structure:${key}`, { ...p, lng: lang }))
 * Ohne Anmeldung gelten die englischen Texte aus locales/en/structure.json.
 */
export function setStructureTexts(fn: StructureTexts | null): void {
  source = fn;
  aliasCache = null;
}

const lookup = (key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), enTexts);

/** Englischer Text ohne i18next (Rückfall, solange keine Übersetzung angemeldet ist). */
function englishText(key: string, params?: Params): string {
  let k = key;
  if (typeof params?.count === 'number') {
    const form = `${key}_${new Intl.PluralRules('en').select(params.count)}`;
    k = typeof lookup(form) === 'string' ? form : `${key}_other`;
  }
  const raw = lookup(k);
  if (typeof raw !== 'string') return key;
  return raw.replace(/\{\{\s*([^},\s]+)[^}]*\}\}/g, (_, name: string) => (params?.[name] === undefined ? '' : String(params[name])));
}

/** Text aus dem Namensraum „structure“ in der Sprache `lang`. */
const say = (lang: string, key: string, params?: Params): string => (source ? source(lang, key, params) : englishText(key, params));

// ───────── Prüfvermerk ─────────

export const REVIEW_DAYS_DEFAULT = 90;
export const REVIEW_DAYS_CHOICES = [30, 60, 90, 180, 365, 0] as const;
const DAY_MS = 86_400_000;

/** Nach wie vielen Tagen ein Prüfvermerk veraltet (0 = nie). */
export const reviewDaysOf = (s?: Structure | null): number =>
  typeof s?.reviewDays === 'number' ? s.reviewDays : REVIEW_DAYS_DEFAULT;

/** Ist ein Prüfvermerk vom Zeitpunkt `verifiedAt` (ms) älter, als das Team erlaubt? */
export function reviewOverdue(verifiedAt: unknown, s?: Structure | null, now = Date.now()): boolean {
  const days = reviewDaysOf(s);
  return days > 0 && typeof verifiedAt === 'number' && verifiedAt > 0 && now - verifiedAt > days * DAY_MS;
}

// ───────── Vorlagen ─────────
// Nur Kennungen und Aussehen. Texte: kinds.<art>.name / .description / .fields.<feld>, relations.<id>.name /
// .description, statuses.<id> – einige Arten heißen je Vorlage anders (nameKey), einige Verbindungen erklären sich
// je Vorlage anders (descKey). Auswahl-Werte sind gespeicherte Daten und werden nicht übersetzt (Anzeige: options.*).

type KindTexts = typeof enTexts.kinds;
type KindId = keyof KindTexts;
type RelationId = keyof typeof enTexts.relations;
type StatusId = keyof typeof enTexts.statuses;

interface FieldDef { id: string; type: FieldType; options?: string[]; required?: boolean }
interface KindDef { id: KindId; nameKey?: 'name' | 'nameGame' | 'nameProject'; icon: KindIcon; color: Hue; shape: KindShape; fields: FieldDef[] }
interface RelationDef { id: RelationId; descKey?: 'description' | 'descriptionGame' | 'descriptionProject'; dashed?: boolean }
interface StatusDef { id: StatusId; color: Hue }
interface PresetDef { kinds: KindDef[]; relations: RelationDef[]; statuses: StatusDef[] }

const f = (id: string, type: FieldType, extra: Pick<FieldDef, 'options' | 'required'> = {}): FieldDef => ({ id, type, ...extra });
const k = (id: KindId, icon: KindIcon, color: Hue, shape: KindShape, fields: FieldDef[], nameKey?: KindDef['nameKey']): KindDef =>
  ({ id, icon, color, shape, fields, ...(nameKey ? { nameKey } : {}) });

const DECISION = k('decision', 'decision', 'red', 'note', [
  f('state', 'select', { options: ['offen', 'entschieden', 'verworfen'], required: true }),
  f('reason', 'longtext'),
  f('date', 'date'),
]);
const GOAL = (nameKey?: KindDef['nameKey']) => k('goal', 'goal', 'yellow', 'rect', [
  f('priority', 'select', { options: ['hoch', 'mittel', 'niedrig'] }),
  f('milestone', 'text'),
], nameKey);
const TERM = k('term', 'term', 'gray', 'note', [
  f('meaning', 'longtext', { required: true }),
]);
const HINT = k('hint', 'hint', 'pink', 'note', [
  f('weight', 'select', { options: ['Info', 'Wichtig', 'Kritisch'] }),
]);
const RELATIONS: RelationDef[] = [
  { id: 'calls' }, { id: 'reads' }, { id: 'depends' }, { id: 'part' }, { id: 'triggers' }, { id: 'replaces', dashed: true },
];
const STATUSES: StatusDef[] = [
  { id: 'planned', color: 'gray' }, { id: 'wip', color: 'blue' }, { id: 'done', color: 'green' }, { id: 'stale', color: 'red' },
];

const PRESET_DEFS: Record<PresetId, PresetDef> = {
  software: {
    kinds: [
      k('app', 'app', 'blue', 'rect', [f('purpose', 'longtext'), f('tech', 'text'), f('repo', 'link')]),
      k('module', 'module', 'teal', 'rect', [f('purpose', 'longtext'), f('code', 'code'), f('owner', 'person')]),
      k('api', 'api', 'purple', 'diamond', [
        f('kind', 'select', { options: ['REST', 'Event', 'Funktion', 'Datei', 'Sonstiges'] }), f('path', 'text'), f('code', 'code'),
      ]),
      k('store', 'database', 'orange', 'rect', [
        f('kind', 'select', { options: ['Datenbank', 'Tabelle', 'Datei-Ablage', 'Cache', 'Sonstiges'] }), f('where', 'text'),
      ]),
      k('flow', 'flow', 'green', 'ellipse', [f('trigger', 'text'), f('steps', 'longtext')]),
      DECISION, GOAL(), TERM, HINT,
    ],
    relations: RELATIONS,
    statuses: STATUSES,
  },
  game: {
    kinds: [
      k('mechanic', 'mechanic', 'purple', 'rect', [f('rules', 'longtext'), f('code', 'code'), f('owner', 'person')]),
      k('level', 'level', 'green', 'rect', [f('mood', 'text'), f('goal', 'longtext')]),
      k('character', 'character', 'orange', 'ellipse', [
        f('role', 'select', { options: ['Spielfigur', 'Gegner', 'NPC', 'Boss'] }), f('traits', 'longtext'),
      ]),
      k('asset', 'asset', 'blue', 'rect', [
        f('kind', 'select', { options: ['Grafik', '3D-Modell', 'Animation', 'Sound', 'Musik', 'Sonstiges'] }), f('file', 'link'), f('owner', 'person'),
      ]),
      k('quest', 'quest', 'yellow', 'rect', [f('story', 'longtext'), f('reward', 'text')]),
      DECISION, GOAL('nameGame'), TERM, HINT,
    ],
    relations: [{ id: 'uses' }, { id: 'leads' }, { id: 'part' }, { id: 'depends' }, { id: 'triggers', descKey: 'descriptionGame' }],
    statuses: [
      { id: 'idea', color: 'gray' }, { id: 'proto', color: 'yellow' }, { id: 'wip', color: 'blue' }, { id: 'done', color: 'green' }, { id: 'cut', color: 'red' },
    ],
  },
  project: {
    kinds: [
      GOAL('nameProject'),
      k('package', 'package', 'blue', 'rect', [f('result', 'longtext'), f('owner', 'person'), f('due', 'date')]),
      k('risk', 'risk', 'red', 'diamond', [
        f('chance', 'select', { options: ['gering', 'mittel', 'hoch'] }), f('impact', 'select', { options: ['gering', 'mittel', 'hoch'] }), f('measure', 'longtext'),
      ]),
      DECISION,
      k('people', 'people', 'teal', 'ellipse', [f('interest', 'longtext'), f('contact', 'text')]),
      TERM, HINT,
    ],
    relations: [{ id: 'depends', descKey: 'descriptionProject' }, { id: 'part' }, { id: 'threatens' }, { id: 'owns' }],
    statuses: STATUSES,
  },
};

export const DEFAULT_PRESET: PresetId = 'software';

/**
 * Eine Vorlage als frische Struktur, Namen und Beschreibungen in der Sprache `lang` (Standard: Englisch).
 * Die Reihenfolge der Eigenschaften entspricht checkStructure(), damit unveränderte Vorlagen gleich bleiben.
 */
export function presetCopy(id: PresetId, lang: string = DEFAULT_LANG): Structure {
  const def = PRESET_DEFS[id];
  return {
    preset: id,
    kinds: def.kinds.map((kd) => ({
      id: kd.id,
      name: say(lang, `kinds.${kd.id}.${kd.nameKey ?? 'name'}`),
      icon: kd.icon,
      color: kd.color,
      shape: kd.shape,
      description: say(lang, `kinds.${kd.id}.description`),
      fields: kd.fields.map((fd) => ({
        id: fd.id,
        name: say(lang, `kinds.${kd.id}.fields.${fd.id}`),
        type: fd.type,
        ...(fd.options ? { options: [...fd.options] } : {}),
        ...(fd.required ? { required: true } : {}),
      })),
    })),
    relations: def.relations.map((rd) => ({
      id: rd.id,
      name: say(lang, `relations.${rd.id}.name`),
      description: say(lang, `relations.${rd.id}.${rd.descKey ?? 'description'}`),
      ...(rd.dashed ? { dashed: true } : {}),
    })),
    statuses: def.statuses.map((sd) => ({ id: sd.id, name: say(lang, `statuses.${sd.id}`), color: sd.color })),
  };
}

/**
 * @deprecated Englische Vorlagen (bei jedem Zugriff neu gebaut). Für eine Sprache presetCopy(id, lang),
 * zum Vergleichen isPresetUnchanged().
 */
export const PRESETS: Readonly<Record<PresetId, Structure>> = Object.defineProperties(
  {} as Record<PresetId, Structure>,
  Object.fromEntries(PRESET_IDS.map((id) => [id, { get: () => presetCopy(id), enumerable: true }])),
);

/** Die Sprachen, in denen es Texte gibt: alle, sobald eine Übersetzung angemeldet ist, sonst nur Englisch. */
const textLangs = (): readonly string[] => (source ? LANG_CODES : [DEFAULT_LANG]);

const vocabulary = (s: Structure) => JSON.stringify({ k: s.kinds, r: s.relations, s: s.statuses });

/** Entspricht die Struktur unverändert ihrer Vorlage – in irgendeiner Sprache? ('custom' → false) */
export function isPresetUnchanged(s: Structure): boolean {
  if (!(PRESET_IDS as readonly string[]).includes(s.preset)) return false;
  const mine = vocabulary(s);
  return textLangs().some((lang) => vocabulary(presetCopy(s.preset as PresetId, lang)) === mine);
}

/**
 * Eine gespeicherte Struktur für die Anzeige in `lang`: Ist sie eine unveränderte Vorlage, kommt die Vorlage in dieser
 * Sprache zurück (die Frist für den Prüfvermerk bleibt), sonst die Struktur, wie sie ist (eigene Namen des Teams).
 */
export function localizedStructure(s: Structure, lang: string = DEFAULT_LANG): Structure {
  if (s.preset === 'custom' || !isPresetUnchanged(s)) return s;
  return { ...presetCopy(s.preset, lang), ...(s.reviewDays !== undefined ? { reviewDays: s.reviewDays } : {}) };
}

// ───────── Auswahl-Werte der Vorlagen ─────────
// Die Werte selbst (z. B. 'entschieden') stehen so in den Daten und bleiben unverändert; für die Anzeige gibt es
// unter options.* einen Text je Sprache. KIs dürfen auch diese Texte schicken (checkProps erkennt sie).

const OPTION_KEYS = {
  offen: 'open', entschieden: 'decided', verworfen: 'rejected',
  hoch: 'high', mittel: 'medium', niedrig: 'low', gering: 'slight',
  Info: 'info', Wichtig: 'important', Kritisch: 'critical',
  REST: 'rest', Event: 'event', Funktion: 'function', Datei: 'file', Sonstiges: 'other',
  Datenbank: 'database', Tabelle: 'table', 'Datei-Ablage': 'fileStorage', Cache: 'cache',
  Spielfigur: 'playerCharacter', Gegner: 'enemy', NPC: 'npc', Boss: 'boss',
  Grafik: 'graphics', '3D-Modell': 'model3d', Animation: 'animation', Sound: 'sound', Musik: 'music',
} as const;
export type PresetOptionKey = `options.${(typeof OPTION_KEYS)[keyof typeof OPTION_KEYS]}`;

/**
 * Schlüssel (im Namensraum „structure“) für die Anzeige eines Auswahl-Werts aus den Vorlagen, z. B.
 * 'entschieden' → 'options.decided'. undefined = kein Wert der Vorlagen: so anzeigen, wie er ist.
 *   App: const key = presetOptionKey(value); key ? t(`structure:${key}`) : value
 */
export function presetOptionKey(value: unknown): PresetOptionKey | undefined {
  return typeof value === 'string' && Object.hasOwn(OPTION_KEYS, value) ? `options.${OPTION_KEYS[value as keyof typeof OPTION_KEYS]}` : undefined;
}

// ───────── Prüfen ─────────

export const LIMITS = { kinds: 30, fields: 12, options: 20, relations: 20, statuses: 10, name: 40, description: 300 } as const;
const ID = /^[a-z][a-z0-9_-]{0,30}$/;

/** Aus einem Namen eine ID machen (für neue Arten und Felder in der App). */
export function slugId(name: string, taken: Iterable<string>): string {
  const base = name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'art';
  const used = new Set(taken);
  let id = /^[a-z]/.test(base) ? base : `a-${base}`;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Prüft eine Struktur (aus der App oder einer Datei) und bringt sie in Form. Gibt bei Fehlern einen Satz in `lang` zurück. */
export function checkStructure(raw: any, lang: string = DEFAULT_LANG): { value?: Structure; error?: string } {
  const fail = (key: string, params?: Params) => ({ error: say(lang, `errors.${key}`, params) });
  if (!raw || typeof raw !== 'object') return fail('noStructure');
  const kindsIn = Array.isArray(raw.kinds) ? raw.kinds : [];
  if (kindsIn.length > LIMITS.kinds) return fail('tooManyKinds', { max: LIMITS.kinds });
  const kinds: StructKind[] = [];
  const kindIds = new Set<string>();
  for (const [i, r] of kindsIn.entries()) {
    const name = text(r?.name, LIMITS.name);
    if (!name) return fail('kindNeedsName', { n: i + 1 });
    const id = typeof r.id === 'string' && ID.test(r.id) ? r.id : slugId(name, kindIds);
    if (kindIds.has(id)) return fail('kindTwice', { name, id });
    kindIds.add(id);
    const fieldsIn = Array.isArray(r.fields) ? r.fields : [];
    if (fieldsIn.length > LIMITS.fields) return fail('tooManyFields', { kind: name, max: LIMITS.fields });
    const fields: StructField[] = [];
    const fieldIds = new Set<string>();
    for (const [j, fr] of fieldsIn.entries()) {
      const fname = text(fr?.name, LIMITS.name);
      if (!fname) return fail('fieldNeedsName', { kind: name, n: j + 1 });
      const fid = typeof fr.id === 'string' && ID.test(fr.id) ? fr.id : slugId(fname, fieldIds);
      if (fieldIds.has(fid)) return fail('fieldTwice', { kind: name, field: fname });
      fieldIds.add(fid);
      const type = oneOf(fr.type, FIELD_TYPES, 'text');
      const field: StructField = { id: fid, name: fname, type };
      if (type === 'select') {
        const opts = (Array.isArray(fr.options) ? fr.options : []).map((o: unknown) => text(o, LIMITS.name)).filter(Boolean);
        const unique = [...new Set<string>(opts)].slice(0, LIMITS.options);
        if (!unique.length) return fail('selectNeedsOption', { kind: name, field: fname });
        field.options = unique;
      }
      if (fr.required) field.required = true;
      fields.push(field);
    }
    kinds.push({
      id, name, icon: oneOf(r.icon, KIND_ICONS, 'star'), color: oneOf(r.color, HUES, 'blue'), shape: oneOf(r.shape, KIND_SHAPES, 'rect'),
      description: text(r.description, LIMITS.description), fields,
    });
  }
  const relIn = Array.isArray(raw.relations) ? raw.relations : [];
  if (relIn.length > LIMITS.relations) return fail('tooManyRelations', { max: LIMITS.relations });
  const relations: StructRelation[] = [];
  const relIds = new Set<string>();
  for (const [i, r] of relIn.entries()) {
    const name = text(r?.name, LIMITS.name);
    if (!name) return fail('relationNeedsName', { n: i + 1 });
    const id = typeof r.id === 'string' && ID.test(r.id) ? r.id : slugId(name, relIds);
    if (relIds.has(id)) return fail('relationTwice', { name });
    relIds.add(id);
    relations.push({ id, name, description: text(r.description, LIMITS.description), ...(r.dashed ? { dashed: true } : {}) });
  }
  const stIn = Array.isArray(raw.statuses) ? raw.statuses : [];
  if (stIn.length > LIMITS.statuses) return fail('tooManyStatuses', { max: LIMITS.statuses });
  const statuses: StructStatus[] = [];
  const stIds = new Set<string>();
  for (const [i, r] of stIn.entries()) {
    const name = text(r?.name, LIMITS.name);
    if (!name) return fail('statusNeedsName', { n: i + 1 });
    const id = typeof r.id === 'string' && ID.test(r.id) ? r.id : slugId(name, stIds);
    if (stIds.has(id)) return fail('statusTwice', { name });
    stIds.add(id);
    statuses.push({ id, name, color: oneOf(r.color, HUES, 'gray') });
  }
  const preset = raw.preset === 'custom' || PRESET_IDS.includes(raw.preset) ? raw.preset : 'custom';
  const value: Structure = { preset, kinds, relations, statuses };
  if (raw.reviewDays !== undefined && raw.reviewDays !== null) {
    const d = Number(raw.reviewDays);
    if (!Number.isInteger(d) || d < 0 || d > 3650) return fail('reviewDays');
    value.reviewDays = d;
  }
  return { value };
}

// ───────── Nachschlagen ─────────

/** Für Namensvergleiche: Groß-/Kleinschreibung egal, türkisches İ/ı wie i. */
const norm = (s: string) => s.trim().toLowerCase().replace(/̇/g, '').replace(/ı/g, 'i');

interface Aliases { kinds: Map<string, string>; relations: Map<string, string>; statuses: Map<string, string> }
let aliasCache: Aliases | null = null;

/** Die Namen der Vorlagen-Arten, -Verbindungen und -Status in allen Sprachen → ID ('Karar' → 'decision'). */
function aliases(): Aliases {
  if (aliasCache) return aliasCache;
  const out: Aliases = { kinds: new Map(), relations: new Map(), statuses: new Map() };
  const add = (map: Map<string, string>, name: string, id: string) => {
    const key = norm(name);
    if (key && !map.has(key)) map.set(key, id);
  };
  for (const lang of textLangs()) {
    for (const id of PRESET_IDS) {
      const p = presetCopy(id, lang);
      for (const x of p.kinds) add(out.kinds, x.name, x.id);
      for (const x of p.relations) add(out.relations, x.name, x.id);
      for (const x of p.statuses) add(out.statuses, x.name, x.id);
    }
  }
  return (aliasCache = out);
}

/**
 * Nach ID, nach Name (Groß-/Kleinschreibung egal) und – bei Arten aus den Vorlagen – nach dem Vorlagen-Namen in jeder
 * Sprache: 'Entscheidung', 'Decision' und 'Karar' finden die Art 'decision', auch wenn das Team sie umbenannt hat.
 */
function find<T extends { id: string; name: string }>(list: T[], key: unknown, alias: () => Map<string, string>): T | undefined {
  if (typeof key !== 'string' || !key.trim()) return undefined;
  const n = norm(key);
  const hit = list.find((x) => x.id === key) ?? list.find((x) => norm(x.name) === n);
  if (hit) return hit;
  const id = alias().get(n);
  return id ? list.find((x) => x.id === id) : undefined;
}

/** Element-Art nach ID oder Name (Groß-/Kleinschreibung egal; Vorlagen-Arten auch mit ihrem Namen in jeder Sprache). */
export function findKind(s: Structure, key: unknown): StructKind | undefined {
  return find(s.kinds, key, () => aliases().kinds);
}
export function findRelation(s: Structure, key: unknown): StructRelation | undefined {
  return find(s.relations, key, () => aliases().relations);
}
export function findStatus(s: Structure, key: unknown): StructStatus | undefined {
  return find(s.statuses, key, () => aliases().statuses);
}
export function findField(kind: StructKind, key: string): StructField | undefined {
  return kind.fields.find((x) => x.id === key) ?? kind.fields.find((x) => norm(x.name) === norm(key));
}

/** Felder eines Elements, nach Feld-Namen statt IDs (für Ausgaben an Menschen und KIs). */
export function propsByName(kind: StructKind | undefined, props: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!kind || !props || typeof props !== 'object') return out;
  for (const field of kind.fields) {
    const v = (props as Record<string, unknown>)[field.id];
    if (typeof v === 'string' && v.trim()) out[field.name] = v;
  }
  return out;
}

/** Passt `value` zu einem Auswahl-Wert – genau, ohne Groß-/Kleinschreibung oder als dessen Anzeige-Text in einer Sprache? */
function matchOption(options: string[], value: string): string | undefined {
  const n = norm(value);
  return options.find((o) => norm(o) === n) ?? options.find((o) => {
    const key = presetOptionKey(o);
    return !!key && textLangs().some((lang) => norm(say(lang, key)) === n);
  });
}

/**
 * Prüft Felder für eine Element-Art: Schlüssel dürfen Feld-ID oder Feld-Name sein, Auswahl-Werte müssen passen.
 * `old` sind die bisherigen Werte (bei Änderungen); null oder leerer Text entfernt ein Feld.
 * Gibt die neuen Werte (nach Feld-ID) zurück oder einen Fehler in der Sprache `lang`.
 */
export function checkProps(
  kind: StructKind, input: unknown, old: Record<string, string> = {}, requireAll = true, lang: string = DEFAULT_LANG,
): { value?: Record<string, string>; error?: string } {
  const fail = (key: string, params?: Params) => ({ error: say(lang, `errors.${key}`, params) });
  const quoted = (s: string) => say(lang, 'errors.quoted', { text: s });
  const out: Record<string, string> = { ...old };
  for (const id of Object.keys(out)) if (!kind.fields.some((x) => x.id === id)) delete out[id];
  if (input !== undefined && input !== null) {
    if (typeof input !== 'object' || Array.isArray(input)) return fail('propsNotObject');
    for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
      const field = findField(kind, key);
      if (!field) return fail('noSuchField', { kind: kind.name, field: key, fields: kind.fields.map((x) => x.name).join(', ') || say(lang, 'errors.none') });
      if (raw === null || (typeof raw === 'string' && !raw.trim())) {
        delete out[field.id];
        continue;
      }
      const value = String(raw).trim().slice(0, field.type === 'longtext' ? 4000 : 400);
      if (field.type === 'select' && !field.options!.includes(value)) {
        const hit = matchOption(field.options!, value);
        if (!hit) return fail('noSuchOption', { kind: kind.name, field: field.name, value, options: field.options!.join(', ') });
        out[field.id] = hit;
        continue;
      }
      if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fail('dateFormat', { kind: kind.name, field: field.name });
      if (field.type === 'link' && !/^https?:\/\//i.test(value)) return fail('linkFormat', { kind: kind.name, field: field.name });
      out[field.id] = value;
    }
  }
  if (requireAll) {
    const missing = kind.fields.filter((x) => x.required && !out[x.id]).map((x) => x.name);
    if (missing.length) return fail('requiredMissing', { count: missing.length, kind: kind.name, fields: missing.map(quoted).join(', ') });
  }
  return { value: out };
}

/**
 * Wechselt ein Element die Art, nimmt die neue Art Felder mit gleicher ID oder gleichem Namen mit. Werte, die nirgends
 * hinpassen, gehen nicht verloren: Sie landen als „Feldname: Wert“ in der Beschreibung (`desc`) des Elements.
 */
export function carryProps(oldKind: StructKind | undefined, newKind: StructKind | undefined, props: unknown, desc: unknown): { props: Record<string, string> | null; desc?: string } {
  const src = props && typeof props === 'object' ? (props as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const fl of newKind?.fields ?? []) {
    const key = src[fl.id] !== undefined ? fl.id : oldKind?.fields.find((o) => norm(o.name) === norm(fl.name))?.id;
    if (key && typeof src[key] === 'string' && (src[key] as string).trim()) {
      out[fl.id] = src[key] as string;
      used.add(key);
    }
  }
  const lost = Object.entries(src).filter(([k, v]) => !used.has(k) && typeof v === 'string' && v.trim());
  const result: { props: Record<string, string> | null; desc?: string } = { props: Object.keys(out).length ? out : null };
  if (lost.length) {
    const lines = lost.map(([k, v]) => `${oldKind?.fields.find((o) => o.id === k)?.name ?? k}: ${v}`);
    const before = typeof desc === 'string' ? desc.trim() : '';
    result.desc = [before, lines.join('\n')].filter(Boolean).join('\n\n').slice(0, 5000);
  }
  return result;
}

/** Kurzfassung der Struktur für KIs: so wenig Tokens wie möglich, alles Nötige drin. */
export function structureBrief(s: Structure) {
  return {
    preset: s.preset,
    kinds: s.kinds.map((x) => ({
      id: x.id, name: x.name, description: x.description || undefined,
      fields: x.fields.map((fl) => ({ name: fl.name, type: fl.type, ...(fl.options ? { options: fl.options } : {}), ...(fl.required ? { required: true } : {}) })),
    })),
    relations: s.relations.map((x) => ({ id: x.id, name: x.name, description: x.description || undefined })),
    statuses: s.statuses.map((x) => ({ id: x.id, name: x.name })),
    review_after_days: reviewDaysOf(s),
  };
}

// ───────── Code-Verweise ─────────

/** So viel eines Code-Felds wird gelesen (Platz für rund 100 Pfade) – ein Feld darf bis 400 KB groß sein */
const CODE_FIELD_MAX = 4000;
/** Längere „Wörter“ sind keine Pfade */
const CODE_TOKEN_MAX = 300;
const CODE_TRAIL = new Set(['`', "'", '"', ')', '>', '.']);

/** Pfade aus einem Code-Feld: „server/auth.ts:59, `server/routes.ts`“ → ['server/auth.ts', 'server/routes.ts']. */
export function codePaths(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value.slice(0, CODE_FIELD_MAX).split(/[\s,;]+/)
    .filter((t) => t.length <= CODE_TOKEN_MAX)
    .map((t) => {
      // Satzzeichen vorn per Ausdruck (am Anfang verankert, linear), hinten per Schleife – ein Ausdruck mit `+$` probiert
      // jede Startposition durch und wird bei langen Folgen aus „)“ oder „.“ quadratisch langsam
      let s = t.replace(/^[`'"(<]+/, '');
      let end = s.length;
      while (end > 0 && CODE_TRAIL.has(s[end - 1])) end--;
      s = s.slice(0, end);
      return s.replace(/\\/g, '/').replace(/^\.\//, '').replace(/[:#]L?\d+(-L?\d+)?$/, '');
    })
    .filter((t) => t.length > 1 && /[/.]/.test(t) && !/^https?:/i.test(t));
}

/**
 * Alle Code-Pfade eines Elements: aus seinen Feldern vom Typ Code-Verweis (laut Art in der Struktur) und, bei einer
 * Code-Karte aus der Repo-Leiste, aus `data.code.path`.
 */
export function itemCodePaths(s: Structure, data: Record<string, any>): string[] {
  const out: string[] = [];
  const kind = findKind(s, data.role);
  if (kind && data.props && typeof data.props === 'object') {
    for (const f of kind.fields) if (f.type === 'code') out.push(...codePaths(data.props[f.id]));
  }
  if (data.code && typeof data.code.path === 'string' && data.code.path.trim()) out.push(data.code.path.trim());
  return [...new Set(out)];
}
