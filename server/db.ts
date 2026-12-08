import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/**
 * Datei der Datenbank im DATA_DIR. Neu heißt sie incuzio.db. Installationen aus der Zeit, als die App noch
 * Questboard hieß, haben questboard.db – gibt es die und noch keine incuzio.db, bleibt es bei der alten Datei,
 * damit nichts verloren geht. Umbenannt wird nichts (dazu gehören auch die -wal- und -shm-Dateien daneben).
 */
export function dbFileIn(dir: string): string {
  const current = path.join(dir, 'incuzio.db');
  const legacy = path.join(dir, 'questboard.db');
  return !fs.existsSync(current) && fs.existsSync(legacy) ? legacy : current;
}

/** Liegt neben incuzio.db noch eine questboard.db, wird die alte Datei nicht benutzt – dann ihr Pfad, sonst null. */
export function ignoredLegacyDb(dir: string): string | null {
  const legacy = path.join(dir, 'questboard.db');
  return dbFileIn(dir) !== legacy && fs.existsSync(legacy) ? legacy : null;
}

export const DB_FILE = dbFileIn(DATA_DIR);
const ignoredLegacy = ignoredLegacyDb(DATA_DIR);
if (ignoredLegacy) {
  console.warn(
    `[db] ${ignoredLegacy} wird nicht benutzt, weil incuzio.db existiert. Sollen die alten Daten gelten: Server anhalten, incuzio.db samt -wal/-shm umbenennen und neu starten.`,
  );
}
export const db = new DatabaseSync(DB_FILE);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    invite_code TEXT NOT NULL UNIQUE,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS team_members (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    job_roles TEXT NOT NULL DEFAULT '[]',
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (team_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_members_user ON team_members(user_id);

  CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'map',
    color TEXT NOT NULL DEFAULT 'yellow',
    description TEXT NOT NULL DEFAULT '',
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_boards_team ON boards(team_id);

  CREATE TABLE IF NOT EXISTS items (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    type TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    w REAL NOT NULL,
    h REAL NOT NULL,
    z REAL NOT NULL DEFAULT 0,
    data TEXT NOT NULL DEFAULT '{}',
    created_by TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (board_id, id)
  );

  CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    start_date TEXT,
    end_date TEXT,
    status TEXT NOT NULL DEFAULT 'planned',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sprints_team ON sprints(team_id);

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT REFERENCES boards(id) ON DELETE SET NULL,
    sprint_id TEXT REFERENCES sprints(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'backlog',
    priority TEXT NOT NULL DEFAULT 'medium',
    assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    label TEXT NOT NULL DEFAULT '',
    due_date TEXT,
    position REAL NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_team ON tasks(team_id);

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );
`);

type Param = string | number | bigint | null | Uint8Array;

const cache = new Map<string, StatementSync>();
function stmt(sql: string): StatementSync {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

export function get<T = any>(sql: string, ...params: Param[]): T | undefined {
  return stmt(sql).get(...params) as T | undefined;
}
export function all<T = any>(sql: string, ...params: Param[]): T[] {
  return stmt(sql).all(...params) as T[];
}
export function run(sql: string, ...params: Param[]) {
  return stmt(sql).run(...params);
}

let depth = 0;
/** Führt fn in einer Transaktion aus (verschachtelte Aufrufe laufen in der äußeren mit). */
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

// Abgelaufene Sitzungen aufräumen
run('DELETE FROM sessions WHERE expires_at < ?', Date.now());

// ───────── Erweiterungen (werden bei jedem Start geprüft und bei Bedarf nachgezogen) ─────────

db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_comments_item ON comments(board_id, item_id);

  CREATE TABLE IF NOT EXISTS task_refs (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (task_id, board_id, item_id)
  );
  CREATE INDEX IF NOT EXISTS idx_task_refs_item ON task_refs(board_id, item_id);

  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT,
    user_id TEXT,
    actor TEXT NOT NULL,
    category TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    meta TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_activity_team ON activity(team_id, id);

  -- Ereignisse auf dem Zeitstrahl: Meilensteine und Termine (mit optionalem Enddatum)
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    end_date TEXT,
    kind TEXT NOT NULL DEFAULT 'milestone',
    color TEXT NOT NULL DEFAULT 'purple',
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_team ON events(team_id, date);

  CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
`);

function addColumn(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}
db.exec(`
  CREATE TABLE IF NOT EXISTS ai_chats (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_chats_board ON ai_chats(board_id, updated_at);

  -- Eine Zeile je Nachricht an die Claude-API (role user/assistant) oder je Hinweis für die Anzeige (role note).
  -- skip = 1: wird angezeigt, aber nicht mehr an die API geschickt.
  CREATE TABLE IF NOT EXISTS ai_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '[]',
    user_id TEXT,
    meta TEXT NOT NULL DEFAULT '{}',
    skip INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_messages_chat ON ai_messages(chat_id, id);

  -- Papierkorb: Was über die API gelöscht wird, liegt hier 30 Tage und lässt sich zurückholen.
  -- batch fasst zusammen, was in einem Aufruf gelöscht wurde.
  CREATE TABLE IF NOT EXISTS trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    batch TEXT NOT NULL,
    item TEXT NOT NULL,
    actor TEXT NOT NULL,
    deleted_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_trash_board ON trash(board_id, deleted_at);
  CREATE INDEX IF NOT EXISTS idx_trash_batch ON trash(batch);
`);

// Kommentare, die nicht von einem Konto stammen (API): Name des Absenders
addColumn('comments', 'author', 'TEXT');
// API-Schlüssel dürfen nur löschen, wenn ein Admin es für genau diesen Schlüssel erlaubt hat
addColumn('api_tokens', 'can_delete', 'INTEGER NOT NULL DEFAULT 0');
addColumn('teams', 'claude_key', 'TEXT');
addColumn('teams', 'claude_model', 'TEXT');
addColumn('teams', 'discord_webhook', 'TEXT');
addColumn('teams', 'discord_events', `TEXT NOT NULL DEFAULT '["tasks","sprints","comments","boards","members"]'`);

// ───────── Aufgaben-Verlauf, Herkunft und Struktur: nur Ergänzungen, nichts wird umgebaut ─────────

// Aufgaben-Verlauf: wann angefangen, wann erledigt (geschätzt, wenn aus der Zeit vor der Aufzeichnung), Aufwand in Punkten
addColumn('tasks', 'started_at', 'INTEGER');
addColumn('tasks', 'done_at', 'INTEGER');
addColumn('tasks', 'done_guess', 'INTEGER NOT NULL DEFAULT 0');
addColumn('tasks', 'effort', 'INTEGER');
db.exec(`
  CREATE TABLE IF NOT EXISTS task_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    user_id TEXT,
    actor TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_task_history_team ON task_history(team_id, at);
  CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history(task_id);
`);

// Herkunft von Board-Elementen: wann und von wem der Inhalt zuletzt geändert wurde (Verschieben zählt nicht)
addColumn('items', 'content_at', 'INTEGER');
addColumn('items', 'content_by', 'TEXT');
addColumn('items', 'content_actor', 'TEXT');

// Struktur eines Teams: Element-Arten mit Feldern, Verbindungs-Arten, Status – fehlt die Zeile, gilt die Standardstruktur
db.exec(`
  CREATE TABLE IF NOT EXISTS structures (
    team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT,
    updated_at INTEGER NOT NULL
  );
`);

// ───────── Eigener KI-Zugang pro Person: nur neue Tabellen ─────────

// KIs, die sich über OAuth registriert haben (Claude Code, claude.ai …), ihre Verbindungen zu Person und Team und die
// Schlüssel dazu (nur als Prüfsumme). Trennt jemand eine Verbindung, verschwinden ihre Schlüssel mit – sonst nichts.
db.exec(`
  CREATE TABLE IF NOT EXISTS oauth_clients (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    secret_hash TEXT,
    auth_method TEXT NOT NULL DEFAULT 'none',
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS ai_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    client_name TEXT NOT NULL,
    label TEXT NOT NULL,
    can_delete INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_ai_connections_team ON ai_connections(team_id);
  CREATE TABLE IF NOT EXISTS oauth_tokens (
    hash TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL REFERENCES ai_connections(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_oauth_tokens_connection ON oauth_tokens(connection_id);
`);
// Projekt-Briefing: worum es im Projekt geht – steht oben im Briefing für KIs
addColumn('teams', 'description', "TEXT NOT NULL DEFAULT ''");
// Statistik pro Person: Team-Einstellung, standardmäßig an. Aus = nur Team-Zahlen, auch für KIs.
addColumn('teams', 'stats_per_person', 'INTEGER NOT NULL DEFAULT 1');

// „Hier arbeite ich gerade“: Markierungen an Bereich, Element oder Aufgabe, die von selbst ablaufen
db.exec(`
  CREATE TABLE IF NOT EXISTS work_marks (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT,
    item_id TEXT,
    task_id TEXT,
    user_id TEXT,
    actor TEXT NOT NULL,
    ai INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_work_marks_team ON work_marks(team_id, expires_at);
`);

// Regeln für KI-Änderungen: Protokoll jeder KI-Änderung mit Stand vorher/nachher (für Tagesübersicht und
// Rückgängig) und Vorschläge für große Umbauten, die erst nach dem OK eines Menschen ausgeführt werden
db.exec(`
  CREATE TABLE IF NOT EXISTS ai_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    batch TEXT NOT NULL,
    kind TEXT NOT NULL,
    board_id TEXT,
    target_id TEXT NOT NULL,
    before TEXT,
    after TEXT,
    actor TEXT NOT NULL,
    user_id TEXT,
    tool TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    reviewed_by TEXT,
    reviewed_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_changes_team ON ai_changes(team_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_ai_changes_target ON ai_changes(target_id);
  CREATE TABLE IF NOT EXISTS ai_proposals (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL,
    actor TEXT NOT NULL,
    user_id TEXT,
    tool TEXT,
    summary TEXT NOT NULL,
    reasons TEXT NOT NULL,
    ops TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    reviewed_by TEXT,
    reviewed_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_proposals_team ON ai_proposals(team_id, status);
`);
// Protokoll und entschiedene Vorschläge nach 30 Tagen aufräumen – die Inhalte selbst bleiben auf dem Board
run('DELETE FROM ai_changes WHERE created_at < ?', Date.now() - 30 * 86_400_000);
run("DELETE FROM ai_proposals WHERE status != 'open' AND created_at < ?", Date.now() - 30 * 86_400_000);

// Abgelaufene Schlüssel aufräumen (die Verbindungen bleiben)
run('DELETE FROM oauth_tokens WHERE expires_at < ?', Date.now());

// ───────── GitHub-Anbindung: nur neue Tabellen und eine neue Spalte ─────────

// Aufgaben bekommen eine kurze Nummer je Team (#12) – für Branch-Namen wie qb-12-login. Bestehende werden nach
// Anlagedatum durchnummeriert; an den Aufgaben selbst ändert sich sonst nichts.
addColumn('tasks', 'num', 'INTEGER');
for (const t of db.prepare('SELECT DISTINCT team_id FROM tasks WHERE num IS NULL').all() as { team_id: string }[]) {
  let n = (db.prepare('SELECT COALESCE(MAX(num), 0) AS n FROM tasks WHERE team_id = ?').get(t.team_id) as { n: number }).n;
  const set = db.prepare('UPDATE tasks SET num = ? WHERE id = ?');
  for (const row of db.prepare('SELECT id FROM tasks WHERE team_id = ? AND num IS NULL ORDER BY created_at, id').all(t.team_id) as { id: string }[]) set.run(++n, row.id);
}

/** Gibt einer frisch angelegten Aufgabe die nächste Nummer ihres Teams. */
export function numberTask(teamId: string, taskId: string): number {
  const n = (db.prepare('SELECT COALESCE(MAX(num), 0) AS n FROM tasks WHERE team_id = ?').get(teamId) as { n: number }).n + 1;
  db.prepare('UPDATE tasks SET num = ? WHERE id = ? AND num IS NULL').run(n, taskId);
  return n;
}

// Verbindung eines Teams zu einer Installation der GitHub App, die freigegebenen Repos (mit Dateiliste des Hauptzweigs,
// keine Inhalte), Branches mit Pull-Request-Stand und welche Dateien sich wann geändert haben (für „Code seit Prüfung
// geändert“ und das Wärmebild).
db.exec(`
  CREATE TABLE IF NOT EXISTS github_installs (
    team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    installation_id INTEGER NOT NULL,
    account TEXT NOT NULL,
    ai_access INTEGER NOT NULL DEFAULT 1,
    auto_status INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_github_installs_inst ON github_installs(installation_id);
  CREATE TABLE IF NOT EXISTS github_repos (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    repo_id INTEGER NOT NULL,
    full_name TEXT NOT NULL,
    default_branch TEXT NOT NULL DEFAULT 'main',
    private INTEGER NOT NULL DEFAULT 1,
    head_sha TEXT,
    tree TEXT,
    tree_truncated INTEGER NOT NULL DEFAULT 0,
    tree_at INTEGER,
    PRIMARY KEY (team_id, repo_id)
  );
  CREATE TABLE IF NOT EXISTS github_branches (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    repo_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    sha TEXT,
    ahead INTEGER,
    behind INTEGER,
    compared_sha TEXT,
    pr_number INTEGER,
    pr_state TEXT,
    pr_title TEXT,
    pr_url TEXT,
    checks TEXT,
    task_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    merged_at INTEGER,
    deleted_at INTEGER,
    PRIMARY KEY (team_id, repo_id, name)
  );
  CREATE TABLE IF NOT EXISTS github_file_changes (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    repo_id INTEGER NOT NULL,
    path TEXT NOT NULL,
    sha TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_github_file_changes ON github_file_changes(team_id, at);
`);
// Code-Landkarte: der Graph eines Repos – Dateien, wer wen benutzt, Funktionen, Tabellen. Keine Inhalte.
db.exec(`
  CREATE TABLE IF NOT EXISTS github_codemap (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    repo_id INTEGER NOT NULL,
    sha TEXT,
    graph TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    error TEXT,
    at INTEGER NOT NULL,
    PRIMARY KEY (team_id, repo_id)
  );
`);
// „Neu seit deinem letzten Besuch“: wann eine Person die Neuigkeiten ihres Teams zuletzt gelesen hat
db.exec(`
  CREATE TABLE IF NOT EXISTS team_visits (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seen_at INTEGER NOT NULL,
    PRIMARY KEY (team_id, user_id)
  );
`);
// Änderungs-Spuren nach einem halben Jahr aufräumen
run('DELETE FROM github_file_changes WHERE at < ?', Date.now() - 180 * 86_400_000);

// Bilder für Personen und Teams. Die App verkleinert sie vor dem Hochladen (256 px), deshalb liegen sie direkt in der
// Datenbank – so sind sie in jeder Sicherung dabei und brauchen keinen eigenen Ordner.
db.exec(`
  CREATE TABLE IF NOT EXISTS avatars (
    id TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
`);
addColumn('users', 'avatar', 'TEXT');
addColumn('teams', 'avatar', 'TEXT');
// Ohne Bild zeigt ein Team ein Icon auf seiner Farbe – oder, wenn beides leer ist, die Anfangsbuchstaben
addColumn('teams', 'icon', "TEXT NOT NULL DEFAULT ''");
addColumn('teams', 'color', "TEXT NOT NULL DEFAULT ''");

// Landkarten einzelner Branches („hineinschauen“): wie github_codemap, dazu die Dateiliste des Branches für den Abgleich.
// Je Repo bleiben nur die zuletzt angesehenen stehen (server/codemap.ts räumt auf).
db.exec(`
  CREATE TABLE IF NOT EXISTS github_codemap_branches (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    repo_id INTEGER NOT NULL,
    branch TEXT NOT NULL,
    sha TEXT,
    graph TEXT,
    tree TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    error TEXT,
    at INTEGER NOT NULL,
    used_at INTEGER NOT NULL,
    PRIMARY KEY (team_id, repo_id, branch)
  );
`);
// Auf welchem Branch eine Änderung ankam (leer = Hauptzweig) – für das Wärmebild eines Branches
addColumn('github_file_changes', 'branch', 'TEXT');

// ───────── Mehrere Repos je Projekt: nur neue Tabelle, Spalten und Index ─────────
// Einstellungen je Repo stehen in einer eigenen Tabelle: Sie bleiben stehen, wenn ein Repo kurz aus der Freigabe fällt
// (refreshRepos löscht dann nur die Zeile in github_repos). Fehlt eine Zeile, gilt das Repo als aktiv mit abgeleitetem Kurznamen.
// Nichts Bestehendes wird gelöscht oder umgeschrieben – einzige Ausnahme: das Haupt-Repo wird nachgetragen, wo es leer ist.
db.exec(`
  CREATE TABLE IF NOT EXISTS github_repo_settings (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    repo_id INTEGER NOT NULL,
    alias TEXT NOT NULL,
    role TEXT,
    about TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    ai_access INTEGER NOT NULL DEFAULT 1,
    former_names TEXT,
    updated_by TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (team_id, repo_id)
  );
  CREATE INDEX IF NOT EXISTS idx_github_file_changes_repo ON github_file_changes(team_id, repo_id, at);
`);
// alias: Kurzname, im Team eindeutig (^[a-z0-9][a-z0-9_-]{1,29}$) · role: frontend|backend|fullstack|mobile|infra|library|data|docs|other
// (NULL = keine) · about: ein Satz · active: gehört zum Projekt · ai_access: 0 = KIs dürfen dieses Repo nicht lesen ·
// former_names: JSON-Liste früherer voller Namen und Kurznamen (höchstens 8)
addColumn('github_installs', 'primary_repo_id', 'INTEGER');
// Zuletzt angesehen (Neubau nach einem Push nur für benutzte Karten) und eine kleine Zusammenfassung für die Übersicht (JSON)
addColumn('github_codemap', 'used_at', 'INTEGER');
addColumn('github_codemap', 'summary', 'TEXT');
// Haupt-Repo nachtragen: das, was bisher still galt (das alphabetisch erste Repo des Teams – nur Repos im Projekt)
run(`UPDATE github_installs SET primary_repo_id = (SELECT r.repo_id FROM github_repos r WHERE r.team_id = github_installs.team_id
     AND NOT EXISTS (SELECT 1 FROM github_repo_settings s WHERE s.team_id = r.team_id AND s.repo_id = r.repo_id AND s.active = 0)
     ORDER BY r.full_name COLLATE NOCASE LIMIT 1) WHERE primary_repo_id IS NULL`);

// ───────── Repos aus mehreren GitHub-Konten: nur neue Tabelle, Spalte und Index ─────────
// github_installs bleibt die Haupt-Installation eines Teams (mit den Team-Schaltern ai_access, auto_status, primary_repo_id);
// weitere Konten bzw. Organisationen stehen hier. github_repos.installation_id: NULL = über die Haupt-Installation freigegeben.
db.exec(`
  CREATE TABLE IF NOT EXISTS github_team_installs (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    installation_id INTEGER NOT NULL,
    account TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (team_id, installation_id)
  );
  CREATE INDEX IF NOT EXISTS idx_github_team_installs_inst ON github_team_installs(installation_id);
`);
addColumn('github_repos', 'installation_id', 'INTEGER');
// Die kleinen Spalten eines Repos ohne die Dateiliste: tree_truncated, tree_at und installation_id stehen in der Zeile HINTER
// der (oft megabytegroßen) Liste – um sie aus der Tabelle zu lesen, müsste SQLite durch alle Überlaufseiten der Liste gehen.
// Die Liste der Repos (github.ts, REPO_SQL) liest sie deshalb aus diesem Index. Nur ein neuer Index, keine Daten ändern sich.
db.exec(`CREATE INDEX IF NOT EXISTS idx_github_repos_list ON github_repos(team_id, repo_id, full_name, default_branch, private, head_sha,
  tree_truncated, tree_at, installation_id)`);

// ───────── Berichte: nur neue Tabellen ─────────
// Berichte sind eingefrorene Momentaufnahmen (Sprint-Bericht, Wochenstatus, Projektstand): Die Fakten werden beim
// Erstellen gespeichert und nie neu gerechnet. sprint_id bewusst ohne Fremdschlüssel – der Bericht überlebt den Sprint.
// Sprint-Schnappschüsse halten fest, welche Aufgaben beim Start und beim Abschluss eines Sprints darin lagen – für
// echte Sprint-Berichte („geplant / dazugekommen / herausgenommen“).
db.exec(`
  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT,
    subject TEXT,
    note TEXT NOT NULL DEFAULT '',
    note_by TEXT,
    note_at INTEGER,
    params TEXT NOT NULL DEFAULT '{}',
    facts TEXT NOT NULL,
    period_from TEXT,
    period_to TEXT,
    sprint_id TEXT,
    created_by TEXT,
    actor TEXT NOT NULL,
    via TEXT NOT NULL DEFAULT 'app',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_reports_team ON reports(team_id, created_at);

  CREATE TABLE IF NOT EXISTS sprint_snapshots (
    sprint_id TEXT NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    phase TEXT NOT NULL,
    tasks TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (sprint_id, phase)
  );
`);

// ───────── Notizbücher: nur neue Tabellen und eine neue Spalte ─────────
// Ein Bereich ist entweder eine freie Fläche (canvas, wie bisher – Standard für alle bestehenden Bereiche) oder ein
// Notizbuch (notebook) mit Seiten. Seiten haben Text in Markdown, eine Ebene darüber (parent_id, bis zu drei Ebenen) und
// eine Reihenfolge unter Geschwistern (position). version wächst mit jeder Änderung von Titel oder Text (Schutz beim
// gleichzeitigen Schreiben). Gelöschte Seiten bleiben mit deleted_at 30 Tage im Papierkorb; was in einem Zug gelöscht
// wurde (eine Seite samt Unterseiten), trägt dieselbe deleted_batch. page_versions hält frühere Fassungen fest – vor allem,
// damit sich eine von einer KI überschriebene Seite zurückholen lässt.
addColumn('boards', 'kind', "TEXT NOT NULL DEFAULT 'canvas'");
db.exec(`
  CREATE TABLE IF NOT EXISTS pages (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    parent_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    position REAL NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    content_by TEXT,
    content_actor TEXT,
    content_ai INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER,
    deleted_by TEXT,
    deleted_batch TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_pages_board ON pages(board_id, parent_id, position);
  CREATE INDEX IF NOT EXISTS idx_pages_team ON pages(team_id);
  CREATE TABLE IF NOT EXISTS page_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    actor TEXT,
    user_id TEXT,
    ai INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_page_versions_page ON page_versions(page_id, at);
`);
