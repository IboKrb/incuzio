// Beschreibung aller API-Endpunkte – die eine Quelle für
//   • GET /api/v1/endpoints   (Selbstauskunft für Bots und KI-Systeme)
//   • GET /api/v1/openapi.json (OpenAPI 3.1 für Werkzeuge wie Postman)
//   • API.md                   (erzeugt mit `npm run docs`)
// Beim Start im Entwicklungsmodus gleicht der Server diese Liste mit den wirklich registrierten Routen ab
// und warnt, wenn etwas fehlt oder übrig ist. Wer eine Route ändert, ändert also auch ihren Eintrag hier.
//
// Diese Datei ist reine Beschreibung und fasst die Datenbank nicht an – so kann sie auch ein Skript laden.
// Alles hier lesen Entwickler und KI-Systeme – deshalb ist der Text englisch (Beispiele ebenso).
import {
  ARRANGE_ITEMS_INPUT, CREATE_ITEMS_INPUT, DIAGRAM_INPUT, ER_MODEL_INPUT, GROUP_ITEMS_INPUT, HUES, MOVE_ITEMS_INPUT, TIDY_INPUT, UPDATE_CONNECTIONS_INPUT, UPDATE_ITEMS_INPUT,
} from './item-schema.ts';
import { ACTIVITY_CATEGORIES, BOARD_KINDS, ITEM_TYPES, NOTEBOOK_TEMPLATES, PAGE_LIMITS, PRIORITIES, REPO_ROLES, REPORT_KINDS, REPORT_LIMITS, SPRINT_STATUSES, TASK_STATUSES } from '../shared/types.ts';

export interface ApiField {
  name: string;
  type: 'string' | 'integer' | 'number' | 'boolean' | 'file' | 'array' | 'object';
  required?: boolean;
  /** Feste Auswahl erlaubter Werte */
  values?: readonly string[];
  description: string;
  /** Bei Listen: woraus die Einträge bestehen */
  of?: 'string' | 'object';
  /** Bei Objekten und Listen von Objekten: deren Felder */
  fields?: ApiField[];
}

export interface ApiParam extends ApiField {
  /** Wo der Wert steht: im Pfad, als ?abfrage, im JSON-Körper oder als Formularfeld (multipart/form-data) */
  in: 'path' | 'query' | 'body' | 'form';
}

export interface ApiEndpoint {
  /** Kurzname, auch als operationId in OpenAPI */
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Pfad unterhalb von /api/v1 */
  path: string;
  /** false = ohne API-Schlüssel aufrufbar */
  auth: boolean;
  summary: string;
  description: string;
  params: ApiParam[];
  /** Statuscode bei Erfolg */
  success: number;
  /** Die Antwort ist kein JSON, sondern die Datei selbst */
  binary?: boolean;
  /** Beispielwerte fürs curl-Beispiel */
  sample?: { path?: Record<string, string>; query?: string; body?: Record<string, unknown>; form?: string[]; output?: string };
  /** Beispielantwort; `origin` ist die Adresse der App */
  response: (origin: string) => unknown;
}

const KEY = 'qb_YOUR_KEY';
// Alle IDs in den Beispielen sind frei erfunden
const TEAM = 'Tm8kQ2vLx4Rb';
const BOARD = '4pXa91LmQz0c';

const task = (o: string) => ({
  id: 'k3Jd9sLm2PqR',
  title: 'Jump animation',
  description: 'Three frames of run-up, two frames of landing.',
  status: 'todo',
  statusLabel: 'To do',
  priority: 'high',
  label: 'Art',
  dueDate: '2026-11-30',
  assignee: { username: 'mia', displayName: 'Mia' },
  sprint: { id: 'Xy7Qw2ErTz8U', name: 'Sprint 3' },
  references: [{ boardId: BOARD, itemId: 'Hq2mB7dLx0Pa', title: 'Forest mood', type: 'image', board: 'Moodboard', url: `${o}/t/${TEAM}/b/${BOARD}?item=Hq2mB7dLx0Pa` }],
  effort: 3,
  startedAt: null,
  doneAt: null,
  createdAt: 1794700800000,
  updatedAt: 1794704400000,
  url: `${o}/t/${TEAM}/tasks`,
});
const board = (o: string) => ({
  id: BOARD, name: 'Moodboard', description: 'References and mood', kind: 'canvas', itemCount: 42, updatedAt: 1794704400000,
  url: `${o}/t/${TEAM}/b/${BOARD}`,
});
const NOTEBOOK = 'Nb6rT2kWq9Lm';
const PAGE = 'Pg3vX8nLq5Rt';
/** Eine Seite in Listen (PageInfo) */
const pageInfoSample = (o: string) => ({
  id: PAGE, boardId: NOTEBOOK, parentId: 'Pg1aK4mZx7Hc', title: 'Meeting 12/07/2026', position: 2, version: 4,
  createdAt: 1796630400000, updatedAt: 1796641200000, changedBy: 'Mia', changedByAi: false, url: `${o}/t/${TEAM}/b/${NOTEBOOK}?page=${PAGE}`,
});
/** Eine Seite mit Inhalt (PageDoc) */
const pageDocSample = (o: string) => ({
  ...pageInfoSample(o),
  body: '**Date:** 12/07/2026\n**Participants:** Mia, Ben\n\n## Topics\n\n- Jump feels too sluggish\n\n## Decisions\n\n- Shorter run-up (3 frames)\n\n## Tasks\n\n- [ ] Redraw the jump animation',
  tasks: [{ id: 'k3Jd9sLm2PqR', num: 12, title: 'Jump animation', status: 'todo' }],
  backlinks: [{ kind: 'page', boardId: NOTEBOOK, boardName: 'Team notes', id: 'Pg1aK4mZx7Hc', title: 'Meetings' }],
});
const note = (o: string) => ({
  id: 'Nt5wQ8rLp2Xc', type: 'note', x: 40, y: 60, w: 200, h: 160, text: 'Jump feels too sluggish', color: 'orange',
  comments: 2, linkedTasks: 1, frame: 'Fr4mE9kLq1Zx',
  version: 1794700800000, changedBy: 'Mia', changedAt: '2026-11-17T08:00', unverifiedAiContent: true,
  appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Nt5wQ8rLp2Xc`,
});

const conn = (o: string) => ({
  id: 'Ln2pV6xTz8Jr', from: 'Nt5wQ8rLp2Xc', fromName: 'Jump feels too sluggish', to: 'Nt7yB3mKd9Wq', toName: 'Camera stutters on landing',
  label: 'related', arrow: true, dashed: false, route: 'elbow', color: 'auto', appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Ln2pV6xTz8Jr`,
});
const sprint = () => ({ id: 'Xy7Qw2ErTz8U', name: 'Sprint 3', goal: 'Playable prototype', startDate: '2026-11-16', endDate: '2026-11-29', status: 'active', tasksTotal: 12, tasksDone: 5 });
/** Ein Bericht in Listen und Antworten (ReportSummary) */
const reportSummary = (o: string) => ({
  id: 'Rp4mL8qTz2Kd', kind: 'sprint', title: 'Sprint report: Sprint 3', customTitle: false, periodFrom: '2026-12-01', periodTo: '2026-12-14', sprintId: 'Xy7Qw2ErTz8U',
  params: { sprint: 'Xy7Qw2ErTz8U', tz: -60 }, note: 'Release candidate is ready, sound is still missing.', noteBy: 'Claude (Mia)', noteAt: 1796650800000,
  createdBy: null, actor: 'Build bot (API)', via: 'api', createdAt: 1796650320000, updatedAt: 1796650800000, url: `${o}/t/${TEAM}/reports/Rp4mL8qTz2Kd`,
  can: { delete: false },
});
/** Der Anfang eines Berichts als Dokument (ReportDoc) */
const reportDocSample = () => ({
  title: 'Sprint report: Sprint 3', subtitle: 'Team “Game studio” · 12/1–12/14/2026 · active', asOf: 'Dec 7, 2026, 2:32 PM', by: 'Build bot (API)',
  caveats: ['3 completion dates are estimated (~).'],
  note: { text: '', by: null, at: null },
  sections: [{
    id: 'overview', title: 'Overview',
    blocks: [{ type: 'kpis', items: [{ label: 'Planned', value: '24', sub: '+3 added · −1 removed' }, { label: 'Done', value: '15 of 24 (63%)', sub: 'previous sprint: 12 of 20' }] }],
  }, { id: '…', title: 'plus goal, burndown (chart), done and open (tables), changes, people, ai', blocks: [] }],
});

const BOARD_BODY: ApiParam[] = [
  { name: 'name', in: 'body', type: 'string', description: 'Name of the board (at most 60 characters).' },
  { name: 'description', in: 'body', type: 'string', description: 'Short description (at most 200 characters).' },
  { name: 'color', in: 'body', type: 'string', values: HUES, description: 'Color of the board card (default yellow).' },
];
const BOARD_CREATE_BODY: ApiParam[] = [
  ...BOARD_BODY.map((p) => (p.name === 'name' ? { ...p, required: true } : p)),
  { name: 'kind', in: 'body', type: 'string', values: BOARD_KINDS, description: '`canvas` (default): a free canvas for items. `notebook`: pages with formatted text – for ideas, brainstorming and meeting notes (see /boards/:boardId/pages).' },
  { name: 'template', in: 'body', type: 'string', values: NOTEBOOK_TEMPLATES, description: 'Only for notebooks, the first pages in the language of the request: `blank` (one empty page, default), `ideas` (collect, rate, next steps), `meetings` (an overview with a first meeting page).' },
];
const NOTEBOOK_PARAM: ApiParam = { name: 'boardId', in: 'path', type: 'string', required: true, description: 'ID of the notebook (a board with `kind` notebook, from GET /boards).' };
const PAGE_PARAM: ApiParam = { name: 'pageId', in: 'path', type: 'string', required: true, description: 'ID of the page (from GET /boards/:boardId/pages or GET /pages/search).' };
const PAGE_MD_NOTE =
  'Markdown: `#`–`###` headings, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, lists, numbered lists, checklists (`- [ ]` / `- [x]`), quotes, code blocks, `---`, links, ' +
  '`[[Page title]]` for a page of the same notebook and app links (`…/b/<board>?item=<id>` or `?page=<id>`) for items and other pages.';
const PAGE_FIELDS: ApiField[] = [
  { name: 'title', type: 'string', description: `Title (at most ${PAGE_LIMITS.title} characters).` },
  { name: 'body', type: 'string', description: `The text (at most ${PAGE_LIMITS.body} characters). ${PAGE_MD_NOTE}` },
  { name: 'parent', type: 'string', description: `ID of an existing page – the new page becomes its subpage (at most ${PAGE_LIMITS.depth} levels).` },
  { name: 'parent_index', type: 'integer', description: 'Only in `pages`: instead of `parent` the position (from 0) of a page earlier in the same list.' },
  { name: 'after', type: 'string', description: 'ID of a sibling page to place it right after. Without it: at the end.' },
];
const SPRINT_BODY: ApiParam[] = [
  { name: 'name', in: 'body', type: 'string', description: 'Name of the sprint (at most 80 characters).' },
  { name: 'goal', in: 'body', type: 'string', description: 'Sprint goal in one or two sentences (at most 500 characters).' },
  { name: 'startDate', in: 'body', type: 'string', description: 'Start as YYYY-MM-DD.' },
  { name: 'endDate', in: 'body', type: 'string', description: 'End as YYYY-MM-DD.' },
  { name: 'status', in: 'body', type: 'string', values: SPRINT_STATUSES, description: 'planned (default), active = running, done = completed.' },
];

const TASK_BODY: ApiParam[] = [
  { name: 'title', in: 'body', type: 'string', description: 'Title of the task (at most 200 characters).' },
  { name: 'description', in: 'body', type: 'string', description: 'Description (at most 5000 characters).' },
  { name: 'status', in: 'body', type: 'string', values: TASK_STATUSES, description: 'Column on the task board. backlog is the default when creating.' },
  { name: 'priority', in: 'body', type: 'string', values: PRIORITIES, description: 'Priority. medium is the default when creating.' },
  { name: 'label', in: 'body', type: 'string', description: 'Short tag, e.g. Art, Code, Sound (at most 30 characters).' },
  { name: 'assignee', in: 'body', type: 'string', description: 'Username of the person responsible (with or without @). An empty or unknown name means: nobody assigned.' },
  { name: 'dueDate', in: 'body', type: 'string', description: 'Due date as YYYY-MM-DD. An empty or invalid value removes the due date.' },
  { name: 'effort', in: 'body', type: 'integer', description: 'Effort in points: 1, 2, 3, 5 or 8. 0 or null removes it.' },
  { name: 'sprint', in: 'body', type: 'string', description: '`active` for the running sprint or the ID of a sprint. Any other value (e.g. `none`) means: no sprint.' },
];

const EVENT_PARAMS: ApiParam[] = [
  { name: 'title', in: 'body', type: 'string', description: 'Title, e.g. “Game release” or “Company founded” (at most 120 characters).' },
  { name: 'date', in: 'body', type: 'string', description: 'Date or first day (YYYY-MM-DD).' },
  { name: 'endDate', in: 'body', type: 'string', description: 'Last day of a period (YYYY-MM-DD) or null.' },
  { name: 'kind', in: 'body', type: 'string', values: ['milestone', 'event'], description: 'milestone = a single day, event = an appointment or a period.' },
  { name: 'color', in: 'body', type: 'string', values: ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'], description: 'Color on the timeline and in the calendar.' },
  { name: 'description', in: 'body', type: 'string', description: 'Description (at most 2000 characters).' },
];

const BOARD_PARAM: ApiParam = { name: 'boardId', in: 'path', type: 'string', required: true, description: 'ID of the board (from GET /boards).' };
const REPO_QUERY = 'Repo: short name (see GET /code/repos) or owner/name. Without it: all repos (list, search, overview) or the repo that has the path. Paths can name the repo too: `api:server/auth.ts`.';

const REF_FIELDS: ApiField[] = [
  { name: 'boardId', type: 'string', description: 'ID of the board the item is on.' },
  { name: 'itemId', type: 'string', required: true, description: 'ID of the item.' },
];
const REF_LIST = (name: string, description: string): ApiParam => ({ name, in: 'body', type: 'array', of: 'object', fields: REF_FIELDS, description });

const UPLOAD_FORM: ApiParam[] = [
  BOARD_PARAM,
  { name: 'file', in: 'form', type: 'file', required: true, description: 'The file itself.' },
  { name: 'name', in: 'form', type: 'string', description: 'File name, if it should differ from the uploaded one.' },
  { name: 'title', in: 'form', type: 'string', description: 'Title. For images and videos it appears as the caption (at most 200 characters).' },
  { name: 'description', in: 'form', type: 'string', description: 'Description in the item\'s details (at most 4000 characters).' },
  { name: 'link', in: 'form', type: 'string', description: 'Link stored on the item (http or https).' },
  { name: 'rightOf', in: 'form', type: 'string', description: 'Instead of x/y: place it to the right of this item (ID). Likewise `leftOf`, `above`, `below`. The server keeps a gap and moves aside if something is already there.' },
  { name: 'leftOf', in: 'form', type: 'string', description: 'Place it to the left of this item (ID).' },
  { name: 'above', in: 'form', type: 'string', description: 'Place it above this item (ID).' },
  { name: 'below', in: 'form', type: 'string', description: 'Place it below this item (ID).' },
  { name: 'gap', in: 'form', type: 'number', description: 'Gap to the reference item (default 40).' },
  { name: 'align', in: 'form', type: 'string', values: ['start', 'center', 'end'], description: 'Alignment with the reference item (default center).' },
  { name: 'frame', in: 'form', type: 'string', description: 'Instead of x/y: place it at the next free spot in this frame (ID of the frame); the frame grows if needed.' },
  { name: 'x', in: 'form', type: 'number', description: 'Position on the board. Without a position the item automatically lands next to the previous API uploads (rows of five).' },
  { name: 'y', in: 'form', type: 'number', description: 'See x.' },
];
const uploadResponse = (o: string) => ({
  item: { id: 'Hq2mB7dLx0Pa', type: 'image', x: 0, y: 1240, width: 520, height: 293 },
  file: { id: 'f7Kp2mQx9LwZ3nBv5cRtA', name: 'screenshot.png', mime: 'image/png', size: 184302 },
  url: `${o}/t/${TEAM}/b/${BOARD}?item=Hq2mB7dLx0Pa`,
});

// Die Felder für „Elemente anlegen/ändern“ kommen aus derselben Definition, mit der der Server die Anfragen prüft
const FALLBACK: Record<string, string> = {
  type: 'Type of the item.',
  id: 'ID of the item (from GET …/items).',
  x: 'Left edge in pixels at 100 % zoom (x grows to the right).',
  y: 'Top edge in pixels (y grows downwards).',
  w: 'Width in pixels.',
  h: 'Height in pixels.',
  text: 'Text of the entry.',
  done: 'Checked?',
  color: 'Color.',
  from: 'Start of the connection.',
  to: 'End of the connection.',
  mode: 'grid, row = side by side in one row, column = one below the other.',
  updates: 'The changes – one entry per item with `id` and the fields that should change.',
};
function fieldsOf(schema: any, skip: string[] = []): ApiField[] {
  return Object.entries<any>(schema.properties ?? {}).filter(([name]) => !skip.includes(name)).map(([name, p]) => {
    const f: ApiField = { name, type: p.type, description: p.description ?? FALLBACK[name] ?? '' };
    if ((schema.required ?? []).includes(name)) f.required = true;
    if (p.enum) f.values = p.enum;
    if (p.type === 'array') {
      f.of = p.items.type === 'object' ? 'object' : 'string';
      if (p.items.enum) f.values = p.items.enum;
      if (p.items.type === 'object') f.fields = fieldsOf(p.items);
    } else if (p.type === 'object') {
      f.fields = fieldsOf(p);
    }
    return f;
  });
}
const bodyOf = (schema: unknown): ApiParam[] => fieldsOf(schema, ['board_id']).map((f) => ({ ...f, in: 'body' as const }));

const ITEM_FIELDS =
  'Every item has `id`, `type`, its position `x`, `y`, `w`, `h` (in pixels at 100 % zoom; lines have none), `comments` and `linkedTasks` (counts), ' +
  '`frame` (ID of the frame it sits in, otherwise null) and `appUrl` (opens the item in the app). Plus, depending on the type: ' +
  'note → `text`, `color` · text → `text`, `size`, `color` · checklist → `title`, `entries` (each `text`, `done`) · frame → `title`, `color` · ' +
  'shape → `shape`, `text`, `color` · image, video, file → `name` and `file` (`id`, `name`, `mime`, `size`, `url` for downloading); an image embedded from a web address has `src` instead · ' +
  'link → `url`, `title`, `preview`, `site` · embed → `url`, `provider`, `title` · line → `from`, `to` (IDs of the connected items or null), `label` (caption or null), `arrow`, `dashed`, `route` (elbow = right-angled with bends, straight), `color`, if set `bends` (own bends, board coordinates); for relationships in an ER model also `cardinality` (e.g. 1:n), `ends` (cardinality per end), `notation`, `from_field`, `to_field` · ' +
  'entity (table in an ER model) → `name`, `color`, `fields` (each `id`, `name`, `type`, optionally `pk`, `fk`, `not_null`, `unique`, `references` as “table.column”) · draw → `color`. ' +
  'If set, `title`, `description` and `link` (link stored on the item) are added, and from the team\'s structure `role` (item type), `props` (its fields by name) and `state` (status), for arrows `relation` (connection type). ' +
  'On provenance: `version` (state of the content – send it as `if_version` when changing), `changedBy`, `changedAt`, `verified` (who checked it and when), `changedAfterVerification`, `verificationOutdated` (verification note older than the team\'s period, see `GET /structure`), `unverifiedAiContent` (written by an AI and not checked yet). ' +
  'The server doesn\'t carry out major rebuilds (deleting building blocks or verified items, changing the type of other people\'s items, reconnecting or deleting connections between building blocks, more than 20 items of others at once): ' +
  'it answers with **202** and `{ proposal, message }`, and a human accepts or rejects the proposal in the app under “Settings → Activity → AI changes”. Whatever the key created itself it may change and delete directly.';

/** Die öffentliche Schnittstelle unter /api/v1 – für Bots, Skripte und KI-Systeme. */
export const ENDPOINTS: ApiEndpoint[] = [
  {
    id: 'listEndpoints', method: 'GET', path: '/endpoints', auth: false, success: 200,
    summary: 'All endpoints with descriptions',
    description:
      'The API describing itself: every endpoint with method, address, description, parameters, a curl example and an example response. ' +
      'Meant as the entry point for systems that should use the API on their own. Needs no API key and contains no team data.',
    params: [],
    response: (o) => ({
      name: 'Incuzio API', version: '1', baseUrl: `${o}/api/v1`,
      auth: { type: 'bearer', header: `Authorization: Bearer ${KEY}` },
      endpoints: [{ id: 'listTasks', method: 'GET', path: '/tasks', url: `${o}/api/v1/tasks`, auth: true, summary: 'View tasks', description: '…', parameters: ['…'], example: { curl: '…', response: '…' } }],
    }),
  },
  {
    id: 'getOpenApi', method: 'GET', path: '/openapi.json', auth: false, success: 200,
    summary: 'OpenAPI description',
    description:
      'The same information as /endpoints in the OpenAPI 3.1 format – for importing into tools like Postman, Insomnia or AI platforms that create actions from an OpenAPI file. ' +
      'Needs no API key.',
    params: [],
    response: (o) => ({ openapi: '3.1.0', info: { title: 'Incuzio API', version: '1' }, servers: [{ url: `${o}/api/v1` }], paths: { '/tasks': { get: { operationId: 'listTasks', summary: 'View tasks' } } } }),
  },
  {
    id: 'getOverview', method: 'GET', path: '/', auth: true, success: 200,
    summary: 'Overview of the team',
    description: 'Which team the key belongs to, all boards with their ID and a short list of the endpoints. A good first call to check whether the key works.',
    params: [],
    response: (o) => ({
      team: { id: TEAM, name: 'My game', url: `${o}/t/${TEAM}` },
      boards: [board(o)],
      endpoints: ['GET /api/v1/tasks – View tasks', '…'],
      docs: `${o}/api/v1/endpoints`,
      openapi: `${o}/api/v1/openapi.json`,
      mcp: `${o}/mcp`,
    }),
  },
  {
    id: 'listMembers', method: 'GET', path: '/members', auth: true, success: 200,
    summary: 'Members of the team',
    description: 'Who is in the team: username (needed as `assignee` for tasks), display name, permissions (owner, admin, member) and the self-chosen roles such as Art or Code.',
    params: [],
    response: () => ({ members: [{ username: 'mia', displayName: 'Mia', role: 'owner', jobRoles: ['Art', 'Game Design'] }] }),
  },
  {
    id: 'listBoards', method: 'GET', path: '/boards', auth: true, success: 200,
    summary: 'List boards',
    description: 'All of the team\'s boards with ID, name, description, `kind`, number of items (notebooks: number of pages), time of the last change and address in the app. You need the ID for everything that happens on a board. ' +
      '`kind` is `canvas` for a free canvas with items or `notebook` for a board made of pages (GET /boards/:boardId/pages).',
    params: [],
    response: (o) => ({ boards: [board(o)] }),
  },
  {
    id: 'createBoard', method: 'POST', path: '/boards', auth: true, success: 201,
    summary: 'Create a board',
    description: 'Creates a new board in the team: an empty canvas – for an architecture, a user flow or a new topic, say – or, with `kind` notebook, a notebook of pages for ideas, brainstorming and meeting notes. ' +
      'It appears for everyone in the team right away. You need the `id` from the response for everything else.',
    params: BOARD_CREATE_BODY,
    sample: { body: { name: 'Architecture', description: 'System overview', color: 'teal' } },
    response: (o) => ({ board: { ...board(o), name: 'Architecture', description: 'System overview', itemCount: 0 } }),
  },
  {
    id: 'updateBoard', method: 'PATCH', path: '/boards/:boardId', auth: true, success: 200,
    summary: 'Rename a board',
    description: 'Changes the name, description or color of a board. Only send the fields that should change. Boards can\'t be deleted through the API.',
    params: [BOARD_PARAM, ...BOARD_BODY],
    sample: { path: { boardId: BOARD }, body: { name: 'Moodboard forest level' } },
    response: (o) => ({ board: { ...board(o), name: 'Moodboard forest level' } }),
  },
  {
    id: 'getBoardMap', method: 'GET', path: '/boards/:boardId/map', auth: true, success: 200,
    summary: 'Map of a board',
    description:
      'The board the way you see it in front of you – the best first look before placing anything: `frames` are the frames with what sits in them, `loose` is everything without a frame, ' +
      '`connections` are the arrows with the names of their ends, `bounds` is the occupied area and `free` names two spots where there is room for sure (below and to the right of everything). ' +
      '`outline` describes the same as text – handy for language models. Texts are cut to their first line; `GET …/items` returns the full content.',
    params: [BOARD_PARAM],
    sample: { path: { boardId: BOARD } },
    response: (o) => ({
      board: { id: BOARD, name: 'Moodboard' },
      bounds: { x: 0, y: 0, w: 1240, h: 760 },
      frames: [{
        id: 'Fr4mE9kLq1Zx', title: 'Feedback build 0.4', color: 'teal', x: 0, y: 0, w: 488, h: 240,
        items: [{ id: 'Nt5wQ8rLp2Xc', type: 'note', name: 'Jump feels too sluggish', x: 32, y: 40, w: 200, h: 150 }],
      }],
      loose: [{ id: 'Sh3kP9wLm2Qa', type: 'shape', name: 'Login', x: 600, y: 40, w: 170, h: 96 }],
      connections: [conn(o)],
      free: { below: { x: 0, y: 880 }, right: { x: 1360, y: 0 } },
      outline: 'Board “Moodboard” · 4 items · area x 0 to 1240, y 0 to 760\nFrame “Feedback build 0.4” [Fr4mE9kLq1Zx] at 0,0 · 488×240\n    Note “Jump feels too sluggish” [Nt5wQ8rLp2Xc] at 32,40 · 200×150\n…',
    }),
  },
  {
    id: 'exportBoard', method: 'GET', path: '/boards/:boardId/export', auth: true, success: 200, binary: true,
    summary: 'Export a board as a file (JSON, SVG, PNG, PDF)',
    description:
      'Outputs a board as a file – for passing on, filing or further processing. `format` sets the kind: ' +
      '`svg` draws the board the way you see it on screen – frames with their title, notes, shapes, texts, checklists, images, lines and arrows with their captions, in the board\'s colors – as a vector graphic with embedded fonts. ' +
      '`png` is the same drawing as an image, `pdf` the same as a single page of matching size with real text (selectable, searchable; stored links can be clicked). ' +
      '`json` contains the complete content in a form from which the board can be rebuilt: `items` are the items as the board stores them (`id`, `type`, position `x`, `y`, `w`, `h`, layer `z` and `data` with text, color, connections and line course), ' +
      '`connections` lists the connections once more in readable form, `files` the uploaded files with a download address, `comments` the comments. ' +
      'Without further parameters you get the whole board. `ids` or `frame` limit the export to a selection: a frame brings its content along, arrows between two selected items are added. ' +
      'The response is the file itself (no JSON wrapper), with its media type in the `Content-Type` header and the file name in `Content-Disposition`. ' +
      'The headers `X-Export-Items` (number of items), `X-Export-Size` (width×height) and, for PNG, `X-Export-Scale` tell you what came out: the server renders very large boards as PNG at a smaller scale ' +
      'so the image has at most 16000 pixels per side – for full sharpness use `svg` or `pdf` then, or export just one frame. ' +
      'The server fetches images from the web (link previews, images embedded by address) for the export; whatever can\'t be reached appears as a placeholder, videos as an area with a play button. At most 20 exports per minute and key.',
    params: [
      BOARD_PARAM,
      { name: 'format', in: 'query', type: 'string', required: true, values: ['json', 'svg', 'png', 'pdf'], description: 'Kind of file.' },
      { name: 'ids', in: 'query', type: 'string', description: 'Only these items (IDs separated by commas). Frames bring their content along.' },
      { name: 'frame', in: 'query', type: 'string', description: 'Only this frame with everything in it (ID of the frame).' },
      { name: 'theme', in: 'query', type: 'string', values: ['light', 'dark'], description: 'Light or dark design of the drawing (default light). Has no effect for `json`.' },
      { name: 'scale', in: 'query', type: 'number', description: 'Only `png`: pixels per board pixel, 0.25 to 4 (default 2 – double sharpness).' },
      { name: 'background', in: 'query', type: 'boolean', description: '`false` leaves out the board-colored area behind the drawing (transparent background for `svg` and `png`).' },
    ],
    sample: { path: { boardId: BOARD }, query: 'format=pdf', output: 'moodboard.pdf' },
    response: () => '(the file itself)',
  },
  {
    id: 'listItems', method: 'GET', path: '/boards/:boardId/items', auth: true, success: 200,
    summary: 'Read board content',
    description:
      'The items of a board: notes, texts, checklists, frames, shapes, images, videos, files, links, arrows, drawings and tables (ER model). Frames come first, then everything in reading order (top to bottom, left to right). ' +
      'Without filters you get all of them (page by page, see `limit` and `offset`); several filters are combined. `total` is the number of all items on the board, `matched` the number of matches. ' +
      ITEM_FIELDS,
    params: [
      BOARD_PARAM,
      { name: 'types', in: 'query', type: 'string', description: `Only these types, separated by commas, e.g. \`note,checklist\`. Possible: ${ITEM_TYPES.join(', ')}.` },
      { name: 'roles', in: 'query', type: 'string', description: 'Only items of these item types from the team\'s structure (name or ID, separated by commas, e.g. `Module,Interface`). For arrows: connection types.' },
      { name: 'state', in: 'query', type: 'string', description: 'Only items with this status from the structure (e.g. `in progress`).' },
      { name: 'frame', in: 'query', type: 'string', description: 'Only items that sit in this frame (ID of the frame).' },
      { name: 'search', in: 'query', type: 'string', description: 'Only items whose text, title, name, description or link contains this (case doesn\'t matter).' },
      { name: 'ids', in: 'query', type: 'string', description: 'Only exactly these items (IDs separated by commas).' },
      { name: 'offset', in: 'query', type: 'integer', description: 'Skip this many matches (for paging).' },
      { name: 'limit', in: 'query', type: 'integer', description: 'At most this many items (default 200, maximum 500).' },
    ],
    sample: { path: { boardId: BOARD }, query: 'types=note' },
    response: (o) => ({ board: { id: BOARD, name: 'Moodboard' }, total: 42, matched: 1, offset: 0, limit: 200, items: [note(o)] }),
  },
  {
    id: 'getItem', method: 'GET', path: '/boards/:boardId/items/:itemId', auth: true, success: 200,
    summary: 'One item with comments and tasks',
    description:
      'A single item with the same fields as in the list, plus `thread` (the comments on the item, oldest first) and `tasks` (the tasks it is attached to as a reference).',
    params: [BOARD_PARAM, { name: 'itemId', in: 'path', type: 'string', required: true, description: 'ID of the item (from GET …/items).' }],
    sample: { path: { boardId: BOARD, itemId: 'Nt5wQ8rLp2Xc' } },
    response: (o) => ({
      item: {
        ...note(o),
        thread: [{ author: 'Mia', text: 'I think it\'s the long run-up.', createdAt: 1794704400000 }],
        tasks: [{ id: 'k3Jd9sLm2PqR', title: 'Jump animation', status: 'todo' }],
      },
    }),
  },
  {
    id: 'createItems', method: 'POST', path: '/boards/:boardId/items', auth: true, success: 201,
    summary: 'Create notes and other items',
    description:
      'Creates items on the board and, if you like, connects them with arrows: notes, texts, checklists, frames, shapes and link cards. Everyone on the board sees them right away; the activity log lists them under the API key\'s name. ' +
      'Without `x`/`y` the server places the items itself as a grid: in the frame `frame` names, otherwise from `at`, otherwise in the free space below the existing content – so nothing gets covered. ' +
      'A new frame without a size is drawn around the items that point to its `ref` via `frame`. The height of notes follows the length of their text. ' +
      'If something should sit at a particular spot, name its neighbor instead of coordinates: `rightOf`, `leftOf`, `above` or `below` with the ID of an item or a `ref` from the same call – the server keeps a gap and moves aside. ' +
      'At most 60 items and 120 connections per call. Images and files get onto the board through the upload endpoints (`POST …/images` with the file, `POST …/files/from-url` with a web address); for whole flows and architectures `POST …/diagrams` is simpler.',
    params: [BOARD_PARAM, ...bodyOf(CREATE_ITEMS_INPUT)],
    sample: {
      path: { boardId: BOARD },
      body: {
        items: [
          { type: 'frame', ref: 'f', title: 'Feedback build 0.4', color: 'teal' },
          { type: 'note', ref: 'a', frame: 'f', text: 'Jump feels too sluggish', color: 'orange' },
          { type: 'note', ref: 'b', frame: 'f', text: 'Camera stutters on landing' },
        ],
        connections: [{ from: 'a', to: 'b' }],
      },
    },
    response: (o) => ({
      board: { id: BOARD, name: 'Moodboard' },
      created: [
        { ref: 'f', id: 'Fr4mE9kLq1Zx', type: 'frame', x: 0, y: 1320, w: 488, h: 240, appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Fr4mE9kLq1Zx` },
        { ref: 'a', id: 'Nt5wQ8rLp2Xc', type: 'note', x: 32, y: 1360, w: 200, h: 150, appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Nt5wQ8rLp2Xc` },
        { ref: 'b', id: 'Nt7yB3mKd9Wq', type: 'note', x: 256, y: 1360, w: 200, h: 150, appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Nt7yB3mKd9Wq` },
      ],
      connections: ['Ln2pV6xTz8Jr'],
    }),
  },
  {
    id: 'updateItems', method: 'PATCH', path: '/boards/:boardId/items', auth: true, success: 200,
    summary: 'Change items',
    description:
      'Changes existing items: text, title, description, stored link, color, checklist entries, position or size. Per item, only send the fields that should change. ' +
      'If a frame is moved, its content moves along; attached arrows follow on their own. If one entry is invalid, nothing is changed and the response names the spot. At most 100 changes per call.',
    params: [BOARD_PARAM, ...bodyOf(UPDATE_ITEMS_INPUT)],
    sample: { path: { boardId: BOARD }, body: { updates: [{ id: 'Nt5wQ8rLp2Xc', text: 'Jump: shorten the run-up', color: 'green' }] } },
    response: () => ({ updated: 1, items: ['Nt5wQ8rLp2Xc'] }),
  },
  {
    id: 'moveItems', method: 'POST', path: '/boards/:boardId/move', auth: true, success: 200,
    summary: 'Move items',
    description:
      'Moves items the way you drag them with the mouse – without having to calculate coordinates. Per move one item (`id`) or several as a group (`ids`) and exactly one target: ' +
      'next to another item (`rightOf`, `leftOf`, `above`, `below`; the server keeps a gap and moves aside if something is already there), into a frame (`into`; next free spot, the frame grows along), ' +
      'by a distance (`dx`, `dy`) or to a fixed spot (`x`, `y`). Frames take their content along, attached arrows follow on their own. If the reference item sits in a frame, that frame grows along. ' +
      'The moves run in order; if one is invalid, none is carried out. The response names the new positions. At most 100 per call.',
    params: [BOARD_PARAM, ...bodyOf(MOVE_ITEMS_INPUT)],
    sample: { path: { boardId: BOARD }, body: { moves: [{ id: 'Nt7yB3mKd9Wq', rightOf: 'Nt5wQ8rLp2Xc' }, { ids: ['Sh3kP9wLm2Qa', 'Sh8dK2mNx5Rb'], into: 'Fr4mE9kLq1Zx' }] } },
    response: () => ({
      moved: [{ id: 'Nt7yB3mKd9Wq', x: 272, y: 40 }, { id: 'Sh3kP9wLm2Qa', x: 32, y: 214 }, { id: 'Sh8dK2mNx5Rb', x: 226, y: 214 }],
      grownFrames: ['Fr4mE9kLq1Zx'],
    }),
  },
  {
    id: 'arrangeItems', method: 'POST', path: '/boards/:boardId/arrange', auth: true, success: 200,
    summary: 'Arrange items neatly',
    description:
      'Arranges items evenly: as a grid, in a row or one below the other, in the order of the given IDs. Without `x`/`y` the arrangement starts at the top left corner the items currently take up together. ' +
      'Frames are groups: they take their content along, and whatever sits in a given frame isn\'t arranged on its own. Attached arrows follow. Handy for tidying up after collecting.',
    params: [BOARD_PARAM, ...bodyOf(ARRANGE_ITEMS_INPUT)],
    sample: { path: { boardId: BOARD }, body: { ids: ['Nt5wQ8rLp2Xc', 'Nt7yB3mKd9Wq', 'Sh3kP9wLm2Qa'], mode: 'row', gap: 32 } },
    response: () => ({ arranged: [{ id: 'Nt5wQ8rLp2Xc', x: 32, y: 40 }, { id: 'Nt7yB3mKd9Wq', x: 264, y: 40 }, { id: 'Sh3kP9wLm2Qa', x: 496, y: 40 }] }),
  },
  {
    id: 'tidyBoard', method: 'POST', path: '/boards/:boardId/tidy', auth: true, success: 200,
    summary: 'Tidy up diagrams',
    description:
      'Sorts out diagrams that got messy: everything connected by arrows goes into layers in reading direction, nothing overlaps, and the arrows run at right angles with bends ' +
      'around other items instead of straight through them. Frames stay groups; if a flow switches back and forth between the frames, they become lanes. ' +
      'Whatever hangs on no arrow (headings, images, loose notes) stays as it is and at most moves along as a whole so the gaps fit. ' +
      'Without `ids` all diagrams on the board are tidied; with `ids` only the named items (a frame counts with its content). Nothing is deleted. A second call changes nothing more. ' +
      'With `colors: true` the arrows get colors: the same from the same item, different ones where they cross or run side by side. ' +
      'In the app the same is available as the “Tidy up” button (Sort, Sort with colors).',
    params: [BOARD_PARAM, ...bodyOf(TIDY_INPUT)],
    sample: { path: { boardId: BOARD }, body: { direction: 'auto' } },
    response: (o) => ({
      board: { id: BOARD, name: 'Level 1 – Forest' }, diagrams: 2, moved: 14, connections: 11, bounds: { x: 32, y: 40, w: 1180, h: 520 },
      appUrl: `${o}/t/${TEAM}/b/${BOARD}`,
    }),
  },
  {
    id: 'createErModel', method: 'POST', path: '/boards/:boardId/er-models', auth: true, success: 201,
    summary: 'Draw an ER model (database design)',
    description:
      'Draws tables with columns, primary and foreign keys and the relationships between them – with cardinality as crow\'s foot, optionally Chen (1 : n) or (min,max). ' +
      'Either send `tables` (+ `relations`) or simply `sql` with CREATE TABLE statements. Columns with `references` create the relationships on their own; ' +
      'the lines attach to the rows of the primary and foreign key. The server arranges everything; with `title` a frame (group) goes around it. ' +
      'Change tables with PATCH …/items (`name`, `fields`), cardinality with PATCH …/connections (`cardinality`).',
    params: [BOARD_PARAM, ...bodyOf(ER_MODEL_INPUT)],
    sample: {
      path: { boardId: BOARD },
      body: {
        title: 'ER model shop',
        tables: [
          { name: 'customer', columns: [{ name: 'id', type: 'INT', pk: true }, { name: 'email', type: 'VARCHAR(200)', not_null: true, unique: true }] },
          { name: 'orders', columns: [{ name: 'id', type: 'INT', pk: true }, { name: 'customer_id', type: 'INT', not_null: true, references: 'customer.id' }] },
        ],
      },
    },
    response: (o) => ({
      board: { id: BOARD, name: 'Level 1 – Forest' }, frame: 'Fr8kQ3wLm5Na',
      tables: [{ name: 'customer', id: 'Tb1kQ3wLm5Na', fields: [{ name: 'id', id: 'f1Lm5Na2' }] }],
      relations: [{ id: 'Ln4mL8qTz2Kd', from: 'customer', to: 'orders', cardinality: '1:n' }],
      bounds: { x: 0, y: 0, w: 760, h: 300 },
      appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Fr8kQ3wLm5Na`,
    }),
  },
  {
    id: 'groupItems', method: 'POST', path: '/boards/:boardId/groups', auth: true, success: 201,
    summary: 'Combine items into a group',
    description:
      'Puts a frame with some margin around the named items. On the board a frame is a group: everything in it moves with it, one click selects the whole group, ' +
      'and it stays together when arranging and tidying up. Handy for keeping a heading with its diagram or a flow with its notes together. ' +
      'Groups can be nested. A group is dissolved in the app (Ctrl+Shift+G) or by deleting the frame – the content stays.',
    params: [BOARD_PARAM, ...bodyOf(GROUP_ITEMS_INPUT)],
    sample: { path: { boardId: BOARD }, body: { ids: ['Tx1hS8dLq4Wz', 'Fr8kQ3wLm5Na'], title: 'Login flow' } },
    response: (o) => ({
      board: { id: BOARD, name: 'Level 1 – Forest' }, group: 'Gr4mL8qTz2Kd', x: 0, y: 0, w: 1240, h: 612, members: 14,
      appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Gr4mL8qTz2Kd`,
    }),
  },
  {
    id: 'createDiagram', method: 'POST', path: '/boards/:boardId/diagrams', auth: true, success: 201,
    summary: 'Draw a diagram (flow, user flow, architecture)',
    description:
      'Draws a whole diagram in one call: you only name nodes and connections, the server takes care of the layout – layers in flow direction, branches side by side, nothing overlaps. ' +
      'Node shapes: `rect` = step or component, `ellipse` = start and end, `diamond` = decision (the answers as `label` on the arrows), `note` = sticky note. ' +
      'For architectures `groups` puts nodes into labeled frames (e.g. client, server, database); every node names its group in `group`. ' +
      'If a flow switches back and forth between the groups (who does what when), they become lanes on their own. The arrows run at right angles with bends around the nodes; `route: "straight"` draws them straight. ' +
      'Without a position the diagram lands in the free space below the existing content; with `rightOf` or `below` next to an existing item, with `at` at a fixed spot. ' +
      'The response maps every node `id` to the ID of the created item (`itemId`) – so the diagram can be changed, moved or extended later. At most 60 nodes and 150 connections.',
    params: [BOARD_PARAM, ...bodyOf(DIAGRAM_INPUT)],
    sample: {
      path: { boardId: BOARD },
      body: {
        title: 'Login flow',
        nodes: [
          { id: 'start', text: 'Open the app', shape: 'ellipse', color: 'green' },
          { id: 'check', text: 'Signed in?', shape: 'diamond' },
          { id: 'login', text: 'Login form' },
          { id: 'home', text: 'Home screen', color: 'blue' },
        ],
        edges: [{ from: 'start', to: 'check' }, { from: 'check', to: 'home', label: 'yes' }, { from: 'check', to: 'login', label: 'no' }, { from: 'login', to: 'home' }],
      },
    },
    response: (o) => ({
      board: { id: BOARD, name: 'Moodboard' },
      bounds: { x: 0, y: 1320, w: 1100, h: 250 },
      frame: 'Fr9dG3hTn6Wp',
      heading: null,
      groups: [],
      nodes: [
        { id: 'start', itemId: 'Sh1aB2cD3eF4', x: 40, y: 1422, w: 176, h: 92 },
        { id: 'check', itemId: 'Sh5gH6iJ7kL8', x: 306, y: 1408, w: 208, h: 120 },
        { id: 'login', itemId: 'Sh9mN0oP1qR2', x: 604, y: 1490, w: 174, h: 80 },
        { id: 'home', itemId: 'Sh3sT4uV5wX6', x: 868, y: 1384, w: 160, h: 80 },
      ],
      connections: ['Ln1aaaaaaaa1', 'Ln2bbbbbbbb2', 'Ln3cccccccc3', 'Ln4dddddddd4'],
      appUrl: `${o}/t/${TEAM}/b/${BOARD}?item=Fr9dG3hTn6Wp`,
    }),
  },
  {
    id: 'listConnections', method: 'GET', path: '/boards/:boardId/connections', auth: true, success: 200,
    summary: 'View connections',
    description:
      'All arrows and lines on a board that are attached to items – as a list of edges: `from` and `to` are the IDs of the connected items, `fromName` and `toName` their short names, ' +
      '`label` the caption. Freely drawn lines without an anchor point aren\'t listed here but in `GET …/items?types=line`.',
    params: [BOARD_PARAM, { name: 'item', in: 'query', type: 'string', description: 'Only connections attached to this item (ID).' }],
    sample: { path: { boardId: BOARD } },
    response: (o) => ({ board: { id: BOARD, name: 'Moodboard' }, connections: [conn(o)] }),
  },
  {
    id: 'createConnections', method: 'POST', path: '/boards/:boardId/connections', auth: true, success: 201,
    summary: 'Connect items',
    description:
      'Draws arrows or lines between existing items – with a caption, dashed or without an arrowhead if you like. The lines attach and move along when someone moves the items. ' +
      'Everything can be connected except frames, lines and drawings. If there already is a connection in the same direction between two items, no second one is drawn; the existing one is adjusted instead. At most 120 per call.',
    params: [BOARD_PARAM, ...bodyOf(CREATE_ITEMS_INPUT).filter((p) => p.name === 'connections').map((p) => ({ ...p, required: true, description: 'The new connections.' }))],
    sample: { path: { boardId: BOARD }, body: { connections: [{ from: 'Nt5wQ8rLp2Xc', to: 'Nt7yB3mKd9Wq', label: 'related' }] } },
    response: (o) => ({ connections: [conn(o)] }),
  },
  {
    id: 'updateConnections', method: 'PATCH', path: '/boards/:boardId/connections', auth: true, success: 200,
    summary: 'Change connections',
    description: 'Reattaches connections to other items or changes caption, arrowhead, line style, color and routing (`route`: elbow = right-angled with bends, straight). ' +
      'With `bends` you route an arrow yourself: points in board coordinates it runs through (`[]` = automatic again). Automatically routed arrows keep their distance from each other; arrows to the same target run together. ' +
      'Per connection, only send the fields that should change. At most 100 per call.',
    params: [BOARD_PARAM, ...bodyOf(UPDATE_CONNECTIONS_INPUT)],
    sample: { path: { boardId: BOARD }, body: { updates: [{ id: 'Ln2pV6xTz8Jr', label: 'blocks', dashed: true, color: 'red' }] } },
    response: (o) => ({ updated: 1, connections: [{ ...conn(o), label: 'blocks', dashed: true, color: 'red' }] }),
  },
  {
    id: 'addComment', method: 'POST', path: '/boards/:boardId/items/:itemId/comments', auth: true, success: 201,
    summary: 'Comment on an item',
    description:
      'Writes a comment in an item\'s thread. It appears right away for everyone who has the item open, and as a counter on the item; the sender is the API key\'s name. ' +
      'Read the thread with `GET …/items/:itemId`.',
    params: [
      BOARD_PARAM,
      { name: 'itemId', in: 'path', type: 'string', required: true, description: 'ID of the item (from GET …/items).' },
      { name: 'text', in: 'body', type: 'string', required: true, description: 'The comment (at most 2000 characters).' },
    ],
    sample: { path: { boardId: BOARD, itemId: 'Nt5wQ8rLp2Xc' }, body: { text: 'Fixed in build 0.5 – please test again.' } },
    response: () => ({ comment: { author: 'Build bot (API)', text: 'Fixed in build 0.5 – please test again.', createdAt: 1794704400000 }, comments: 3 }),
  },
  {
    id: 'deleteItems', method: 'DELETE', path: '/boards/:boardId/items', auth: true, success: 200,
    summary: 'Delete items (to the trash)',
    description:
      'Takes items off the board and puts them in the board\'s trash; from there they can be restored for 30 days (`trash.id` from the response). Arrows attached to the deleted items go along. ' +
      'This only works with a key that an admin has allowed to delete (in the app: Settings → Integrations → API keys → “May delete”) – otherwise the API answers with 403. ' +
      'A deleted frame leaves its content in place. IDs that don\'t exist (anymore) are listed in `missing`. Instead of `?ids=` a JSON body `{"ids": ["…"]}` works too. At most 300 per call.',
    params: [
      BOARD_PARAM,
      { name: 'ids', in: 'query', type: 'string', required: true, description: 'The IDs of the items, separated by commas.' },
      { name: 'keepConnections', in: 'query', type: 'boolean', description: '`true` = arrows on the deleted items stay (with a loose end).' },
    ],
    sample: { path: { boardId: BOARD }, query: 'ids=Nt5wQ8rLp2Xc,Sh3kP9wLm2Qa' },
    response: () => ({
      deleted: ['Nt5wQ8rLp2Xc', 'Sh3kP9wLm2Qa'], connections: ['Ln2pV6xTz8Jr'], missing: [],
      trash: { id: 'Tr6vB1nM8kQz', items: 3, restoreUntil: 1797296400000 },
    }),
  },
  {
    id: 'listTrash', method: 'GET', path: '/boards/:boardId/trash', auth: true, success: 200,
    summary: 'View the trash',
    description: 'What was deleted on this board through the API and can still be restored – one entry per deletion, newest first. After 30 days (`restoreUntil`) an entry disappears for good.',
    params: [BOARD_PARAM],
    sample: { path: { boardId: BOARD } },
    response: () => ({
      trash: [{
        id: 'Tr6vB1nM8kQz', deletedBy: 'Build bot (API)', deletedAt: 1794704400000, restoreUntil: 1797296400000,
        items: [{ id: 'Nt5wQ8rLp2Xc', type: 'note', name: 'Jump feels too sluggish' }],
      }],
    }),
  },
  {
    id: 'restoreTrash', method: 'POST', path: '/boards/:boardId/trash/:trashId/restore', auth: true, success: 200,
    summary: 'Restore deleted items',
    description:
      'Puts everything from one deletion back on the board – at the same spot, with the same content, arrows included. The entry then disappears from the trash. ' +
      'This works with any key, even without permission to delete.',
    params: [BOARD_PARAM, { name: 'trashId', in: 'path', type: 'string', required: true, description: 'ID of the trash entry (`trash.id` from the response when deleting, or from GET …/trash).' }],
    sample: { path: { boardId: BOARD, trashId: 'Tr6vB1nM8kQz' } },
    response: () => ({ restored: ['Nt5wQ8rLp2Xc', 'Sh3kP9wLm2Qa', 'Ln2pV6xTz8Jr'], skipped: [] }),
  },
  {
    id: 'uploadImage', method: 'POST', path: '/boards/:boardId/images', auth: true, success: 201,
    summary: 'Upload an image or screenshot to a board',
    description:
      'Uploads a file and puts it on the board as an item – everyone on the board sees it right away. Images are shown as images, videos (mp4, webm, ogg, mov) as videos, everything else as a file card. ' +
      'It is sent as multipart/form-data. The server sets the largest allowed file (default 200 MB). Say where it should go with `rightOf`, `leftOf`, `above`, `below` (next to an item), `frame` (into a frame) or `x`/`y`.',
    params: UPLOAD_FORM,
    sample: { path: { boardId: BOARD }, form: ['file=@screenshot.png', 'title=Build 0.4 – main menu'] },
    response: uploadResponse,
  },
  {
    id: 'uploadFile', method: 'POST', path: '/boards/:boardId/files', auth: true, success: 201,
    summary: 'Upload any file to a board',
    description: 'The same as /boards/:boardId/images under a second name – for calls that aren\'t about images (builds, PDFs, audio).',
    params: UPLOAD_FORM,
    sample: { path: { boardId: BOARD }, form: ['file=@build-0.4.zip', 'title=Build 0.4'] },
    response: (o) => ({ ...uploadResponse(o), item: { id: 'Hq2mB7dLx0Pa', type: 'file', x: 0, y: 1240, width: 300, height: 76 }, file: { id: 'f7Kp2mQx9LwZ3nBv5cRtA', name: 'build-0.4.zip', mime: 'application/zip', size: 48211034 } }),
  },
  {
    id: 'uploadFromUrl', method: 'POST', path: '/boards/:boardId/files/from-url', auth: true, success: 201,
    summary: 'Fetch an image or file from a web address',
    description:
      'Like an upload, just without sending the file itself: the server downloads it from a public web address and puts it on the board as an item. It is sent as plain JSON – ' +
      'meant for programs and AI systems that can\'t send files. Images are shown as images, videos (mp4, webm, ogg, mov) as videos, everything else as a file card. ' +
      'Limits: the address must point directly to the file (not a web page), be reachable without signing in and deliver at most 50 MB; the download may take 45 seconds. ' +
      'The server rejects local and internal addresses (localhost, private networks) and addresses with their own port. At most 30 fetches per minute and key. ' +
      'If any of this goes wrong, the error message (status 400) says why.',
    params: [
      BOARD_PARAM,
      { name: 'url', in: 'body', type: 'string', required: true, description: 'Full address of the file (http or https), e.g. https://example.com/screenshot.png.' },
      ...UPLOAD_FORM.filter((p) => p.in === 'form' && p.name !== 'file').map((p): ApiParam => ({
        ...p, in: 'body',
        ...(p.name === 'name' ? { description: 'File name with extension, if it should differ from the one in the address.' } : {}),
      })),
    ],
    sample: { path: { boardId: BOARD }, body: { url: 'https://example.com/screenshot.png', title: 'Build 0.4 – main menu' } },
    response: uploadResponse,
  },
  {
    id: 'downloadFile', method: 'GET', path: '/files/:fileId', auth: true, success: 200, binary: true,
    summary: 'Download a file',
    description:
      'Returns an uploaded file of the team – an image from the board, say, to look at it or process it further. The response is the file itself (no JSON), with its media type in the `Content-Type` header and the file name in `Content-Disposition`. ' +
      'The address is ready in the `file.url` field of every image, video and file item.',
    params: [{ name: 'fileId', in: 'path', type: 'string', required: true, description: 'ID of the file (field `file.id` of an item or from the response of an upload).' }],
    sample: { path: { fileId: 'f7Kp2mQx9LwZ3nBv5cRtA' }, output: 'screenshot.png' },
    response: () => '(the file itself)',
  },
  {
    id: 'listTasks', method: 'GET', path: '/tasks', auth: true, success: 200,
    summary: 'View tasks',
    description:
      'The team\'s tasks (to-dos), sorted by their order on the task board. Without filters you get all of them. Several filters are combined (AND). ' +
      'Every task contains the assignee, the sprint and the board items attached to it as references.',
    params: [
      { name: 'status', in: 'query', type: 'string', description: `\`open\` for everything except done, or one or more statuses separated by commas (${TASK_STATUSES.join(', ')}), e.g. \`todo,doing\`.` },
      { name: 'sprint', in: 'query', type: 'string', description: '`active` for the running sprint, `none` for tasks without a sprint, otherwise the ID of a sprint.' },
      { name: 'assignee', in: 'query', type: 'string', description: 'Username of the person responsible.' },
      { name: 'label', in: 'query', type: 'string', description: 'Only tasks with exactly this label (case doesn\'t matter).' },
    ],
    sample: { query: 'status=open&sprint=active' },
    response: (o) => ({ tasks: [task(o)] }),
  },
  {
    id: 'exportTasks', method: 'GET', path: '/tasks/export', auth: true, success: 200, binary: true,
    summary: 'Export tasks as a file (PDF, CSV, TXT, JSON)',
    description:
      'Outputs the team\'s tasks as a file – for passing on, filing or further processing. At the top there is an overview: how many tasks are open and done, ' +
      'how many are assigned to nobody, what is overdue, the effort in points and (unless the team has turned off per-person statistics) the numbers per person. ' +
      'Below that the tasks follow in groups, with status, assignee, priority, label, sprint, board, due date, effort, created/started/done on and who completed them. ' +
      '`format` sets the kind: `pdf` is an overview in landscape for viewing and printing, `csv` a table for Excel (one row per task, semicolon as separator), ' +
      '`txt` plain text, `json` everything for further processing (times as ISO text there). Without filters you get all tasks; several filters are combined. ' +
      'The response is the file itself (no JSON wrapper), with the media type in `Content-Type`, the file name in `Content-Disposition` and the number of tasks in the `X-Export-Tasks` header. ' +
      'At most 20 exports per minute and key.',
    params: [
      { name: 'format', in: 'query', type: 'string', required: true, values: ['pdf', 'csv', 'txt', 'json'], description: 'Kind of file.' },
      { name: 'status', in: 'query', type: 'string', values: ['all', 'open', 'done'], description: '`all` (default), `open` for everything except done, `done` only what is done.' },
      { name: 'assignee', in: 'query', type: 'string', description: 'Username of the person responsible – or `none` for tasks assigned to nobody.' },
      { name: 'sprint', in: 'query', type: 'string', description: '`active` for the running sprint, `none` for tasks without a sprint, otherwise the ID of a sprint.' },
      { name: 'group', in: 'query', type: 'string', values: ['status', 'person', 'sprint'], description: 'What the tasks are grouped by (default `status`).' },
      { name: 'details', in: 'query', type: 'boolean', description: '`false` leaves out the descriptions in `pdf` and `txt`.' },
      { name: 'tz', in: 'query', type: 'number', description: 'Time zone offset in minutes from UTC, as JavaScript\'s `getTimezoneOffset()` returns it (Germany in winter: -60, in summer: -120). Determines dates and “overdue”. Without it, German time (Europe/Berlin) applies.' },
    ],
    sample: { query: 'format=pdf&status=open&group=person', output: 'tasks.pdf' },
    response: () => '(the file itself)',
  },
  {
    id: 'createTask', method: 'POST', path: '/tasks', auth: true, success: 201,
    summary: 'Create a task',
    description: 'Creates a task. It appears for everyone in the team right away and – if set up – as a message in Discord. The activity log lists it under the API key\'s name.',
    params: [
      ...TASK_BODY.map((p) => (p.name === 'title' ? { ...p, required: true } : p)),
      REF_LIST('items', 'Board items attached to the task as references (e.g. the note or the diagram it is about). In the app the item then shows a task icon.'),
    ],
    sample: { body: { title: 'Jump animation', status: 'todo', priority: 'high', label: 'Art', assignee: 'mia', dueDate: '2026-11-30', sprint: 'active', items: [{ boardId: BOARD, itemId: 'Nt5wQ8rLp2Xc' }] } },
    response: (o) => ({ task: { ...task(o), references: [] } }),
  },
  {
    id: 'updateTask', method: 'PATCH', path: '/tasks/:taskId', auth: true, success: 200,
    summary: 'Change a task',
    description:
      'Changes a task. Only send the fields that should change – everything else stays as it is. ' +
      'Typical: `{"status":"done"}` to complete it. If the status changes, the task moves to the end of the new column. ' +
      'With `linkItems` and `unlinkItems` you attach board items or detach them; `references` in the response shows the result.',
    params: [
      { name: 'taskId', in: 'path', type: 'string', required: true, description: 'ID of the task (from GET /tasks).' }, ...TASK_BODY,
      REF_LIST('linkItems', 'Board items that are attached to the task in addition.'),
      REF_LIST('unlinkItems', 'Board items whose link is removed (boardId may be left out). The item itself stays.'),
    ],
    sample: { path: { taskId: 'k3Jd9sLm2PqR' }, body: { status: 'done' } },
    response: (o) => ({ task: { ...task(o), status: 'done', statusLabel: 'Done' } }),
  },
  {
    id: 'getStructure', method: 'GET', path: '/structure', auth: true, success: 200,
    summary: 'The team\'s structure: item types, connection types, statuses',
    description:
      'The team\'s shared vocabulary: which item types exist (e.g. Module, Interface, Decision) with their fields, which connection types (e.g. “calls”) and which statuses. ' +
      'When creating and changing items you give the type as `role`, fields as `props` ({ "field name": "value" }) and the status as `state`, for connections the type as `relation` – each by name or ID. ' +
      'Unknown types, wrong choice values and missing required fields are rejected. `inUse` counts how often a type already occurs in the team. ' +
      'Choice fields list the values that are stored in `options`; the templates store them as German identifiers (e.g. `entschieden`). `labels` maps such a value to its text in the language of the request (`X-Lang`) ' +
      'wherever the two differ – show that text to people. `props` of items always carry the stored value; when writing, the value and its text (in English, German or Turkish) are both accepted. ' +
      '`reviewAfterDays`: after this many days a verification note counts as outdated, such items carry `verificationOutdated` (0 = never). The structure can only be changed in the app (Settings → Structure, admins).',
    params: [],
    sample: {},
    response: () => ({
      preset: 'software',
      kinds: [
        { id: 'module', name: 'Module', description: 'A building block inside an app.', fields: [{ name: 'Purpose', type: 'longtext' }, { name: 'Code path', type: 'code' }, { name: 'Owner', type: 'person' }], inUse: 12 },
        {
          id: 'decision', name: 'Decision', description: 'What was decided and why – otherwise the “why” is the first thing to get lost.',
          fields: [
            { name: 'State', type: 'select', options: ['offen', 'entschieden', 'verworfen'], labels: { offen: 'open', entschieden: 'decided', verworfen: 'rejected' }, required: true },
            { name: 'Reason', type: 'longtext' }, { name: 'Date', type: 'date' },
          ],
          inUse: 4,
        },
      ],
      relations: [{ id: 'calls', name: 'calls', description: 'A uses B, e.g. through an interface', inUse: 7 }],
      statuses: [{ id: 'planned', name: 'planned', inUse: 3 }, { id: 'done', name: 'done', inUse: 9 }],
      reviewAfterDays: 90,
      version: 2,
    }),
  },
  {
    id: 'listCode', method: 'GET', path: '/code/files', auth: true, success: 200,
    summary: 'List or search files in the connected GitHub repos',
    description:
      'Paths and sizes of the files in the repos the team connected through the GitHub App – no content. `dir` limits to a folder, `search` to paths containing this text. ' +
      '`.env`, keys and credentials are never included. Only works if GitHub is connected and the team hasn\'t turned off reading by AIs (otherwise 400).',
    params: [
      { name: 'dir', in: 'query', type: 'string', description: 'Only files below this folder.' },
      { name: 'search', in: 'query', type: 'string', description: 'Only paths that contain this.' },
      { name: 'repo', in: 'query', type: 'string', description: REPO_QUERY },
      { name: 'ref', in: 'query', type: 'string', description: 'Branch (default: main branch).' },
      { name: 'limit', in: 'query', type: 'integer', description: 'At most this many paths (default 200, maximum 500).' },
    ],
    sample: { query: 'dir=server&search=auth' },
    response: () => ({ repo: 'studio/game', ref: 'main', total: 2, files: [{ path: 'server/auth.ts', size: 4210 }, { path: 'server/auth.test.ts', size: 1880 }] }),
  },
  {
    id: 'getCodeMap', method: 'GET', path: '/code/map', auth: true, success: 200,
    summary: 'Code map: building blocks, dependencies, functions – automatically from the code',
    description:
      'The map of the connected repos, generated by Incuzio from the code and updated on every push. Without `path`: what it is about, the areas (packages), the suggested building blocks (folders) with their description, who uses whom, ' +
      'tables, external packages and the comparison with the boards (building blocks without an item, references that point nowhere). With `path` = folder: its files by role. With `path` = file: functions, methods, interfaces, ' +
      'what it uses, who uses it and which item on the board it belongs to. Descriptions come verbatim from the code (comments, README, package description). The `text` field contains the same in readable form. Without `branch` the map shows the main branch, with `branch` the state of that branch ' +
      '(it is read in the first time you look; that can take a few seconds). With several repos and neither `repo`, `path` nor `search`: an overview of all repos – what each contains and how they connect (packages, tables, same addresses). ' +
      'Only works if GitHub is connected and the team hasn\'t turned off reading by AIs.',
    params: [
      { name: 'path', in: 'query', type: 'string', description: 'Folder or file. Without it: the overview.' },
      { name: 'search', in: 'query', type: 'string', description: 'Searches for a function, a type, an interface, a table or a file and names file and line.' },
      { name: 'repo', in: 'query', type: 'string', description: REPO_QUERY },
      { name: 'branch', in: 'query', type: 'string', description: 'Branch whose state the map should show. Without it: the main branch.' },
    ],
    sample: { query: 'path=server/auth.ts' },
    response: () => ({
      text: '# server/auth.ts\n118 lines · module server · … · as of 2026-11-26 05:10 UTC\nBelongs on the board to: Module “Sign-in” …',
      path: 'server/auth.ts', lang: 'ts', lines: 118, module: 'server', url: 'https://github.com/studio/game/blob/main/server/auth.ts',
      symbols: [{ name: 'hashPassword', kind: 'function', line: 18, exported: true }], routes: [], tables: [],
      imports: ['server/db.ts'], importedBy: ['server/routes.ts'], packages: ['express'],
      elements: [{ path: 'server/auth.ts', itemId: 'aB3xY9kLmN', name: 'Sign-in', kind: 'Module', boardId: 'bQ7wE2rT5y', boardName: 'Architecture', verified: true, exists: true }], heat: 2,
    }),
  },
  {
    id: 'readCode', method: 'GET', path: '/code/file', auth: true, success: 200,
    summary: 'Read a file from the connected GitHub repos',
    description: 'Content of a file, at most 400 lines per call (continue with `from`). The server fetches it from GitHub when needed and keeps it for five minutes. Secrets (`.env`, keys) are never returned.',
    params: [
      { name: 'path', in: 'query', type: 'string', required: true, description: 'Path relative to the repo; with several repos it may name the repo, e.g. `api:server/auth.ts`.' },
      { name: 'from', in: 'query', type: 'integer', description: 'First line (default 1).' },
      { name: 'to', in: 'query', type: 'integer', description: 'Last line.' },
      { name: 'repo', in: 'query', type: 'string', description: REPO_QUERY },
      { name: 'ref', in: 'query', type: 'string', description: 'Branch (default: main branch).' },
    ],
    sample: { query: 'path=server/auth.ts&from=1&to=60' },
    response: () => ({ path: 'server/auth.ts', ref: 'main', from: 1, to: 60, lines: 118, url: 'https://github.com/studio/game/blob/main/server/auth.ts', text: "import crypto from 'node:crypto';\n…" }),
  },
  {
    id: 'listRepos', method: 'GET', path: '/code/repos', auth: true, success: 200,
    summary: 'The connected repos: short name, role, purpose and how they connect',
    description:
      'The GitHub repos of the project: short name (alias) for paths like `api:server/auth.ts`, role, what each one is for, main branch, size, state of the code map and how the repos connect ' +
      '(shared packages, same tables, same addresses). With `branches=1` also the open branches and pull requests per repo with their task. Code paths without a repo refer to the main repo (`primary`). ' +
      '`text` contains the same in readable form; `hidden` counts repos that aren\'t shared with AIs.',
    params: [
      { name: 'branches', in: 'query', type: 'boolean', description: 'Also list open branches and pull requests (task, PR state, tests).' },
      { name: 'task', in: 'query', type: 'integer', description: 'Only branches of this task number, e.g. 12 for #12.' },
    ],
    sample: { query: 'branches=1' },
    response: () => ({
      text: '2 repos in this project (main repo: web). Name a repo in paths as "alias:path", e.g. api:server.\n- web = studio/web · frontend · main branch main · 412 files · …',
      primary: 'web',
      repos: [
        { alias: 'web', repo: 'studio/web', role: 'frontend', about: 'The browser app', defaultBranch: 'main', private: true, files: 412, map: { status: 'ready', at: 1795660000000, stale: false } },
        { alias: 'api', repo: 'studio/api', role: 'backend', about: 'REST API', defaultBranch: 'main', private: true, files: 230, map: { status: 'ready', at: 1795660000000, stale: false } },
      ],
      links: [{ from: 1296269, to: 1296270, kind: 'address', count: 1, names: ['POST /auth/login'] }],
      hidden: 0,
    }),
  },
  {
    id: 'updateRepo', method: 'PATCH', path: '/code/repos/:repo', auth: true, success: 200,
    summary: 'Describe a repo (role and purpose)',
    description:
      'Sets the role and one sentence about what a connected repo is for – shown in `GET /code/repos`, the briefing and the app. Only send the fields that should change; `""` removes a value. ' +
      'Short name, main repo, selection and AI access are set by admins in the app.',
    params: [
      { name: 'repo', in: 'path', type: 'string', required: true, description: 'Short name or owner/name (URL-encoded, e.g. `studio%2Fapi`).' },
      { name: 'role', in: 'body', type: 'string', values: [...REPO_ROLES, ''], description: 'Role of the repo; `""` removes it.' },
      { name: 'about', in: 'body', type: 'string', description: 'One sentence (at most 200 characters); `""` removes it.' },
    ],
    sample: { path: { repo: 'api' }, body: { role: 'backend', about: 'REST API' } },
    response: () => ({ repo: 'studio/api', alias: 'api', role: 'backend', about: 'REST API' }),
  },
  {
    id: 'getStats', method: 'GET', path: '/stats', auth: true, success: 200,
    summary: 'Statistics: what was done when, by whom and with how much effort',
    description:
      'The same numbers as in the app under Tasks → Statistics: tasks done per week and month (by person), open/done over time, cycle time, overdue tasks, ' +
      'sprints (planned/done, burndown, review as text), people, share of humans and AI, features (goal/feature with linked tasks: effort, done date), ' +
      'the month with the most finished features and the most effort, activity by weekday and hour (UTC). All filters are optional. ' +
      'If the team has turned off per-person statistics (`perPerson: false`), `byPerson`, `people` and all names stay empty, and the `assignee` filter is rejected with 400.',
    params: [
      { name: 'from', in: 'query', type: 'string', description: 'From this day (YYYY-MM-DD).' },
      { name: 'to', in: 'query', type: 'string', description: 'Up to this day (YYYY-MM-DD).' },
      { name: 'assignee', in: 'query', type: 'string', description: 'Only tasks of this person (username).' },
      { name: 'sprint', in: 'query', type: 'string', description: 'Only this sprint (ID or `active`).' },
      { name: 'label', in: 'query', type: 'string', description: 'Only tasks with this label.' },
      { name: 'boardId', in: 'query', type: 'string', description: 'Only tasks and activity of this board.' },
    ],
    sample: { query: 'from=2026-10-01&to=2026-10-31' },
    response: () => ({
      perPerson: true,
      range: { from: '2026-10-01', to: '2026-10-31' },
      totals: { created: 31, done: 24, open: 18, overdue: 2, effortDone: 61, avgCycleDays: 3.4, medianCycleDays: 2.1 },
      doneByMonth: [{ period: '2026-10', total: 24, effort: 61, byPerson: { Mia: 14, Ben: 10 } }],
      people: [{ userId: 'u7Hk2LmQ9xTe', name: 'Mia', done: 14, effort: 38, open: 7 }],
      humansVsAi: { tasksDone: { human: 21, ai: 3 }, tasksCreated: { human: 19, ai: 12 }, boardChanges: { human: 140, ai: 22 } },
      sprints: [{ id: 'Xy7Qw2ErTz8U', name: 'Sprint 3', status: 'done', startDate: '2026-10-05', endDate: '2026-10-18', planned: 12, done: 11, effortPlanned: 30, effortDone: 27 }],
      sprintReview: { sprintId: 'Xy7Qw2ErTz8U', name: 'Sprint 3', goal: 'First playable level', status: 'done', done: 11, total: 12, goalReached: false, left: ['Jump animation'], byPerson: [{ name: 'Mia', done: 7 }, { name: 'Ben', done: 4 }], text: 'Sprint “Sprint 3” (goal: First playable level): 11 of 12 tasks done. Left over: “Jump animation”. Done by: Mia 7, Ben 4.' },
      features: [{ id: 'g7Hk2LmQ9xTe', boardId: 'Bq3Lm9xTz2Kd', name: 'Login with an account', state: 'done', tasks: 5, done: 5, effort: 13, startedAt: '2026-10-02', doneAt: '2026-10-20', days: 18.2 }],
      bestMonths: { features: { month: '2026-10', count: 3 }, effort: { month: '2026-10', effort: 61 } },
      '…': 'plus doneByWeek, flow, slowest, overdue, burndown, featuresByMonth, heatmap (7 weekdays × 24 hours), activeBoards',
    }),
  },
  {
    id: 'getBriefing', method: 'GET', path: '/briefing', auth: true, success: 200,
    summary: 'Project briefing: the overview of the whole project',
    description:
      'Everything important in one call – the best first step for an AI joining the project: project description, current goal (running sprint, next milestone, goals in progress), ' +
      'the building blocks (items per type from the structure), open and made decisions, terms, rules and hints, all boards with their frames and their summary (description of the frame) ' +
      'and the latest changes. Every entry names its verification state (`check`: verified, unverified (AI), changed since verification, verification outdated). ' +
      'Choice values of the templates in an entry (e.g. the importance of a hint) appear as English text; reading the item itself returns the stored value. ' +
      'With `format=text` you get the same as compact Markdown, the way AIs get it over MCP.',
    params: [
      { name: 'boardId', in: 'query', type: 'string', description: 'Only summarize this board.' },
      { name: 'format', in: 'query', type: 'string', description: '`text` for Markdown instead of JSON.' },
    ],
    response: () => ({
      team: 'Game studio', description: 'A 2D platformer for mobile devices. Server in Node, client in Godot.', generatedAt: '2026-11-26T03:00:00.000Z',
      counts: { boards: 3, items: 412, structured: 37, unverifiedAi: 4 },
      trust: { verified: 21, unverifiedAi: 3, changedSinceVerification: 2, verificationOutdated: 1, noVerification: 10, reviewAfterDays: 90 },
      now: {
        sprints: [{ name: 'Sprint 3', goal: 'First playable level', endDate: '2027-02-14', tasks: 9, done: 4 }],
        nextMilestone: { title: 'Game release', date: '2027-03-15', inDays: 109, openTasksDue: 5 }, openTasks: { todo: 6, doing: 2 },
        goals: [{ id: 'g7Hk2LmQ9xTe', board: 'Bq3Lm9xTz2Kd', name: 'Login with an account', state: 'in progress', check: 'verified' }],
      },
      build: [{ kind: 'Module', total: 5, items: [{ id: 'm2Kd9sLq3PxR', board: 'Bq3Lm9xTz2Kd', name: 'Sign-in', about: 'Accounts, sessions, passwords', state: 'done', check: 'verified' }] }],
      decisions: { open: [{ id: 'd4Lm8qTz2KdE', board: 'Bq3Lm9xTz2Kd', name: 'Save games in the cloud?', check: 'unverified (AI)' }], decided: [{ id: 'd9Qw2ErTz8Ux', board: 'Bq3Lm9xTz2Kd', name: 'SQLite instead of Postgres' }] },
      terms: [{ id: 't3Jd9sLm2PqR', board: 'Bq3Lm9xTz2Kd', name: 'Quest', about: 'A task for the players with a reward' }],
      hints: [{ id: 'h8Kd2LmQ9xTz', board: 'Bq3Lm9xTz2Kd', name: 'Never prune Docker volumes', props: { Importance: 'Critical' } }],
      boards: [{ id: 'Bq3Lm9xTz2Kd', name: 'Project map', items: 230, frameCount: 6, frames: [{ id: 'f2Kd9sLq3PxR', title: 'Login flow', items: 14, summary: 'How you sign in: form, check, session' }] }],
      framesWithoutSummary: 3,
      recent: [{ at: '2026-11-26 02:14', text: 'Claude (Mia) added 1 note on the board “Project map”' }],
    }),
  },
  {
    id: 'searchItems', method: 'GET', path: '/search', auth: true, success: 200,
    summary: 'Search all boards',
    description:
      'Searches all of the team\'s boards by text (in text, title, name, description, link and fields), by type from the structure and by status. Per match: board, ID, type, status, frame, ' +
      'a text passage with the search term and the verification state. Give at least one of `text`, `roles` or `state`.',
    params: [
      { name: 'text', in: 'query', type: 'string', description: 'Search term (case doesn\'t matter).' },
      { name: 'roles', in: 'query', type: 'string', description: 'Types from the structure, separated by commas (name or ID), e.g. `Interface,Module`.' },
      { name: 'state', in: 'query', type: 'string', description: 'Status from the structure, e.g. `in progress`.' },
      { name: 'boardId', in: 'query', type: 'string', description: 'Only on this board.' },
      { name: 'limit', in: 'query', type: 'integer', description: 'At most this many matches (default 30, maximum 100).' },
    ],
    sample: { query: 'text=login&roles=Module' },
    response: () => ({
      total: 1,
      items: [{ board: { id: 'Bq3Lm9xTz2Kd', name: 'Project map' }, id: 'm2Kd9sLq3PxR', type: 'shape', name: 'Sign-in', role: 'Module', state: 'done', frame: { id: 'f2Kd9sLq3PxR', title: 'Login flow' }, snippet: 'Sign-in · Accounts, sessions, passwords · login via /auth/login…', check: 'verified' }],
    }),
  },
  {
    id: 'getKnowledgeGraph', method: 'GET', path: '/graph', auth: true, success: 200,
    summary: 'Knowledge graph: items of all boards and how they are connected',
    description:
      'The building blocks of all boards as nodes (items with a type from the structure, tables and everything an arrow is attached to; with `scope=all` also notes, texts and links) ' +
      'and their arrows as connections with the connection type. Node IDs are `boardId:itemId`. Arrows only exist within one board; items with the same name and type on different boards ' +
      'are linked as `derived: "same_name"` (nobody drew that line; switch off with `sameName=false`). Three forms: without `focus` the overview (islands, hubs, items without a connection); ' +
      'with `focus` everything up to `depth` steps around one item (`hop` per node); with `focus` and `to` the shortest path between two items (`path`, at most 8 steps). ' +
      'With `focus`, `filter` repeats the filter and counts the “same name” links of focus and target without it – together with `degree` it tells whether an empty result means “no connection” or only that `roles` or `sameName=false` hide it. ' +
      'Every node carries `url` (the item in the app), the answer `graphUrl` (the graph page). With `format=text` you get the same as compact Markdown, the way AIs get it over MCP. ' +
      'At most 30 calls per minute per key; large answers are gzip-compressed if you send `Accept-Encoding: gzip`.',
    params: [
      { name: 'focus', in: 'query', type: 'string', description: 'An item: `boardId:itemId`, its item ID or its exact name. Without `to`: its neighborhood.' },
      { name: 'to', in: 'query', type: 'string', description: 'With `focus`: a second item (same forms) – returns the shortest path between the two.' },
      { name: 'depth', in: 'query', type: 'integer', description: 'With `focus`: how many steps away (1–3, default 1).' },
      { name: 'directed', in: 'query', type: 'boolean', description: 'With `to`: only follow arrows in their direction (`true`; arrows without arrowhead count both ways).' },
      { name: 'roles', in: 'query', type: 'string', description: 'Only items of these types from the structure, separated by commas (name or ID); `focus` and `to` always stay.' },
      { name: 'scope', in: 'query', type: 'string', values: ['core', 'all'], description: '`core` (default): building blocks. `all`: also notes, texts and links without type or connection.' },
      { name: 'sameName', in: 'query', type: 'boolean', description: '`false`: no derived “same name” connections between boards.' },
      { name: 'boardId', in: 'query', type: 'string', description: 'Only this board.' },
      { name: 'limit', in: 'query', type: 'integer', description: 'At most this many items (default 200, maximum 2000); the most connected come first.' },
      { name: 'format', in: 'query', type: 'string', description: '`text` for Markdown instead of JSON.' },
    ],
    sample: { query: 'focus=Sign-in&depth=2' },
    response: (o) => ({
      generatedAt: '2026-12-08T09:30:00.000Z', team: 'Game studio', scope: 'core',
      focus: { id: 'Bq3Lm9xTz2Kd:m2Kd9sLq3PxR', depth: 2 }, path: null,
      filter: { roles: [], sameName: true, board: null, sameNameLinks: { 'Bq3Lm9xTz2Kd:m2Kd9sLq3PxR': 0 } },
      boards: [{ id: 'Bq3Lm9xTz2Kd', name: 'Project map', color: 'blue', nodes: 2 }],
      kinds: [{ id: 'module', name: 'Module', icon: 'module', color: 'teal', count: 1 }],
      relations: [{ id: 'calls', name: 'calls', dashed: false, count: 1 }],
      statuses: [{ id: 'done', name: 'done', color: 'green', count: 1 }],
      nodes: [
        { id: 'Bq3Lm9xTz2Kd:m2Kd9sLq3PxR', board: 'Bq3Lm9xTz2Kd', item: 'm2Kd9sLq3PxR', type: 'shape', name: 'Sign-in', kind: 'module', state: 'done', about: 'Accounts, sessions, passwords', group: 'Login flow', code: ['server/auth.ts'], check: 'verified', degree: 1, core: true, hop: 0, url: `${o}/t/${TEAM}/b/Bq3Lm9xTz2Kd?item=m2Kd9sLq3PxR` },
        { id: 'Bq3Lm9xTz2Kd:a7Kd2LmQ9xTz', board: 'Bq3Lm9xTz2Kd', item: 'a7Kd2LmQ9xTz', type: 'shape', name: 'Login page', degree: 1, core: true, hop: 1, url: `${o}/t/${TEAM}/b/Bq3Lm9xTz2Kd?item=a7Kd2LmQ9xTz` },
      ],
      edges: [{ id: 'Bq3Lm9xTz2Kd:l4Pd8sLq2PxR', from: 'Bq3Lm9xTz2Kd:a7Kd2LmQ9xTz', to: 'Bq3Lm9xTz2Kd:m2Kd9sLq3PxR', rel: 'calls', arrow: true, dashed: false }],
      hubs: ['Bq3Lm9xTz2Kd:m2Kd9sLq3PxR', 'Bq3Lm9xTz2Kd:a7Kd2LmQ9xTz'],
      counts: { nodes: 2, edges: 1, derived: 0, isolated: 0, islands: 1, largestIsland: 2, totalNodes: 2, truncated: false, danglingLines: 0 },
      graphUrl: `${o}/t/${TEAM}/graph?node=Bq3Lm9xTz2Kd%3Am2Kd9sLq3PxR`,
    }),
  },
  {
    id: 'lookupFiles', method: 'GET', path: '/lookup', auth: true, success: 200,
    summary: 'File → building block: what does a file from the code belong to?',
    description:
      'Looks up files through the structure\'s code references (e.g. “Code path” on modules): building block with type, status and verification state, its frame, connections, ' +
      'rules and decisions about it, open tasks and whether someone is working there right now. A folder returns all building blocks inside it. Meant for AIs before they change files.',
    params: [
      { name: 'path', in: 'query', type: 'string', required: true, description: 'One to ten paths relative to their repo, separated by commas; with several repos as `api:server/auth.ts` – or absolute paths from your working copy.' },
      { name: 'repo', in: 'query', type: 'string', description: 'Repo for paths without one: short name (see GET /code/repos) or owner/name.' },
    ],
    sample: { query: 'path=server/auth.ts' },
    response: () => ({ files: [{ path: 'server/auth.ts', matches: [{ id: 'm2Kd9sLq3PxR', board: 'Bq3Lm9xTz2Kd', name: 'Sign-in', kind: 'Module', state: 'done', check: 'verified', field: 'Code path', ref: 'server/auth.ts', exact: true, frame: { id: 'f2Kd9sLq3PxR', title: 'Login flow' }, connections: [{ direction: 'in', relation: 'calls', other: { id: 'a1Kd9sLq3PxR', name: 'POST /auth/login', role: 'Interface' } }], rules: ['Hint “Never log passwords” [h8Kd2LmQ9xTz]'], openTasks: [{ title: 'Build the login page', status: 'doing' }], working: [] }] }] }),
  },
  {
    id: 'getProjectMap', method: 'GET', path: '/project-map', auth: true, success: 200,
    summary: 'Project map for the repo (PROJECT_MAP.md)',
    description: 'The briefing plus a table “file → building block” from all code references, as Markdown. For the PROJECT_MAP.md file in the repo – only ever generated, never edited by hand.',
    params: [{ name: 'repo', in: 'query', type: 'string', description: 'Only references into this repo – the PROJECT_MAP.md for that repo. Without it: all references, with a Repo column if there are several repos.' }],
    response: () => '<!-- Generated by Incuzio … -->\n\n# Project map: Game studio\n…\n\n## File → building block (12)\n\n| Path | Building block | Kind | Board | Verification |\n…',
  },
  {
    id: 'listMarks', method: 'GET', path: '/marks', auth: true, success: 200,
    summary: 'Who is working on what right now (marks)',
    description:
      'The “I\'m working here right now” marks: who (human or AI) is working on which board, item or task, with a short sentence and expiry time. ' +
      'Expired ones aren\'t included. `text` sums it all up in one sentence. Check before bigger rebuilds and coordinate.',
    params: [],
    response: () => ({ marks: [{ id: 'Mk3Lm9xTz2Kd', boardId: 'Bq3Lm9xTz2Kd', itemId: 'f2Kd9sLq3PxR', taskId: null, actor: 'Claude (Mia)', userId: 'u7Hk2LmQ9xTe', ai: true, note: 'reworking the login flow', createdAt: 1795660000000, expiresAt: 1795667200000, text: 'Claude (Mia) – board “Project map” · frame “Login flow” [f2Kd9sLq3PxR]: reworking the login flow (until 14:30 UTC)' }] }),
  },
  {
    id: 'createMark', method: 'POST', path: '/marks', auth: true, success: 201,
    summary: 'Mark what you are working on',
    description:
      'Sets a visible “I\'m working here right now” mark on a board (`boardId`), an item on it (`itemId`) or a task (`taskId`). It disappears on its own after `minutes` (default 120, 10 to 480). ' +
      'Sending it again extends your own mark on the same target. End it with POST /marks/end.',
    params: [
      { name: 'boardId', in: 'body', type: 'string', description: 'Board (required, except for a task).' },
      { name: 'itemId', in: 'body', type: 'string', description: 'Item or frame on the board.' },
      { name: 'taskId', in: 'body', type: 'string', description: 'Task.' },
      { name: 'note', in: 'body', type: 'string', required: true, description: 'What is being worked on (at most 200 characters).' },
      { name: 'minutes', in: 'body', type: 'integer', description: 'Validity in minutes (10 to 480, default 120).' },
    ],
    sample: { body: { boardId: 'Bq3Lm9xTz2Kd', itemId: 'f2Kd9sLq3PxR', note: 'reworking the login flow', minutes: 90 } },
    response: () => ({ mark: { id: 'Mk3Lm9xTz2Kd', boardId: 'Bq3Lm9xTz2Kd', itemId: 'f2Kd9sLq3PxR', taskId: null, actor: 'Build bot (API)', userId: null, ai: true, note: 'reworking the login flow', createdAt: 1795660000000, expiresAt: 1795665400000 } }),
  },
  {
    id: 'endMarks', method: 'POST', path: '/marks/end', auth: true, success: 200,
    summary: 'End your own mark',
    description: 'Ends your own mark with `id` – or, without it, all of your own.',
    params: [{ name: 'id', in: 'body', type: 'string', description: 'ID of the mark; without it, all of your own.' }],
    sample: { body: {} },
    response: () => ({ ended: 1 }),
  },
  {
    id: 'getTimeline', method: 'GET', path: '/timeline', auth: true, success: 200,
    summary: 'Timeline: events, due dates, sprints',
    description:
      'Everything with a date at a glance, as in the app under Tasks → Timeline/Calendar: events (milestones and appointments with a period), tasks with a due date (overdue ones marked) ' +
      'and sprints. For every milestone it says how many tasks are due by then and still open. Limit to a period with `from`/`to`.',
    params: [
      { name: 'from', in: 'query', type: 'string', description: 'Only from this day (YYYY-MM-DD).' },
      { name: 'to', in: 'query', type: 'string', description: 'Only up to this day (YYYY-MM-DD).' },
    ],
    sample: { query: 'from=2027-01-01&to=2027-06-30' },
    response: () => ({
      range: { from: '2027-01-01', to: '2027-06-30' },
      events: [{ id: 'Ev4mL8qTz2Kd', title: 'Game release', kind: 'milestone', date: '2027-03-15', color: 'purple', tasks_due_by_then: 12, open_by_then: 5 }],
      tasks: [{ id: 'k3Jd9sLm2PqR', title: 'Jump animation', status: 'todo', due_date: '2027-02-20', assignee: 'mia' }],
      sprints: [{ id: 'Xy7Qw2ErTz8U', name: 'Sprint 3', status: 'active', start_date: '2027-02-01', end_date: '2027-02-14' }],
      open_tasks_without_due_date: 7,
    }),
  },
  {
    id: 'listEvents', method: 'GET', path: '/events', auth: true, success: 200,
    summary: 'Events on the timeline',
    description: 'Milestones (a single day, e.g. “Company founded”, “Product launch”) and appointments with a period (e.g. “Trade fair”). Sorted by date; limit to a period with `from`/`to`.',
    params: [
      { name: 'from', in: 'query', type: 'string', description: 'Only events on or after this day (YYYY-MM-DD).' },
      { name: 'to', in: 'query', type: 'string', description: 'Only events that start on or before this day (YYYY-MM-DD).' },
    ],
    response: (o) => ({ events: [{ id: 'Ev4mL8qTz2Kd', title: 'Game release', kind: 'milestone', date: '2027-03-15', endDate: null, color: 'purple', description: '', createdAt: 1794700800000, updatedAt: 1794700800000, url: `${o}/t/${TEAM}/tasks` }] }),
  },
  {
    id: 'createEvent', method: 'POST', path: '/events', auth: true, success: 201,
    summary: 'Add an event',
    description: 'Adds a milestone (`kind: "milestone"`) or an appointment or period (`kind: "event"`, with `endDate`) to the timeline. Everyone in the team sees it right away in the calendar and on the timeline.',
    params: EVENT_PARAMS.map((p) => (p.name === 'title' || p.name === 'date' ? { ...p, required: true } : p)),
    sample: { body: { title: 'Game release', date: '2027-03-15', kind: 'milestone', color: 'purple' } },
    response: (o) => ({ event: { id: 'Ev4mL8qTz2Kd', title: 'Game release', kind: 'milestone', date: '2027-03-15', endDate: null, color: 'purple', description: '', createdAt: 1794700800000, updatedAt: 1794700800000, url: `${o}/t/${TEAM}/tasks` } }),
  },
  {
    id: 'updateEvent', method: 'PATCH', path: '/events/:eventId', auth: true, success: 200,
    summary: 'Change or move an event',
    description: 'Changes an event. Only send the fields that change; `endDate: null` turns a period back into a single day.',
    params: [{ name: 'eventId', in: 'path', type: 'string', required: true, description: 'ID of the event (from GET /events).' }, ...EVENT_PARAMS],
    sample: { path: { eventId: 'Ev4mL8qTz2Kd' }, body: { date: '2027-04-01' } },
    response: (o) => ({ event: { id: 'Ev4mL8qTz2Kd', title: 'Game release', kind: 'milestone', date: '2027-04-01', endDate: null, color: 'purple', description: '', createdAt: 1794700800000, updatedAt: 1794704400000, url: `${o}/t/${TEAM}/tasks` } }),
  },
  {
    id: 'deleteEvent', method: 'DELETE', path: '/events/:eventId', auth: true, success: 200,
    summary: 'Delete an event (only with permission to delete)',
    description: 'Deletes an event from the timeline. Only for keys that an admin has allowed to delete (otherwise 403). The response contains the deleted event in full, so it can be created again.',
    params: [{ name: 'eventId', in: 'path', type: 'string', required: true, description: 'ID of the event.' }],
    sample: { path: { eventId: 'Ev4mL8qTz2Kd' } },
    response: () => ({ deleted: [{ id: 'Ev4mL8qTz2Kd', title: 'Game release', kind: 'milestone', date: '2027-03-15', color: 'purple' }] }),
  },
  {
    id: 'listSprints', method: 'GET', path: '/sprints', auth: true, success: 200,
    summary: 'Sprints with progress',
    description: `All of the team's sprints with goal, period, status (${SPRINT_STATUSES.join(', ')}) and how many of their tasks are already done.`,
    params: [],
    response: () => ({ sprints: [sprint()] }),
  },
  {
    id: 'createSprint', method: 'POST', path: '/sprints', auth: true, success: 201,
    summary: 'Create a sprint',
    description: 'Creates a sprint. Afterwards you assign tasks to it via `sprint` when creating or changing a task.',
    params: SPRINT_BODY.map((p) => (p.name === 'name' ? { ...p, required: true } : p)),
    sample: { body: { name: 'Sprint 3', goal: 'Playable prototype', startDate: '2026-11-16', endDate: '2026-11-29' } },
    response: () => ({ sprint: { ...sprint(), status: 'planned', tasksTotal: 0, tasksDone: 0 } }),
  },
  {
    id: 'updateSprint', method: 'PATCH', path: '/sprints/:sprintId', auth: true, success: 200,
    summary: 'Change, start or complete a sprint',
    description: 'Changes a sprint. Only send the fields that should change. `{"status":"active"}` starts it, `{"status":"done"}` completes it.',
    params: [{ name: 'sprintId', in: 'path', type: 'string', required: true, description: 'ID of the sprint (from GET /sprints).' }, ...SPRINT_BODY],
    sample: { path: { sprintId: 'Xy7Qw2ErTz8U' }, body: { status: 'active' } },
    response: () => ({ sprint: sprint() }),
  },
  {
    id: 'listActivity', method: 'GET', path: '/activity', auth: true, success: 200,
    summary: 'Latest activity',
    description:
      'The team\'s activity log, newest entries first: who created, edited, completed, commented on or deleted what. ' +
      '`summary` is the finished sentence; `text` and `summary` come in the language of the request (header `X-Lang` or `Accept-Language`; default English). To fetch only what is new, pass the `createdAt` of the last entry you saw as `since`.',
    params: [
      { name: 'limit', in: 'query', type: 'integer', description: 'At most this many entries (default 50, maximum 200).' },
      { name: 'since', in: 'query', type: 'integer', description: 'Only entries after this point in time (milliseconds since 1970, like `createdAt`).' },
      { name: 'category', in: 'query', type: 'string', values: ACTIVITY_CATEGORIES, description: 'Only entries of this kind. `items` are changes on the boards.' },
    ],
    sample: { query: 'limit=20&category=tasks' },
    response: (o) => ({
      activity: [{
        id: 128, category: 'tasks', kind: 'task.done', actor: 'Mia', text: 'completed the task “Jump animation”',
        summary: 'Mia completed the task “Jump animation”', createdAt: 1794704400000, url: `${o}/t/${TEAM}/tasks`,
      }],
    }),
  },
  {
    id: 'listReports', method: 'GET', path: '/reports', auth: true, success: 200,
    summary: 'Saved reports (sprint report, weekly status, project status)',
    description:
      'The team\'s saved reports, newest first – without their content (read it with GET /reports/:reportId). Reports are frozen snapshots: their numbers never change. ' +
      '`title` comes in the language of the request (automatic titles like “Sprint report: Sprint 3”); `customTitle` says whether someone gave it a title of their own. ' +
      '`note` is the conclusion (Markdown) with `noteBy`/`noteAt`; `via` says where the report was created (`app`, `chat` = Claude in the app, `api`). ' +
      '`params` holds the resolved settings (sprint ID, Monday of the week, time zone) – send them to POST /reports to create the same report again with current numbers. ' +
      '`can.delete` says whether this key may delete it. For the next page, pass the `createdAt` of the last report as `before` (while `more` is true).',
    params: [
      { name: 'kind', in: 'query', type: 'string', values: REPORT_KINDS, description: 'Only reports of this kind.' },
      { name: 'limit', in: 'query', type: 'integer', description: `At most this many (1 to ${REPORT_LIMITS.page}, default 30).` },
      { name: 'before', in: 'query', type: 'integer', description: 'Only reports created before this point in time (milliseconds, the `createdAt` of the last report you have).' },
    ],
    sample: { query: 'kind=sprint&limit=10' },
    response: (o) => ({ reports: [reportSummary(o)], more: false }),
  },
  {
    id: 'createReport', method: 'POST', path: '/reports', auth: true, success: 201,
    summary: 'Create a report',
    description:
      'Creates and saves a report as a frozen snapshot of the current numbers. `kind` chooses what goes in: `sprint` – a sprint report (planned vs. done, added and removed tasks if the sprint start was recorded, ' +
      'burndown, done and open tasks, per person, people vs. AIs, compared with the previous sprint); `weekly` – one week from Monday to Sunday (done, started, overdue, due next week, running sprint, ' +
      'next milestone, decisions, activity, compared with the week before); `project` – the overall status (sprints, milestones, tasks by status, done per month, goals and features, decisions, building blocks, boards, review state). ' +
      'Dates are counted in German time (Europe/Berlin). Everyone in the team sees the report right away; the activity log lists it under the API key\'s name. ' +
      `Afterwards write your conclusion into it with PATCH /reports/:reportId (\`note\`). \`doc\` is the report as a document in the language of the request (sections with key figures, tables, lists, charts). ` +
      `At most ${REPORT_LIMITS.createPerMinute} reports per minute and key (429) and ${REPORT_LIMITS.perTeam} per team.`,
    params: [
      { name: 'kind', in: 'body', type: 'string', required: true, values: REPORT_KINDS, description: 'Kind of report.' },
      { name: 'sprint', in: 'body', type: 'string', description: 'Only for `sprint`: `active` (the running sprint), `last` (the last completed one) or the ID of a sprint (from GET /sprints). Default: the running sprint, otherwise the last completed one.' },
      { name: 'week', in: 'body', type: 'string', description: 'Only for `weekly`: `current`, `last` or a day (YYYY-MM-DD) in the week – not in the future, at most two years back. Default: the current week, on Mondays the last one.' },
      { name: 'title', in: 'body', type: 'string', description: `Own title (at most ${REPORT_LIMITS.title} characters). Without it the report gets an automatic title in the reader's language.` },
      { name: 'note', in: 'body', type: 'string', description: `Conclusion right away (Markdown, at most ${REPORT_LIMITS.note} characters).` },
    ],
    sample: { body: { kind: 'sprint', sprint: 'active' } },
    response: (o) => ({ report: { ...reportSummary(o), note: '', noteBy: null, noteAt: null, can: { delete: false } }, doc: reportDocSample() }),
  },
  {
    id: 'getReport', method: 'GET', path: '/reports/:reportId', auth: true, success: 200,
    summary: 'Read a report (JSON, Markdown or PDF)',
    description:
      'One saved report. `format` chooses the form: `json` (default) returns `report` (as in the list), `facts` (the frozen data – numbers, days, titles, names, IDs like `doing`; no finished sentences, `v` is the version) ' +
      'and `doc` (the report as a document in the language of the request: `title`, `subtitle`, `asOf`, `caveats` = “good to know”, `note` and `sections` with blocks of the types `kpis`, `table`, `list`, `text` and `chart`). ' +
      '`md` returns the report as a Markdown file, `pdf` as a PDF file (A4 portrait) – both in the language of the request (header `X-Lang` or `Accept-Language`; default English), ' +
      'with the file name in `Content-Disposition` and the kind of report in the `X-Report-Kind` header. Files count towards the export limit: at most 20 per minute and key (together with the other exports).',
    params: [
      { name: 'reportId', in: 'path', type: 'string', required: true, description: 'ID of the report (from GET /reports).' },
      { name: 'format', in: 'query', type: 'string', values: ['json', 'md', 'pdf'], description: '`json` (default), `md` or `pdf`.' },
    ],
    sample: { path: { reportId: 'Rp4mL8qTz2Kd' } },
    response: (o) => ({
      report: reportSummary(o),
      facts: {
        v: 1, kind: 'sprint', team: 'Game studio', tz: -60, at: 1796650320000,
        sprint: { id: 'Xy7Qw2ErTz8U', name: 'Sprint 3', goal: 'Playable prototype', status: 'active', startDate: '2026-12-01', endDate: '2026-12-14', startedAt: 1796112000000, endedAt: null },
        planBasis: 'start', endBasis: 'now',
        totals: { planned: 24, added: 3, removed: 1, done: 15, open: 11, effortPlanned: 55, effortDone: 34, overdue: 2, avgCycleDays: 2.4, medianCycleDays: 1.8 },
        prev: { name: 'Sprint 2', planned: 20, done: 12, effortDone: 29 },
        '…': 'plus burndown, done, open, changes (tasks with number, title, status, assignee, effort, due date, done on, done by), cut, people, ai, guessed',
      },
      doc: reportDocSample(),
    }),
  },
  {
    id: 'updateReport', method: 'PATCH', path: '/reports/:reportId', auth: true, success: 200,
    summary: 'Rename a report or write its conclusion',
    description:
      'Changes the title or the conclusion of a report – send at least one of them. `title` with an empty text brings back the automatic title; `note` replaces the conclusion (Markdown), an empty text removes it. ' +
      'Everyone in the team sees it right away; the first conclusion of a report appears in the activity log. The numbers of the report never change.',
    params: [
      { name: 'reportId', in: 'path', type: 'string', required: true, description: 'ID of the report.' },
      { name: 'title', in: 'body', type: 'string', description: `New title (at most ${REPORT_LIMITS.title} characters); empty = automatic title.` },
      { name: 'note', in: 'body', type: 'string', description: `Conclusion (Markdown, at most ${REPORT_LIMITS.note} characters); empty = remove it.` },
    ],
    sample: { path: { reportId: 'Rp4mL8qTz2Kd' }, body: { note: 'Release candidate is ready, sound is still missing.' } },
    response: (o) => ({ report: reportSummary(o) }),
  },
  {
    id: 'deleteReport', method: 'DELETE', path: '/reports/:reportId', auth: true, success: 200,
    summary: 'Delete a report (only with permission to delete)',
    description:
      'Deletes a saved report for good – there is no trash for reports; files downloaded before stay untouched. Only for keys that an admin has allowed to delete (otherwise 403). ' +
      'The response names the deleted report (title, period, conclusion).',
    params: [{ name: 'reportId', in: 'path', type: 'string', required: true, description: 'ID of the report.' }],
    sample: { path: { reportId: 'Rp4mL8qTz2Kd' } },
    response: (o) => ({ deleted: [reportSummary(o)] }),
  },
  {
    id: 'listPages', method: 'GET', path: '/boards/:boardId/pages', auth: true, success: 200,
    summary: 'Pages of a notebook',
    description:
      'All pages of a notebook in the order of the page list (each page, then its subpages) – without their text. `parentId` is the page above (null = top level), `version` grows with every change of title or text, ' +
      '`changedBy`/`changedByAi` say who changed it last. `trash` lists deleted pages that can still be restored (30 days). A canvas board returns 400.',
    params: [NOTEBOOK_PARAM],
    sample: { path: { boardId: NOTEBOOK } },
    response: (o) => ({
      notebook: { id: NOTEBOOK, name: 'Team notes', url: `${o}/t/${TEAM}/b/${NOTEBOOK}` },
      pages: [{ ...pageInfoSample(o), id: 'Pg1aK4mZx7Hc', parentId: null, title: 'Meetings', position: 1 }, pageInfoSample(o)],
      trash: [],
    }),
  },
  {
    id: 'createPages', method: 'POST', path: '/boards/:boardId/pages', auth: true, success: 201,
    summary: 'Write new pages',
    description:
      `Creates one page (fields directly in the body) or several (\`pages\`, at most ${PAGE_LIMITS.createPerCall}, all or nothing) in a notebook. New pages go to the end; \`after\` places one after a sibling, ` +
      `\`parent\` or \`parent_index\` makes it a subpage. ${PAGE_MD_NOTE} Everyone who has the notebook open sees the pages right away; the activity log lists them under the key's name. ` +
      `At most ${PAGE_LIMITS.perNotebook} pages per notebook and 60 new pages per minute and key.`,
    params: [
      NOTEBOOK_PARAM,
      ...PAGE_FIELDS.filter((f) => f.name !== 'parent_index').map((f) => ({ ...f, in: 'body' as const })),
      { name: 'pages', in: 'body', type: 'array', of: 'object', fields: PAGE_FIELDS, description: 'Several pages in order (instead of the fields above).' },
    ],
    sample: { path: { boardId: NOTEBOOK }, body: { pages: [{ title: 'Retro Sprint 3', body: '## Went well\n\n- Daily standups' }, { title: 'Ideas', parent_index: 0 }] } },
    response: (o) => ({ pages: [pageDocSample(o)] }),
  },
  {
    id: 'searchPages', method: 'GET', path: '/pages/search', auth: true, success: 200,
    summary: 'Search the notebooks',
    description: 'Searches titles and texts of all pages in the team\'s notebooks (or one notebook with `boardId`). Every word must appear; title matches come first. Each hit has the notebook, `path` (the pages above it) and a text passage.',
    params: [
      { name: 'q', in: 'query', type: 'string', required: true, description: 'Search words (case-insensitive).' },
      { name: 'boardId', in: 'query', type: 'string', description: 'Only this notebook.' },
      { name: 'limit', in: 'query', type: 'integer', description: `At most this many hits (default ${PAGE_LIMITS.searchHits}, maximum 100).` },
    ],
    sample: { query: 'q=jump%20animation' },
    response: (o) => ({ hits: [{ id: PAGE, boardId: NOTEBOOK, boardName: 'Team notes', title: 'Meeting 12/07/2026', snippet: '… Redraw the jump animation …', path: 'Meetings', url: `${o}/t/${TEAM}/b/${NOTEBOOK}?page=${PAGE}` }] }),
  },
  {
    id: 'getPage', method: 'GET', path: '/boards/:boardId/pages/:pageId', auth: true, success: 200,
    summary: 'Read a page',
    description:
      'One page with its text as Markdown (`body`), `version`, who changed it last, linked `tasks` and `backlinks` (pages and items that link to it). With `format=md` the page comes as a Markdown file ' +
      '(title as `#` heading). Send the `version` you read as `ifVersion` when you change the page.',
    params: [NOTEBOOK_PARAM, PAGE_PARAM, { name: 'format', in: 'query', type: 'string', values: ['json', 'md'], description: '`json` (default) or `md`.' }],
    sample: { path: { boardId: NOTEBOOK, pageId: PAGE } },
    response: (o) => ({ page: pageDocSample(o) }),
  },
  {
    id: 'updatePage', method: 'PATCH', path: '/boards/:boardId/pages/:pageId', auth: true, success: 200,
    summary: 'Change or move a page',
    description:
      'Changes the title, replaces the text (`body`) or adds to it (`append` at the end, `prepend` at the top – not together with `body`). `parent` and `after` move the page with its subpages ' +
      '(`parent` empty = top level, `after` “first” = first place). With `ifVersion` nothing is overwritten: if the page has a newer version, the answer is 409 with the current page in `page`. ' +
      'Before someone else changes a page, the previous state is kept as an earlier version that people can restore in the app.',
    params: [
      NOTEBOOK_PARAM, PAGE_PARAM,
      { name: 'title', in: 'body', type: 'string', description: `New title (at most ${PAGE_LIMITS.title} characters).` },
      { name: 'body', in: 'body', type: 'string', description: `The whole new text. ${PAGE_MD_NOTE}` },
      { name: 'append', in: 'body', type: 'string', description: 'Markdown added at the end.' },
      { name: 'prepend', in: 'body', type: 'string', description: 'Markdown added at the top.' },
      { name: 'ifVersion', in: 'body', type: 'integer', description: 'The version you read. If the page has changed since, nothing is saved (409).' },
      { name: 'parent', in: 'body', type: 'string', description: 'Move it under this page; empty = top level.' },
      { name: 'after', in: 'body', type: 'string', description: 'Move it right after this sibling page; “first” = first place.' },
    ],
    sample: { path: { boardId: NOTEBOOK, pageId: PAGE }, body: { append: '- [ ] Check the landing sound', ifVersion: 4 } },
    response: (o) => ({ page: { ...pageDocSample(o), version: 5, changedBy: 'Build bot (API)', changedByAi: true } }),
  },
  {
    id: 'deletePage', method: 'DELETE', path: '/boards/:boardId/pages/:pageId', auth: true, success: 200,
    summary: 'Delete a page (only with permission to delete)',
    description: `Moves a page with its subpages to the notebook's trash – only for keys that may delete (otherwise 403). It can be restored for ${PAGE_LIMITS.trashDays} days.`,
    params: [NOTEBOOK_PARAM, PAGE_PARAM],
    sample: { path: { boardId: NOTEBOOK, pageId: PAGE } },
    response: () => ({ deleted: [{ id: PAGE, boardId: NOTEBOOK, title: 'Meeting 12/07/2026', parentId: 'Pg1aK4mZx7Hc' }], restoreUntil: 1799233200000 }),
  },
  {
    id: 'restorePage', method: 'POST', path: '/boards/:boardId/pages/:pageId/restore', auth: true, success: 200,
    summary: 'Restore a deleted page',
    description: 'Brings a page from the trash back, with the subpages deleted together with it. If its parent page is gone, it comes back at the top level.',
    params: [NOTEBOOK_PARAM, PAGE_PARAM],
    sample: { path: { boardId: NOTEBOOK, pageId: PAGE } },
    response: (o) => ({ page: pageDocSample(o) }),
  },
];

/** Routen der Web-App selbst (Anmeldung per Cookie). Nicht für Bots gedacht und ohne Zusage, dass sie stabil bleiben. */
export const INTERNAL: [method: string, path: string, summary: string, access: string][] = [
  ['GET', '/', 'Signpost to the public API', 'public'],
  ['GET', '/config', 'Settings for the sign-in page (registration open?, upload limit, privacy/imprint links)', 'public'],
  ['POST', '/auth/register', 'Create an account', 'public (in invite mode only with an invite code)'],
  ['POST', '/auth/login', 'Sign in with username or email', 'public'],
  ['POST', '/auth/logout', 'Sign out', 'public'],
  ['GET', '/me', 'Your own account', 'signed in'],
  ['PATCH', '/me', 'Change display name and color', 'signed in'],
  ['PUT', '/me/avatar', 'Set a profile picture (image: data: address, PNG/JPEG/WebP up to 400 KB)', 'signed in'],
  ['DELETE', '/me/avatar', 'Remove the profile picture', 'signed in'],
  ['GET', '/avatars/:id', 'Fetch the picture of a person or a team', 'signed in'],
  ['GET', '/teams', 'Your own teams', 'signed in'],
  ['POST', '/teams', 'Create a team', 'signed in'],
  ['GET', '/teams/:teamId', 'Team with members and boards', 'member'],
  ['PATCH', '/teams/:teamId', 'Rename the team, choose icon and color, change the project description, turn per-person statistics on/off (name, icon, color, description, statsPerPerson)', 'admin'],
  ['PUT', '/teams/:teamId/avatar', 'Set the team picture (image: data: address, PNG/JPEG/WebP up to 400 KB)', 'admin'],
  ['DELETE', '/teams/:teamId/avatar', 'Remove the team picture', 'admin'],
  ['DELETE', '/teams/:teamId', 'Delete the team', 'owner'],
  ['POST', '/teams/:teamId/invite', 'Renew the invite link', 'admin'],
  ['GET', '/invite/:code', 'Check an invite (name of the team)', 'public'],
  ['POST', '/join', 'Join a team with an invite code', 'signed in'],
  ['PATCH', '/teams/:teamId/members/:userId', 'Change a member\'s roles, grant permissions', 'member (own roles), admin, owner (permissions)'],
  ['DELETE', '/teams/:teamId/members/:userId', 'Remove a member or leave the team', 'member (themselves), admin'],
  ['POST', '/teams/:teamId/boards', 'Create a board', 'member'],
  ['PATCH', '/boards/:boardId', 'Rename a board, change icon and color', 'member'],
  ['DELETE', '/boards/:boardId', 'Delete a board', 'admin or whoever created it'],
  ['GET', '/teams/:teamId/tasks', 'Tasks and sprints', 'member'],
  ['POST', '/teams/:teamId/tasks', 'Create a task', 'member'],
  ['GET', '/teams/:teamId/tasks/export', 'Export tasks as a file (PDF, CSV, TXT, JSON; filters: status, assignee, sprint, group, details, tz)', 'member'],
  ['PATCH', '/tasks/:taskId', 'Change a task', 'member'],
  ['DELETE', '/tasks/:taskId', 'Delete a task', 'member'],
  ['POST', '/teams/:teamId/sprints', 'Create a sprint', 'member'],
  ['PATCH', '/sprints/:sprintId', 'Change, start or complete a sprint', 'member'],
  ['DELETE', '/sprints/:sprintId', 'Delete a sprint', 'member'],
  ['GET', '/teams/:teamId/reports', 'List saved reports (kind, limit, before)', 'member'],
  ['POST', '/teams/:teamId/reports', 'Create a report (sprint report, weekly status, project status)', 'member'],
  ['GET', '/reports/:reportId', 'Read a report as a document in the language of the request', 'member'],
  ['GET', '/reports/:reportId/export', 'Download a report as Markdown or PDF', 'member'],
  ['PATCH', '/reports/:reportId', 'Rename a report or change its summary', 'member'],
  ['DELETE', '/reports/:reportId', 'Delete a report', 'creator or admin'],
  ['GET', '/boards/:boardId/pages', 'Pages of a notebook (without text) and the number of pages in the trash', 'member'],
  ['POST', '/boards/:boardId/pages', 'Create a page (blank or from the meeting template, as subpage or after another page)', 'member'],
  ['GET', '/boards/:boardId/pages/trash', 'Deleted pages of a notebook', 'member'],
  ['GET', '/boards/:boardId/pages/search', 'Search the pages of one notebook', 'member'],
  ['GET', '/boards/:boardId/pages/export', 'Export a whole notebook as Markdown or PDF (?format=md|pdf)', 'member'],
  ['GET', '/teams/:teamId/pages/search', 'Search the pages of all notebooks', 'member'],
  ['GET', '/pages/:pageId', 'Read a page with text, linked tasks and backlinks', 'member'],
  ['GET', '/pages/:pageId/export', 'Export a single notebook page as Markdown or PDF (?format=md|pdf)', 'member'],
  ['PATCH', '/pages/:pageId', 'Change title or text of a page (baseVersion: 409 if someone was faster)', 'member'],
  ['POST', '/pages/:pageId/move', 'Move a page (parent, after)', 'member'],
  ['DELETE', '/pages/:pageId', 'Move a page with its subpages to the trash', 'member'],
  ['POST', '/pages/:pageId/restore', 'Restore a page from the trash', 'member'],
  ['GET', '/pages/:pageId/versions', 'Earlier versions of a page', 'member'],
  ['GET', '/pages/:pageId/versions/:versionId', 'One earlier version with its text', 'member'],
  ['POST', '/pages/:pageId/versions/:versionId/restore', 'Bring back an earlier version', 'member'],
  ['POST', '/pages/:pageId/tasks', 'Link a task to a page', 'member'],
  ['DELETE', '/pages/:pageId/tasks/:taskId', 'Unlink a task from a page', 'member'],
  ['POST', '/teams/:teamId/events', 'Add an event (milestone or appointment) to the timeline', 'member'],
  ['PATCH', '/events/:eventId', 'Change or move an event', 'member'],
  ['DELETE', '/events/:eventId', 'Delete an event', 'member'],
  ['POST', '/teams/:teamId/files', 'Upload a file', 'member'],
  ['GET', '/files/:fileId', 'Fetch a file (with ?dl=1 as a download)', 'member'],
  ['GET', '/unfurl', 'Fetch a preview for a link (?url=)', 'signed in'],
  ['POST', '/boards/:boardId/export', 'Export a board or a selection as a file (JSON, SVG, PNG, PDF)', 'member'],
  ['GET', '/boards/:boardId/items/:itemId/thread', 'Comments and linked tasks of an item', 'member'],
  ['POST', '/boards/:boardId/items/:itemId/comments', 'Write a comment', 'member'],
  ['DELETE', '/comments/:commentId', 'Delete a comment', 'your own; admins all'],
  ['POST', '/boards/:boardId/items/:itemId/tasks', 'Attach a task to an item', 'member'],
  ['DELETE', '/boards/:boardId/items/:itemId/tasks/:taskId', 'Remove the link', 'member'],
  ['GET', '/teams/:teamId/activity', 'Activity log', 'member'],
  ['GET', '/teams/:teamId/structure', 'The team\'s structure with usage per type (Settings → Structure)', 'member'],
  ['PUT', '/teams/:teamId/structure', 'Save the structure; removed types that are still in use need a mapping (mapping)', 'admin'],
  ['GET', '/teams/:teamId/integrations', 'Settings for Claude, Discord and API keys', 'admin'],
  ['PUT', '/teams/:teamId/integrations/claude', 'Set the Anthropic key and model', 'admin'],
  ['POST', '/teams/:teamId/integrations/claude/test', 'Check the connection to Anthropic', 'admin'],
  ['PUT', '/teams/:teamId/integrations/discord', 'Set the Discord webhook and events', 'admin'],
  ['POST', '/teams/:teamId/integrations/discord/test', 'Send a test message to Discord', 'admin'],
  ['POST', '/teams/:teamId/tokens', 'Create an API key', 'admin'],
  ['PATCH', '/teams/:teamId/tokens/:tokenId', 'Allow or forbid deleting for an API key', 'admin'],
  ['DELETE', '/teams/:teamId/tokens/:tokenId', 'Delete an API key', 'admin'],
  ['GET', '/oauth/pending/:id', 'Pending sign-in of an AI (allow page): which AI, where it goes back to, your own teams', 'signed in'],
  ['POST', '/oauth/pending/:id', 'Allow (team, may delete) or reject the sign-in of an AI', 'signed in'],
  ['GET', '/teams/:teamId/stats', 'The team\'s statistics (filters: from, to, assignee, sprint, label, board, tz)', 'member'],
  ['GET', '/teams/:teamId/features', 'Features (goal/feature with linked tasks) with start and done date – for the lane on the timeline', 'member'],
  ['GET', '/teams/:teamId/github', 'State of the GitHub connection: set up?, connected?, shared repos', 'member'],
  ['POST', '/teams/:teamId/github/connect', 'Address for connecting to GitHub (installing the GitHub App)', 'admin'],
  ['PATCH', '/teams/:teamId/github', 'Settings: AIs may read code (aiAccess), task status follows branches (autoStatus)', 'admin'],
  ['PATCH', '/teams/:teamId/github/repos/:repoId', 'Settings of one repo: short name, role, description, AI access, part of the project, main repo', 'admin'],
  ['GET', '/teams/:teamId/github/find', 'Find files in all repos of the project (q) – from the stored file lists', 'member'],
  ['POST', '/teams/:teamId/github/refresh', 'Read repos and file lists again', 'admin'],
  ['DELETE', '/teams/:teamId/github', 'Disconnect GitHub (Incuzio forgets the connection, file lists and branches)', 'admin'],
  ['DELETE', '/teams/:teamId/github/installations/:id', 'Remove one GitHub account (installation) when repos come from several accounts – Incuzio forgets its repos', 'admin'],
  ['GET', '/teams/:teamId/github/tree', 'File list of a repo (repo, ref) – without .env, keys and the like', 'member'],
  ['GET', '/teams/:teamId/github/file', 'Content of a file (repo, path, ref), fetched when needed and kept briefly', 'member'],
  ['GET', '/teams/:teamId/github/branches', 'Branches with their distance to the main branch, pull request, tests and linked task', 'member'],
  ['POST', '/teams/:teamId/github/branches/link', 'Link a branch to a task or remove the link', 'member'],
  ['GET', '/teams/:teamId/github/branch-files', 'Files a branch changes compared to the main branch', 'member'],
  ['GET', '/teams/:teamId/github/check', 'Check code references: do these paths exist (paths, separated by commas; paths may name their repo (alias:path))?', 'member'],
  ['GET', '/teams/:teamId/news', 'New since the last visit: what others have done since (activity and code), without your own changes', 'member'],
  ['POST', '/teams/:teamId/news/seen', 'Mark news as read', 'member'],
  ['GET', '/teams/:teamId/decisions', 'All of the team\'s decisions with state, reasoning and affected building blocks', 'member'],
  ['GET', '/teams/:teamId/graph', 'Knowledge graph: building blocks of all boards with their connections (scope=core or scope=all; node=boardId:itemId adds why that node is missing)', 'member'],
  ['GET', '/teams/:teamId/code/map', 'Code map: areas, suggested building blocks, files with role and description, dependencies, tables, interfaces, heat map, comparison with the boards (branch = state of a branch instead of the main branch; repo = ID (without: main repo))', 'member'],
  ['GET', '/teams/:teamId/code/overview', 'All repos at a glance: what each contains, state of its map, how they connect (packages, tables, same addresses), ambiguous references', 'member'],
  ['GET', '/teams/:teamId/code/search', 'Search the map (q): files, functions and types, interfaces, tables (repo = ID (without: main repo; search: repo=all))', 'member'],
  ['GET', '/teams/:teamId/code/file-info', 'One file of the map: functions, interfaces, neighbors, related board items (repo = ID (without: main repo))', 'member'],
  ['POST', '/teams/:teamId/code/rebuild', 'Read the code map from GitHub again (branch = a branch instead of the main branch; repo = ID (without: main repo))', 'admin'],
  ['GET', '/teams/:teamId/ai-review', 'Daily overview of AI changes (since since) and proposals', 'member'],
  ['GET', '/teams/:teamId/ai-review/count', 'Number of open proposals (for the menu)', 'member'],
  ['POST', '/teams/:teamId/ai-review/accept', 'Accept AI changes (set the verification note): one call (batch) or all open ones since since', 'member'],
  ['POST', '/teams/:teamId/ai-review/revert', 'Undo AI changes; whatever someone changed afterwards is skipped', 'member'],
  ['POST', '/teams/:teamId/ai-proposals/:id/accept', 'Accept and carry out an AI proposal', 'member'],
  ['POST', '/teams/:teamId/ai-proposals/:id/reject', 'Reject an AI proposal', 'member'],
  ['GET', '/teams/:teamId/marks', '“I\'m working here right now” marks in the team', 'member'],
  ['POST', '/teams/:teamId/marks', 'Set a mark or extend your own (boardId, itemId, taskId, note, minutes)', 'member'],
  ['DELETE', '/teams/:teamId/marks/:id', 'End a mark', 'your own; others\' only admins'],
  ['GET', '/teams/:teamId/ai-connections', 'AIs connected to your own account (admins: everyone\'s in the team)', 'member'],
  ['PATCH', '/teams/:teamId/ai-connections/:id', 'Allow or forbid deleting for a connected AI', 'own connection or admin'],
  ['DELETE', '/teams/:teamId/ai-connections/:id', 'Disconnect an AI', 'own connection or admin'],
  ['GET', '/boards/:boardId/ai', 'Claude chat: status and conversations of the board', 'member'],
  ['POST', '/boards/:boardId/ai/messages', 'Claude chat: send a message', 'member'],
  ['GET', '/ai/chats/:chatId', 'Claude chat: history of a conversation', 'member'],
  ['POST', '/ai/chats/:chatId/stop', 'Claude chat: cancel the running answer', 'member'],
  ['DELETE', '/ai/chats/:chatId', 'Claude chat: delete a conversation', 'admin or whoever started it'],
];

// ───────────────────────── Darstellungen ─────────────────────────

const fill = (path: string, values: Record<string, string> = {}) =>
  path.replace(/:(\w+)/g, (_m, name: string) => values[name] ?? name.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase());

/** Fertiger curl-Aufruf für einen Endpunkt. */
export function curlFor(e: ApiEndpoint, origin: string): string {
  const url = `${origin}/api/v1${fill(e.path, e.sample?.path)}${e.sample?.query ? `?${e.sample.query}` : ''}`;
  const lines = [e.method === 'GET' ? `curl "${url}"` : `curl -X ${e.method} "${url}"`];
  if (e.auth) lines.push(`-H "Authorization: Bearer ${KEY}"`);
  if (e.sample?.body) lines.push('-H "Content-Type: application/json"', `-d '${JSON.stringify(e.sample.body)}'`);
  for (const f of e.sample?.form ?? []) lines.push(`-F "${f}"`);
  if (e.sample?.output) lines.push(`-o "${e.sample.output}"`);
  return lines.join(' \\\n  ');
}

const GENERAL = {
  auth: 'Every request (except /endpoints and /openapi.json) needs one of the team\'s API keys in the header “Authorization: Bearer qb_…”. The header “X-API-Key” works as an alternative. An admin creates keys in the app under Settings → Integrations → API keys; a key is valid for exactly one team.',
  errors: 'Errors come as JSON of the form {"error": "explanation"} with a matching status code: 400 invalid input, 401 key missing or invalid, 403 this key may not do that (deleting), 404 not found, 413 file too large, 429 too many requests, 500 error on the server. ' +
    'The explanation is in English; with the header X-Lang: de or X-Lang: tr (or a matching Accept-Language) it comes in German or Turkish. ' +
    'One exception: the detailed checks of the board content (item types, fields, connections, placement – the same checks the MCP tools run) always explain in English, because they are written for AI agents.',
  rateLimit: 'At most 240 requests per minute and key.',
  formats: 'Responses are JSON (UTF-8); only the file download and the exports return the file itself. Points in time are milliseconds since 1970 (like Date.now()), calendar days have the form YYYY-MM-DD. IDs are short strings. Positions and sizes on the board are pixels at 100 % zoom; x grows to the right, y downwards.',
};
const ABOUT =
  'Interface for bots, scripts and AI systems that work on the board like a person: create boards, read content, create notes, shapes, frames and whole diagrams, ' +
  'move and connect items, comment, upload and download files, export boards as JSON, SVG, PNG or PDF, read and write the pages of notebooks, maintain tasks and sprints, create reports (sprint report, weekly status, project status), fetch activity.';

/** Wie ein Programm vorgeht, das am Board arbeitet – kurz genug, um es einem Sprachmodell mitzugeben. */
const GUIDE = [
  'Get your bearings: `GET /boards` lists the boards, `GET /boards/:boardId/map` shows a board the way you see it in front of you – frames with their content, loose items, connections and free space. `GET /boards/:boardId/export?format=png` returns it as an image to look at, `format=json` the whole content for further processing.',
  'Place without calculating: when creating (`POST /boards/:boardId/items`), uploading and moving (`POST /boards/:boardId/move`) you name the neighbor instead of coordinates – `rightOf`, `leftOf`, `above`, `below` with the ID of an item – or a frame (`frame` or `into`). The server keeps a gap, moves aside and lets frames grow along. Without any position, new things land in the free space below the existing content.',
  'Flows and architectures: `POST /boards/:boardId/diagrams` takes nodes and connections and arranges them itself – that is more reliable than single items with coordinates.',
  'Connect: `POST /boards/:boardId/connections` draws labeled arrows between existing items. They follow their items when those are moved.',
  'Tidy up: `POST /boards/:boardId/tidy` sorts out diagrams (layers, right-angled arrows, nothing overlaps) – useful at the end too if connected items were created one by one. `POST /boards/:boardId/arrange` arranges loose items into a grid, row or column. Frames are groups; `POST /boards/:boardId/groups` puts one around items that belong together. `DELETE /boards/:boardId/items` moves to the trash – only with a key that may delete.',
  'Notebooks: boards with `kind` notebook consist of pages with formatted text instead of items. `GET /boards/:boardId/pages` lists them, `GET …/pages/:pageId` reads one as Markdown, `POST …/pages` writes new ones, `PATCH …/pages/:pageId` changes one (`append` adds notes at the end; send `ifVersion`), `GET /pages/search` searches all notebooks.',
  'Everything the API does, the people on the board see right away; the activity log lists it under the API key\'s name.',
];

const fieldOut = (f: ApiField): Record<string, unknown> => ({
  name: f.name,
  type: f.type,
  ...(f.of ? { of: f.of } : {}),
  required: !!f.required,
  ...(f.values ? { values: f.values } : {}),
  description: f.description,
  ...(f.fields ? { fields: f.fields.map(fieldOut) } : {}),
});

/** Der MCP-Zugang – für Agenten, die das Model Context Protocol sprechen. */
export function mcpInfo(origin: string) {
  const url = `${origin}/mcp`;
  return {
    url,
    transport: 'Streamable HTTP (stateless, without a session)',
    auth: `Authorization: Bearer ${KEY}`,
    about:
      'The same capabilities as this REST API as MCP tools: read the overview, map and content of a board, look at images, create items and whole diagrams, ' +
      'move, arrange and connect them, tidy up messy diagrams (`incuzio_tidy_board`, with arrow colors if you like), form groups (`incuzio_group_items`), draw ER models (`incuzio_create_er_model`, also from SQL), read the timeline and add events (`incuzio_list_timeline`, `incuzio_save_events`), comment, create boards, maintain tasks and sprints, create reports and write their conclusion (`incuzio_create_report`, `incuzio_update_report`), read and write the pages of notebooks (`incuzio_list_pages`, `incuzio_read_page`, `incuzio_create_pages`, `incuzio_update_page`, `incuzio_search_pages`), trash. All tools start with `incuzio_` and describe themselves. ' +
      'Deleting is only available for keys an admin has allowed it for. `incuzio_upload_from_url` fetches images and files from a public web address onto the board; ' +
      'files that only exist locally go through the REST API.',
    setup: {
      claudeCode: `claude mcp add --transport http incuzio ${url} --header "Authorization: Bearer ${KEY}"`,
      json: { mcpServers: { incuzio: { type: 'http', url, headers: { Authorization: `Bearer ${KEY}` } } } },
    },
  };
}

/** Antwort von GET /api/v1/endpoints. */
export function endpointList(origin: string) {
  return {
    name: 'Incuzio API',
    version: '1',
    description: ABOUT,
    baseUrl: `${origin}/api/v1`,
    auth: { type: 'bearer', header: `Authorization: Bearer ${KEY}`, alternativeHeader: `X-API-Key: ${KEY}`, note: GENERAL.auth },
    rateLimit: GENERAL.rateLimit,
    errors: GENERAL.errors,
    formats: GENERAL.formats,
    guide: GUIDE,
    mcp: mcpInfo(origin),
    openapi: `${origin}/api/v1/openapi.json`,
    endpoints: ENDPOINTS.map((e) => ({
      id: e.id,
      method: e.method,
      path: e.path,
      url: `${origin}/api/v1${e.path === '/' ? '/' : e.path}`,
      auth: e.auth,
      summary: e.summary,
      description: e.description,
      parameters: e.params.map((p) => ({ in: p.in, ...fieldOut(p) })),
      successStatus: e.success,
      responseType: e.binary ? 'file' : 'json',
      example: { curl: curlFor(e, origin), response: e.response(origin) },
    })),
  };
}

/** Kurzliste für GET /api/v1/ */
export const endpointLines = () => ENDPOINTS.map((e) => `${e.method} /api/v1${e.path === '/' ? '/' : e.path} – ${e.summary}`);

/** OpenAPI 3.1 – dieselben Angaben in dem Format, das Werkzeuge importieren können. */
export function openApi(origin: string) {
  const objectSchema = (fields: ApiField[]): Record<string, unknown> => {
    const required = fields.filter((f) => f.required).map((f) => f.name);
    return { type: 'object', properties: Object.fromEntries(fields.map((f) => [f.name, schemaOf(f)])), ...(required.length ? { required } : {}) };
  };
  const schemaOf = (f: ApiField): Record<string, unknown> => {
    if (f.type === 'file') return { type: 'string', format: 'binary', description: f.description };
    if (f.type === 'array') {
      return { type: 'array', description: f.description, items: f.of === 'object' ? objectSchema(f.fields ?? []) : { type: 'string', ...(f.values ? { enum: [...f.values] } : {}) } };
    }
    if (f.type === 'object') return { ...objectSchema(f.fields ?? []), description: f.description };
    return { type: f.type, ...(f.values ? { enum: [...f.values] } : {}), description: f.description };
  };
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const path = e.path.replace(/:(\w+)/g, '{$1}');
    const body = e.params.filter((p) => p.in === 'body' || p.in === 'form');
    const media = body.some((p) => p.in === 'form') ? 'multipart/form-data' : 'application/json';
    (paths[path] ??= {})[e.method.toLowerCase()] = {
      operationId: e.id,
      summary: e.summary,
      description: e.description,
      ...(e.auth ? {} : { security: [] }),
      parameters: e.params.filter((p) => p.in === 'path' || p.in === 'query').map((p) => ({
        name: p.name, in: p.in, required: p.in === 'path' || !!p.required, description: p.description,
        schema: { type: p.type, ...(p.values ? { enum: [...p.values] } : {}) },
      })),
      ...(body.length ? {
        requestBody: { required: true, content: { [media]: { schema: objectSchema(body), ...(e.sample?.body ? { example: e.sample.body } : {}) } } },
      } : {}),
      responses: {
        [String(e.success)]: e.binary
          ? { description: 'The file itself', content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } }
          : { description: 'Success', content: { 'application/json': { schema: { type: 'object' }, example: e.response(origin) } } },
        ...(e.auth ? { '401': { $ref: '#/components/responses/Error' }, '429': { $ref: '#/components/responses/Error' } } : {}),
        ...(e.params.length ? { '400': { $ref: '#/components/responses/Error' }, '404': { $ref: '#/components/responses/Error' } } : {}),
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Incuzio API', version: '1', description: [ABOUT, GENERAL.auth, GENERAL.errors, GENERAL.rateLimit, GENERAL.formats, ...GUIDE].join('\n\n') },
    servers: [{ url: `${origin}/api/v1` }],
    security: [{ apiKey: [] }],
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'The team\'s API key (starts with qb_).' } },
      parameters: {
        lang: { name: 'X-Lang', in: 'header', required: false, description: 'Language of error messages and activity texts: en (default), de or tr. The detailed checks of board content (item types, fields, connections) always answer in English.', schema: { type: 'string', enum: ['en', 'de', 'tr'] } },
      },
      responses: {
        Error: {
          description: 'Error with an explanation',
          content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' } }, required: ['error'] }, example: { error: 'Task not found.' } } },
        },
      },
    },
    paths,
  };
}

const IN_TEXT: Record<ApiParam['in'], string> = { path: 'path', query: 'query (?…)', body: 'JSON body', form: 'form field' };
const typeText = (f: ApiField) =>
  f.type === 'file' ? 'file' : f.type === 'array' ? (f.of === 'object' ? 'list of objects' : 'list of strings') : f.type === 'object' ? 'object' : f.type;
// Senkrechte Striche würden die Tabelle zerlegen
const cell = (text: string) => text.replace(/\|/g, '\\|');
const withValues = (f: ApiField) => cell(f.description) + (f.values ? ` Allowed: ${f.values.map((v) => `\`${v}\``).join(', ')}.` : '');

/** API.md – die lesbare Fassung. */
export function markdown(origin: string): string {
  const out: string[] = [];
  const add = (...lines: string[]) => out.push(...lines);
  /** Tabellen für verschachtelte Felder, z. B. die Einträge von `items`. */
  const nested = (f: ApiField, label: string) => {
    if (!f.fields?.length) return;
    const here = f.type === 'array' ? `${label}[]` : label;
    add(`Fields ${f.type === 'array' ? 'of each entry in' : 'of'} \`${label}\`:`, '', '| Field | Type | Required | Meaning |', '| --- | --- | --- | --- |');
    for (const c of f.fields) add(`| \`${c.name}\` | ${typeText(c)} | ${c.required ? 'yes' : '–'} | ${withValues(c)} |`);
    add('');
    for (const c of f.fields) nested(c, `${here}.${c.name}`);
  };
  add(
    '# Incuzio API',
    '',
    '> This file is generated from `server/api-catalog.ts` (`npm run docs`). Please change it there, not here.',
    '',
    ABOUT,
    '',
    `**Base address:** \`${origin}/api/v1\``,
    '',
    '## At a glance',
    '',
    '| | Endpoint | What for | Key needed |',
    '| --- | --- | --- | --- |',
    ...ENDPOINTS.map((e) => `| \`${e.method}\` | [\`${e.path}\`](#${e.id.toLowerCase()}) | ${e.summary} | ${e.auth ? 'yes' : 'no'} |`),
    '',
    '## Basics',
    '',
    `**Authentication.** ${GENERAL.auth.replace(/“(Authorization: Bearer qb_…|X-API-Key)”/g, '`$1`')}`,
    '',
    `**Errors.** ${GENERAL.errors.replace('{"error": "explanation"}', '`{"error": "explanation"}`').replace(/X-Lang: (de|tr)/g, '`X-Lang: $1`').replace('Accept-Language', '`Accept-Language`')}`,
    '',
    `**Limit.** ${GENERAL.rateLimit}`,
    '',
    `**Formats.** ${GENERAL.formats.replace('Date.now()', '`Date.now()`')}`,
    '',
    '**Deleting.** Only a key an admin has allowed it for can delete items on the board (in the app: Settings → Integrations → API keys → “May delete”). Deleted items stay in the board\'s trash for 30 days and can be restored through the API. The same permission is needed to delete events, pages of notebooks (trash, 30 days) and saved reports; reports are gone for good. The API can\'t delete boards, tasks, sprints or comments.',
    '',
    '**From the browser.** The API is meant for calls from servers and scripts. Web pages on other addresses can\'t call it directly from the browser (no CORS).',
    '',
    '**For AI systems.** `GET /endpoints` returns everything in this file as JSON, `GET /openapi.json` the same as OpenAPI 3.1 – both without a key. So a system only needs the base address and a key.',
    '',
    '## How a program works on the board',
    '',
    ...GUIDE.map((g, i) => `${i + 1}. ${g}`),
    '',
    '## MCP access for AI agents',
    '',
    `Agents that speak the Model Context Protocol (Claude Code, claude.ai, Cursor, your own agents) don't need to know the endpoints below one by one: the same is available as an MCP server at \`${mcpInfo(origin).url}\`.`,
    '',
    `- **Address:** \`${mcpInfo(origin).url}\` · transport: ${mcpInfo(origin).transport}`,
    '- **Authentication:** the same API key as here, in the header `Authorization: Bearer qb_…` (alternatively `X-API-Key`). No OAuth.',
    `- **Tools:** ${mcpInfo(origin).about}`,
    '- **Protocol:** The server serves version 2026-07-28 and older clients (2025) at the same address. It answers `GET` and `DELETE` with 405 because there are no sessions.',
    '',
    'Set it up in Claude Code:',
    '',
    '```bash',
    mcpInfo(origin).setup.claudeCode,
    '```',
    '',
    'In other clients (Claude Code\'s project file `.mcp.json`, Cursor and similar). Instead of the key there can often be an environment variable, e.g. `Bearer ${INCUZIO_KEY}`:',
    '',
    '```json',
    JSON.stringify(mcpInfo(origin).setup.json, null, 2),
    '```',
    '',
    'Clients with an input field for headers (such as custom connectors) get the address and the header `Authorization` with the value `Bearer qb_…`.',
    '',
    '## Endpoints',
    '',
  );
  for (const e of ENDPOINTS) {
    add(
      `<a id="${e.id.toLowerCase()}"></a>`,
      `### ${e.summary}`,
      '',
      `\`${e.method} ${e.path}\`${e.auth ? '' : ' · no key needed'} · success: ${e.success}`,
      '',
      e.description,
      '',
    );
    if (e.params.length) {
      add('| Parameter | Where | Type | Required | Meaning |', '| --- | --- | --- | --- | --- |');
      for (const p of e.params) add(`| \`${p.name}\` | ${IN_TEXT[p.in]} | ${typeText(p)} | ${p.required ? 'yes' : '–'} | ${withValues(p)} |`);
      add('');
      for (const p of e.params) nested(p, p.name);
    }
    add('```bash', curlFor(e, origin), '```', '');
    if (e.binary) add('Response: the file itself.', '');
    else add('Response:', '', '```json', JSON.stringify(e.response(origin), null, 2), '```', '');
  }
  add(
    '## Appendix: routes of the web app',
    '',
    'The interface itself uses these routes. They live under `/api`, need a sign-in in the browser (cookie) instead of an API key and can change with every version. ' +
      'Your own programs should use the interface above – the list here is only for reference.',
    '',
    '| | Route | What for | Who may |',
    '| --- | --- | --- | --- |',
    ...INTERNAL.map(([method, path, summary, access]) => `| \`${method}\` | \`/api${path === '/' ? '' : path}\` | ${summary} | ${access} |`),
    '',
    'On top of that there is the live connection `/ws` (WebSocket): board changes, mouse pointers, team events and the answers in the Claude chat run through it.',
    '',
  );
  return out.join('\n');
}
