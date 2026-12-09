# Incuzio – Manual

Everything Incuzio can do: for people who work with it, and for AI agents that are meant to work with it.
Incuzio runs on your own server. In the examples, the address `https://incuzio.example.com` stands for it – put in
your own. There is a hosted instance at **https://app.incuzio.com** (invite only).

The complete references for the interfaces are generated from the code and are therefore always up to date:
[`API.md`](../API.md) (REST API, all endpoints with parameters and examples) and [`MCP.md`](../MCP.md) (all MCP tools
with parameters). This manual explains the whole picture; look up individual parameters there.

**Contents**

1. [What Incuzio is](#1-what-incuzio-is)
2. [Accounts, teams and permissions](#2-accounts-teams-and-permissions)
3. [Boards and templates](#3-boards-and-templates)
4. [The board: tools and items](#4-the-board-tools-and-items)
5. [Selecting, groups, aligning](#5-selecting-groups-aligning)
6. [Arrows, diagrams and tidying up](#6-arrows-diagrams-and-tidying-up)
7. [ER models (database design)](#7-er-models-database-design)
8. [Details, threads and linking tasks](#8-details-threads-and-linking-tasks)
9. [Layers panel and navigation](#9-layers-panel-and-navigation)
10. [Export](#10-export)
11. [Task board and sprints](#11-task-board-and-sprints)
12. [Activity](#12-activity)
13. [Claude in the board chat](#13-claude-in-the-board-chat)
14. [Integrations: API keys, MCP, Discord](#14-integrations-api-keys-mcp-discord)
15. [All keyboard shortcuts](#15-all-keyboard-shortcuts)
16. [Limits and constraints](#16-limits-and-constraints)
17. [Data model](#17-data-model)
18. [Operations](#18-operations)
19. [The team's structure (item types)](#19-the-teams-structure-item-types)
20. [Origin, verification and protection when writing](#20-origin-verification-and-protection-when-writing)
21. [I'm working here (marks)](#21-im-working-here-marks)
22. [AI changes: proposals, accept, revert](#22-ai-changes-proposals-accept-revert)
23. [Statistics](#23-statistics)
24. [GitHub](#24-github)
25. [Code – the map from the code](#25-code--the-map-from-the-code)
26. [Play – flows and tours step by step](#26-play--flows-and-tours-step-by-step)
27. [Decisions](#27-decisions)
28. [New since your last visit](#28-new-since-your-last-visit)
29. [Knowledge graph](#29-knowledge-graph)
30. [Reports](#30-reports)
31. [Several repos](#31-several-repos)
32. [Notebooks](#32-notebooks)

Quick links: [Reduce motion](#reduce-motion) (section 2) · [Choosing repos](#choosing-repos) ·
[Short name and `api:path`](#short-name-and-the-apipath-notation) · [All repos at a glance](#all-repos-at-a-glance)

---

## 1. What Incuzio is

Incuzio is a shared planning and reference board for projects of all kinds – software, studies, events, games.
A **team** has any number of **boards**: infinite zoomable canvases for notes, texts, checklists, shapes,
arrows, frames, images, videos, files, links, freehand sketches and database tables. On top of that there is a
**task board** (Kanban) with sprints. Everything is **live**: other people's changes and cursors appear right away.

AI systems work on the board through a **REST API** and through **MCP**, just like a member of the team; on the board
itself there is a **chat with Claude** that reads and edits the board and the tasks.

Layout of the app (left sidebar in the team): **Boards**, **Tasks**, **Code**, **Decisions**, **Knowledge graph**,
**Reports** – what you work with every day – and **Settings**. Settings has five tabs: **General** (the team's
name and look, project description, statistics per person, delete or leave the team), **Members** (roles,
permissions, invite link), **Structure**, **Integrations** and **Activity** (log and AI changes). While proposals
from AIs are open, their number shows on the *Settings* menu item and on the *Activity* tab. Bottom left: edit
profile, light/dark theme, language, sign out; top left: switch team.

---

## 2. Accounts, teams and permissions

### Account

- Sign up with a **username** (3–24 characters: letters, digits, `_ . -`), optionally an email and a display name
  (up to 40 characters), password 8–200 characters. Sign in with your username **or** email; the sign-in lasts 30 days.
- Whether anyone may sign up is set by the server (`SIGNUP_MODE`): `open` = anyone, `invite` = only the very first
  account is free, after that only with a team's invite link.
- **Edit profile** (bottom left): display name, **profile picture** and color. The picture (PNG, JPEG, WebP or GIF)
  is scaled down to 256 pixels and cropped square from the center before it is uploaded; it appears everywhere the
  initials would otherwise show (members, tasks, comments, log, “is here” on a board). The color stays the color of
  your own cursor – and of your avatar, as long as no picture is set. *Remove image* brings the
  initials back.
- Theme: dark (default) or light, switchable in the user menu at the bottom left; that's also where you find
  **Reduce motion** (see below) and **Sign out**.
- **Privacy and legal notice:** If the server has set them (`PRIVACY_URL`, `IMPRINT_URL`, see Operations), the links
  appear at the bottom of the sign-in and sign-up page, on the invite page and in the user menu; they open
  in a new tab. Without the setting there are no links.
- **Language:** The app is available in English (default), German and Turkish. On your first visit it follows
  your browser's language settings. You can switch it on the sign-in page (above the form, on the right) and at any time
  in the user menu at the bottom left under **Language**; the browser remembers your choice. Server messages, the log
  and exports follow the same language. What was written in the team (notes, tasks, names) stays as it is;
  unchanged templates of the structure appear in the chosen language.
- **Not available (yet):** changing or resetting your password, changing your email or username, deleting your
  account, two-factor sign-in, signing in with Google & co.

### Reduce motion

Incuzio moves sparingly – only where motion shows what is happening:

- **New items** fade in briefly (notes pop up slightly) – including those that others or an AI create.
- **Tidying up and arranging:** Items glide to their new place, then the arrows fade in, and frames grow
  smoothly along. After tidying up the whole board, the view moves to the result.
- **Task board:** When someone else moves a card, it visibly flies into its new column, and its neighbors
  move up.
- **Panels and windows:** The Layers panel and the AI window slide open and closed, dialogs fade in. The details panel
  slides when it opens and closes; if you click another item, only its content changes.

If that's too much for you, turn on **Reduce motion** in the user menu at the bottom left: then everything jumps to
its place right away, and “Today” on the timeline jumps instead of gliding, too. The browser remembers your choice,
and it applies to all open tabs at once. If less motion is set in your operating system (Windows: *Animation effects*
off, macOS and iOS: *Reduce motion*, Android: *Remove animations*), the switch is already on and locked; the
menu says below it that your system setting causes this. In a tab that is in the background, nothing moves
anyway.

### Team

- An account can be in several teams. **Create team** on the start page; whoever creates it is the **Owner**.
- **Inviting:** copy the invite link under *Settings → Members*. Anyone who opens it can join (also right away with a
  new account). *Create new link* makes the old one invalid.
- **Name and look** (*Settings → General*, owners and admins): the team's name and its badge – an
  uploaded **image**, otherwise an **icon** from the selection on a **color**, otherwise the initials. The
  badge appears in the sidebar and in the team picker. Renaming is recorded in the log.
- **Roles in the team** (free to choose, up to 8 per person with 30 characters each, e.g. Programming, Design,
  Marketing, 2D art …): everyone maintains their own; admins and owners can also edit those of others. They serve as a
  hint about who does what, and as suggestions for labels on tasks.
- New members join the team as *Member*. Ownership of a team can't be transferred.

### Permissions

| Action | Member | Admin | Owner |
|---|:---:|:---:|:---:|
| Create and edit boards, everything on the board, maintain tasks and sprints (including deleting), comment, chat with Claude, export, view the knowledge graph | ✓ | ✓ | ✓ |
| Delete your own board (created by you) | ✓ | ✓ | ✓ |
| Delete any board | | ✓ | ✓ |
| Delete your own comments | ✓ | ✓ | ✓ |
| Delete other people's comments | | ✓ | ✓ |
| Delete your own Claude conversation | ✓ | ✓ | ✓ |
| Delete someone else's Claude conversation | | ✓ | ✓ |
| Create, read, download and rename reports, write the conclusion | ✓ | ✓ | ✓ |
| Delete your own reports (including those your own AI created) | ✓ | ✓ | ✓ |
| Delete other people's reports | | ✓ | ✓ |
| Rename the team, choose the team's image/icon/color, renew the invite link, turn statistics per person on/off | | ✓ | ✓ |
| Change the project description (“What it's about”) | | ✓ | ✓ |
| Connect your own AI, disconnect your own connections | ✓ | ✓ | ✓ |
| Disconnect other people's AI connections | | ✓ | ✓ |
| Integrations (Discord, API keys, Claude key) | | ✓ | ✓ |
| Remove members | | ✓ (not admins) | ✓ |
| Assign permissions (Admin/Member) | | | ✓ |
| Delete the team (deletes everything in it) | | | ✓ |

Anyone can leave a team – except the owner (who deletes the team instead). There is no administration across all
teams on the server.

AIs delete reports only via the API and only with delete permission; an AI using a person's account may not do
more than the person themselves. Claude in the board chat can't delete reports (section 30).

---

## 3. Boards and templates

Under **Boards** you find the team's boards as cards with a preview; above them are the current sprint and
your own open tasks. *New board*: first the **type** – **Canvas** (the infinite canvas that
sections 4 to 10 are about) or **Notebook** (pages of formatted text, section 32) –, then a name (up to
60 characters), a short description (up to 200), one of 9 colors, one of 37 icons and a **template**. The type can't
be changed later. Templates for canvases:

| Template | Content |
|---|---|
| Blank | empty canvas |
| Project plan | Frames *Goal & scope*, *Milestones* (with checklist), *Who does what*, *Risks*, *Open questions*, *Decisions* |
| Brainstorming | *Collect ideas*, *Group*, *Rate*, *Next steps* (with checklist) |
| Sprint planning | *Goals*, *Ideas*, *Blockers*, two retro frames, checklist *This week* |
| Moodboard | *Inspiration*, *Colors & style*, *Examples & role models*, *Own drafts* |
| Game design (for games) | *Vision & pitch*, *Core loop*, *Mechanics*, *Story & world*, *Characters*, *Open questions* |
| Level design (for games) | *Level overview*, *Layout sketches*, *Enemies & encounters*, *References* |

Notebooks have their own templates (*Blank*, *Ideas*, *Meetings*, section 32). Instead of a preview, their card
shows the number of pages and the first titles.

From the menu of a board card: edit (name, description, color, icon) and delete – **permanently**, with all
its content. On the board, a click on the name at the top left renames the board. A link with `?item=<item-ID>`
opens the board right at that item (that's how tasks, activity and Discord link to it).

---

## 4. The board: tools and items

### Moving and zooming

- The **mouse wheel** zooms (touchpad: two fingers pan, pinching or Ctrl + wheel zooms); **Space + drag**,
  the middle mouse button or the Pan tool (H) pan the canvas. On touch devices: two fingers to zoom
  and pan. Zoom from 4% to 600%.
- Bottom right: zoom out, zoom level (click = 100%), zoom in, **Show everything** (at most 125%),
  keyboard shortcuts help. Bottom left: Undo, Redo.
- The view of each board is remembered per browser.
- **Live:** At the top right you see the avatars of the others on the board, and their cursors move along. If the
  connection drops, a notice appears; your own changes are sent as soon as it's back.
- Also at the top right: **Tidy up**, **Layers**, **Export**, a link to the **Task board**, **Claude**.

### Toolbar (left)

| Tool | Key | What it does |
|---|---|---|
| Select | V | Select, drag and resize items; dragging on an empty canvas = multiple selection |
| Pan | H | Pan the canvas |
| Note | N | A click adds a sticky note (color selectable in the bar above it) |
| Text | T | A click adds a text; sizes S/M/L/XL |
| Checklist | C | List with entries you can check off and a progress bar |
| Shape | R | Drag out a rectangle, ellipse or diamond (with text inside) |
| Arrow | A | Drag an arrow; attaches to items |
| Line | L | like Arrow, without a head |
| Pen | P | Draw freehand; thickness selectable, **Highlighter** semi-transparent |
| Eraser | E | Wipe away freehand strokes and lines |
| Frame | F | Drag out a frame – a frame is a **group** (see section 5) |
| Table (ER model) | D | Add a database table (see section 7) |
| Upload files | – | File dialog |
| Link, video or image URL | – | Enter an address; it becomes a preview card, embed or image |

**Double-click on an empty canvas** adds a note. **Double-click on an item** edits it (text, title) or
opens an image in large view. **Enter** with exactly one item selected does the same.

### Kinds of items

| Kind | Description |
|---|---|
| Note | Sticky note with text in a pastel color; *Turn into a task* in the bar above it |
| Text | free text, size S (16) / M (24) / L (40) / XL (64); a text left empty disappears again |
| Checklist | title and entries; Enter = new entry, Backspace in an empty entry = delete |
| Shape | rectangle, ellipse, diamond with text, color |
| Arrow / Line | attached to items, straight or right-angled, with a label (via the details) |
| Drawing | freehand stroke or highlighter; pen widths 2 / 4 / 8 / 14 |
| Frame | group with title and color; everything inside belongs to it |
| Image | uploaded or via URL; a click opens the details, double-click to view it large |
| Video | uploaded (mp4, webm, ogg, mov) with a player; *Loop* can be toggled |
| File | any file as a card (audio too), downloadable |
| Link | preview card with the page's title, description and image |
| Embed | YouTube (including Shorts and YouTube Music), Vimeo, Spotify, Sketchfab, Figma, SoundCloud – loads only after an explicit click on *Load ‹provider›* (see below), then plays right there |
| Table | database table with fields, keys and relationships (ER model); the color can only be changed via the API/Claude |

### Adding media

- **Drag files in** (drag & drop), the file dialog or **Ctrl + V** (screenshots from the clipboard too).
- **Ctrl + V** checks in this order: files → items copied from Incuzio → `CREATE TABLE …` (becomes an ER model)
  → web address (becomes a link, embed or image) → other text (becomes a note).
- Several files at once land in rows of four. Maximum size per file: `MAX_UPLOAD_MB` (default 200 MB).
- **Embeds load only after a click.** Until then the item only shows a placeholder: the button *Load ‹provider›* and
  below it the notice that the provider gets data like your IP address when loading and can set cookies, and that the
  data can go to the USA, where authorities can access it and you have less legal protection than in the EU – with a
  link to the privacy policy if the server has one set (`PRIVACY_URL`). Neither opening the board nor double-click or
  Enter loads the content; only the button does. If the item is too small for the button and the whole notice, the
  placeholder only shows the button *Load ‹provider›…*, which first asks in a dialog with the whole notice. The button
  also asks first when the board is zoomed out so far that the notice is barely readable, or when the notice sticks out
  past the edge of the window. The click applies only to this item and until the page is reloaded. The YouTube
  thumbnail (`i.ytimg.com`) does appear before the click, though.

### Selection bar

A bar appears above the selection; what it shows depends on the selection:

- **Color**, for texts **font size**
- for arrows/lines: **Route with elbows** (right-angled ↔ straight), **Remove custom bends** (only if the arrow has some) and the **relationship menu** (ER model)
- for a frame: **Tidy up** (sort the content), for several objects **Group**, for frames **Ungroup**
- for tables: **Add field**, **Copy as SQL**
- for a note: **Turn into a task**; for images **View large**; for videos **Loop**; for files
  **Download**; for links **Open link**
- for several objects: **Align & arrange** (see section 5)
- for one item: **Details & thread** (right panel)
- **Export** the selection, **Bring to front**, **Send to back**, **Duplicate**, **Delete**

---

## 5. Selecting, groups, aligning

### Selecting

- A click selects, **Shift + click** adds/removes, dragging on an empty canvas selects everything the rectangle
  touches (frames only if they're completely inside). **Ctrl + A** selects everything.
- **Arrow keys** move by 1 px, with Shift by 10 px. While dragging, items snap to the edges and centers of others
  (guides, from 6 px away); holding **Ctrl** while dragging turns that off for a moment. Resize with the handles; images
  and videos keep their aspect ratio, with **Shift** it's free.
- **Delete**/Backspace deletes the selection; **Ctrl + Z / Ctrl + Y** (or Ctrl + Shift + Z) undo/redo –
  up to 300 steps, only your own changes and only until the page is reloaded. **There is no trash on the
  web:** deleted things only come back with Ctrl + Z (the trash is for deletions via the API/MCP).
- **Ctrl + C / Ctrl + X / Ctrl + V** copy, cut, paste (at the mouse position), **Ctrl + D** duplicates (offset by
  24 px).

### Groups = frames

A **frame is a group**: everything whose center lies in the frame belongs to it – including frames that lie
completely inside it (groups can be nested).

- A **click** on something in a frame selects the **whole group**; dragging moves it with its content.
- A **second click** (when the group is already selected) selects the **item inside**; **double-click** edits it directly.
- **Ctrl + click** selects an item in a group right away.
- **Esc** goes up one level from the item to the group; another Esc clears the selection.
- **Ctrl + G** puts a frame around the selection (= new group); anything that happens to lie inside the new frame
  belongs to it afterwards too (the app tells you). **Ctrl + Shift + G** ungroups: the frame disappears, the content stays.
- Deleting a frame deletes only the frame, not the content. Copying/duplicating a group takes the content along.
- A frame that is dragged over loose items takes them into the group.

### Align & arrange (multiple selection)

- **Align:** left, center, right, top, middle, bottom
- **Even out spacing:** distribute horizontally/vertically (from three objects)
- **Tidy up:** as a **Grid**, **Row** or **Column** with even spacing
- **As diagram** / **With colors**: diagram tidying for the selection only (section 6)

A selected group counts as **one object** – its content stays in the frame.

---

## 6. Arrows, diagrams and tidying up

### Arrows

- Drag with Arrow (A) or Line (L) from one item to another: the arrow **attaches** and moves along when
  the items are moved. The ends of a selected arrow can be attached elsewhere.
- **Straight** or **Elbow** (right-angled, runs around other items): choose it in the bar above when using the tool,
  toggle it with *Route with elbows* on a selected arrow. **Shift** while dragging a loose end
  snaps in 45° steps.
- **Color** via the selection bar, **label** as the title in the details. Dashed lines are so far only available
  via the API/MCP (`dashed`).

### Routing arrows yourself (your own bends)

A selected arrow shows a small blue handle in the middle of each segment.

- **Straight arrow:** Dragging the handle adds a **new bend** there. Bends have their own white handles for moving them;
  **double-click** on a bend removes it again. The bend snaps horizontally or vertically to the neighboring point
  (on an item, to its center) – **Ctrl** stops the snapping.
- **Right-angled arrow:** Dragging the handle **moves the whole segment** across its direction; the arrow stays
  right-angled. The first and last segments slide along the side of the item; if you go past it, the
  arrow gets a short stub. The segment snaps to the height of other corners (so one drag turns a Z into a
  straight line). **Double-click** on a handle sets the arrow back to automatic.
- **Drag the line itself:** An arrow that is attached at both ends can be grabbed right on its line – that works like
  the nearest handle.
- Your own bends **stay put** when the items are moved; only the ends move along. If you move the
  arrow together with its items (or on its own), the bends move along.
- **Remove custom bends** (button in the selection bar) or **Tidy up** route the arrow automatically again.

### Spacing between arrows

Automatically routed right-angled arrows **don't overlap**: if two arrows that have nothing to do with each other
run side by side, one moves aside until there are **24 points** of space between them (at 100% zoom that's about
6 mm; if there isn't enough room, at least half of that). Arrows with the **same target** (or the same start), on the
other hand, **merge** and share the last segment and the head – that reads as one arrow that
branches. The rule applies when drawing new arrows, when moving items and when tidying up. Arrows you routed
yourself stay as they are; the others avoid them.

### Tidy up (button top right)

The **Tidy up** button opens a menu with **Arrange** and **Arrange with colors**. If something is selected, only
the selection is arranged, otherwise the whole board.

- Everything connected by arrows becomes a **diagram** in layers in reading direction, nothing overlaps, the arrows
  run at right angles and no longer straight through boxes.
- Frames stay groups; if a flow switches back and forth between frames, they become **lanes** (swimlanes).
- Whatever isn't attached to any arrow (headings, images, loose notes) stays as it is and at most moves up as a whole
  so the spacing is right. Nothing is ever deleted; **Ctrl + Z** undoes everything.
- **With colors:** arrows that start from the same item get the same color; arrows that cross or
  run side by side get different ones (8 colors).
- A second run doesn't change anything anymore.

---

## 7. ER models (database design)

### Tables

- **Table** tool (key **D**), click on the canvas: a new table with the fields `id` (primary key) and
  `name`; the name can be edited right away.
- A table has a **name** and **fields** with a **data type**. When the table is selected, the name and fields can be
  edited directly: Enter in the name → type, Enter in the type → new field, Backspace in an empty name → delete the
  field, ✕ removes a field, *+ Add field* in the table or *Add field* in the selection bar appends one.
- **Keys:** a click on the key box at the left of the row switches *none → PK → FK → PK + FK*. Primary keys
  are underlined (key icon), foreign keys have a dashed underline (chain icon).
- You simply write **NOT NULL** and **UNIQUE** after the type (`VARCHAR(100) NOT NULL UNIQUE`); `PK`, `FK`,
  `NN`, `UQ` are understood too. They are shown as small abbreviations NN/UQ.

### Relationships

- An **arrow between two tables** automatically becomes a **relationship** (1 : n, right-angled, without an arrowhead).
  If you drag **from one field row to another field row**, the relationship attaches exactly to those fields and stays
  there, even when the fields are moved or reordered.
- **Relationship menu** (network icon in the selection bar of a selected line):
  - Presets **1:1**, **1:n**, **n:1**, **n:m**
  - each end separately: *exactly 1*, *0 or 1*, *1 or more*, *0 or more*, *many*
  - Notation: **Crow's foot**, **Chen** (“1”, “n”, “m” at the ends, the relationship's name in a diamond) or
    **(min,max)**
  - **Create foreign key:** adds a field `table_id` on the “many” side (type like the primary key,
    NOT NULL if mandatory, UNIQUE for 1:1) and attaches the relationship to the primary and foreign key
  - **Create junction table** (for n:m): a new table `a_b` with two foreign keys as a composite primary key,
    two 1:n relationships; the n:m line disappears
  - **Back to a plain arrow**
- You set the name of a relationship (e.g. “orders”) as the line's label.

### SQL

- **Paste SQL:** paste `CREATE TABLE …` statements (MySQL, PostgreSQL, SQLite, SQL Server in the usual forms) onto
  the board with **Ctrl + V** or via *Paste SQL* (in the bar of the Table tool). Recognized are columns with
  type, `PRIMARY KEY` (composite too), `NOT NULL`, `UNIQUE`, `REFERENCES`, `FOREIGN KEY … REFERENCES` and
  `ALTER TABLE … ADD FOREIGN KEY`. They become tables and relationships, arranged and placed in free space.
- **Copy as SQL:** writes `CREATE TABLE` statements for the selected tables to the clipboard – with
  foreign keys from the relationships, in an order databases accept (referenced tables first).
  n:m relationships without a junction table are listed below as a note.

---

## 8. Details, threads and linking tasks

Every item has a **details panel** on the right (selection bar → *Details & thread*; for images a click is enough):

- **Title**, **Description**, **Link** – for explanations, decisions, sources
- **Linked tasks:** link an existing task, create a new task right there, unlink
- **Thread:** comments on the item (Enter sends, up to 2,000 characters); delete your own comments (admins: all).
  Comments via the API appear as “<key name> (API)”.
- **Show in knowledge graph** (network icon at the top next to the title; not for arrows and sketches): opens the
  knowledge graph with this item selected – with everything attached to it (section 29).

Small counters on the item show how many comments and tasks it has and whether a link is set. The details
panel, the Claude chat and the Layers panel share the space on the right – whichever was opened last is visible.

The details panel also shows the **origin** at the top (who created it and who changed it last, the *Mark as
verified* button, section 20) and further down the **item type and fields** from the team's structure (section 19).

---

## 9. Layers panel and navigation

**Layers** button at the top right or key **O**:

- all items of the board as a **tree**: frames (groups) to expand, with their items inside, with a count;
  frames without a title are named after their largest heading
- **Click** on an entry selects the item and **flies there smoothly** (zoomed to fit)
- **Hovering** over it highlights the item on the board
- **Search** across titles, texts and descriptions (Enter jumps to the first match)
- **Double-click** on a frame renames it; *Expand all* / *Collapse all*
- Whatever you select on the board expands the panel and scrolls the entry into view
- The expanded state is remembered per board
- **Legend and filter by type:** At the top are the item types from the team's structure that occur on this board,
  with a count (e.g. *Module 12*, *Interface 4*). A click shows only items of that type; entries with a type carry
  its colored icon.

**Shift + 1** shows everything, **Ctrl + 0** sets the zoom to 100%, **Ctrl + Plus / Ctrl + Minus** zoom.

---

## 10. Export

**Export** button at the top right (whole board) or in the selection bar (only the selection; frames bring their
content along, arrows between selected items are added):

| Format | Content |
|---|---|
| PNG | image that looks like the board (large boards up to 16,000 px edge length) |
| PDF | one page in a fitting size, searchable text, clickable links |
| SVG | vector graphic with real text and embedded fonts |
| JSON | all items, connections, files and comments – enough to rebuild the board (there's no import in the app yet) |

The theme (light/dark) follows the interface. Limits: PNG up to 16,000 px edge length and 130 megapixels, PDF up to
14,400 pt page size. Via the API: `GET /api/v1/boards/:boardId/export?format=png|pdf|svg|json` with optional `ids` or `frame`
(only a selection), `theme=light|dark`, `scale` and `background`.

---

## 11. Task board and sprints

### Tasks

- **Columns:** Backlog → To do → In progress → Review → Done. Move cards between columns and within a column by
  **drag and drop**.
- **Quick add:** type a title in a column, press Enter. **New task** (with details): title, description, status,
  **Priority** (Low/Medium/High), **Label / role**, **Assignee**, **Due date**, **Effort**, **Sprint**,
  **Linked board**.
- **Effort in points:** 1, 2, 3, 5 or 8 – a rough size, as is usual with sprints, not hours. Clicking it again removes
  it. The card shows it as a small badge with a gauge icon, colored by size: 1 and 2 green, 3 blue, 5 orange, 8 red.
- **History:** every status change is recorded with the time and the person. This gives *started on* (the first change
  to In progress, Review or Done) and *done on* (the change to Done; if a task is reopened, the date disappears). Both
  appear at the bottom of the edit dialog. For tasks that were already done before the history existed, the date comes
  from the activity or – marked as “approx.” – from the last change. This is the basis for the statistics (section 23).
- **References to the board:** board items are attached to tasks as references (an image becomes the card image).
  *Show on board* jumps to the item, *Unlink* removes the link. Notes can be turned into a task with one click.
- **Filters:** by person (*All*, *Mine*, individual members) and by sprint (tabs *All*, *No sprint*, one per sprint;
  the page opens on the current sprint).
- **Cards** show an image (from a linked image reference), priority, label, due date (overdue in red), sprint, board,
  references and the avatar of the assignee.
- **Editing** a card opens all fields; you can also delete the task there (after confirming).

### Sprints

- **New sprint / Plan a sprint:** name, **Sprint goal**, start and end.
- Status: *Planned* → **Start sprint** → *Active* → **Complete** (reports how many tasks stayed open) →
  *Completed*; reopening or going back to planning is possible. A banner shows the time left and a
  **progress bar** (tasks done).
- **Plan first, then start:** when a sprint starts, Incuzio records which tasks are in it, and does the same when it is
  completed. From this, the sprint report shows what was planned, what was added and what was taken out (section 30).
  So assign the tasks while the sprint is still *Planned*, and only then start it. If a sprint is started without
  tasks – or created as active right away by an AI – there is no starting state.
- **Create sprint report** (“…” menu in the sprint banner) opens the dialog for a new report on this
  sprint.
- Deleting a sprint: the tasks stay, just without a sprint. Reports about the sprint are kept in full.

### Views: board, calendar, timeline

In the top right of the tasks area you switch between three views (the browser remembers your choice). The person
filter applies everywhere; the calendar and the timeline show all tasks, and sprints have their own lane there.

- **Board:** the columns as described above.
- **Calendar (month):** tasks on the day they are due (a dot in the status color, overdue ones outlined in red,
  done ones crossed out), **events** (milestones with a diamond, periods spanning several days) and the start/end of
  sprints. Month forward/back, **Today**.
  - **Dragging** a task or an event onto another day moves its date.
  - On the right, the **No date** list: open tasks without a due date – dragging one onto a day sets its due date,
    dragging it back into the list removes it.
  - **+** on a day: *Task due on this day* or *Event / milestone*. Double-clicking a day creates a task due on that
    day. More than four entries: *+n more* opens the list for that day.
- **Timeline:** everything with a date on one line, zoom *Weeks / Months / Quarters*, **Today** line.
  - Lanes: **Milestones & events**, **Sprints**, **Features**, **Tasks by due date** (with GitHub connected, also
    **Branches**; with several repos, the repo's short name comes before the branch, e.g.
    “api: qb-12-login”). Milestones draw a dashed line across all lanes.
  - **Features:** one bar per item of the type *Goal / feature* – from the first started task until all linked tasks
    are done (then with a check mark); features still in progress extend to today. The tooltip shows progress, effort
    and the done date; a click shows the item on the board. The lane appears as soon as a feature has a started or
    done task.
  - Hovering over a milestone: at the top it says *Until “…”: n open*; tasks after it and tasks already done
    fade out.
  - **Dragging** left/right moves tasks and events by whole days; a click opens them.

### Events (milestones and dates)

- **Event** (button at the top) or **+** in the calendar: **Title** (e.g. *Company founding*, *Game release*,
  *Product launch*, *Trade fair*), type **Milestone** (one day) or **Event / period** (with an optional *Until*),
  **Date**, **Color**, **Description**.
- For a milestone, the dialog shows **Due by then**: how many tasks are due by that day, how many of them are still
  open, and the list of the open ones.
- Editing and **Delete** are in the same dialog (after confirming; tasks are not affected). Adding, moving and
  deleting show up in the activity.

### Exporting tasks

**Export** (button at the top of the tasks area) downloads the tasks as a file – to share, print, analyze or file
away. The dialog takes over what you have currently filtered (sprint, person) and shows, before downloading, how many
tasks will end up in the file.

- **Format:**
  - **PDF** – for reading and printing (A4 landscape): the overview in tiles at the top, then *By person*, below that
    a table per group with number, title, label, sprint, board, assignee, priority, due date (overdue in red),
    effort and done date with the name.
  - **CSV** – for Excel and other spreadsheet apps: one row per task, semicolon as the separator, special characters
    such as umlauts come out right when you open it.
  - **TXT** – plain text with the same layout as the PDF, for email and chat.
  - **JSON** – for programs and AIs: selection, overview and all tasks in a fixed structure, timestamps as ISO text.
- **Which tasks:** *All*, *Open only* or *Done only*; plus **Assignee** (all, one person or *Unassigned*) and
  **Sprint** (all, one sprint or *No sprint*).
- **Group by:** *Status* (In progress first, then Review, To do, Backlog, and Done last), *Person* (at the very top,
  what isn't assigned to anyone yet) or *Sprint* (the current one first, tasks without a sprint last).
- **Include descriptions** can be turned off if you want to keep the list short.
- **Overview in every file:** total tasks, open, done, per status, unassigned, overdue, effort in points (open and
  done) and – unless *Statistics per person* is turned off in the team – the *By person* table with open and done
  tasks per member.
- **Who completed it:** for done tasks, the date and the name from the history are shown – including an AI
  (“Claude (Anna)”). For started tasks it says *in progress since*.
- **For AIs:** the same overview via REST (`GET /api/v1/tasks/export`, all four formats) and via MCP
  (`incuzio_export_tasks`, as text, CSV or JSON).

---

## 12. Activity

The **Activity** section (under *Settings*) has two tabs: **Log** – who did what – and **AI changes** –
what AIs changed, to accept or revert ([section 22](#22-ai-changes-proposals-accept-revert)).
While proposals from AIs are open, their number appears on the *Settings* menu item and on the tab.

The **Log** shows who did what – grouped by day and filterable by type: **Tasks**,
**Sprints**, **Comments**, **Boards**, **Board changes**, **Team**. Actions via the API appear as
“<key name> (API)”, actions by Claude as “Claude (for …)”.

- **Recorded:** members joined/left/removed; boards created/deleted; tasks created, moved, completed, assigned,
  linked, changed, deleted; sprints created, started, completed; reports created and deleted, and the first conclusion
  on a report (under *Tasks*); comments;
  board changes **bundled** (“added 7 items” – after 25 s of quiet, at the latest after 120 s); uploads via
  the API.
- **Not recorded:** among other things, renames, deleted sprints and comments, permission changes.
- About the last 3,000 entries per team are kept.

---

## 13. Claude in the board chat

In the top right of the board, **Claude** opens a chat. Everyone on the board can read along and write too; the reply
appears live.

- **Setup:** an admin enters an Anthropic API key under *Settings → Integrations → Claude on the board*
  (`sk-ant-…`, *Check & save*; later you can test, replace or remove it) and picks the model (Claude Opus 5.5 –
  default, Sonnet 5.5, Haiku 5.5). The page shows the usage of the last 30 days. Billing goes through the
  Anthropic account the key belongs to. The key is stored encrypted (AES-256-GCM) in the database. Without a team key,
  the server key `ANTHROPIC_API_KEY` applies, if it is set.
- **Several conversations** per board (picker at the top of the chat, the 40 newest; title = first line;
  *New conversation*). Whoever started a conversation and admins may delete it. A reply in progress can be stopped.
- Every message automatically comes with context: who is writing, the time, team, board and the current selection
  (up to 40 items). Claude replies in the language of the message.
- **Reference:** whatever is selected before you write goes along as a reference (“turn these notes into tasks”).
- **Claude can:** read the board and tasks, look at images (PNG, JPEG, GIF, WebP up to 7 MB; at most 20 images or
  24 MB per conversation), create items (with title, description, link), change, move, arrange and connect them,
  draw diagrams and ER models, tidy up (also with colors), form groups, create/change tasks and link them to
  items, create sprints, analyze the activity, create and read reports and write a conclusion into them
  (“Create the sprint report and write a conclusion”).
- **In the notebook** the chat sits next to the page. Claude knows which page is open (“summarize this page”),
  reads, searches and writes pages (new pages, append or replace text) and links tasks to pages
  (section 32).
- **Claude can't:** delete (a misunderstanding in the chat shouldn't destroy any work – reports included),
  comment, create boards, upload files or fetch them from web addresses, open videos and other files.
- Tools in the chat (41): `get_briefing`, `search_items`, `get_overview`, `read_board`, `get_item`,
  `get_knowledge_graph`, `get_structure`, `view_image`, `create_items`, `update_items`, `move_items`,
  `arrange_items`, `create_diagram`, `tidy_board`, `group_items`, `create_er_model`, `list_tasks`, `create_tasks`,
  `update_tasks`, `save_sprint`, `list_timeline`, `save_events`, `get_activity`, `get_stats`, `mark_working`,
  `end_working`, `lookup_file`, `get_code_map`, `list_code`, `read_code`, `list_repos`, `update_repo`,
  `list_reports`, `get_report`, `create_report`, `update_report`, `list_pages`, `read_page`, `search_pages`,
  `create_pages`, `update_page`.
- Limits: messages up to 8,000 characters, 40 messages per person in 10 minutes, at most 3 replies at the same time
  per team, up to 24 tool steps per reply.
- **Privacy:** chat messages and the board content that Claude reads for them are sent to Anthropic.

---

## 14. Integrations: API keys, MCP, Discord

Everyone can see the **Integrations** page (under *Settings*). **Connect your AI** is there for every person; only
owners and admins set up Claude on the board, Discord and API keys.

### Connect your AI (your own AI access)

Every person can connect their own AI (Claude Code, Codex, claude.ai, Cursor …) with their **own account** – without
a key. The AI then works with the permissions of its human, and the activity shows “Claude (Anna)”.

- **Claude Code with plugin (recommended):** on your own server, set the address first, otherwise the plugin connects
  to the hosted instance `https://app.incuzio.com`: `export INCUZIO_URL=https://incuzio.example.com`
  (PowerShell: `$env:INCUZIO_URL = "https://incuzio.example.com"`), without `/mcp` at the end, and start Claude Code
  from that terminal. To make it permanent, put the line in your shell profile (more on this in
  [`claude-plugin/README.md`](../claude-plugin/README.md#server-address)). The *Integrations* page shows the line
  with the right address, ready to copy. Then, in the repo's folder, run
  `claude plugin marketplace add IboKrb/incuzio` and
  `claude plugin install incuzio@incuzio --scope project`, then in Claude Code `/mcp` → *plugin:incuzio:incuzio* →
  *Authenticate*. At the start of every session, the plugin tells Claude to fetch the briefing and, before making
  changes, to look up what a file belongs to. On top of that come four commands: `/incuzio:landkarte` (draw the repo's
  code map onto the board), `/incuzio:ablauf` (draw a process or a tour as a flow you can play),
  `/incuzio:projektkarte` (generate `PROJECT_MAP.md` in the repo) and `/incuzio:abschluss`
  (write back what changed and what was learned). `--scope project` turns it on for this repo only.
  The source is in the `claude-plugin/` folder of this project.
- **Claude Code without plugin:** run `claude mcp add --transport http incuzio https://incuzio.example.com/mcp`
  once, then in Claude Code `/mcp` → *incuzio* → *Authenticate*. The browser opens.
- **Codex (OpenAI):** `codex mcp add incuzio --url https://incuzio.example.com/mcp`, then `codex mcp login incuzio` –
  the browser opens. So that Codex uses the board on its own, the template `codex/AGENTS.md` goes into the root folder
  of the repo as `AGENTS.md` (in the app: *Copy AGENTS.md template*). Step by step:
  [`CODEX.md`](CODEX.md). The activity then shows “Codex (Anna)”.
- **claude.ai:** Settings → Connectors → *Add custom connector* → address `https://incuzio.example.com/mcp`.
- **In the browser** (page “… wants to work with your Incuzio account”): pick the team, optionally tick **May delete
  items** (off by default), *Allow*. At the bottom it says where you'll be taken back to afterwards – for Claude Code
  “to this device (localhost)”. If you're not signed in, you sign in first.
- **A connection applies to one team.** For a second team, you connect the AI a second time.
- **Under Integrations** you see your own connections with “last active”, the *May delete* toggle and *Disconnect*.
  Admins also see other people's connections and can disconnect them. Disconnecting takes effect immediately; what
  the AI created stays.
- If someone leaves the team, their AI's access ends automatically.
- Technical: OAuth 2.1 following the MCP specification (registration, PKCE, access tokens valid for 1 hour, automatic
  renewal; you only have to sign in again after 60 days without use). Only hashes are stored. Connecting,
  disconnecting and the delete permission appear in the activity.

### Project briefing for AIs

So that an AI can get going without asking questions, there is the **briefing**: one call returns an overview of the
whole project, compact enough that no AI has to read large boards in full.

- **Contents:** project description, current goal (current sprint, next milestone, goals/features in progress),
  architecture (items per type from the structure, e.g. apps, modules, interfaces), open and settled
  decisions, terms, rules and notes, all boards with their frames, and the latest changes.
- **Review state:** every entry says *verified*, *unverified (AI)*, *changed since verification* or
  *verification outdated*, with a count of everything at the top.
- **Project description:** owners and admins enter a few sentences under **Settings → General → What it's about**:
  what you are building, for whom, with what. It comes at the very top of the briefing.
- **Summaries:** the description of a frame (details panel) is its summary. The briefing
  shows it, names frames without a summary and points out when the content has changed since the summary was
  written. AIs are asked to write missing summaries.
- **Retrieving it:** MCP `incuzio_get_briefing` (Claude in the board chat has it too), REST `GET /api/v1/briefing`
  (JSON, with `?format=text` as Markdown). Also `incuzio_search_items` or `GET /api/v1/search` (search across all
  boards by text, type and status) and `incuzio_get_item`, which now also names an item's connections and
  its frame.
- **Relationships:** `incuzio_get_knowledge_graph` or `GET /api/v1/graph` shows how the building blocks of all boards
  are connected through their arrows – as an overview, around one item or as a path between two (section 29).
- **File → building block:** `incuzio_lookup_file` or `GET /api/v1/lookup?path=…` looks up files from the code via
  the fields of the type *Code reference* (such as *Code path* on modules, several paths separated by commas, folders
  with `/` at the end): the building block, its frame, connections, the rules and decisions for it, open tasks and who
  is working there right now. Absolute paths work too. With several repos, the path names the repo
  (`api:server/auth.ts`), or `repo` applies to all paths that don't name one (section 31).
- **Project map for the repo:** `incuzio_get_project_map` or `GET /api/v1/project-map` returns `PROJECT_MAP.md`:
  the briefing plus a “File → building block” table. The file is only generated, never edited by hand. With `repo`
  it contains only the references into that repo – the right file for exactly that repo; without `repo`, all
  references, with a *Repo* column if there are several repos.

### API keys

- *New key* with a name (up to 40 characters, e.g. “Build bot”) – the key (`qb_` + 40 characters) is shown
  **only once**; after that you only see its beginning and when it was last used. At most 20 keys per team.
  A key belongs to the team and has access to all of the team's boards, tasks and sprints.
- **May delete** is **off** by default. Only with this toggle may the key delete items; deleted items
  stay **in the board's trash for 30 days** and can be restored. A key can also delete reports only with
  this toggle – there for good, without a trash. The API can't delete boards, tasks, sprints and
  comments.
- Keys can be **removed** at any time (they become invalid immediately). The page shows examples with your own key,
  ready to copy (curl, Claude Code, MCP configuration).

### REST API

- Base: `https://incuzio.example.com/api/v1`, authentication with `Authorization: Bearer qb_…` (or the header
  `X-API-Key: qb_…`), at most 240 requests per minute per key.
- Fetching from web addresses (file from URL) only goes to public addresses over http/https on port 80/443; the
  server rejects internal addresses and redirects to them.
- Self-description without a key: `GET /api/v1/endpoints` (all endpoints with description, parameters, curl example,
  example response) and `GET /api/v1/openapi.json` (OpenAPI 3.1).
- Full reference: [`API.md`](../API.md).

### MCP (Model Context Protocol)

- Address `https://incuzio.example.com/mcp`, Streamable HTTP (stateless). Authentication either with your own account
  (OAuth, see *Connect your AI*) or with a team key as a Bearer header.
- All tools start with `incuzio_`; the server sends a working guide along when you connect.
- Setup, e.g. in Claude Code:
  `claude mcp add --transport http incuzio https://incuzio.example.com/mcp --header "Authorization: Bearer qb_…"`
  or as JSON (`mcpServers` with `type: "http"`, `url`, `headers`); clients without HTTP support via `mcp-remote`.
- Full reference with all tools and parameters: [`MCP.md`](../MCP.md).

**What an agent can do via API/MCP** (a selection – details in API.md/MCP.md):

| Area | Capabilities |
|---|---|
| Getting oriented | Overview of the team, boards, members, sprints; **map** of a board (frames with their content, free space, also as text); read and search items; one item with its comments and linked tasks; view images; **knowledge graph** (overview, surroundings of an item, path between two) |
| Creating | Notes, texts, checklists, frames, shapes, links – with **title, description, link** – anywhere, in a frame or **next to** an item (`rightOf`, `leftOf`, `above`, `below`), including connections |
| Diagrams | whole flows, user flows, architectures from nodes and edges with automatic layout (groups, lanes) |
| ER models | tables with columns and keys, or straight from SQL; relationships with cardinality; change columns and cardinality later |
| Changing | text, title, description, link, color, checklist entries, size, position; table name and fields |
| Arranging | move (next to an item, into a frame, by an offset), arrange (grid/row/column), **tidy up** (also with colors), form **groups** |
| Connections | draw, reattach, label, dashed, straight/right-angled, **your own bends** (`bends`), cardinality (ER) |
| Files | upload (REST, multipart), fetch from a web address (up to 50 MB), download |
| Comments | comment on items |
| Tasks | read (with linked items), create (linked to items), change, **link/unlink items afterwards** |
| Sprints | create, change, start, complete |
| Notebooks | create a notebook (`kind: notebook`), list pages, read them (also as Markdown), search, create (with subpages in one go), change or extend (`append`, `prepend`) with protection against overwriting other people's changes (`if_version`), move, delete (only with permission), restore |
| Reports | create a sprint report, weekly status and project status, list and read earlier ones (Markdown or raw data as JSON, via REST also as PDF), rename, **write a conclusion**, delete (only with permission) |
| Boards | create, rename |
| Export | board or selection as PNG, PDF, SVG, JSON |
| Trash | delete (only with permission), view the trash, restore |
| Activity | read the log |

### Discord

Enter a webhook under *Discord notifications* (only real `https://discord.com/api/webhooks/…` addresses; after that
it is only shown shortened) and choose what gets reported: tasks, sprints, comments, boards, team (on by default)
and changes on the board (off by default). What gets reported is what also appears in the activity, with an
“Open in Incuzio” link. *Send test message* sends a sample message. There are no other integrations.

---

## 15. All keyboard shortcuts

| Key | What it does |
|---|---|
| V · H · N · T · C · R · A · L · P · E · F · D | Tools: Select, Pan, Note, Text, Checklist, Shape, Arrow, Line, Pen, Eraser, Frame, Table |
| O | Layers panel on/off |
| Double-click (empty canvas) | New note |
| Double-click (item) / Enter | Edit or open |
| Click inside a frame | Selects the whole group – click again for the item inside |
| Ctrl + click | Select an item inside a group directly |
| Shift + click | Add to / remove from the selection |
| Esc | Stop editing → from item to group → clear the selection; also closes the large view and switches to Select |
| Del / Backspace | Delete selection |
| Arrow keys | Move 1 px (with Shift 10 px) |
| Ctrl + Z · Ctrl + Y · Ctrl + Shift + Z | Undo · redo · redo |
| Ctrl + A | Select all |
| Ctrl + C · Ctrl + X · Ctrl + V | Copy · cut · paste (also images, links, text, SQL) |
| Ctrl + D | Duplicate |
| Ctrl + G · Ctrl + Shift + G | Group · ungroup |
| Ctrl while dragging | Turn off snapping for a moment |
| Shift while dragging an arrow | Arrow in 45° steps (loose ends) |
| Shift + 1 | Show everything |
| Ctrl + 0 · Ctrl + Plus · Ctrl + Minus | Zoom 100% · zoom in · zoom out |
| Mouse wheel · Space + drag · middle mouse button | Zoom · pan the canvas · pan the canvas |
| Enter in single-line fields | Done or next entry (titles, checklist entries, table fields) |
| Enter in notes and texts | New line; finish with Esc or a click outside |
| Knowledge graph: + · − · 0 | Zoom in · zoom out · show everything |
| Knowledge graph: arrow keys | Pan the canvas (in the search: choose a result) |
| Knowledge graph: Enter · double-click | Open the selected item on the board (in the search: take the result) |
| Knowledge graph: Shift + click | Path from the selected item to the clicked item |
| Knowledge graph: Esc | First close the path, then clear the selection |
| New report: Enter (in the title or in the sprint selection) · Ctrl + Enter (in the conclusion) | Create report |
| Report, editing the conclusion: Ctrl + Enter · Esc | Save the conclusion · cancel editing (the change is discarded) |
| Notebook: Ctrl + S · Ctrl + K | Save right away · insert link |
| Notebook: `#` `##` `###` · `-` `*` · `1.` · `[]` · `>` · ```` ``` ```` + Space at the start of a line | Heading 1–3 · bulleted list · numbered list · checklist · quote · code block |
| Notebook: Tab · Shift + Tab (in a list) | Indent item · outdent item |
| Notebook: Tab · Shift + Tab · Enter (in a table) | Next cell · previous cell · cell below (in the last row, each one adds a new row) |
| Notebook: Ctrl + click on a link | Open the link (`[[Title]]` of a missing page creates it) |

(On a Mac, use Cmd instead of Ctrl in each case.)

---

## 16. Limits and constraints

| What | Limit |
|---|---|
| Items per board | 8,000 |
| Data of one item | 400 KB |
| Live connection | 2,000 changes per message, 4 MB per message |
| Boards via the API | 200 per team |
| API keys | 20 per team |
| Roles in the team | 8 per person, 30 characters each |
| Comment | 2,000 characters |
| Link previews (app) | 120 per person in 10 minutes |
| File upload | `MAX_UPLOAD_MB`, default 200 MB |
| File from a web address (API/MCP) | 50 MB, 45 s, 30 fetches per minute and key; public addresses only (ports 80/443) |
| REST API | 240 requests per minute and key |
| Export via the API (boards, tasks, reports as Markdown or PDF) | 20 per minute and key in total (in the app 30 per minute and person for each kind) |
| Claude chat | 40 messages per person in 10 minutes; images up to 7 MB, 20 images or 24 MB per conversation |
| Signing in | 30 attempts per 10 minutes and IP address, 10 per account |
| Signing up | 15 per hour and IP address |
| Trash (API/MCP deletions only) | 30 days, cleaned up every 6 hours |
| Undo on the web | 300 steps, only your own, until you reload |
| Texts via the API | Content 4,000 characters; description 5,000 characters when creating, 4,000 when updating; title 200 |
| Knowledge graph | App up to 5,000 items (the most connected first); API/MCP default 200, at most 2,000 per request; neighborhood 1–3 steps; path at most 8 steps; REST `/graph` 30 requests per minute and key; “same name” only for names of 3 characters or more that occur at most 8 times |
| Repos in the project (GitHub) | `GITHUB_MAX_REPOS`, default 12; short name 2–30 characters (lowercase letters, digits, `-`, `_`), description 200 characters; up to 8 earlier names remembered per repo |
| Code maps | `CODEMAP_BUILD_SLOTS` maps are scanned at the same time (default 2), more have to wait; after a push, a map is only rescanned if someone has looked at it in the last 14 days; branch maps: 6 per repo, 12 per team |
| Several repos | Search “in all repos”: at most 8 repos, 12 hits per kind per repo; branch sync with GitHub at most 4 repos at once, each repo at most once per minute |
| Notebooks | 1,000 pages per notebook, three levels; title 200 characters, text 100,000 characters; 60 new pages per minute and person or key; via API/MCP create at most 20 pages at once and delete at most 50; search default 30, at most 100 results; 50 earlier versions per page; trash 30 days; AI tools return at most 40,000 characters at once |
| Reports | 500 per team; title 120 characters, conclusion 4,000 characters; 20 new per minute and person or key; weekly status at most two years back; in a report at most 300 tasks per list, 100 changes in the sprint, 12 log entries, 30 decisions of the week or 15 open ones, 5 dates, 10 goals/features; via the API delete at most 20 at once, lists 1–100 reports per request (default 30) |

---

## 17. Data model

### Items

Every item on a board is stored as an **Item**:

```json
{ "id": "Nt5wQ8rLp2Xc", "type": "note", "x": 120, "y": 80, "w": 200, "h": 160, "z": 12, "data": { … } }
```

- `x`, `y` = top-left corner in board pixels (y grows downward), `w`, `h` = size, `z` = layer (frames always lie
  behind everything else).
- Changes travel live as small operations over the WebSocket: `put` (new/replace), `patch` (change fields),
  `del` (delete); the server checks, stores and distributes them.

**Common fields in `data`:** `title` (title in the details; for frames/checklists the heading), `desc`
(description), `link` (stored link), `cc` (number of comments), `tc` (number of linked tasks),
`via` (`claude` or `api`, if created that way), from the structure `role` (ID of the item type), `props` (fields
by field ID), `state` (ID of the status), for lines `rel` (ID of the connection type), plus `verified`
(`{ by, name, at }` – who verified it and when) and `aiEdit` (time of the last content change by an AI).

Outside `data`, the database keeps `content_at`, `content_by` and `content_actor` for each item: when and
by whom the **content** was last changed (moving, size and arrow paths don't count). `content_at` is the
**version** that AIs send along as `if_version`.

| Type | Fields in `data` |
|---|---|
| `note` | `text`, `color` (pastel: yellow, orange, red, pink, purple, blue, teal, green, gray) |
| `text` | `text`, `size` (16/24/40/64 …), `color` (`auto` or a hue) |
| `shape` | `kind` (`rect`, `ellipse`, `diamond`), `text`, `color` |
| `checklist` | `title`, `items` (`[{ id, text, done }]`) |
| `frame` | `title`, `color` |
| `line` | `a`, `b` (ends relative to x/y), `from`, `to` (IDs of attached items), `arrow`, `color`, `width`, `dash`, `title` (label), `route` (`elbow` = right-angled), `pts` (corner points, relative), `bends` (bends you set yourself, x/y alternating, relative to the line's x/y; the API and MCP take and return them in board coordinates), `flow`, `bend` |
| `line` as an ER relationship | additionally `cardA`, `cardB` (`one`, `zero-one`, `one-many`, `zero-many`, `many` – the end at `from` or `to`), `notation` (`crow`, `chen`, `minmax`), `fromField`, `toField` (IDs of the fields whose row the relationship attaches to) |
| `entity` | `name`, `color`, `fields` (`[{ id, name, type, pk?, fk?, nn?, uq?, ref? }]` – `ref` = “table.field”) |
| `draw` | `pts` (points), `color`, `size`, `marker` (highlighter) |
| `image` | `fileId` (upload) or `src` (web address), `name`, `mime` |
| `video` | `fileId`, `name`, `loop` |
| `file` | `fileId`, `name`, `mime`, `size` |
| `link` | `url`, `title`, `description`, `image`, `site` (preview) |
| `embed` | `url`, `provider` (`youtube`, `vimeo`, `spotify`, `sketchfab`, `figma`, `soundcloud`), `key`, `title` |

**Groups** are not separate records: an item belongs to the group of the smallest frame that contains its center;
a frame belongs to a larger one if it lies completely inside it.

The **knowledge graph** stores nothing; it is built from items and arrows on every request (node ID
`boardId:itemId`, because item IDs are only unique within a board). The trash never counts.

### Tasks and sprints

- **Task:** `title`, `description`, `status` (`backlog`, `todo`, `doing`, `review`, `done`), `priority` (`low`,
  `medium`, `high`), `label`, `assignee` (username), `dueDate` (YYYY-MM-DD), `effort` (1, 2, 3, 5, 8 or empty),
  `startedAt` and `doneAt` (timestamps set by the server; `doneAtGuessed` if filled in afterwards), `sprint`,
  linked board and **references** to board items (board + item ID).
- **Task history:** table `task_history` – for each status change `from_status`, `to_status`, person (`user_id`,
  `actor`) and time.
- **Structure:** table `structures` – for each team the structure as JSON (item types, connection types, statuses)
  with `version`. If the row is missing, the *Software project* template applies.
- **Sprint:** `name`, `goal`, `startDate`, `endDate`, `status` (`planned`, `active`, `done`).
- **Event (timeline):** `title` (≤120), `kind` (`milestone` = one day, `event` = date/period),
  `date` and optionally `endDate` (YYYY-MM-DD, the end not before the start), `color` (hue), `description` (≤2000).
  REST: `GET /api/v1/timeline`, `GET/POST /api/v1/events`, `PATCH /api/v1/events/:id`,
  `DELETE /api/v1/events/:id` (only with delete permission). MCP: `incuzio_list_timeline`,
  `incuzio_save_events`, `incuzio_delete_events` (only with delete permission). Claude in the chat: reads and
  adds, doesn't delete.

### GitHub and several repos

- **Repos:** table `github_repos` – for each shared repo its name, default branch, file list and which GitHub account
  it comes from. Settings per repo in `github_repo_settings`: short name (`alias`), `role`, `about` (one sentence),
  `active` (belongs to the project), `ai_access` (AIs may read it) and `former_names` (earlier names, so that old
  references still match). The main repo is stored as `primary_repo_id` in `github_installs`, further GitHub accounts
  in a table of their own.
- **Branches, changes, maps** are tied to `repo_id` row by row. If a repo leaves the project (deselected, account
  removed, no longer shared on GitHub), these rows stay and are hidden when reading; if the repo comes back, they are
  there again. Only **Disconnect** forgets everything.
- **Code references** are still stored as text in fields of the type *Code reference* – with several repos optionally
  prefixed with the short name (`api:server/auth.ts`). Code cards store the path in `data.code` and the full name of
  the repo in `data.code.repo` (`studio/api`); Incuzio reads this field and looks for the path there first if the path
  itself doesn't name a repo.
- **Choice values of the templates** are stored identifiers (in German, such as `entschieden`, `Kritisch`); they are
  shown in the reader's language (section 19).

### Reports

- **Report:** table `reports` – for each report `kind` (`sprint`, `weekly`, `project`), `title` (empty = automatic
  title in the reader's language), `note` (conclusion, Markdown) with `note_by` and `note_at`, `params` (the resolved
  settings: sprint ID, Monday of the week, time zone), `period_from`/`period_to` (YYYY-MM-DD), `sprint_id`,
  `created_by` (user ID; empty for a team key), `actor` (a name such as “Anna”, “Claude (Anna)” or
  “Build-Bot (API)”), `via` (`app`, `chat` = Claude in the board chat, `api`) and `facts`.
- **Facts** (`facts`): the data frozen at creation, as JSON with version number `v` – only numbers, days, titles,
  names and identifiers such as `doing`, no ready-made sentences. They are never recalculated. Headings, sentences and
  date format are only produced when the report is displayed or downloaded, in the reader's language.
- **Sprint snapshots:** table `sprint_snapshots` – at most two rows per sprint, `phase` `start` (when the sprint is
  started, only if it has tasks at that point; a second start doesn't overwrite it) and `end` (when it is completed;
  completing it again replaces it; if the sprint has no tasks at that point, `end` is dropped, including an older one).
  `tasks` is the list of tasks in the sprint (ID, number, title,
  status, effort, ID of the assignee, done on). Back to planning deletes both.
- **What disappears with what:** If a team is deleted, its reports and snapshots go with it. If a sprint is
  deleted, its snapshots disappear; reports about it stay complete, because their facts contain the name, goal,
  period and tasks themselves. Deleted tasks stay in old reports (section 30).
- REST: `GET/POST /api/v1/reports`, `GET/PATCH/DELETE /api/v1/reports/:id` (`?format=json|md|pdf` when reading;
  deleting only with delete permission). MCP: `incuzio_list_reports`, `incuzio_get_report`, `incuzio_create_report`,
  `incuzio_update_report`, `incuzio_delete_reports` (only with delete permission).

### Notebooks

- **Kind of board:** column `kind` in `boards` – `canvas` (default, also for all older boards) or `notebook`.
- **Page:** table `pages` – `title`, `body` (the text as Markdown), `parent_id` (parent page, empty = top
  level), `position` (order among siblings), `version` (goes up with every change to the title or text; the basis
  for `if_version`), `created_by`, `content_by`/`content_actor`/`content_ai` (who wrote last and whether that was an
  AI). Deleted pages carry `deleted_at`, `deleted_by` and `deleted_batch` (what was deleted in one go comes back
  together) and are gone for good after 30 days.
- **Earlier versions:** table `page_versions` – title, text, who and when; the last 50 per page.
- **Tasks on pages** are stored in the same table `task_refs` as tasks on items (`item_id` = ID of the page).
- REST: `GET/POST /api/v1/boards/:boardId/pages`, `GET/PATCH/DELETE /api/v1/boards/:boardId/pages/:pageId`,
  `POST /api/v1/boards/:boardId/pages/:pageId/restore`, `GET /api/v1/pages/search`. MCP: `incuzio_list_pages`,
  `incuzio_read_page`, `incuzio_search_pages`, `incuzio_create_pages`, `incuzio_update_page`, `incuzio_delete_pages`
  (only with delete permission), `incuzio_restore_page`.

---

## 18. Operations

- Runs as a single Node.js process (Express, WebSocket, SQLite via `node:sqlite`), on port 3000 in the Docker image.
  The image is built from the `Dockerfile` in the repo. Where and how you start it is up to you (Docker, Coolify, …);
  the only important thing is a **persistent volume on `/data`**, otherwise the data is gone after the next restart.
- **Settings** come as environment variables (table below) – enter them at your hosting provider. A template with
  explanations is in `.env.example`.
- **Data** lives in `DATA_DIR` (`/data` in the container): `incuzio.db` (SQLite including `-wal`/`-shm`; older
  installations with `questboard.db` keep working), `uploads/` and `secret.key` (key for stored
  credentials). On startup, the server names the database file it uses. If both `incuzio.db` and `questboard.db`
  are there, it takes `incuzio.db` and warns that `questboard.db` is not used.
- **Backup:** back up the whole data folder.
- **Health check:** `GET /healthz`.

| Environment variable | Default | Meaning |
|---|---|---|
| `PORT` | 4700 (Docker 3000) | Port |
| `DATA_DIR` | `./data` (Docker `/data`) | Database and uploads |
| `SIGNUP_MODE` | `open` | `open` or `invite` (only the first account is free, after that by invitation) |
| `MAX_UPLOAD_MB` | 200 | Maximum size per upload |
| `PUBLIC_URL` | automatic | public address for links in Discord and API responses |
| `PRIVACY_URL` | empty (no link) | optional: address of the privacy policy (only `http`/`https`, otherwise ignored with a warning at startup). The app links to it on sign-in, sign-up, invitation, in the user menu and on the placeholder of embeds |
| `IMPRINT_URL` | empty (no link) | optional: address of the legal notice (imprint) (only `http`/`https`). Appears next to the privacy link on sign-in, invitation and in the user menu. With `HOMEPAGE_HOSTS`, `/imprint` and `/impressum` on the homepage also redirect there (without `IMPRINT_URL`: 404) |
| `ANTHROPIC_API_KEY` | – | Claude key for all teams (a team key takes precedence) |
| `SECRET_KEY` | – | Secret for the encryption; otherwise `secret.key` in the data folder |
| `GITHUB_APP_…`, `GITHUB_WEBHOOK_SECRET` | – | GitHub connection (six values, optional) – see [GITHUB-SETUP.md](GITHUB-SETUP.md) |
| `GITHUB_MAX_REPOS` | 12 | optional: the maximum number of repos that can belong to a project (section 31) |
| `CODEMAP_BUILD_SLOTS` | 2 | optional: how many code maps the server scans at the same time; more have to wait |
| `HOMEPAGE_HOSTS` | empty (off) | optional: host names, separated by commas, that show the homepage from `site/` instead of the app (e.g. `incuzio.com,www.incuzio.com`). There, `/privacy` and `/datenschutz` show the privacy policy; `/imprint` and `/impressum` lead to `IMPRINT_URL`. Usually not needed for your own server |
| `APP_URL` | empty | only with `HOMEPAGE_HOSTS`: where all other paths of these host names redirect to, e.g. `https://app.incuzio.com`. If it is not set, they respond with 404 |
| `NODE_ENV` | – | `production` in the container |

Local development: `npm install`, `npm run dev` (http://localhost:4700). Checks: `npm run typecheck`, `npm test`.
`npm run docs` regenerates `API.md`, `MCP.md` and `codex/AGENTS.md` (don't edit them by hand).

**Mobile:** On narrow screens (below about 920 / 860 / 700 px), the toolbar moves to the bottom and the
panels on the right become sheets that open from the bottom; zoom with two fingers.
The interface is in English, German and Turkish.

---

## 19. The team's structure (item types)

The structure is a team's **shared vocabulary** – for people and for AIs. It defines which **types**
of items exist (e.g. *Module*, *Interface*, *Decision*), which **fields** they have, what
**connections** are called (e.g. *calls*) and which **statuses** exist (e.g. *planned*, *done*). That way
ten people and ten AIs label their project map the same way.

### Setting it up (Settings → Structure)

- Every team starts with the **Software project** template: App, Module, Interface, Data store, Flow,
  Decision, Goal / feature, Term, Hint; connections *calls*, *reads / writes*, *depends on*,
  *part of*, *triggers*, *replaces*; statuses *planned*, *in progress*, *done*, *outdated*.
- More templates: **Game dev** (Mechanic, Level, Character, Asset, Quest …) and **General project** (Goal,
  Work package, Risk, Stakeholders …).
- **Owners and admins** can adjust everything: add item types, rename them, icon, color, shape in diagrams,
  description (AIs read it too) and **fields** (Text short/long, Choice, Person, Date, Link, Code reference;
  optionally **Required**). Members can see the structure but don't change it.
- If you change a template, you then have a **Custom structure**.
- **Choice values of the templates** (such as *open / decided / rejected* for decisions or *Info / Important /
  Critical* for hints) are stored as German identifiers and shown in each reader's language – in the
  details panel, in Play and on this page. If what is shown differs from the stored value, the field says
  **Shown as: …**. A team's own values appear exactly as they were entered.
- **Removing deletes nothing:** If you remove an item type that is still in use, Incuzio asks when you save what should
  happen to the items (another type or none). Fields with the same name come along; field values that don't fit
  anywhere end up in the item's description as “Field name: value”. Structure changes appear in the activity.
- Limits: 30 item types, 12 fields each, 20 connection types, 10 statuses.
- **Verification:** The bottom of the page shows after how many days verified items count as “not verified for a long
  time” (section 20). This setting isn't part of the template: a template stays a template, and when you switch
  templates, the deadline is kept.

### On the board

- **Choosing a type:** selection bar → *Item type* button (for arrows *Connection type*). The type brings its color along.
- **Tag:** Above every item with a type there is a small tag with icon, name and status.
- **Details panel → Type and fields:** item type, status and the fields of the type; missing required fields are marked
  red. If an item changes its type, the same applies as when removing one: nothing gets lost.
- **Arrows:** The connection type is shown as the label on the arrow (as long as no custom label is set).
- **Layers panel:** legend of the item types on this board with their counts; a click filters (section 9).
- Loose notes and sketches without a type are still allowed.

### For AIs

- `incuzio_get_structure` (MCP) or `GET /api/v1/structure` returns the structure with fields and how often each item
  type occurs. Claude in the chat has the same tool. Choice fields carry, next to `options` (the stored values),
  `labels`: value → text, only where the two differ – in English in the MCP tool and in the chat, over REST in the
  language of the request (`X-Lang`; in German usually none). When writing, the server accepts the stored value and
  its text in any of the three languages; `props` in outputs always carry the stored value. The briefing,
  “Look up file” and the code map write such values in English in their texts (“Importance: Critical”).
- When creating and updating: `role` (item type), `props` (`{ "Field name": "Value" }`), `state` (status); for
  connections `relation` – each by name or ID. In diagrams the item type also sets the shape and color.
- The server rejects unknown item types, wrong choice values and missing required fields with an explanation.
- Reading and filtering: `read_board` with `roles` and `state`, REST `GET …/items?roles=Module,Interface&state=done`;
  outputs name `role`, `props` (by field name), `state` and for arrows `relation`. The board map shows the item type
  and status in every line.

---

## 20. Origin, verification and protection when writing

### Origin

At the top, the details panel shows **who created an item** (a person, Claude in the chat or an AI via the API) and
**who last changed the content**. Moving, resizing or arrow paths don't count as a change.

### Verification

- Content that an AI wrote or changed counts as **unverified**. On the board it carries a small purple badge at the
  top left.
- **Mark as verified** (details panel) confirms that the content is correct – visible to everyone and to AIs
  (“Verified by Anna on …”). If someone changes the content after that, it says *changed since* there, with the
  button *Verify again*. *Undo verification* removes the verification.
- **Not verified for a long time:** If a verification is older than the team's deadline (default 90 days), the item
  carries a small orange badge at the top left on the board. The details panel asks “Not verified for a long time – is
  this still right?” and offers *Verify again*. Owners and admins set the deadline under
  **Settings → Structure → Verification** (30, 60, 90, 180 days, one year or never).
- In every output, AIs see `changed_by`, `verified`, `changed_after_verification`, `verification_outdated` and
  `unverified_ai_content`, so they know what they can rely on. Only people can verify, in the app.

### Protection against simultaneous writes

- Every item has a **version** (the state of its content). AIs get it when reading (`version`) and send it along as
  `if_version` when changing (`update_items`, `update_connections`; for tasks `update_tasks` with the
  `version` from `list_tasks`).
- If someone else has changed it in the meantime, the server saves **nothing** and names the new state and who
  changed it – the AI reads again and then decides. Without `if_version`, the old rule applies: whoever writes last wins.
- In the app, everyone sees the others' changes live; this check doesn't exist there.

## 21. I'm working here (marks)

A **mark** shows everyone – people and AIs – who is working on what right now. It's a signal, not a lock:
nobody is stopped from working. Every mark expires on its own after the time you chose.

- **Marking an item or a frame:** select the item → details panel → *I'm working here* → briefly
  say what on (e.g. “rework the login flow”), choose a duration (30 minutes to 8 hours) → *Mark*. A blue tag with
  the name appears below the item (hammer = person, robot = AI).
- **Marking the whole board:** hammer button at the top right of the board. It also shows how many marks there are on
  the board and lists them with a link to the item.
- **Tasks:** AIs can also mark a task; its card on the task board then carries the tag.
- **Ending:** the × next to your own mark. Marking the same target again changes and extends your own mark.
  Owners and admins can also remove other people's marks (for example when an AI got stuck).
- **For AIs:** `incuzio_mark_working` (board, item or task, a short sentence, minutes) and
  `incuzio_end_working`; REST `GET/POST /api/v1/marks` and `POST /api/v1/marks/end`. Marks appear in the
  briefing and in `get_item`. If an AI writes to a board where someone else has set a mark, it gets
  a note to coordinate. A person and their own AI count as the same here.

## 22. AI changes: proposals, accept, revert

AIs (your own AI, Claude in the board chat) and bots with a team key change **small things directly** – notes,
descriptions, status, hints and everything they created themselves. The server doesn't carry out **big rebuilds**;
instead it stores them as a **proposal**:

- deleting building blocks (items with an item type) or items verified by humans,
- changing the item type of items created by others,
- re-attaching or deleting connections between building blocks,
- changing more than 20 items created by others at once (such as tidying up a whole board).

The **AI changes** tab under **Settings → Activity** (the *Settings* menu item shows a number while proposals are
open):

- **Proposals:** who, on which board, what and why. *Accept* carries out the rebuild (anything deleted stays in the
  trash for 30 days) and marks the result as verified; *Reject* changes nothing.
- **Changes** (Today, Since yesterday, 7 days): one row per tool call, e.g. “Claude (Anna) – Created 3 notes · Changed
  1 item”, expandable with all items and a link to the board.
  - **Accept** (check mark) sets the verification “Verified by you”.
  - **Revert** restores the previous state; whatever the AI created goes to the trash. Anything a human or another AI
    changed afterwards stays untouched and is listed – no work gets lost.
  - **Accept all** and **Revert all** apply to all open changes in the selected time range.
- Tasks are included: changed tasks can be reset, created tasks disappear when you revert – but only if nobody has
  changed them since.
- Any member may decide. The log goes back 30 days; the content itself of course stays on the board. Everything is
  also in the activity.
- **For AIs:** If a call becomes a proposal, the AI is told so (via the REST API: HTTP 202 with `proposal`). Open
  proposals are in the briefing.

## 23. Statistics

**Tasks → Stats** (the fourth view next to Board, Calendar and Timeline) shows in hindsight what got done, when, by
whom and with how much effort. The team overview shows a short version of it (done this week, open, overdue).

- **Filters:** period (This month, This quarter, This year, All time or from/to), person, sprint, label, board. Days
  and times are in your local time.
- **Key figures:** tasks done, effort in points, open, overdue, cycle time from “started” to “done” (average and
  median).
- **Tasks:** done per week or month (bars stacked by person), open and done over time, the longest cycle times,
  overdue by label and priority with a list.
- **Sprints:** planned and done per sprint, the burndown of the running (or selected) sprint against the ideal line,
  and a review: Goal reached? What was left over? Who got what done?
- **People:** done, effort and open per person; plus the share of humans and AI in tasks done and created and in
  board changes.
- **Features:** items of the item type *Goal / feature* with their linked tasks – progress, effort (sum of the
  tasks), finished on, duration. A feature counts as finished when all its linked tasks are done. With GitHub
  connected, another column shows the **branches and pull requests** linked to the feature's tasks. Plus the month
  with the most finished features and the one with the most effort.
- **Effort vs. duration:** one dot per finished feature – to the right the estimated effort (points), upward the
  actual duration (days). The line shows what is typical on the team (median of days per point, from three features
  on). Dots above it took longer than usual; the most striking one and the longest one are labeled. Hovering shows
  name, effort, duration and what would be typical for this effort. Features without effort or without “started” are
  missing here.
- **Activity:** heat map by weekday and time, most active boards.
- **Turning off statistics per person:** Under **Settings → General → Statistics** there's the switch *Show statistics
  per person* (Owners and Admins, on by default). When it's off, everyone sees only team numbers: no filter by person,
  the bars are no longer stacked by person, and the “People” table, “Who got what done?” and the names on the longest
  and overdue tasks are gone – also in the CSV and for AIs (`get_stats` gives no names and rejects the filter by
  person). Who is responsible for a task stays visible on the task itself. Switching it is logged in the activity.
- **Output:** **CSV** button (all numbers in one file, for Excel), **As table** and **As image** (PNG) on every chart.
- **To keep and share:** The statistics are calculated anew every time you open them. If you want to keep the state
  of a sprint, a week or the project, add a conclusion or send it as a PDF, create a **report** (section 30).
- **For AIs:** `incuzio_get_stats` or `GET /api/v1/stats` returns the same numbers, also with period and filters –
  for questions like “How did October go?” or “Which feature took the most effort?”. Claude in the board chat has the
  tool too.
- Only for installations older than the task history: tasks that were done before the update with the task history
  have incomplete data. Their done dates are partly estimated, and “started” is missing.

---

## 24. GitHub

A team can connect its repo to the board – or several, for example web app, server and infrastructure separately
(up to 12, all about it in [section 31](#31-several-repos)). Incuzio **only reads** – it never writes to the repo. The
one-time setup on the server is described in [GITHUB-SETUP.md](GITHUB-SETUP.md).

### Connecting

**Settings → Integrations → GitHub → Connect with GitHub** (Owners and Admins). On GitHub you choose which repos the
app may see. After that the card shows repo, default branch and number of files – with several repos the list **Repos
in this project** with short name, role, description and main repo (section 31). Two switches for the whole team:

- **AIs may read the code** – off: neither connected AIs nor Claude in the board chat get file contents. With several
  repos you can also turn this off per repo (**AIs may read this repo**).
- **Task status follows the branches** – off: branches are shown but don't move any tasks.

**Change repos on GitHub** takes you to the access settings on GitHub; **Rescan** then fetches the list. If repos are
in another GitHub account or an organization, **Connect another GitHub account** brings them into the same project
(section 31).

**Disconnect** deletes this team's file lists, branches (with their links to tasks), change history and code maps for
good; the dialog warns you about it. If you connect again, file lists and maps come back, but the change history and
the links of earlier branches don't. The same happens if someone uninstalls the app on GitHub. To take out a single
repo, use **Part of the project** instead – nothing gets lost that way. Incuzio never shows `.env`, keys, certificates
and the like, and never gives them to an AI – no matter what's in the repo.

### Code on the board

- **“Code” button** in the board header (folder icon): click through folders, search files, pick a branch, view a
  file. **Add to board as card** puts a reference to the file or folder on the board. For an **excerpt**: in the
  preview, click a line number, then Shift-click the last line – the button then says “Lines 5–12 as card”, and the
  link leads exactly there. With several repos you pick the repo at the top; with the check box **in all repos** the
  field searches all of them at once, and the card carries the short name (“api:server/auth.ts”).
- **Code references** (fields of the type “Code reference” from the structure, and code cards) are clickable in the
  details panel and lead to GitHub. With several repos the repo's short name comes first; write `api:server/auth.ts`
  yourself if you mean a specific repo (section 31).
- **“outdated”**: The path doesn't exist (anymore) in the default branch – renamed or deleted. With several repos this
  applies per repo: the tooltip names the repo in which the path is missing.
- **“ambiguous”** (only with several repos): The path without a repo exists in several repos, e.g. `README.md`.
  Until it's settled, it means the main repo (or the first one with this path). A click on **Use api** writes the
  short name in front of the path, and then it's unambiguous.
- **“Code changed since verification”**: The item has a verification, but its code changed afterwards. The panel
  names the number of commits and the files. Once it's verified again, the hint disappears.
- **Draft an explanation** (on the code references in the details panel): opens the chat with Claude and puts the
  question in the input field already – Claude reads the item's code and writes a draft into the description: What
  does it do? Why like this? Where are the pitfalls? You have to send it yourself (it costs AI credit), and the draft
  counts as unverified until a human marks it as verified. The button is there if AIs may read the code.

### Tasks and branches

- Every task has a **number** in the team (`#12`). It's on the card and in the task window.
- The task window has a **branch name to copy** (`qb-12-build-login`). A branch whose name contains the number like
  this (`qb-12-…`, `feature/qb-12`, `QB_12_fix`) automatically belongs to the task.
- The **status moves along**: branch created → *In progress*, pull request open → *Review*, merged → *Done*. Never
  backwards. Each of these changes is listed under **Settings → Activity → AI changes** (author “GitHub”) and can be
  reverted there.
- The task card shows a **branch badge**: “Branch” or “PR #5”, green after merging, red when tests fail. The tooltip
  names the branch, the pull request state and the test result. If several branches are linked to a task (for
  example one per repo), the badge shows “1/2 PRs” – merged out of all pull requests – and turns green only when all
  are merged.
- **Branches and pull requests** in the task window: all branches of the task with state and link (with short names
  when there are several repos). **Unlink** detaches a branch from the task; **Link a branch…** attaches a branch
  whose name doesn't contain the number. A link made by hand stays as it is – even after further pushes.
- **Several repos:** A merge only moves the task to *Done* when no other repo still has an open branch of the same
  task; until then it stays in *Review*, and the log gives the reason (“still open: api: qb-12-login”). More in
  section 31.
- **Releases** on GitHub show up as a milestone on the timeline – with several repos with the short name after it,
  e.g. “Release v1.0 (web)”.
- **Branches on the timeline:** Under **Tasks → Timeline** there's the **Branches** lane – one bar per branch from
  “created” to “merged” (running ones reach up to today). The tooltip names the task, pull request and test result; a
  click opens the pull request or the branch on GitHub.

### For AIs

- `incuzio_list_code` / `GET /api/v1/code/files` – files of the repo (with folder, search, branch).
- `incuzio_read_code` / `GET /api/v1/code/file` – one file with line numbers, also an excerpt.
- `incuzio_get_item` and the briefing say for every code reference whether it's still valid, whether the code has
  changed since verification, and which branches and pull requests are linked to open tasks.
- **Several repos:** `incuzio_list_repos` / `GET /api/v1/code/repos` lists the repos with short name, role,
  description, default branch, size, state of the map and how they connect (with `branches` also open branches and
  pull requests per repo). `incuzio_update_repo` / `PATCH /api/v1/code/repos/:repo` sets role and description – short
  name, main repo, selection and AI access stay up to the admins in the app. The code tools (`list_code`,
  `read_code`, `get_code_map`, `lookup_file`, `get_project_map`) take `repo` (short name or `owner/name`), and paths
  may name the repo themselves (`api:server/auth.ts`). Without it, the only repo that has the path counts, otherwise
  the main repo (or the first one with the path); list, search and overview then cover all repos.

---

## 25. Code – the map from the code

The **Code** page (team menu) shows what the code is made of and how the parts fit together. It is built **from the
code itself**: as soon as a repo is connected (section 24), Incuzio fetches the default branch from GitHub once,
analyzes it and keeps only the result – which file uses which, which functions, endpoints and tables exist, and what
comments, README files and package descriptions say about them. The code itself is not stored. (If Claude reads a file
in the board chat, the excerpt it read is in the chat history.) After every push the map updates by itself (about 20
seconds later). Owners and Admins can help it along with **Rescan**. If the scan doesn't work – also if the server
restarts in the middle of it –, **Scan failed …** appears at the top with the reason, and an older map stays visible
if there is one. An open page doesn't check again by itself. Incuzio only tries again the next time the page is opened
(or when an AI requests the map), five minutes later at the earliest. And only if the code is newer than the map you
see (so after a push even without any further change) or there is no map yet, or if the scan was interrupted by a
restart. Otherwise (and if you don't want to wait), use **Rescan**.

By default the map shows the **default branch** (“Default branch” on GitHub). Incuzio analyzes TypeScript,
JavaScript, Python, GDScript, C#, Go, Rust, Lua, SQL and Prisma. If the default branch contains none of these – for example
because it only holds documents and the code is in branches –, the page says so: **“There's no code in the default
branch “…””**, with the number of files found, and offers the repo's branches to look inside. “Rescan” also asks
GitHub which branch is currently the default branch; after a change, Incuzio also catches up by itself on the next
push.

### Which repo the page shows

With one repo nothing changes. If **several repos** belong to the project, there's a **repo picker** at the top left:
first **All repos** – the overview with one card per repo and what connects the repos
([section 31](#all-repos-at-a-glance)) –, then each repo with short name and full name. The page shows a single repo
exactly as this section describes it: map, check, branches, data & endpoints then apply to that repo.

- The choice is **remembered** per team in your browser; on your first visit the page is set to *All repos*.
- **In the address** it appears as `?repo=all` or `?repo=<repo number>`. A link to it shows others exactly this
  repo. Old links without a repo lead to the main repo. If the repo from a link isn't (or is no longer) part of the
  project, the page says so.
- Scanning runs per repo. If several are being scanned at the moment, the others show **waiting for a free slot…**
  (section 16).

### Looking into a branch

At the top next to the repo is the **branch picker**: the default branch and all branches of the repo, most recently
changed first. If you pick a branch, the whole page shows **its state** – map, search, check, data & endpoints. A
colored note above the map says which branch you're in; **To the default branch** takes you back. You can do the same
in the *Branches* tab with **Look inside**.

- **The first time**, Incuzio fetches the branch from GitHub and analyzes it (usually in under a minute). After that
  its map is ready. If the branch has a new state in the meantime, the map updates by itself the next time you look;
  Owners and Admins can help it along with **Rescan**.
- The choice is **remembered** per team in your browser – with several repos, per repo: on your next visit the page
  shows this branch again. Others on the team keep seeing what they picked themselves.
- **Check in the branch:** “Dead references” checks against the files of the branch. The “outdated” badges on the
  boards still follow the default branch.
- **Heat map in the branch:** counts the pushes to this branch (since connecting; Incuzio doesn't know older ones).
- Per repo, the maps of the six most recently viewed branches stay **stored**; older ones are scanned again the next
  time you look inside. Here, too, the code itself isn't stored – only the map with its short texts from comments,
  README and package files. (If Claude reads a file in the board chat, the excerpt it read is in the chat
  history.)
- If the map should show a different state **by default** (also for AIs and the badges on the boards), make it the
  default branch on GitHub (*Settings → General → Default branch*).

### Map: four zoom levels

1. **System** – the areas of the repo. An area is a **package** (a folder with its own package file, for example
   `apps/api` with `package.json`) – or, where there are no packages, a top-level folder (`server`, `src`, `shared`).
   Packages are listed under their collecting folder (`apps/`, `packages/`). At the very top is **What it's about** –
   from the package description or the repo's README.
2. **Building blocks** – one folder per building block, sorted by the folder it lives in: under `src/modules/` all
   domain modules are listed together, under `test/` the tests. If such a folder also contains files directly, they
   form the card **directly in the folder**. Large folders with subfolders are split until the parts are manageable
   (`apps/api/src/modules/auth` instead of `apps/api/src`). These are suggestions from the software; the grouping that
   makes sense by topic belongs on the board.
3. **Files** – the files of a building block, sorted by their **role** (see below), with lines, functions and
   endpoints.
4. **Functions** – a file from the inside: **What the file says about itself**, functions and types with their line
   (a click opens GitHub at that spot) and their comment, the **methods of a class** indented below it, endpoints with
   the function that handles them, tables, **Uses** and **Used by** (clickable), and **What does it belong to?** – the
   items on the boards that point to this file.

**Descriptions – what things say about themselves.** On every level there's a short text below the name. It comes
**verbatim from the code** and is therefore as current as the code:

| Where | Where the text comes from (in this order) |
|---|---|
| Area, building block | Description in the package file (`description` in `package.json`, `pyproject.toml`, `Cargo.toml`) → first paragraph of the README in the folder → comment of the most important file (`index`, `main`, the file named after the folder – directly in the folder, otherwise in `src/` below it) → the line about the folder in the README above it (table or list) |
| File | Comment at the very top of the file → otherwise the comment above its class or its only function |
| Function, class, method | the comment directly above it (`/** … */`, `//`, in Python the docstring) |

**The most important file** of a folder is called `index`, `main`, `mod`, `__init__`, `lib` or the same as the folder
itself (in `auth/` that's `auth`, also `auth.module`, `auth.service`, `auth.controller`). The search goes in this
order; the first one that says something about itself counts. In packages it's usually in `src/`
(`packages/shared/src/index.ts`, `apps/api/src/main.ts`) – that counts too, but a file directly in the folder comes
first. A building block only looks at its own files: if `src/` is a building block of its own, the comment appears
there and on the area. An area looks at the files of all its building blocks – if `src/` below it is itself a package
(so an area of its own), that package's main file describes only that package.

Below the text of the info card is the source (“from the README”, “from the code comment” …); on the cards it appears
when you hover. If the code says **nothing**, Incuzio makes nothing up: the card then shows in italics what's in it,
counted – for example *Inside: Endpoints (2), Logic (4), Tests (3)*. If you want better descriptions, write a comment
above the class or a README in the folder – with the next push it appears on the map.

**Roles – what a file is for.** Read from name, folder and content; they sort the files of a building block:

| Role | Meaning | Recognized, for example, by |
|---|---|---|
| Endpoints | take requests from outside | `….controller`, `routes`, files with detected endpoints |
| Logic | check, calculate, decide | `….service`, `hooks/`, `middleware` |
| Data | what data looks like and how it is stored | `….dto`, `….entity`, `schema`, migrations, SQL, Prisma |
| UI | what you see on the screen | `.tsx`, `.vue`, `.svelte`, `….page` |
| Setup | wires the parts together, settings | `….module`, `….config`, `index`, `main` |
| Other | helpers and everything else | – |
| Tests | check the code automatically | `….test`, `….spec`, folder `test/` |

The role is a classification for the eye – it changes nothing in the code. A building block that consists only of
tests carries the **Tests** badge and is left out of the check “Building blocks without an item on a board”.

**Back and forth:**

- **Back** (button on the left above the map) goes one step back – just like “Back” in the browser or the back button
  on your mouse. This also works if you jumped there via **Uses**, the search or the check.
- **Levels** (1 System, 2 Building blocks, 3 Files): The levels you've already passed are buttons. A click takes you
  back there.
- **Where am I?** Next to it is the path, for example *game › src › pages › Code.tsx* or
  *platform › apps/api › src/modules/auth › auth.service.ts*. Everything before the last entry is clickable.
- The location is in the page's address. After reloading you're back in the same place, and you can share the
  address as a link (whoever opens it sees the state of the branch they picked themselves). If the location no longer
  exists on the map, the page jumps one level up or to the overview and tells you.

On every level:

- **Hovering over a card:** Outlined in blue is what it depends on; dashed green is what depends on it.
- **On the board:** Every card names the items that point to it (green check mark = verified), or “on no board”.
- **Heat map:** colors the cards by how many commits there were in the last 30 days.
- **Search a file or function – what does it belong to?** Type a name (file, function, method, endpoint, table) and
  press Enter: the map jumps to the building block and opens the file. Methods are listed with their class
  (`ReservationsService.create`), and you can type them that way too.
- **What counts as a reference:** code paths in items of the structure, code cards, and links to a file or folder of
  the connected repo (on link cards and in the link field of a note).

### Check

- **Building blocks without an item on a board:** folders that exist in the code but that no item describes. Pick a
  board and click **Onto the board** (or **All onto the board**): Incuzio creates one item of the type “Module” per
  folder, with the folder as its code path – below everything that's already there. Then you give them names,
  descriptions and connections. For a map grouped by topic: Claude Code with `/incuzio:landkarte`.
- **Dead references:** items whose code path doesn't exist (anymore) in the default branch (or in the selected
  branch).
- With several repos the check applies to the selected repo; **Onto the board** writes the short name straight into
  the code path. Ambiguous references and dead references across all repos are under *All repos*.

### Branches

All branches with task, pull request, test result and distance to the default branch – also those that already
existed before the repo was connected (Incuzio syncs the list with GitHub; such branches carry the date of their last
commit and don't move any tasks). **Look inside** shows the map at the state of the branch. **What does this branch
touch?** marks on the map the building blocks and files that the branch changes compared to the default branch. With
several repos the branches of the other repos are listed too (“from api – “Look inside” switches the repo”); per repo
the list shows at most 100.

### Data & endpoints

- **Data model:** tables with columns and references, detected from `CREATE TABLE` and Prisma models.
- **Endpoints:** the server's addresses per file (Express, Fastify, Hono, NestJS, Flask, FastAPI). With NestJS,
  Incuzio puts the address together: the app's prefix (`setGlobalPrefix`), the class's path (`@Controller`), the
  method's path (`@Get`, `@Post` …) – even when the path or prefix is in a constant (`@Post(PATHS.reservations)`). If a
  part can't be read (for example because it comes from the configuration), a placeholder in curly braces takes its
  place, e.g. `/{…}/users`. Incuzio only fills in a name like `PATHS.reservations` if it's in the same file or has only
  one value in the whole repo – otherwise `{PATHS.reservations}` stays.
  The **prefix** is the common start of all addresses of an app, for example `/api`. It's set in the app's
  **start file** (usually `main.ts`). It applies like this:
  - to the app's folder: `apps/admin/src/main.ts` sets `/admin`. If `apps/admin` is a package of its own, the
    prefix applies to everything below it, even if the start file sits deeper (`src/bootstrap/main.ts`); `apps/public`
    next to it never gets it. If `apps/admin` isn't a package of its own, the prefix applies to `apps/admin` just the
    same if another app next to it sets a different prefix (e.g. `apps/public/src/main.ts`) – otherwise see the next
    point. If an app's folder contains another app with its own prefix (`src/admin/main.ts` below `src/main.ts`), that
    app's own prefix applies in its folder.
  - If only one app in the package sets a prefix, it applies to the whole package – never beyond it.
  - Two start files with the same prefix (`main.ts` and `lambda.ts`) count as one app. If the same folder has two
    start files with different prefixes, no endpoint in this folder or below it gets one – not even that of an app
    further up. Only an app deeper down with its own start file keeps its own. If there are several apps, nothing
    that lies outside all of them gets a prefix either.

  Calls in test files and in comments don't count. Hovering over a row names the function that handles it and its
  comment.
- **External packages:** which third-party packages are used and how often.

### What gets analyzed

TypeScript and JavaScript (dependencies, functions, classes with their methods, endpoints, comments – read with a real
code parser, not just with search patterns), Python and Godot scripts (dependencies, functions, comments), C#, Go,
Rust and Lua (functions and classes with the comment above them), SQL and Prisma (tables). Plus README files and
package files – only for the descriptions. Not analyzed: `node_modules`, generated files (`dist`, `build` …) and
anything that may contain secrets. Also not read: code files over 300 KB, code files with null bytes at the start
(that's what an SQL script saved as UTF-16 looks like, for example), files with a very long or very deep path (over
400 characters or 40 levels) and anything beyond 5,000 code files – the page shows their number as “skipped”. Files in
other encodings such as Windows-1252 are read; umlauts and similar characters then appear as �.

Unusually structured code may be missing. If a file can't be parsed, or the code parser needs more than one second for
it, Incuzio reads it only roughly with simple search patterns – then without methods, comments and NestJS endpoints.
If the server was just busy with other work during that second, the file first gets a second attempt with five
seconds (at most two such second attempts per scan – whether they succeed or not). Once slow files have used up three
seconds of computing time in total, or 20 files have run over the time limit, Incuzio reads the rest of the repo only
roughly until the next scan. The map for AIs then says how many files were only read roughly.

So that no repo blows up the map, there are upper limits: names of functions, classes and methods are cut off after
120 characters, endpoint addresses after 300. Per file, at most 300 other files of the repo that it uses are counted.
Per repo, at most 2,000 tables are counted (500 from one Prisma file, 80 from one file with `CREATE TABLE`). When
putting addresses together, Incuzio remembers at most 4,000 constants per file and at most 200,000 in the whole repo,
and fills in at most 100,000 names (4,000 per file); anything beyond that stays as a placeholder, e.g.
`/{PATHS.reservations}`. If the finished map would be larger than 40 MB, it isn't stored: the scan counts as failed.
If there's an older map, it stays visible.

**Not included yet:** who calls which function (planned as the next step, with a small diagram per function),
descriptions from an AI for places without a comment, and connections between packages of a monorepo (`apps/api`
uses `packages/shared` via the package name – the map doesn't show that as a dependency yet).

Maps that were scanned before this version are rescanned automatically the next time they're viewed; until then the
old map stays visible.

### For AIs

`incuzio_get_code_map` or `GET /api/v1/code/map` returns the same map as text: without `path` the overview (what it's
about, areas, building blocks with their description, check), with `path` = folder its files by role, with `path` =
file its functions and methods with comment, endpoints, neighbors and board items, with `search` the location of a
function, method, endpoint or table (file and line). “Says about itself” is always quoted verbatim from the code. With
`branch` = name it shows the state of a branch instead of the default branch; the overview lists the existing
branches. Claude in the board chat has the tool too – “Explain the area `server/export` to me” works with it, without
Claude having to read every file in full. If the team turns off “AIs may read the code”, AIs don't get the map either.

With **several repos**, the call without `repo`, `path` and `search` returns the overview of all repos – what each one
contains and how they connect, plus ambiguous references and dead references. `search` without `repo` searches all
repos (at most 8, results with short names). For the map of one repo, name it with `repo: "api"` or directly in the
path: `path: "api:server"` or `path: "api:server/auth.ts"`. Repos that AIs aren't allowed to read are left out
everywhere; the answer only gives their number.

---

## 26. Play – flows and tours step by step

The board header has the **Play** button (triangle). It steps through a flow or a tour one step at a time:
the view flies to the item, and a card at the bottom left shows **name, description, fields and code locations**.

- **What gets played** depends on the selection:
  - a **frame** → everything in it,
  - a **single item** → from there, following the arrows,
  - **several items** → exactly these,
  - **nothing** → the whole board.
- **The order** is set by the arrows: the start is what no arrow points to; then it follows the arrows. If there are
  arrows, loose notes at the edge don't count. Without arrows it goes row by row from top left to bottom right.
- **Branches:** If several arrows lead on, the card shows the options with the arrow's label
  (“yes” / “no”). A click jumps there.
- **Controls:** **Next** / **Back**, the arrow keys or Space; **Esc** stops. The icon next to the close X opens the
  step's details (comments, verification, code references with a link to GitHub).
- **Where flows come from:** drawn by hand, by Claude in the board chat (“Draw the sign-in flow”) or from
  Claude Code with `/incuzio:ablauf` – then the AI traces the process in the code and attaches the code location to
  every step. A person goes through the flow and marks it as verified. If the code of a location changes later, the
  step carries the note “Code changed since verification” (section 24).
- **Tours** are the same without branches: a chain of stops, in the order in which they are best learned – good for
  onboarding.

---

## 27. Decisions

The **Decisions** page (team menu) collects all items of the type “Decision” from all boards: what was decided,
**why**, when – and what it affects.

- **Recording:** Create an item on a board and give it the type **Decision**. Fields: **State**
  (open, decided, rejected), **Reason**, **Date**. Draw an arrow to the building block it affects, or put it in the
  same frame.
- **Overview:** Open ones first, then decided, then rejected. Filter by state, search also by file or building block.
  Each card shows the reason, board, date, verification status and, under **Affects**, the building blocks with their
  code paths. A click jumps to the item on the board.
- **On the code:** On the **Code** page, a file shows under **Related decisions** which decisions are attached to its
  building blocks.
- **For AIs:** Open decisions are in the briefing; `incuzio_lookup_file` and `incuzio_get_code_map` list the related
  decisions for a file. That way an AI learns the “why” before it rebuilds something.

---

## 28. New since your last visit

On the team overview (**Boards**), a card appears at the top as soon as something has happened since you last clicked
“Mark as read”:

- **What is counted:** changes to tasks, sprints, boards and on boards, comments, changes in the team – and, with
  GitHub connected, the commits to the default branch along with the most changed files.
- **By whom:** by everyone else – and by **your own AI** (“Claude (your name)”, your API key). Only what you did
  yourself by hand doesn't count.
- **Where:** the boards with the most changes (clickable), the people involved and the six latest entries.
  **See everything in the activity log** leads to the full log.
- **Mark as read** hides the card and starts counting anew from now. On the very first visit there is nothing new yet.
- The state applies per person and team, on all devices.

---

## 29. Knowledge graph

The **Knowledge graph** page (team menu, below *Decisions*) shows the whole project on one canvas: the building blocks
from **all boards** as dots and the arrows between them as lines. That way you see what a module depends on, everything
that hangs on an interface, how two things are connected – and where a link is still missing. You don't have to
maintain anything extra for this: the graph is built from what is on the boards every time you open it. Editing still
happens on the board; you don't change anything in the graph. Every member sees the team's whole graph.

### What is in the graph

- **Building blocks** (the page's default setting): every item with a **type** from the structure (e.g. *Module*,
  *Interface*, *Decision*, section 19), every **table** from an ER model and every item that has an
  **arrow** attached – a frame or an empty shape too.
- **Everything** additionally shows notes, texts, checklists, shapes and links with text, as well as images, videos and
  files with a title or description – even without a type and without an arrow.
- **Never included:** freehand sketches, empty items, images and files without a title (the file name alone doesn't
  say anything yet), frames without an arrow and everything in the trash. Frames do determine, though, which frame a
  dot is in.
- **Not dots** either are members, tasks and code files – they don't lie on a board. Items of the type
  *Stakeholders* and code cards, on the other hand, are perfectly normal board items and appear by the same rules. If
  you don't want to see them, hide the type (see *Filters*).
- **Lines** are the arrows from the boards. If the arrow has a head, the line has one too. In the panel and when you
  select it, the line is labeled with the connection type (e.g. *calls*) or the arrow's own label.
  Dashed lines are dashed arrows and dashed connection types such as *replaces*. Arrows with a loose end, an end at
  something deleted or at a sketch don't count.
- **Same name:** Arrows only exist within one board. So that what belongs together across boards still becomes
  visible, Incuzio connects items with the **same type and the same name** on different boards
  with a **gray dashed line** – for instance the module *Sign-in* on the project map and on the
  *Backend* board. Nobody drew this line; Incuzio derives it. Names under 3 characters and names that occur more than
  8 times (such as “TODO”) don't get one.

### What the graph looks like

- Each board is a lightly tinted **block** with its name at the top, in the order in which the boards were
  created. Inside it are the **islands** – groups of items connected by arrows, the large ones
  first – and below them, as a grid, the items without an arrow.
- A dot's color is the color of its type; dots without a type have a gray outline. The more arrows, the bigger
  the dot. Unverified content from AIs has a dotted ring.
- The same data always produces the same picture – nothing jumps somewhere else the next time you open it.

### Using it

- **Moving:** Dragging moves the canvas, the mouse wheel zooms (touchpad: two fingers move, pinching or
  Ctrl + wheel zooms) – like on the board; only on narrow screens does the wheel scroll the page (see below). Bottom
  right: **+**, **−** and **Show everything**. Names appear once you are close enough; dots with many arrows are
  labeled from farther away. Hovering the mouse over a dot shows
  “Name · Type · Board”. Once you have clicked the canvas, the keys work too (section 15).
- **Filters** (bar above the canvas):
  - **Show:** *Building blocks* or *Everything* (see above).
  - **Board:** all boards or just one – then without blocks and rearranged.
  - **Link same names:** hides and shows the gray lines; the dots stay where they are.
  - **Types:** one chip per type with icon, name and count, plus *Without type*. The chips are also the legend. A
    click hides the type and shows it again; the other dots stay in place.
  - If nothing is left: **Reset filter**.
- **Search:** “Search in the graph…” searches from 2 characters on in name, description, frame, type and board.
  Matches stay bright, the rest fades; the list below shows up to 8 matches. Arrow keys and Enter or a click select
  the item and bring it to the center.
- **Looking at an item:** A click on a dot highlights it with its direct neighbors and the lines between them;
  everything else fades. The panel on the right shows type, status, verification status, name, board and frame, the
  description, code paths (with a link to the *Code* page) and the **connections**: for each connection a button with
  the direction (→ outgoing, ← incoming, — without direction, ≡ same name), connection type and the neighbor's name. A
  click on it jumps to the neighbor – that's how you work your way through the project from item to item.
- **Open on board:** button in the panel, double-click on the dot or Enter. The board opens at the item
  with its details open. **Back** in the browser leads back to the graph, and the selection is back. It is stored in
  the address (`?node=…`), so you can also share a link to it.
- **From the board to the graph:** In an item's details, the network icon next to the title (*Show in knowledge
  graph*) opens the graph with this item selected. If it isn't a building block (say a note without a type), the
  page switches to *Everything* for it. If it doesn't belong to the graph at all (say a frame without an arrow, an
  empty note or an image without a title), the page says so: “This item is not part of the knowledge graph – give it a
  type or connect it with an arrow.”
- **Deselecting:** Esc, a click on empty space or the X in the panel.

### Finding the path between two items

- Select an item, then **Shift + click** a second one – or choose **Path to…** in the panel and click the
  destination or pick it in the search.
- The shortest path (at most 8 steps) lights up. The panel shows the steps, for example “Login page — calls →
  POST /auth/login — calls → Sign-in”; a click on a step brings the item to the center.
- By default every line counts in both directions (“How are A and B connected at all?”). With **Follow arrow
  direction**, the path only goes in the direction of the arrows (“Does A call B in a roundabout way?”); arrows
  without a head still count in both directions.
- If there is no path, the panel says so: “No connection within 8 steps” – or, if nothing at all connects the
  two, “The two items are on different islands”. Often that is exactly where an arrow is missing. If, with
  *Follow arrow direction*, there is only a path against the arrows, it says “No path along the arrows – ignoring the
  direction, the two are connected.”
- What counts is what is currently visible: hidden types don't count, gray lines only while *Link same
  names* is on. Esc closes the path first, then the selection.

### Overview

As long as nothing is selected, the panel shows the **Overview** of what is currently visible:

- **Tiles:** items, connections, boards and **islands** (groups connected to each other but not to the
  rest).
- **Central building blocks:** the 8 items with the most arrows – often the heart of the system, and what you should
  keep a particular eye on when making changes.
- **Not connected:** items with a type but no arrow – counted per type, the first 12 as buttons. Often a link is
  missing here, for instance with a decision that doesn't point to any building block yet.
- A click on an entry selects the item.

### Current state and special cases

- At the top are the numbers (items, connections, boards) and the time of the state shown. Changes that others or AIs
  make in the meantime don't rebuild the graph on their own – otherwise it would jump away under your mouse. Instead,
  **Something has changed since loading** appears; a click on it or on **Reload** fetches the current state.
- If there is nothing with a type or an arrow yet, it says “Nothing to show yet” with the way to the boards. If there
  are items but no arrows, the dots appear with the note “No connections yet”.
- Very large projects: the page shows at most 5,000 items, the most connected first; a note says
  so.
- If a link leads to an item that no longer exists: “This item no longer exists.” If the item exists but doesn't
  belong to the graph: “This item is not part of the knowledge graph …” (see *From the board to the graph*).
- On narrow screens the panel sits below the canvas; a click on a dot brings it into view. There the mouse wheel keeps
  scrolling the page – you zoom with Ctrl + mouse wheel, two fingers or the buttons.

### For AIs

AIs get the same information as text via **one** tool: MCP `incuzio_get_knowledge_graph`, REST
`GET /api/v1/graph` (JSON, with `?format=text` as Markdown). Claude in the board chat has it too (`get_knowledge_graph`).
The tool is read-only; every team key and every connected AI may use it, even without permission to delete. There are
three forms:

- **Without `focus` – the overview:** size, islands, central building blocks, for each board every item with its
  connections, and the items that have a type but no connection.
- **With `focus` – the surroundings of an item:** everything up to `depth` steps around it (1–3, default 1). For
  questions like “What depends on X?” or “What does a change to X touch?”. `focus` is `boardId:itemId`, the item ID or
  the exact name; if that matches several items, the response lists them to choose from.
- **With `focus` and `to` – the path:** the shortest path between two items (at most 8 steps, with `directed`
  only in the direction of the arrows). For “How is A connected to B?”.

In addition: `scope` (`core` = building blocks, default; `all` = everything), `roles` (only certain types),
`board_id` (REST `boardId`, only one board), `same_name` (REST `sameName`; `false` = without gray lines) and `limit`
(default 200, at most 2,000; the most connected first). Each item states board, ID, type, status, frame, code paths
and verification status and has a link into the app; the response also has a link to the *Knowledge graph* page.
Examples: `incuzio_get_knowledge_graph` `{ "focus": "Sign-in", "depth": 2 }` or
`GET /api/v1/graph?focus=Login%20page&to=Sign-in&format=text`. A single item with description, comments
and tasks is still provided by `incuzio_get_item`, a text search by `incuzio_search_items`.

---

## 30. Reports

The **Reports** page (team menu, below *Knowledge graph*) captures at the push of a button where a sprint, a week or
the whole project stands. A report is a **snapshot**: its numbers are frozen when it is created and don't change
afterwards – even if the team keeps working, deletes tasks or renames a sprint. That way you can look up later how
things stood back then. Each report can have a **conclusion** that a person or an AI adds, and every report can be
downloaded and shared as **Markdown** or **PDF** – even with people who don't use Incuzio at all. A team can collect
up to 500 reports. People and AIs create and read them alike.

The difference from **Statistics** (section 23): Statistics recalculates every time you open it and always shows
today's state. A report stays as it was.

### The three kinds

**Sprint report** – plan and result of a sprint:

- **Overview** in tiles: *Planned* (below it, e.g. “+2 added · −1 removed” if the state at the start is known),
  *Done* (“15 of 24 (63%)” – counted from all tasks that are in the sprint at the end, so including the ones added
  later; below it, for comparison, the previous sprint, counted the same way), *Open* – for a completed
  sprint *Not done* –, *Effort done* (“34 of 50” points of the same tasks; below it “planned: 40”
  if a different effort was planned at the start), *Overdue* (as long as the sprint isn't completed) and
  *Avg. cycle time* from “started” to “done” (with the median below).
- **Sprint goal**, if one is set.
- **Burndown:** open tasks at the end of each day against the ideal line – with *As table* and *As image* as in
  Statistics.
- Tables **Done** (with the date and the name of whoever set the task to *Done* – an AI too),
  **Open** or **Not done** (status, assignee, effort, due date; overdue tasks in red and with the word
  “overdue”) and **Changes during the sprint**: which tasks were added after the start and which were
  removed.
- **By person** and **People and AIs** (“12 done by people, 3 by AIs.”).

The “previous sprint” is the most recently completed sprint that ended before this sprint started. If the dates are
missing (start and end are optional), it is the most recently completed one that was created before this sprint.

**Weekly status** – one week from Monday to Sunday:

- **Overview:** *Done*, *Effort done*, *Started* and *Created* – each with the previous week's value
  below it – plus *Overdue* and *Due next week*.
- Tables: what was done in the week; what was started and isn't done yet; what was overdue when the report was
  created; what is due in the seven days after the week.
- **Current sprint** (done of total, end) and **next milestone** (“8 tasks due by then,
  3 of them open”).
- **Decisions** whose date falls in the week or that were changed in the week.
- **Activity:** the tiles *Board changes by people* and *Board changes by AIs* (counted as in
  Statistics: as bundled entries in the log), the done tasks, split by people and AIs, the
  most active boards (with the number of their *Activity entries*) and up to 12 noteworthy entries from the
  log – without the bundled board changes.
- **AI changes:** how many individual items and tasks AIs changed in the week – counted as in the
  *AI changes* tab (section 22). That is why this number is usually larger than the *Board changes by AIs* tile.
- **By person**.

**Project status** – the whole project right now:

- **Overview:** boards, items (of which with a type), open tasks, done in total, overdue, open
  decisions.
- **Running sprints** with goal, end and progress; the **upcoming dates** (up to 5; for milestones, how
  many tasks are due by then and still open).
- **Tasks:** open per status, unassigned, avg. cycle time; **Done per month** for the last six
  months.
- **Goals and features:** the ten with the most effort, with status, progress and done date.
- **Open decisions** (up to 15) with their board, plus the number of decisions made.
- **Building blocks:** items per type – in the app with the link **Show in the knowledge graph** (section 29) –,
  **Boards** with their items and frames, and the **Verification status** (verified, unverified from AIs, changed
  since verification, verification outdated, never verified; section 20).
- **By person**.

The **By person** sections only exist as long as *Statistics per person* is turned on in the team (see
*Privacy* below).

### Creating a report

1. **New report** at the top right – with an empty list, *Create first report*.
2. Choose the **Kind**; below it, one sentence says what goes into it.
   - *Sprint report:* choose the sprint. The running one is preselected, otherwise the most recently completed one.
     If the team has no sprint yet, the dialog says so, and the button stays disabled.
   - *Weekly status:* *This week*, *Last week* or *Other…* with any day of the week you want
     (not in the future, at most two years back). Below it is the period, for example “Mon, 11/30 –
     Sun, 12/06/2026”. On Mondays *Last week* is preselected – then it is usually about the week that has just
     ended.
   - *Project status:* nothing else to choose.
3. **Title** (optional): Without a title of your own, the report is named automatically, e.g. “Sprint report: Sprint 3”,
   “Weekly status 11/30–12/06/2026” or “Project status 12/07/2026”; the field shows this title as a suggestion.
   Everyone sees the automatic title in their own language.
4. **Conclusion** (optional): write it right away or later in the view.
5. **Create report** (or Enter). The report is saved, and its view opens.

It's quicker from the sprint itself: on the task board, a sprint's “…” menu has **Create sprint
report** – the dialog opens with this sprint.

Days and weeks count in your local time; it is saved with the report. For AIs, German time applies
(Europe/Berlin).

### The list

- Newest first, filter *All · Sprint · Week · Project*. After 100 reports, *Load older* fetches the next ones.
- Each row shows the title (a click opens the report), the period, who created it (“by Anna”, “by
  Claude (Anna)”), the date and “with conclusion” if there is one. The **AI** chip shows that an AI or a
  program created it via the API.
- A row's “…” menu downloads the report as *Markdown* or *PDF*; *Delete* is only there for those who may
  delete it.
- When someone creates, changes or deletes a report – an AI too –, everyone sees it right away, without reloading.

### The view

- At the top are the title, kind, **As of** (when the numbers were frozen, e.g. “As of 12/07/2026, 02:32 PM”), who
  created the report and, if applicable, the **AI** chip; below that the team, the period and, for a sprint, its status.
- Buttons: **Markdown** and **PDF** for downloading, **Create again with current numbers** and, in the “…” menu,
  **Rename** (leave empty = the automatic title again) and **Delete**.
- **Create again with current numbers** creates a **new** report with the same settings (the same sprint,
  the same week). The old one stays as it is – so you can put two states side by side. If the sprint has been
  deleted in the meantime, this no longer works.
- Below follow the **Conclusion**, the **Good to know** box (if there are notes) and the sections of the kind.
- The view follows your language: headings, date format and automatic title switch, the numbers stay
  the same. What was written in the team (task titles, names, conclusion) stays as it is.

### The conclusion

- The conclusion says in words what the numbers mean: what went well, what didn't, what comes next. It is at the very
  top of the view and, in Markdown and PDF, right below the header.
- **Write conclusion** or **Edit** opens a text field (up to 4,000 characters; Markdown works, so **bold**,
  lists and links). **Ctrl + Enter** (Mac: Cmd + Enter) or *Save* saves, **Esc** or *Cancel* discards
  the change. If you empty the field and save, you remove the conclusion.
- Below it you see who wrote it last and when, e.g. “Conclusion by Claude (Anna) · 12/07/2026, 02:40 PM”.
- Every member can write or change the conclusion; a new version replaces the old one. The log only lists
  the first conclusion of a report.
- An AI can write the conclusion itself – Claude in the board chat (“Read the sprint report and write a conclusion”)
  or your connected AI via `incuzio_update_report`.
- Title and conclusion are the only things that can still be changed after creating a report. The numbers stay frozen.

### Downloading and sharing

- **Markdown** (`.md`): plain text with headings and tables – for wikis, repos, chat and email. The conclusion is in
  it as a quote, the burndown as a table (at most 15 days, evenly chosen; the first and last day are
  always included).
- **PDF**: for reading, printing and sending, A4 portrait – a header with title and as-of date, the conclusion in a
  box, the notes, tiles, the burndown as a chart and the tables. Long tables continue on the next page with a
  repeated header; at the bottom of each page it says “Page x of y”. The conclusion appears there as plain text
  (without bold and links) with at most 40 lines; if it is longer, the PDF points to the app.
- Both files are created in your language and carry a descriptive name made of the title and the day of creation,
  e.g. “Sprint report Sprint 3 – 2026-12-07.pdf”. Slashes in the title (for example in the date “11/30–12/06”)
  become hyphens; other characters that file names don't allow are dropped.
- A downloaded file is a copy: if you delete the report in Incuzio later, the file stays where it is.

### Good to know

If numbers come with a limitation, the **Good to know** box sits above the sections – in Markdown and PDF
too. The notes:

- **“Planned” is the sprint's assignment when this report was created** – there is no snapshot from the sprint start
  (see below). What counts as planned is then what is in the sprint when the report is created; moves during the
  sprint are not visible.
- **“Planned” is the state at the sprint's completion** – there is no snapshot from the sprint start, but there is
  one from the completion (for instance when a sprint was set straight from *Planned* to *Completed*). What counts as
  planned is then what was in the sprint at completion; moves during the sprint are not visible.
- **There is no record from the sprint's completion** – tasks and statuses are as of when the report was created.
- **Completion dates are estimated (~)** – for tasks that were already done before the task history existed
  (section 11).
- **The week was not over yet when this report was created.**
- **The activity log only goes back to …** – it only keeps about the last 3,000 entries of a team.
- **AI changes are only kept for 30 days** – for older weeks this number is missing.
- **Long lists are cut off after 300 entries** – below them it then says “… and 12 more”.
- If a report comes from a newer version of Incuzio, the view says so instead of showing something wrong.

### Sprint snapshots: what was planned at the start

So that the sprint report can show what was **planned** and what changed along the way, Incuzio records on
two occasions which tasks are in the sprint (a *snapshot*):

- **When starting** (*Start sprint*, also by an AI) – that is the plan. It is recorded only once: if you
  complete the sprint and reopen it, the first start state is kept. If there is no task in the sprint at the start,
  nothing is recorded.
- **When completing** – that is the result. If a sprint is completed again after being reopened, the new state
  counts. A report on a completed sprint therefore shows the state at completion, even if tasks later move to another
  sprint or are deleted. Deleted tasks appear faded with “(deleted)”.
  If there is no task in the sprint at completion, nothing is recorded (a state from an earlier completion
  is dropped). So the report on a sprint that was entered right away as *completed* after the fact shows the tasks
  that were assigned to it afterwards – with the note that there is no snapshot from the completion.
- **Back to planning** discards both; at the next start it begins anew. If the sprint is deleted, they disappear
  too – reports about it remain.

**Plan first, then start.** Snapshots only exist since the update that brought reports:

- Sprints that were started before that have no start state. Their report carries the note “‘Planned’ is the
  sprint's assignment when this report was created …”. From the next sprint started after the update, everything is
  there.
- A sprint that is started without tasks doesn't have one either – even if the tasks are added right after.
  The same applies when an AI creates a sprint as *active* right away.

This is the right way: create the sprint (it is then *Planned*), assign the tasks, then **Start sprint**. What is added
or removed after that shows up in the report under *Changes during the sprint*, and the *Planned* tile
shows “+n added · −n removed”.

### Who may do what

| Action | Member | Admin, Owner |
|---|:---:|:---:|
| View, create and download reports | ✓ | ✓ |
| Rename, write and change the conclusion (also on other people's reports) | ✓ | ✓ |
| Delete your own reports – including the ones your own AI created | ✓ | ✓ |
| Delete other people's reports | | ✓ |

For AIs:

- **Claude in the board chat** creates and reads reports and writes the conclusion; it can't delete.
- **A team key** (bots, scripts) may do everything except delete – deleting only with the *May delete* switch
  (section 14).
- **Your own AI** (connected to your account) may only delete if you gave it permission to delete when connecting
  it – and then only what you yourself could delete: your own reports, or all of them as Admin or Owner.

Deleting is **permanent** – there is no trash for reports. The app asks first: “‘Sprint report:
Sprint 3’ will be deleted for good. Downloaded files are not affected.”

### Log and notifications

- New reports, the first conclusion and deleted reports show up in the activity log under *Tasks* (section 12), with
  a link to the report and the title in the reader's language. Renaming and later versions of the conclusion don't
  appear there.
- If the team has set up Discord and turned on *Tasks* there (default), Discord reports these entries too.
- “New since your last visit” (section 28) counts them.

### Limits

- Up to 500 reports per team. Once the limit is reached, delete old ones first.
- Titles up to 120 characters, conclusion up to 4,000 characters.
- At most 20 new reports per minute and person or key.
- Weekly status only for weeks that have already started, and at most two years back.
- Long lists in the report are capped: per list 300 tasks, 100 changes in the sprint, 12 log entries, 30
  decisions of the week or 15 open ones, 5 dates, 10 goals and features. What's missing is noted below as
  “… and 12 more”.
- Old weeks: the activity log only keeps about 3,000 entries per team, AI changes 30 days. The task numbers
  (done, started, effort), on the other hand, come from the tasks and their history and are complete.
- **Not available (yet):** your own templates or freely composed sections, reports that are created automatically
  (say every Friday), public links without sign-in, a CSV file, a built-in AI summary (the conclusion
  is written by a person or a connected AI) and recalculating an old report – for that there is *Create again with
  current numbers*.

### Privacy

A report keeps what was there when it was created – including names and texts:

- **What's in it:** titles of tasks, sprints, decisions, boards and features; the names of the assignees and
  of those who completed something (also “Claude (Anna)”); in the weekly status up to 12 log entries with
  names; in the conclusion, whatever someone writes in it; plus who created the report and who wrote the conclusion.
- **What stays:** All of this stays in the report, even if the task is deleted later, someone leaves the team or
  the entry drops out of the log. That is the point of a snapshot – but it also means: what was removed from the
  project can still be read in old reports.
- **Sprint snapshots** store title, number, effort and status of the tasks, and the assignee only as an
  internal ID; Incuzio only fills in the name when a report is created. The snapshots disappear
  when the sprint goes back to planning, is deleted, or the team is deleted.
- **Removing:** If you no longer want something in a report, delete the report – members their own, admins
  and owners any. That works at any time and is permanent. Incuzio can't get downloaded files back;
  share them deliberately.
- **Statistics per person:** If it is turned off in the team (section 23), a new report counts nothing per person,
  and the *By person* sections are missing from **all** reports – old ones too, in the app as well as in Markdown and
  PDF. Names on individual tasks (assignee, done by) stay visible, just as on the task itself. The
  raw data that AIs fetch as JSON (REST and `incuzio_get_report`) then contains no per-person numbers either. The
  numbers counted back then are still stored, though – if the switch is turned back on, they reappear; if you
  don't want that, delete such reports.
- If Claude reads a report in the board chat, its content goes to Anthropic – like everything Claude reads (section 13).

How reports and snapshots are stored is described in section 17 under *Reports*.

### For AIs

AIs work with reports like a member – via MCP, via REST or as Claude in the board chat:

| Tool (MCP) | REST | What for |
|---|---|---|
| `incuzio_create_report` | `POST /api/v1/reports` | Create a report. `kind`: `sprint` (plus `sprint` = `active`, `last` or a sprint ID; if omitted, the running one, otherwise the most recently completed one), `weekly` (plus `week` = `current`, `last` or a day `YYYY-MM-DD`; if omitted, this week, on Mondays last week) or `project`; optional `title` and `note`. The response gives the ID and link and contains the report as Markdown. |
| `incuzio_update_report` | `PATCH /api/v1/reports/:id` | Write the conclusion (`note`; replaces the previous one, empty removes it) or rename (`title`; empty = automatic title). |
| `incuzio_list_reports` | `GET /api/v1/reports` | earlier reports, newest first; filter `kind`, pages with `limit` and `before`. |
| `incuzio_get_report` | `GET /api/v1/reports/:id` | read a report. MCP: as Markdown (`language` `en`, `de` or `tr`, default English) or as raw data (`format: json`). REST: `?format=json` (default), `md` or `pdf` in the language of the request (`X-Lang` or `Accept-Language`, otherwise English). A report as PDF is only available via REST. |
| `incuzio_delete_reports` | `DELETE /api/v1/reports/:id` | delete – only with permission to delete (see *Who may do what*); via MCP up to 20 at once. |

Claude in the board chat has the same tools without the prefix (`create_report`, `update_report`, `list_reports`,
`get_report`), but no deleting. A report that an AI creates appears in the app right away, with the **AI** chip
and its name (“Claude (Anna)”, “Build bot (API)”); everyone sees its conclusion right away. A proven sequence: complete
the sprint → create the sprint report → read it → write the conclusion with `incuzio_update_report` → share the link
(step by step in [`AI-GUIDE.md`](AI-GUIDE.md)). All parameters: [`MCP.md`](../MCP.md) and
[`API.md`](../API.md).

---

## 31. Several repos

Many projects don't live in a single repo: the web app is in one, the server in a second, the settings for running the
server in a third. Incuzio connects up to **12 repos** to one project. Boards, tasks, the *Code* page and the AIs then
see them as one whole – and it still stays clear what lives where.

**With one repo, nothing changes.** Everything in this section only appears once at least two repos belong to the
project. The examples use a team with three repos on GitHub: `studio/web` (the web app), `studio/api` (the server) and
`studio/infra` (Docker and server settings).

### Choosing repos

Two steps – first on GitHub, then in Incuzio:

1. **Share them on GitHub.** When you connect (section 24), GitHub asks which repos the app may read: pick *Only select
   repositories* and check all of the project's repos. Later you do this with **Change repos on GitHub** in the same
   card. Incuzio notices the change by itself; if not, **Rescan** helps.
2. **Choose them in Incuzio.** Under **Settings → Integrations → GitHub** you find the list **Repos in this
   project** with the note “3 of max. 12”. Every repo has the switch **Part of the project**. Only repos in the project
   are read, shown on the *Code* page and visible to AIs. Shared repos that don't belong to it (yet) are listed below
   under “… more shared repos aren't part of the project” – that's where you add them with the same switch.

Choosing repos and everything else in the list is up to Owners and Admins; everyone else sees the list – with Main
repo, “Part of the project” and “AIs may read this repo” as grayed-out switches that show the current state.

**What Incuzio chooses by itself:** On the first connection, all shared repos belong to the project, as long as there
are at most 12. If there are more (say, because a large organization shared *All repositories*), none belongs to it at
first, and the card asks: “Choose which ones belong to the project.” Repos shared later are added by themselves as
long as there is room – except with *All repositories*: there you choose every new repo yourself.

**Deselecting costs nothing.** If you take a repo out of the project, its branches, maps and the list of changed files
stay stored; they are just hidden. If you add it again, everything is back, and Incuzio fetches the file list and
branches fresh. Two things are missing after that: pushes from the time the repo didn't belong to the project (the heat
map has a gap there), and, for that time, the movement of tasks. Code references to the repo stay on the boards; as long
as it is missing, the details panel says: “Repo “infra” isn't connected – looking in all repos.”
Only **Disconnect** (the whole GitHub connection) forgets everything.

### Short name, role and description

Every repo in the list has four settings:

- **Short name** – the name the repo goes by in the project: in code references (`api:server/auth.ts`), on code cards,
  for branches on the timeline and on releases. Incuzio suggests the name after the slash (`studio/api` → `api`); if
  that's already taken, owner and name (`studio-api`), otherwise with a number appended.
  Allowed are 2–30 characters: lowercase letters, digits, `-` and `_`, starting with a letter or a digit. Below the
  field you see what a reference with it looks like. **Renaming** is safe: Incuzio remembers up to eight earlier names
  per repo – if `backend` is now called `api`, old references like `backend:server/auth.ts` keep working. The same
  applies when a repo is renamed or moved on GitHub. Earlier names stay with their repo: a newly shared repo doesn't get
  any of them as its short name, and you can't give a repo an earlier name of another repo by hand – otherwise old
  references would suddenly point to the wrong repo.
- **Role** – Frontend, Backend, Full stack, Mobile, Infrastructure, Library, Data, Docs, Other or *No role*. It helps
  people and AIs find their way around.
- **What is it for?** – one sentence, at most 200 characters, for example “Browser client in React” (line breaks
  become spaces – the sentence stays on one line, also in the briefing for AIs). It appears on the repo's
  card in the overview, in the briefing and in `list_repos`. Without it, the overview shows what the code says about
  itself (README or package description). AIs can also fill in role and sentence (`update_repo`); this shows up in the
  log.
- **AIs may read this repo** – off: AIs get neither files nor the map from this repo; they only learn that there are
  blocked repos (“1 more repo isn't shared with AIs”). The switch for the whole team (section 24)
  takes precedence.

**Code map** next to the repo opens the *Code* page with exactly this repo.

### The main repo

One repo carries the **Main repo** badge. Code references without a repo and AIs that don't name a repo look there
first. By default, the main repo is the one the team already had: if a second repo joins a connected one, the first
stays the main repo – so all existing references keep their meaning. Clicking **Main repo** on another repo changes
this; that repo has to be part of the project. If the main repo leaves the project, the next one takes over. If it's
only missing from the access granted on GitHub (say, briefly deselected), the next one takes over only for that time:
when it comes back, it's the main repo again.

Tip: Make the repo that most items on your boards point to the main repo – usually the biggest or the
oldest one.

### Short name and the `api:path` notation

In fields of type *Code reference* (such as *Code path* on modules) and on code cards, a reference names its repo by
putting the short name and a colon in front:

| Reference | means |
|---|---|
| `api:server/auth.ts` | the file `server/auth.ts` in the repo `api` |
| `api:server/` | the folder `server` in the repo `api` |
| `api:server/auth.ts:42` | line 42 of it |
| `infra:./Dockerfile` | the `Dockerfile` at the very top of `infra` (a leading `./` or `/` is dropped) |
| `studio/api:server/auth.ts` | the same with the full name instead of the short name |
| `server/auth.ts` | without a repo – Incuzio looks in all of them (see below) |

As before, you separate several references with commas. A prefix only counts if there is a repo with that name: a
path like `docs/a:b.md` or a text like `TODO: tidy up` stays what it is.

**Without a repo**, Incuzio looks in all of the project's repos:

- If **one** repo has the path, it's that one.
- If **several** have it (`README.md`, `package.json`, `src/index.ts`), the details panel shows the badge
  **ambiguous**. Until then, the main repo is meant (or, if it doesn't have the path, the first one that does).
  Next to it there is a button per repo like **Use api**: one click puts the short name in front of the path, and the
  reference is unambiguous.
- If **none** has it, it says **outdated** as before.

Code cards from the code window and items you create in the Check with **Onto the board** get the short name
automatically. If you want to be sure, always add it – AIs are explicitly asked to.

### All repos at a glance

At the top of the **Code** page is the repo picker. **All repos** shows the overview:

- **One card per repo** with short name, *Main repo* badge, role and full name (link to GitHub), the “What is it
  for?” sentence (or what the code says about itself, with its source), size in files and lines, the most common
  languages, the areas (packages or top-level folders), how many items on the boards point to it, branches and open pull
  requests. At the bottom is the state of the map – *Map ready* with its age, *Being read…*, *Waiting for a
  free slot…*, *Reading failed* or *Not read yet* – and **Open the code map**.
- **How the repos connect** – what Incuzio found in the code, as a line from repo to repo:
  - **uses package …**: one repo uses a package that is another repo itself – for example `web` uses
    `@studio/shared`, because that's the name `studio/shared` has in its `package.json`.
  - **same tables: …**: both repos describe the same database tables (from `CREATE TABLE` and
    Prisma models) – usually they share a database.
  - **same address(es): …**: both repos name the same server address, for example `/auth/login`. Usually one (the
    web app) calls the other (the server). The comparison is generous: upper and lower case and everything from `?` on
    don't count, placeholders like `:id`, `{id}`, `<id>` or `[id]` count as equal, a leading `api/` or `v1/` is dropped
    – so `/api/v1/Users/:id` and `/users/{id}` are the same address. Not counted are addresses that almost every
    service has (`/health`, `/metrics`, `/ping`, `/status`, `/version` and similar), and addresses without a fixed part.
    This is a **hint, not proof**: Incuzio doesn't detect calls, only the same address in two places. A proxy
    that rewrites addresses, or a completely different prefix, can hide a real connection; two services that happen to
    share an address look connected. **Examples** lists the places with file and line so you can check.
- **Search all repos…** – the search field finds files, functions, endpoints and tables in all repos; the
  hits carry the short name, and one click opens the repo's map at that spot.
- **Check across all repos:** **References that fit several repos** (with one button per repo; the highlighted one
  is the one that currently applies – one click opens the file there) and **Dead references** with the repo in which
  the path is missing. The list “Building blocks without an item on a board” is shown for each single repo.

If you choose a single repo, the page is exactly the one from section 25 – just for this repo. How the choice is
remembered and shown in the address is explained there under “Which repo the page shows”.

### Tasks across several repos

A task often needs changes in several repos – sign-in, for example, in the server and in the web app. Then you create
a branch with the task's number in each repo (`qb-12-login` in `web` and in `api`); both belong to #12
automatically.

- **Status:** The first branch moves the task to *In progress*, an open pull request to *Review* – as with
  one repo. After a merge, though, it only moves to *Done* once no other repo still has an open branch of the same
  task (without a pull request or with an open one). Until then it stays in *Review*, and the log says why:
  “pull request #5 merged – still open: api: qb-12-login”. With the last merge it moves to *Done*.
- **A branch isn't needed anymore?** Delete it on GitHub or close its pull request without merging – if another one is
  already merged, the task then moves to *Done* by itself. **Unlink** in the task window only removes the branch
  from the task; after that you move the task on yourself.
- **On the card**, the branch badge shows “1/2 PRs”; the task window lists every branch under **Branches and pull
  requests** with short name, state and link.
- **Timeline:** In the *Branches* lane, the short name comes before the branch (“api: qb-12-login”), releases are
  called “Release v1.0 (web)”.
- Every move made by GitHub is listed under **Settings → Activity → AI changes** (author “GitHub”) and can be
  reverted there. Without **Task status follows the branches**, nothing moves.

### Several GitHub accounts

If repos live in different accounts – the frontend in the organization, a tool in your personal account – you
connect both to the same project:

1. In the GitHub card, click **Connect another GitHub account**.
2. On GitHub, choose the other account or the organization and share the repos there.
3. Back in Incuzio, the new repos are in the list; everything above applies to them (Part of the project, at most 12
   in total, short name …).

From two accounts on, the card shows the **GitHub accounts** section with every account and the number of its repos.
**Remove account** takes the repos of this account out of the project; their branches and maps stay stored and come
back when you connect the account again. The app stays installed on GitHub – you have to uninstall it
there. If a repo is shared through two accounts, it counts once. **Disconnect** disconnects all accounts at once.

Requirement: the GitHub App must be installable in other accounts (*Any account*). How to do that is explained in
[GITHUB-SETUP.md](GITHUB-SETUP.md) (step 1, point 5).

### For AIs

- **First `incuzio_list_repos`** (REST `GET /api/v1/code/repos`): all repos with short name, role, sentence, default
  branch, size, state of the map and how they connect; with `branches` also the open branches and pull requests per
  repo (with `task` only those of one task). From two repos on, the briefing has a section *Code (GitHub)* with the
  same names.
- **`repo`** is accepted by `list_code`, `read_code`, `get_code_map`, `lookup_file` and `get_project_map` (short name
  or `owner/name`). Paths may also name the repo themselves: `api:server/auth.ts`. Without it, the only repo with
  the path applies, otherwise the main repo; list, search and overview cover all repos. If a name fits several repos
  or a branch exists in several, the answer says which ones are possible.
- **Writing:** code paths on the board always as `alias:path`. `incuzio_update_repo` (REST
  `PATCH /api/v1/code/repos/:repo`) sets role and sentence; short name, main repo, selection and AI access are set
  only by admins in the app.
- Blocked repos are missing from all answers; only their number is given. If a reference on the board points into a
  blocked repo, the AI only gets the path (`hidden`) – without the repo and without whether the file exists.
  References without a repo are looked up only in the repos the AI may read; if the path isn't found there, it counts
  as unknown, not as outdated (it could be in the blocked repo).
- The plugin for Claude Code (`/incuzio:landkarte`, `/incuzio:projektkarte`) and the `AGENTS.md` template know the
  notation.

### Limits

- **At most 12 repos** in the project (the operator changes this with `GITHUB_MAX_REPOS`).
- **Scanning:** The server scans at most two maps at the same time (`CODEMAP_BUILD_SLOTS`); the others wait.
  After a push, a map is scanned again right away only if someone has looked at it in the last 14 days –
  otherwise the next time someone looks at it. Maps of branches: six per repo, twelve in the whole team.
- **Searching and checking:** The search “in all repos” covers at most 8 repos (12 hits per kind per repo). At most
  four repos are checked against GitHub per call, each at most once per minute; the list of
  branches shows at most 100 per repo.
- **Connections between repos** are hints from the code (see above). Incuzio doesn't detect which function calls which
  endpoint in another repo.
- **Pushes from before connecting**, or from the time a repo didn't belong to the project, are unknown to Incuzio
  (heat map, “Code changed since verification”).


---

## 32. Notebooks

A notebook is a board made of **pages** instead of a canvas – similar to OneNote: on the left the list of pages,
on the right the open page with formatted text. Meant for ideas, brainstorming, meeting notes and anything you
would rather write than draw. Canvases and notebooks are listed side by side under *Boards*.

### Creating a notebook

*Boards → New board*, type **Notebook**, then a template:

| Template | First pages |
|---|---|
| Blank | one empty *First page* |
| Ideas | *Collect ideas*, *Rate* (with Top 3 and *Later*), *Next steps* (with a checklist) |
| Meetings | *Meetings* (overview) with a subpage for today's meeting |

The first pages are created in the language of the person who creates the notebook. Name, color and icon work
as for any board; a click on the name at the top left renames the notebook. The type can't be
changed later.

### The page list

- **New page** (bottom left) creates an empty page. The arrow next to it offers **Meeting notes**: a title with
  the date, below it *Date*, *Participants* and the sections *Topics*, *Decisions* and *Tasks* (as a checklist).
  Also **Table**: a page that consists only of a list as a table – columns *Item*, *Who*,
  *Due* and *Note*, three empty rows, and the title *Table* is selected so you can type over it.
- Pages can be nested up to **three levels** deep (page, subpage, sub-subpage). A page's menu
  (⋯) offers *Add subpage*, *Move up*, *Move down*, *Make it a subpage*, *Move one level up* and *Delete*.
  The small arrow in front of a page collapses and expands its subpages; the browser remembers this.
- If an AI was the last to change a page, a small spark appears next to its title.
- **Search:** The field above the list searches the titles and text of all pages in the notebook. Every word must
  appear; hits in the title come first, with an excerpt from the text below.
- **Trash** (bottom left, with a count): Deleted pages stay there together with their subpages for 30 days and can be
  restored. If the parent page no longer exists, the page goes to the top level.
- The link to a page is the notebook's address with `?page=<page-id>`. That's how tasks, the activity
  and other pages link to it. Without it, the notebook opens the page that was open last.

### Writing

- At the top is the title, below it the text. Saving happens by itself about a second after you type (top right:
  *Saving …*, *Saved*). `Ctrl + S` saves right away; switching pages and closing also
  save. Below the title you see who changed the page last and when.
- **Toolbar:** Heading 1–3, normal text, bold, italic, strikethrough, code, bulleted list, numbered
  list, checklist, quote, code block, divider, table, link, *Task from selection* and *Earlier versions*.
  It stays at the top when you scroll.
- **Tables:** The *Insert table* button puts a table with three columns below the line with the cursor: a
  header row (*Column 1* to *Column 3*, already selected – just type the name) and two empty rows. You write
  straight into the cells. `Tab` jumps to the next cell, `Shift + Tab` back, `Enter` to the cell below;
  in the last row this creates a new one. When the cursor is in a table, the **table bar** appears below the toolbar:
  insert row above or below, insert column left or right, *Delete row*,
  *Delete column* and *Delete table*. The header row always stays at the top; deleting the last column deletes the
  table. A cell holds one line of text with bold, italic, code and links; wide tables can be scrolled
  horizontally. The search also finds what's in cells.
- **Writing like in Markdown:** At the start of a line, `#`, `##`, `###` and a space become a heading,
  `-` or `*` a bulleted list, `1.` a numbered list, `[]` a checklist, `>` a quote and ```` ``` ```` a
  code block. `Tab` and `Shift + Tab` indent and outdent list items. A click on the box checks an
  item off; a new item after Enter is never already checked.
- **Links:** `Ctrl + K` opens the dialog for a web address or a page of this notebook. `[[Page title]]`
  links a page by its title; if it doesn't exist yet, the link is dashed. Links open with
  `Ctrl + click` (Mac: `Cmd + click`); for a missing page this creates the page.
- **Pasting:** Text from other programs keeps headings, lists, tables (for example from Excel or from
  web pages), bold, italic, code and links; everything else becomes plain text. A cell only takes text, on one
  line.
- The text is stored as **Markdown**, tables as Markdown tables (`| What | Who |`). AIs read and
  write it exactly this way too; pages can't hold images yet.

### Below the page: tasks and references

- **Tasks:** *Link task* creates a new task or links an existing one. If text is selected,
  *Task from selection* (toolbar) turns it straight into a task. On the task board, the page then shows up as a
  reference on the task; one click opens it.
- **Linked from:** pages (via a link or `[[Title]]`) and board items (link in their details) that point to this
  page.

### Writing together

- Everyone who has the notebook open sees the others at the top. New, renamed and moved pages appear for everyone
  right away; if someone changes the page you have open but aren't editing, it reloads.
- **Two people writing on the same page at once:** If someone saved the page while you were writing,
  nothing is overwritten. A notice with two buttons appears at the top: *Discard mine* takes the other
  version, *Keep mine* saves yours – the other one is then kept under *Earlier versions*.
- **Earlier versions:** Before someone else changes a page, Incuzio keeps the old state; while you write
  yourself, at most every 15 minutes. The last 50 versions per page are kept. Each one can be viewed and
  restored; the state before that becomes a version itself. This also lets you bring back a page that an
  AI overwrote.
- Without a connection to the server, the bar at the top shows *Connection lost*.
- **Activity:** Creating, deleting, restoring and restoring a version are listed in the log. Editing
  is listed at most once per 10 minutes and person, so that not every save while typing makes an entry.

### Claude in the notebook

- The **Claude** button at the top right opens the chat next to the page. Claude knows which page is open (“summarize
  this page”) and suggests to get started: summarize, add ideas, turn open points into tasks,
  tidy up the page.
- Claude writes straight into the pages – new pages, appending or replacing text – and everyone sees it right away.
  The page then shows “Changed by Claude (Anna)” with the *AI* badge. Claude can't delete in the chat; what it
  overwrote, *Earlier versions* brings back.

### For AIs (MCP and REST)

- **MCP:** `incuzio_list_pages` (notebooks with their page tree), `incuzio_read_page` (text as Markdown with version,
  subpages, tasks and references), `incuzio_search_pages`, `incuzio_create_pages` (up to 20 pages at once;
  subpages in the same call with `parent_index`), `incuzio_update_page` (`body` replaces the text, `append` and
  `prepend` add to it; `parent` and `after` move the page), `incuzio_delete_pages` (only with delete permission)
  and `incuzio_restore_page`. `incuzio_create_board` with `kind: "notebook"` creates a new notebook.
- **Tables** are written by an AI as a Markdown table in the text. If a table is at the end of the page, `append`
  with table rows (`| Juice | Jonas | €3 |`) adds new rows to exactly that table; otherwise the AI rewrites the page
  with `body`.
- **Protection when writing:** The AI sends the version it read as `if_version`. If the page has changed in the
  meantime, nothing is saved, and the answer gives the current state.
- **Tasks** are linked to pages by an AI the same way as to items: the page ID in `item_ids` (`incuzio_create_tasks`)
  or `link_items` (`incuzio_update_tasks`).
- **REST:** `GET/POST /api/v1/boards/:boardId/pages`, `GET/PATCH/DELETE /api/v1/boards/:boardId/pages/:pageId`
  (`?format=md` returns the page as Markdown; `ifVersion` when changing; on a conflict the server answers with 409
  and the current state), `POST /api/v1/boards/:boardId/pages/:pageId/restore` and `GET /api/v1/pages/search?q=…`.
- Tools for items (`read_board`, `create_items` …) reject a notebook and point to the page tools;
  the page tools reject a canvas.
- The limits are in section 16.
