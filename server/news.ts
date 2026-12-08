// „Neu seit deinem letzten Besuch“: eine persönliche Zusammenfassung für jede Person im Team.
// Gezählt wird, was andere seit dem letzten „Gelesen“ getan haben – aus dem Aktivitäts-Protokoll und, wenn GitHub
// verbunden ist, aus den Pushes auf den Hauptzweig. Die eigenen Änderungen zählen nicht – die der eigenen KI schon.
import { all, get, run } from './db.ts';
import { api, auth, me, param, requireMember } from './routes.ts';
import { activityTextOf } from './activity.ts';
import { reposOf } from './github.ts';
import type { Activity, TeamNews } from '../shared/types.ts';

const safeJson = (s: string): Record<string, any> => {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
};

export function markSeen(teamId: string, userId: string, now = Date.now()): void {
  run(
    `INSERT INTO team_visits (team_id, user_id, seen_at) VALUES (?, ?, ?)
     ON CONFLICT (team_id, user_id) DO UPDATE SET seen_at = excluded.seen_at`,
    teamId, userId, now,
  );
}

/** `lang`: Sprache für die Sätze in `latest` (die App baut sie ohnehin aus meta.i18n in ihrer Sprache neu). */
export function teamNews(teamId: string, userId: string, ownName: string, now = Date.now(), lang?: string | null): TeamNews {
  const empty: TeamNews = { since: null, total: 0, categories: [], boards: [], people: [], latest: [], code: null };
  const row = get<{ seen_at: number }>('SELECT seen_at FROM team_visits WHERE team_id = ? AND user_id = ?', teamId, userId);
  if (!row) {
    // Erster Besuch: Es gibt nichts „Neues“ – ab jetzt wird gezählt
    markSeen(teamId, userId, now);
    return empty;
  }
  const since = row.seen_at;
  // „Eigenes“ ist nur, was die Person selbst getan hat. Was ihre KI oder ihr API-Schlüssel in ihrem Namen getan hat
  // („Claude (Anna)“), zählt als Neuigkeit – genau das will man nach einer Pause wissen.
  const others = 'a.team_id = ? AND a.created_at > ? AND NOT (a.user_id IS NOT NULL AND a.user_id = ? AND a.actor = ?)';
  const args = [teamId, since, userId, ownName] as const;
  const categories = all<{ category: string; n: number }>(`SELECT a.category, COUNT(*) AS n FROM activity a WHERE ${others} GROUP BY a.category ORDER BY n DESC`, ...args)
    .map((c) => ({ category: c.category as TeamNews['categories'][number]['category'], count: c.n }));
  const boards = all<{ id: string; name: string; n: number }>(
    `SELECT a.board_id AS id, b.name, COUNT(*) AS n FROM activity a JOIN boards b ON b.id = a.board_id WHERE ${others} GROUP BY a.board_id ORDER BY n DESC LIMIT 6`, ...args,
  ).map((b) => ({ id: b.id, name: b.name, count: b.n }));
  const people = all<{ actor: string; n: number }>(`SELECT a.actor, COUNT(*) AS n FROM activity a WHERE ${others} GROUP BY a.actor ORDER BY n DESC LIMIT 6`, ...args)
    .map((p) => ({ name: p.actor, count: p.n }));
  const latest: Activity[] = all<any>(
    `SELECT a.*, u.color FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE ${others} ORDER BY a.id DESC LIMIT 6`, ...args,
  ).map((a) => {
    const meta = safeJson(a.meta);
    return {
      id: a.id, category: a.category, kind: a.kind, text: lang ? activityTextOf(lang, a.text, meta) : a.text, actor: a.actor,
      userId: a.user_id, color: a.color ?? null, boardId: a.board_id, meta, createdAt: a.created_at,
    };
  });
  const commits = get<{ n: number }>('SELECT COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND branch IS NULL', teamId, since)?.n ?? 0;
  const repos = commits ? reposOf(teamId) : [];
  let code: TeamNews['code'] = null;
  if (commits && repos.length > 1) {
    // Mehrere Repos im Projekt: Dateien je Repo (mit Kurznamen davor) und wie viele Commits jedes Repo bekam
    const alias = new Map(repos.map((r) => [r.repo_id, r.alias]));
    const files = all<{ repo_id: number; path: string }>(
      'SELECT repo_id, path, COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND branch IS NULL GROUP BY repo_id, path ORDER BY n DESC, path LIMIT 6', teamId, since,
    ).map((f) => (alias.has(f.repo_id) ? `${alias.get(f.repo_id)}:${f.path}` : f.path));
    const perRepo = new Map(all<{ repo_id: number; n: number }>(
      'SELECT repo_id, COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND branch IS NULL GROUP BY repo_id', teamId, since,
    ).map((r) => [r.repo_id, r.n]));
    code = { commits, files, repos: repos.filter((r) => perRepo.get(r.repo_id)).map((r) => ({ alias: r.alias, commits: perRepo.get(r.repo_id)! })) };
  } else if (commits) {
    const files = all<{ path: string }>('SELECT path, COUNT(DISTINCT sha) AS n FROM github_file_changes WHERE team_id = ? AND at > ? AND branch IS NULL GROUP BY path ORDER BY n DESC, path LIMIT 6', teamId, since).map((f) => f.path);
    code = { commits, files };
  }
  return {
    since, total: categories.reduce((n, c) => n + c.count, 0), categories, boards, people, latest, code,
  };
}

api.get('/teams/:teamId/news', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json(teamNews(teamId, me(res).id, me(res).display_name, Date.now(), req.lang));
});

api.post('/teams/:teamId/news/seen', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  markSeen(teamId, me(res).id);
  res.json({ ok: true });
});
