// Claude-Einstellungen eines Teams: API-Schlüssel (verschlüsselt abgelegt), Modell und Verbrauch.
import { db, get, run } from './db.ts';
import { seal, unseal } from './secrets.ts';
import { AI_MODELS } from '../shared/types.ts';
import type { AiModel, AiSettings } from '../shared/types.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS ai_usage (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    input INTEGER NOT NULL DEFAULT 0,
    output INTEGER NOT NULL DEFAULT 0,
    replies INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (team_id, day)
  );
`);

export const DEFAULT_MODEL: AiModel = 'claude-opus-5-5';
export const isModel = (v: unknown): v is AiModel => AI_MODELS.some((m) => m.id === v);

export interface TeamAi {
  /** Schlüssel im Klartext – verlässt den Server nur in Richtung Anthropic */
  key: string | null;
  source: 'team' | 'server' | null;
  model: AiModel;
}

/** Der Schlüssel des Teams gewinnt; sonst gilt ANTHROPIC_API_KEY des Servers, falls gesetzt. */
export function teamAi(teamId: string): TeamAi {
  const t = get<{ claude_key: string | null; claude_model: string | null }>('SELECT claude_key, claude_model FROM teams WHERE id = ?', teamId);
  const own = unseal(t?.claude_key);
  const shared = process.env.ANTHROPIC_API_KEY?.trim() || null;
  return {
    key: own ?? shared,
    source: own ? 'team' : shared ? 'server' : null,
    model: isModel(t?.claude_model) ? t.claude_model : DEFAULT_MODEL,
  };
}

const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export function aiSettings(teamId: string): AiSettings {
  const cfg = teamAi(teamId);
  const own = cfg.source === 'team' ? cfg.key : null;
  const u = get<{ i: number; o: number; n: number }>(
    'SELECT COALESCE(SUM(input), 0) AS i, COALESCE(SUM(output), 0) AS o, COALESCE(SUM(replies), 0) AS n FROM ai_usage WHERE team_id = ? AND day >= ?',
    teamId, dayOf(Date.now() - 30 * 86_400_000),
  )!;
  return {
    configured: !!cfg.key,
    source: cfg.source,
    keyHint: own ? `…${own.slice(-4)}` : null,
    model: cfg.model,
    usage: { input: u.i, output: u.o, replies: u.n },
  };
}

export function setTeamKey(teamId: string, key: string | null) {
  run('UPDATE teams SET claude_key = ? WHERE id = ?', key ? seal(key) : null, teamId);
}
export function setTeamModel(teamId: string, model: AiModel) {
  run('UPDATE teams SET claude_model = ? WHERE id = ?', model, teamId);
}

export function addUsage(teamId: string, input: number, output: number) {
  if (!input && !output) return;
  run(
    `INSERT INTO ai_usage (team_id, day, input, output, replies) VALUES (?, ?, ?, ?, 1)
     ON CONFLICT (team_id, day) DO UPDATE SET input = input + excluded.input, output = output + excluded.output, replies = replies + 1`,
    teamId, dayOf(Date.now()), Math.round(input), Math.round(output),
  );
}
