# Incuzio – Dokumentation

| Datei | Wofür |
|---|---|
| [`HANDBUCH.md`](HANDBUCH.md) | **Alles über Incuzio:** jede Funktion der App, Bedienung, alle Tastenkürzel, Rechte, Aufgaben und Sprints, ER-Modelle, Export, Claude im Chat, Integrationen, Limits, Datenmodell, Betrieb |
| [`KI-ANLEITUNG.md`](KI-ANLEITUNG.md) | **Kurzanleitung für KI-Agenten** (1–2 Seiten): verbinden, Arbeitsregeln, typische Abläufe mit Beispielen – zum Einfügen in den System-Prompt |
| [`CODEX.md`](CODEX.md) | **Incuzio mit Codex:** verbinden, `AGENTS.md`-Vorlage ([`../codex/AGENTS.md`](../codex/AGENTS.md)), ausprobieren, was bei Codex anders ist |
| [`GITHUB-EINRICHTEN.md`](GITHUB-EINRICHTEN.md) | **GitHub anbinden** (für alle, die Incuzio selbst betreiben): die GitHub App einmal anlegen, die Werte beim Hoster eintragen, ein oder mehrere Repos verbinden |
| [`GITHUB-SETUP.md`](GITHUB-SETUP.md) | Dieselbe Anleitung auf Englisch (*the same guide in English*) |
| [`../MCP.md`](../MCP.md) | Nachschlagewerk **MCP**: Verbinden und alle `incuzio_…`-Werkzeuge mit allen Parametern (aus dem Code erzeugt) |
| [`../API.md`](../API.md) | Nachschlagewerk **REST-API**: alle Endpunkte mit Parametern, curl-Beispielen und Beispielantworten (aus dem Code erzeugt) |

In allen Beispielen steht `https://incuzio.example.com` für die Adresse deines eigenen Servers – setz dort deine
Adresse ein. Eine gehostete Instanz gibt es unter `https://app.incuzio.com` (nur mit Einladung).

## Was gebe ich meiner KI?

- **Agent mit MCP** (Claude Desktop, Claude Code, Cursor …): `KI-ANLEITUNG.md` als Anleitung, dazu `MCP.md` zum
  Nachschlagen. Für Fragen zur App auch `HANDBUCH.md`.
- **Codex** (und andere, die `AGENTS.md` lesen): `CODEX.md` Schritt für Schritt; die Vorlage `codex/AGENTS.md` kommt
  ins Repo des Projekts.
- **Agent, der die REST-API benutzt** (eigene Skripte, Bots, n8n …): `KI-ANLEITUNG.md` und `API.md`. Die API beschreibt
  sich außerdem selbst unter `https://incuzio.example.com/api/v1/endpoints`.
- **Nur Fragen zur App** (wie geht X, welche Tasten, wer darf was): `HANDBUCH.md`.

Eine KI, die sich per MCP verbindet, bekommt die Arbeitsregeln zusätzlich vom Server mitgeliefert – die Anleitung hilft
trotzdem, weil sie Beispiele und den Zusammenhang erklärt.

`API.md`, `MCP.md` und `codex/AGENTS.md` erzeugt `npm run docs` neu, sobald sich Endpunkte, Werkzeuge oder die
Vorlage (`shared/agents-md.ts`) ändern – bitte nicht von Hand bearbeiten. `HANDBUCH.md`, `KI-ANLEITUNG.md`, `CODEX.md`,
`GITHUB-EINRICHTEN.md` und `GITHUB-SETUP.md` werden von Hand gepflegt – wer die eine GitHub-Anleitung ändert, zieht die
andere nach.
