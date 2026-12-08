import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { api, finishApi } from './routes.ts';
import './extra.ts';
import './export/http.ts';
import './task-export.ts';
import './reports.ts';
import './notebooks.ts';
import './ai.ts';
import { v1 } from './v1.ts';
import { mcp } from './mcp.ts';
import { oauth } from './oauth.ts';
import { github } from './github.ts';
import './stats.ts';
import './codemap.ts';
import './decisions.ts';
import './graph-route.ts';
import './news.ts';
import { attachWs, notifyTeam } from './ws.ts';
import { flushAllItems, setActivityNotifier } from './activity.ts';
import { DATA_DIR, DB_FILE } from './db.ts';
import { backfillTaskDates } from './task-history.ts';
import { ENDPOINTS, INTERNAL } from './api-catalog.ts';
import { homepageFromEnv } from './homepage.ts';
import { langMiddleware } from './i18n.ts';
import { invalidLegalVars } from './legal.ts';

const PROD = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 4700);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.get('/healthz', (_req, res) => {
  res.type('text/plain').send('ok');
});

// Startseite (z. B. incuzio.com): nur aktiv, wenn HOMEPAGE_HOSTS gesetzt ist; andere Pfade dort leiten zu APP_URL um
app.use(homepageFromEnv());

// Sprache jeder Anfrage (X-Lang → ?lang= → Accept-Language → 'en') als req.lang – für tr() in allen Routen danach
app.use(langMiddleware);

finishApi();
setActivityNotifier(notifyTeam);
app.use('/api/v1', v1);
app.use('/api', api);
// Meldungen von GitHub (Webhook) und der Rücksprung nach dem Installieren der GitHub App
app.use('/github', github);
app.use('/mcp', mcp);
// Anmeldung eigener KIs (OAuth): Metadaten unter /.well-known, Registrierung, Erlauben und Schlüssel unter /oauth
app.use(oauth);
// Alles andere unter /.well-known gibt es nicht – das muss ein klares 404 sein und nicht die Startseite der App
app.use('/.well-known', (_req, res) => {
  res.status(404).json({ error: 'not_found' });
});

// Beschreibung (api-catalog.ts) und Wirklichkeit dürfen nicht auseinanderlaufen: beim Entwickeln nachzählen
if (!PROD) {
  const real = (router: any) => new Set<string>(
    router.stack.filter((l: any) => l.route).flatMap((l: any) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${l.route.path}`)),
  );
  const compare = (name: string, router: unknown, described: string[]) => {
    const have = real(router);
    const want = new Set(described);
    const missing = [...have].filter((r) => !want.has(r));
    const gone = [...want].filter((r) => !have.has(r));
    if (missing.length) console.warn(`[api-catalog] ${name}: ohne Beschreibung: ${missing.join(', ')}`);
    if (gone.length) console.warn(`[api-catalog] ${name}: beschrieben, aber nicht vorhanden: ${gone.join(', ')}`);
  };
  compare('/api/v1', v1, ENDPOINTS.map((e) => `${e.method} ${e.path}`));
  compare('/api', api, INTERNAL.map(([method, path]) => `${method} ${path}`));
}

const server = http.createServer(app);
attachWs(server, PROD);

if (PROD) {
  const dist = path.resolve('dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('dist/ fehlt – bitte zuerst "npm run build" ausführen.');
    process.exit(1);
  }
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss:",
    'frame-src https:',
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
  app.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', csp);
    next();
  });
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '365d', index: false }));
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

// Erledigte Aufgaben aus der Zeit vor dem Aufgaben-Verlauf bekommen ihr Datum (aus der Aktivität oder geschätzt)
const filled = backfillTaskDates();
if (filled) console.log(`Erledigt-Datum für ${filled} ältere Aufgaben nachgetragen`);

server.listen(PORT, () => {
  console.log(`Incuzio läuft auf http://localhost:${PORT}  (${PROD ? 'Produktion' : 'Entwicklung'})`);
  console.log(`Daten liegen in ${DATA_DIR} (Datenbank: ${path.basename(DB_FILE)})`);
  for (const name of invalidLegalVars()) console.warn(`${name} ist keine http(s)-Adresse – die App zeigt diesen Link nicht.`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    flushAllItems();
    server.close();
    process.exit(0);
  });
}
