---
name: ablauf
description: Traces a process through the code (e.g. “What happens on login?”) or puts together an onboarding tour and draws it on the Incuzio board as a flow you can play – every step with an explanation and its place in the code.
disable-model-invocation: true
---

# Draw a flow or a tour

Goal: the board shows step by step what happens in a process – so that a human can go through it in the app with the
**Play** button: the view flies from step to step and shows the explanation and the place in the code.

Your human names the process (“What happens on login?”, “How does a change reach the others?”) or asks for a **tour**
(“Walk a new developer through the backend”). If that's missing, ask once.

## 1. Understand

- `incuzio_get_briefing`, then `incuzio_search_items` for the process – if the flow already exists, **update it**
  instead of creating it twice. Don't rewrite verified content by humans.
- Follow the code: find the entry point (`incuzio_get_code_map` with `search` if the team has connected GitHub,
  otherwise search the repo), then follow the calls – from the click through the server to the database. Only read the
  places you need. Never read `.env`, keys or credentials and never write them on the board.
- Watch out for **aborts and branches** (wrong password, too many attempts, missing permissions). They belong in it.

## 2. Draw

- Board: an existing matching one (e.g. “Flows”, “Tech”), otherwise create “Flows” with `incuzio_create_board`.
  Set `incuzio_mark_working`.
- `incuzio_create_diagram` with `title` “Flow: …” or “Tour: …”:
  - One node per step. `text`: short, as an action (“Check the password”). `description`: two or three sentences –
    **what** happens and **why it's done this way**, plus pitfalls. The start as `ellipse`, decisions as `diamond`.
  - The place in the code goes into the type's fields: nodes with the `role` module or interface (use the names from
    `incuzio_get_structure`) and the code path field (e.g. `server/auth.ts`); where no type fits, write the place into
    the `description` (`server/routes.ts:173`).
  - Edges in flow direction, branches with a `label` (“yes” / “no”, “correct” / “wrong”).
  - Rule of thumb: 5 to 12 steps. A tour is a chain without branches: one building block per stop, in the order in
    which it is best to get to know them.
- If a stop already has a building block on the code map, connect the step to it (connection “part of”) instead of
  repeating the description.

## 3. Finish

- `incuzio_end_working`.
- Tell your human where the flow is, that they can go through it with **Play** (select the frame, then the button
  with the triangle at the top right) and **mark it as verified** afterwards – and what you couldn't back up for sure.
  If the code of a step changes later, the board shows “Code changed since verification” on that step.
