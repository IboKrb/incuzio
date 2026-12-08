// „Hier arbeite ich gerade“: Menschen und KIs setzen eine sichtbare Markierung an einen Bereich,
// ein Element (meist einen Rahmen) oder eine Aufgabe. Sie verschwindet nach der gewählten Zeit von selbst. Andere sehen
// sie auf dem Board, an der Aufgabe und im Briefing; KIs bekommen beim Schreiben in einem markierten Bereich einen Hinweis.
// Markierungen sind ein Signal, keine Sperre: Niemand wird am Arbeiten gehindert.
import { nanoid } from 'nanoid';
import { all, get, run } from './db.ts';
import { api, auth, fail, me, param, requireMember, str } from './routes.ts';
import { notifyTeam } from './ws.ts';
import { tr } from './i18n.ts';
import type { WorkMark } from '../shared/types.ts';
import { DEFAULT_LANG } from '../shared/i18n-config.ts';

export const MARK_MINUTES = { min: 10, max: 480, default: 120 } as const;
const MAX_ACTIVE = 50;
const NOTE_MAX = 200;

/** Wer eine Markierung setzt: Person (App), KI einer Person (Chat, eigener Zugang) oder Team-Schlüssel (userId null). */
export interface MarkWho { userId: string | null; actor: string; ai: boolean }
export interface MarkTarget { boardId?: string | null; itemId?: string | null; taskId?: string | null }

const toMark = (r: any): WorkMark => ({
  id: r.id, boardId: r.board_id, itemId: r.item_id, taskId: r.task_id, actor: r.actor, userId: r.user_id, ai: !!r.ai,
  note: r.note, createdAt: r.created_at, expiresAt: r.expires_at,
});

/** Alle noch gültigen Markierungen eines Teams, die zuletzt gesetzten zuerst. */
export function activeMarks(teamId: string, now = Date.now()): WorkMark[] {
  return all<any>('SELECT * FROM work_marks WHERE team_id = ? AND expires_at > ? ORDER BY created_at DESC', teamId, now).map(toMark);
}

/** Gehört die Markierung derselben Person (bzw. demselben Schlüssel)? Anna und „Claude (Anna)“ gelten als dieselbe. */
export const sameWho = (m: { userId: string | null; actor: string }, who: { userId: string | null; actor: string }) =>
  m.userId && who.userId ? m.userId === who.userId : !m.userId && !who.userId && m.actor === who.actor;

/** Prüft das Ziel: Bereich und Element müssen zum Team gehören, die Aufgabe ebenso. Gibt einen Satz in `lang` zurück, wenn nicht. */
function checkTarget(teamId: string, t: MarkTarget, lang: string): string | null {
  if (!t.boardId && !t.taskId) return tr(lang, 'server-errors:marks.targetMissing');
  if (t.itemId && !t.boardId) return tr(lang, 'server-errors:marks.itemNeedsBoard');
  if (t.boardId && !get('SELECT 1 AS ok FROM boards WHERE id = ? AND team_id = ?', t.boardId, teamId)) return tr(lang, 'server-errors:marks.boardUnknown', { id: t.boardId });
  if (t.itemId && !get('SELECT 1 AS ok FROM items WHERE board_id = ? AND id = ?', t.boardId!, t.itemId)) return tr(lang, 'server-errors:marks.itemUnknown', { id: t.itemId });
  if (t.taskId && !get('SELECT 1 AS ok FROM tasks WHERE id = ? AND team_id = ?', t.taskId, teamId)) return tr(lang, 'server-errors:marks.taskUnknown', { id: t.taskId });
  return null;
}

/**
 * Setzt eine Markierung – oder verlängert und ändert die eigene am selben Ziel. Wirft einen Error mit einem Satz in
 * `lang`, wenn das Ziel nicht stimmt oder das Team schon zu viele Markierungen hat.
 */
export function setMark(teamId: string, who: MarkWho, target: MarkTarget, note: unknown, minutes?: unknown, lang: string = DEFAULT_LANG): WorkMark {
  const t = { boardId: target.boardId || null, itemId: target.itemId || null, taskId: target.taskId || null };
  const problem = checkTarget(teamId, t, lang);
  if (problem) throw new Error(problem);
  const text = typeof note === 'string' ? note.trim().slice(0, NOTE_MAX) : '';
  if (!text) throw new Error(tr(lang, 'server-errors:marks.noteRequired'));
  const n = Number(minutes ?? MARK_MINUTES.default);
  const mins = Number.isFinite(n) ? Math.min(MARK_MINUTES.max, Math.max(MARK_MINUTES.min, Math.round(n))) : MARK_MINUTES.default;
  const now = Date.now();
  run('DELETE FROM work_marks WHERE expires_at <= ?', now);
  const mine = all<any>(
    'SELECT * FROM work_marks WHERE team_id = ? AND board_id IS ? AND item_id IS ? AND task_id IS ?', teamId, t.boardId, t.itemId, t.taskId,
  ).map(toMark).find((m) => sameWho(m, who));
  if (mine) {
    run('UPDATE work_marks SET note = ?, expires_at = ?, actor = ?, ai = ? WHERE id = ?', text, now + mins * 60_000, who.actor, who.ai ? 1 : 0, mine.id);
  } else {
    if (get<{ n: number }>('SELECT COUNT(*) AS n FROM work_marks WHERE team_id = ?', teamId)!.n >= MAX_ACTIVE) {
      throw new Error(tr(lang, 'server-errors:marks.tooMany', { max: MAX_ACTIVE }));
    }
    run(
      'INSERT INTO work_marks (id, team_id, board_id, item_id, task_id, user_id, actor, ai, note, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      nanoid(12), teamId, t.boardId, t.itemId, t.taskId, who.userId, who.actor.slice(0, 80), who.ai ? 1 : 0, text, now, now + mins * 60_000,
    );
  }
  notifyTeam(teamId, 'marks');
  return activeMarks(teamId).find((m) => sameWho(m, who) && m.boardId === t.boardId && m.itemId === t.itemId && m.taskId === t.taskId)!;
}

/** Beendet eigene Markierungen (eine bestimmte oder alle). Gibt zurück, wie viele es waren. */
export function endMarks(teamId: string, who: { userId: string | null; actor: string }, markId?: string): number {
  const ended = activeMarks(teamId).filter((m) => sameWho(m, who) && (!markId || m.id === markId));
  for (const m of ended) run('DELETE FROM work_marks WHERE id = ?', m.id);
  if (ended.length) notifyTeam(teamId, 'marks');
  return ended.length;
}

const until = (ms: number) => new Date(ms).toISOString().slice(11, 16) + ' UTC';

/**
 * Eine Markierung in Worten (Sprache `lang`), z. B. „Claude (Anna) – Bereich „Technik“ · Rahmen „Login“ [id]: baut um
 * (bis 14:30 UTC)“. Eine Zahl statt der Sprache (so ruft `.map(markLine)` auf: mit dem Index) gilt als Standardsprache.
 */
export function markLine(m: WorkMark, langOrIndex: string | number = DEFAULT_LANG): string {
  const lang = typeof langOrIndex === 'string' ? langOrIndex : DEFAULT_LANG;
  const where: string[] = [];
  if (m.boardId) {
    const b = get<{ name: string }>('SELECT name FROM boards WHERE id = ?', m.boardId);
    where.push(tr(lang, 'server-errors:marks.lineBoard', { name: b?.name ?? m.boardId }));
  }
  if (m.itemId && m.boardId) {
    const it = get<{ type: string; data: string }>('SELECT type, data FROM items WHERE board_id = ? AND id = ?', m.boardId, m.itemId);
    const d = it ? JSON.parse(it.data) : {};
    const name = [d.title, d.name, d.text].find((v) => typeof v === 'string' && v.trim())?.trim().split('\n')[0].slice(0, 60) ?? m.itemId;
    where.push(it?.type === 'frame'
      ? tr(lang, 'server-errors:marks.lineFrame', { name, id: m.itemId })
      : tr(lang, 'server-errors:marks.lineItem', { name, id: m.itemId }));
  }
  if (m.taskId) {
    const t = get<{ title: string }>('SELECT title FROM tasks WHERE id = ?', m.taskId);
    where.push(tr(lang, 'server-errors:marks.lineTask', { title: t?.title ?? m.taskId, id: m.taskId }));
  }
  return tr(lang, 'server-errors:marks.line', { actor: m.actor, where: where.join(' · '), note: m.note, until: until(m.expiresAt) });
}

/**
 * Hinweis für eine KI, die gerade in einem Bereich geschrieben hat, in dem jemand anderes markiert hat – oder null.
 * Kein Verbot: Sie soll sich abstimmen, bevor sie dort Größeres umbaut.
 */
export function marksNotice(teamId: string, boardId: string | undefined, who: { userId: string | null; actor: string }, lang: string = DEFAULT_LANG): string | null {
  if (!boardId) return null;
  const others = activeMarks(teamId).filter((m) => m.boardId === boardId && !sameWho(m, who));
  if (!others.length) return null;
  return tr(lang, 'server-errors:marks.notice', { marks: others.slice(0, 3).map((m) => markLine(m, lang)).join('; ') });
}

// ───────── In der App ─────────

api.get('/teams/:teamId/marks', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ marks: activeMarks(teamId) });
});

api.post('/teams/:teamId/marks', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  const b = req.body ?? {};
  try {
    const mark = setMark(teamId, { userId: me(res).id, actor: me(res).display_name, ai: false },
      { boardId: str(b.boardId, 40) || null, itemId: str(b.itemId, 40) || null, taskId: str(b.taskId, 40) || null }, b.note, b.minutes, req.lang);
    res.json({ mark, marks: activeMarks(teamId) });
  } catch (err) {
    fail(400, (err as Error).message);
  }
});

// Die eigene Markierung beenden – Admins dürfen auch fremde entfernen (etwa wenn eine KI hängen geblieben ist)
api.delete('/teams/:teamId/marks/:id', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  const role = requireMember(teamId, res);
  const m = activeMarks(teamId).find((x) => x.id === param(req, 'id'));
  if (!m) fail(404, 'server-errors:marks.gone');
  if (m!.userId !== me(res).id && role === 'member') fail(403, 'server-errors:marks.othersOnlyAdmins');
  run('DELETE FROM work_marks WHERE id = ?', m!.id);
  notifyTeam(teamId, 'marks');
  res.json({ marks: activeMarks(teamId) });
});
