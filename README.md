# Incuzio

**The shared, living memory of a software project: boards with meaning, tasks and a map of your code, kept up to date by your team and its AI agents.**

[![License: PolyForm NC 1.0.0](https://img.shields.io/badge/license-PolyForm%20NC%201.0.0-blue)](LICENSE)
[![Node >= 24](https://img.shields.io/badge/node-%3E%3D%2024-339933)](https://nodejs.org/)
[![mcptry](https://mcptry.com/badge/io.github.IboKrb/incuzio)](https://mcptry.com/servers/io.github.IboKrb/incuzio)

[Website](https://incuzio.com) · [Hosted (invite only)](https://app.incuzio.com) · [Docs](docs/README.md)

![An AI agent maps the offline sync on the Architecture board and then tidies it up](docs/media/demo.gif)

<sub>Claude, connected through Incuzio's MCP server, puts six building blocks with arrows into an empty frame and then
tidies them up. Everyone on the board sees it live. Scripted agent via the real MCP interface, sample team
"Hikeloop". More pictures under <a href="#screenshots">Screenshots</a>.</sub>

**Contents:** [Why Incuzio](#why-incuzio) · [Token efficiency & benchmarks](#token-efficiency--benchmarks) · [Features](#features) · [Languages](#languages) ·
[Screenshots](#screenshots) · [Quick start](#quick-start) · [Docker](#docker) ·
[Environment variables](#environment-variables) · [Connect AI agents](#connect-ai-agents) ·
[Tech stack and layout](#tech-stack-and-layout) · [Development](#development) · [Built with Claude](#built-with-claude) ·
[License](#license) · [Auf Deutsch](#auf-deutsch)

**Features:** [Boards & notebooks](#boards) · [Tasks and timeline](#tasks-and-timeline) · [Code map](#code-map) ·
[Data model and diagrams](#data-model-and-diagrams) · [Decisions](#decisions) · [Knowledge graph](#knowledge-graph) ·
[AI agents](#ai-agents) · [Multi-user & multi-AI collaboration](#multi-user--multi-ai-collaboration) · [Team and integrations](#team-and-integrations)

> The app speaks English, German and Turkish (see [Languages](#languages)). The manual and the guides in
> [`docs/`](docs/README.md) are in English. There is a short German section at the end of this README:
> [Auf Deutsch](#auf-deutsch).

## Why Incuzio

Code now grows faster than the knowledge about it. If you build a lot with AI, you lose track of your own project,
every new AI session starts from zero, and new people on the team have a hard time finding their way.

The usual tools each cover one part. Wikis hold a lot of text but go stale. Whiteboards hold
pictures, but the shapes carry no meaning an AI could work with. Generated docs come from the code but know nothing about the plan or the "why". Issue
trackers are lists without a picture of the system.

Incuzio is one map that does all of this: architecture, modules, interfaces, data model, flows, decisions, plan and
progress. People look at it, AI agents read it and keep it up to date, and both work on the same map. Every element
shows who wrote it and whether a human has checked it. Elements linked to code also show whether that code has
changed since.

## Token efficiency & benchmarks

Connecting a large MCP server naively can burn tokens instead of saving them: loading 56 verbose tool schemas into every turn adds ~24.6k tokens of static context, and fetching modules one by one (`get_item` × 6–9) multiplies cache-read costs across turns.

Incuzio solves this at four levels without removing any architecture, diagram, ER-model or task capabilities:

1. **MCP tool profiles (`/mcp?profile=core`):** Connect coding agents to `/mcp?profile=core` (22 essential tools for project memory, modules, diagrams, ER models, tasks and coordination) instead of loading all 56 tools. `/mcp?profile=planning` adds notebooks, timeline and reports (36 tools); `/mcp` keeps all 56 tools for full backwards compatibility.
2. **One-shot startup briefing (`incuzio_get_briefing`):** Includes team member usernames, active sprint IDs and the complete team structure vocabulary (kinds, fields, relations, states) inline, eliminating separate `get_structure` and `get_overview` startup calls.
3. **Batch inspection (`incuzio_get_item` with `ids`):** Fetch up to 25 items with full details, connections, comments and linked tasks in a single call instead of N sequential round-trips.
4. **Compact reads (`compact: true`):** `incuzio_read_board` and `incuzio_list_tasks` omit pixel coordinates and visual styling noise when agents only need architectural and task context (~45–50% smaller payloads).

### Reproducible measurements (`npm run bench`)

Run `npm run bench` locally against an isolated Incuzio instance (4 boards, 12 structured modules, 30 tasks, 3 team members) to verify these numbers yourself:

| Metric | Legacy MCP (56 tools) | Optimized `/mcp?profile=core` | Change |
| --- | ---: | ---: | ---: |
| Static MCP footprint (schemas + instructions) | 93,617 chars (~24,636 tok) | 32,379 chars (~8,521 tok) | **-65.4%** |
| Onboarding + architecture + 6 modules + tasks | 11 calls (~9,427 payload tok) | 4 calls (~5,366 payload tok) | **-63.6% calls / -43.1% payload** |
| Cumulative session input tokens (18k base prompt) | ~542,579 tok | ~114,558 tok | **-78.9% vs legacy MCP** |
| vs. fresh AI scanning codebase without board (10 turns) | ~281,250 tok (raw scan) | ~114,558 tok (`profile=core`) | **-59.3% (~3.3M tok saved / 20 sessions)** |

> **Honest break-even note:** For a tiny, single-session greenfield project built by one person, plain Markdown files in `docs/` are still cheaper because drawing an initial map has setup cost (we measured this openly in a multi-agent Opus benchmark on two small greenfield apps). Incuzio pays off clearly once a codebase grows across modules, spans recurring AI sessions, or involves multiple humans and AI agents collaborating on the same project.

## Features

### Boards

- Any number of boards per team. Each one is either an infinite, zoomable **canvas** with live collaboration (cursors and edits in real time) or a **notebook** made of nested Markdown pages with rich formatting, tables, version history, 30-day trash and **Markdown / PDF export** for individual pages or the whole notebook.
- Notes, text, checklists, shapes, arrows and lines, freehand pen and highlighter, frames (a frame is a group),
  images, GIFs, videos, audio and any file (drag and drop, or paste with Ctrl+V). Links get a preview card;
  YouTube, Vimeo, Spotify, Sketchfab, Figma and SoundCloud are embedded.
- Arrows stay attached to their elements, run straight or at right angles around other elements, and can have
  labels and your own bends.
- **Tidy up** with one click: everything connected by arrows is laid out as a diagram, with layers, swimlanes and no
  overlaps. Optionally the arrows get colors so you can tell them apart.
- Snapping, align and distribute, arrange as grid, row or column. Templates for project plan, brainstorming, sprint
  planning, moodboard, game design and level design.
- **Team structure:** a shared vocabulary of element types with fields (module, interface, data store, flow,
  decision, feature …), relation types such as "calls" and statuses. It comes with templates for software projects,
  game development and general projects. Humans and AI agents label the map the same way.
- **Details on every element:** title, description, link, linked tasks and a comment thread. Plus provenance (who
  created and last changed the content), a "verified" stamp from a human, and a hint when the stamp is old.
- **Play:** step through a flow or a guided tour along the arrows, with explanation and code locations at each step.
- Layers panel with search and a filter by element type. "I'm working here" markers show people and agents who is
  working on what.

### Tasks and timeline

- Kanban board (Backlog → To do → In progress → Review → Done) with sprints, sprint goals and progress, assignees,
  priority, labels, due dates and effort points. Notes turn into tasks with one click, and board elements can be
  linked to tasks.
- **Calendar** and **timeline** views with milestones and date ranges. Drag to reschedule. The timeline also shows
  sprints, features and, with GitHub connected, branches.
- **Statistics:** throughput, cycle time, sprint burndown, effort against duration per feature, and how much was done
  by humans and by AI. Per-person statistics can be switched off for the whole team.
- **Reports:** sprint report, weekly status and project status as frozen snapshots. Read them in the app in your
  language, add a conclusion, export them as Markdown or PDF. Sprint reports show what was planned, added and removed,
  because Incuzio records a sprint's tasks when it starts and when it is completed. Agents create reports over MCP,
  REST or the in-board chat and write the conclusion themselves.
- Task export as PDF, CSV, TXT or JSON.

### Code map

- Connect a GitHub repository through the GitHub App, and Incuzio builds a map of the code with four zoom levels:
  system → modules → files → functions. It shows dependencies, functions, classes and methods, HTTP routes and
  tables. Descriptions come word for word from code comments, READMEs and package files; where the code says
  nothing, Incuzio makes nothing up.
- Reads TypeScript, JavaScript, Python, GDScript, C#, Go, Rust, Lua, SQL and Prisma. The map updates itself after
  each push. You can look into any branch and see which modules and files a branch touches.
- Commit heatmap, search for "where does this file or function belong", and a check against the boards: modules that
  no board describes, and references that point to code that no longer exists.
- Code references on board elements link to GitHub. They are flagged as "outdated" when the path is gone, and as
  "code changed since verification" when the code changed after a human checked the element.
- **Several repositories** in one project (up to 12, also from several GitHub accounts or organizations): each gets a
  short name, a role and one sentence about what it is for; one is the main repository. References name their
  repository as `api:server/auth.ts`, and ambiguous ones are flagged and can be pinned with one click. An "All repos"
  overview shows what each repository contains and how they connect (shared packages, same tables, same addresses), with
  search across all of them. A task whose branches span several repositories only moves to Done when the last pull
  request is merged.
- Read-only: Incuzio never writes to your repository. The code map stores only the analysis (paths, imports,
  functions, interfaces, tables and descriptions from comments), not the code. Files that Claude reads in the board
  chat stay in that chat's history. `.env` files, keys and certificates are never shown and never passed to an AI.

### Data model and diagrams

- ER tables with fields, data types, primary and foreign keys, NOT NULL and UNIQUE. Relationships in crow's foot,
  Chen or (min,max) notation. One click creates a foreign key or a junction table for n:m.
- Paste `CREATE TABLE` statements and get tables with relationships. Copy tables back out as SQL.
- Agents and the in-board Claude chat draw flows, user flows and architectures from nodes and edges; the server does
  the layout.
- The code map also lists the data model found in the code (`CREATE TABLE`, Prisma) and the server routes (Express,
  Fastify, Hono, NestJS, Flask, FastAPI).

### Decisions

- Give any element the type **decision**, with status (open, decided, rejected), rationale and date, and connect it
  to the modules it affects.
- The Decisions page collects them from all boards, open ones first, with the affected modules and their code paths.
- On the code map, each file lists the decisions attached to it. AI agents get open decisions in their briefing and
  when they look up a file, so they learn the "why" before they change something.

### Knowledge graph

- One page shows the building blocks of all boards as points and their arrows as lines, grouped by board. Elements
  with the same type and name on different boards are linked by a dashed line that Incuzio derives (it can be switched
  off).
- Search, filter by board and element type, select an element to see its neighbors, find the shortest path between
  two elements, and open any element on its board. The overview lists central building blocks and elements with a type
  but no connection, which often means a missing link.
- Nothing is stored: the graph is built from the boards on every call. Agents get the same as text through one tool
  (`incuzio_get_knowledge_graph`, `GET /api/v1/graph`).

### AI agents

- **MCP server** at `/mcp` (Streamable HTTP) and a **REST API** at `/api/v1` that describes itself
  (`/api/v1/endpoints`, OpenAPI 3.1 at `/api/v1/openapi.json`).
- **Bring your own agent:** each person connects Claude Code, Codex, claude.ai, Cursor or any other MCP client with
  their own account via OAuth, without a key. The agent works with that person's permissions and appears under
  their name in the activity log. Team API keys are available for bots and scripts.
- **Briefing:** one call gives an agent the whole picture: project description, current goal, structure, decisions,
  terms, rules, boards and recent changes, each with its verification status. Another call returns the knowledge graph
  of all building blocks: the overview, everything around one element or the path between two.
- **File → module lookup** before changing code, the code map as text, and a generated `PROJECT_MAP.md` for the
  repository.
- Made for agents: place elements next to others instead of computing coordinates, draw whole diagrams and ER models
  from data, and use `if_version` so an agent never silently overwrites someone else's change.
- **Guardrails:** large changes by an AI (deleting modules, rewiring connections, editing many elements of others)
  become proposals that a person accepts or rejects. Every AI change can be accepted or undone on a review page.
  Deleting needs explicit permission, and deleted items stay in the trash for 30 days.
- **Claude Code plugin:** briefing at the start of each session, file lookup before changes, and commands that draw
  the code map, trace a flow through the code, write `PROJECT_MAP.md` and record what changed at the end.
- **Codex:** an `AGENTS.md` template so Codex uses the board on its own.
- **Claude in the board:** a chat next to the board where the team plans together with Claude, using the team's own
  Anthropic API key. Claude reads the board and tasks, looks at images, creates and edits elements, diagrams, tasks
  and sprints, and creates reports with a conclusion. It cannot delete anything.

### Multi-user & multi-AI collaboration

Incuzio is built and tested for teams where several humans and their personal AI agents (Claude Code, Codex, Cursor) work on the same project in parallel:

- **Per-person OAuth attribution:** Every developer connects their own agent via OAuth 2.1. The activity log shows `Claude (Anna)`, `Codex (Ben)` or `Cursor (Clara)` with that person's exact team permissions.
- **Zero silent overwrites (`if_version`):** Concurrent edits to the same module, task or notebook page check the expected version. A stale write is rejected with the fresh state so the second agent merges cleanly instead of clobbering work.
- **Live work-mark coordination (`mark_working` / `end_working`):** Agents and humans mark active frames, boards or tasks. Other AIs see those marks immediately in `incuzio_get_briefing` and receive a warning if they write into a marked area.
- **Human-in-the-loop guardrails:** Major restructurings (deleting typed or human-verified modules, rewiring building blocks, bulk-editing >20 items) are intercepted as proposals under *Settings → Activity → AI changes* even when delete permission is enabled.
- **Verified by automated simulation:** [`tests/collaboration-sim.test.ts`](tests/collaboration-sim.test.ts) runs a live 3-user, 3-AI (`Claude`, `Codex`, `Cursor`) concurrency simulation over real Streamable-HTTP MCP on every `npm test`.

### Team and integrations

- Accounts, teams with invite links, permissions (owner, admin, member) and free-form roles such as "Programming" or
  "Design".
- Activity log, and a "new since your last visit" summary on the team page.
- **Discord:** notifications through a webhook, with a choice of what gets reported.
- **GitHub App:** code map, branches linked to tasks by task number (branch created → In progress, pull request open →
  Review, merged → Done), CI results on task cards, releases as milestones on the timeline.
- **Export** a board or a selection as PNG, PDF, SVG or JSON, in the app and through the API.
- Light and dark theme, works on small screens. Calm animations show what is happening (new elements, tidying up,
  cards moved by others); **Reduce motion** in the account menu turns them off, and the system setting is respected.
- **Three languages:** English, Deutsch and Türkçe, switchable at any time. See [Languages](#languages).

## Languages

The user interface is available in **English** (default), **Deutsch** and **Türkçe**. On first visit Incuzio follows
the browser's languages; you can switch on the sign-in page or in the account menu (your avatar, bottom left) under
*Language*. The choice is saved in the browser.

Server messages, the activity log and exports follow the same language (the app sends it as header `X-Lang`). AI
clients get the language of their `Accept-Language` header, otherwise English. Everything people write on boards and
tasks stays as it was written.

Want to add a language? All texts live in `locales/<lang>/*.json`. [docs/I18N.md](docs/I18N.md) explains the steps,
the glossary and the check (`npm run i18n:check`).

## Screenshots

All pictures show the sample team "Hikeloop". Click a picture to see it in full size.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/overview.png"><img src="docs/media/overview.png" alt="The team overview with what changed since the last visit"></a><br>
      <b>Team overview.</b> What changed since your last visit: boards, tasks, comments and commits, including the work of AI agents.
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/board.png"><img src="docs/media/board.png" alt="A board with the release roadmap: goals and the building blocks they depend on"></a><br>
      <b>Board.</b> An infinite canvas. Elements have a type, details and code references, like the goals and building blocks of this roadmap.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/tasks.png"><img src="docs/media/tasks.png" alt="The task board of a sprint with columns from Backlog to Done"></a><br>
      <b>Tasks.</b> Sprints on a task board from Backlog to Done, with effort, priority, labels and branches.
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/timeline.png"><img src="docs/media/timeline.png" alt="The timeline with milestones, sprints, features, branches and tasks"></a><br>
      <b>Timeline.</b> Milestones, sprints, features, branches and due dates on one line.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/code-map.png"><img src="docs/media/code-map.png" alt="The code map of a repository with packages, descriptions and dependencies"></a><br>
      <b>Code map.</b> Built from your GitHub repositories and updated on every push: system, building blocks, files and functions, described from READMEs and comments.
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/er-model.png"><img src="docs/media/er-model.png" alt="An ER model with tables, keys and relationships"></a><br>
      <b>Data model.</b> An ER model from CREATE TABLE statements, with keys and crow's-foot relationships.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/decisions.png"><img src="docs/media/decisions.png" alt="The decisions page with open and decided items"></a><br>
      <b>Decisions.</b> All decisions from all boards, with the reason and the building blocks and files they affect.
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/graph.png"><img src="docs/media/graph.png" alt="The knowledge graph of all boards"></a><br>
      <b>Knowledge graph.</b> All building blocks from all boards and how they are connected.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/report.png"><img src="docs/media/report.png" alt="A generated sprint report with numbers and a burndown chart"></a><br>
      <b>Reports.</b> Sprint, weekly and project reports generated from the data, to share as Markdown or PDF.
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/ai.png"><img src="docs/media/ai.png" alt="The AI changes page with a proposal and the latest changes by AI agents"></a><br>
      <b>AI changes.</b> Everything AI agents changed. Small things apply directly, big rebuilds wait as a proposal; Accept marks a change as verified, Revert restores the previous state.
    </td>
  </tr>
</table>

## Quick start

You need Node.js 24 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:4700>. The first account you register is always free, even when sign-up is limited to
invites.

Production mode without Docker:

```bash
npm run build
npm start
```

## Docker

The `Dockerfile` builds everything into one image.

```bash
docker build -t incuzio .
docker run -d --name incuzio \
  -p 3000:3000 \
  -v incuzio-data:/data \
  -e SIGNUP_MODE=invite \
  -e PUBLIC_URL=https://incuzio.example.com \
  incuzio
```

- The server listens on port **3000**. Put a reverse proxy in front for HTTPS; it must pass WebSockets through.
- Mount a **persistent volume on `/data`**. The SQLite database and all uploads live there.
- On a public server, set **`SIGNUP_MODE=invite`**. Then only the first account is free, and everyone else needs an
  invite link from a team.
- Health check: `GET /healthz` answers `ok`. The image already has a `HEALTHCHECK`.

**Backup:** back up the whole `/data` folder:

- `incuzio.db` together with `incuzio.db-wal` and `incuzio.db-shm` (on older installations: `questboard.db` and its
  `-wal`/`-shm` files). Copy them together, or stop the container for a moment.
- `uploads/` with all uploaded files.
- `secret.key`, the key that encrypts stored credentials such as Anthropic API keys (unless you set `SECRET_KEY`).
  Without it, these credentials have to be entered again.

**Coming from Questboard?** Incuzio was called Questboard before. Existing data keeps working: the server keeps using
an existing `questboard.db` as long as there is no `incuzio.db`, and API keys (`qb_…`), `secret.key`, sign-ins and
branch names like `qb-12-login` stay valid. If both database files are there, the server uses `incuzio.db` and warns
about the unused `questboard.db` at start; the start message names the database file in use.

Some names did change, so check your agent setup:

- **MCP tools** are now called `incuzio_…` instead of `questboard_…`. Remove the old plugin `questboard@questboard`
  and install `incuzio@incuzio` (see [Connect AI agents](#connect-ai-agents)). Update copied `AGENTS.md` files,
  permission rules in Claude Code (rules like `mcp__questboard__questboard_*` no longer match) and your own scripts.
- **JSON export:** the field `format` is now `incuzio-board` instead of `questboard-board`.
- **Copy and paste between boards** uses the marker `INCUZIO/1:`. Elements copied before the update can't be pasted;
  copy them again.

### Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4700` (Docker: `3000`) | Port of the server |
| `DATA_DIR` | `./data` (Docker: `/data`) | Folder for the database and uploads |
| `SIGNUP_MODE` | `open` | `open`: anyone can register. `invite`: only the first account is free, after that you need a team's invite link |
| `MAX_UPLOAD_MB` | `200` | Maximum size of one uploaded file in MB |
| `PUBLIC_URL` | from the request | Public address of the server, used in links (Discord, API responses) and for sign-in redirects (OAuth, GitHub). Without it, the address of the incoming request is used |
| `ANTHROPIC_API_KEY` | – | Optional Anthropic key for Claude in the board, for all teams on this server. Usually each team stores its own key in the app, which takes precedence |
| `SECRET_KEY` | – | Optional secret for encrypting stored credentials. Without it, the server creates `secret.key` in the data folder once |
| `NODE_ENV` | – | `production` in the Docker image |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET` | – | Optional: the GitHub App for the code map and branches. Setup: [docs/GITHUB-SETUP.md](docs/GITHUB-SETUP.md) |
| `GITHUB_MAX_REPOS` | `12` | Optional: how many repositories can belong to one project |
| `CODEMAP_BUILD_SLOTS` | `2` | Optional: how many code maps the server reads in at the same time; the others wait |
| `HOMEPAGE_HOSTS` | empty (off) | Optional, comma-separated host names that show the static homepage from `site/` instead of the app, e.g. `incuzio.com,www.incuzio.com`. There, `/privacy` and `/datenschutz` show the privacy policy, and `/imprint` and `/impressum` redirect to `IMPRINT_URL` (404 if it is not set). Most self-hosted servers don't need this |
| `APP_URL` | empty | Only with `HOMEPAGE_HOSTS`: where all other paths on those hosts are redirected, e.g. `https://app.incuzio.com`. Without it, those paths answer 404 |
| `PRIVACY_URL` | empty | Optional: http(s) address of your privacy policy. If set, the app links it on the sign-in, registration and invite pages, in the account menu and on the placeholder of embedded media. Self-hosters enter their own page |
| `IMPRINT_URL` | empty | Optional: http(s) address of your legal notice (imprint), linked on the sign-in, registration and invite pages and in the account menu. With `HOMEPAGE_HOSTS`, `/imprint` and `/impressum` on the homepage redirect there too. Self-hosters enter their own page |

See also [`.env.example`](.env.example).

## Connect AI agents

The MCP address of your server is `https://incuzio.example.com/mcp`. For everyday coding and architecture sessions, connect with **`?profile=core`** to cut static MCP schema tokens by **65%** (22 core tools: briefing, architecture, diagrams, ER models, code map, knowledge graph, tasks and work marks). Use `?profile=planning` (36 tools) if you also want notebooks, timeline and reports, or omit `profile` for all 56 tools.

Agents sign in with your own account (OAuth, the browser opens) or with a team API key that an admin creates under *Settings → Integrations*.

**Claude Code:**

```bash
# recommended lean profile (~65% fewer schema tokens) – then in Claude Code: /mcp → incuzio → Authenticate
claude mcp add --transport http incuzio "https://incuzio.example.com/mcp?profile=core"

# full toolset (all 56 tools including notebooks, reports and timeline)
claude mcp add --transport http incuzio https://incuzio.example.com/mcp

# with a team API key (bots, scripts)
claude mcp add --transport http incuzio "https://incuzio.example.com/mcp?profile=core" --header "Authorization: Bearer qb_…"
```

**Claude Code plugin** (recommended): adds the briefing at session start, the file lookup before changes and the
commands for code map, flows, project map and wrap-up.

On your own server, first tell the plugin your address. Without `INCUZIO_URL` it connects to the hosted instance
`https://app.incuzio.com` (invite only). Set it in the shell you start Claude Code from, or in your shell profile
(no trailing slash, no `/mcp`):

```bash
export INCUZIO_URL=https://incuzio.example.com      # PowerShell: $env:INCUZIO_URL = "https://incuzio.example.com"
```

Then install the plugin:

```bash
claude plugin marketplace add IboKrb/incuzio
claude plugin install incuzio@incuzio
```

Add `--scope project` to the second command to enable the plugin only for the current repository. Then sign in: in
Claude Code `/mcp` → `plugin:incuzio:incuzio` → Authenticate. Details: [claude-plugin/README.md](claude-plugin/README.md#server-address).

**Codex:**

```bash
codex mcp add incuzio --url "https://incuzio.example.com/mcp?profile=core"
codex mcp login incuzio
```

Then put the template [`codex/AGENTS.md`](codex/AGENTS.md) into the root of your repository as `AGENTS.md`.
Step by step: [docs/CODEX.md](docs/CODEX.md).

**Other MCP clients** (claude.ai, Cursor, your own agent): use the same address. Clients without HTTP support can
connect through `mcp-remote`.

**REST API:**

```bash
curl -H "Authorization: Bearer qb_…" "https://incuzio.example.com/api/v1/briefing?format=text"
curl -H "Authorization: Bearer qb_…" "https://incuzio.example.com/api/v1/tasks?status=open"
```

- [API.md](API.md): all REST endpoints with parameters, curl examples and sample responses.
- [MCP.md](MCP.md): all MCP tools with their parameters.
- [docs/AI-GUIDE.md](docs/AI-GUIDE.md): a short guide for agents, to paste into a system prompt.
- [docs/MANUAL.md](docs/MANUAL.md): the manual with every feature of the app.

## Tech stack and layout

Node.js 24 runs the server directly as TypeScript (Node strips the types itself); only the frontend has a build step.
Express 5, WebSockets (`ws`), SQLite via `node:sqlite`, the official MCP SDK and the Anthropic SDK on the server;
React 19, Vite and Zustand in the browser. Board changes travel as small operations (`put`, `patch`, `del`) over the
WebSocket. The server checks and stores them and sends them to everyone else on the board.

```
server/         Express API, WebSocket sync, SQLite, uploads, link previews, REST API (v1.ts, api-catalog.ts),
                MCP (mcp.ts), OAuth for agents (oauth.ts), Claude chat (ai.ts, ai-tools.ts),
                GitHub App and code map (github.ts, codemap.ts), briefing, knowledge graph (graph.ts),
                reports and sprint snapshots (reports.ts, report-doc.ts, report-render.ts, sprint-snapshots.ts),
                activity log and Discord
  export/       Board export as JSON, SVG, PNG and PDF
shared/         Types, geometry, arrow routing and layout shared by server and client
src/            React app (Vite)
  board/        Canvas, live store, elements, tools, Claude panel, play mode
  pages/        Sign-in, teams, boards, tasks, code, decisions, knowledge graph, reports, settings
  styles/       Design tokens and styles
locales/        All texts of app and server, one folder per language (en, de, tr), see docs/I18N.md
site/           Static homepage and privacy policy (incuzio.com), served only when HOMEPAGE_HOSTS is set
tests/          Tests (node --test)
scripts/        Generators for API.md and MCP.md, local GitHub stand-in for development
claude-plugin/  Claude Code plugin
codex/          AGENTS.md template for Codex
docs/           Manual, guide for AI agents, Codex and GitHub setup, translations
```

## Development

```bash
npm run dev        # server with auto-restart, frontend through Vite, http://localhost:4700
npm run typecheck  # TypeScript check
npm test           # tests including multi-AI collaboration simulation, no running server needed
npm run bench      # reproducible MCP token-efficiency benchmark (legacy vs profile=core)
npm run build      # build the frontend into dist/
npm run docs       # regenerate API.md, MCP.md and codex/AGENTS.md
```

`API.md`, `MCP.md` and `codex/AGENTS.md` are generated from the code (`server/api-catalog.ts`, `server/mcp.ts`,
`shared/agents-md.ts`). Don't edit them by hand. Contributions are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).
Please report security issues privately, see [SECURITY.md](SECURITY.md).

## Built with Claude

Incuzio was built with the help of Claude Opus 5.5 (Anthropic) in Claude Code. Claude wrote large parts of the code,
the tests and the documentation together with the maintainer. The maintainer decides what gets built, reviews the
changes and is responsible for the project.

## License

Incuzio is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE).
**This is not an OSI-approved open-source license.**

You may use, change and share Incuzio free of charge for any noncommercial purpose. The license names in particular:

- **personal use** for study, research and experiments for the benefit of public knowledge, private entertainment,
  hobby and amateur projects, without any anticipated commercial application;
- **noncommercial organizations:** charitable organizations, educational institutions, public research
  organizations, public safety or health organizations, environmental protection organizations and government
  institutions.

**Want to use Incuzio in your company? Great, just ask.** Companies, startups, agencies, paid client projects and
internal use inside a business need a commercial license, and getting one should be easy: write to
[hallo@incuzio.com](mailto:hallo@incuzio.com), tell me briefly who you are and what you have in mind, and we'll find
a fair arrangement that fits your size.

If you pass Incuzio on, include the [LICENSE](LICENSE) file with its `Required Notice:` line. The license text is
what counts; this summary is not legal advice.

## Auf Deutsch

**Incuzio** ist das gemeinsame, lebende Gedächtnis eines Projekts. Code wächst schneller als das Wissen darüber.
Incuzio hält dieses Wissen fest: Boards mit Bedeutung (Architektur, Abläufe, Datenmodell, Entscheidungen), Notizbücher
mit formatierten Seiten samt Markdown- und PDF-Export, Aufgaben mit Sprints und Zeitstrahl, eine Code-Landkarte aus den
GitHub-Repos des Projekts (bis zu 12, auch aus mehreren Konten mit Kurznamen wie `api:server/auth.ts`) und eine
MCP- sowie REST-Schnittstelle für KI-Agenten wie Claude Code, Codex oder Cursor.

- **Token-Effizienz & reproduzierbarer Benchmark (`npm run bench`):** Über `/mcp?profile=core` sinkt der statische MCP-Schema-Bedarf um **65,4 %** (von ~24.636 auf ~8.521 Tokens bei vollem Zugriff auf Architektur, Module, Diagramme, ER-Modelle, Aufgaben und Koordination). Zusammen mit dem erweiterten Einmal-Briefing (inkl. Team-Struktur und Mitgliedern), Batch-Abrufen in `incuzio_get_item` (`ids`) und kompaktem Lesen (`compact: true`) fallen typische Onboarding-Abläufe von 11 auf 4 Aufrufe (**-78,9 %** kumulative Input-Tokens gegenüber dem alten MCP und **-59,3 %** gegenüber einer frischen Codebase-Suche ohne Board). Für winzige Einzelsitzungen ohne Vorwissen bleiben einfache Markdown-Dateien günstiger; ab mehreren Sitzungen, größeren Codebasen oder mehreren parallelen Entwicklern mit eigenen KIs spart Incuzio massiv Kontext und Zeit.
- **Zusammenarbeit von Menschen & mehreren KIs:** Jede Person verbindet ihre eigene KI per OAuth 2.1 (`Claude (Anna)`, `Codex (Ben)`, `Cursor (Clara)`). Parallele Schreibkonflikte werden per `if_version` abgefangen, laufende Arbeiten über `mark_working` sichtbar gemacht und größere KI-Umbauten als Vorschläge zur menschlichen Prüfung angehalten (automatisch getestet in `tests/collaboration-sim.test.ts`).
- **Ausprobieren:** Node.js 24 oder neuer, dann `npm install` und `npm run dev`. Die App läuft auf
  <http://localhost:4700>. Das erste Konto ist immer frei.
- **Eigener Server:** Docker-Image bauen, Port 3000, dauerhaftes Volume auf `/data`, für öffentliche Server
  `SIGNUP_MODE=invite`. Mehr dazu oben unter [Docker](#docker).
- **Gehostet:** <https://app.incuzio.com> (nur mit Einladung).
- **KI verbinden:** Empfohlenes schlankes Profil `https://incuzio.example.com/mcp?profile=core` (oder `/mcp` für alle 56 Werkzeuge). Befehle für Claude Code, das Plugin und Codex stehen oben unter [Connect AI agents](#connect-ai-agents).
- **Doku (auf Englisch):** [Handbuch](docs/MANUAL.md) mit allen Funktionen, [Anleitung für KI-Agenten](docs/AI-GUIDE.md),
  [Codex](docs/CODEX.md), [GitHub einrichten](docs/GITHUB-SETUP.md), Nachschlagewerke [API.md](API.md) und
  [MCP.md](MCP.md). Mehrere Repos in einem Projekt: [Handbuch, Abschnitt 31](docs/MANUAL.md#31-several-repos).
- **Lizenz:** Der Quellcode ist offen einsehbar (source-available), unter der PolyForm Noncommercial License 1.0.0.
  Das ist **keine** Open-Source-Lizenz im Sinne der OSI. Kostenlos ist Incuzio für private Nutzung, Lernen,
  Forschung und Hobby sowie für gemeinnützige Organisationen, Bildungs- und öffentliche Einrichtungen. **Ihr wollt
  Incuzio in eurer Firma nutzen? Sehr gern, fragt einfach.** Für Firmen, Startups, Agenturen, bezahlte Kundenprojekte
  und den Einsatz im eigenen Unternehmen gibt es eine kommerzielle Lizenz, und die soll unkompliziert sein: Schreibt
  an [hallo@incuzio.com](mailto:hallo@incuzio.com), wer ihr seid und was ihr vorhabt. Wir finden eine faire Lösung,
  die zu eurer Größe passt.
- **Mitmachen:** siehe [CONTRIBUTING.md](CONTRIBUTING.md). Sicherheitslücken bitte nicht als öffentliches Issue
  melden, sondern vertraulich: siehe [SECURITY.md](SECURITY.md).
- **Mit Claude gebaut:** Incuzio ist mit Hilfe von Claude Opus 5.5 (Anthropic) in Claude Code entstanden. Claude hat
  große Teile des Codes, der Tests und der Doku gemeinsam mit dem Maintainer geschrieben. Der Maintainer entscheidet,
  was gebaut wird, prüft die Änderungen und trägt die Verantwortung für das Projekt.
