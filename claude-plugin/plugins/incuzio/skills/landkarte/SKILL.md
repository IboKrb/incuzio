---
name: landkarte
description: Draws or updates the code map of this repo on the Incuzio board – apps, modules, interfaces and data stores with code paths and connections.
disable-model-invocation: true
---

# Draw the code map

Goal: the board shows what the code consists of and how the parts fit together – so that humans and AIs understand
the code through the board and `incuzio_lookup_file` finds the building block for every file. Work thoroughly, but at
the level of building blocks, not file by file.

## 1. Understand what already exists

- `incuzio_get_briefing` and `incuzio_get_structure` (which types, fields and connection types exist).
- **Several repos?** If the briefing has a section *Code (GitHub)*, the project has more than one repo. Call
  `incuzio_list_repos`: it names each repo's short name (alias), role and purpose and how the repos connect. Find out
  which one you are in (`git remote get-url origin` → `owner/name`) and draw it as its own app. If a repo has no role
  or purpose yet, fill it in with `incuzio_update_repo` (`role`, `about` – one sentence).
- `incuzio_search_items` with `roles` for apps, modules, interfaces and data stores (take the names from the
  structure, e.g. `["App", "Module", "Interface", "Data store"]`). **Update what exists instead of creating it
  twice.** Don't rewrite verified content by humans – only add to it or ask with `incuzio_add_comment`.

## 2. Read the code

- If the team has connected GitHub, start with `incuzio_get_code_map` (without `path`): Incuzio has then already
  analyzed the code – suggested building blocks (folders), who uses whom, tables, external packages and the
  **comparison** (building blocks without an item on any board, references that point nowhere). With `path` = folder or
  file you go deeper. That saves reading many files. The folders are only suggestions: combine them into sensible,
  domain-level building blocks. With several repos, the call without `path` gives the overview of all repos; add
  `repo` (short name) for the map of one, or put the repo into the path (`path: "api:server"`). If the tool answers
  that no repo is connected, read the code yourself as described below.
- README, package and workspace files (e.g. `package.json`, `pnpm-workspace.yaml`, `pyproject.toml`, `go.mod`),
  the folder structure, entry points, routes and endpoints, the database schema.
- **Don't read and never write on the board:** `.env`, keys, credentials, personal data.

## 3. Draw

- Board: use an existing matching board (e.g. “Code map” or “Tech”), otherwise create “Code map” with
  `incuzio_create_board`. Then set `incuzio_mark_working` for this board.
- Draw with `incuzio_create_diagram` – nodes with `role`, `title`/`text`, `description` (one or two sentences on what
  the building block is for) and `props`:
  - **App** for each app, server or client (field tech, if it exists).
  - **Module** for each domain building block, usually a folder or a central file. In the **code path** field the path
    relative to the repo, several separated by commas (e.g. `server/auth.ts, server/routes.ts`). A folder ends with `/`.
    With several repos, put the short name in front of every path: `api:server/auth.ts`, `api:server/` – otherwise
    the reference can be ambiguous.
  - **Interface** only for important paths (route groups, events, public functions), with a code reference.
  - **Data store** for the database, important groups of tables, file storage, caches.
- Groups (`groups`) per app, edges with `relation`: calls, reads / writes, depends on, part of (names from the
  structure). With several repos: one app per repo; the connections `incuzio_list_repos` names (shared package, same
  tables, same addresses) are hints for edges between the apps – check them in the code before you draw them.
- Rule of thumb: 8 to 30 building blocks. Better a clear map than every file.
- Frames get a summary as their `description` (`incuzio_update_items`).

## 4. Finish

- `incuzio_end_working`.
- Briefly tell your human what is new, what was updated and what is uncertain – and that they can check the building
  blocks in the app (“Mark as verified”). Until then, everything you created counts as unverified.
- Offer to generate the project map for the repo (`/incuzio:projektkarte`).
