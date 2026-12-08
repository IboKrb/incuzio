// Erzeugt MCP.md: alle MCP-Werkzeuge mit Beschreibung und Parametern – direkt aus server/mcp.ts, damit die Doku
// immer zum Code passt.
//   npm run docs            (Adresse steht im Skript in package.json)
//   node scripts/mcp-docs.ts https://andere-adresse.example
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Der Server-Code öffnet beim Laden eine Datenbank – für die Doku eine leere, wegwerfbare, nie die echte
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-docs-'));
process.env.DATA_DIR = DATA_DIR;
const { db } = await import('../server/db.ts');
const { mcpToolDocs, mcpInstructions } = await import('../server/mcp.ts');
const { mcpInfo } = await import('../server/api-catalog.ts');
const { agentsMd, codexSetup } = await import('../shared/agents-md.ts');

const origin = (process.argv[2] || process.env.PUBLIC_URL || 'https://DEINE-ADRESSE').replace(/\/+$/, '');
const info = mcpInfo(origin);

interface Row { name: string; type: string; required: boolean; values?: string; description: string }

/** Felder eines JSON-Schemas flach auflisten: verschachtelte Objekte als „a.b“, Listen als „a[].b“. */
function rows(schema: any, prefix = '', requiredHere: string[] = schema?.required ?? []): Row[] {
  const out: Row[] = [];
  for (const [key, prop] of Object.entries<any>(schema?.properties ?? {})) {
    const name = prefix + key;
    const isArray = prop.type === 'array';
    const inner = isArray ? prop.items ?? {} : prop;
    const type = isArray ? `Liste${inner.type ? ` von ${inner.type === 'object' ? 'Objekten' : inner.type}` : ''}` : prop.type ?? (prop.anyOf ? prop.anyOf.map((x: any) => x.type).join(' oder ') : '–');
    const values = (inner.enum ?? prop.enum)?.filter((v: unknown) => v !== '').map((v: unknown) => `\`${v}\``).join(', ');
    out.push({ name, type, required: requiredHere.includes(key), values, description: String(prop.description ?? inner.description ?? '').replace(/\s+/g, ' ').trim() });
    if (inner.type === 'object' && inner.properties) out.push(...rows(inner, `${name}${isArray ? '[]' : ''}.`, inner.required ?? []));
  }
  return out;
}

const esc = (s: string) => s.replace(/\|/g, '\\|');
const tools = mcpToolDocs();
const lines: string[] = [
  '# Incuzio – MCP-Werkzeuge',
  '',
  '> Erzeugt mit `npm run docs` aus `server/mcp.ts` – nicht von Hand bearbeiten.',
  '',
  'Incuzio ist über das **Model Context Protocol (MCP)** erreichbar. Jeder MCP-fähige Agent (Claude Desktop, Claude Code, Cursor, eigene Agenten) arbeitet damit auf den Boards wie ein Mitglied des Teams.',
  '',
  '## Verbinden',
  '',
  `- **Adresse:** \`${info.url}\``,
  `- **Transport:** ${info.transport}`,
  '- **Anmeldung mit dem eigenen Konto (OAuth 2.1, empfohlen für Menschen mit eigener KI):** Ohne Schlüssel verbinden – der Server antwortet mit 401 und verweist auf `/.well-known/oauth-protected-resource/mcp`; die KI registriert sich selbst, öffnet den Browser, man wählt das Team und erlaubt. Die KI arbeitet dann mit den Rechten ihres Menschen, die Aktivität zeigt „Claude (Anna)“. Zugangs-Schlüssel gelten 1 Stunde und werden automatisch erneuert; trennen lässt sich jede Verbindung unter *Integrationen → Deine KI verbinden*.',
  `- **Anmeldung mit Team-Schlüssel (für Bots und Skripte):** Header \`${info.auth}\` – ein Team-API-Schlüssel (in der App unter *Integrationen → API-Schlüssel*).`,
  '- **Löschen:** Werkzeuge mit „braucht Lösch-Erlaubnis“ erscheinen nur, wenn das Löschen erlaubt ist – beim Team-Schlüssel durch einen Admin, bei der eigenen KI beim Verbinden oder später unter Integrationen. Gelöschtes liegt 30 Tage im Papierkorb.',
  '',
  'Claude Code mit dem eigenen Konto (danach in Claude Code `/mcp` → incuzio → Authenticate):',
  '',
  '```bash',
  `claude mcp add --transport http incuzio ${info.url}`,
  '```',
  '',
  'Claude Code mit Team-Schlüssel:',
  '',
  '```bash',
  info.setup.claudeCode,
  '```',
  '',
  'Codex (CLI, IDE-Erweiterung und Desktop-App teilen sich die Einstellung) mit dem eigenen Konto – beim zweiten Befehl öffnet sich der Browser. Ausführlich mit AGENTS.md-Vorlage: [docs/CODEX.md](docs/CODEX.md).',
  '',
  '```bash',
  ...codexSetup(info.url),
  '```',
  '',
  'Konfiguration als JSON (Cursor, Claude Desktop über eine `mcpServers`-Datei, eigene Clients):',
  '',
  '```json',
  JSON.stringify(info.setup.json, null, 2),
  '```',
  '',
  'Clients, die nur lokale (stdio-)Server kennen, verbinden sich über eine Brücke wie `mcp-remote`:',
  '',
  '```bash',
  `npx mcp-remote ${info.url} --header "Authorization: Bearer qb_…"`,
  '```',
  '',
  '## Arbeitsanleitung des Servers',
  '',
  'Diesen Text bekommt jeder Client beim Verbinden mitgeliefert:',
  '',
  // Leerzeile zwischen den Absätzen, sonst fließt der Text im Zitat zu einem Absatz zusammen
  mcpInstructions().split('\n').map((l) => `> ${l}`).join('\n>\n'),
  '',
  '## Übersicht',
  '',
  '| Werkzeug | Zweck | Hinweise |',
  '|---|---|---|',
  ...tools.map((t) => {
    const flags = [t.annotations.readOnlyHint ? 'nur lesen' : '', t.annotations.destructiveHint ? 'löscht' : '', t.needsDelete ? 'braucht Lösch-Erlaubnis' : '', t.annotations.idempotentHint && !t.annotations.readOnlyHint ? 'wiederholbar' : ''].filter(Boolean).join(', ');
    return `| [\`${t.name}\`](#${t.name.replace(/_/g, '_')}) | ${esc(t.title)} | ${flags || '–'} |`;
  }),
  '',
  '## Werkzeuge im Einzelnen',
  '',
];
for (const t of tools) {
  lines.push(`### ${t.name}`, '', `**${t.title}**${t.needsDelete ? ' · braucht Lösch-Erlaubnis' : ''}${t.annotations.readOnlyHint ? ' · nur lesen' : ''}`, '', t.description, '');
  const r = rows(t.schema);
  if (r.length) {
    lines.push('| Parameter | Typ | Pflicht | Werte | Beschreibung |', '|---|---|---|---|---|');
    for (const row of r) lines.push(`| \`${row.name}\` | ${esc(row.type)} | ${row.required ? 'ja' : ''} | ${row.values ? esc(row.values) : ''} | ${esc(row.description)} |`);
    lines.push('');
  } else lines.push('Keine Parameter.', '');
}
fs.writeFileSync(new URL('../MCP.md', import.meta.url), lines.join('\n'));
console.log(`MCP.md geschrieben (${tools.length} Werkzeuge, Adresse ${origin})`);
// Die AGENTS.md-Vorlage für Codex & Co. – dieselbe, die die Integrationen-Seite zum Kopieren anbietet
fs.mkdirSync(new URL('../codex/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../codex/AGENTS.md', import.meta.url), agentsMd(info.url));
console.log('codex/AGENTS.md geschrieben');
// Die wegwerfbare Datenbank wieder wegräumen
db.close();
fs.rmSync(DATA_DIR, { recursive: true, force: true });
process.exit(0);
