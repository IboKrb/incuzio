---
name: abschluss
description: At the end of a work session, writes back to the Incuzio board what changed and what was learned – hints, code paths, task status – and ends your own work marks.
disable-model-invocation: true
---

# Report back to the board

Record what the next person (or AI) needs to know. Short, concrete, nothing made up.

1. **What was done?** Collect the changed files (e.g. `git status` / `git diff --stat`) and find the affected building
   blocks with `incuzio_lookup_file`.
2. **Record insights:** pitfalls, rules, surprising behavior as a **hint** (type from the structure, field
   importance) with `incuzio_create_items` next to the building block and connected to it – or as a comment
   (`incuzio_add_comment`) if it's only a small thing. Decisions that were made as a **decision** with its reasoning.
3. **Keep the map current:** new modules or moved files → add the code path to the building block
   (`incuzio_update_items` with `props`). If a building block is missing entirely, create it.
4. **Tasks:** set the status of the tasks you worked on with `incuzio_update_tasks`; create follow-up tasks if something
   is left open.
5. **End work marks:** `incuzio_end_working`.
6. Tell your human in three or four sentences what is on the board now. All of it counts as unverified until they
   check it.

No secrets, no personal data on the board.
