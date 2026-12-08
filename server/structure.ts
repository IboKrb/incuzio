// Struktur eines Teams laden und speichern. Ohne eigene Struktur gilt die Vorlage „Software“.
// Wird eine Element-Art, Verbindungs-Art oder ein Status entfernt, der noch benutzt wird, muss gesagt werden, was aus
// den betroffenen Elementen wird (andere Art oder keine) – gelöscht wird dabei nie ein Element.
import { all, get, run, tx } from './db.ts';
import { serverOps } from './ws.ts';
import type { Op } from '../shared/types.ts';
import { carryProps, checkStructure, DEFAULT_PRESET, localizedStructure, PRESET_IDS, presetCopy, setStructureTexts } from '../shared/structure.ts';
import type { PresetId, Structure } from '../shared/structure.ts';
import { DEFAULT_LANG } from '../shared/i18n-config.ts';
import { tr } from './i18n.ts';

// Vorlagen, Namen und Meldungen der Struktur kommen auf dem Server aus locales/<lang>/structure.json (ohne das: nur Englisch)
setStructureTexts((lang, key, params) => tr(lang, `structure:${key}`, params));

export interface StructureInfo { structure: Structure; version: number; updatedAt: number | null; custom: boolean }

/**
 * Struktur des Teams; ohne eigene Struktur die Vorlage „Software“ in der Sprache `lang`. Eine gespeicherte, aber unveränderte
 * Vorlage kommt ebenfalls in `lang` (localizedStructure) – eigene Namen des Teams bleiben, wie sie sind.
 */
export function getStructure(teamId: string, lang: string = DEFAULT_LANG): StructureInfo {
  const row = get<{ data: string; version: number; updated_at: number }>('SELECT data, version, updated_at FROM structures WHERE team_id = ?', teamId);
  if (row) {
    const checked = checkStructure(JSON.parse(row.data));
    if (checked.value) return { structure: localizedStructure(checked.value, lang), version: row.version, updatedAt: row.updated_at, custom: true };
  }
  return { structure: presetCopy(DEFAULT_PRESET, lang), version: 0, updatedAt: null, custom: false };
}

/** Wie oft Arten, Verbindungs-Arten und Status im Team benutzt werden. */
export function structureUsage(teamId: string) {
  const rows = all<{ role: string | null; rel: string | null; state: string | null; n: number }>(
    `SELECT json_extract(i.data, '$.role') AS role, json_extract(i.data, '$.rel') AS rel, json_extract(i.data, '$.state') AS state, COUNT(*) AS n
     FROM items i JOIN boards b ON b.id = i.board_id WHERE b.team_id = ?
       AND (json_extract(i.data, '$.role') IS NOT NULL OR json_extract(i.data, '$.rel') IS NOT NULL OR json_extract(i.data, '$.state') IS NOT NULL)
     GROUP BY role, rel, state`, teamId,
  );
  const kinds: Record<string, number> = {};
  const relations: Record<string, number> = {};
  const statuses: Record<string, number> = {};
  for (const r of rows) {
    if (r.role) kinds[r.role] = (kinds[r.role] ?? 0) + r.n;
    if (r.rel) relations[r.rel] = (relations[r.rel] ?? 0) + r.n;
    if (r.state) statuses[r.state] = (statuses[r.state] ?? 0) + r.n;
  }
  return { kinds, relations, statuses };
}

/** Was aus Elementen werden soll, deren Art entfernt wird: neue ID oder null (= keine Art mehr). */
export interface StructureMapping { kinds?: Record<string, string | null>; relations?: Record<string, string | null>; statuses?: Record<string, string | null> }

type Missing = { kinds: Record<string, number>; relations: Record<string, number>; statuses: Record<string, number> };
export class StructureConflict extends Error {
  missing: Missing;
  constructor(missing: Missing) {
    super(tr(DEFAULT_LANG, 'server-errors:structure.conflict'));
    this.missing = missing;
  }
}

/**
 * Speichert die Struktur. Werden benutzte Arten entfernt und fehlt in `mapping`, was aus ihnen wird, gibt es einen
 * StructureConflict mit den Zahlen. Sonst werden betroffene Elemente umgestellt (live für alle).
 * `lang`: Sprache der Person, die speichert – damit eine unveränderte Vorlage in ihrer Sprache als Vorlage erkannt wird.
 */
export function saveStructure(teamId: string, input: unknown, userId: string | null, mapping: StructureMapping = {}, lang: string = DEFAULT_LANG): StructureInfo & { changed: number } {
  const checked = checkStructure(input, lang);
  if (!checked.value) throw Object.assign(new Error(checked.error), { status: 400 });
  const next = checked.value;
  // Wer eine Vorlage verändert, hat danach eine eigene Struktur
  if (next.preset !== 'custom' && (PRESET_IDS as readonly string[]).includes(next.preset)) {
    const same = (x: Structure) => JSON.stringify({ k: x.kinds, r: x.relations, s: x.statuses });
    if (same(next) !== same(presetCopy(next.preset as PresetId, lang))) next.preset = 'custom';
  }
  const before = getStructure(teamId, lang).structure;
  const usage = structureUsage(teamId);
  const gone = <T extends { id: string }>(used: Record<string, number>, list: T[], map: Record<string, string | null> | undefined) => {
    const out: Record<string, number> = {};
    for (const [id, n] of Object.entries(used)) {
      if (list.some((x) => x.id === id)) continue;
      const target = map?.[id];
      if (target === undefined || (target !== null && !list.some((x) => x.id === target))) out[id] = n;
    }
    return out;
  };
  const missing = {
    kinds: gone(usage.kinds, next.kinds, mapping.kinds),
    relations: gone(usage.relations, next.relations, mapping.relations),
    statuses: gone(usage.statuses, next.statuses, mapping.statuses),
  };
  if (Object.keys(missing.kinds).length || Object.keys(missing.relations).length || Object.keys(missing.statuses).length) {
    throw new StructureConflict(missing);
  }
  // Betroffene Elemente umstellen – je Bereich als Änderung, die alle live sehen
  const byBoard = new Map<string, Op[]>();
  const items = all<{ board_id: string; id: string; data: string }>(
    `SELECT i.board_id, i.id, i.data FROM items i JOIN boards b ON b.id = i.board_id WHERE b.team_id = ?
       AND (json_extract(i.data, '$.role') IS NOT NULL OR json_extract(i.data, '$.rel') IS NOT NULL OR json_extract(i.data, '$.state') IS NOT NULL)`, teamId,
  );
  for (const row of items) {
    const d = JSON.parse(row.data);
    const patch: Record<string, unknown> = {};
    if (d.role && !next.kinds.some((x) => x.id === d.role)) {
      const to = mapping.kinds?.[d.role] ?? null;
      patch.role = to;
      // Felder passen nur zur alten Art; Felder der neuen Art mit gleicher ID oder gleichem Namen übernehmen ihren Wert
      const newKind = to ? next.kinds.find((x) => x.id === to) : undefined;
      const oldKind = before.kinds.find((x) => x.id === d.role);
      // Was nicht mitkommt, landet in der Beschreibung – gelöscht wird nichts
      const carried = carryProps(oldKind, newKind, d.props, d.desc);
      patch.props = carried.props;
      if (carried.desc !== undefined) patch.desc = carried.desc;
    }
    if (d.rel && !next.relations.some((x) => x.id === d.rel)) patch.rel = mapping.relations?.[d.rel] ?? null;
    if (d.state && !next.statuses.some((x) => x.id === d.state)) patch.state = mapping.statuses?.[d.state] ?? null;
    if (!Object.keys(patch).length) continue;
    if (!byBoard.has(row.board_id)) byBoard.set(row.board_id, []);
    byBoard.get(row.board_id)!.push({ op: 'patch', id: row.id, patch: { data: patch } });
  }
  const now = Date.now();
  let version = 1;
  tx(() => {
    const old = get<{ version: number }>('SELECT version FROM structures WHERE team_id = ?', teamId);
    version = (old?.version ?? 0) + 1;
    run(
      `INSERT INTO structures (team_id, data, version, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (team_id) DO UPDATE SET data = excluded.data, version = excluded.version, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      teamId, JSON.stringify(next), version, userId, now,
    );
  });
  let changed = 0;
  for (const [boardId, ops] of byBoard) changed += serverOps(boardId, ops).length;
  return { structure: next, version, updatedAt: now, custom: true, changed };
}
