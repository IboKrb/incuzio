# Incuzio plugin for Claude Code

Connects Claude Code to your project's [Incuzio](https://incuzio.com) board. From the first message on, Claude knows the
project's goal, structure, decisions and rules – and writes back what it learns.

## What it does

- **At the start of every session** Claude is told to fetch the project briefing from the board.
- **Before changing code** Claude looks up which building block a file belongs to and which rules, decisions and open
  tasks apply to it (file → building block).
- **Work markers:** when Claude works on something for longer, everyone on the board sees that Claude is working there.
- **Commands** (the command names are German, the instructions for Claude are English):
  - `/incuzio:landkarte` – draws the code map of the repo onto the board (apps, modules, interfaces, data stores, with
    code paths and connections).
  - `/incuzio:ablauf` – traces a process through the code ("What happens on login?") or builds a tour, and draws it as
    a flow you can play step by step in the app.
  - `/incuzio:projektkarte` – writes `PROJECT_MAP.md` into the repo, generated from the board.
  - `/incuzio:abschluss` – at the end, writes back what changed and what was learned.
- **Several repos:** if your Incuzio project has more than one GitHub repo (web app, server, infrastructure …), Claude
  asks the board which repos there are (`incuzio_list_repos`) and writes code paths with the repo's short name, e.g.
  `api:server/auth.ts`. `/incuzio:landkarte` draws one app per repo, and `/incuzio:projektkarte` writes the
  `PROJECT_MAP.md` for the repo it runs in. Install the plugin in each repo where you work.

## Install

In your repository:

```bash
claude plugin marketplace add IboKrb/incuzio
claude plugin install incuzio@incuzio --scope project
```

`--scope project` turns the plugin on for this repository only. Everyone on the team runs these two commands once.

The marketplace file is `.claude-plugin/marketplace.json` in the root of the
[Incuzio repository](https://github.com/IboKrb/incuzio); the plugin itself lives in `claude-plugin/plugins/incuzio/`.

## Server address

By default the plugin connects to the hosted instance `https://app.incuzio.com` (invite only). If you run Incuzio on
your own server, set `INCUZIO_URL` to its address – without a trailing slash and without `/mcp` – and start Claude Code
from that shell:

```bash
export INCUZIO_URL=https://incuzio.example.com
```

```powershell
$env:INCUZIO_URL = "https://incuzio.example.com"
```

The plugin builds the MCP address as `${INCUZIO_URL:-https://app.incuzio.com}/mcp`. To keep the setting, put it in your
shell profile or your system's environment variables. How to run your own server is described in the
[main README](../README.md).

## Sign in

**With your own account (OAuth, recommended):** in Claude Code run `/mcp`, pick **plugin:incuzio:incuzio** and choose
**Authenticate**. Claude Code registers itself with your Incuzio server and opens the browser. There you sign in, pick
the team and allow access (deleting is off unless you allow it). Claude then works with your rights, and the activity
log shows "Claude (<your name>)". Access keys last one hour and are renewed automatically; after 60 days without use
you sign in again. You can disconnect at any time on the team's **Integrations** page under *Connect your AI*.

**With a team API key (bots, scripts, machines without a browser):** a team admin creates the key on the
**Integrations** page under *API keys* (keys start with `qb_`). The plugin's server entry has no place for a key
on purpose – a fixed `Authorization` header would stop the OAuth sign-in for everyone else. Add the server yourself
instead (with your own server's address, if you run one) and turn the plugin's server off in `/mcp`:

```bash
claude mcp add --transport http incuzio https://app.incuzio.com/mcp --header "Authorization: Bearer qb_YOUR_KEY"
```

The commands and the start hint keep working, because they refer to the tools by name (`incuzio_get_briefing` …), not by
server. In Claude Code the plugin's tools are called `mcp__plugin_incuzio_incuzio__incuzio_…`, a server you added
yourself as above gives `mcp__incuzio__incuzio_…` – use these names in permission rules.

## What the plugin contains

Only instructions for Claude (skills, one start hint) and the address of the Incuzio MCP server. No data, no keys. The
server stores only hashes of access keys.

## License

Incuzio and this plugin are published under the [PolyForm Noncommercial License 1.0.0](../LICENSE). The code is
source-available, but this is not an OSI-approved open-source license. Commercial use (companies, startups, paid
projects) needs a separate license, and getting one should be easy: write to hallo@incuzio.com and we'll find a fair
arrangement that fits your size.

## Kurz auf Deutsch

Das Plugin verbindet Claude Code mit dem Incuzio-Board eures Projekts: Claude holt sich zu Beginn das Briefing, schlägt
vor Code-Änderungen nach, zu welchem Baustein eine Datei gehört, und schreibt am Ende zurück, was es gelernt hat.
Installieren mit `claude plugin marketplace add IboKrb/incuzio` und `claude plugin install incuzio@incuzio --scope project`,
dann in Claude Code `/mcp` → **plugin:incuzio:incuzio** → **Authenticate**. Wer einen eigenen Server betreibt, setzt
vorher die Umgebungsvariable `INCUZIO_URL` (z. B. `https://incuzio.example.com`, ohne `/mcp` am Ende). Hat das Projekt
mehrere Repos, schreibt Claude Code-Pfade mit dem Kurznamen des Repos (`api:server/auth.ts`); das Plugin gehört dann in
jedes Repo, in dem ihr arbeitet. Für Firmen und bezahlte Projekte gibt es eine eigene Lizenz, und die soll unkompliziert
sein: Schreibt einfach an hallo@incuzio.com, wir finden eine faire Lösung, die zu eurer Größe passt.
