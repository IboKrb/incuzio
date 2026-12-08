// Links auf Datenschutzerklärung und Impressum, eingestellt über PRIVACY_URL und IMPRINT_URL (beide freiwillig).
// GET /api/config gibt sie an die App weiter; die App zeigt sie auf Anmeldung, Einladung, im Konto-Menü und auf dem
// Platzhalter von Einbettungen – aber nur, wenn sie gesetzt sind. Selbst-Hoster tragen hier ihre eigenen Seiten ein.

/** Eine http(s)-Adresse aus einer Umgebungsvariable. Leer, ohne http(s), mit Zugangsdaten oder kaputt: null. */
export function legalUrl(value: string | undefined | null): string | null {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v || v.length > 2000) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || u.username || u.password) return null;
  return u.href;
}

export interface LegalLinks {
  privacyUrl: string | null;
  imprintUrl: string | null;
}

/** Die Links, wie sie gerade eingestellt sind (wird bei jeder Anfrage gelesen – billig, und Tests können umstellen). */
export function legalLinks(env: NodeJS.ProcessEnv = process.env): LegalLinks {
  return { privacyUrl: legalUrl(env.PRIVACY_URL), imprintUrl: legalUrl(env.IMPRINT_URL) };
}

/** Variablen, die gesetzt sind, aber nicht als Adresse taugen – für eine Warnung beim Start. */
export function invalidLegalVars(env: NodeJS.ProcessEnv = process.env): string[] {
  return (['PRIVACY_URL', 'IMPRINT_URL'] as const).filter((name) => (env[name] ?? '').trim() !== '' && !legalUrl(env[name]));
}
