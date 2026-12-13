// Projekt-Briefing: Ein Aufruf gibt einer KI den Überblick über das Projekt – worum es geht,
// Aufbau, aktuelles Ziel, offene Entscheidungen, Begriffe, Regeln, Bereiche mit ihren Zusammenfassungen und die letzten
// Änderungen. Zu jedem Eintrag steht, ob ein Mensch ihn geprüft hat. Große Bereiche muss so keine KI ganz lesen.
// Dazu die Suche über alle Bereiche (search_items). Beides lesen nur; die Werkzeuge dazu stehen in ai-tools.ts.
// Alles hier lesen KIs und Entwickler – deshalb ist der Text englisch (Namen aus Struktur und Board bleiben, wie sie sind).
import { all, get } from './db.ts';
import { activityRows } from './extra.ts';
import { activityTextOf } from './activity.ts';
import { tr } from './i18n.ts';
import { getStructure } from './structure.ts';
import { optionText } from './option-text.ts';
import { listEvents } from './events.ts';
import { activeMarks, markLine } from './work-marks.ts';
import { proposals } from './ai-review.ts';
import { aiActivityFilter, aiRepos, aiResolveRefs, codeChanges, codeRefs as repoRefs, findRepo, GitHubError, installOf, repoUrl, reposOf, resolveRefs, roleEn } from './github.ts';
import type { RepoRow, ResolvedRef } from './github.ts';
import { itemsOf, nameOf, originsOf, searchText } from './ai-tools.ts';
import type { Origin } from './ai-tools.ts';
import { codePaths, findKind, findStatus, itemCodePaths, propsByName, reviewDaysOf, reviewOverdue } from '../shared/structure.ts';
import type { StructKind, Structure } from '../shared/structure.ts';
import { itemCodeRefs, qualifyRef, splitRepoRef } from '../shared/code-ref.ts';
import { insideFrame } from '../shared/geometry.ts';
import type { CodeElementRef, DecisionEntry, Item } from '../shared/types.ts';

const clip = (s: unknown, n: number): string | undefined => {
  if (typeof s !== 'string' || !s.trim()) return undefined;
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Sprache der Texte hier (Briefing, Datei nachschlagen) – Auswahl-Werte der Vorlagen erscheinen darin als englischer Text */
const BRIEF_LANG = 'en';

/**
 * Wie verlässlich ein Inhalt ist – aus Prüfvermerk, KI-Stempel und letzter inhaltlicher Änderung.
 * Die Werte sind Kennungen (die Übersicht der Entscheidungen übersetzt sie, siehe src/pages/Decisions.tsx);
 * KIs und die API bekommen den englischen Text aus checkText().
 */
export type Check = 'geprüft' | 'ungeprüft (KI)' | 'seit Prüfung geändert' | 'Prüfung veraltet' | null;
export function checkOf(it: Item, origin: Origin | undefined, st: Structure, now = Date.now()): Check {
  const vAt = typeof it.data.verified?.at === 'number' ? it.data.verified.at : 0;
  const ai = typeof it.data.aiEdit === 'number' ? it.data.aiEdit : 0;
  if (ai > vAt) return 'ungeprüft (KI)';
  if (!vAt) return null;
  if (origin?.at && origin.at > vAt + 1000) return 'seit Prüfung geändert';
  if (reviewOverdue(vAt, st, now)) return 'Prüfung veraltet';
  return 'geprüft';
}

/** Kennung des Prüfstands → Schlüssel in den Zahlen (`trust`) und Text für KIs */
const CHECKS = {
  'geprüft': { key: 'verified', text: 'verified' },
  'ungeprüft (KI)': { key: 'unverifiedAi', text: 'unverified (AI)' },
  'seit Prüfung geändert': { key: 'changedSinceVerification', text: 'changed since verification' },
  'Prüfung veraltet': { key: 'verificationOutdated', text: 'verification outdated' },
} as const;
/** Der Prüfstand so, wie KIs und die API ihn lesen: verified, unverified (AI), changed since verification, verification outdated */
export const checkText = (c: Check): string | undefined => (c ? CHECKS[c].text : undefined);
/** Der Prüfstand als Kennung für Daten (verified, unverifiedAi, changedSinceVerification, verificationOutdated) – z. B. im Wissensgraphen */
export const checkKey = (c: Check) => (c ? CHECKS[c].key : undefined);

interface Board { id: string; name: string; description: string }
interface Loaded { board: Board; items: Record<string, Item>; origins: Map<string, Origin> }

/** Notizbücher (Bereiche aus Seiten) fürs Briefing: Zahl der Seiten und die zuletzt geänderten. */
function notebooksOf(teamId: string, boardId?: string) {
  return all<{ id: string; name: string; description: string }>(
    `SELECT id, name, description FROM boards WHERE team_id = ? AND kind = 'notebook' ${boardId ? 'AND id = ?' : ''} ORDER BY created_at`,
    ...(boardId ? [teamId, boardId] : [teamId]),
  ).map((nb) => {
    const pages = get<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE board_id = ? AND deleted_at IS NULL', nb.id)!.n;
    const recent = all<{ id: string; title: string; actor: string | null; at: number }>(
      `SELECT id, title, content_actor AS actor, updated_at AS at FROM pages WHERE board_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 6`, nb.id,
    ).map((p) => ({ id: p.id, title: p.title || 'Untitled', changedBy: p.actor, changedAt: new Date(p.at).toISOString().slice(0, 10) }));
    return { id: nb.id, name: nb.name, description: nb.description || undefined, pages, recent };
  });
}

function load(teamId: string, boardId?: string): Loaded[] {
  const boards = all<Board>(
    `SELECT id, name, description FROM boards WHERE team_id = ? AND kind != 'notebook' ${boardId ? 'AND id = ?' : ''} ORDER BY created_at`,
    ...(boardId ? [teamId, boardId] : [teamId]),
  );
  return boards.map((board) => ({ board, items: itemsOf(board.id), origins: originsOf(board.id) }));
}

/** Ein Element im Briefing: so knapp wie möglich, mit allem, was man zum Weiterfragen braucht. */
interface Entry { id: string; board: string; name: string; about?: string; state?: string; props?: Record<string, string>; check?: string }

/** keepProps: Kennungen der Felder, die mit ihrem Namen im Eintrag stehen sollen (z. B. reason bei Entscheidungen) */
function entryOf(it: Item, board: Board, origin: Origin | undefined, st: Structure, kind: StructKind | undefined, now: number, keepProps: string[] = []): Entry {
  const props = propsByName(kind, it.data.props);
  const keepNames = new Set((kind?.fields ?? []).filter((f) => keepProps.includes(f.id)).map((f) => f.name));
  // Auswahl-Werte der Vorlagen (z. B. „Kritisch“) stehen hier als Text in der Sprache des Briefings (Englisch) – die
  // Einträge sind gekürzte Anzeige-Kopien mit englischen Feldnamen. Gespeichert und in get_item/read_board bleibt der Rohwert.
  const selects = new Set((kind?.fields ?? []).filter((f) => f.type === 'select').map((f) => f.name));
  const kept = Object.fromEntries(Object.entries(props).filter(([k]) => keepNames.has(k))
    .map(([k, v]) => [k, clip(selects.has(k) ? optionText(BRIEF_LANG, v) : v, 140)!]));
  const check = checkText(checkOf(it, origin, st, now));
  const e: Entry = { id: it.id, board: board.id, name: nameOf(it) };
  const about = clip(it.data.desc, 120) ?? (it.data.title && typeof it.data.text === 'string' ? clip(it.data.text, 120) : undefined);
  if (about && about !== e.name) e.about = about;
  const state = findStatus(st, it.data.state);
  if (state) e.state = state.name;
  if (Object.keys(kept).length) e.props = kept;
  if (check) e.check = check;
  return e;
}

const line = (e: Entry, boards: Map<string, string>) =>
  `- ${e.name} [${e.id} · ${boards.get(e.board) ?? e.board}]` +
  (e.state ? ` · ${e.state}` : '') +
  (e.props ? ` · ${Object.entries(e.props).map(([k, v]) => `${k}: ${v}`).join(' · ')}` : '') +
  (e.about ? ` – ${e.about}` : '') +
  (e.check ? ` · ${e.check}` : '');

// Arten mit eigenem Abschnitt (IDs aus den Vorlagen); alles andere landet unter „Aufbau“
const OWN_SECTION = new Set(['goal', 'decision', 'term', 'hint']);
const PER_KIND = 12;
const FRAMES_PER_BOARD = 6;
const FRAMES_TOTAL = 40;

export function buildBriefing(teamId: string, boardId?: string): { text: string; data: Record<string, unknown> } {
  const now = Date.now();
  const team = get<{ name: string; description: string }>('SELECT name, description FROM teams WHERE id = ?', teamId)!;
  const st = getStructure(teamId).structure;
  const loaded = load(teamId, boardId);
  const boardNames = new Map(loaded.map((l) => [l.board.id, l.board.name]));

  // ── Alle Elemente mit Art einsammeln, nach Art sortiert
  const byKind = new Map<string, { kind: StructKind; entries: { it: Item; board: Board; origin?: Origin }[] }>();
  let total = 0;
  let structured = 0;
  let aiOpen = 0;
  const trust = { verified: 0, unverifiedAi: 0, changedSinceVerification: 0, verificationOutdated: 0, none: 0 };
  for (const { board, items, origins } of loaded) {
    for (const it of Object.values(items)) {
      total++;
      const origin = origins.get(it.id);
      const check = checkOf(it, origin, st, now);
      if (check === 'ungeprüft (KI)') aiOpen++;
      if (it.type === 'line') continue;
      const kind = findKind(st, it.data.role);
      if (!kind) continue;
      structured++;
      trust[check ? CHECKS[check].key : 'none']++;
      if (!byKind.has(kind.id)) byKind.set(kind.id, { kind, entries: [] });
      byKind.get(kind.id)!.entries.push({ it, board, origin });
    }
  }
  const entriesOf = (kindId: string, keepProps: string[] = []) => {
    const group = byKind.get(kindId);
    if (!group) return [];
    return group.entries.map((x) => entryOf(x.it, x.board, x.origin, st, group.kind, now, keepProps));
  };
  /** Ein gespeichertes Feld (nach Kennung) eines Elements der Art – Auswahl-Werte sind Daten und bleiben unübersetzt */
  const propOf = (kindId: string, id: string, field: string): unknown =>
    byKind.get(kindId)?.entries.find((x) => x.it.id === id)?.it.data.props?.[field];

  // ── Ziel jetzt: laufender Sprint, nächster Meilenstein, Ziele in Arbeit
  const sprints = all<any>("SELECT id, name, goal, end_date FROM sprints WHERE team_id = ? AND status = 'active' ORDER BY created_at", teamId).map((s) => {
    const c = get<any>("SELECT COUNT(*) AS total, SUM(status = 'done') AS done FROM tasks WHERE team_id = ? AND sprint_id = ?", teamId, s.id);
    return { id: s.id, name: s.name, goal: clip(s.goal, 200), endDate: s.end_date ?? undefined, tasks: c.total, done: c.done ?? 0 };
  });
  const members = all<{ username: string; display_name: string }>(
    'SELECT u.username, u.display_name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? ORDER BY m.joined_at',
    teamId,
  ).map((m) => (m.display_name && m.display_name !== m.username ? `${m.username} (${m.display_name})` : m.username));
  const kindCheat = st.kinds.map((k) => {
    const req = k.fields.filter((f) => f.required).map((f) => `${f.name}*`);
    const opt = k.fields.filter((f) => !f.required).map((f) => f.name);
    const fields = [...req, ...opt];
    return fields.length ? `${k.name}(${fields.join(', ')})` : k.name;
  }).join(', ');
  const relCheat = st.relations.map((r) => r.name).join(', ');
  const stateCheat = st.statuses.map((s) => s.name).join(', ');
  const today = day(now);
  const milestone = listEvents(teamId, today).find((e) => e.kind === 'milestone');
  const next = milestone
    ? {
      title: milestone.title, date: milestone.date,
      inDays: Math.round((Date.parse(milestone.date) - Date.parse(today)) / 86_400_000),
      openTasksDue: get<{ n: number }>("SELECT COUNT(*) AS n FROM tasks WHERE team_id = ? AND status != 'done' AND due_date IS NOT NULL AND due_date <= ?", teamId, milestone.date)!.n,
    }
    : undefined;
  // Woran gerade gearbeitet wird: Aufgaben in Arbeit und im Review, die zuletzt bewegten zuerst
  const working = all<{ title: string; status: string; who: string | null }>(
    `SELECT t.title, t.status, u.display_name AS who FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
     WHERE t.team_id = ? AND t.status IN ('doing', 'review') ORDER BY t.updated_at DESC LIMIT 16`, teamId,
  ).map((t) => ({ title: clip(t.title, 80)!, status: t.status, ...(t.who ? { who: t.who } : {}) }));
  const openTasks: Record<string, number> = {};
  for (const r of all<any>("SELECT status, COUNT(*) AS n FROM tasks WHERE team_id = ? AND status != 'done' GROUP BY status", teamId)) openTasks[r.status] = r.n;
  // Ziele im Status „in Arbeit“ (Kennung wip) zuerst – der Name hängt von der Sprache der Vorlage ab
  const wip = st.statuses.find((s) => s.id === 'wip')?.name;
  const goals = entriesOf('goal', ['priority', 'milestone'])
    .sort((a, b) => Number(!!wip && b.state === wip) - Number(!!wip && a.state === wip) || a.name.localeCompare(b.name));

  // ── Aufbau: alle übrigen Arten
  const build = [...byKind.values()]
    .filter((g) => !OWN_SECTION.has(g.kind.id))
    .sort((a, b) => st.kinds.indexOf(a.kind) - st.kinds.indexOf(b.kind))
    .map((g) => {
      const list = entriesOf(g.kind.id).sort((a, b) => a.name.localeCompare(b.name));
      return { kind: g.kind.name, total: list.length, items: list.slice(0, PER_KIND) };
    });

  // ── Entscheidungen, Begriffe, Regeln (Stand und Wichtigkeit sind gespeicherte Auswahl-Werte)
  const decisions = entriesOf('decision', ['reason', 'date']);
  const open = decisions.filter((e) => propOf('decision', e.id, 'state') === 'offen');
  const decided = decisions.filter((e) => propOf('decision', e.id, 'state') === 'entschieden');
  const terms = entriesOf('term').map((e) => ({ ...e, about: clip(propOf('term', e.id, 'meaning'), 160) ?? e.about }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const weight = (e: Entry) => ({ Kritisch: 0, Wichtig: 1, Info: 2 } as Record<string, number>)[String(propOf('hint', e.id, 'weight') ?? '')] ?? 3;
  const hints = entriesOf('hint', ['weight']).sort((a, b) => weight(a) - weight(b));

  // ── Bereiche mit ihren Rahmen: deren Beschreibung ist die Zusammenfassung, die gepflegt wird
  let framesShown = 0;
  let framesWithout = 0;
  const areas = loaded.map(({ board, items, origins }) => {
    const list = Object.values(items);
    const frames = list.filter((i) => i.type === 'frame');
    const rows = frames.map((f) => {
      const inside = list.filter((i) => i.id !== f.id && i.type !== 'line' && i.type !== 'draw' && insideFrame(i, f));
      const title = clip(f.data.title, 90) ?? nameOf(f);
      const summary = clip(f.data.desc, 180);
      // Eine Beschreibung, die nur den eigenen Titel wiederholt („Bahn „X“ … gehören zu X“), sagt nichts – dann zählt der Inhalt.
      // Die Beschreibung ist gespeicherter Text in der Sprache, in der sie geschrieben wurde – daher auch “X”.
      const generic = !!summary && (summary.includes(`„${title}“`) || summary.includes(`“${title}”`) || /^Bahn „/.test(summary));
      const contents = !summary || generic ? namesOf(inside, 6, 32) : undefined;
      const own = origins.get(f.id)?.at ?? 0;
      const newest = Math.max(0, ...inside.map((i) => origins.get(i.id)?.at ?? 0));
      if (!summary || generic) framesWithout++;
      const check = checkText(checkOf(f, origins.get(f.id), st, now));
      return {
        id: f.id, title, items: inside.length, ...(summary && !generic ? { summary } : {}), ...(contents?.length ? { contents } : {}),
        ...(summary && !generic && newest > own + 1000 ? { changedSinceSummary: true } : {}),
        ...(check ? { check } : {}),
      };
    // Rahmen mit Zusammenfassung zuerst – die sind für eine KI am wertvollsten –, dann die großen
    }).sort((a, b) => Number(!!b.summary) - Number(!!a.summary) || b.items - a.items || a.title.localeCompare(b.title));
    const room = Math.max(0, Math.min(FRAMES_PER_BOARD, FRAMES_TOTAL - framesShown));
    framesShown += Math.min(room, rows.length);
    return {
      id: board.id, name: board.name, ...(clip(board.description, 200) ? { description: clip(board.description, 200) } : {}),
      items: list.length, frames: rows.length, shownFrames: rows.slice(0, room),
      // Bereiche ohne Rahmen (z. B. ein Wegweiser): die ersten Einträge, damit ihr Inhalt nicht unsichtbar bleibt
      ...(!frames.length && list.length ? { contents: namesOf(list, 12, 60) } : {}),
    };
  });

  const recent = recentActivity(teamId);
  const marks = activeMarks(teamId, now).filter((m) => !boardId || m.boardId === boardId || (!m.boardId && m.taskId));

  // ── Als Text (für KIs) und als Daten (für die REST-API)
  const description = clip(team.description, 2000);
  const out: string[] = [];
  out.push(`# Project briefing: ${team.name}${boardId ? ` – only the board “${loaded[0]?.board.name ?? boardId}”` : ''}`);
  out.push(`As of ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${plural(loaded.length, 'board', 'boards')} · ${plural(total, 'item', 'items')}, ${structured} of them with a kind from the structure`);
  if (!structured) out.push(`Verification: No items with a kind yet. Unverified AI content in total: ${aiOpen} – don't take unverified content as fact.`);
  else out.push(`Verification of the items with a kind: ${trust.verified} verified, ${trust.unverifiedAi} unverified (AI), ${trust.changedSinceVerification} changed since verification, ${trust.verificationOutdated} verification outdated (older than ${plural(reviewDaysOf(st), 'day', 'days')}), ${trust.none} without a verification note. ` +
    `Unverified AI content in total: ${aiOpen}. Don't take unverified content as fact.`);
  out.push('', '## What this is about', description ?? 'No project description yet. An admin adds it in the app under “Settings → General” – feel free to suggest one to your human.');
  out.push(`Members: ${members.join(', ') || 'none'}`);
  out.push(`Structure: kinds[${kindCheat}] · relations[${relCheat}] · states[${stateCheat}]`);

  out.push('', '## Current goal');
  for (const s of sprints) out.push(`- Sprint “${s.name}” [${s.id}]${s.endDate ? ` until ${s.endDate}` : ''}: ${s.done} of ${plural(s.tasks, 'task', 'tasks')} done${s.goal ? ` – goal: ${s.goal}` : ''}`);
  if (!sprints.length) out.push('- No active sprint.');
  if (next) out.push(`- Next milestone: “${next.title}” on ${next.date} (in ${plural(next.inDays, 'day', 'days')}), due and still open by then: ${plural(next.openTasksDue, 'task', 'tasks')}`);
  for (const [status, label] of [['doing', 'In progress'], ['review', 'In review']] as const) {
    const list = working.filter((t) => t.status === status);
    if (list.length) out.push(`- ${label} (${openTasks[status] ?? list.length}): ${list.slice(0, 8).map((t) => `${t.title}${t.who ? ` (${t.who})` : ''}`).join(' · ')}${(openTasks[status] ?? 0) > 8 ? ' …' : ''}`);
  }
  out.push(`- Open tasks: ${Object.entries(openTasks).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'} (list_tasks)`);
  if (goals.length) {
    out.push(`### ${byKind.get('goal')!.kind.name} (${goals.length})`);
    for (const e of goals.slice(0, PER_KIND)) out.push(line(e, boardNames));
    if (goals.length > PER_KIND) out.push(`- … and ${goals.length - PER_KIND} more (search_items with roles)`);
  }

  // Markierungen „Hier arbeite ich gerade“ – damit sich KIs und Menschen nicht in die Quere kommen
  if (marks.length) {
    out.push('', `## Being worked on right now (${marks.length})`);
    for (const m of marks.slice(0, 10)) out.push(`- ${markLine(m)}`);
    out.push('Don\'t rebuild anything bigger there without checking in first. If you work on something for a while yourself: mark_working, then end_working.');
  }

  // Vorschläge für große Umbauten, über die noch kein Mensch entschieden hat
  const pending = proposals(teamId, now, 'en').filter((p) => p.status === 'open' && (!boardId || p.boardId === boardId));
  if (pending.length) {
    out.push('', `## Open proposals (${pending.length})`);
    for (const p of pending.slice(0, 10)) out.push(`- ${p.actor}, board “${p.boardName ?? p.boardId}”: ${p.summary} – ${p.reasons.join('; ')} [${p.id}]`);
    out.push('A human decides on these under “Settings → Activity → AI changes”. Don\'t build around them.');
  }

  out.push('', '## Building blocks');
  if (!build.length) out.push('No items with a kind yet (module, interface …) – the project map isn\'t structured yet. What exists is listed under “Boards”.');
  for (const g of build) {
    out.push(`### ${g.kind} (${g.total})`);
    for (const e of g.items) out.push(line(e, boardNames));
    if (g.total > g.items.length) out.push(`- … and ${g.total - g.items.length} more (search_items with roles: ["${g.kind}"])`);
  }

  if (decisions.length) {
    out.push('', `## Open decisions (${open.length})`);
    for (const e of open.slice(0, 15)) out.push(line(e, boardNames));
    if (!open.length) out.push('None open.');
    if (decided.length) {
      out.push(`Decided (${decided.length}): ${decided.slice(0, 12).map((e) => `${e.name} [${e.id}]`).join(' · ')}${decided.length > 12 ? ' …' : ''} – the “why” is in the reasoning (get_item).`);
    }
  }
  if (terms.length) {
    out.push('', `## Terms (${terms.length})`);
    for (const e of terms.slice(0, 30)) out.push(`- ${e.name}: ${e.about ?? '–'}${e.check ? ` · ${e.check}` : ''}`);
  }
  if (hints.length) {
    out.push('', `## Rules and hints (${hints.length})`);
    for (const e of hints.slice(0, 15)) out.push(line(e, boardNames));
  }

  out.push('', '## Boards');
  for (const a of areas) {
    out.push(`- “${a.name}” [${a.id}] – ${plural(a.items, 'item', 'items')}, ${plural(a.frames, 'frame', 'frames')}${a.description ? ` – ${a.description}` : ''}`);
    for (const f of a.shownFrames) {
      out.push(`  - Frame “${f.title}” [${f.id}], ${plural(f.items, 'item', 'items')}: ${f.summary ?? (f.contents ? `no summary, contains: ${f.contents.join(', ')}${f.items > f.contents.length ? ' …' : ''}` : 'no summary')}${f.changedSinceSummary ? ' (content changed since the summary)' : ''}${f.check ? ` · ${f.check}` : ''}`);
    }
    if (a.contents) out.push(`  - Content: ${a.contents.join(' · ')}${a.items > a.contents.length ? ' …' : ''}`);
    if (a.frames > a.shownFrames.length) out.push(`  - … ${plural(a.frames - a.shownFrames.length, 'more frame', 'more frames')} (get_board_map)`);
  }
  if (framesWithout) out.push(`${framesWithout === 1 ? '1 frame has' : `${framesWithout} frames have`} no summary. If you know the content, write it as the frame's description (update_items) – then nobody has to read the whole board.`);

  const notebooks = notebooksOf(teamId, boardId);
  if (notebooks.length) {
    out.push('', `## Notebooks (${notebooks.length})`, 'Boards made of pages with formatted text – ideas, brainstorming, meeting notes. list_pages lists the pages, read_page reads one, search_pages searches them.');
    for (const nb of notebooks) {
      out.push(`- “${nb.name}” [${nb.id}] – ${plural(nb.pages, 'page', 'pages')}${nb.description ? ` – ${nb.description}` : ''}`);
      if (nb.recent.length) out.push(`  - Recently changed: ${nb.recent.map((p) => `${p.title} [${p.id}]${p.changedBy ? ` (${p.changedBy}, ${p.changedAt})` : ''}`).join(' · ')}`);
    }
  }

  // Mehrere Repos, die KIs lesen dürfen: welche es gibt und wie man sie in Pfaden nennt (ohne GitHub oder mit einem Repo: nichts)
  const code = codeSection(teamId);
  if (code) out.push('', ...code.lines);

  out.push('', '## Recently changed');
  for (const r of recent) out.push(`- ${r.at} · ${r.text}`);
  if (!recent.length) out.push('Nothing yet.');

  out.push('', '## Going deeper',
    '- get_item with id and board_id: everything about an item, including its connections and the frame it sits in',
    '- search_items: search all boards by text, kind and status',
    '- read_board with roles, state or frame_id: read one board selectively; get_board_map shows what it looks like');

  const data = {
    team: team.name, description: description ?? null, generatedAt: new Date(now).toISOString(), ...(boardId ? { boardId } : {}),
    counts: { boards: loaded.length, items: total, structured, unverifiedAi: aiOpen },
    trust: { verified: trust.verified, unverifiedAi: trust.unverifiedAi, changedSinceVerification: trust.changedSinceVerification, verificationOutdated: trust.verificationOutdated, noVerification: trust.none, reviewAfterDays: reviewDaysOf(st) },
    now: { sprints, nextMilestone: next ?? null, openTasks, working, goals: goals.slice(0, PER_KIND) },
    build, decisions: { open: open.slice(0, 15), decided: decided.map((e) => ({ id: e.id, board: e.board, name: e.name })) },
    terms: terms.slice(0, 30), hints: hints.slice(0, 15),
    boards: areas.map((a) => ({ ...a, shownFrames: undefined, frames: a.shownFrames, frameCount: a.frames })),
    framesWithoutSummary: framesWithout, recent, notebooks,
    working: marks.map((m) => ({ ...m, text: markLine(m) })),
    ...(code && { code: code.data }),
  };
  return { text: out.join('\n'), data };
}

/**
 * Abschnitt „## Code (GitHub)“ des Briefings – nur mit mindestens zwei Repos im Projekt, die KIs lesen dürfen. Gesperrte
 * Repos nennt er nicht. Ohne GitHub, mit abgeschaltetem KI-Zugriff oder einem Repo: null (der Text bleibt, wie er war).
 */
function codeSection(teamId: string): { lines: string[]; data: { primary: string | null; repos: { alias: string; repo: string; role: string | null; about: string | null }[] } } | null {
  if (!installOf(teamId)) return null;
  let repos: RepoRow[];
  try {
    ({ repos } = aiRepos(teamId));
  } catch (err) {
    if (err instanceof GitHubError) return null;
    throw err;
  }
  if (repos.length < 2) return null;
  const main = reposOf(teamId)[0];
  const shared = repos.some((r) => r.repo_id === main?.repo_id);
  const other = repos.find((r) => r.repo_id !== main?.repo_id) ?? repos[1];
  return {
    lines: [
      '## Code (GitHub)',
      shared
        ? `Main repo: ${main.alias} (${main.full_name}). Code paths without a repo refer to it; write "${other.alias}:<path>" for another repo.`
        : `Code paths without a repo refer to the main repo, which isn't shared with AIs; write "${other.alias}:<path>" to name a repo.`,
      // Die Beschreibung immer als eine Zeile (clip fasst Leerraum zusammen) – sie darf keinen eigenen Abschnitt anlegen
      ...repos.map((r) => `- ${r.alias} = ${r.full_name}${r.role ? ` · ${roleEn(r.role)}` : ''}${clip(r.about, 200) ? ` · ${clip(r.about, 200)}` : ''}`),
      'list_repos shows branches and how the repos connect.',
    ],
    data: { primary: shared ? main.alias : null, repos: repos.map((r) => ({ alias: r.alias, repo: r.full_name, role: r.role ?? null, about: r.about ?? null })) },
  };
}

/** Erste Zeilen der Elemente in Leserichtung (oben links zuerst), ohne Pfeile und Zeichnungen. */
function namesOf(list: Item[], max: number, width: number): string[] {
  return list.filter((i) => i.type !== 'line' && i.type !== 'draw')
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((i) => clip(nameOf(i), width)!)
    .filter((n, k, all) => n && all.indexOf(n) === k)
    .slice(0, max);
}

/**
 * Die letzten Änderungen, knapp: Viele kleine Board-Änderungen derselben Person im selben Bereich direkt hintereinander
 * werden zu einer Zeile („… changed items several times on the board “X” (6×, 01:35–01:42)“).
 */
function recentActivity(teamId: string, lines = 8) {
  const hm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const out: { at: string; text: string }[] = [];
  // ohne Einträge, die ein für KIs gesperrtes Repo nennen (Briefing und PROJECT_MAP.md gehen an KIs)
  const rows = activityRows(teamId, { limit: 60 }).filter(aiActivityFilter(teamId));
  for (let i = 0; i < rows.length && out.length < lines; i++) {
    const a = rows[i];
    let j = i;
    while (a.kind === 'items.changed' && j + 1 < rows.length && rows[j + 1].kind === 'items.changed' && rows[j + 1].actor === a.actor && rows[j + 1].boardId === a.boardId) j++;
    if (j === i) {
      out.push({ at: stamp(a.createdAt), text: `${a.actor} ${activityTextOf('en', a.text, a.meta)}` });
      continue;
    }
    const board = a.boardId ? get<{ name: string }>('SELECT name FROM boards WHERE id = ?', a.boardId)?.name : undefined;
    out.push({ at: stamp(a.createdAt), text: `${a.actor} changed items several times${board ? ` on the board “${board}”` : ''} (${j - i + 1}×, ${hm(rows[j].createdAt)}–${hm(a.createdAt)})` });
    i = j;
  }
  return out;
}

// ───────── Suche über alle Bereiche ─────────

export interface SearchInput { text?: string; roles?: string[]; state?: string; board_id?: string; limit?: number }

/** Sucht in allen Bereichen des Teams (oder einem) nach Text, Art und Status. Wirft bei unbekannten Arten einen Fehler mit den erlaubten. */
export function searchItems(teamId: string, input: SearchInput): { text: string; data: Record<string, unknown> } {
  const st = getStructure(teamId).structure;
  const q = input.text?.trim().toLowerCase() ?? '';
  const kinds = new Set<string>();
  for (const r of input.roles ?? []) {
    const kind = findKind(st, r);
    if (!kind) throw new Error(`“${r}” is not a kind in the structure. Kinds: ${st.kinds.map((x) => x.name).join(', ')}.`);
    kinds.add(kind.id);
  }
  const state = input.state ? findStatus(st, input.state) : undefined;
  if (input.state && !state) throw new Error(`The status “${input.state}” doesn't exist. Possible: ${st.statuses.map((x) => x.name).join(', ')}.`);
  if (!q && !kinds.size && !state) throw new Error('Give text, roles or state.');
  const limit = Math.min(100, Math.max(1, input.limit ?? 30));
  const now = Date.now();
  const hits: Record<string, unknown>[] = [];
  let found = 0;
  for (const { board, items, origins } of load(teamId, input.board_id)) {
    const frames = Object.values(items).filter((i) => i.type === 'frame');
    for (const it of Object.values(items)) {
      if (it.type === 'line' || it.type === 'draw') continue;
      if (kinds.size && !kinds.has(it.data.role)) continue;
      if (state && it.data.state !== state.id) continue;
      const kind = findKind(st, it.data.role);
      const props = propsByName(kind, it.data.props);
      let snippet: string | undefined;
      if (q) {
        if (!searchText(it).includes(q) && !Object.values(props).some((v) => v.toLowerCase().includes(q))) continue;
        // Die Textstelle in Originalschreibweise; gesucht wird ohne Groß-/Kleinschreibung
        const d = it.data;
        const rows = Array.isArray(d.items) ? d.items.map((r: any) => r.text) : [];
        const flat = [d.text, d.title, d.name, d.desc, d.url, d.description, d.link, ...rows, ...Object.values(props)]
          .filter((v) => typeof v === 'string' && v.trim()).join(' · ').replace(/\s+/g, ' ');
        const pos = Math.max(0, flat.toLowerCase().indexOf(q));
        snippet = (pos > 50 ? '…' : '') + flat.slice(Math.max(0, pos - 50), pos + q.length + 70).trim() + (pos + q.length + 70 < flat.length ? '…' : '');
      }
      found++;
      if (hits.length >= limit) continue;
      const frame = frames.find((f) => f.id !== it.id && insideFrame(it, f));
      const check = checkText(checkOf(it, origins.get(it.id), st, now));
      hits.push({
        board: { id: board.id, name: board.name }, id: it.id, type: it.type, name: nameOf(it),
        ...(kind ? { role: kind.name } : {}), ...(findStatus(st, it.data.state) ? { state: findStatus(st, it.data.state)!.name } : {}),
        ...(frame ? { frame: { id: frame.id, title: nameOf(frame) } } : {}),
        ...(snippet ? { snippet } : {}), ...(check ? { check } : {}),
      });
    }
  }
  const head = found
    ? `${plural(found, 'match', 'matches')}${found > hits.length ? `, showing the first ${hits.length} (more with limit, at most 100)` : ''}:`
    : 'No matches.';
  return {
    text: [head, ...hits.map((h) => JSON.stringify(h))].join('\n'),
    data: { total: found, items: hits },
  };
}

// ───────── Datei → Baustein ─────────
// Bevor eine KI eine Datei ändert, fragt sie das Board: Zu welchem Baustein gehört die Datei, wie hängt er mit anderen
// zusammen, welche Regeln, Entscheidungen und offenen Aufgaben gibt es dazu? Grundlage sind die Felder vom Typ
// „Code-Verweis“ in der Struktur (z. B. „Code-Pfad“ bei Modulen).

export { codePaths };

/** Räumt einen Pfad auf (Schrägstriche, ./ vorne, / am Rand) und behält die Schreibweise: Im Repo ist App.tsx nicht app.tsx. */
const cleanPath = (p: string) => p.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
/** Zum ungefähren Vergleichen (Datei nachschlagen, Suche): ohne Rücksicht auf Groß- und Kleinschreibung. */
const normPath = (p: string) => cleanPath(p).toLowerCase();

/**
 * Wie gut passt ein Code-Verweis zu einer Datei? Gleich > Ordner des Bausteins enthält die Datei > Datei-Ordner enthält
 * den Baustein. Die Datei darf auch ein absoluter Pfad sein (so liefert ihn Claude Code), dann zählt das Ende.
 */
export function pathScore(file: string, ref: string): number {
  const f = normPath(file).replace(/^[a-z]:\//, '');
  const r = normPath(ref);
  if (!f || !r) return 0;
  if (f === r || f.endsWith(`/${r}`)) return 1000;
  if (f.startsWith(`${r}/`) || f.includes(`/${r}/`)) return 100 + r.length;
  if (r.startsWith(`${f}/`)) return 10;
  return 0;
}

interface CodeRef { it: Item; board: Board; origin?: Origin; kind: StructKind; field: string; path: string }

function codeRefs(st: Structure, loaded: Loaded[]): CodeRef[] {
  const out: CodeRef[] = [];
  for (const { board, items, origins } of loaded) {
    for (const it of Object.values(items)) {
      const kind = findKind(st, it.data.role);
      if (!kind || !it.data.props || typeof it.data.props !== 'object') continue;
      for (const f of kind.fields) {
        if (f.type !== 'code') continue;
        for (const path of codePaths(it.data.props[f.id])) out.push({ it, board, origin: origins.get(it.id), kind, field: f.name, path });
      }
    }
  }
  return out;
}

type Connections = (it: Item, items: Record<string, Item>, st: Structure) => Record<string, unknown>[];
interface Conn { direction: string; relation?: string; label?: string; other: { id: string; name: string; role?: string } | null }

/**
 * Zu welchem Repo gehört ein absoluter Pfad (so schickt ihn Claude Code: D:/arbeit/api/server/auth.ts)? Das tiefste
 * Segment, das Kurzname oder Name hinter „/“ eines Repos im Projekt ist und dessen Rest es in diesem Repo gibt.
 */
function repoHintOf(teamId: string, repos: RepoRow[], file: string): { repo: RepoRow; rest: string } | null {
  const p = file.trim().replace(/\\/g, '/');
  if (!/^(\/|[a-z]:\/)/i.test(p)) return null;
  const segs = p.split('/').filter(Boolean);
  for (let i = segs.length - 2; i >= 0; i--) {
    const seg = segs[i].toLowerCase();
    const rest = segs.slice(i + 1).join('/');
    for (const repo of repos.filter((r) => r.alias === seg || r.full_name.toLowerCase().split('/')[1] === seg)) {
      if (resolveRefs(teamId, [{ ref: rest, repo: repo.full_name }])[0].exists === true) return { repo, rest };
    }
  }
  return null;
}

/** Text zu einem Branch einer Aufgabe (Branch, Pull Request, Tests) */
const branchText = (br: { name: string; pr_number: number | null; pr_state: string | null; checks: string | null }) =>
  `branch ${br.name}${br.pr_number ? ` · pull request #${br.pr_number} ${br.pr_state === 'open' ? 'open' : br.pr_state === 'merged' ? 'merged' : 'closed'}` : ''}${br.checks ? ` · tests ${br.checks === 'success' ? 'green' : br.checks === 'failure' ? 'red' : 'running'}` : ''}`;

/**
 * Schlägt Dateien auf dem Board nach. Gibt Text für KIs und Daten für die REST-API zurück. Ab zwei Repos im Projekt zählt
 * das Repo: genannt als Vorsilbe („api:server/auth.ts“), mit `o.repo` oder erkannt an einem Ordner im absoluten Pfad.
 * `o.ai` (Werkzeug lookup_file): Repos, die KIs nicht lesen dürfen, gibt es für die Antwort nicht – kein Name, kein „gibt es“
 * (aiResolveRefs); nennt die KI selbst eines, sagt die Antwort nur, dass es gesperrt ist.
 */
export function lookupFiles(teamId: string, paths: string[], connectionsOf: Connections, o: { repo?: string; ai?: boolean } = {}) {
  const now = Date.now();
  const st = getStructure(teamId).structure;
  const loaded = load(teamId);
  const boardNames = new Map(loaded.map((l) => [l.board.id, l.board.name]));
  const refs = codeRefs(st, loaded);
  const active = reposOf(teamId);
  const repos = o.ai ? active.filter((r) => r.repo_ai) : active;
  const multi = repos.length > 1;
  // Die Verweise der Boards einmal auflösen – nach der einen Regel (resolveRefs; für KIs ohne gesperrte Repos)
  const resolved = o.ai ? aiResolveRefs(teamId, refs.map((r) => r.path), active) : resolveRefs(teamId, refs.map((r) => r.path), undefined, active);
  const marks = activeMarks(teamId, now);
  const text: string[] = [];
  const data: Record<string, unknown>[] = [];
  let asked: RepoRow | undefined;
  if (o.repo) {
    const h = findRepo(repos, o.repo);
    const locked = o.ai && (!h || h === 'ambiguous') ? findRepo(active, o.repo) : undefined;
    if (h && h !== 'ambiguous') asked = h;
    else if (locked && locked !== 'ambiguous' && !locked.repo_ai) text.push(`${tr('en', 'server-errors:githubCode.repoAiOff', { name: o.repo })} Looked in the other repos.`, '');
    else text.push(`The repo “${o.repo}” isn't connected${repos.length ? ` (repos: ${repos.map((r) => r.alias).join(', ')})` : ''} – looked in all repos.`, '');
  }
  for (const raw of paths.slice(0, 10)) {
    const path = raw.trim();
    // Repo-Hinweis: Vorsilbe → angegebenes Repo → Ordner im absoluten Pfad
    const s = splitRepoRef(path);
    const pre = s.repo ? findRepo(repos, s.repo) : undefined;
    let hint: RepoRow | undefined;
    let rel = '';
    if (pre && pre !== 'ambiguous') { hint = pre; rel = s.path; }
    else if (asked) { hint = asked; rel = /^(\/|[a-z]:[\\/])/i.test(path) ? (repoHintOf(teamId, [asked], path)?.rest ?? '') : cleanPath(s.path); }
    else if (multi) { const h = repoHintOf(teamId, repos, path); if (h) { hint = h.repo; rel = h.rest; } }
    // Verglichen wird der Pfad ohne Vorsilbe (auch bei einer unbekannten – dann gilt der Pfad, wie resolveRefs ihn liest)
    const file = s.repo ? s.path : path;
    const keep = (res: ResolvedRef) => !hint || res.repo?.repo_id === hint.repo_id || (!res.pinned && (!res.repo || res.also.some((a) => a.repo_id === hint!.repo_id)));
    const scored = refs.map((r, i) => ({ r, res: resolved[i], score: keep(resolved[i]) ? pathScore(file, resolved[i].path) : 0 })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
    const best = scored.length ? scored[0].score : 0;
    // Genaue Treffer und der engste Ordner zählen; fragt man nach einem Ordner, kommen alle Bausteine darin
    const picked = best >= 100 ? scored.filter((x) => x.score === best || x.score >= 1000) : scored;
    const seen = new Set<string>();
    const hits = picked.filter((x) => !seen.has(x.r.it.id) && !!seen.add(x.r.it.id)).slice(0, best >= 100 ? 3 : 8);
    text.push(`## ${multi && hint && rel ? qualifyRef(hint.alias, rel) : path}`);
    const fileRepo = multi && hint ? { repo: hint.full_name, alias: hint.alias } : {};
    if (!hits.length) {
      // Kein Baustein verweist darauf – vielleicht wird die Datei irgendwo erwähnt
      const q = normPath(path);
      const mentions: string[] = [];
      for (const { board, items } of loaded) {
        for (const it of Object.values(items)) {
          if (mentions.length >= 3) break;
          if (it.type !== 'line' && q && searchText(it).includes(q)) mentions.push(`“${nameOf(it)}” [${it.id} · ${board.name}]`);
        }
      }
      text.push(`No building block on the board refers to this file.${mentions.length ? ` Mentioned in: ${mentions.join(' · ')}.` : ''}` +
        ' If you know what it belongs to, add the path to the building block in its code reference field (update_items with props).');
      data.push({ path, ...fileRepo, matches: [], mentions });
      continue;
    }
    const matches: Record<string, unknown>[] = [];
    const activeIds = new Map(repos.map((x) => [x.repo_id, x.alias]));
    for (const { r, res, score } of hits) {
      const { it, board, kind } = r;
      const items = loaded.find((l) => l.board.id === board.id)!.items;
      const e = entryOf(it, board, r.origin, st, kind, now);
      const frame = Object.values(items).find((f) => f.type === 'frame' && f.id !== it.id && insideFrame(it, f));
      const conns = connectionsOf(it, items, st) as unknown as Conn[];
      // Regeln und Entscheidungen: verbunden oder im selben Rahmen
      const ruleIds = new Set<string>();
      for (const c of conns) if (c.other && ['hint', 'decision'].includes(String(items[c.other.id]?.data.role))) ruleIds.add(c.other.id);
      if (frame) for (const x of Object.values(items)) if (['hint', 'decision'].includes(String(x.data.role)) && insideFrame(x, frame)) ruleIds.add(x.id);
      const rules = [...ruleIds].map((id) => items[id]).filter(Boolean).map((x) => {
        const k = findKind(st, x.data.role)!;
        // Stand einer Entscheidung: Auswahl-Wert der Vorlage („entschieden“) als englischer Text
        const raw = typeof x.data.props?.state === 'string' ? x.data.props.state : '';
        const state = raw ? ` (${k.fields.find((f) => f.id === 'state')?.type === 'select' ? optionText(BRIEF_LANG, raw) : raw})` : '';
        const why = clip(x.data.props?.reason ?? x.data.desc, 120);
        return `${k.name} “${nameOf(x)}” [${x.id}]${state}${why ? ` – ${why}` : ''}`;
      });
      const tasks = all<{ id: string; title: string; status: string }>(
        `SELECT t.id, t.title, t.status FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE r.board_id = ? AND r.item_id = ? AND t.status != 'done'`, board.id, it.id,
      ).map((t) => {
        // Branch und Pull Request zur Aufgabe, falls GitHub verbunden ist. Ab zwei Repos: alle offenen (höchstens 4) mit Repo davor.
        type Br = { name: string; pr_number: number | null; pr_state: string | null; checks: string | null; repo_id: number };
        let branch: string | undefined;
        if (!multi && repos.length === active.length) {
          const br = get<Br>('SELECT name, pr_number, pr_state, checks, repo_id FROM github_branches WHERE team_id = ? AND task_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1', teamId, t.id);
          branch = br ? branchText(br) : undefined;
        } else {
          // Ab zwei Repos – und für KIs, wenn Repos gesperrt sind: nur Branches der (lesbaren) Repos im Projekt
          const brs = all<Br>('SELECT name, pr_number, pr_state, checks, repo_id FROM github_branches WHERE team_id = ? AND task_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC', teamId, t.id)
            .filter((b) => activeIds.has(b.repo_id)).slice(0, multi ? 4 : 1);
          if (brs.length === 1) branch = branchText(brs[0]);
          else if (brs.length) branch = brs.map((b) => `${activeIds.get(b.repo_id)}: ${branchText(b)}`).join('; ');
        }
        return { title: t.title, status: t.status, ...(branch ? { branch } : {}) };
      });
      // Gibt es die Pfade noch, und hat sich der Code seit der Prüfung geändert? (je Verweis im Repo, zu dem er gehört)
      const own = itemCodeRefs(st, it.data).map((x) => ({ ref: x.raw, repo: x.repo }));
      const stale = repoRefs(teamId, own, { ai: o.ai }).filter((x) => x.exists === false).map((x) => qualifyRef(x.alias, x.path));
      const vAt = typeof it.data.verified?.at === 'number' ? it.data.verified.at : 0;
      const changed = vAt ? codeChanges(teamId, own, vAt, { ai: o.ai }) : null;
      const working = marks.filter((m) => m.boardId === board.id && (!m.itemId || m.itemId === it.id || m.itemId === frame?.id)).map((m) => markLine(m));
      text.push(`${score >= 1000 ? 'Belongs to' : score >= 100 ? 'Inside the building block' : 'Contains'}: ${kind.name} ${line(e, boardNames).slice(2)} (${r.field}: ${r.path}${multi && res.repo ? ` · repo ${res.repo.alias}` : ''})`);
      if (multi && res.exists === true && res.repo) {
        const where = [res.repo, ...res.also];
        text.push(where.length > 1 && !res.pinned
          ? `  In the code: exists in ${where.map((x) => x.alias).join(', ')} – write ${where.map((x) => qualifyRef(x.alias, res.path)).join(' or ')} to be sure`
          : `  In the code: exists in ${res.repo.alias}`);
      }
      if (frame) text.push(`  Frame: “${clip(frame.data.title, 90) ?? nameOf(frame)}”${clip(frame.data.desc, 140) ? ` – ${clip(frame.data.desc, 140)}` : ''}`);
      if (conns.length) {
        text.push(`  Connections: ${conns.slice(0, 10).map((c) => `${c.direction === 'out' ? '→' : '←'} ${c.relation ?? c.label ?? 'connected'} “${c.other?.name ?? '?'}”${c.other?.role ? ` (${c.other.role})` : ''}`).join(' · ')}`);
      }
      if (rules.length) text.push(`  Rules and decisions: ${rules.slice(0, 6).join(' · ')}`);
      if (tasks.length) text.push(`  Open tasks: ${tasks.slice(0, 6).map((t) => `“${t.title}” (${t.status}${t.branch ? ` · ${t.branch}` : ''})`).join(' · ')}`);
      if (changed) text.push(`  Code changed since verification: ${plural(changed.commits, 'commit', 'commits')} (${changed.files.join(', ')}) – the description may be outdated.`);
      if (stale.length) text.push(`  Dangling reference: ${stale.join(', ')} ${stale.length === 1 ? 'does' : 'do'} not exist in the code (anymore).`);
      if (working.length) text.push(`  Being worked on right now: ${working.join('; ')}`);
      matches.push({
        ...e, kind: kind.name, field: r.field, ref: r.path, ...(multi && { repo: res.repo?.full_name ?? null, alias: res.repo?.alias ?? null }), exact: score >= 1000,
        ...(frame ? { frame: { id: frame.id, title: nameOf(frame) } } : {}),
        connections: conns, rules, openTasks: tasks, working, ...(changed ? { codeChangedSinceVerification: changed } : {}), ...(stale.length ? { missingPaths: stale } : {}),
      });
    }
    data.push({ path, ...fileRepo, matches });
  }
  text.push('', 'Unverified content isn\'t reliable. If you learn something important about this file (a pitfall, a rule), record it as a hint on the building block.');
  return { text: text.join('\n'), data: { files: data, ...(o.repo && !asked && { unknownRepo: o.repo }) } };
}

/**
 * Alle Entscheidungen des Teams (Elemente der Art „Entscheidung“) mit Stand, Begründung und dem, was sie betreffen:
 * Elemente, die per Pfeil mit ihnen verbunden sind oder im selben Rahmen liegen – samt deren Code-Pfaden.
 * `check` ist hier die Kennung aus checkOf() – die Übersicht in der App übersetzt sie.
 */
export function teamDecisions(teamId: string): DecisionEntry[] {
  const st = getStructure(teamId).structure;
  const now = Date.now();
  const out: DecisionEntry[] = [];
  // Ab zwei Repos steht das Repo einer Code-Karte vor ihrem Pfad (owner/name:pfad) – sonst wären gleichnamige Pfade nicht zu unterscheiden
  const multi = reposOf(teamId).length > 1;
  const codeOf = (data: Record<string, any>) => (multi ? itemCodeRefs(st, data).map((r) => (r.repo ? `${r.repo}:${r.raw}` : r.raw)) : itemCodePaths(st, data)).slice(0, 6);
  for (const { board, items, origins } of load(teamId)) {
    const list = Object.values(items);
    const lines = list.filter((l) => l.type === 'line' && l.data.from && l.data.to);
    const frames = list.filter((f) => f.type === 'frame');
    for (const it of list) {
      if (it.data.role !== 'decision') continue;
      const p = (it.data.props && typeof it.data.props === 'object' ? it.data.props : {}) as Record<string, unknown>;
      const raw = String(p.state ?? '').trim().toLowerCase();
      const ids = new Set<string>();
      for (const l of lines) {
        if (l.data.from === it.id) ids.add(l.data.to);
        else if (l.data.to === it.id) ids.add(l.data.from);
      }
      const frame = frames.filter((f) => insideFrame(it, f)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (frame) {
        for (const x of list) {
          if (x.id !== it.id && x.type !== 'line' && x.type !== 'frame' && typeof x.data.role === 'string' && !OWN_SECTION.has(x.data.role) && insideFrame(x, frame)) ids.add(x.id);
        }
      }
      const related = [...ids].map((id) => items[id]).filter((x) => x && x.type !== 'line' && x.type !== 'frame').slice(0, 8)
        .map((x) => ({ id: x.id, name: nameOf(x), kind: findKind(st, x.data.role)?.name ?? '', code: codeOf(x.data) }));
      const name = nameOf(it);
      const about = clip(it.data.desc, 500) ?? (it.data.title && typeof it.data.text === 'string' ? clip(it.data.text, 500) : undefined);
      out.push({
        id: it.id, boardId: board.id, boardName: board.name, name,
        state: raw === 'offen' || raw === 'entschieden' || raw === 'verworfen' ? raw : '',
        reason: clip(p.reason, 800) ?? '', date: typeof p.date === 'string' ? p.date.slice(0, 10) : '',
        about: about && about !== name ? about : '', check: checkOf(it, origins.get(it.id), st, now), updatedAt: origins.get(it.id)?.at ?? null, related,
      });
    }
  }
  const rank = { offen: 0, '': 1, entschieden: 2, verworfen: 3 } as const;
  return out.sort((a, b) => rank[a.state] - rank[b.state] || (b.date || '').localeCompare(a.date || '') || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/**
 * Alle Code-Verweise des Teams: welcher Baustein auf welchem Board auf welchen Pfad zeigt. Für die Code-Landkarte.
 * `lang`: Sprache für die Art von Karten ohne Art aus der Struktur (Code-Karte, Link, Notiz mit Link).
 */
export function teamCodeRefs(teamId: string, lang?: string | null): TeamCodeRef[] {
  // Art-Namen in der Sprache der Anfrage („Modul“ statt „Module“) – eigene Namen des Teams bleiben, wie sie sind
  const st = getStructure(teamId, lang ?? undefined).structure;
  const loaded = load(teamId);
  const out: TeamCodeRef[] = codeRefs(st, loaded).map((r) => ({
    path: cleanPath(r.path), raw: r.path, hint: null, itemId: r.it.id, name: nameOf(r.it), kind: r.kind.name, boardId: r.board.id, boardName: r.board.name,
    verified: typeof r.it.data.verified?.at === 'number',
  }));
  // Code-Karten (aus der Repo-Ansicht aufs Board gelegt) zählen auch: Sie zeigen ebenfalls auf eine Datei oder einen Ordner.
  // Ebenso Links auf eine Datei oder einen Ordner im verbundenen Repo (…/blob/main/server/auth.ts) – an Link-Karten und im Link-Feld.
  // Das Repo der Karte bzw. des Links ist ein Hinweis für die Auflösung; Links unter einem früheren Namen des Repos zählen mit.
  const bases: [base: string, repo: string][] = [];
  for (const r of reposOf(teamId)) {
    for (const name of [r.full_name, ...r.former.filter((f) => f.includes('/'))]) bases.push([`${repoUrl({ full_name: name })}/`.toLowerCase(), r.full_name]);
  }
  const linkRef = (url: unknown): { path: string; hint: string | null } => {
    if (typeof url !== 'string') return { path: '', hint: null };
    const low = url.toLowerCase();
    const base = bases.find(([b]) => low.startsWith(b));
    const m = base ? /^(?:blob|tree)\/[^/]+\/([^?#]+)/.exec(url.slice(base[0].length)) : null;
    if (!m) return { path: '', hint: null };
    let path: string;
    try { path = cleanPath(decodeURIComponent(m[1])); } catch { path = cleanPath(m[1]); }
    return { path, hint: base![1] };
  };
  for (const { board, items } of loaded) {
    for (const it of Object.values(items)) {
      const code = (it.data as { code?: { path?: unknown; repo?: unknown } }).code;
      const raw = code?.path;
      let ref = typeof raw === 'string' && cleanPath(raw) ? { path: cleanPath(raw), hint: typeof code?.repo === 'string' && code.repo ? code.repo : null } : { path: '', hint: null as string | null };
      if (!ref.path) ref = linkRef((it.data as { url?: unknown }).url);
      if (!ref.path) ref = linkRef((it.data as { link?: unknown }).link);
      const path = ref.path;
      if (!path || out.some((o) => o.itemId === it.id && o.path === path)) continue;
      const fallback = typeof raw === 'string' ? 'api:codeRefKind.codeCard' : it.type === 'link' ? 'api:codeRefKind.link' : 'api:codeRefKind.noteWithLink';
      out.push({
        path, raw: typeof raw === 'string' && cleanPath(raw) ? raw.trim() : path, hint: ref.hint,
        itemId: it.id, name: nameOf(it), kind: findKind(st, it.data.role)?.name ?? tr(lang, fallback), boardId: board.id, boardName: board.name, verified: typeof it.data.verified?.at === 'number',
      });
    }
  }
  return out;
}
/** Ein Code-Verweis der Boards, wie teamCodeRefs ihn liefert: `raw` wie geschrieben, `hint` das Repo einer Code-Karte oder eines Links */
export type TeamCodeRef = Omit<CodeElementRef, 'exists' | 'raw' | 'repo' | 'alias'> & { raw: string; hint: string | null };

/**
 * Die Code-Verweise der Boards, aufgelöst nach der einen Regel (resolveRefs): je Verweis das Ergebnis in `res`. Ab zwei Repos
 * im Projekt tragen die Einträge zusätzlich `raw`, `repo` und `alias` – mit einem Repo sehen sie aus wie bisher. Mit `o.ai`
 * für Antworten an KIs (aiResolveRefs: gesperrte Repos gibt es nicht, Verweise hinein haben `res.hidden`).
 */
export function resolvedTeamRefs(teamId: string, lang?: string | null, o: { ai?: boolean } = {}): (Omit<CodeElementRef, 'exists'> & { res: ResolvedRef })[] {
  const refs = teamCodeRefs(teamId, lang);
  const active = reposOf(teamId);
  const inp = refs.map((r) => ({ ref: r.raw, repo: r.hint }));
  const res = o.ai ? aiResolveRefs(teamId, inp, active) : resolveRefs(teamId, inp, undefined, active);
  const multi = (o.ai ? active.filter((r) => r.repo_ai) : active).length > 1;
  return refs.map(({ raw, hint: _hint, ...r }, i) => ({ ...r, ...(multi && { raw, repo: res[i].repo?.full_name ?? null, alias: res[i].repo?.alias ?? null }), res: res[i] }));
}

/**
 * Die Projektkarte fürs Repo (PROJECT_MAP.md): das Briefing plus eine Übersicht „Datei → Baustein“. Wird erzeugt, nie von Hand bearbeitet.
 * Ab zwei Repos mit einer Spalte „Repo“; mit `o.repo` nur die Verweise dieses Repos (für die PROJECT_MAP.md in genau diesem Repo).
 * `o.ai` (Werkzeug get_project_map): ohne die Repos, die KIs nicht lesen dürfen – genannt werden sie nur als Zahl, `repo` auf
 * ein gesperrtes lehnt die Karte ab wie aiTarget.
 */
export function buildProjectMap(teamId: string, o: { repo?: string; ai?: boolean } = {}): string {
  const st = getStructure(teamId).structure;
  const loaded = load(teamId);
  const now = Date.now();
  const active = reposOf(teamId);
  const repos = o.ai ? active.filter((r) => r.repo_ai) : active;
  let only: RepoRow | undefined;
  if (o.repo) {
    const h = findRepo(repos, o.repo);
    if (!h || h === 'ambiguous') {
      const locked = o.ai ? findRepo(active, o.repo) : undefined;
      if (locked && locked !== 'ambiguous' && !locked.repo_ai) throw new GitHubError(403, 'server-errors:githubCode.repoAiOff', { name: o.repo });
      throw new GitHubError(404, 'server-errors:github.repoNotConnected');
    }
    only = h;
  }
  const multi = repos.length > 1;
  const raw = codeRefs(st, loaded);
  // Mit einem Repo und ohne Angabe genau wie bisher: der Pfad, wie er im Feld steht
  const paths = raw.map((r) => r.path);
  const res = multi || only ? (o.ai ? aiResolveRefs(teamId, paths, active) : resolveRefs(teamId, paths, undefined, active)) : [];
  const order = new Map(repos.map((r, i) => [r.repo_id, i]));
  const refs = raw.map((r, i) => ({ ...r, res: res[i] as ResolvedRef | undefined, path: res[i] ? res[i].path : r.path }))
    .filter((r) => !r.res?.hidden) // Verweise in für KIs gesperrte Repos fallen weg (nur mit o.ai gesetzt)
    .filter((r) => !only || !r.res || r.res.repo?.repo_id === only.repo_id || (!r.res.repo && !r.res.pinned))
    .sort((a, b) => (multi && !only ? (order.get(a.res?.repo?.repo_id ?? -1) ?? 999) - (order.get(b.res?.repo?.repo_id ?? -1) ?? 999) : 0) || a.path.localeCompare(b.path));
  const stamp = new Date(now).toISOString().slice(0, 16).replace('T', ' ');
  const out = [
    `<!-- Generated by Incuzio on ${stamp} UTC. Don't edit by hand: changes belong on the board, then generate it again. -->`,
    '',
    buildBriefing(teamId).text.replace(/^# Project briefing: ([^\n]*)/, (_m, name: string) => `# Project map: ${name}${only ? ` – repo ${only.alias} (${only.full_name})` : ''}`),
    '',
    `## File → building block (${refs.length})`,
  ];
  if (!refs.length) out.push('No building block has a code reference yet. Add paths in the field “Code path” or another code reference field – then this lists which file belongs to what.');
  else {
    const withRepo = multi && !only;
    out.push('', `|${withRepo ? ' Repo |' : ''} Path | Building block | Kind | Board | Verification |`, `|${withRepo ? '---|' : ''}---|---|---|---|---|`);
    const cell = (s: string) => s.replace(/\|/g, '\\|');
    for (const r of refs.slice(0, 400)) {
      out.push(`|${withRepo ? ` ${cell(r.res?.repo?.alias ?? '–')} |` : ''} \`${cell(r.path)}\` | ${cell(nameOf(r.it))} | ${cell(r.kind.name)} | ${cell(r.board.name)} | ${checkText(checkOf(r.it, r.origin, st, now)) ?? '–'} |`);
    }
    if (refs.length > 400) out.push('', `… and ${refs.length - 400} more.`);
  }
  const others = only ? repos.filter((r) => r.repo_id !== only!.repo_id) : [];
  if (others.length) out.push('', `Other repos of this project: ${others.map((r) => `${r.alias}${r.role ? ` (${roleEn(r.role)})` : ''}`).join(', ')}.`);
  // Für KIs gesperrte Repos höchstens als Zahl
  const hidden = active.length - repos.length;
  if (o.ai && only && hidden) {
    if (!others.length) out.push('');
    out.push(tr('en', 'server-errors:githubCode.hiddenForAi', { count: hidden }));
  }
  return `${out.join('\n')}\n`;
}
