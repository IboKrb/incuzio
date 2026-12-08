// Gemeinsame Typen für Server und Client.

export const ITEM_TYPES = [
  'note', 'text', 'image', 'video', 'file', 'link', 'embed',
  'shape', 'line', 'draw', 'frame', 'checklist', 'entity',
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export interface Item {
  id: string;
  type: ItemType;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  data: Record<string, any>;
  by?: string | null;
}

export type ItemPatch = Partial<Pick<Item, 'x' | 'y' | 'w' | 'h' | 'z'>> & { data?: Record<string, any> };

export type Op =
  | { op: 'put'; item: Item }
  | { op: 'patch'; id: string; patch: ItemPatch }
  | { op: 'del'; id: string };

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  color: string;
  /** Adresse des Profilbilds (null = keins, dann zeigt die App die Anfangsbuchstaben auf der Farbe) */
  avatar: string | null;
}

export type TeamRole = 'owner' | 'admin' | 'member';

export interface Member {
  userId: string;
  username: string;
  displayName: string;
  color: string;
  avatar: string | null;
  role: TeamRole;
  jobRoles: string[];
  joinedAt: number;
}

/** So sieht ein Team aus: Bild, sonst Icon auf Farbe, sonst Anfangsbuchstaben */
export interface TeamLook {
  /** Name eines Icons aus der Auswahl der Bereichs-Icons ('' = keins) */
  icon: string;
  /** Farbton hinter dem Icon ('' = Standard) */
  color: string;
  /** Adresse des Team-Bilds (null = keins) */
  avatar: string | null;
}

export interface TeamSummary extends TeamLook {
  id: string;
  name: string;
  myRole: TeamRole;
  memberCount: number;
  boardCount: number;
  createdAt: number;
}

export interface Team extends TeamLook {
  id: string;
  name: string;
  /** Worum es im Projekt geht – steht oben im Briefing für KIs (leer = noch keine) */
  description: string;
  /** Statistik pro Person zeigen? Aus = alle (auch KIs) sehen nur Team-Zahlen */
  statsPerPerson: boolean;
  inviteCode: string;
  myRole: TeamRole;
  createdAt: number;
}

/** Höchstlänge der Projektbeschreibung eines Teams */
export const PROJECT_DESCRIPTION_MAX = 2000;

/** [type, x, y, w, h, color] – für die Mini-Vorschau auf den Bereichskarten */
export type PreviewRect = [string, number, number, number, number, string | null];

export interface Board {
  id: string;
  teamId: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  itemCount: number;
  preview: PreviewRect[];
  /** Art des Bereichs: freie Fläche (canvas) oder Notizbuch mit Seiten (notebook) */
  kind: BoardKind;
  /** Nur bei Notizbüchern: Zahl der Seiten und die ersten Seitentitel (für die Karte) */
  pageCount?: number;
  pageTitles?: string[];
}

export const TASK_STATUSES = ['backlog', 'todo', 'doing', 'review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const PRIORITIES = ['low', 'medium', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Task {
  id: string;
  teamId: string;
  boardId: string | null;
  sprintId: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  label: string;
  dueDate: string | null;
  position: number;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  /** Wann die Aufgabe zum ersten Mal in Arbeit ging (null = noch nie oder vor der Aufzeichnung) */
  startedAt: number | null;
  /** Wann sie erledigt wurde (null = nicht erledigt) */
  doneAt: number | null;
  /** Erledigt-Datum nur geschätzt (aus der Zeit vor der Aufzeichnung) */
  doneGuess: boolean;
  /** Aufwand in Punkten (1, 2, 3, 5, 8) oder null */
  effort: number | null;
  /** Kurze Nummer im Team (#12) – für Branch-Namen wie qb-12-login */
  num: number | null;
  /** Board-Elemente, die als Referenz an der Aufgabe hängen */
  refs: TaskRef[];
}

/** Aufwand einer Aufgabe in Punkten, wie bei Sprints üblich. */
export const EFFORTS = [1, 2, 3, 5, 8] as const;

export const SPRINT_STATUSES = ['planned', 'active', 'done'] as const;
export type SprintStatus = (typeof SPRINT_STATUSES)[number];

export interface Sprint {
  id: string;
  teamId: string;
  name: string;
  goal: string;
  startDate: string | null;
  endDate: string | null;
  status: SprintStatus;
  createdAt: number;
}

/** milestone = ein Tag (Release, Gründung), event = Termin, gern mit Zeitraum (Messe, Testphase) */
export const EVENT_KINDS = ['milestone', 'event'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Ereignis auf dem Zeitstrahl des Teams */
export interface TeamEvent {
  id: string;
  teamId: string;
  title: string;
  description: string;
  /** JJJJ-MM-TT */
  date: string;
  endDate: string | null;
  kind: EventKind;
  color: string;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface FileInfo {
  id: string;
  name: string;
  mime: string;
  size: number;
  url: string;
}

export interface Peer {
  cid: string;
  uid: string;
  name: string;
  color: string;
}

export interface AppConfig {
  signupMode: 'open' | 'invite';
  firstUser: boolean;
  maxUploadMb: number;
  /** Datenschutzerklärung (PRIVACY_URL, nur http/https) – null: nicht eingerichtet, die App zeigt keinen Link */
  privacyUrl: string | null;
  /** Impressum (IMPRINT_URL, nur http/https) – null: nicht eingerichtet */
  imprintUrl: string | null;
}

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string | null;
  site: string;
}

export const BOARD_TEMPLATES = ['blank', 'project', 'brainstorm', 'moodboard', 'gdd', 'level', 'sprint'] as const;
export type BoardTemplate = (typeof BOARD_TEMPLATES)[number];

// ───────── Notizbücher: Bereiche aus Seiten statt einer freien Fläche ─────────

/** canvas = freie Fläche mit Elementen (wie bisher), notebook = Notizbuch mit Seiten und Unterseiten */
export const BOARD_KINDS = ['canvas', 'notebook'] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];
/** Vorlagen für ein neues Notizbuch (Texte: server-content templates.notebook.*) */
export const NOTEBOOK_TEMPLATES = ['blank', 'ideas', 'meetings'] as const;
export type NotebookTemplate = (typeof NOTEBOOK_TEMPLATES)[number];
/** Vorlagen für eine neue Seite in der App (leer oder Besprechung mit Datum) */
export const PAGE_TEMPLATES = ['blank', 'meeting', 'table'] as const;
export type PageTemplate = (typeof PAGE_TEMPLATES)[number];

export const PAGE_LIMITS = {
  /** Zeichen im Titel bzw. im Text (Markdown) einer Seite */
  title: 200, body: 100_000,
  /** Seiten je Notizbuch (ohne Papierkorb) */
  perNotebook: 1000,
  /** Ebenen: Seite, Unterseite, Unter-Unterseite */
  depth: 3,
  /** Seiten je Aufruf beim Anlegen (KI) und Treffer bei der Suche */
  createPerCall: 20, searchHits: 30,
  /** Tage im Papierkorb, gespeicherte Fassungen je Seite */
  trashDays: 30, versions: 50,
  /** Text, den Werkzeuge der KI höchstens auf einmal zurückgeben */
  toolText: 40_000,
} as const;

/** Eine Seite in der Seitenliste – ohne Text. */
export interface PageInfo {
  id: string;
  boardId: string;
  parentId: string | null;
  title: string;
  position: number;
  /** Stand für den Schutz beim gleichzeitigen Schreiben – wächst mit jeder Änderung von Titel oder Text */
  version: number;
  createdAt: number;
  updatedAt: number;
  /** Wer Titel oder Text zuletzt geändert hat (Name wie im Protokoll) */
  changedBy: string | null;
  /** Zuletzt von einer KI oder einem Skript geändert */
  changedByAi: boolean;
}

/** Eine Seite mit Text (Markdown) und dem, was mit ihr verknüpft ist. */
export interface PageDoc extends PageInfo {
  body: string;
  /** Aufgaben, die mit dieser Seite verknüpft sind */
  tasks: { id: string; num: number | null; title: string; status: TaskStatus }[];
  /** Seiten und Board-Elemente, die auf diese Seite zeigen */
  backlinks: PageBacklink[];
}

export interface PageBacklink {
  kind: 'page' | 'item';
  boardId: string;
  boardName: string;
  id: string;
  title: string;
}

/** Ein Treffer der Suche über Seiten */
export interface PageHit {
  id: string;
  boardId: string;
  boardName: string;
  title: string;
  /** Ausschnitt um den ersten Treffer im Text (ohne Markdown-Zeichen) */
  snippet: string;
  /** Pfad aus übergeordneten Seiten, z. B. „Besprechungen › Dezember“ */
  path: string;
}

/** Eine gelöschte Seite im Papierkorb (mit ihren Unterseiten) */
export interface PageTrashEntry {
  id: string;
  title: string;
  /** Zahl der Unterseiten, die mit ihr gelöscht wurden */
  children: number;
  deletedAt: number;
  deletedBy: string;
  restoreUntil: number;
}

/** Eine frühere Fassung einer Seite */
export interface PageVersion {
  id: number;
  title: string;
  /** nur in der Einzelansicht */
  body?: string;
  actor: string | null;
  ai: boolean;
  at: number;
}

/** Vorschläge für Rollen im Team – frei erweiterbar */
export const JOB_ROLE_SUGGESTIONS = [
  'Projektleitung', 'Planung', 'Programmierung', 'Design', 'UI/UX', 'Text & Inhalte', 'Marketing', 'Recherche', 'QA', 'Produktion',
  'Game Design', 'Level Design', '2D Art', '3D Art', 'Animation', 'Sound', 'Musik', 'Story',
];

// ───────── Details, Threads, Verknüpfungen ─────────

/** Ein Board-Element, das an einer Aufgabe als Referenz hängt. */
export interface TaskRef {
  boardId: string;
  boardName: string;
  /** ID des Elements – bei type 'page' die ID einer Seite im Notizbuch */
  itemId: string;
  type: ItemType | 'page';
  title: string;
  fileId: string | null;
  src: string | null;
}

export interface ThreadComment {
  id: string;
  userId: string | null;
  name: string;
  color: string;
  text: string;
  createdAt: number;
}

export interface ItemThread {
  comments: ThreadComment[];
  tasks: { id: string; title: string; status: TaskStatus; assigneeId: string | null }[];
  /** Wer das Element angelegt und wer den Inhalt zuletzt geändert hat (Verschieben zählt nicht) */
  origin?: { createdBy: string | null; changedBy: string | null; changedAt: number | null };
  /** Code-Verweise des Elements (aus Feldern vom Typ Code-Verweis): gibt es die Datei noch, und hat sich ihr Code seit der Prüfung geändert? */
  code?: { refs: CodeRefInfo[]; changed: { commits: number; files: string[] } | null };
}

// ───────── Aktivität & Integrationen ─────────

export const ACTIVITY_CATEGORIES = ['tasks', 'sprints', 'comments', 'boards', 'items', 'members'] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

export interface Activity {
  id: number;
  category: ActivityCategory;
  kind: string;
  /** Fertiger Satz ohne den Namen davor, z. B. „hat die Aufgabe „X“ erledigt“ */
  text: string;
  actor: string;
  userId: string | null;
  color: string | null;
  boardId: string | null;
  meta: Record<string, any>;
  createdAt: number;
}

export interface ApiTokenInfo {
  id: string;
  name: string;
  /** Anfang des Schlüssels zum Wiedererkennen */
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  /** Darf dieser Schlüssel Elemente löschen (in den Papierkorb legen)? */
  canDelete: boolean;
}

/** Eine KI, die sich mit dem Konto einer Person verbunden hat (OAuth). */
export interface AiConnectionInfo {
  id: string;
  /** Kurzname für die Aktivität, z. B. „Claude“ */
  label: string;
  /** Wie sich die KI selbst nennt, z. B. „Claude Code (incuzio)“ */
  clientName: string;
  canDelete: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  owner: { id: string; name: string };
  /** Die eigene Verbindung (Admins sehen auch die der anderen) */
  mine: boolean;
}

/** „Hier arbeite ich gerade“: Markierung an einem Bereich, Element oder einer Aufgabe, die von selbst abläuft. */
export interface WorkMark {
  id: string;
  boardId: string | null;
  /** Element im Bereich (meist ein Rahmen); null = der ganze Bereich */
  itemId: string | null;
  taskId: string | null;
  /** Wer markiert hat, z. B. „Anna“ oder „Claude (Anna)“ */
  actor: string;
  userId: string | null;
  /** Von einer KI gesetzt */
  ai: boolean;
  note: string;
  createdAt: number;
  expiresAt: number;
}

// ───────── GitHub-Anbindung ─────────

/** Rollen eines Repos im Projekt (Anzeige: integrations:github.roles.*) */
export const REPO_ROLES = ['frontend', 'backend', 'fullstack', 'mobile', 'infra', 'library', 'data', 'docs', 'other'] as const;
export type RepoRole = (typeof REPO_ROLES)[number];

export interface GithubRepo {
  id: number;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  headSha: string | null;
  /** Zahl der Dateien im Hauptzweig (ohne ausgeblendete wie .env und Schlüssel); null = noch nicht gelesen */
  files: number | null;
  url: string;
  /** Kurzname für Verweise wie „api:server/auth.ts“ – im Team eindeutig, ändert sich nie von selbst */
  alias: string;
  role: RepoRole | null;
  /** Wofür das Repo da ist (ein Satz) */
  about: string | null;
  /** Haupt-Repo: Code-Verweise ohne Repo-Angabe und KIs ohne Angabe schauen zuerst hier */
  primary: boolean;
  /** Gehört zum Projekt (nur solche Repos werden eingelesen, gezeigt und abgeglichen) */
  active: boolean;
  /** wirksam: Team-Schalter UND Repo-Schalter */
  aiAccess: boolean;
  /** Installation, über die das Repo freigegeben ist (mehrere GitHub-Konten) */
  installationId?: number | null;
}

export interface GithubBranch {
  repoId: number;
  repo: string;
  name: string;
  sha: string | null;
  /** Commits vor und hinter dem Hauptzweig (null = noch nicht verglichen) */
  ahead: number | null;
  behind: number | null;
  pr: { number: number; state: 'open' | 'merged' | 'closed'; title: string; url: string } | null;
  /** Ergebnis der Tests zum letzten Stand */
  checks: 'success' | 'failure' | 'pending' | null;
  task: { id: string; num: number | null; title: string; status: TaskStatus } | null;
  url: string;
  createdAt: number;
  updatedAt: number;
  mergedAt: number | null;
  deleted: boolean;
}

/** Stand der GitHub-Anbindung eines Teams. */
export interface GithubStatus {
  /** Ist die GitHub App auf dem Server eingerichtet? Wenn nicht: welche Angaben fehlen oder unbrauchbar sind (nur Namen, keine Werte) */
  configured: boolean;
  missing: string[];
  invalid: string[];
  connected: { account: string; aiAccess: boolean; autoStatus: boolean; installUrl: string } | null;
  /** Die Repos im Projekt, Haupt-Repo zuerst */
  repos: GithubRepo[];
  /** Freigegeben, gehören aber nicht zum Projekt */
  otherRepos: GithubRepo[];
  /** Höchstens so viele Repos können zum Projekt gehören */
  maxRepos: number;
  /** Verbundene GitHub-Konten (Haupt-Konto zuerst) */
  accounts?: { installationId: number; account: string; repos: number }[];
}

/** Was das Board über einen Code-Verweis weiß. exists = null: unbekannt (kein Repo verbunden oder noch nicht gelesen). */
export interface CodeRefInfo {
  path: string;
  exists: boolean | null;
  url: string | null;
  repo: string | null;
  // Die folgenden Angaben gibt es nur bei mindestens zwei Repos im Projekt (außer problem/prefix)
  /** Der Verweis, wie er geschrieben steht (z. B. „api:server/auth.ts“) */
  raw?: string;
  /** Kurzname des Repos, in dem der Pfad gefunden wurde */
  alias?: string | null;
  /** Das Repo ist ausdrücklich genannt (Vorsilbe, Repo der Code-Karte oder Link) */
  pinned?: boolean;
  /** Weitere Repos (voller Name), in denen es den Pfad auch gibt – der Verweis ist mehrdeutig */
  also?: string[];
  /** Die Vorsilbe trifft kein verbundenes Repo (unknownRepo) oder mehrere (ambiguousRepo) */
  problem?: 'unknownRepo' | 'ambiguousRepo';
  prefix?: string;
  /** nur in Antworten an KIs: Der Verweis führt in ein Repo, das KIs nicht lesen dürfen (ohne Repo und ohne „gibt es“) */
  hidden?: boolean;
  /** nur im Element-Thread: aus welchem Feld (null = Code-Karte) */
  field?: string | null;
}

/** Filter der Statistik. Tage als JJJJ-MM-TT in der Zeit der Person; tz = Date#getTimezoneOffset() in Minuten. */
export interface StatsFilter {
  from?: string | null;
  to?: string | null;
  assignee?: string | null;
  sprint?: string | null;
  label?: string | null;
  board?: string | null;
  tz?: number;
}

/** Erledigtes je Zeitraum (Woche oder Monat), nach Person aufgeteilt. */
export interface StatsPeriod { period: string; total: number; effort: number; byPerson: Record<string, number> }

/** Alle Zahlen der Statistik-Ansicht – dieselben bekommen KIs über get_stats. */
export interface TeamStats {
  /** false = Statistik pro Person ist im Team ausgeschaltet: byPerson, people und alle Namen bleiben leer */
  perPerson: boolean;
  range: { from: string | null; to: string | null };
  totals: { created: number; done: number; open: number; overdue: number; effortDone: number; avgCycleDays: number | null; medianCycleDays: number | null };
  doneByWeek: StatsPeriod[];
  doneByMonth: StatsPeriod[];
  flow: { date: string; open: number; done: number }[];
  slowest: { id: string; title: string; days: number; assignee: string | null }[];
  overdue: { byLabel: Record<string, number>; byPriority: Record<string, number>; list: { id: string; title: string; dueDate: string; assignee: string | null }[] };
  sprints: { id: string; name: string; status: string; startDate: string | null; endDate: string | null; planned: number; done: number; effortPlanned: number; effortDone: number }[];
  burndown: { sprintId: string; name: string; days: { date: string; remaining: number; ideal: number }[] } | null;
  sprintReview: { sprintId: string; name: string; goal: string; status: string; done: number; total: number; goalReached: boolean; left: string[]; byPerson: { name: string; done: number }[]; text: string } | null;
  people: { userId: string | null; name: string; done: number; effort: number; open: number }[];
  humansVsAi: { tasksDone: { human: number; ai: number }; tasksCreated: { human: number; ai: number }; boardChanges: { human: number; ai: number } };
  features: { id: string; boardId: string; name: string; state: string | null; tasks: number; done: number; effort: number; startedAt: string | null; doneAt: string | null; days: number | null; branches: number; prs: number; merged: number }[];
  featuresByMonth: { month: string; done: number; effort: number }[];
  bestMonths: { features: { month: string; count: number } | null; effort: { month: string; effort: number } | null };
  heatmap: number[][];
  activeBoards: { id: string; name: string; count: number }[];
}

/** Ein Ziel/Feature mit seinen verknüpften Aufgaben – in der Statistik und als Spur im Zeitstrahl. */
export type StatsFeature = TeamStats['features'][number];

// ───────── Berichte (Sprint-Bericht, Wochenstatus, Projektstand) ─────────
// Konstanten stehen hier und nicht in server/reports.ts: ai-tools.ts nutzt sie beim Laden in seinen Schemas, und
// reports.ts liegt in einem Import-Kreis mit ai-tools.ts (über briefing.ts).

export const REPORT_KINDS = ['sprint', 'weekly', 'project'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export type ReportVia = 'app' | 'chat' | 'api';
export const REPORT_LIMITS = {
  perTeam: 500, title: 120, note: 4000, tasksPerList: 300, removedPerList: 100, notable: 12, weekDecisions: 30,
  openDecisions: 15, milestones: 5, features: 10, factsBytes: 512 * 1024, page: 100, deleteIds: 20, toolText: 20_000,
  createPerMinute: 20,
} as const;

/** Ein Bericht in Listen und Antworten – ohne die Fakten. */
export interface ReportSummary {
  id: string;
  kind: ReportKind;
  /** eigener oder automatischer Titel, in der Sprache der Anfrage */
  title: string;
  customTitle: boolean;
  periodFrom: string | null;
  periodTo: string | null;
  sprintId: string | null;
  /** aufgelöste Einstellungen – für „Mit aktuellen Zahlen neu erstellen“ */
  params: { sprint?: string; week?: string; tz: number };
  note: string;
  noteBy: string | null;
  noteAt: number | null;
  createdBy: string | null;
  actor: string;
  via: ReportVia;
  createdAt: number;
  updatedAt: number;
  /** Adresse in der App (leer, wenn der Server seine öffentliche Adresse nicht kennt) */
  url: string | null;
  /** Web und REST: darf die anfragende Seite löschen? (fehlt in Werkzeug-Antworten) */
  can?: { delete: boolean };
}

/** Bausteine eines Berichts – dieselben in App, Markdown und PDF. Alle Texte fertig übersetzt. */
export type ReportBlock =
  | { type: 'kpis'; items: { label: string; value: string; sub?: string; tone?: 'ok' | 'alert' }[] }
  | { type: 'table'; columns: { label: string; align?: 'right'; grow?: boolean }[]; rows: { cells: string[]; tone?: 'muted' | 'alert' }[]; more?: string }
  | { type: 'list'; items: string[]; more?: string }
  | { type: 'text'; text: string; tone?: 'muted' }
  /** dates: JJJJ-MM-TT (für drawLines); labels: dieselben Tage formatiert (Tabellen, PDF); ref = Bezugslinie (ideal) */
  | { type: 'chart'; label: string; dayHead: string; dates: string[]; labels: string[]; series: { name: string; values: number[]; ref?: boolean }[] };
export interface ReportSection { id: string; title: string; blocks: ReportBlock[] }
export interface ReportDoc {
  title: string;
  subtitle: string;
  asOf: string;
  by: string;
  caveats: string[];
  note: { text: string; by: string | null; at: string | null };
  sections: ReportSection[];
}

/** Eine einzelne Änderung einer KI: an einem Board-Element oder einer Aufgabe, mit Stand vorher/nachher auf dem Server. */
export interface AiChange {
  id: number;
  kind: 'item' | 'task';
  targetId: string;
  /** angelegt, geändert oder gelöscht */
  op: 'created' | 'changed' | 'deleted';
  /** Art des Elements (note, frame, line …) bzw. 'task' */
  type: string;
  name: string;
  status: 'open' | 'accepted' | 'reverted';
}

/** Alles, was eine KI mit einem Werkzeug-Aufruf geändert hat – eine Zeile in der Tagesübersicht. */
export interface AiChangeBatch {
  batch: string;
  actor: string;
  userId: string | null;
  tool: string | null;
  at: number;
  boardId: string | null;
  boardName: string | null;
  /** Kurzfassung, z. B. „3 Notizen angelegt · 1 Verbindung gelöscht“ */
  summary: string;
  status: 'open' | 'accepted' | 'reverted' | 'mixed';
  changes: AiChange[];
}

/** Ein großer Umbau einer KI, der erst nach dem OK eines Menschen ausgeführt wird. */
export interface AiProposal {
  id: string;
  boardId: string;
  boardName: string | null;
  actor: string;
  tool: string | null;
  summary: string;
  /** Warum es ein Vorschlag ist, z. B. „Baustein löschen: Anmeldung“ */
  reasons: string[];
  status: 'open' | 'accepted' | 'rejected';
  reviewedBy: string | null;
  createdAt: number;
}

/** Was die Erlauben-Seite über eine offene Anmeldung einer KI zeigt. */
export interface OAuthPending {
  /** returnsTo: wohin es nach dem Erlauben geht, als Satzteil („zu claude.ai“, „zu diesem Gerät (localhost)“) */
  client: { name: string; label: string; returnsTo: string };
  teams: { id: string; name: string; role: TeamRole }[];
}

export interface Integrations {
  /** Gekürzt – die volle Adresse verlässt den Server nicht mehr */
  discordWebhook: string | null;
  discordEvents: ActivityCategory[];
  tokens: ApiTokenInfo[];
  claude: AiSettings;
}

// ───────── Claude im Board ─────────

/** label = Name des Modells (wird nicht übersetzt), hint = i18n-Schlüssel (locales/<lang>/models.json): t(m.hint) */
export const AI_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', hint: 'models:claude-opus-5-5.hint' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', hint: 'models:claude-sonnet-5-5.hint' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', hint: 'models:claude-haiku-5-5.hint' },
] as const;
export type AiModel = (typeof AI_MODELS)[number]['id'];

export interface AiSettings {
  /** Es gibt einen Schlüssel (vom Team oder vom Server) */
  configured: boolean;
  /** 'team' = im Team hinterlegt, 'server' = Umgebungsvariable ANTHROPIC_API_KEY */
  source: 'team' | 'server' | null;
  /** Die letzten Zeichen des Team-Schlüssels zum Wiedererkennen */
  keyHint: string | null;
  model: AiModel;
  /** Verbrauch der letzten 30 Tage in Tokens */
  usage: { input: number; output: number; replies: number };
}

export interface AiToolCall {
  id: string;
  name: string;
  /** Was Claude da gerade tut, z. B. „Liest das Board“ */
  label: string;
  state: 'running' | 'ok' | 'error';
  /** Ergebnis in einem Halbsatz, z. B. „5 Notizen angelegt“ */
  summary: string;
  /** Elemente, die dabei entstanden oder geändert wurden – zum Hinspringen */
  items: string[];
  boardId: string | null;
}

export type AiPart = { type: 'text'; text: string } | { type: 'tool'; tool: AiToolCall };

/** Eine Sprechblase im Chat: eine Nachricht von jemandem aus dem Team oder eine Antwort von Claude. */
export interface AiTurn {
  id: string;
  role: 'user' | 'assistant';
  userId: string | null;
  name: string;
  color: string | null;
  parts: AiPart[];
  createdAt: number;
  /** Hinweis unter der Antwort, z. B. „Abgebrochen“ oder eine Fehlermeldung */
  note?: { kind: 'info' | 'error'; text: string };
}

export interface AiChatInfo {
  id: string;
  title: string;
  createdBy: string | null;
  updatedAt: number;
  /** Claude arbeitet gerade an einer Antwort */
  running: boolean;
}

export interface AiStatus {
  enabled: boolean;
  /** Darf die anfragende Person den Schlüssel einrichten? */
  canConfigure: boolean;
  chats: AiChatInfo[];
}

export interface AiChat {
  chat: AiChatInfo;
  turns: AiTurn[];
  /** Antwort, die gerade entsteht */
  live: AiTurn | null;
}

/** Live-Ereignisse des Chats (kommen über den WebSocket an alle im Bereich). */
export type AiEvent =
  | { t: 'ai'; ev: 'chats' }
  | { t: 'ai'; ev: 'turn'; chat: string; turn: AiTurn }
  | { t: 'ai'; ev: 'live'; chat: string; turn: AiTurn }
  | { t: 'ai'; ev: 'delta'; chat: string; text: string }
  | { t: 'ai'; ev: 'end'; chat: string; turn: AiTurn | null };

// ───────── Code-Landkarte ─────────

/** Eine Funktion, Klasse, Methode, ein Typ oder Wert in einer Datei. `parent` nennt bei Methoden die Klasse, `doc` den Kommentar direkt darüber (gekürzt). */
export interface CodeSymbol { name: string; kind: 'function' | 'class' | 'component' | 'type' | 'const' | 'method'; line: number; exported: boolean; parent?: string; doc?: string }
/** Eine Schnittstelle (Endpunkt). `name` ist die Funktion, die sie bedient, `doc` deren Kommentar. */
export interface CodeRoute { method: string; path: string; line: number; name?: string; doc?: string }
export interface CodeTable { name: string; file: string; line: number; columns: { name: string; type: string }[]; refs: string[] }
/** Ein Baustein auf einem Board, der auf einen Pfad im Code zeigt */
export interface CodeElementRef {
  path: string; itemId: string; name: string; kind: string; boardId: string; boardName: string; verified: boolean; exists: boolean;
  // Nur bei mindestens zwei Repos im Projekt: der Verweis, wie er geschrieben steht, und das Repo, zu dem er aufgelöst wird
  raw?: string; repo?: string | null; alias?: string | null;
}
/** Wozu eine Datei da ist – abgelesen an Namen, Ordner und Inhalt. Sortiert die Dateien eines Bausteins. */
export type CodeFileRole = 'api' | 'logic' | 'data' | 'ui' | 'setup' | 'other' | 'test';
/**
 * Die Gruppen in dieser Reihenfolge. label/hint sind i18n-Schlüssel (locales/<lang>/code.json → layers.*):
 * App i18n.t(role.label), Server tr(lang, role.label).
 */
export const CODE_ROLES = (['api', 'logic', 'data', 'ui', 'setup', 'other', 'test'] as const satisfies readonly CodeFileRole[]).map((key) => ({
  key,
  label: `code:layers.${key}.label` as const,
  hint: `code:layers.${key}.hint` as const,
}));
/** Woher eine Beschreibung stammt: Paket-Datei (package.json …), README des Ordners, Zeile in der README darüber, Kommentar in der wichtigsten Datei */
export type CodeDescFrom = 'package' | 'readme' | 'list' | 'file';
/** i18n-Schlüssel für „aus der README“ & Co. (locales/<lang>/code.json → descFrom.*): App i18n.t(…), Server tr(lang, …). */
export const CODE_DESC_FROM = {
  package: 'code:descFrom.package', readme: 'code:descFrom.readme', list: 'code:descFrom.list', file: 'code:descFrom.file',
} as const satisfies Record<CodeDescFrom, `code:descFrom.${CodeDescFrom}`>;
/** Eine Datei auf der Landkarte (ohne Funktionen – die kommen erst beim Öffnen der Datei). `doc` = was die Datei über sich sagt. */
export interface CodeMapFile { path: string; lang: string; lines: number; module: string; imports: string[]; symbols: number; routes: number; heat: number; role: CodeFileRole; doc?: string }
/** Ein vorgeschlagener Baustein: ein Ordner mit seinen Dateien. `tests` = enthält nur Tests. */
export interface CodeMapModule {
  key: string; area: string; files: number; lines: number; heat: number;
  uses: [key: string, count: number][]; usedBy: [key: string, count: number][]; elements: CodeElementRef[];
  desc?: string; descFrom?: CodeDescFrom; tests?: boolean;
}
/** Ein Bereich der obersten Stufe: ein Paket (Ordner mit eigener Paket-Datei, z. B. apps/api) oder ein Ordner ganz oben */
export interface CodeMapArea {
  key: string;
  /** Kurzer Name: der letzte Ordner des Pfads */
  name: string;
  /** Der Ordner darüber, wenn der Bereich ein Paket in einem Sammelordner ist (apps, packages) – sonst '' */
  group: string;
  /** Name des Pakets laut Paket-Datei */
  pkg?: string;
  desc?: string; descFrom?: CodeDescFrom;
}
export interface CodeMap {
  status: 'none' | 'building' | 'ready' | 'error';
  error: string | null;
  at: number | null;
  /** Der Code auf GitHub ist neuer als die Landkarte (sie wird gerade oder gleich neu eingelesen) */
  stale: boolean;
  repo: GithubRepo | null;
  repos: GithubRepo[];
  /** Der Zweig, den diese Karte zeigt: der Hauptzweig oder ein Branch, in den jemand hineinschaut (null = kein Repo) */
  branch: string | null;
  /** Alle Dateien in diesem Zweig, auch die nicht ausgewerteten (null = noch nicht gelesen) */
  fileCount: number | null;
  /** Worum es im Repo geht – aus der Paket-Beschreibung oder der README ganz oben */
  about?: { desc: string; descFrom: CodeDescFrom };
  areas: CodeMapArea[];
  /** Was Ordner über sich sagen, die selbst kein Baustein sind, aber Bausteine unter sich haben (z. B. src/modules) */
  folders?: Record<string, { desc: string; descFrom: CodeDescFrom }>;
  files: CodeMapFile[];
  modules: CodeMapModule[];
  tables: CodeTable[];
  routes: (CodeRoute & { file: string })[];
  packages: [name: string, count: number][];
  /** Vorgeschlagene Bausteine, auf die noch kein Element eines Boards zeigt */
  unmapped: string[];
  /** Code-Verweise auf Boards, die ins Leere zeigen */
  dead: CodeElementRef[];
  /** Dateien, die zu groß waren oder nicht ausgewertet wurden */
  skipped: number;
  heatDays: number;
  /** wartet auf einen freien Platz zum Einlesen */
  queued?: boolean;
}
export interface CodeFileInfo {
  path: string; lang: string; lines: number; module: string; url: string | null; role: CodeFileRole; doc?: string;
  symbols: CodeSymbol[]; routes: CodeRoute[]; tables: CodeTable[];
  imports: string[]; importedBy: string[]; packages: string[];
  elements: CodeElementRef[];
  /** Entscheidungen, die diese Datei betreffen (über die Bausteine, an denen sie hängen) */
  decisions: { id: string; boardId: string; name: string; state: string }[];
  heat: number;
}

/** Eine Entscheidung in der Übersicht (Element der Art „Entscheidung“ auf irgendeinem Board des Teams) */
export interface DecisionEntry {
  id: string; boardId: string; boardName: string; name: string;
  /** Stand aus dem Feld der Art; leer = nicht angegeben */
  state: 'offen' | 'entschieden' | 'verworfen' | '';
  reason: string;
  /** Datum der Entscheidung (JJJJ-MM-TT) oder leer */
  date: string;
  about: string;
  /** Wie verlässlich der Eintrag ist: geprüft, ungeprüft (KI), seit Prüfung geändert, Prüfung veraltet */
  check: string | null;
  updatedAt: number | null;
  /** Was die Entscheidung betrifft: per Pfeil verbundene Elemente und Bausteine im selben Rahmen */
  related: { id: string; name: string; kind: string; code: string[] }[];
}

/** „Neu seit deinem letzten Besuch“: was andere im Team seit dem letzten „Gelesen“ getan haben */
export interface TeamNews {
  /** Zeitpunkt des letzten „Gelesen“; null beim allerersten Besuch (dann gibt es nichts Neues) */
  since: number | null;
  total: number;
  categories: { category: ActivityCategory; count: number }[];
  boards: { id: string; name: string; count: number }[];
  people: { name: string; count: number }[];
  latest: Activity[];
  /** Pushes auf den Hauptzweig seither (nur mit verbundenem GitHub). repos: je Repo (nur bei mindestens zwei Repos im Projekt) */
  code: { commits: number; files: string[]; repos?: { alias: string; commits: number }[] } | null;
}

// ───────── Mehrere Repos: Übersicht „Alle Repos“ ─────────

/** Wie zwei Repos zusammenhängen: ein Repo nutzt das Paket des anderen, gleiche Tabellen, gleiche Adressen (Schnittstellen) */
export interface RepoLink {
  /** repo_id; package: from nutzt to; table/address: ungerichtet (from = früher in der Reihenfolge der Repos) */
  from: number; to: number;
  kind: 'package' | 'table' | 'address';
  /** Paketnamen, Tabellennamen, „POST /auth/login“ (höchstens 10) */
  count: number; names: string[];
  /** nur address, höchstens 5 */
  samples?: { method: string; path: string; a: { file: string; line: number }; b: { file: string; line: number } }[];
}
export interface CodeOverviewRepo {
  repo: GithubRepo;
  map: { status: CodeMap['status']; at: number | null; stale: boolean; queued: boolean };
  files: number | null; lines: number; langs: [lang: string, files: number][];
  areas: { key: string; name: string; desc?: string }[];
  about?: { desc: string; descFrom: CodeDescFrom };
  routes: number; tables: number; elements: number; branches: number; openPrs: number;
}
export interface CodeOverview {
  repos: CodeOverviewRepo[]; links: RepoLink[]; hiddenForAi?: number;
  ambiguous: (CodeElementRef & { candidates: string[] })[];
  dead: CodeElementRef[];
}

// ───────── Wissensgraph ─────────
// Die Bausteine aller Bereiche als Knoten, ihre Pfeile als Kanten (server/graph.ts baut ihn bei jedem Abruf neu).

/** Prüfstand eines Knotens als Kennung (die App übersetzt sie, KIs lesen den englischen Text) */
export type GraphCheck = 'verified' | 'unverifiedAi' | 'changedSinceVerification' | 'verificationOutdated';
export interface GraphNode {
  /** `${boardId}:${itemId}` – Element-IDs sind nur je Bereich eindeutig */
  id: string;
  /** Bereichs-ID */
  board: string;
  /** Element-ID (für ?item=) */
  item: string;
  type: ItemType;
  /** Name des Elements; '' = ohne Namen (die App zeigt dann den Typ, der KI-Text ebenso) */
  name: string;
  /** Art-ID (nur bekannte Arten der Struktur) */
  kind?: string;
  /** Status-ID (nur bekannte) */
  state?: string;
  /** Beschreibung bzw. Text, höchstens 160 Zeichen, nur wenn anders als der Name */
  about?: string;
  /** Titel des kleinsten Rahmens um das Element */
  group?: string;
  /** Bis zu 3 Code-Pfade (aus Code-Feldern und Code-Karten), je höchstens 120 Zeichen */
  code?: string[];
  check?: GraphCheck;
  /** Zahl der echten Pfeile (ohne „gleicher Name“) */
  degree: number;
  /** Baustein: Element mit Art, Tabelle oder Element mit mindestens einem Pfeil */
  core: boolean;
  /** Nur mit focus: Abstand zum Fokus in Schritten */
  hop?: number;
  /** Nur Werkzeug/REST: Adresse des Elements in der App (absolut) */
  url?: string;
}
export interface GraphEdge {
  /** `${boardId}:${lineId}`, abgeleitete Kanten `same:<a>|<b>` */
  id: string;
  from: string;
  to: string;
  /** Verbindungs-Art (ID) */
  rel?: string;
  /** Eigene Beschriftung des Pfeils, wenn sie nicht nur der Name der Verbindungs-Art ist */
  label?: string;
  /** Kardinalität einer Beziehung im ER-Modell, z. B. „1:n“ */
  card?: string;
  arrow: boolean;
  dashed: boolean;
  /** Vom Server abgeleitet, niemand hat die Linie gezeichnet */
  derived?: 'same_name';
}
/** Ein Schritt eines Wegs; edge/forward fehlen beim ersten Schritt. forward = in Pfeilrichtung (from → to der Kante) gegangen */
export interface GraphPathStep { node: string; edge?: string; forward?: boolean }
/**
 * Nur mit focus: der Filter des Abrufs und für Fokus und Ziel die Zahl ihrer „gleicher Name“-Linien ohne Filter (auch bei
 * same_name aus). Zusammen mit `degree` zeigt das, ob ein leeres Ergebnis „keine Verbindung“ heißt oder der Filter sie nur
 * ausblendet.
 */
export interface GraphFilter {
  /** Namen der Arten aus roles; [] = alle Arten */
  roles: string[];
  /** „Gleicher Name“-Linien eingeschaltet */
  sameName: boolean;
  /** Nur dieser Bereich wurde gelesen – „gleicher Name“ über Bereiche hinweg ist dann unbekannt */
  board: string | null;
  /** Knoten-ID (Fokus, Ziel) → Zahl der „gleicher Name“-Linien im ungefilterten Graphen */
  sameNameLinks: Record<string, number>;
}
/**
 * Warum ein angefragter Knoten (`?node=`) in der Antwort der App-Route fehlt: 'hidden' = Teil des Graphen, aber nicht in
 * diesem Ergebnis (Umfang „Bausteine“ oder gekürzt), 'notInGraph' = das Element gibt es, es ist aber kein Knoten,
 * 'gone' = das Element gibt es nicht (mehr).
 */
export type GraphMissing = 'hidden' | 'notInGraph' | 'gone';
export interface KnowledgeGraph {
  /** ISO-Zeitpunkt */
  generatedAt: string;
  /** Name des Teams */
  team: string;
  scope: 'core' | 'all';
  focus: { id: string; depth: number } | null;
  path: {
    from: string; to: string; directed: boolean; found: boolean; steps: GraphPathStep[];
    /** Ohne Weg: wie groß die Inseln der beiden sind und ob es dieselbe ist (dann ist der Weg nur zu lang oder gegen die Pfeile) */
    islands?: { from: number; to: number; same: boolean };
  } | null;
  /** Nur mit focus: Filter und „gleicher Name“-Linien von Fokus und Ziel ohne Filter */
  filter?: GraphFilter;
  /** Nur App-Route mit `?node=`, wenn dieser Knoten fehlt: warum */
  missing?: GraphMissing;
  /** Legenden: nur, was im Ergebnis vorkommt (Namen in der Sprache der Anfrage) */
  boards: { id: string; name: string; color: string; nodes: number }[];
  kinds: { id: string; name: string; icon: string; color: string; count: number }[];
  relations: { id: string; name: string; dashed: boolean; count: number }[];
  statuses: { id: string; name: string; color: string; count: number }[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Bis zu 10 Knoten-IDs mit den meisten Pfeilen (nur Grad > 0) */
  hubs: string[];
  counts: {
    nodes: number;
    /** Echte Kanten im Ergebnis */
    edges: number;
    /** Abgeleitete Kanten („gleicher Name“) im Ergebnis */
    derived: number;
    /** Knoten mit Art ohne einen einzigen Pfeil */
    isolated: number;
    /** Inseln mit mindestens 2 Knoten und die größte davon */
    islands: number;
    largestIsland: number;
    /** Knoten vor dem Kürzen auf `limit` */
    totalNodes: number;
    truncated: boolean;
    /** Pfeile, die nicht zählen: lose Enden, auf Gelöschtes oder Zeichnungen, Schleifen */
    danglingLines: number;
  };
}
