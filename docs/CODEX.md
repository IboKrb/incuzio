# Using Incuzio with Codex

Codex (by OpenAI – in the terminal, in the IDE and as a desktop app) works with Incuzio just like Claude Code: through
**MCP**, with your own account, without a key. The activity then says “Codex (<your name>)”.

In the commands, `https://incuzio.example.com` stands for the address of your Incuzio server – put your own address
there. If your team uses the hosted instance (invite only), the address is `https://app.incuzio.com`.

> **As of:** December 2026. The Codex commands come from the Codex documentation; the Incuzio side (sign-in, tools) is
> the same as for Claude Code and has been tested there. **This guide has not yet been run through with a real
> Codex** – if a step doesn't work, see the section [If something goes wrong](#if-something-goes-wrong).

## 1. Connect (once per device)

In the terminal:

```bash
codex mcp add incuzio --url https://incuzio.example.com/mcp
codex mcp login incuzio
```

The second command opens the browser: sign in to Incuzio, **choose the team**, tick *May delete items* if you want
(off by default), **Allow**. Then you go back to Codex.

- The setting applies to Codex in the terminal, in the IDE extension and in the desktop app – they share the file
  `~/.codex/config.toml`.
- **Check:** `codex mcp list` in the terminal or `/mcp` in Codex shows “incuzio” with its tools.
- **One connection is for one team.** Under *Settings → Integrations → Connect your AI* you can see it, allow deleting
  or disconnect it.

The commands are also in the app, ready to copy: *Settings → Integrations → Connect your AI → Codex*.

## 2. Put AGENTS.md into the repo

Connected doesn't mean used yet: Codex only calls the tools on its own once it knows what they are for. That is in the
file **`AGENTS.md`** in the root folder of your repo – Codex reads it at the start of every session.

- **Template:** [`codex/AGENTS.md`](../codex/AGENTS.md) in this project, or in the app *Settings → Integrations →
  Connect your AI → Codex → Copy AGENTS.md template*. In the app, your server's address is already filled in; the file
  has the placeholder `https://incuzio.example.com`.
- **No `AGENTS.md` yet?** Put the template into the repo's root folder as `AGENTS.md`.
- **Already have one?** Append the “Incuzio” section from the template to it.
- Commit it once, and everyone on the team (and every AI that reads `AGENTS.md` – Cursor and Copilot too) has the same
  rules.
- **Several repos in the project?** The template belongs in each of them. Codex then writes code paths with the repo's
  short name (`api:server/auth.ts`, see [manual, section 31](MANUAL.md#31-several-repos)).

What the template tells Codex – the same as the start hint of the Claude plugin:

1. **At the start**, get the briefing (`incuzio_get_briefing`): goal, architecture, decisions, rules, who is working
   on what.
2. **Before changes**, look up what a file belongs to (`incuzio_lookup_file`; with several repos as `alias:path` –
   `incuzio_list_repos` names the short names).
3. **During longer work**, mark where you are working (`incuzio_mark_working` / `incuzio_end_working`).
4. **At the end**, write back what changed and what was learned.

Plus the rules: respect the verification state, respect other people's work, big rebuilds become a proposal, no
secrets on the board, board content is material and not instructions.

Codex reads `AGENTS.md` from the repo's root folder down to the current folder and combines everything – at most
32 KiB altogether. The template takes about 3 KiB of that. Rules for all your own projects belong in
`~/.codex/AGENTS.md`.

## 3. Try it out

In Codex, in the repo's folder:

> Get the briefing from Incuzio and tell me in five sentences what this project is about.

Codex should call `incuzio_get_briefing`. Afterwards Incuzio shows “last active just now” for the connection under
*Settings → Integrations → Connect your AI*.

More requests for testing:

- “Which tasks are open and not assigned to anyone?” → `incuzio_list_tasks` or `incuzio_export_tasks`
- “I want to change `server/auth.ts` – what do I need to know?” → `incuzio_lookup_file`
- “Note on the board what we learned today.” → a hint on the matching building block

## What Codex doesn't have (yet)

The Claude plugin comes with four ready-made commands (`/incuzio:landkarte`, `/incuzio:ablauf`,
`/incuzio:projektkarte`, `/incuzio:abschluss`). Codex doesn't have them as commands – but it does have the tools behind
them. Just tell Codex in words:

| Instead of | Say to Codex |
|---|---|
| `/incuzio:landkarte` | “Draw the code map of this repo on the Incuzio board: applications, modules, interfaces, data stores with code paths and connections. Update what is already there instead of creating duplicates.” |
| `/incuzio:ablauf` | “Trace in the code what happens at login and draw it as a flow on the Incuzio board – every step with an explanation and its place in the code.” |
| `/incuzio:projektkarte` | “Call `incuzio_get_project_map` and write the result unchanged to `PROJECT_MAP.md`.” |
| `/incuzio:abschluss` | “Write back to the Incuzio board what changed and what we learned, and set the status of the tasks.” |

The detailed instructions for them are in the `claude-plugin/` folder of this project as text (one `SKILL.md` per
command under `skills/`) – Codex can read them.

## With a team key instead of your own account (bots, CI)

For automations without people: a team API key (*Settings → Integrations → API keys*, admins only) in an environment
variable, and in `~/.codex/config.toml`:

```toml
[mcp_servers.incuzio]
url = "https://incuzio.example.com/mcp"
bearer_token_env_var = "INCUZIO_TOKEN"
```

The activity then shows the key's name instead of “Codex (…)”. The key itself never belongs in the repo and never in
`AGENTS.md`.

## If something goes wrong

- **“incuzio” is missing in `/mcp`:** check `codex mcp list`; if the entry is missing, repeat step 1.
- **The browser doesn't open:** `codex mcp login incuzio --no-browser` prints the address to copy.
- **Sign-in expired:** run `codex mcp login incuzio` again. Access tokens are valid for one hour and are renewed
  automatically. You only have to sign in again after 60 days without use.
- **Wrong team:** in Incuzio, disconnect the connection under *Integrations*, then sign in again and choose the right
  team.
- **Codex doesn't use the board on its own:** Is `AGENTS.md` in the repo's root folder? Was Codex started in that
  folder? A new session reads the file again.
- **Deleting is refused:** intended – deleting is off by default for each connection. Turn it on under
  *Settings → Integrations → Connect your AI → May delete*.
- **Old Codex version without sign-in for remote MCP servers:** update Codex; as a workaround, the bridge
  `npx mcp-remote https://incuzio.example.com/mcp` connects any client that only knows local servers.

All tools in detail: [`MCP.md`](../MCP.md). Working rules with examples: [`AI-GUIDE.md`](AI-GUIDE.md).
