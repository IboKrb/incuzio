# Incuzio API

> This file is generated from `server/api-catalog.ts` (`npm run docs`). Please change it there, not here.

Interface for bots, scripts and AI systems that work on the board like a person: create boards, read content, create notes, shapes, frames and whole diagrams, move and connect items, comment, upload and download files, export boards as JSON, SVG, PNG or PDF, read and write the pages of notebooks, maintain tasks and sprints, create reports (sprint report, weekly status, project status), fetch activity.

**Base address:** `https://incuzio.example.com/api/v1`

## At a glance

| | Endpoint | What for | Key needed |
| --- | --- | --- | --- |
| `GET` | [`/endpoints`](#listendpoints) | All endpoints with descriptions | no |
| `GET` | [`/openapi.json`](#getopenapi) | OpenAPI description | no |
| `GET` | [`/`](#getoverview) | Overview of the team | yes |
| `GET` | [`/members`](#listmembers) | Members of the team | yes |
| `GET` | [`/boards`](#listboards) | List boards | yes |
| `POST` | [`/boards`](#createboard) | Create a board | yes |
| `PATCH` | [`/boards/:boardId`](#updateboard) | Rename a board | yes |
| `GET` | [`/boards/:boardId/map`](#getboardmap) | Map of a board | yes |
| `GET` | [`/boards/:boardId/export`](#exportboard) | Export a board as a file (JSON, SVG, PNG, PDF) | yes |
| `GET` | [`/boards/:boardId/items`](#listitems) | Read board content | yes |
| `GET` | [`/boards/:boardId/items/:itemId`](#getitem) | One item with comments and tasks | yes |
| `POST` | [`/boards/:boardId/items`](#createitems) | Create notes and other items | yes |
| `PATCH` | [`/boards/:boardId/items`](#updateitems) | Change items | yes |
| `POST` | [`/boards/:boardId/move`](#moveitems) | Move items | yes |
| `POST` | [`/boards/:boardId/arrange`](#arrangeitems) | Arrange items neatly | yes |
| `POST` | [`/boards/:boardId/tidy`](#tidyboard) | Tidy up diagrams | yes |
| `POST` | [`/boards/:boardId/er-models`](#createermodel) | Draw an ER model (database design) | yes |
| `POST` | [`/boards/:boardId/groups`](#groupitems) | Combine items into a group | yes |
| `POST` | [`/boards/:boardId/diagrams`](#creatediagram) | Draw a diagram (flow, user flow, architecture) | yes |
| `GET` | [`/boards/:boardId/connections`](#listconnections) | View connections | yes |
| `POST` | [`/boards/:boardId/connections`](#createconnections) | Connect items | yes |
| `PATCH` | [`/boards/:boardId/connections`](#updateconnections) | Change connections | yes |
| `POST` | [`/boards/:boardId/items/:itemId/comments`](#addcomment) | Comment on an item | yes |
| `DELETE` | [`/boards/:boardId/items`](#deleteitems) | Delete items (to the trash) | yes |
| `GET` | [`/boards/:boardId/trash`](#listtrash) | View the trash | yes |
| `POST` | [`/boards/:boardId/trash/:trashId/restore`](#restoretrash) | Restore deleted items | yes |
| `POST` | [`/boards/:boardId/images`](#uploadimage) | Upload an image or screenshot to a board | yes |
| `POST` | [`/boards/:boardId/files`](#uploadfile) | Upload any file to a board | yes |
| `POST` | [`/boards/:boardId/files/from-url`](#uploadfromurl) | Fetch an image or file from a web address | yes |
| `GET` | [`/files/:fileId`](#downloadfile) | Download a file | yes |
| `GET` | [`/tasks`](#listtasks) | View tasks | yes |
| `GET` | [`/tasks/export`](#exporttasks) | Export tasks as a file (PDF, CSV, TXT, JSON) | yes |
| `POST` | [`/tasks`](#createtask) | Create a task | yes |
| `PATCH` | [`/tasks/:taskId`](#updatetask) | Change a task | yes |
| `GET` | [`/structure`](#getstructure) | The team's structure: item types, connection types, statuses | yes |
| `GET` | [`/code/files`](#listcode) | List or search files in the connected GitHub repos | yes |
| `GET` | [`/code/map`](#getcodemap) | Code map: building blocks, dependencies, functions – automatically from the code | yes |
| `GET` | [`/code/file`](#readcode) | Read a file from the connected GitHub repos | yes |
| `GET` | [`/code/repos`](#listrepos) | The connected repos: short name, role, purpose and how they connect | yes |
| `PATCH` | [`/code/repos/:repo`](#updaterepo) | Describe a repo (role and purpose) | yes |
| `GET` | [`/stats`](#getstats) | Statistics: what was done when, by whom and with how much effort | yes |
| `GET` | [`/briefing`](#getbriefing) | Project briefing: the overview of the whole project | yes |
| `GET` | [`/search`](#searchitems) | Search all boards | yes |
| `GET` | [`/graph`](#getknowledgegraph) | Knowledge graph: items of all boards and how they are connected | yes |
| `GET` | [`/lookup`](#lookupfiles) | File → building block: what does a file from the code belong to? | yes |
| `GET` | [`/project-map`](#getprojectmap) | Project map for the repo (PROJECT_MAP.md) | yes |
| `GET` | [`/marks`](#listmarks) | Who is working on what right now (marks) | yes |
| `POST` | [`/marks`](#createmark) | Mark what you are working on | yes |
| `POST` | [`/marks/end`](#endmarks) | End your own mark | yes |
| `GET` | [`/timeline`](#gettimeline) | Timeline: events, due dates, sprints | yes |
| `GET` | [`/events`](#listevents) | Events on the timeline | yes |
| `POST` | [`/events`](#createevent) | Add an event | yes |
| `PATCH` | [`/events/:eventId`](#updateevent) | Change or move an event | yes |
| `DELETE` | [`/events/:eventId`](#deleteevent) | Delete an event (only with permission to delete) | yes |
| `GET` | [`/sprints`](#listsprints) | Sprints with progress | yes |
| `POST` | [`/sprints`](#createsprint) | Create a sprint | yes |
| `PATCH` | [`/sprints/:sprintId`](#updatesprint) | Change, start or complete a sprint | yes |
| `GET` | [`/activity`](#listactivity) | Latest activity | yes |
| `GET` | [`/reports`](#listreports) | Saved reports (sprint report, weekly status, project status) | yes |
| `POST` | [`/reports`](#createreport) | Create a report | yes |
| `GET` | [`/reports/:reportId`](#getreport) | Read a report (JSON, Markdown or PDF) | yes |
| `PATCH` | [`/reports/:reportId`](#updatereport) | Rename a report or write its conclusion | yes |
| `DELETE` | [`/reports/:reportId`](#deletereport) | Delete a report (only with permission to delete) | yes |
| `GET` | [`/boards/:boardId/pages`](#listpages) | Pages of a notebook | yes |
| `POST` | [`/boards/:boardId/pages`](#createpages) | Write new pages | yes |
| `GET` | [`/pages/search`](#searchpages) | Search the notebooks | yes |
| `GET` | [`/boards/:boardId/pages/:pageId`](#getpage) | Read a page | yes |
| `PATCH` | [`/boards/:boardId/pages/:pageId`](#updatepage) | Change or move a page | yes |
| `DELETE` | [`/boards/:boardId/pages/:pageId`](#deletepage) | Delete a page (only with permission to delete) | yes |
| `POST` | [`/boards/:boardId/pages/:pageId/restore`](#restorepage) | Restore a deleted page | yes |

## Basics

**Authentication.** Every request (except /endpoints and /openapi.json) needs one of the team's API keys in the header `Authorization: Bearer qb_…`. The header `X-API-Key` works as an alternative. An admin creates keys in the app under Settings → Integrations → API keys; a key is valid for exactly one team.

**Errors.** Errors come as JSON of the form `{"error": "explanation"}` with a matching status code: 400 invalid input, 401 key missing or invalid, 403 this key may not do that (deleting), 404 not found, 413 file too large, 429 too many requests, 500 error on the server. The explanation is in English; with the header `X-Lang: de` or `X-Lang: tr` (or a matching `Accept-Language`) it comes in German or Turkish. One exception: the detailed checks of the board content (item types, fields, connections, placement – the same checks the MCP tools run) always explain in English, because they are written for AI agents.

**Limit.** At most 240 requests per minute and key.

**Formats.** Responses are JSON (UTF-8); only the file download and the exports return the file itself. Points in time are milliseconds since 1970 (like `Date.now()`), calendar days have the form YYYY-MM-DD. IDs are short strings. Positions and sizes on the board are pixels at 100 % zoom; x grows to the right, y downwards.

**Deleting.** Only a key an admin has allowed it for can delete items on the board (in the app: Settings → Integrations → API keys → “May delete”). Deleted items stay in the board's trash for 30 days and can be restored through the API. The same permission is needed to delete events, pages of notebooks (trash, 30 days) and saved reports; reports are gone for good. The API can't delete boards, tasks, sprints or comments.

**From the browser.** The API is meant for calls from servers and scripts. Web pages on other addresses can't call it directly from the browser (no CORS).

**For AI systems.** `GET /endpoints` returns everything in this file as JSON, `GET /openapi.json` the same as OpenAPI 3.1 – both without a key. So a system only needs the base address and a key.

## How a program works on the board

1. Get your bearings: `GET /boards` lists the boards, `GET /boards/:boardId/map` shows a board the way you see it in front of you – frames with their content, loose items, connections and free space. `GET /boards/:boardId/export?format=png` returns it as an image to look at, `format=json` the whole content for further processing.
2. Place without calculating: when creating (`POST /boards/:boardId/items`), uploading and moving (`POST /boards/:boardId/move`) you name the neighbor instead of coordinates – `rightOf`, `leftOf`, `above`, `below` with the ID of an item – or a frame (`frame` or `into`). The server keeps a gap, moves aside and lets frames grow along. Without any position, new things land in the free space below the existing content.
3. Flows and architectures: `POST /boards/:boardId/diagrams` takes nodes and connections and arranges them itself – that is more reliable than single items with coordinates.
4. Connect: `POST /boards/:boardId/connections` draws labeled arrows between existing items. They follow their items when those are moved.
5. Tidy up: `POST /boards/:boardId/tidy` sorts out diagrams (layers, right-angled arrows, nothing overlaps) – useful at the end too if connected items were created one by one. `POST /boards/:boardId/arrange` arranges loose items into a grid, row or column. Frames are groups; `POST /boards/:boardId/groups` puts one around items that belong together. `DELETE /boards/:boardId/items` moves to the trash – only with a key that may delete.
6. Notebooks: boards with `kind` notebook consist of pages with formatted text instead of items. `GET /boards/:boardId/pages` lists them, `GET …/pages/:pageId` reads one as Markdown, `POST …/pages` writes new ones, `PATCH …/pages/:pageId` changes one (`append` adds notes at the end; send `ifVersion`), `GET /pages/search` searches all notebooks.
7. Everything the API does, the people on the board see right away; the activity log lists it under the API key's name.

## MCP access for AI agents

Agents that speak the Model Context Protocol (Claude Code, claude.ai, Cursor, your own agents) don't need to know the endpoints below one by one: the same is available as an MCP server at `https://incuzio.example.com/mcp`.

- **Address:** `https://incuzio.example.com/mcp` · transport: Streamable HTTP (stateless, without a session)
- **Authentication:** the same API key as here, in the header `Authorization: Bearer qb_…` (alternatively `X-API-Key`). No OAuth.
- **Tools:** The same capabilities as this REST API as MCP tools: read the overview, map and content of a board, look at images, create items and whole diagrams, move, arrange and connect them, tidy up messy diagrams (`incuzio_tidy_board`, with arrow colors if you like), form groups (`incuzio_group_items`), draw ER models (`incuzio_create_er_model`, also from SQL), read the timeline and add events (`incuzio_list_timeline`, `incuzio_save_events`), comment, create boards, maintain tasks and sprints, create reports and write their conclusion (`incuzio_create_report`, `incuzio_update_report`), read and write the pages of notebooks (`incuzio_list_pages`, `incuzio_read_page`, `incuzio_create_pages`, `incuzio_update_page`, `incuzio_search_pages`), trash. All tools start with `incuzio_` and describe themselves. Deleting is only available for keys an admin has allowed it for. `incuzio_upload_from_url` fetches images and files from a public web address onto the board; files that only exist locally go through the REST API.
- **Protocol:** The server serves version 2026-07-28 and older clients (2025) at the same address. It answers `GET` and `DELETE` with 405 because there are no sessions.

Set it up in Claude Code:

```bash
claude mcp add --transport http incuzio https://incuzio.example.com/mcp --header "Authorization: Bearer qb_YOUR_KEY"
```

In other clients (Claude Code's project file `.mcp.json`, Cursor and similar). Instead of the key there can often be an environment variable, e.g. `Bearer ${INCUZIO_KEY}`:

```json
{
  "mcpServers": {
    "incuzio": {
      "type": "http",
      "url": "https://incuzio.example.com/mcp",
      "headers": {
        "Authorization": "Bearer qb_YOUR_KEY"
      }
    }
  }
}
```

Clients with an input field for headers (such as custom connectors) get the address and the header `Authorization` with the value `Bearer qb_…`.

## Endpoints

<a id="listendpoints"></a>
### All endpoints with descriptions

`GET /endpoints` · no key needed · success: 200

The API describing itself: every endpoint with method, address, description, parameters, a curl example and an example response. Meant as the entry point for systems that should use the API on their own. Needs no API key and contains no team data.

```bash
curl "https://incuzio.example.com/api/v1/endpoints"
```

Response:

```json
{
  "name": "Incuzio API",
  "version": "1",
  "baseUrl": "https://incuzio.example.com/api/v1",
  "auth": {
    "type": "bearer",
    "header": "Authorization: Bearer qb_YOUR_KEY"
  },
  "endpoints": [
    {
      "id": "listTasks",
      "method": "GET",
      "path": "/tasks",
      "url": "https://incuzio.example.com/api/v1/tasks",
      "auth": true,
      "summary": "View tasks",
      "description": "…",
      "parameters": [
        "…"
      ],
      "example": {
        "curl": "…",
        "response": "…"
      }
    }
  ]
}
```

<a id="getopenapi"></a>
### OpenAPI description

`GET /openapi.json` · no key needed · success: 200

The same information as /endpoints in the OpenAPI 3.1 format – for importing into tools like Postman, Insomnia or AI platforms that create actions from an OpenAPI file. Needs no API key.

```bash
curl "https://incuzio.example.com/api/v1/openapi.json"
```

Response:

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "Incuzio API",
    "version": "1"
  },
  "servers": [
    {
      "url": "https://incuzio.example.com/api/v1"
    }
  ],
  "paths": {
    "/tasks": {
      "get": {
        "operationId": "listTasks",
        "summary": "View tasks"
      }
    }
  }
}
```

<a id="getoverview"></a>
### Overview of the team

`GET /` · success: 200

Which team the key belongs to, all boards with their ID and a short list of the endpoints. A good first call to check whether the key works.

```bash
curl "https://incuzio.example.com/api/v1/" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "team": {
    "id": "Tm8kQ2vLx4Rb",
    "name": "My game",
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb"
  },
  "boards": [
    {
      "id": "4pXa91LmQz0c",
      "name": "Moodboard",
      "description": "References and mood",
      "kind": "canvas",
      "itemCount": 42,
      "updatedAt": 1794704400000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c"
    }
  ],
  "endpoints": [
    "GET /api/v1/tasks – View tasks",
    "…"
  ],
  "docs": "https://incuzio.example.com/api/v1/endpoints",
  "openapi": "https://incuzio.example.com/api/v1/openapi.json",
  "mcp": "https://incuzio.example.com/mcp"
}
```

<a id="listmembers"></a>
### Members of the team

`GET /members` · success: 200

Who is in the team: username (needed as `assignee` for tasks), display name, permissions (owner, admin, member) and the self-chosen roles such as Art or Code.

```bash
curl "https://incuzio.example.com/api/v1/members" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "members": [
    {
      "username": "mia",
      "displayName": "Mia",
      "role": "owner",
      "jobRoles": [
        "Art",
        "Game Design"
      ]
    }
  ]
}
```

<a id="listboards"></a>
### List boards

`GET /boards` · success: 200

All of the team's boards with ID, name, description, `kind`, number of items (notebooks: number of pages), time of the last change and address in the app. You need the ID for everything that happens on a board. `kind` is `canvas` for a free canvas with items or `notebook` for a board made of pages (GET /boards/:boardId/pages).

```bash
curl "https://incuzio.example.com/api/v1/boards" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "boards": [
    {
      "id": "4pXa91LmQz0c",
      "name": "Moodboard",
      "description": "References and mood",
      "kind": "canvas",
      "itemCount": 42,
      "updatedAt": 1794704400000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c"
    }
  ]
}
```

<a id="createboard"></a>
### Create a board

`POST /boards` · success: 201

Creates a new board in the team: an empty canvas – for an architecture, a user flow or a new topic, say – or, with `kind` notebook, a notebook of pages for ideas, brainstorming and meeting notes. It appears for everyone in the team right away. You need the `id` from the response for everything else.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `name` | JSON body | string | yes | Name of the board (at most 60 characters). |
| `description` | JSON body | string | – | Short description (at most 200 characters). |
| `color` | JSON body | string | – | Color of the board card (default yellow). Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |
| `kind` | JSON body | string | – | `canvas` (default): a free canvas for items. `notebook`: pages with formatted text – for ideas, brainstorming and meeting notes (see /boards/:boardId/pages). Allowed: `canvas`, `notebook`. |
| `template` | JSON body | string | – | Only for notebooks, the first pages in the language of the request: `blank` (one empty page, default), `ideas` (collect, rate, next steps), `meetings` (an overview with a first meeting page). Allowed: `blank`, `ideas`, `meetings`. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Architecture","description":"System overview","color":"teal"}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Architecture",
    "description": "System overview",
    "kind": "canvas",
    "itemCount": 0,
    "updatedAt": 1794704400000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c"
  }
}
```

<a id="updateboard"></a>
### Rename a board

`PATCH /boards/:boardId` · success: 200

Changes the name, description or color of a board. Only send the fields that should change. Boards can't be deleted through the API.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `name` | JSON body | string | – | Name of the board (at most 60 characters). |
| `description` | JSON body | string | – | Short description (at most 200 characters). |
| `color` | JSON body | string | – | Color of the board card (default yellow). Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Moodboard forest level"}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Moodboard forest level",
    "description": "References and mood",
    "kind": "canvas",
    "itemCount": 42,
    "updatedAt": 1794704400000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c"
  }
}
```

<a id="getboardmap"></a>
### Map of a board

`GET /boards/:boardId/map` · success: 200

The board the way you see it in front of you – the best first look before placing anything: `frames` are the frames with what sits in them, `loose` is everything without a frame, `connections` are the arrows with the names of their ends, `bounds` is the occupied area and `free` names two spots where there is room for sure (below and to the right of everything). `outline` describes the same as text – handy for language models. Texts are cut to their first line; `GET …/items` returns the full content.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |

```bash
curl "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/map" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Moodboard"
  },
  "bounds": {
    "x": 0,
    "y": 0,
    "w": 1240,
    "h": 760
  },
  "frames": [
    {
      "id": "Fr4mE9kLq1Zx",
      "title": "Feedback build 0.4",
      "color": "teal",
      "x": 0,
      "y": 0,
      "w": 488,
      "h": 240,
      "items": [
        {
          "id": "Nt5wQ8rLp2Xc",
          "type": "note",
          "name": "Jump feels too sluggish",
          "x": 32,
          "y": 40,
          "w": 200,
          "h": 150
        }
      ]
    }
  ],
  "loose": [
    {
      "id": "Sh3kP9wLm2Qa",
      "type": "shape",
      "name": "Login",
      "x": 600,
      "y": 40,
      "w": 170,
      "h": 96
    }
  ],
  "connections": [
    {
      "id": "Ln2pV6xTz8Jr",
      "from": "Nt5wQ8rLp2Xc",
      "fromName": "Jump feels too sluggish",
      "to": "Nt7yB3mKd9Wq",
      "toName": "Camera stutters on landing",
      "label": "related",
      "arrow": true,
      "dashed": false,
      "route": "elbow",
      "color": "auto",
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Ln2pV6xTz8Jr"
    }
  ],
  "free": {
    "below": {
      "x": 0,
      "y": 880
    },
    "right": {
      "x": 1360,
      "y": 0
    }
  },
  "outline": "Board “Moodboard” · 4 items · area x 0 to 1240, y 0 to 760\nFrame “Feedback build 0.4” [Fr4mE9kLq1Zx] at 0,0 · 488×240\n    Note “Jump feels too sluggish” [Nt5wQ8rLp2Xc] at 32,40 · 200×150\n…"
}
```

<a id="exportboard"></a>
### Export a board as a file (JSON, SVG, PNG, PDF)

`GET /boards/:boardId/export` · success: 200

Outputs a board as a file – for passing on, filing or further processing. `format` sets the kind: `svg` draws the board the way you see it on screen – frames with their title, notes, shapes, texts, checklists, images, lines and arrows with their captions, in the board's colors – as a vector graphic with embedded fonts. `png` is the same drawing as an image, `pdf` the same as a single page of matching size with real text (selectable, searchable; stored links can be clicked). `json` contains the complete content in a form from which the board can be rebuilt: `items` are the items as the board stores them (`id`, `type`, position `x`, `y`, `w`, `h`, layer `z` and `data` with text, color, connections and line course), `connections` lists the connections once more in readable form, `files` the uploaded files with a download address, `comments` the comments. Without further parameters you get the whole board. `ids` or `frame` limit the export to a selection: a frame brings its content along, arrows between two selected items are added. The response is the file itself (no JSON wrapper), with its media type in the `Content-Type` header and the file name in `Content-Disposition`. The headers `X-Export-Items` (number of items), `X-Export-Size` (width×height) and, for PNG, `X-Export-Scale` tell you what came out: the server renders very large boards as PNG at a smaller scale so the image has at most 16000 pixels per side – for full sharpness use `svg` or `pdf` then, or export just one frame. The server fetches images from the web (link previews, images embedded by address) for the export; whatever can't be reached appears as a placeholder, videos as an area with a play button. At most 20 exports per minute and key.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `format` | query (?…) | string | yes | Kind of file. Allowed: `json`, `svg`, `png`, `pdf`. |
| `ids` | query (?…) | string | – | Only these items (IDs separated by commas). Frames bring their content along. |
| `frame` | query (?…) | string | – | Only this frame with everything in it (ID of the frame). |
| `theme` | query (?…) | string | – | Light or dark design of the drawing (default light). Has no effect for `json`. Allowed: `light`, `dark`. |
| `scale` | query (?…) | number | – | Only `png`: pixels per board pixel, 0.25 to 4 (default 2 – double sharpness). |
| `background` | query (?…) | boolean | – | `false` leaves out the board-colored area behind the drawing (transparent background for `svg` and `png`). |

```bash
curl "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/export?format=pdf" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -o "moodboard.pdf"
```

Response: the file itself.

<a id="listitems"></a>
### Read board content

`GET /boards/:boardId/items` · success: 200

The items of a board: notes, texts, checklists, frames, shapes, images, videos, files, links, arrows, drawings and tables (ER model). Frames come first, then everything in reading order (top to bottom, left to right). Without filters you get all of them (page by page, see `limit` and `offset`); several filters are combined. `total` is the number of all items on the board, `matched` the number of matches. Every item has `id`, `type`, its position `x`, `y`, `w`, `h` (in pixels at 100 % zoom; lines have none), `comments` and `linkedTasks` (counts), `frame` (ID of the frame it sits in, otherwise null) and `appUrl` (opens the item in the app). Plus, depending on the type: note → `text`, `color` · text → `text`, `size`, `color` · checklist → `title`, `entries` (each `text`, `done`) · frame → `title`, `color` · shape → `shape`, `text`, `color` · image, video, file → `name` and `file` (`id`, `name`, `mime`, `size`, `url` for downloading); an image embedded from a web address has `src` instead · link → `url`, `title`, `preview`, `site` · embed → `url`, `provider`, `title` · line → `from`, `to` (IDs of the connected items or null), `label` (caption or null), `arrow`, `dashed`, `route` (elbow = right-angled with bends, straight), `color`, if set `bends` (own bends, board coordinates); for relationships in an ER model also `cardinality` (e.g. 1:n), `ends` (cardinality per end), `notation`, `from_field`, `to_field` · entity (table in an ER model) → `name`, `color`, `fields` (each `id`, `name`, `type`, optionally `pk`, `fk`, `not_null`, `unique`, `references` as “table.column”) · draw → `color`. If set, `title`, `description` and `link` (link stored on the item) are added, and from the team's structure `role` (item type), `props` (its fields by name) and `state` (status), for arrows `relation` (connection type). On provenance: `version` (state of the content – send it as `if_version` when changing), `changedBy`, `changedAt`, `verified` (who checked it and when), `changedAfterVerification`, `verificationOutdated` (verification note older than the team's period, see `GET /structure`), `unverifiedAiContent` (written by an AI and not checked yet). The server doesn't carry out major rebuilds (deleting building blocks or verified items, changing the type of other people's items, reconnecting or deleting connections between building blocks, more than 20 items of others at once): it answers with **202** and `{ proposal, message }`, and a human accepts or rejects the proposal in the app under “Settings → Activity → AI changes”. Whatever the key created itself it may change and delete directly.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `types` | query (?…) | string | – | Only these types, separated by commas, e.g. `note,checklist`. Possible: note, text, image, video, file, link, embed, shape, line, draw, frame, checklist, entity. |
| `roles` | query (?…) | string | – | Only items of these item types from the team's structure (name or ID, separated by commas, e.g. `Module,Interface`). For arrows: connection types. |
| `state` | query (?…) | string | – | Only items with this status from the structure (e.g. `in progress`). |
| `frame` | query (?…) | string | – | Only items that sit in this frame (ID of the frame). |
| `search` | query (?…) | string | – | Only items whose text, title, name, description or link contains this (case doesn't matter). |
| `ids` | query (?…) | string | – | Only exactly these items (IDs separated by commas). |
| `offset` | query (?…) | integer | – | Skip this many matches (for paging). |
| `limit` | query (?…) | integer | – | At most this many items (default 200, maximum 500). |

```bash
curl "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/items?types=note" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Moodboard"
  },
  "total": 42,
  "matched": 1,
  "offset": 0,
  "limit": 200,
  "items": [
    {
      "id": "Nt5wQ8rLp2Xc",
      "type": "note",
      "x": 40,
      "y": 60,
      "w": 200,
      "h": 160,
      "text": "Jump feels too sluggish",
      "color": "orange",
      "comments": 2,
      "linkedTasks": 1,
      "frame": "Fr4mE9kLq1Zx",
      "version": 1794700800000,
      "changedBy": "Mia",
      "changedAt": "2026-11-17T08:00",
      "unverifiedAiContent": true,
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Nt5wQ8rLp2Xc"
    }
  ]
}
```

<a id="getitem"></a>
### One item with comments and tasks

`GET /boards/:boardId/items/:itemId` · success: 200

A single item with the same fields as in the list, plus `thread` (the comments on the item, oldest first) and `tasks` (the tasks it is attached to as a reference).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `itemId` | path | string | yes | ID of the item (from GET …/items). |

```bash
curl "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/items/Nt5wQ8rLp2Xc" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "item": {
    "id": "Nt5wQ8rLp2Xc",
    "type": "note",
    "x": 40,
    "y": 60,
    "w": 200,
    "h": 160,
    "text": "Jump feels too sluggish",
    "color": "orange",
    "comments": 2,
    "linkedTasks": 1,
    "frame": "Fr4mE9kLq1Zx",
    "version": 1794700800000,
    "changedBy": "Mia",
    "changedAt": "2026-11-17T08:00",
    "unverifiedAiContent": true,
    "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Nt5wQ8rLp2Xc",
    "thread": [
      {
        "author": "Mia",
        "text": "I think it's the long run-up.",
        "createdAt": 1794704400000
      }
    ],
    "tasks": [
      {
        "id": "k3Jd9sLm2PqR",
        "title": "Jump animation",
        "status": "todo"
      }
    ]
  }
}
```

<a id="createitems"></a>
### Create notes and other items

`POST /boards/:boardId/items` · success: 201

Creates items on the board and, if you like, connects them with arrows: notes, texts, checklists, frames, shapes and link cards. Everyone on the board sees them right away; the activity log lists them under the API key's name. Without `x`/`y` the server places the items itself as a grid: in the frame `frame` names, otherwise from `at`, otherwise in the free space below the existing content – so nothing gets covered. A new frame without a size is drawn around the items that point to its `ref` via `frame`. The height of notes follows the length of their text. If something should sit at a particular spot, name its neighbor instead of coordinates: `rightOf`, `leftOf`, `above` or `below` with the ID of an item or a `ref` from the same call – the server keeps a gap and moves aside. At most 60 items and 120 connections per call. Images and files get onto the board through the upload endpoints (`POST …/images` with the file, `POST …/files/from-url` with a web address); for whole flows and architectures `POST …/diagrams` is simpler.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `items` | JSON body | list of objects | yes | The new items. May be empty if you only want to connect existing items. |
| `connections` | JSON body | list of objects | – | Arrows or lines between items. They snap on and follow when someone moves the items. Frames cannot be connected. |
| `at` | JSON body | object | – | Top-left corner for everything that has neither its own position nor a frame. |

Fields of each entry in `items`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `type` | string | yes | Type of the item. Allowed: `note`, `text`, `checklist`, `frame`, `shape`, `link`. |
| `ref` | string | – | A short name of your choice, to connect the item within the same call (`connections`) or to name it as a frame (`frame`). |
| `text` | string | – | Content of note, text and shape. Line breaks are allowed; Markdown is not rendered. |
| `title` | string | – | Title: the heading for frame and checklist; for all others the title in the item's details (right sidebar). |
| `description` | string | – | Description in the item's details (right sidebar) – for explanations, background, decisions; at most 5000 characters. |
| `link` | string | – | Link stored on the item (http/https), e.g. to docs, a ticket or a source. |
| `entries` | list of strings | – | Entries of a checklist. |
| `shape` | string | – | Shape for type shape (default rect). Allowed: `rect`, `ellipse`, `diamond`. |
| `url` | string | – | URL for type link (http or https). |
| `size` | number | – | Font size for type text: 16 small, 24 normal, 40 heading, 64 very large. |
| `color` | string | – | Color. Notes and frames: a hue (default yellow or blue). Text and shapes: auto or a hue. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |
| `frame` | string | – | ID of an existing frame, or the `ref` of a frame from this call, to put the item into. |
| `rightOf` | string | – | Places the item to the right of this item (ID of an existing item or a `ref` from this call). The server keeps a gap; if the spot is taken, it moves further down – several “right of A” form a column. |
| `leftOf` | string | – | Like rightOf, but to the left (ID of an existing item or a `ref` from this call). |
| `below` | string | – | Places the item below this item (ID of an existing item or a `ref` from this call). If the spot is taken, the server moves further right – several “below A” form a row. |
| `above` | string | – | Like below, but above (ID of an existing item or a `ref` from this call). |
| `gap` | number | – | Gap to the reference item for rightOf, leftOf, above, below (default 40). |
| `align` | string | – | Alignment with the reference item: center (default), start = top or left edges flush, end = bottom or right edges flush. Allowed: `start`, `center`, `end`. |
| `role` | string | – | Item type from the team's structure, by name or ID (e.g. “Module”, “Interface”, “Decision”) – get_structure lists them all. An empty text removes the type. |
| `props` | object | – | Fields of the item type as { "Field name": "value" }, e.g. { "Code path": "server/ws.ts" }. Required fields must be set, choice fields only accept their options; an empty text removes a field. |
| `state` | string | – | Status from the structure (e.g. “planned”, “in progress”, “done”, “outdated”). An empty text removes it. |
| `x` | number | – | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | number | – | Top edge in pixels (y grows downwards). |
| `w` | number | – | Width in pixels. |
| `h` | number | – | Height in pixels. |

Fields of each entry in `connections`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `from` | string | yes | `ref` from this call or the ID of an existing item. |
| `to` | string | yes | `ref` from this call or the ID of an existing item. |
| `label` | string | – | Label on the line, e.g. “yes”, “no”, “HTTPS” (at most 60 characters). |
| `arrow` | boolean | – | Arrowhead at the target (default true). |
| `dashed` | boolean | – | Dashed, e.g. for optional or asynchronous paths. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |
| `route` | string | – | How the line is routed: elbow = right angles with bends, around other items (default); straight = straight from edge to edge. Allowed: `elbow`, `straight`. |
| `relation` | string | – | Connection type from the team's structure, by name or ID (e.g. “calls”, “reads / writes”). Without its own label, the arrow shows the type's name. An empty text removes it. |

Fields of `at`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `x` | number | yes | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | number | yes | Top edge in pixels (y grows downwards). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/items" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"type":"frame","ref":"f","title":"Feedback build 0.4","color":"teal"},{"type":"note","ref":"a","frame":"f","text":"Jump feels too sluggish","color":"orange"},{"type":"note","ref":"b","frame":"f","text":"Camera stutters on landing"}],"connections":[{"from":"a","to":"b"}]}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Moodboard"
  },
  "created": [
    {
      "ref": "f",
      "id": "Fr4mE9kLq1Zx",
      "type": "frame",
      "x": 0,
      "y": 1320,
      "w": 488,
      "h": 240,
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Fr4mE9kLq1Zx"
    },
    {
      "ref": "a",
      "id": "Nt5wQ8rLp2Xc",
      "type": "note",
      "x": 32,
      "y": 1360,
      "w": 200,
      "h": 150,
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Nt5wQ8rLp2Xc"
    },
    {
      "ref": "b",
      "id": "Nt7yB3mKd9Wq",
      "type": "note",
      "x": 256,
      "y": 1360,
      "w": 200,
      "h": 150,
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Nt7yB3mKd9Wq"
    }
  ],
  "connections": [
    "Ln2pV6xTz8Jr"
  ]
}
```

<a id="updateitems"></a>
### Change items

`PATCH /boards/:boardId/items` · success: 200

Changes existing items: text, title, description, stored link, color, checklist entries, position or size. Per item, only send the fields that should change. If a frame is moved, its content moves along; attached arrows follow on their own. If one entry is invalid, nothing is changed and the response names the spot. At most 100 changes per call.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `updates` | JSON body | list of objects | yes | The changes – one entry per item with `id` and the fields that should change. |

Fields of each entry in `updates`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | ID of the item (from GET …/items). |
| `if_version` | integer | – | The version you read (`version` when reading the item). If someone has changed the item since, nothing is saved and you get the new version – read again, then decide. Strongly recommended when you change other people's content. |
| `text` | string | – | New content (note, text, shape only). |
| `title` | string | – | Title: the heading for frames and checklists, the caption for images and videos, otherwise the title in the details. |
| `name` | string | – | New name of a table (ER model). |
| `fields` | list of objects | – | Replaces all columns of a table (ER model). Existing columns with the same name keep their ID, so attached relationships stay in place. |
| `description` | string | – | Description in the item's details. |
| `link` | string | – | Link stored on the item (http/https); an empty text removes it. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |
| `entries` | list of objects | – | Replaces all entries of a checklist. |
| `size` | number | – | Font size (text only). |
| `role` | string | – | Item type from the team's structure, by name or ID (e.g. “Module”, “Interface”, “Decision”) – get_structure lists them all. An empty text removes the type. |
| `props` | object | – | Fields of the item type as { "Field name": "value" }, e.g. { "Code path": "server/ws.ts" }. Required fields must be set, choice fields only accept their options; an empty text removes a field. |
| `state` | string | – | Status from the structure (e.g. “planned”, “in progress”, “done”, “outdated”). An empty text removes it. |
| `x` | number | – | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | number | – | Top edge in pixels (y grows downwards). |
| `w` | number | – | Width in pixels. |
| `h` | number | – | Height in pixels. |

Fields of each entry in `updates[].fields`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | Column name. |
| `type` | string | – | SQL data type, e.g. INT, VARCHAR(100). |
| `pk` | boolean | – | Primary key. |
| `fk` | boolean | – | Foreign key. |
| `not_null` | boolean | – | NOT NULL. |
| `unique` | boolean | – | UNIQUE. |
| `references` | string | – | Target of the foreign key as “table.column”. |

Fields of each entry in `updates[].entries`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `text` | string | yes | Text of the entry. |
| `done` | boolean | – | Checked? |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/items" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"updates":[{"id":"Nt5wQ8rLp2Xc","text":"Jump: shorten the run-up","color":"green"}]}'
```

Response:

```json
{
  "updated": 1,
  "items": [
    "Nt5wQ8rLp2Xc"
  ]
}
```

<a id="moveitems"></a>
### Move items

`POST /boards/:boardId/move` · success: 200

Moves items the way you drag them with the mouse – without having to calculate coordinates. Per move one item (`id`) or several as a group (`ids`) and exactly one target: next to another item (`rightOf`, `leftOf`, `above`, `below`; the server keeps a gap and moves aside if something is already there), into a frame (`into`; next free spot, the frame grows along), by a distance (`dx`, `dy`) or to a fixed spot (`x`, `y`). Frames take their content along, attached arrows follow on their own. If the reference item sits in a frame, that frame grows along. The moves run in order; if one is invalid, none is carried out. The response names the new positions. At most 100 per call.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `moves` | JSON body | list of objects | yes | The moves, carried out in order. Each needs `id` or `ids` and exactly one target: x/y, dx/dy, a side (rightOf, leftOf, above, below) or `into`. |

Fields of each entry in `moves`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | – | The item to move. |
| `ids` | list of strings | – | Several items at once: they move as a group and keep their positions relative to each other. |
| `x` | number | – | New left edge (for a group: that of the whole group). |
| `y` | number | – | New top edge. |
| `dx` | number | – | Move this many pixels to the right (negative: to the left). |
| `dy` | number | – | Move this many pixels down (negative: up). |
| `rightOf` | string | – | Places the items to the right of this item (ID of an item on the board). The server keeps a gap; if the spot is taken, it moves further down – several “right of A” form a column. |
| `leftOf` | string | – | Like rightOf, but to the left (ID of an item on the board). |
| `below` | string | – | Places the items below this item (ID of an item on the board). If the spot is taken, the server moves further right – several “below A” form a row. |
| `above` | string | – | Like below, but above (ID of an item on the board). |
| `gap` | number | – | Gap to the reference item for rightOf, leftOf, above, below (default 40). |
| `align` | string | – | Alignment with the reference item: center (default), start = top or left edges flush, end = bottom or right edges flush. Allowed: `start`, `center`, `end`. |
| `into` | string | – | ID of a frame: the items move to the next free spot in this frame; the frame grows if needed. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/move" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"moves":[{"id":"Nt7yB3mKd9Wq","rightOf":"Nt5wQ8rLp2Xc"},{"ids":["Sh3kP9wLm2Qa","Sh8dK2mNx5Rb"],"into":"Fr4mE9kLq1Zx"}]}'
```

Response:

```json
{
  "moved": [
    {
      "id": "Nt7yB3mKd9Wq",
      "x": 272,
      "y": 40
    },
    {
      "id": "Sh3kP9wLm2Qa",
      "x": 32,
      "y": 214
    },
    {
      "id": "Sh8dK2mNx5Rb",
      "x": 226,
      "y": 214
    }
  ],
  "grownFrames": [
    "Fr4mE9kLq1Zx"
  ]
}
```

<a id="arrangeitems"></a>
### Arrange items neatly

`POST /boards/:boardId/arrange` · success: 200

Arranges items evenly: as a grid, in a row or one below the other, in the order of the given IDs. Without `x`/`y` the arrangement starts at the top left corner the items currently take up together. Frames are groups: they take their content along, and whatever sits in a given frame isn't arranged on its own. Attached arrows follow. Handy for tidying up after collecting.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `ids` | JSON body | list of strings | yes | The items in the order you want. |
| `mode` | JSON body | string | yes | grid, row = side by side in one row, column = one below the other. Allowed: `grid`, `row`, `column`. |
| `columns` | JSON body | integer | – | Number of columns for mode grid (default: roughly square). |
| `gap` | JSON body | number | – | Gap in pixels (default 24). |
| `x` | JSON body | number | – | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | JSON body | number | – | Top edge in pixels (y grows downwards). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/arrange" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"ids":["Nt5wQ8rLp2Xc","Nt7yB3mKd9Wq","Sh3kP9wLm2Qa"],"mode":"row","gap":32}'
```

Response:

```json
{
  "arranged": [
    {
      "id": "Nt5wQ8rLp2Xc",
      "x": 32,
      "y": 40
    },
    {
      "id": "Nt7yB3mKd9Wq",
      "x": 264,
      "y": 40
    },
    {
      "id": "Sh3kP9wLm2Qa",
      "x": 496,
      "y": 40
    }
  ]
}
```

<a id="tidyboard"></a>
### Tidy up diagrams

`POST /boards/:boardId/tidy` · success: 200

Sorts out diagrams that got messy: everything connected by arrows goes into layers in reading direction, nothing overlaps, and the arrows run at right angles with bends around other items instead of straight through them. Frames stay groups; if a flow switches back and forth between the frames, they become lanes. Whatever hangs on no arrow (headings, images, loose notes) stays as it is and at most moves along as a whole so the gaps fit. Without `ids` all diagrams on the board are tidied; with `ids` only the named items (a frame counts with its content). Nothing is deleted. A second call changes nothing more. With `colors: true` the arrows get colors: the same from the same item, different ones where they cross or run side by side. In the app the same is available as the “Tidy up” button (Sort, Sort with colors).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `ids` | JSON body | list of strings | – | Only tidy up these items (a frame counts with its content; an item in a frame brings the whole frame along). Omit it to tidy all diagrams on the board. |
| `direction` | JSON body | string | – | Reading direction: right = left to right, down = top to bottom, auto = per diagram whatever fits a landscape layout better (default). Allowed: `auto`, `right`, `down`. |
| `route` | JSON body | string | – | Routing of the arrows in the tidied diagrams: elbow = right angles with bends (default), straight = straight, keep = leave them as they are. Allowed: `elbow`, `straight`, `keep`. |
| `colors` | JSON body | boolean | – | Color the arrows (default false): arrows from the same item get the same color; arrows that cross, run side by side or arrive at the same item get different ones. Overwrites existing arrow colors. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/tidy" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"direction":"auto"}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Level 1 – Forest"
  },
  "diagrams": 2,
  "moved": 14,
  "connections": 11,
  "bounds": {
    "x": 32,
    "y": 40,
    "w": 1180,
    "h": 520
  },
  "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c"
}
```

<a id="createermodel"></a>
### Draw an ER model (database design)

`POST /boards/:boardId/er-models` · success: 201

Draws tables with columns, primary and foreign keys and the relationships between them – with cardinality as crow's foot, optionally Chen (1 : n) or (min,max). Either send `tables` (+ `relations`) or simply `sql` with CREATE TABLE statements. Columns with `references` create the relationships on their own; the lines attach to the rows of the primary and foreign key. The server arranges everything; with `title` a frame (group) goes around it. Change tables with PATCH …/items (`name`, `fields`), cardinality with PATCH …/connections (`cardinality`).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `title` | JSON body | string | – | Title. Adds a frame (group) around the whole model, e.g. “ER model shop”. |
| `sql` | JSON body | string | – | Instead of tables/relations: CREATE TABLE statements (MySQL, PostgreSQL, SQLite …). Primary and foreign keys become tables with relationships. |
| `tables` | JSON body | list of objects | – | The tables (entities) with their columns (attributes). |
| `relations` | JSON body | list of objects | – | Additional relationships (those from `references` are created automatically). For n:m, better create a junction table with two foreign keys. |
| `notation` | JSON body | string | – | How cardinality is drawn: crow = crow's foot (default), chen = 1 / n / m at the ends (relationship name in a diamond), minmax = (min,max). Allowed: `crow`, `chen`, `minmax`. |
| `direction` | JSON body | string | – | Layout: right = the 1 sides on the left (default), down = on top. Allowed: `right`, `down`. |
| `at` | JSON body | object | – | Top-left corner. Without it: below the existing content. |
| `rightOf` | JSON body | string | – | Place it to the right of this item. |
| `below` | JSON body | string | – | Place it below this item. |

Fields of each entry in `tables`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | Table name, e.g. “customer”. |
| `color` | string | – | Color of the header row (default blue). Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |
| `description` | string | – | Description in the table's details. |
| `columns` | list of objects | yes | The columns (attributes) of the table, in the order they should appear. |

Fields of each entry in `tables[].columns`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | Column name, e.g. “customer_id”. |
| `type` | string | – | SQL data type, e.g. INT, VARCHAR(100), DATE (default TEXT). |
| `pk` | boolean | – | Primary key (several = composite key). |
| `not_null` | boolean | – | Required (NOT NULL). |
| `unique` | boolean | – | Unique (UNIQUE). |
| `references` | string | – | Foreign key as “table.column”. A relationship is created automatically (the referenced table is the 1 side). |

Fields of each entry in `relations`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `from` | string | yes | Name of the table on one side. |
| `to` | string | yes | Name of the table on the other side. |
| `from_column` | string | – | Column in from whose row the relationship attaches to (usually the primary key). |
| `to_column` | string | – | Column in to (usually the foreign key). |
| `cardinality` | string | yes | Cardinality from “from” to “to”: 1:1, 1:n (one row in from belongs to many in to), n:1 or n:m. Allowed: `1:1`, `1:n`, `n:1`, `n:m`. |
| `optional` | boolean | – | The “many” or second side may also have none (0 instead of 1 as the minimum). |
| `label` | string | – | Name of the relationship, e.g. “orders”. |

Fields of `at`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `x` | number | yes | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | number | yes | Top edge in pixels (y grows downwards). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/er-models" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"ER model shop","tables":[{"name":"customer","columns":[{"name":"id","type":"INT","pk":true},{"name":"email","type":"VARCHAR(200)","not_null":true,"unique":true}]},{"name":"orders","columns":[{"name":"id","type":"INT","pk":true},{"name":"customer_id","type":"INT","not_null":true,"references":"customer.id"}]}]}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Level 1 – Forest"
  },
  "frame": "Fr8kQ3wLm5Na",
  "tables": [
    {
      "name": "customer",
      "id": "Tb1kQ3wLm5Na",
      "fields": [
        {
          "name": "id",
          "id": "f1Lm5Na2"
        }
      ]
    }
  ],
  "relations": [
    {
      "id": "Ln4mL8qTz2Kd",
      "from": "customer",
      "to": "orders",
      "cardinality": "1:n"
    }
  ],
  "bounds": {
    "x": 0,
    "y": 0,
    "w": 760,
    "h": 300
  },
  "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Fr8kQ3wLm5Na"
}
```

<a id="groupitems"></a>
### Combine items into a group

`POST /boards/:boardId/groups` · success: 201

Puts a frame with some margin around the named items. On the board a frame is a group: everything in it moves with it, one click selects the whole group, and it stays together when arranging and tidying up. Handy for keeping a heading with its diagram or a flow with its notes together. Groups can be nested. A group is dissolved in the app (Ctrl+Shift+G) or by deleting the frame – the content stays.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `ids` | JSON body | list of strings | yes | The items that become a group. A frame counts with its content; attached arrows belong to their items and don't need to be listed. |
| `title` | JSON body | string | – | Title of the group frame (optional, e.g. “Login flow”). |
| `color` | JSON body | string | – | Color of the frame (default gray). Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/groups" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"ids":["Tx1hS8dLq4Wz","Fr8kQ3wLm5Na"],"title":"Login flow"}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Level 1 – Forest"
  },
  "group": "Gr4mL8qTz2Kd",
  "x": 0,
  "y": 0,
  "w": 1240,
  "h": 612,
  "members": 14,
  "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Gr4mL8qTz2Kd"
}
```

<a id="creatediagram"></a>
### Draw a diagram (flow, user flow, architecture)

`POST /boards/:boardId/diagrams` · success: 201

Draws a whole diagram in one call: you only name nodes and connections, the server takes care of the layout – layers in flow direction, branches side by side, nothing overlaps. Node shapes: `rect` = step or component, `ellipse` = start and end, `diamond` = decision (the answers as `label` on the arrows), `note` = sticky note. For architectures `groups` puts nodes into labeled frames (e.g. client, server, database); every node names its group in `group`. If a flow switches back and forth between the groups (who does what when), they become lanes on their own. The arrows run at right angles with bends around the nodes; `route: "straight"` draws them straight. Without a position the diagram lands in the free space below the existing content; with `rightOf` or `below` next to an existing item, with `at` at a fixed spot. The response maps every node `id` to the ID of the created item (`itemId`) – so the diagram can be changed, moved or extended later. At most 60 nodes and 150 connections.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `title` | JSON body | string | – | Heading. Without groups it becomes a frame around the whole diagram, with groups a heading above it. |
| `direction` | JSON body | string | – | Flow direction: right = left to right (default), down = top to bottom. Allowed: `right`, `down`. |
| `route` | JSON body | string | – | Routing of all arrows in the diagram: elbow = right angles with bends (default), straight = straight. Allowed: `elbow`, `straight`. |
| `nodes` | JSON body | list of objects | yes | The nodes. On a tie, the order decides what goes further up or left. |
| `edges` | JSON body | list of objects | – | The connections between the nodes. `from` and `to` are node `id`s from this call or IDs of existing items on the board. |
| `groups` | JSON body | list of objects | – | Labeled frames that group nodes – e.g. client, server, database in an architecture, or the phases of a flow. |
| `at` | JSON body | object | – | Top-left corner of the diagram. Without it, the diagram lands in the free space below the existing content. |
| `rightOf` | JSON body | string | – | Instead of `at`: place the whole diagram to the right of this existing item (ID). |
| `below` | JSON body | string | – | Instead of `at`: place the whole diagram below this existing item (ID). |

Fields of each entry in `nodes`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | A short name of your choice that `edges` refer to, e.g. “login”. |
| `text` | string | yes | Label of the node. |
| `shape` | string | – | rect = step or component (default), ellipse = start/end, diamond = decision, note = sticky note. Allowed: `rect`, `ellipse`, `diamond`, `note`. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |
| `group` | string | – | `id` of a group from `groups` whose frame the node sits in. |
| `title` | string | – | Title in the node's details (right sidebar). |
| `description` | string | – | Description in the node's details – what the step or component does. |
| `link` | string | – | Link in the details (http/https). |
| `role` | string | – | Item type from the team's structure, by name or ID (e.g. “Module”, “Interface”, “Decision”) – get_structure lists them all. An empty text removes the type. |
| `props` | object | – | Fields of the item type as { "Field name": "value" }, e.g. { "Code path": "server/ws.ts" }. Required fields must be set, choice fields only accept their options; an empty text removes a field. |
| `state` | string | – | Status from the structure (e.g. “planned”, “in progress”, “done”, “outdated”). An empty text removes it. |

Fields of each entry in `edges`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `from` | string | yes | Start of the connection. |
| `to` | string | yes | End of the connection. |
| `label` | string | – | Label on the arrow, e.g. “yes”, “no”, “REST”. |
| `relation` | string | – | Connection type from the team's structure, by name or ID (e.g. “calls”, “reads / writes”). Without its own label, the arrow shows the type's name. An empty text removes it. |
| `arrow` | boolean | – | Arrowhead at the target (default true). |
| `dashed` | boolean | – | Dashed, e.g. for optional or asynchronous paths. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |

Fields of each entry in `groups`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | Short name the nodes refer to in `group`. |
| `title` | string | yes | Title of the frame. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |

Fields of `at`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `x` | number | yes | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | number | yes | Top edge in pixels (y grows downwards). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/diagrams" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"Login flow","nodes":[{"id":"start","text":"Open the app","shape":"ellipse","color":"green"},{"id":"check","text":"Signed in?","shape":"diamond"},{"id":"login","text":"Login form"},{"id":"home","text":"Home screen","color":"blue"}],"edges":[{"from":"start","to":"check"},{"from":"check","to":"home","label":"yes"},{"from":"check","to":"login","label":"no"},{"from":"login","to":"home"}]}'
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Moodboard"
  },
  "bounds": {
    "x": 0,
    "y": 1320,
    "w": 1100,
    "h": 250
  },
  "frame": "Fr9dG3hTn6Wp",
  "heading": null,
  "groups": [],
  "nodes": [
    {
      "id": "start",
      "itemId": "Sh1aB2cD3eF4",
      "x": 40,
      "y": 1422,
      "w": 176,
      "h": 92
    },
    {
      "id": "check",
      "itemId": "Sh5gH6iJ7kL8",
      "x": 306,
      "y": 1408,
      "w": 208,
      "h": 120
    },
    {
      "id": "login",
      "itemId": "Sh9mN0oP1qR2",
      "x": 604,
      "y": 1490,
      "w": 174,
      "h": 80
    },
    {
      "id": "home",
      "itemId": "Sh3sT4uV5wX6",
      "x": 868,
      "y": 1384,
      "w": 160,
      "h": 80
    }
  ],
  "connections": [
    "Ln1aaaaaaaa1",
    "Ln2bbbbbbbb2",
    "Ln3cccccccc3",
    "Ln4dddddddd4"
  ],
  "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Fr9dG3hTn6Wp"
}
```

<a id="listconnections"></a>
### View connections

`GET /boards/:boardId/connections` · success: 200

All arrows and lines on a board that are attached to items – as a list of edges: `from` and `to` are the IDs of the connected items, `fromName` and `toName` their short names, `label` the caption. Freely drawn lines without an anchor point aren't listed here but in `GET …/items?types=line`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `item` | query (?…) | string | – | Only connections attached to this item (ID). |

```bash
curl "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/connections" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "board": {
    "id": "4pXa91LmQz0c",
    "name": "Moodboard"
  },
  "connections": [
    {
      "id": "Ln2pV6xTz8Jr",
      "from": "Nt5wQ8rLp2Xc",
      "fromName": "Jump feels too sluggish",
      "to": "Nt7yB3mKd9Wq",
      "toName": "Camera stutters on landing",
      "label": "related",
      "arrow": true,
      "dashed": false,
      "route": "elbow",
      "color": "auto",
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Ln2pV6xTz8Jr"
    }
  ]
}
```

<a id="createconnections"></a>
### Connect items

`POST /boards/:boardId/connections` · success: 201

Draws arrows or lines between existing items – with a caption, dashed or without an arrowhead if you like. The lines attach and move along when someone moves the items. Everything can be connected except frames, lines and drawings. If there already is a connection in the same direction between two items, no second one is drawn; the existing one is adjusted instead. At most 120 per call.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `connections` | JSON body | list of objects | yes | The new connections. |

Fields of each entry in `connections`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `from` | string | yes | `ref` from this call or the ID of an existing item. |
| `to` | string | yes | `ref` from this call or the ID of an existing item. |
| `label` | string | – | Label on the line, e.g. “yes”, “no”, “HTTPS” (at most 60 characters). |
| `arrow` | boolean | – | Arrowhead at the target (default true). |
| `dashed` | boolean | – | Dashed, e.g. for optional or asynchronous paths. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |
| `route` | string | – | How the line is routed: elbow = right angles with bends, around other items (default); straight = straight from edge to edge. Allowed: `elbow`, `straight`. |
| `relation` | string | – | Connection type from the team's structure, by name or ID (e.g. “calls”, “reads / writes”). Without its own label, the arrow shows the type's name. An empty text removes it. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/connections" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"connections":[{"from":"Nt5wQ8rLp2Xc","to":"Nt7yB3mKd9Wq","label":"related"}]}'
```

Response:

```json
{
  "connections": [
    {
      "id": "Ln2pV6xTz8Jr",
      "from": "Nt5wQ8rLp2Xc",
      "fromName": "Jump feels too sluggish",
      "to": "Nt7yB3mKd9Wq",
      "toName": "Camera stutters on landing",
      "label": "related",
      "arrow": true,
      "dashed": false,
      "route": "elbow",
      "color": "auto",
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Ln2pV6xTz8Jr"
    }
  ]
}
```

<a id="updateconnections"></a>
### Change connections

`PATCH /boards/:boardId/connections` · success: 200

Reattaches connections to other items or changes caption, arrowhead, line style, color and routing (`route`: elbow = right-angled with bends, straight). With `bends` you route an arrow yourself: points in board coordinates it runs through (`[]` = automatic again). Automatically routed arrows keep their distance from each other; arrows to the same target run together. Per connection, only send the fields that should change. At most 100 per call.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `updates` | JSON body | list of objects | yes | Per connection, only the fields that should change. |

Fields of each entry in `updates`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | ID of the connection (from GET …/connections). |
| `if_version` | integer | – | The version you read (`version` when reading the item). If someone has changed the item since, nothing is saved and you get the new version – read again, then decide. Strongly recommended when you change other people's content. |
| `from` | string | – | New start: ID of an item. |
| `to` | string | – | New target: ID of an item. |
| `label` | string | – | Label; an empty text removes it. |
| `arrow` | boolean | – | Arrowhead at the target. |
| `dashed` | boolean | – | Dashed. |
| `color` | string | – | Color. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`, `auto`. |
| `route` | string | – | How the line is routed: elbow = right angles with bends, around other items (default); straight = straight from edge to edge. Allowed: `elbow`, `straight`. |
| `relation` | string | – | Connection type from the team's structure, by name or ID (e.g. “calls”, “reads / writes”). Without its own label, the arrow shows the type's name. An empty text removes it. |
| `bends` | list of objects | – | Your own bends in board coordinates, in order from start to target – use them to route an arrow yourself, e.g. around an item or along a certain path. A straight connection runs from bend to bend; a right-angled one (route elbow) runs through the points and only turns at right angles in between. The ends stay on their items. An empty list [] removes the bends – then it is routed automatically again. |
| `cardinality` | string | – | Turns the connection into a relationship in the ER model (crow's feet at the ends instead of an arrowhead). An empty text "" turns it back into an arrow. Allowed: `1:1`, `1:n`, `n:1`, `n:m`, ``. |
| `notation` | string | – | How cardinality is drawn: crow = crow's foot (default), chen = 1 / n / m at the ends (relationship name in a diamond), minmax = (min,max). Allowed: `crow`, `chen`, `minmax`. |

Fields of each entry in `updates[].bends`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `x` | number | yes | Left edge in pixels at 100 % zoom (x grows to the right). |
| `y` | number | yes | Top edge in pixels (y grows downwards). |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/connections" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"updates":[{"id":"Ln2pV6xTz8Jr","label":"blocks","dashed":true,"color":"red"}]}'
```

Response:

```json
{
  "updated": 1,
  "connections": [
    {
      "id": "Ln2pV6xTz8Jr",
      "from": "Nt5wQ8rLp2Xc",
      "fromName": "Jump feels too sluggish",
      "to": "Nt7yB3mKd9Wq",
      "toName": "Camera stutters on landing",
      "label": "blocks",
      "arrow": true,
      "dashed": true,
      "route": "elbow",
      "color": "red",
      "appUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Ln2pV6xTz8Jr"
    }
  ]
}
```

<a id="addcomment"></a>
### Comment on an item

`POST /boards/:boardId/items/:itemId/comments` · success: 201

Writes a comment in an item's thread. It appears right away for everyone who has the item open, and as a counter on the item; the sender is the API key's name. Read the thread with `GET …/items/:itemId`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `itemId` | path | string | yes | ID of the item (from GET …/items). |
| `text` | JSON body | string | yes | The comment (at most 2000 characters). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/items/Nt5wQ8rLp2Xc/comments" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"text":"Fixed in build 0.5 – please test again."}'
```

Response:

```json
{
  "comment": {
    "author": "Build bot (API)",
    "text": "Fixed in build 0.5 – please test again.",
    "createdAt": 1794704400000
  },
  "comments": 3
}
```

<a id="deleteitems"></a>
### Delete items (to the trash)

`DELETE /boards/:boardId/items` · success: 200

Takes items off the board and puts them in the board's trash; from there they can be restored for 30 days (`trash.id` from the response). Arrows attached to the deleted items go along. This only works with a key that an admin has allowed to delete (in the app: Settings → Integrations → API keys → “May delete”) – otherwise the API answers with 403. A deleted frame leaves its content in place. IDs that don't exist (anymore) are listed in `missing`. Instead of `?ids=` a JSON body `{"ids": ["…"]}` works too. At most 300 per call.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `ids` | query (?…) | string | yes | The IDs of the items, separated by commas. |
| `keepConnections` | query (?…) | boolean | – | `true` = arrows on the deleted items stay (with a loose end). |

```bash
curl -X DELETE "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/items?ids=Nt5wQ8rLp2Xc,Sh3kP9wLm2Qa" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "deleted": [
    "Nt5wQ8rLp2Xc",
    "Sh3kP9wLm2Qa"
  ],
  "connections": [
    "Ln2pV6xTz8Jr"
  ],
  "missing": [],
  "trash": {
    "id": "Tr6vB1nM8kQz",
    "items": 3,
    "restoreUntil": 1797296400000
  }
}
```

<a id="listtrash"></a>
### View the trash

`GET /boards/:boardId/trash` · success: 200

What was deleted on this board through the API and can still be restored – one entry per deletion, newest first. After 30 days (`restoreUntil`) an entry disappears for good.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |

```bash
curl "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/trash" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "trash": [
    {
      "id": "Tr6vB1nM8kQz",
      "deletedBy": "Build bot (API)",
      "deletedAt": 1794704400000,
      "restoreUntil": 1797296400000,
      "items": [
        {
          "id": "Nt5wQ8rLp2Xc",
          "type": "note",
          "name": "Jump feels too sluggish"
        }
      ]
    }
  ]
}
```

<a id="restoretrash"></a>
### Restore deleted items

`POST /boards/:boardId/trash/:trashId/restore` · success: 200

Puts everything from one deletion back on the board – at the same spot, with the same content, arrows included. The entry then disappears from the trash. This works with any key, even without permission to delete.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `trashId` | path | string | yes | ID of the trash entry (`trash.id` from the response when deleting, or from GET …/trash). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/trash/Tr6vB1nM8kQz/restore" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "restored": [
    "Nt5wQ8rLp2Xc",
    "Sh3kP9wLm2Qa",
    "Ln2pV6xTz8Jr"
  ],
  "skipped": []
}
```

<a id="uploadimage"></a>
### Upload an image or screenshot to a board

`POST /boards/:boardId/images` · success: 201

Uploads a file and puts it on the board as an item – everyone on the board sees it right away. Images are shown as images, videos (mp4, webm, ogg, mov) as videos, everything else as a file card. It is sent as multipart/form-data. The server sets the largest allowed file (default 200 MB). Say where it should go with `rightOf`, `leftOf`, `above`, `below` (next to an item), `frame` (into a frame) or `x`/`y`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `file` | form field | file | yes | The file itself. |
| `name` | form field | string | – | File name, if it should differ from the uploaded one. |
| `title` | form field | string | – | Title. For images and videos it appears as the caption (at most 200 characters). |
| `description` | form field | string | – | Description in the item's details (at most 4000 characters). |
| `link` | form field | string | – | Link stored on the item (http or https). |
| `rightOf` | form field | string | – | Instead of x/y: place it to the right of this item (ID). Likewise `leftOf`, `above`, `below`. The server keeps a gap and moves aside if something is already there. |
| `leftOf` | form field | string | – | Place it to the left of this item (ID). |
| `above` | form field | string | – | Place it above this item (ID). |
| `below` | form field | string | – | Place it below this item (ID). |
| `gap` | form field | number | – | Gap to the reference item (default 40). |
| `align` | form field | string | – | Alignment with the reference item (default center). Allowed: `start`, `center`, `end`. |
| `frame` | form field | string | – | Instead of x/y: place it at the next free spot in this frame (ID of the frame); the frame grows if needed. |
| `x` | form field | number | – | Position on the board. Without a position the item automatically lands next to the previous API uploads (rows of five). |
| `y` | form field | number | – | See x. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/images" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -F "file=@screenshot.png" \
  -F "title=Build 0.4 – main menu"
```

Response:

```json
{
  "item": {
    "id": "Hq2mB7dLx0Pa",
    "type": "image",
    "x": 0,
    "y": 1240,
    "width": 520,
    "height": 293
  },
  "file": {
    "id": "f7Kp2mQx9LwZ3nBv5cRtA",
    "name": "screenshot.png",
    "mime": "image/png",
    "size": 184302
  },
  "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Hq2mB7dLx0Pa"
}
```

<a id="uploadfile"></a>
### Upload any file to a board

`POST /boards/:boardId/files` · success: 201

The same as /boards/:boardId/images under a second name – for calls that aren't about images (builds, PDFs, audio).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `file` | form field | file | yes | The file itself. |
| `name` | form field | string | – | File name, if it should differ from the uploaded one. |
| `title` | form field | string | – | Title. For images and videos it appears as the caption (at most 200 characters). |
| `description` | form field | string | – | Description in the item's details (at most 4000 characters). |
| `link` | form field | string | – | Link stored on the item (http or https). |
| `rightOf` | form field | string | – | Instead of x/y: place it to the right of this item (ID). Likewise `leftOf`, `above`, `below`. The server keeps a gap and moves aside if something is already there. |
| `leftOf` | form field | string | – | Place it to the left of this item (ID). |
| `above` | form field | string | – | Place it above this item (ID). |
| `below` | form field | string | – | Place it below this item (ID). |
| `gap` | form field | number | – | Gap to the reference item (default 40). |
| `align` | form field | string | – | Alignment with the reference item (default center). Allowed: `start`, `center`, `end`. |
| `frame` | form field | string | – | Instead of x/y: place it at the next free spot in this frame (ID of the frame); the frame grows if needed. |
| `x` | form field | number | – | Position on the board. Without a position the item automatically lands next to the previous API uploads (rows of five). |
| `y` | form field | number | – | See x. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/files" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -F "file=@build-0.4.zip" \
  -F "title=Build 0.4"
```

Response:

```json
{
  "item": {
    "id": "Hq2mB7dLx0Pa",
    "type": "file",
    "x": 0,
    "y": 1240,
    "width": 300,
    "height": 76
  },
  "file": {
    "id": "f7Kp2mQx9LwZ3nBv5cRtA",
    "name": "build-0.4.zip",
    "mime": "application/zip",
    "size": 48211034
  },
  "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Hq2mB7dLx0Pa"
}
```

<a id="uploadfromurl"></a>
### Fetch an image or file from a web address

`POST /boards/:boardId/files/from-url` · success: 201

Like an upload, just without sending the file itself: the server downloads it from a public web address and puts it on the board as an item. It is sent as plain JSON – meant for programs and AI systems that can't send files. Images are shown as images, videos (mp4, webm, ogg, mov) as videos, everything else as a file card. Limits: the address must point directly to the file (not a web page), be reachable without signing in and deliver at most 50 MB; the download may take 45 seconds. The server rejects local and internal addresses (localhost, private networks) and addresses with their own port. At most 30 fetches per minute and key. If any of this goes wrong, the error message (status 400) says why.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the board (from GET /boards). |
| `url` | JSON body | string | yes | Full address of the file (http or https), e.g. https://example.com/screenshot.png. |
| `name` | JSON body | string | – | File name with extension, if it should differ from the one in the address. |
| `title` | JSON body | string | – | Title. For images and videos it appears as the caption (at most 200 characters). |
| `description` | JSON body | string | – | Description in the item's details (at most 4000 characters). |
| `link` | JSON body | string | – | Link stored on the item (http or https). |
| `rightOf` | JSON body | string | – | Instead of x/y: place it to the right of this item (ID). Likewise `leftOf`, `above`, `below`. The server keeps a gap and moves aside if something is already there. |
| `leftOf` | JSON body | string | – | Place it to the left of this item (ID). |
| `above` | JSON body | string | – | Place it above this item (ID). |
| `below` | JSON body | string | – | Place it below this item (ID). |
| `gap` | JSON body | number | – | Gap to the reference item (default 40). |
| `align` | JSON body | string | – | Alignment with the reference item (default center). Allowed: `start`, `center`, `end`. |
| `frame` | JSON body | string | – | Instead of x/y: place it at the next free spot in this frame (ID of the frame); the frame grows if needed. |
| `x` | JSON body | number | – | Position on the board. Without a position the item automatically lands next to the previous API uploads (rows of five). |
| `y` | JSON body | number | – | See x. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/4pXa91LmQz0c/files/from-url" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/screenshot.png","title":"Build 0.4 – main menu"}'
```

Response:

```json
{
  "item": {
    "id": "Hq2mB7dLx0Pa",
    "type": "image",
    "x": 0,
    "y": 1240,
    "width": 520,
    "height": 293
  },
  "file": {
    "id": "f7Kp2mQx9LwZ3nBv5cRtA",
    "name": "screenshot.png",
    "mime": "image/png",
    "size": 184302
  },
  "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Hq2mB7dLx0Pa"
}
```

<a id="downloadfile"></a>
### Download a file

`GET /files/:fileId` · success: 200

Returns an uploaded file of the team – an image from the board, say, to look at it or process it further. The response is the file itself (no JSON), with its media type in the `Content-Type` header and the file name in `Content-Disposition`. The address is ready in the `file.url` field of every image, video and file item.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `fileId` | path | string | yes | ID of the file (field `file.id` of an item or from the response of an upload). |

```bash
curl "https://incuzio.example.com/api/v1/files/f7Kp2mQx9LwZ3nBv5cRtA" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -o "screenshot.png"
```

Response: the file itself.

<a id="listtasks"></a>
### View tasks

`GET /tasks` · success: 200

The team's tasks (to-dos), sorted by their order on the task board. Without filters you get all of them. Several filters are combined (AND). Every task contains the assignee, the sprint and the board items attached to it as references.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `status` | query (?…) | string | – | `open` for everything except done, or one or more statuses separated by commas (backlog, todo, doing, review, done), e.g. `todo,doing`. |
| `sprint` | query (?…) | string | – | `active` for the running sprint, `none` for tasks without a sprint, otherwise the ID of a sprint. |
| `assignee` | query (?…) | string | – | Username of the person responsible. |
| `label` | query (?…) | string | – | Only tasks with exactly this label (case doesn't matter). |

```bash
curl "https://incuzio.example.com/api/v1/tasks?status=open&sprint=active" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "tasks": [
    {
      "id": "k3Jd9sLm2PqR",
      "title": "Jump animation",
      "description": "Three frames of run-up, two frames of landing.",
      "status": "todo",
      "statusLabel": "To do",
      "priority": "high",
      "label": "Art",
      "dueDate": "2026-11-30",
      "assignee": {
        "username": "mia",
        "displayName": "Mia"
      },
      "sprint": {
        "id": "Xy7Qw2ErTz8U",
        "name": "Sprint 3"
      },
      "references": [
        {
          "boardId": "4pXa91LmQz0c",
          "itemId": "Hq2mB7dLx0Pa",
          "title": "Forest mood",
          "type": "image",
          "board": "Moodboard",
          "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Hq2mB7dLx0Pa"
        }
      ],
      "effort": 3,
      "startedAt": null,
      "doneAt": null,
      "createdAt": 1794700800000,
      "updatedAt": 1794704400000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
    }
  ]
}
```

<a id="exporttasks"></a>
### Export tasks as a file (PDF, CSV, TXT, JSON)

`GET /tasks/export` · success: 200

Outputs the team's tasks as a file – for passing on, filing or further processing. At the top there is an overview: how many tasks are open and done, how many are assigned to nobody, what is overdue, the effort in points and (unless the team has turned off per-person statistics) the numbers per person. Below that the tasks follow in groups, with status, assignee, priority, label, sprint, board, due date, effort, created/started/done on and who completed them. `format` sets the kind: `pdf` is an overview in landscape for viewing and printing, `csv` a table for Excel (one row per task, semicolon as separator), `txt` plain text, `json` everything for further processing (times as ISO text there). Without filters you get all tasks; several filters are combined. The response is the file itself (no JSON wrapper), with the media type in `Content-Type`, the file name in `Content-Disposition` and the number of tasks in the `X-Export-Tasks` header. At most 20 exports per minute and key.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `format` | query (?…) | string | yes | Kind of file. Allowed: `pdf`, `csv`, `txt`, `json`. |
| `status` | query (?…) | string | – | `all` (default), `open` for everything except done, `done` only what is done. Allowed: `all`, `open`, `done`. |
| `assignee` | query (?…) | string | – | Username of the person responsible – or `none` for tasks assigned to nobody. |
| `sprint` | query (?…) | string | – | `active` for the running sprint, `none` for tasks without a sprint, otherwise the ID of a sprint. |
| `group` | query (?…) | string | – | What the tasks are grouped by (default `status`). Allowed: `status`, `person`, `sprint`. |
| `details` | query (?…) | boolean | – | `false` leaves out the descriptions in `pdf` and `txt`. |
| `tz` | query (?…) | number | – | Time zone offset in minutes from UTC, as JavaScript's `getTimezoneOffset()` returns it (Germany in winter: -60, in summer: -120). Determines dates and “overdue”. Without it, German time (Europe/Berlin) applies. |

```bash
curl "https://incuzio.example.com/api/v1/tasks/export?format=pdf&status=open&group=person" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -o "tasks.pdf"
```

Response: the file itself.

<a id="createtask"></a>
### Create a task

`POST /tasks` · success: 201

Creates a task. It appears for everyone in the team right away and – if set up – as a message in Discord. The activity log lists it under the API key's name.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `title` | JSON body | string | yes | Title of the task (at most 200 characters). |
| `description` | JSON body | string | – | Description (at most 5000 characters). |
| `status` | JSON body | string | – | Column on the task board. backlog is the default when creating. Allowed: `backlog`, `todo`, `doing`, `review`, `done`. |
| `priority` | JSON body | string | – | Priority. medium is the default when creating. Allowed: `low`, `medium`, `high`. |
| `label` | JSON body | string | – | Short tag, e.g. Art, Code, Sound (at most 30 characters). |
| `assignee` | JSON body | string | – | Username of the person responsible (with or without @). An empty or unknown name means: nobody assigned. |
| `dueDate` | JSON body | string | – | Due date as YYYY-MM-DD. An empty or invalid value removes the due date. |
| `effort` | JSON body | integer | – | Effort in points: 1, 2, 3, 5 or 8. 0 or null removes it. |
| `sprint` | JSON body | string | – | `active` for the running sprint or the ID of a sprint. Any other value (e.g. `none`) means: no sprint. |
| `items` | JSON body | list of objects | – | Board items attached to the task as references (e.g. the note or the diagram it is about). In the app the item then shows a task icon. |

Fields of each entry in `items`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `boardId` | string | – | ID of the board the item is on. |
| `itemId` | string | yes | ID of the item. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/tasks" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"Jump animation","status":"todo","priority":"high","label":"Art","assignee":"mia","dueDate":"2026-11-30","sprint":"active","items":[{"boardId":"4pXa91LmQz0c","itemId":"Nt5wQ8rLp2Xc"}]}'
```

Response:

```json
{
  "task": {
    "id": "k3Jd9sLm2PqR",
    "title": "Jump animation",
    "description": "Three frames of run-up, two frames of landing.",
    "status": "todo",
    "statusLabel": "To do",
    "priority": "high",
    "label": "Art",
    "dueDate": "2026-11-30",
    "assignee": {
      "username": "mia",
      "displayName": "Mia"
    },
    "sprint": {
      "id": "Xy7Qw2ErTz8U",
      "name": "Sprint 3"
    },
    "references": [],
    "effort": 3,
    "startedAt": null,
    "doneAt": null,
    "createdAt": 1794700800000,
    "updatedAt": 1794704400000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
  }
}
```

<a id="updatetask"></a>
### Change a task

`PATCH /tasks/:taskId` · success: 200

Changes a task. Only send the fields that should change – everything else stays as it is. Typical: `{"status":"done"}` to complete it. If the status changes, the task moves to the end of the new column. With `linkItems` and `unlinkItems` you attach board items or detach them; `references` in the response shows the result.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `taskId` | path | string | yes | ID of the task (from GET /tasks). |
| `title` | JSON body | string | – | Title of the task (at most 200 characters). |
| `description` | JSON body | string | – | Description (at most 5000 characters). |
| `status` | JSON body | string | – | Column on the task board. backlog is the default when creating. Allowed: `backlog`, `todo`, `doing`, `review`, `done`. |
| `priority` | JSON body | string | – | Priority. medium is the default when creating. Allowed: `low`, `medium`, `high`. |
| `label` | JSON body | string | – | Short tag, e.g. Art, Code, Sound (at most 30 characters). |
| `assignee` | JSON body | string | – | Username of the person responsible (with or without @). An empty or unknown name means: nobody assigned. |
| `dueDate` | JSON body | string | – | Due date as YYYY-MM-DD. An empty or invalid value removes the due date. |
| `effort` | JSON body | integer | – | Effort in points: 1, 2, 3, 5 or 8. 0 or null removes it. |
| `sprint` | JSON body | string | – | `active` for the running sprint or the ID of a sprint. Any other value (e.g. `none`) means: no sprint. |
| `linkItems` | JSON body | list of objects | – | Board items that are attached to the task in addition. |
| `unlinkItems` | JSON body | list of objects | – | Board items whose link is removed (boardId may be left out). The item itself stays. |

Fields of each entry in `linkItems`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `boardId` | string | – | ID of the board the item is on. |
| `itemId` | string | yes | ID of the item. |

Fields of each entry in `unlinkItems`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `boardId` | string | – | ID of the board the item is on. |
| `itemId` | string | yes | ID of the item. |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/tasks/k3Jd9sLm2PqR" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"done"}'
```

Response:

```json
{
  "task": {
    "id": "k3Jd9sLm2PqR",
    "title": "Jump animation",
    "description": "Three frames of run-up, two frames of landing.",
    "status": "done",
    "statusLabel": "Done",
    "priority": "high",
    "label": "Art",
    "dueDate": "2026-11-30",
    "assignee": {
      "username": "mia",
      "displayName": "Mia"
    },
    "sprint": {
      "id": "Xy7Qw2ErTz8U",
      "name": "Sprint 3"
    },
    "references": [
      {
        "boardId": "4pXa91LmQz0c",
        "itemId": "Hq2mB7dLx0Pa",
        "title": "Forest mood",
        "type": "image",
        "board": "Moodboard",
        "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/4pXa91LmQz0c?item=Hq2mB7dLx0Pa"
      }
    ],
    "effort": 3,
    "startedAt": null,
    "doneAt": null,
    "createdAt": 1794700800000,
    "updatedAt": 1794704400000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
  }
}
```

<a id="getstructure"></a>
### The team's structure: item types, connection types, statuses

`GET /structure` · success: 200

The team's shared vocabulary: which item types exist (e.g. Module, Interface, Decision) with their fields, which connection types (e.g. “calls”) and which statuses. When creating and changing items you give the type as `role`, fields as `props` ({ "field name": "value" }) and the status as `state`, for connections the type as `relation` – each by name or ID. Unknown types, wrong choice values and missing required fields are rejected. `inUse` counts how often a type already occurs in the team. Choice fields list the values that are stored in `options`; the templates store them as German identifiers (e.g. `entschieden`). `labels` maps such a value to its text in the language of the request (`X-Lang`) wherever the two differ – show that text to people. `props` of items always carry the stored value; when writing, the value and its text (in English, German or Turkish) are both accepted. `reviewAfterDays`: after this many days a verification note counts as outdated, such items carry `verificationOutdated` (0 = never). The structure can only be changed in the app (Settings → Structure, admins).

```bash
curl "https://incuzio.example.com/api/v1/structure" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "preset": "software",
  "kinds": [
    {
      "id": "module",
      "name": "Module",
      "description": "A building block inside an app.",
      "fields": [
        {
          "name": "Purpose",
          "type": "longtext"
        },
        {
          "name": "Code path",
          "type": "code"
        },
        {
          "name": "Owner",
          "type": "person"
        }
      ],
      "inUse": 12
    },
    {
      "id": "decision",
      "name": "Decision",
      "description": "What was decided and why – otherwise the “why” is the first thing to get lost.",
      "fields": [
        {
          "name": "State",
          "type": "select",
          "options": [
            "offen",
            "entschieden",
            "verworfen"
          ],
          "labels": {
            "offen": "open",
            "entschieden": "decided",
            "verworfen": "rejected"
          },
          "required": true
        },
        {
          "name": "Reason",
          "type": "longtext"
        },
        {
          "name": "Date",
          "type": "date"
        }
      ],
      "inUse": 4
    }
  ],
  "relations": [
    {
      "id": "calls",
      "name": "calls",
      "description": "A uses B, e.g. through an interface",
      "inUse": 7
    }
  ],
  "statuses": [
    {
      "id": "planned",
      "name": "planned",
      "inUse": 3
    },
    {
      "id": "done",
      "name": "done",
      "inUse": 9
    }
  ],
  "reviewAfterDays": 90,
  "version": 2
}
```

<a id="listcode"></a>
### List or search files in the connected GitHub repos

`GET /code/files` · success: 200

Paths and sizes of the files in the repos the team connected through the GitHub App – no content. `dir` limits to a folder, `search` to paths containing this text. `.env`, keys and credentials are never included. Only works if GitHub is connected and the team hasn't turned off reading by AIs (otherwise 400).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `dir` | query (?…) | string | – | Only files below this folder. |
| `search` | query (?…) | string | – | Only paths that contain this. |
| `repo` | query (?…) | string | – | Repo: short name (see GET /code/repos) or owner/name. Without it: all repos (list, search, overview) or the repo that has the path. Paths can name the repo too: `api:server/auth.ts`. |
| `ref` | query (?…) | string | – | Branch (default: main branch). |
| `limit` | query (?…) | integer | – | At most this many paths (default 200, maximum 500). |

```bash
curl "https://incuzio.example.com/api/v1/code/files?dir=server&search=auth" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "repo": "studio/game",
  "ref": "main",
  "total": 2,
  "files": [
    {
      "path": "server/auth.ts",
      "size": 4210
    },
    {
      "path": "server/auth.test.ts",
      "size": 1880
    }
  ]
}
```

<a id="getcodemap"></a>
### Code map: building blocks, dependencies, functions – automatically from the code

`GET /code/map` · success: 200

The map of the connected repos, generated by Incuzio from the code and updated on every push. Without `path`: what it is about, the areas (packages), the suggested building blocks (folders) with their description, who uses whom, tables, external packages and the comparison with the boards (building blocks without an item, references that point nowhere). With `path` = folder: its files by role. With `path` = file: functions, methods, interfaces, what it uses, who uses it and which item on the board it belongs to. Descriptions come verbatim from the code (comments, README, package description). The `text` field contains the same in readable form. Without `branch` the map shows the main branch, with `branch` the state of that branch (it is read in the first time you look; that can take a few seconds). With several repos and neither `repo`, `path` nor `search`: an overview of all repos – what each contains and how they connect (packages, tables, same addresses). Only works if GitHub is connected and the team hasn't turned off reading by AIs.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `path` | query (?…) | string | – | Folder or file. Without it: the overview. |
| `search` | query (?…) | string | – | Searches for a function, a type, an interface, a table or a file and names file and line. |
| `repo` | query (?…) | string | – | Repo: short name (see GET /code/repos) or owner/name. Without it: all repos (list, search, overview) or the repo that has the path. Paths can name the repo too: `api:server/auth.ts`. |
| `branch` | query (?…) | string | – | Branch whose state the map should show. Without it: the main branch. |

```bash
curl "https://incuzio.example.com/api/v1/code/map?path=server/auth.ts" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "text": "# server/auth.ts\n118 lines · module server · … · as of 2026-11-26 05:10 UTC\nBelongs on the board to: Module “Sign-in” …",
  "path": "server/auth.ts",
  "lang": "ts",
  "lines": 118,
  "module": "server",
  "url": "https://github.com/studio/game/blob/main/server/auth.ts",
  "symbols": [
    {
      "name": "hashPassword",
      "kind": "function",
      "line": 18,
      "exported": true
    }
  ],
  "routes": [],
  "tables": [],
  "imports": [
    "server/db.ts"
  ],
  "importedBy": [
    "server/routes.ts"
  ],
  "packages": [
    "express"
  ],
  "elements": [
    {
      "path": "server/auth.ts",
      "itemId": "aB3xY9kLmN",
      "name": "Sign-in",
      "kind": "Module",
      "boardId": "bQ7wE2rT5y",
      "boardName": "Architecture",
      "verified": true,
      "exists": true
    }
  ],
  "heat": 2
}
```

<a id="readcode"></a>
### Read a file from the connected GitHub repos

`GET /code/file` · success: 200

Content of a file, at most 400 lines per call (continue with `from`). The server fetches it from GitHub when needed and keeps it for five minutes. Secrets (`.env`, keys) are never returned.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `path` | query (?…) | string | yes | Path relative to the repo; with several repos it may name the repo, e.g. `api:server/auth.ts`. |
| `from` | query (?…) | integer | – | First line (default 1). |
| `to` | query (?…) | integer | – | Last line. |
| `repo` | query (?…) | string | – | Repo: short name (see GET /code/repos) or owner/name. Without it: all repos (list, search, overview) or the repo that has the path. Paths can name the repo too: `api:server/auth.ts`. |
| `ref` | query (?…) | string | – | Branch (default: main branch). |

```bash
curl "https://incuzio.example.com/api/v1/code/file?path=server/auth.ts&from=1&to=60" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "path": "server/auth.ts",
  "ref": "main",
  "from": 1,
  "to": 60,
  "lines": 118,
  "url": "https://github.com/studio/game/blob/main/server/auth.ts",
  "text": "import crypto from 'node:crypto';\n…"
}
```

<a id="listrepos"></a>
### The connected repos: short name, role, purpose and how they connect

`GET /code/repos` · success: 200

The GitHub repos of the project: short name (alias) for paths like `api:server/auth.ts`, role, what each one is for, main branch, size, state of the code map and how the repos connect (shared packages, same tables, same addresses). With `branches=1` also the open branches and pull requests per repo with their task. Code paths without a repo refer to the main repo (`primary`). `text` contains the same in readable form; `hidden` counts repos that aren't shared with AIs.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `branches` | query (?…) | boolean | – | Also list open branches and pull requests (task, PR state, tests). |
| `task` | query (?…) | integer | – | Only branches of this task number, e.g. 12 for #12. |

```bash
curl "https://incuzio.example.com/api/v1/code/repos?branches=1" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "text": "2 repos in this project (main repo: web). Name a repo in paths as \"alias:path\", e.g. api:server.\n- web = studio/web · frontend · main branch main · 412 files · …",
  "primary": "web",
  "repos": [
    {
      "alias": "web",
      "repo": "studio/web",
      "role": "frontend",
      "about": "The browser app",
      "defaultBranch": "main",
      "private": true,
      "files": 412,
      "map": {
        "status": "ready",
        "at": 1795660000000,
        "stale": false
      }
    },
    {
      "alias": "api",
      "repo": "studio/api",
      "role": "backend",
      "about": "REST API",
      "defaultBranch": "main",
      "private": true,
      "files": 230,
      "map": {
        "status": "ready",
        "at": 1795660000000,
        "stale": false
      }
    }
  ],
  "links": [
    {
      "from": 1296269,
      "to": 1296270,
      "kind": "address",
      "count": 1,
      "names": [
        "POST /auth/login"
      ]
    }
  ],
  "hidden": 0
}
```

<a id="updaterepo"></a>
### Describe a repo (role and purpose)

`PATCH /code/repos/:repo` · success: 200

Sets the role and one sentence about what a connected repo is for – shown in `GET /code/repos`, the briefing and the app. Only send the fields that should change; `""` removes a value. Short name, main repo, selection and AI access are set by admins in the app.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `repo` | path | string | yes | Short name or owner/name (URL-encoded, e.g. `studio%2Fapi`). |
| `role` | JSON body | string | – | Role of the repo; `""` removes it. Allowed: `frontend`, `backend`, `fullstack`, `mobile`, `infra`, `library`, `data`, `docs`, `other`, ``. |
| `about` | JSON body | string | – | One sentence (at most 200 characters); `""` removes it. |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/code/repos/api" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"role":"backend","about":"REST API"}'
```

Response:

```json
{
  "repo": "studio/api",
  "alias": "api",
  "role": "backend",
  "about": "REST API"
}
```

<a id="getstats"></a>
### Statistics: what was done when, by whom and with how much effort

`GET /stats` · success: 200

The same numbers as in the app under Tasks → Statistics: tasks done per week and month (by person), open/done over time, cycle time, overdue tasks, sprints (planned/done, burndown, review as text), people, share of humans and AI, features (goal/feature with linked tasks: effort, done date), the month with the most finished features and the most effort, activity by weekday and hour (UTC). All filters are optional. If the team has turned off per-person statistics (`perPerson: false`), `byPerson`, `people` and all names stay empty, and the `assignee` filter is rejected with 400.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `from` | query (?…) | string | – | From this day (YYYY-MM-DD). |
| `to` | query (?…) | string | – | Up to this day (YYYY-MM-DD). |
| `assignee` | query (?…) | string | – | Only tasks of this person (username). |
| `sprint` | query (?…) | string | – | Only this sprint (ID or `active`). |
| `label` | query (?…) | string | – | Only tasks with this label. |
| `boardId` | query (?…) | string | – | Only tasks and activity of this board. |

```bash
curl "https://incuzio.example.com/api/v1/stats?from=2026-10-01&to=2026-10-31" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "perPerson": true,
  "range": {
    "from": "2026-10-01",
    "to": "2026-10-31"
  },
  "totals": {
    "created": 31,
    "done": 24,
    "open": 18,
    "overdue": 2,
    "effortDone": 61,
    "avgCycleDays": 3.4,
    "medianCycleDays": 2.1
  },
  "doneByMonth": [
    {
      "period": "2026-10",
      "total": 24,
      "effort": 61,
      "byPerson": {
        "Mia": 14,
        "Ben": 10
      }
    }
  ],
  "people": [
    {
      "userId": "u7Hk2LmQ9xTe",
      "name": "Mia",
      "done": 14,
      "effort": 38,
      "open": 7
    }
  ],
  "humansVsAi": {
    "tasksDone": {
      "human": 21,
      "ai": 3
    },
    "tasksCreated": {
      "human": 19,
      "ai": 12
    },
    "boardChanges": {
      "human": 140,
      "ai": 22
    }
  },
  "sprints": [
    {
      "id": "Xy7Qw2ErTz8U",
      "name": "Sprint 3",
      "status": "done",
      "startDate": "2026-10-05",
      "endDate": "2026-10-18",
      "planned": 12,
      "done": 11,
      "effortPlanned": 30,
      "effortDone": 27
    }
  ],
  "sprintReview": {
    "sprintId": "Xy7Qw2ErTz8U",
    "name": "Sprint 3",
    "goal": "First playable level",
    "status": "done",
    "done": 11,
    "total": 12,
    "goalReached": false,
    "left": [
      "Jump animation"
    ],
    "byPerson": [
      {
        "name": "Mia",
        "done": 7
      },
      {
        "name": "Ben",
        "done": 4
      }
    ],
    "text": "Sprint “Sprint 3” (goal: First playable level): 11 of 12 tasks done. Left over: “Jump animation”. Done by: Mia 7, Ben 4."
  },
  "features": [
    {
      "id": "g7Hk2LmQ9xTe",
      "boardId": "Bq3Lm9xTz2Kd",
      "name": "Login with an account",
      "state": "done",
      "tasks": 5,
      "done": 5,
      "effort": 13,
      "startedAt": "2026-10-02",
      "doneAt": "2026-10-20",
      "days": 18.2
    }
  ],
  "bestMonths": {
    "features": {
      "month": "2026-10",
      "count": 3
    },
    "effort": {
      "month": "2026-10",
      "effort": 61
    }
  },
  "…": "plus doneByWeek, flow, slowest, overdue, burndown, featuresByMonth, heatmap (7 weekdays × 24 hours), activeBoards"
}
```

<a id="getbriefing"></a>
### Project briefing: the overview of the whole project

`GET /briefing` · success: 200

Everything important in one call – the best first step for an AI joining the project: project description, current goal (running sprint, next milestone, goals in progress), the building blocks (items per type from the structure), open and made decisions, terms, rules and hints, all boards with their frames and their summary (description of the frame) and the latest changes. Every entry names its verification state (`check`: verified, unverified (AI), changed since verification, verification outdated). Choice values of the templates in an entry (e.g. the importance of a hint) appear as English text; reading the item itself returns the stored value. With `format=text` you get the same as compact Markdown, the way AIs get it over MCP.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | query (?…) | string | – | Only summarize this board. |
| `format` | query (?…) | string | – | `text` for Markdown instead of JSON. |

```bash
curl "https://incuzio.example.com/api/v1/briefing" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "team": "Game studio",
  "description": "A 2D platformer for mobile devices. Server in Node, client in Godot.",
  "generatedAt": "2026-11-26T03:00:00.000Z",
  "counts": {
    "boards": 3,
    "items": 412,
    "structured": 37,
    "unverifiedAi": 4
  },
  "trust": {
    "verified": 21,
    "unverifiedAi": 3,
    "changedSinceVerification": 2,
    "verificationOutdated": 1,
    "noVerification": 10,
    "reviewAfterDays": 90
  },
  "now": {
    "sprints": [
      {
        "name": "Sprint 3",
        "goal": "First playable level",
        "endDate": "2027-02-14",
        "tasks": 9,
        "done": 4
      }
    ],
    "nextMilestone": {
      "title": "Game release",
      "date": "2027-03-15",
      "inDays": 109,
      "openTasksDue": 5
    },
    "openTasks": {
      "todo": 6,
      "doing": 2
    },
    "goals": [
      {
        "id": "g7Hk2LmQ9xTe",
        "board": "Bq3Lm9xTz2Kd",
        "name": "Login with an account",
        "state": "in progress",
        "check": "verified"
      }
    ]
  },
  "build": [
    {
      "kind": "Module",
      "total": 5,
      "items": [
        {
          "id": "m2Kd9sLq3PxR",
          "board": "Bq3Lm9xTz2Kd",
          "name": "Sign-in",
          "about": "Accounts, sessions, passwords",
          "state": "done",
          "check": "verified"
        }
      ]
    }
  ],
  "decisions": {
    "open": [
      {
        "id": "d4Lm8qTz2KdE",
        "board": "Bq3Lm9xTz2Kd",
        "name": "Save games in the cloud?",
        "check": "unverified (AI)"
      }
    ],
    "decided": [
      {
        "id": "d9Qw2ErTz8Ux",
        "board": "Bq3Lm9xTz2Kd",
        "name": "SQLite instead of Postgres"
      }
    ]
  },
  "terms": [
    {
      "id": "t3Jd9sLm2PqR",
      "board": "Bq3Lm9xTz2Kd",
      "name": "Quest",
      "about": "A task for the players with a reward"
    }
  ],
  "hints": [
    {
      "id": "h8Kd2LmQ9xTz",
      "board": "Bq3Lm9xTz2Kd",
      "name": "Never prune Docker volumes",
      "props": {
        "Importance": "Critical"
      }
    }
  ],
  "boards": [
    {
      "id": "Bq3Lm9xTz2Kd",
      "name": "Project map",
      "items": 230,
      "frameCount": 6,
      "frames": [
        {
          "id": "f2Kd9sLq3PxR",
          "title": "Login flow",
          "items": 14,
          "summary": "How you sign in: form, check, session"
        }
      ]
    }
  ],
  "framesWithoutSummary": 3,
  "recent": [
    {
      "at": "2026-11-26 02:14",
      "text": "Claude (Mia) added 1 note on the board “Project map”"
    }
  ]
}
```

<a id="searchitems"></a>
### Search all boards

`GET /search` · success: 200

Searches all of the team's boards by text (in text, title, name, description, link and fields), by type from the structure and by status. Per match: board, ID, type, status, frame, a text passage with the search term and the verification state. Give at least one of `text`, `roles` or `state`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `text` | query (?…) | string | – | Search term (case doesn't matter). |
| `roles` | query (?…) | string | – | Types from the structure, separated by commas (name or ID), e.g. `Interface,Module`. |
| `state` | query (?…) | string | – | Status from the structure, e.g. `in progress`. |
| `boardId` | query (?…) | string | – | Only on this board. |
| `limit` | query (?…) | integer | – | At most this many matches (default 30, maximum 100). |

```bash
curl "https://incuzio.example.com/api/v1/search?text=login&roles=Module" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "total": 1,
  "items": [
    {
      "board": {
        "id": "Bq3Lm9xTz2Kd",
        "name": "Project map"
      },
      "id": "m2Kd9sLq3PxR",
      "type": "shape",
      "name": "Sign-in",
      "role": "Module",
      "state": "done",
      "frame": {
        "id": "f2Kd9sLq3PxR",
        "title": "Login flow"
      },
      "snippet": "Sign-in · Accounts, sessions, passwords · login via /auth/login…",
      "check": "verified"
    }
  ]
}
```

<a id="getknowledgegraph"></a>
### Knowledge graph: items of all boards and how they are connected

`GET /graph` · success: 200

The building blocks of all boards as nodes (items with a type from the structure, tables and everything an arrow is attached to; with `scope=all` also notes, texts and links) and their arrows as connections with the connection type. Node IDs are `boardId:itemId`. Arrows only exist within one board; items with the same name and type on different boards are linked as `derived: "same_name"` (nobody drew that line; switch off with `sameName=false`). Three forms: without `focus` the overview (islands, hubs, items without a connection); with `focus` everything up to `depth` steps around one item (`hop` per node); with `focus` and `to` the shortest path between two items (`path`, at most 8 steps). With `focus`, `filter` repeats the filter and counts the “same name” links of focus and target without it – together with `degree` it tells whether an empty result means “no connection” or only that `roles` or `sameName=false` hide it. Every node carries `url` (the item in the app), the answer `graphUrl` (the graph page). With `format=text` you get the same as compact Markdown, the way AIs get it over MCP. At most 30 calls per minute per key; large answers are gzip-compressed if you send `Accept-Encoding: gzip`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `focus` | query (?…) | string | – | An item: `boardId:itemId`, its item ID or its exact name. Without `to`: its neighborhood. |
| `to` | query (?…) | string | – | With `focus`: a second item (same forms) – returns the shortest path between the two. |
| `depth` | query (?…) | integer | – | With `focus`: how many steps away (1–3, default 1). |
| `directed` | query (?…) | boolean | – | With `to`: only follow arrows in their direction (`true`; arrows without arrowhead count both ways). |
| `roles` | query (?…) | string | – | Only items of these types from the structure, separated by commas (name or ID); `focus` and `to` always stay. |
| `scope` | query (?…) | string | – | `core` (default): building blocks. `all`: also notes, texts and links without type or connection. Allowed: `core`, `all`. |
| `sameName` | query (?…) | boolean | – | `false`: no derived “same name” connections between boards. |
| `boardId` | query (?…) | string | – | Only this board. |
| `limit` | query (?…) | integer | – | At most this many items (default 200, maximum 2000); the most connected come first. |
| `format` | query (?…) | string | – | `text` for Markdown instead of JSON. |

```bash
curl "https://incuzio.example.com/api/v1/graph?focus=Sign-in&depth=2" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "generatedAt": "2026-12-08T09:30:00.000Z",
  "team": "Game studio",
  "scope": "core",
  "focus": {
    "id": "Bq3Lm9xTz2Kd:m2Kd9sLq3PxR",
    "depth": 2
  },
  "path": null,
  "filter": {
    "roles": [],
    "sameName": true,
    "board": null,
    "sameNameLinks": {
      "Bq3Lm9xTz2Kd:m2Kd9sLq3PxR": 0
    }
  },
  "boards": [
    {
      "id": "Bq3Lm9xTz2Kd",
      "name": "Project map",
      "color": "blue",
      "nodes": 2
    }
  ],
  "kinds": [
    {
      "id": "module",
      "name": "Module",
      "icon": "module",
      "color": "teal",
      "count": 1
    }
  ],
  "relations": [
    {
      "id": "calls",
      "name": "calls",
      "dashed": false,
      "count": 1
    }
  ],
  "statuses": [
    {
      "id": "done",
      "name": "done",
      "color": "green",
      "count": 1
    }
  ],
  "nodes": [
    {
      "id": "Bq3Lm9xTz2Kd:m2Kd9sLq3PxR",
      "board": "Bq3Lm9xTz2Kd",
      "item": "m2Kd9sLq3PxR",
      "type": "shape",
      "name": "Sign-in",
      "kind": "module",
      "state": "done",
      "about": "Accounts, sessions, passwords",
      "group": "Login flow",
      "code": [
        "server/auth.ts"
      ],
      "check": "verified",
      "degree": 1,
      "core": true,
      "hop": 0,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Bq3Lm9xTz2Kd?item=m2Kd9sLq3PxR"
    },
    {
      "id": "Bq3Lm9xTz2Kd:a7Kd2LmQ9xTz",
      "board": "Bq3Lm9xTz2Kd",
      "item": "a7Kd2LmQ9xTz",
      "type": "shape",
      "name": "Login page",
      "degree": 1,
      "core": true,
      "hop": 1,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Bq3Lm9xTz2Kd?item=a7Kd2LmQ9xTz"
    }
  ],
  "edges": [
    {
      "id": "Bq3Lm9xTz2Kd:l4Pd8sLq2PxR",
      "from": "Bq3Lm9xTz2Kd:a7Kd2LmQ9xTz",
      "to": "Bq3Lm9xTz2Kd:m2Kd9sLq3PxR",
      "rel": "calls",
      "arrow": true,
      "dashed": false
    }
  ],
  "hubs": [
    "Bq3Lm9xTz2Kd:m2Kd9sLq3PxR",
    "Bq3Lm9xTz2Kd:a7Kd2LmQ9xTz"
  ],
  "counts": {
    "nodes": 2,
    "edges": 1,
    "derived": 0,
    "isolated": 0,
    "islands": 1,
    "largestIsland": 2,
    "totalNodes": 2,
    "truncated": false,
    "danglingLines": 0
  },
  "graphUrl": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/graph?node=Bq3Lm9xTz2Kd%3Am2Kd9sLq3PxR"
}
```

<a id="lookupfiles"></a>
### File → building block: what does a file from the code belong to?

`GET /lookup` · success: 200

Looks up files through the structure's code references (e.g. “Code path” on modules): building block with type, status and verification state, its frame, connections, rules and decisions about it, open tasks and whether someone is working there right now. A folder returns all building blocks inside it. Meant for AIs before they change files.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `path` | query (?…) | string | yes | One to ten paths relative to their repo, separated by commas; with several repos as `api:server/auth.ts` – or absolute paths from your working copy. |
| `repo` | query (?…) | string | – | Repo for paths without one: short name (see GET /code/repos) or owner/name. |

```bash
curl "https://incuzio.example.com/api/v1/lookup?path=server/auth.ts" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "files": [
    {
      "path": "server/auth.ts",
      "matches": [
        {
          "id": "m2Kd9sLq3PxR",
          "board": "Bq3Lm9xTz2Kd",
          "name": "Sign-in",
          "kind": "Module",
          "state": "done",
          "check": "verified",
          "field": "Code path",
          "ref": "server/auth.ts",
          "exact": true,
          "frame": {
            "id": "f2Kd9sLq3PxR",
            "title": "Login flow"
          },
          "connections": [
            {
              "direction": "in",
              "relation": "calls",
              "other": {
                "id": "a1Kd9sLq3PxR",
                "name": "POST /auth/login",
                "role": "Interface"
              }
            }
          ],
          "rules": [
            "Hint “Never log passwords” [h8Kd2LmQ9xTz]"
          ],
          "openTasks": [
            {
              "title": "Build the login page",
              "status": "doing"
            }
          ],
          "working": []
        }
      ]
    }
  ]
}
```

<a id="getprojectmap"></a>
### Project map for the repo (PROJECT_MAP.md)

`GET /project-map` · success: 200

The briefing plus a table “file → building block” from all code references, as Markdown. For the PROJECT_MAP.md file in the repo – only ever generated, never edited by hand.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `repo` | query (?…) | string | – | Only references into this repo – the PROJECT_MAP.md for that repo. Without it: all references, with a Repo column if there are several repos. |

```bash
curl "https://incuzio.example.com/api/v1/project-map" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
"<!-- Generated by Incuzio … -->\n\n# Project map: Game studio\n…\n\n## File → building block (12)\n\n| Path | Building block | Kind | Board | Verification |\n…"
```

<a id="listmarks"></a>
### Who is working on what right now (marks)

`GET /marks` · success: 200

The “I'm working here right now” marks: who (human or AI) is working on which board, item or task, with a short sentence and expiry time. Expired ones aren't included. `text` sums it all up in one sentence. Check before bigger rebuilds and coordinate.

```bash
curl "https://incuzio.example.com/api/v1/marks" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "marks": [
    {
      "id": "Mk3Lm9xTz2Kd",
      "boardId": "Bq3Lm9xTz2Kd",
      "itemId": "f2Kd9sLq3PxR",
      "taskId": null,
      "actor": "Claude (Mia)",
      "userId": "u7Hk2LmQ9xTe",
      "ai": true,
      "note": "reworking the login flow",
      "createdAt": 1795660000000,
      "expiresAt": 1795667200000,
      "text": "Claude (Mia) – board “Project map” · frame “Login flow” [f2Kd9sLq3PxR]: reworking the login flow (until 14:30 UTC)"
    }
  ]
}
```

<a id="createmark"></a>
### Mark what you are working on

`POST /marks` · success: 201

Sets a visible “I'm working here right now” mark on a board (`boardId`), an item on it (`itemId`) or a task (`taskId`). It disappears on its own after `minutes` (default 120, 10 to 480). Sending it again extends your own mark on the same target. End it with POST /marks/end.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | JSON body | string | – | Board (required, except for a task). |
| `itemId` | JSON body | string | – | Item or frame on the board. |
| `taskId` | JSON body | string | – | Task. |
| `note` | JSON body | string | yes | What is being worked on (at most 200 characters). |
| `minutes` | JSON body | integer | – | Validity in minutes (10 to 480, default 120). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/marks" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"boardId":"Bq3Lm9xTz2Kd","itemId":"f2Kd9sLq3PxR","note":"reworking the login flow","minutes":90}'
```

Response:

```json
{
  "mark": {
    "id": "Mk3Lm9xTz2Kd",
    "boardId": "Bq3Lm9xTz2Kd",
    "itemId": "f2Kd9sLq3PxR",
    "taskId": null,
    "actor": "Build bot (API)",
    "userId": null,
    "ai": true,
    "note": "reworking the login flow",
    "createdAt": 1795660000000,
    "expiresAt": 1795665400000
  }
}
```

<a id="endmarks"></a>
### End your own mark

`POST /marks/end` · success: 200

Ends your own mark with `id` – or, without it, all of your own.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `id` | JSON body | string | – | ID of the mark; without it, all of your own. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/marks/end" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Response:

```json
{
  "ended": 1
}
```

<a id="gettimeline"></a>
### Timeline: events, due dates, sprints

`GET /timeline` · success: 200

Everything with a date at a glance, as in the app under Tasks → Timeline/Calendar: events (milestones and appointments with a period), tasks with a due date (overdue ones marked) and sprints. For every milestone it says how many tasks are due by then and still open. Limit to a period with `from`/`to`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `from` | query (?…) | string | – | Only from this day (YYYY-MM-DD). |
| `to` | query (?…) | string | – | Only up to this day (YYYY-MM-DD). |

```bash
curl "https://incuzio.example.com/api/v1/timeline?from=2027-01-01&to=2027-06-30" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "range": {
    "from": "2027-01-01",
    "to": "2027-06-30"
  },
  "events": [
    {
      "id": "Ev4mL8qTz2Kd",
      "title": "Game release",
      "kind": "milestone",
      "date": "2027-03-15",
      "color": "purple",
      "tasks_due_by_then": 12,
      "open_by_then": 5
    }
  ],
  "tasks": [
    {
      "id": "k3Jd9sLm2PqR",
      "title": "Jump animation",
      "status": "todo",
      "due_date": "2027-02-20",
      "assignee": "mia"
    }
  ],
  "sprints": [
    {
      "id": "Xy7Qw2ErTz8U",
      "name": "Sprint 3",
      "status": "active",
      "start_date": "2027-02-01",
      "end_date": "2027-02-14"
    }
  ],
  "open_tasks_without_due_date": 7
}
```

<a id="listevents"></a>
### Events on the timeline

`GET /events` · success: 200

Milestones (a single day, e.g. “Company founded”, “Product launch”) and appointments with a period (e.g. “Trade fair”). Sorted by date; limit to a period with `from`/`to`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `from` | query (?…) | string | – | Only events on or after this day (YYYY-MM-DD). |
| `to` | query (?…) | string | – | Only events that start on or before this day (YYYY-MM-DD). |

```bash
curl "https://incuzio.example.com/api/v1/events" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "events": [
    {
      "id": "Ev4mL8qTz2Kd",
      "title": "Game release",
      "kind": "milestone",
      "date": "2027-03-15",
      "endDate": null,
      "color": "purple",
      "description": "",
      "createdAt": 1794700800000,
      "updatedAt": 1794700800000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
    }
  ]
}
```

<a id="createevent"></a>
### Add an event

`POST /events` · success: 201

Adds a milestone (`kind: "milestone"`) or an appointment or period (`kind: "event"`, with `endDate`) to the timeline. Everyone in the team sees it right away in the calendar and on the timeline.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `title` | JSON body | string | yes | Title, e.g. “Game release” or “Company founded” (at most 120 characters). |
| `date` | JSON body | string | yes | Date or first day (YYYY-MM-DD). |
| `endDate` | JSON body | string | – | Last day of a period (YYYY-MM-DD) or null. |
| `kind` | JSON body | string | – | milestone = a single day, event = an appointment or a period. Allowed: `milestone`, `event`. |
| `color` | JSON body | string | – | Color on the timeline and in the calendar. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |
| `description` | JSON body | string | – | Description (at most 2000 characters). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/events" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"Game release","date":"2027-03-15","kind":"milestone","color":"purple"}'
```

Response:

```json
{
  "event": {
    "id": "Ev4mL8qTz2Kd",
    "title": "Game release",
    "kind": "milestone",
    "date": "2027-03-15",
    "endDate": null,
    "color": "purple",
    "description": "",
    "createdAt": 1794700800000,
    "updatedAt": 1794700800000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
  }
}
```

<a id="updateevent"></a>
### Change or move an event

`PATCH /events/:eventId` · success: 200

Changes an event. Only send the fields that change; `endDate: null` turns a period back into a single day.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `eventId` | path | string | yes | ID of the event (from GET /events). |
| `title` | JSON body | string | – | Title, e.g. “Game release” or “Company founded” (at most 120 characters). |
| `date` | JSON body | string | – | Date or first day (YYYY-MM-DD). |
| `endDate` | JSON body | string | – | Last day of a period (YYYY-MM-DD) or null. |
| `kind` | JSON body | string | – | milestone = a single day, event = an appointment or a period. Allowed: `milestone`, `event`. |
| `color` | JSON body | string | – | Color on the timeline and in the calendar. Allowed: `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`. |
| `description` | JSON body | string | – | Description (at most 2000 characters). |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/events/Ev4mL8qTz2Kd" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"date":"2027-04-01"}'
```

Response:

```json
{
  "event": {
    "id": "Ev4mL8qTz2Kd",
    "title": "Game release",
    "kind": "milestone",
    "date": "2027-04-01",
    "endDate": null,
    "color": "purple",
    "description": "",
    "createdAt": 1794700800000,
    "updatedAt": 1794704400000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
  }
}
```

<a id="deleteevent"></a>
### Delete an event (only with permission to delete)

`DELETE /events/:eventId` · success: 200

Deletes an event from the timeline. Only for keys that an admin has allowed to delete (otherwise 403). The response contains the deleted event in full, so it can be created again.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `eventId` | path | string | yes | ID of the event. |

```bash
curl -X DELETE "https://incuzio.example.com/api/v1/events/Ev4mL8qTz2Kd" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "deleted": [
    {
      "id": "Ev4mL8qTz2Kd",
      "title": "Game release",
      "kind": "milestone",
      "date": "2027-03-15",
      "color": "purple"
    }
  ]
}
```

<a id="listsprints"></a>
### Sprints with progress

`GET /sprints` · success: 200

All of the team's sprints with goal, period, status (planned, active, done) and how many of their tasks are already done.

```bash
curl "https://incuzio.example.com/api/v1/sprints" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "sprints": [
    {
      "id": "Xy7Qw2ErTz8U",
      "name": "Sprint 3",
      "goal": "Playable prototype",
      "startDate": "2026-11-16",
      "endDate": "2026-11-29",
      "status": "active",
      "tasksTotal": 12,
      "tasksDone": 5
    }
  ]
}
```

<a id="createsprint"></a>
### Create a sprint

`POST /sprints` · success: 201

Creates a sprint. Afterwards you assign tasks to it via `sprint` when creating or changing a task.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `name` | JSON body | string | yes | Name of the sprint (at most 80 characters). |
| `goal` | JSON body | string | – | Sprint goal in one or two sentences (at most 500 characters). |
| `startDate` | JSON body | string | – | Start as YYYY-MM-DD. |
| `endDate` | JSON body | string | – | End as YYYY-MM-DD. |
| `status` | JSON body | string | – | planned (default), active = running, done = completed. Allowed: `planned`, `active`, `done`. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/sprints" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Sprint 3","goal":"Playable prototype","startDate":"2026-11-16","endDate":"2026-11-29"}'
```

Response:

```json
{
  "sprint": {
    "id": "Xy7Qw2ErTz8U",
    "name": "Sprint 3",
    "goal": "Playable prototype",
    "startDate": "2026-11-16",
    "endDate": "2026-11-29",
    "status": "planned",
    "tasksTotal": 0,
    "tasksDone": 0
  }
}
```

<a id="updatesprint"></a>
### Change, start or complete a sprint

`PATCH /sprints/:sprintId` · success: 200

Changes a sprint. Only send the fields that should change. `{"status":"active"}` starts it, `{"status":"done"}` completes it.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `sprintId` | path | string | yes | ID of the sprint (from GET /sprints). |
| `name` | JSON body | string | – | Name of the sprint (at most 80 characters). |
| `goal` | JSON body | string | – | Sprint goal in one or two sentences (at most 500 characters). |
| `startDate` | JSON body | string | – | Start as YYYY-MM-DD. |
| `endDate` | JSON body | string | – | End as YYYY-MM-DD. |
| `status` | JSON body | string | – | planned (default), active = running, done = completed. Allowed: `planned`, `active`, `done`. |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/sprints/Xy7Qw2ErTz8U" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"active"}'
```

Response:

```json
{
  "sprint": {
    "id": "Xy7Qw2ErTz8U",
    "name": "Sprint 3",
    "goal": "Playable prototype",
    "startDate": "2026-11-16",
    "endDate": "2026-11-29",
    "status": "active",
    "tasksTotal": 12,
    "tasksDone": 5
  }
}
```

<a id="listactivity"></a>
### Latest activity

`GET /activity` · success: 200

The team's activity log, newest entries first: who created, edited, completed, commented on or deleted what. `summary` is the finished sentence; `text` and `summary` come in the language of the request (header `X-Lang` or `Accept-Language`; default English). To fetch only what is new, pass the `createdAt` of the last entry you saw as `since`.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `limit` | query (?…) | integer | – | At most this many entries (default 50, maximum 200). |
| `since` | query (?…) | integer | – | Only entries after this point in time (milliseconds since 1970, like `createdAt`). |
| `category` | query (?…) | string | – | Only entries of this kind. `items` are changes on the boards. Allowed: `tasks`, `sprints`, `comments`, `boards`, `items`, `members`. |

```bash
curl "https://incuzio.example.com/api/v1/activity?limit=20&category=tasks" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "activity": [
    {
      "id": 128,
      "category": "tasks",
      "kind": "task.done",
      "actor": "Mia",
      "text": "completed the task “Jump animation”",
      "summary": "Mia completed the task “Jump animation”",
      "createdAt": 1794704400000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/tasks"
    }
  ]
}
```

<a id="listreports"></a>
### Saved reports (sprint report, weekly status, project status)

`GET /reports` · success: 200

The team's saved reports, newest first – without their content (read it with GET /reports/:reportId). Reports are frozen snapshots: their numbers never change. `title` comes in the language of the request (automatic titles like “Sprint report: Sprint 3”); `customTitle` says whether someone gave it a title of their own. `note` is the conclusion (Markdown) with `noteBy`/`noteAt`; `via` says where the report was created (`app`, `chat` = Claude in the app, `api`). `params` holds the resolved settings (sprint ID, Monday of the week, time zone) – send them to POST /reports to create the same report again with current numbers. `can.delete` says whether this key may delete it. For the next page, pass the `createdAt` of the last report as `before` (while `more` is true).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `kind` | query (?…) | string | – | Only reports of this kind. Allowed: `sprint`, `weekly`, `project`. |
| `limit` | query (?…) | integer | – | At most this many (1 to 100, default 30). |
| `before` | query (?…) | integer | – | Only reports created before this point in time (milliseconds, the `createdAt` of the last report you have). |

```bash
curl "https://incuzio.example.com/api/v1/reports?kind=sprint&limit=10" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "reports": [
    {
      "id": "Rp4mL8qTz2Kd",
      "kind": "sprint",
      "title": "Sprint report: Sprint 3",
      "customTitle": false,
      "periodFrom": "2026-12-01",
      "periodTo": "2026-12-14",
      "sprintId": "Xy7Qw2ErTz8U",
      "params": {
        "sprint": "Xy7Qw2ErTz8U",
        "tz": -60
      },
      "note": "Release candidate is ready, sound is still missing.",
      "noteBy": "Claude (Mia)",
      "noteAt": 1796650800000,
      "createdBy": null,
      "actor": "Build bot (API)",
      "via": "api",
      "createdAt": 1796650320000,
      "updatedAt": 1796650800000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/reports/Rp4mL8qTz2Kd",
      "can": {
        "delete": false
      }
    }
  ],
  "more": false
}
```

<a id="createreport"></a>
### Create a report

`POST /reports` · success: 201

Creates and saves a report as a frozen snapshot of the current numbers. `kind` chooses what goes in: `sprint` – a sprint report (planned vs. done, added and removed tasks if the sprint start was recorded, burndown, done and open tasks, per person, people vs. AIs, compared with the previous sprint); `weekly` – one week from Monday to Sunday (done, started, overdue, due next week, running sprint, next milestone, decisions, activity, compared with the week before); `project` – the overall status (sprints, milestones, tasks by status, done per month, goals and features, decisions, building blocks, boards, review state). Dates are counted in German time (Europe/Berlin). Everyone in the team sees the report right away; the activity log lists it under the API key's name. Afterwards write your conclusion into it with PATCH /reports/:reportId (`note`). `doc` is the report as a document in the language of the request (sections with key figures, tables, lists, charts). At most 20 reports per minute and key (429) and 500 per team.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `kind` | JSON body | string | yes | Kind of report. Allowed: `sprint`, `weekly`, `project`. |
| `sprint` | JSON body | string | – | Only for `sprint`: `active` (the running sprint), `last` (the last completed one) or the ID of a sprint (from GET /sprints). Default: the running sprint, otherwise the last completed one. |
| `week` | JSON body | string | – | Only for `weekly`: `current`, `last` or a day (YYYY-MM-DD) in the week – not in the future, at most two years back. Default: the current week, on Mondays the last one. |
| `title` | JSON body | string | – | Own title (at most 120 characters). Without it the report gets an automatic title in the reader's language. |
| `note` | JSON body | string | – | Conclusion right away (Markdown, at most 4000 characters). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/reports" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"kind":"sprint","sprint":"active"}'
```

Response:

```json
{
  "report": {
    "id": "Rp4mL8qTz2Kd",
    "kind": "sprint",
    "title": "Sprint report: Sprint 3",
    "customTitle": false,
    "periodFrom": "2026-12-01",
    "periodTo": "2026-12-14",
    "sprintId": "Xy7Qw2ErTz8U",
    "params": {
      "sprint": "Xy7Qw2ErTz8U",
      "tz": -60
    },
    "note": "",
    "noteBy": null,
    "noteAt": null,
    "createdBy": null,
    "actor": "Build bot (API)",
    "via": "api",
    "createdAt": 1796650320000,
    "updatedAt": 1796650800000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/reports/Rp4mL8qTz2Kd",
    "can": {
      "delete": false
    }
  },
  "doc": {
    "title": "Sprint report: Sprint 3",
    "subtitle": "Team “Game studio” · 12/1–12/14/2026 · active",
    "asOf": "Dec 7, 2026, 2:32 PM",
    "by": "Build bot (API)",
    "caveats": [
      "3 completion dates are estimated (~)."
    ],
    "note": {
      "text": "",
      "by": null,
      "at": null
    },
    "sections": [
      {
        "id": "overview",
        "title": "Overview",
        "blocks": [
          {
            "type": "kpis",
            "items": [
              {
                "label": "Planned",
                "value": "24",
                "sub": "+3 added · −1 removed"
              },
              {
                "label": "Done",
                "value": "15 of 24 (63%)",
                "sub": "previous sprint: 12 of 20"
              }
            ]
          }
        ]
      },
      {
        "id": "…",
        "title": "plus goal, burndown (chart), done and open (tables), changes, people, ai",
        "blocks": []
      }
    ]
  }
}
```

<a id="getreport"></a>
### Read a report (JSON, Markdown or PDF)

`GET /reports/:reportId` · success: 200

One saved report. `format` chooses the form: `json` (default) returns `report` (as in the list), `facts` (the frozen data – numbers, days, titles, names, IDs like `doing`; no finished sentences, `v` is the version) and `doc` (the report as a document in the language of the request: `title`, `subtitle`, `asOf`, `caveats` = “good to know”, `note` and `sections` with blocks of the types `kpis`, `table`, `list`, `text` and `chart`). `md` returns the report as a Markdown file, `pdf` as a PDF file (A4 portrait) – both in the language of the request (header `X-Lang` or `Accept-Language`; default English), with the file name in `Content-Disposition` and the kind of report in the `X-Report-Kind` header. Files count towards the export limit: at most 20 per minute and key (together with the other exports).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `reportId` | path | string | yes | ID of the report (from GET /reports). |
| `format` | query (?…) | string | – | `json` (default), `md` or `pdf`. Allowed: `json`, `md`, `pdf`. |

```bash
curl "https://incuzio.example.com/api/v1/reports/Rp4mL8qTz2Kd" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "report": {
    "id": "Rp4mL8qTz2Kd",
    "kind": "sprint",
    "title": "Sprint report: Sprint 3",
    "customTitle": false,
    "periodFrom": "2026-12-01",
    "periodTo": "2026-12-14",
    "sprintId": "Xy7Qw2ErTz8U",
    "params": {
      "sprint": "Xy7Qw2ErTz8U",
      "tz": -60
    },
    "note": "Release candidate is ready, sound is still missing.",
    "noteBy": "Claude (Mia)",
    "noteAt": 1796650800000,
    "createdBy": null,
    "actor": "Build bot (API)",
    "via": "api",
    "createdAt": 1796650320000,
    "updatedAt": 1796650800000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/reports/Rp4mL8qTz2Kd",
    "can": {
      "delete": false
    }
  },
  "facts": {
    "v": 1,
    "kind": "sprint",
    "team": "Game studio",
    "tz": -60,
    "at": 1796650320000,
    "sprint": {
      "id": "Xy7Qw2ErTz8U",
      "name": "Sprint 3",
      "goal": "Playable prototype",
      "status": "active",
      "startDate": "2026-12-01",
      "endDate": "2026-12-14",
      "startedAt": 1796112000000,
      "endedAt": null
    },
    "planBasis": "start",
    "endBasis": "now",
    "totals": {
      "planned": 24,
      "added": 3,
      "removed": 1,
      "done": 15,
      "open": 11,
      "effortPlanned": 55,
      "effortDone": 34,
      "overdue": 2,
      "avgCycleDays": 2.4,
      "medianCycleDays": 1.8
    },
    "prev": {
      "name": "Sprint 2",
      "planned": 20,
      "done": 12,
      "effortDone": 29
    },
    "…": "plus burndown, done, open, changes (tasks with number, title, status, assignee, effort, due date, done on, done by), cut, people, ai, guessed"
  },
  "doc": {
    "title": "Sprint report: Sprint 3",
    "subtitle": "Team “Game studio” · 12/1–12/14/2026 · active",
    "asOf": "Dec 7, 2026, 2:32 PM",
    "by": "Build bot (API)",
    "caveats": [
      "3 completion dates are estimated (~)."
    ],
    "note": {
      "text": "",
      "by": null,
      "at": null
    },
    "sections": [
      {
        "id": "overview",
        "title": "Overview",
        "blocks": [
          {
            "type": "kpis",
            "items": [
              {
                "label": "Planned",
                "value": "24",
                "sub": "+3 added · −1 removed"
              },
              {
                "label": "Done",
                "value": "15 of 24 (63%)",
                "sub": "previous sprint: 12 of 20"
              }
            ]
          }
        ]
      },
      {
        "id": "…",
        "title": "plus goal, burndown (chart), done and open (tables), changes, people, ai",
        "blocks": []
      }
    ]
  }
}
```

<a id="updatereport"></a>
### Rename a report or write its conclusion

`PATCH /reports/:reportId` · success: 200

Changes the title or the conclusion of a report – send at least one of them. `title` with an empty text brings back the automatic title; `note` replaces the conclusion (Markdown), an empty text removes it. Everyone in the team sees it right away; the first conclusion of a report appears in the activity log. The numbers of the report never change.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `reportId` | path | string | yes | ID of the report. |
| `title` | JSON body | string | – | New title (at most 120 characters); empty = automatic title. |
| `note` | JSON body | string | – | Conclusion (Markdown, at most 4000 characters); empty = remove it. |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/reports/Rp4mL8qTz2Kd" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"note":"Release candidate is ready, sound is still missing."}'
```

Response:

```json
{
  "report": {
    "id": "Rp4mL8qTz2Kd",
    "kind": "sprint",
    "title": "Sprint report: Sprint 3",
    "customTitle": false,
    "periodFrom": "2026-12-01",
    "periodTo": "2026-12-14",
    "sprintId": "Xy7Qw2ErTz8U",
    "params": {
      "sprint": "Xy7Qw2ErTz8U",
      "tz": -60
    },
    "note": "Release candidate is ready, sound is still missing.",
    "noteBy": "Claude (Mia)",
    "noteAt": 1796650800000,
    "createdBy": null,
    "actor": "Build bot (API)",
    "via": "api",
    "createdAt": 1796650320000,
    "updatedAt": 1796650800000,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/reports/Rp4mL8qTz2Kd",
    "can": {
      "delete": false
    }
  }
}
```

<a id="deletereport"></a>
### Delete a report (only with permission to delete)

`DELETE /reports/:reportId` · success: 200

Deletes a saved report for good – there is no trash for reports; files downloaded before stay untouched. Only for keys that an admin has allowed to delete (otherwise 403). The response names the deleted report (title, period, conclusion).

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `reportId` | path | string | yes | ID of the report. |

```bash
curl -X DELETE "https://incuzio.example.com/api/v1/reports/Rp4mL8qTz2Kd" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "deleted": [
    {
      "id": "Rp4mL8qTz2Kd",
      "kind": "sprint",
      "title": "Sprint report: Sprint 3",
      "customTitle": false,
      "periodFrom": "2026-12-01",
      "periodTo": "2026-12-14",
      "sprintId": "Xy7Qw2ErTz8U",
      "params": {
        "sprint": "Xy7Qw2ErTz8U",
        "tz": -60
      },
      "note": "Release candidate is ready, sound is still missing.",
      "noteBy": "Claude (Mia)",
      "noteAt": 1796650800000,
      "createdBy": null,
      "actor": "Build bot (API)",
      "via": "api",
      "createdAt": 1796650320000,
      "updatedAt": 1796650800000,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/reports/Rp4mL8qTz2Kd",
      "can": {
        "delete": false
      }
    }
  ]
}
```

<a id="listpages"></a>
### Pages of a notebook

`GET /boards/:boardId/pages` · success: 200

All pages of a notebook in the order of the page list (each page, then its subpages) – without their text. `parentId` is the page above (null = top level), `version` grows with every change of title or text, `changedBy`/`changedByAi` say who changed it last. `trash` lists deleted pages that can still be restored (30 days). A canvas board returns 400.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the notebook (a board with `kind` notebook, from GET /boards). |

```bash
curl "https://incuzio.example.com/api/v1/boards/Nb6rT2kWq9Lm/pages" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "notebook": {
    "id": "Nb6rT2kWq9Lm",
    "name": "Team notes",
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm"
  },
  "pages": [
    {
      "id": "Pg1aK4mZx7Hc",
      "boardId": "Nb6rT2kWq9Lm",
      "parentId": null,
      "title": "Meetings",
      "position": 1,
      "version": 4,
      "createdAt": 1796630400000,
      "updatedAt": 1796641200000,
      "changedBy": "Mia",
      "changedByAi": false,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt"
    },
    {
      "id": "Pg3vX8nLq5Rt",
      "boardId": "Nb6rT2kWq9Lm",
      "parentId": "Pg1aK4mZx7Hc",
      "title": "Meeting 12/07/2026",
      "position": 2,
      "version": 4,
      "createdAt": 1796630400000,
      "updatedAt": 1796641200000,
      "changedBy": "Mia",
      "changedByAi": false,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt"
    }
  ],
  "trash": []
}
```

<a id="createpages"></a>
### Write new pages

`POST /boards/:boardId/pages` · success: 201

Creates one page (fields directly in the body) or several (`pages`, at most 20, all or nothing) in a notebook. New pages go to the end; `after` places one after a sibling, `parent` or `parent_index` makes it a subpage. Markdown: `#`–`###` headings, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, lists, numbered lists, checklists (`- [ ]` / `- [x]`), quotes, code blocks, `---`, links, `[[Page title]]` for a page of the same notebook and app links (`…/b/<board>?item=<id>` or `?page=<id>`) for items and other pages. Everyone who has the notebook open sees the pages right away; the activity log lists them under the key's name. At most 1000 pages per notebook and 60 new pages per minute and key.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the notebook (a board with `kind` notebook, from GET /boards). |
| `title` | JSON body | string | – | Title (at most 200 characters). |
| `body` | JSON body | string | – | The text (at most 100000 characters). Markdown: `#`–`###` headings, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, lists, numbered lists, checklists (`- [ ]` / `- [x]`), quotes, code blocks, `---`, links, `[[Page title]]` for a page of the same notebook and app links (`…/b/<board>?item=<id>` or `?page=<id>`) for items and other pages. |
| `parent` | JSON body | string | – | ID of an existing page – the new page becomes its subpage (at most 3 levels). |
| `after` | JSON body | string | – | ID of a sibling page to place it right after. Without it: at the end. |
| `pages` | JSON body | list of objects | – | Several pages in order (instead of the fields above). |

Fields of each entry in `pages`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | string | – | Title (at most 200 characters). |
| `body` | string | – | The text (at most 100000 characters). Markdown: `#`–`###` headings, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, lists, numbered lists, checklists (`- [ ]` / `- [x]`), quotes, code blocks, `---`, links, `[[Page title]]` for a page of the same notebook and app links (`…/b/<board>?item=<id>` or `?page=<id>`) for items and other pages. |
| `parent` | string | – | ID of an existing page – the new page becomes its subpage (at most 3 levels). |
| `parent_index` | integer | – | Only in `pages`: instead of `parent` the position (from 0) of a page earlier in the same list. |
| `after` | string | – | ID of a sibling page to place it right after. Without it: at the end. |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/Nb6rT2kWq9Lm/pages" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"pages":[{"title":"Retro Sprint 3","body":"## Went well\n\n- Daily standups"},{"title":"Ideas","parent_index":0}]}'
```

Response:

```json
{
  "pages": [
    {
      "id": "Pg3vX8nLq5Rt",
      "boardId": "Nb6rT2kWq9Lm",
      "parentId": "Pg1aK4mZx7Hc",
      "title": "Meeting 12/07/2026",
      "position": 2,
      "version": 4,
      "createdAt": 1796630400000,
      "updatedAt": 1796641200000,
      "changedBy": "Mia",
      "changedByAi": false,
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt",
      "body": "**Date:** 12/07/2026\n**Participants:** Mia, Ben\n\n## Topics\n\n- Jump feels too sluggish\n\n## Decisions\n\n- Shorter run-up (3 frames)\n\n## Tasks\n\n- [ ] Redraw the jump animation",
      "tasks": [
        {
          "id": "k3Jd9sLm2PqR",
          "num": 12,
          "title": "Jump animation",
          "status": "todo"
        }
      ],
      "backlinks": [
        {
          "kind": "page",
          "boardId": "Nb6rT2kWq9Lm",
          "boardName": "Team notes",
          "id": "Pg1aK4mZx7Hc",
          "title": "Meetings"
        }
      ]
    }
  ]
}
```

<a id="searchpages"></a>
### Search the notebooks

`GET /pages/search` · success: 200

Searches titles and texts of all pages in the team's notebooks (or one notebook with `boardId`). Every word must appear; title matches come first. Each hit has the notebook, `path` (the pages above it) and a text passage.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `q` | query (?…) | string | yes | Search words (case-insensitive). |
| `boardId` | query (?…) | string | – | Only this notebook. |
| `limit` | query (?…) | integer | – | At most this many hits (default 30, maximum 100). |

```bash
curl "https://incuzio.example.com/api/v1/pages/search?q=jump%20animation" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "hits": [
    {
      "id": "Pg3vX8nLq5Rt",
      "boardId": "Nb6rT2kWq9Lm",
      "boardName": "Team notes",
      "title": "Meeting 12/07/2026",
      "snippet": "… Redraw the jump animation …",
      "path": "Meetings",
      "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt"
    }
  ]
}
```

<a id="getpage"></a>
### Read a page

`GET /boards/:boardId/pages/:pageId` · success: 200

One page with its text as Markdown (`body`), `version`, who changed it last, linked `tasks` and `backlinks` (pages and items that link to it). With `format=md` the page comes as a Markdown file (title as `#` heading). Send the `version` you read as `ifVersion` when you change the page.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the notebook (a board with `kind` notebook, from GET /boards). |
| `pageId` | path | string | yes | ID of the page (from GET /boards/:boardId/pages or GET /pages/search). |
| `format` | query (?…) | string | – | `json` (default) or `md`. Allowed: `json`, `md`. |

```bash
curl "https://incuzio.example.com/api/v1/boards/Nb6rT2kWq9Lm/pages/Pg3vX8nLq5Rt" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "page": {
    "id": "Pg3vX8nLq5Rt",
    "boardId": "Nb6rT2kWq9Lm",
    "parentId": "Pg1aK4mZx7Hc",
    "title": "Meeting 12/07/2026",
    "position": 2,
    "version": 4,
    "createdAt": 1796630400000,
    "updatedAt": 1796641200000,
    "changedBy": "Mia",
    "changedByAi": false,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt",
    "body": "**Date:** 12/07/2026\n**Participants:** Mia, Ben\n\n## Topics\n\n- Jump feels too sluggish\n\n## Decisions\n\n- Shorter run-up (3 frames)\n\n## Tasks\n\n- [ ] Redraw the jump animation",
    "tasks": [
      {
        "id": "k3Jd9sLm2PqR",
        "num": 12,
        "title": "Jump animation",
        "status": "todo"
      }
    ],
    "backlinks": [
      {
        "kind": "page",
        "boardId": "Nb6rT2kWq9Lm",
        "boardName": "Team notes",
        "id": "Pg1aK4mZx7Hc",
        "title": "Meetings"
      }
    ]
  }
}
```

<a id="updatepage"></a>
### Change or move a page

`PATCH /boards/:boardId/pages/:pageId` · success: 200

Changes the title, replaces the text (`body`) or adds to it (`append` at the end, `prepend` at the top – not together with `body`). `parent` and `after` move the page with its subpages (`parent` empty = top level, `after` “first” = first place). With `ifVersion` nothing is overwritten: if the page has a newer version, the answer is 409 with the current page in `page`. Before someone else changes a page, the previous state is kept as an earlier version that people can restore in the app.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the notebook (a board with `kind` notebook, from GET /boards). |
| `pageId` | path | string | yes | ID of the page (from GET /boards/:boardId/pages or GET /pages/search). |
| `title` | JSON body | string | – | New title (at most 200 characters). |
| `body` | JSON body | string | – | The whole new text. Markdown: `#`–`###` headings, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, lists, numbered lists, checklists (`- [ ]` / `- [x]`), quotes, code blocks, `---`, links, `[[Page title]]` for a page of the same notebook and app links (`…/b/<board>?item=<id>` or `?page=<id>`) for items and other pages. |
| `append` | JSON body | string | – | Markdown added at the end. |
| `prepend` | JSON body | string | – | Markdown added at the top. |
| `ifVersion` | JSON body | integer | – | The version you read. If the page has changed since, nothing is saved (409). |
| `parent` | JSON body | string | – | Move it under this page; empty = top level. |
| `after` | JSON body | string | – | Move it right after this sibling page; “first” = first place. |

```bash
curl -X PATCH "https://incuzio.example.com/api/v1/boards/Nb6rT2kWq9Lm/pages/Pg3vX8nLq5Rt" \
  -H "Authorization: Bearer qb_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"append":"- [ ] Check the landing sound","ifVersion":4}'
```

Response:

```json
{
  "page": {
    "id": "Pg3vX8nLq5Rt",
    "boardId": "Nb6rT2kWq9Lm",
    "parentId": "Pg1aK4mZx7Hc",
    "title": "Meeting 12/07/2026",
    "position": 2,
    "version": 5,
    "createdAt": 1796630400000,
    "updatedAt": 1796641200000,
    "changedBy": "Build bot (API)",
    "changedByAi": true,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt",
    "body": "**Date:** 12/07/2026\n**Participants:** Mia, Ben\n\n## Topics\n\n- Jump feels too sluggish\n\n## Decisions\n\n- Shorter run-up (3 frames)\n\n## Tasks\n\n- [ ] Redraw the jump animation",
    "tasks": [
      {
        "id": "k3Jd9sLm2PqR",
        "num": 12,
        "title": "Jump animation",
        "status": "todo"
      }
    ],
    "backlinks": [
      {
        "kind": "page",
        "boardId": "Nb6rT2kWq9Lm",
        "boardName": "Team notes",
        "id": "Pg1aK4mZx7Hc",
        "title": "Meetings"
      }
    ]
  }
}
```

<a id="deletepage"></a>
### Delete a page (only with permission to delete)

`DELETE /boards/:boardId/pages/:pageId` · success: 200

Moves a page with its subpages to the notebook's trash – only for keys that may delete (otherwise 403). It can be restored for 30 days.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the notebook (a board with `kind` notebook, from GET /boards). |
| `pageId` | path | string | yes | ID of the page (from GET /boards/:boardId/pages or GET /pages/search). |

```bash
curl -X DELETE "https://incuzio.example.com/api/v1/boards/Nb6rT2kWq9Lm/pages/Pg3vX8nLq5Rt" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "deleted": [
    {
      "id": "Pg3vX8nLq5Rt",
      "boardId": "Nb6rT2kWq9Lm",
      "title": "Meeting 12/07/2026",
      "parentId": "Pg1aK4mZx7Hc"
    }
  ],
  "restoreUntil": 1799233200000
}
```

<a id="restorepage"></a>
### Restore a deleted page

`POST /boards/:boardId/pages/:pageId/restore` · success: 200

Brings a page from the trash back, with the subpages deleted together with it. If its parent page is gone, it comes back at the top level.

| Parameter | Where | Type | Required | Meaning |
| --- | --- | --- | --- | --- |
| `boardId` | path | string | yes | ID of the notebook (a board with `kind` notebook, from GET /boards). |
| `pageId` | path | string | yes | ID of the page (from GET /boards/:boardId/pages or GET /pages/search). |

```bash
curl -X POST "https://incuzio.example.com/api/v1/boards/Nb6rT2kWq9Lm/pages/Pg3vX8nLq5Rt/restore" \
  -H "Authorization: Bearer qb_YOUR_KEY"
```

Response:

```json
{
  "page": {
    "id": "Pg3vX8nLq5Rt",
    "boardId": "Nb6rT2kWq9Lm",
    "parentId": "Pg1aK4mZx7Hc",
    "title": "Meeting 12/07/2026",
    "position": 2,
    "version": 4,
    "createdAt": 1796630400000,
    "updatedAt": 1796641200000,
    "changedBy": "Mia",
    "changedByAi": false,
    "url": "https://incuzio.example.com/t/Tm8kQ2vLx4Rb/b/Nb6rT2kWq9Lm?page=Pg3vX8nLq5Rt",
    "body": "**Date:** 12/07/2026\n**Participants:** Mia, Ben\n\n## Topics\n\n- Jump feels too sluggish\n\n## Decisions\n\n- Shorter run-up (3 frames)\n\n## Tasks\n\n- [ ] Redraw the jump animation",
    "tasks": [
      {
        "id": "k3Jd9sLm2PqR",
        "num": 12,
        "title": "Jump animation",
        "status": "todo"
      }
    ],
    "backlinks": [
      {
        "kind": "page",
        "boardId": "Nb6rT2kWq9Lm",
        "boardName": "Team notes",
        "id": "Pg1aK4mZx7Hc",
        "title": "Meetings"
      }
    ]
  }
}
```

## Appendix: routes of the web app

The interface itself uses these routes. They live under `/api`, need a sign-in in the browser (cookie) instead of an API key and can change with every version. Your own programs should use the interface above – the list here is only for reference.

| | Route | What for | Who may |
| --- | --- | --- | --- |
| `GET` | `/api` | Signpost to the public API | public |
| `GET` | `/api/config` | Settings for the sign-in page (registration open?, upload limit, privacy/imprint links) | public |
| `POST` | `/api/auth/register` | Create an account | public (in invite mode only with an invite code) |
| `POST` | `/api/auth/login` | Sign in with username or email | public |
| `POST` | `/api/auth/logout` | Sign out | public |
| `GET` | `/api/me` | Your own account | signed in |
| `PATCH` | `/api/me` | Change display name and color | signed in |
| `PUT` | `/api/me/avatar` | Set a profile picture (image: data: address, PNG/JPEG/WebP up to 400 KB) | signed in |
| `DELETE` | `/api/me/avatar` | Remove the profile picture | signed in |
| `GET` | `/api/avatars/:id` | Fetch the picture of a person or a team | signed in |
| `GET` | `/api/teams` | Your own teams | signed in |
| `POST` | `/api/teams` | Create a team | signed in |
| `GET` | `/api/teams/:teamId` | Team with members and boards | member |
| `PATCH` | `/api/teams/:teamId` | Rename the team, choose icon and color, change the project description, turn per-person statistics on/off (name, icon, color, description, statsPerPerson) | admin |
| `PUT` | `/api/teams/:teamId/avatar` | Set the team picture (image: data: address, PNG/JPEG/WebP up to 400 KB) | admin |
| `DELETE` | `/api/teams/:teamId/avatar` | Remove the team picture | admin |
| `DELETE` | `/api/teams/:teamId` | Delete the team | owner |
| `POST` | `/api/teams/:teamId/invite` | Renew the invite link | admin |
| `GET` | `/api/invite/:code` | Check an invite (name of the team) | public |
| `POST` | `/api/join` | Join a team with an invite code | signed in |
| `PATCH` | `/api/teams/:teamId/members/:userId` | Change a member's roles, grant permissions | member (own roles), admin, owner (permissions) |
| `DELETE` | `/api/teams/:teamId/members/:userId` | Remove a member or leave the team | member (themselves), admin |
| `POST` | `/api/teams/:teamId/boards` | Create a board | member |
| `PATCH` | `/api/boards/:boardId` | Rename a board, change icon and color | member |
| `DELETE` | `/api/boards/:boardId` | Delete a board | admin or whoever created it |
| `GET` | `/api/teams/:teamId/tasks` | Tasks and sprints | member |
| `POST` | `/api/teams/:teamId/tasks` | Create a task | member |
| `GET` | `/api/teams/:teamId/tasks/export` | Export tasks as a file (PDF, CSV, TXT, JSON; filters: status, assignee, sprint, group, details, tz) | member |
| `PATCH` | `/api/tasks/:taskId` | Change a task | member |
| `DELETE` | `/api/tasks/:taskId` | Delete a task | member |
| `POST` | `/api/teams/:teamId/sprints` | Create a sprint | member |
| `PATCH` | `/api/sprints/:sprintId` | Change, start or complete a sprint | member |
| `DELETE` | `/api/sprints/:sprintId` | Delete a sprint | member |
| `GET` | `/api/teams/:teamId/reports` | List saved reports (kind, limit, before) | member |
| `POST` | `/api/teams/:teamId/reports` | Create a report (sprint report, weekly status, project status) | member |
| `GET` | `/api/reports/:reportId` | Read a report as a document in the language of the request | member |
| `GET` | `/api/reports/:reportId/export` | Download a report as Markdown or PDF | member |
| `PATCH` | `/api/reports/:reportId` | Rename a report or change its summary | member |
| `DELETE` | `/api/reports/:reportId` | Delete a report | creator or admin |
| `GET` | `/api/boards/:boardId/pages` | Pages of a notebook (without text) and the number of pages in the trash | member |
| `POST` | `/api/boards/:boardId/pages` | Create a page (blank or from the meeting template, as subpage or after another page) | member |
| `GET` | `/api/boards/:boardId/pages/trash` | Deleted pages of a notebook | member |
| `GET` | `/api/boards/:boardId/pages/search` | Search the pages of one notebook | member |
| `GET` | `/api/teams/:teamId/pages/search` | Search the pages of all notebooks | member |
| `GET` | `/api/pages/:pageId` | Read a page with text, linked tasks and backlinks | member |
| `PATCH` | `/api/pages/:pageId` | Change title or text of a page (baseVersion: 409 if someone was faster) | member |
| `POST` | `/api/pages/:pageId/move` | Move a page (parent, after) | member |
| `DELETE` | `/api/pages/:pageId` | Move a page with its subpages to the trash | member |
| `POST` | `/api/pages/:pageId/restore` | Restore a page from the trash | member |
| `GET` | `/api/pages/:pageId/versions` | Earlier versions of a page | member |
| `GET` | `/api/pages/:pageId/versions/:versionId` | One earlier version with its text | member |
| `POST` | `/api/pages/:pageId/versions/:versionId/restore` | Bring back an earlier version | member |
| `POST` | `/api/pages/:pageId/tasks` | Link a task to a page | member |
| `DELETE` | `/api/pages/:pageId/tasks/:taskId` | Unlink a task from a page | member |
| `POST` | `/api/teams/:teamId/events` | Add an event (milestone or appointment) to the timeline | member |
| `PATCH` | `/api/events/:eventId` | Change or move an event | member |
| `DELETE` | `/api/events/:eventId` | Delete an event | member |
| `POST` | `/api/teams/:teamId/files` | Upload a file | member |
| `GET` | `/api/files/:fileId` | Fetch a file (with ?dl=1 as a download) | member |
| `GET` | `/api/unfurl` | Fetch a preview for a link (?url=) | signed in |
| `POST` | `/api/boards/:boardId/export` | Export a board or a selection as a file (JSON, SVG, PNG, PDF) | member |
| `GET` | `/api/boards/:boardId/items/:itemId/thread` | Comments and linked tasks of an item | member |
| `POST` | `/api/boards/:boardId/items/:itemId/comments` | Write a comment | member |
| `DELETE` | `/api/comments/:commentId` | Delete a comment | your own; admins all |
| `POST` | `/api/boards/:boardId/items/:itemId/tasks` | Attach a task to an item | member |
| `DELETE` | `/api/boards/:boardId/items/:itemId/tasks/:taskId` | Remove the link | member |
| `GET` | `/api/teams/:teamId/activity` | Activity log | member |
| `GET` | `/api/teams/:teamId/structure` | The team's structure with usage per type (Settings → Structure) | member |
| `PUT` | `/api/teams/:teamId/structure` | Save the structure; removed types that are still in use need a mapping (mapping) | admin |
| `GET` | `/api/teams/:teamId/integrations` | Settings for Claude, Discord and API keys | admin |
| `PUT` | `/api/teams/:teamId/integrations/claude` | Set the Anthropic key and model | admin |
| `POST` | `/api/teams/:teamId/integrations/claude/test` | Check the connection to Anthropic | admin |
| `PUT` | `/api/teams/:teamId/integrations/discord` | Set the Discord webhook and events | admin |
| `POST` | `/api/teams/:teamId/integrations/discord/test` | Send a test message to Discord | admin |
| `POST` | `/api/teams/:teamId/tokens` | Create an API key | admin |
| `PATCH` | `/api/teams/:teamId/tokens/:tokenId` | Allow or forbid deleting for an API key | admin |
| `DELETE` | `/api/teams/:teamId/tokens/:tokenId` | Delete an API key | admin |
| `GET` | `/api/oauth/pending/:id` | Pending sign-in of an AI (allow page): which AI, where it goes back to, your own teams | signed in |
| `POST` | `/api/oauth/pending/:id` | Allow (team, may delete) or reject the sign-in of an AI | signed in |
| `GET` | `/api/teams/:teamId/stats` | The team's statistics (filters: from, to, assignee, sprint, label, board, tz) | member |
| `GET` | `/api/teams/:teamId/features` | Features (goal/feature with linked tasks) with start and done date – for the lane on the timeline | member |
| `GET` | `/api/teams/:teamId/github` | State of the GitHub connection: set up?, connected?, shared repos | member |
| `POST` | `/api/teams/:teamId/github/connect` | Address for connecting to GitHub (installing the GitHub App) | admin |
| `PATCH` | `/api/teams/:teamId/github` | Settings: AIs may read code (aiAccess), task status follows branches (autoStatus) | admin |
| `PATCH` | `/api/teams/:teamId/github/repos/:repoId` | Settings of one repo: short name, role, description, AI access, part of the project, main repo | admin |
| `GET` | `/api/teams/:teamId/github/find` | Find files in all repos of the project (q) – from the stored file lists | member |
| `POST` | `/api/teams/:teamId/github/refresh` | Read repos and file lists again | admin |
| `DELETE` | `/api/teams/:teamId/github` | Disconnect GitHub (Incuzio forgets the connection, file lists and branches) | admin |
| `DELETE` | `/api/teams/:teamId/github/installations/:id` | Remove one GitHub account (installation) when repos come from several accounts – Incuzio forgets its repos | admin |
| `GET` | `/api/teams/:teamId/github/tree` | File list of a repo (repo, ref) – without .env, keys and the like | member |
| `GET` | `/api/teams/:teamId/github/file` | Content of a file (repo, path, ref), fetched when needed and kept briefly | member |
| `GET` | `/api/teams/:teamId/github/branches` | Branches with their distance to the main branch, pull request, tests and linked task | member |
| `POST` | `/api/teams/:teamId/github/branches/link` | Link a branch to a task or remove the link | member |
| `GET` | `/api/teams/:teamId/github/branch-files` | Files a branch changes compared to the main branch | member |
| `GET` | `/api/teams/:teamId/github/check` | Check code references: do these paths exist (paths, separated by commas; paths may name their repo (alias:path))? | member |
| `GET` | `/api/teams/:teamId/news` | New since the last visit: what others have done since (activity and code), without your own changes | member |
| `POST` | `/api/teams/:teamId/news/seen` | Mark news as read | member |
| `GET` | `/api/teams/:teamId/decisions` | All of the team's decisions with state, reasoning and affected building blocks | member |
| `GET` | `/api/teams/:teamId/graph` | Knowledge graph: building blocks of all boards with their connections (scope=core or scope=all; node=boardId:itemId adds why that node is missing) | member |
| `GET` | `/api/teams/:teamId/code/map` | Code map: areas, suggested building blocks, files with role and description, dependencies, tables, interfaces, heat map, comparison with the boards (branch = state of a branch instead of the main branch; repo = ID (without: main repo)) | member |
| `GET` | `/api/teams/:teamId/code/overview` | All repos at a glance: what each contains, state of its map, how they connect (packages, tables, same addresses), ambiguous references | member |
| `GET` | `/api/teams/:teamId/code/search` | Search the map (q): files, functions and types, interfaces, tables (repo = ID (without: main repo; search: repo=all)) | member |
| `GET` | `/api/teams/:teamId/code/file-info` | One file of the map: functions, interfaces, neighbors, related board items (repo = ID (without: main repo)) | member |
| `POST` | `/api/teams/:teamId/code/rebuild` | Read the code map from GitHub again (branch = a branch instead of the main branch; repo = ID (without: main repo)) | admin |
| `GET` | `/api/teams/:teamId/ai-review` | Daily overview of AI changes (since since) and proposals | member |
| `GET` | `/api/teams/:teamId/ai-review/count` | Number of open proposals (for the menu) | member |
| `POST` | `/api/teams/:teamId/ai-review/accept` | Accept AI changes (set the verification note): one call (batch) or all open ones since since | member |
| `POST` | `/api/teams/:teamId/ai-review/revert` | Undo AI changes; whatever someone changed afterwards is skipped | member |
| `POST` | `/api/teams/:teamId/ai-proposals/:id/accept` | Accept and carry out an AI proposal | member |
| `POST` | `/api/teams/:teamId/ai-proposals/:id/reject` | Reject an AI proposal | member |
| `GET` | `/api/teams/:teamId/marks` | “I'm working here right now” marks in the team | member |
| `POST` | `/api/teams/:teamId/marks` | Set a mark or extend your own (boardId, itemId, taskId, note, minutes) | member |
| `DELETE` | `/api/teams/:teamId/marks/:id` | End a mark | your own; others' only admins |
| `GET` | `/api/teams/:teamId/ai-connections` | AIs connected to your own account (admins: everyone's in the team) | member |
| `PATCH` | `/api/teams/:teamId/ai-connections/:id` | Allow or forbid deleting for a connected AI | own connection or admin |
| `DELETE` | `/api/teams/:teamId/ai-connections/:id` | Disconnect an AI | own connection or admin |
| `GET` | `/api/boards/:boardId/ai` | Claude chat: status and conversations of the board | member |
| `POST` | `/api/boards/:boardId/ai/messages` | Claude chat: send a message | member |
| `GET` | `/api/ai/chats/:chatId` | Claude chat: history of a conversation | member |
| `POST` | `/api/ai/chats/:chatId/stop` | Claude chat: cancel the running answer | member |
| `DELETE` | `/api/ai/chats/:chatId` | Claude chat: delete a conversation | admin or whoever started it |

On top of that there is the live connection `/ws` (WebSocket): board changes, mouse pointers, team events and the answers in the Claude chat run through it.
