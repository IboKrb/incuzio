---
name: projektkarte
description: Generates the PROJECT_MAP.md file in the repo from the Incuzio board – the briefing plus an overview “file → building block”.
disable-model-invocation: true
---

# Generate the project map for the repo

1. Find out which repo you are in: `git remote get-url origin` → `owner/name` (e.g. `studio/api` from
   `git@github.com:studio/api.git` or `https://github.com/studio/api`).
2. Call `incuzio_get_project_map` with `repo` = that `owner/name`. With a single repo it makes no difference; with
   several, the file then contains only the references into this repo. If the answer says the repo isn't connected, call
   it without `repo` (all references, with a *Repo* column) and tell your human.
3. Write the result **unchanged** to `PROJECT_MAP.md` in the root folder of the repo (replace an existing file).
   The file is only ever generated, never edited by hand – changes belong on the board.
4. Tell your human that the file is updated and they can commit it if they want. Don't commit it yourself.

If the Incuzio tools are missing, say: “/mcp → plugin:incuzio:incuzio → Authenticate”.
