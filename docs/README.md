# Incuzio – Documentation

| File | What it is for |
|---|---|
| [`MANUAL.md`](MANUAL.md) | **Everything about Incuzio:** every feature of the app, how to use it, all keyboard shortcuts, permissions, tasks and sprints, ER models, export, Claude in the chat, integrations, limits, data model, operations |
| [`AI-GUIDE.md`](AI-GUIDE.md) | **Short guide for AI agents** (1–2 pages): connecting, working rules, typical workflows with examples – to paste into the system prompt |
| [`CODEX.md`](CODEX.md) | **Incuzio with Codex:** connecting, `AGENTS.md` template ([`../codex/AGENTS.md`](../codex/AGENTS.md)), trying it out, what is different with Codex |
| [`GITHUB-SETUP.md`](GITHUB-SETUP.md) | **Connecting GitHub** (for everyone who runs Incuzio themselves): create the GitHub App once, enter the values at your host, connect one or several repos |
| [`I18N.md`](I18N.md) | **Translations:** how texts in app and server are translated, how to add a language |
| [`../MCP.md`](../MCP.md) | Reference for **MCP**: connecting and all `incuzio_…` tools with all parameters (generated from the code) |
| [`../API.md`](../API.md) | Reference for the **REST API**: all endpoints with parameters, curl examples and example responses (generated from the code) |

In all examples, `https://incuzio.example.com` stands for the address of your own server – put your own address
there. A hosted instance is available at `https://app.incuzio.com` (invite only).

## What do I give my AI?

- **Agent with MCP** (Claude Desktop, Claude Code, Cursor …): `AI-GUIDE.md` as its guide, plus `MCP.md` to look
  things up. For questions about the app, also `MANUAL.md`.
- **Codex** (and others that read `AGENTS.md`): `CODEX.md` step by step; the template `codex/AGENTS.md` goes into the
  project's repo.
- **Agent that uses the REST API** (your own scripts, bots, n8n …): `AI-GUIDE.md` and `API.md`. The API also describes
  itself at `https://incuzio.example.com/api/v1/endpoints`.
- **Only questions about the app** (how does X work, which keys, who may do what): `MANUAL.md`.

An AI that connects through MCP also gets the working rules from the server – the guide still helps, because it
explains examples and the context.

`npm run docs` regenerates `API.md`, `MCP.md` and `codex/AGENTS.md` whenever endpoints, tools or the template
(`shared/agents-md.ts`) change – please don't edit them by hand. `MANUAL.md`, `AI-GUIDE.md`, `CODEX.md`,
`GITHUB-SETUP.md` and `I18N.md` are maintained by hand.
