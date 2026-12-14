// Tests für die Startseiten-Middleware (server/homepage.ts): `npm test`.
// Ein kleiner Express-Server auf Port 0; hinter der Middleware stehen /healthz und eine „App“, die mit "app" antwortet.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { RequestHandler } from 'express';
import { homepage, homepageFromEnv, parseHosts, normalizeHost, SITE_DIR, STATS_ORIGIN } from '../server/homepage.ts';

const HOSTS = 'incuzio.com,www.incuzio.com,incuzio.de,www.incuzio.de,incuzio.eu,www.incuzio.eu';
// Impressum von incuzio.com: steht so in site/*.html und kommt auf dem Server aus IMPRINT_URL, nicht aus dem Code
const IMPRINT = 'https://ibrahimaldemir.de/impressum/';

// Eigener kleiner Startseiten-Ordner; daneben eine Datei, die nie ausgeliefert werden darf
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'incuzio-homepage-test-'));
const dir = path.join(tmp, 'site');
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Testseite</title>');
fs.writeFileSync(path.join(dir, 'styles.css'), 'body{}');
fs.writeFileSync(path.join(dir, 'media', 'hero.png'), 'png');
fs.writeFileSync(path.join(dir, '.env'), 'GEHEIM=1');
fs.writeFileSync(path.join(tmp, 'secret.txt'), 'GEHEIM');

interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }

async function withServer(mw: RequestHandler, fn: (port: number) => Promise<void>) {
  const app = express();
  app.use(mw);
  app.get('/healthz', (_req, res) => { res.type('text/plain').send('ok'); });
  app.use((_req, res) => { res.type('text/plain').send('app'); });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await fn((server.address() as AddressInfo).port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// http.request schickt den Pfad unverändert – so kommen auch /../ und %2e%2e beim Server an
function request(port: number, rawPath: string, host = 'incuzio.com', method = 'GET'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method, headers: { Host: host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('Ohne HOMEPAGE_HOSTS greift nichts – alles geht zur App', async () => {
  for (const env of [{}, { HOMEPAGE_HOSTS: '' }, { HOMEPAGE_HOSTS: ' , ' }, { APP_URL: 'https://app.incuzio.com' }]) {
    await withServer(homepageFromEnv(env), async (port) => {
      for (const p of ['/', '/login', '/styles.css', '/../package.json']) {
        const r = await request(port, p);
        assert.equal(r.body, 'app', `${JSON.stringify(env)} ${p}`);
      }
    });
  }
});

test('Mit Host incuzio.com liefert / die echte Startseite aus site/', async () => {
  await withServer(homepageFromEnv({ HOMEPAGE_HOSTS: HOSTS, APP_URL: 'https://app.incuzio.com' }), async (port) => {
    const r = await request(port, '/');
    assert.equal(r.status, 200);
    assert.match(String(r.headers['content-type']), /^text\/html/);
    assert.match(r.body, /<title>Incuzio/);
    assert.equal(r.headers['cache-control'], 'no-cache');
    const csp = String(r.headers['content-security-policy']);
    assert.match(csp, /script-src 'self'/);
    // Besucherstatistik: nur das eigene Umami darf Skript liefern und Aufrufe empfangen, sonst nichts von außen
    assert.ok(csp.includes(`script-src 'self' ${STATS_ORIGIN};`), csp);
    assert.ok(csp.includes(`connect-src ${STATS_ORIGIN};`), csp);
    assert.match(csp, /default-src 'none'/);
    assert.equal(r.body, fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8'));

    // Host mit Port, in Großbuchstaben, mit Punkt am Ende; Query stört nicht
    for (const host of ['incuzio.com:443', 'WWW.Incuzio.COM', 'incuzio.eu.']) {
      assert.match((await request(port, '/?lang=de', host)).body, /<title>Incuzio/, host);
    }
    const head = await request(port, '/', 'incuzio.de', 'HEAD');
    assert.deepEqual([head.status, head.body], [200, '']);

    // Dateien der Seite
    const css = await request(port, '/styles.css');
    assert.equal(css.status, 200);
    assert.match(String(css.headers['content-type']), /^text\/css/);
    assert.match(String(css.headers['cache-control']), /max-age=3600/);
    const icon = await request(port, '/favicon.svg');
    assert.equal(icon.status, 200);
    assert.match(String(icon.headers['content-type']), /^image\/svg\+xml/);
  });
});

test('Andere Hosts laufen unverändert zur App', async () => {
  await withServer(homepage({ hosts: parseHosts(HOSTS), dir, appUrl: 'https://app.incuzio.com' }), async (port) => {
    for (const host of ['app.incuzio.com', 'localhost:4700', 'incuzio.example.com', 'evil-incuzio.com']) {
      assert.equal((await request(port, '/', host)).body, 'app', host);
      assert.equal((await request(port, '/styles.css', host)).body, 'app', host);
    }
  });
});

test('Pfad-Ausbruch wird abgelehnt – auch kodiert', async () => {
  await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl: 'https://app.incuzio.com' }), async (port) => {
    const attempts = [
      '/../secret.txt', '/%2e%2e/secret.txt', '/%2E%2E/secret.txt', '/%2e%2e%2fsecret.txt', '/media/..%2f..%2fsecret.txt',
      '/media/../../secret.txt', '/..%5csecret.txt', '/%5c..%5csecret.txt', '/%2e%2e%5csecret.txt', '/x%00.html', '/%e0%a4%a',
    ];
    for (const p of attempts) {
      const r = await request(port, p);
      assert.equal(r.status, 400, p);
      assert.doesNotMatch(r.body, /GEHEIM/, p);
    }
    // Und mit dem echten site/: package.json liegt eine Ebene höher
    await withServer(homepageFromEnv({ HOMEPAGE_HOSTS: HOSTS }), async (port2) => {
      for (const p of ['/../package.json', '/%2e%2e/package.json', '/%2e%2e%2fpackage.json']) {
        const r = await request(port2, p);
        assert.equal(r.status, 400, p);
        assert.doesNotMatch(r.body, /"dependencies"/, p);
      }
    });
  });
});

test('Versteckte Dateien werden nie ausgeliefert', async () => {
  await withServer(homepage({ hosts: ['incuzio.com'], dir }), async (port) => {
    for (const p of ['/.env', '/%2eenv', '/media/.env']) {
      const r = await request(port, p);
      assert.equal(r.status, 404, p);
      assert.doesNotMatch(r.body, /GEHEIM/, p);
    }
  });
});

test('Liegt das Projekt in einem Ordner mit Punkt, wird die Seite trotzdem ausgeliefert', async () => {
  const dotted = path.join(tmp, '.versteckt', 'site');
  fs.mkdirSync(path.join(dotted, 'art'), { recursive: true });
  fs.writeFileSync(path.join(dotted, 'index.html'), '<!doctype html><title>Im Punkt-Ordner</title>');
  fs.writeFileSync(path.join(dotted, 'art', 'bild.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await withServer(homepage({ hosts: ['incuzio.com'], dir: dotted }), async (port) => {
    assert.match((await request(port, '/')).body, /Im Punkt-Ordner/);
    assert.equal((await request(port, '/art/bild.svg')).status, 200);
  });
});

test('/healthz geht durch, auch unter dem Startseiten-Host', async () => {
  await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl: 'https://app.incuzio.com' }), async (port) => {
    const r = await request(port, '/healthz');
    assert.deepEqual([r.status, r.body], [200, 'ok']);
  });
});

test('Andere Pfade werden zur App umgeleitet – mit Pfad und Query', async () => {
  await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl: 'https://app.incuzio.com/' }), async (port) => {
    const cases: [string, string][] = [
      ['/login', 'https://app.incuzio.com/login'],
      ['/login?next=%2Fteam%2Fabc&x=1', 'https://app.incuzio.com/login?next=%2Fteam%2Fabc&x=1'],
      ['/api/v1/boards', 'https://app.incuzio.com/api/v1/boards'],
      ['/mcp', 'https://app.incuzio.com/mcp'],
      ['/.well-known/oauth-protected-resource/mcp', 'https://app.incuzio.com/.well-known/oauth-protected-resource/mcp'],
      ['/index.htm', 'https://app.incuzio.com/index.htm'],
      // kein offener Umweg auf fremde Seiten: bleibt ein Pfad auf der App
      ['//evil.example/x', 'https://app.incuzio.com//evil.example/x'],
    ];
    for (const [p, location] of cases) {
      const r = await request(port, p);
      assert.equal(r.status, 302, p);
      assert.equal(r.headers.location, location, p);
      assert.equal(new URL(String(r.headers.location)).host, 'app.incuzio.com', p);
    }
    // POST bleibt POST
    const post = await request(port, '/mcp', 'incuzio.com', 'POST');
    assert.equal(post.status, 307);
    assert.equal(post.headers.location, 'https://app.incuzio.com/mcp');
    // Auch "/" per POST ist kein Abruf der Seite
    assert.equal((await request(port, '/', 'incuzio.com', 'POST')).status, 307);
  });
});

test('Bilder der Startseite: vorhanden → ausgeliefert, fehlend → 404 statt Umleitung', async () => {
  await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl: 'https://app.incuzio.com' }), async (port) => {
    assert.deepEqual([(await request(port, '/media/hero.png')).status, (await request(port, '/media/hero.png')).body], [200, 'png']);
    const missing = await request(port, '/media/code-map.png');
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.location, undefined);
  });
});

test('Datenschutz unter sauberen Adressen, Impressum als Umleitung auf IMPRINT_URL – nur auf den Startseiten-Hosts', async () => {
  await withServer(homepageFromEnv({ HOMEPAGE_HOSTS: HOSTS, APP_URL: 'https://app.incuzio.com', IMPRINT_URL: IMPRINT }), async (port) => {
    const pages: [string, string][] = [
      ['/privacy', 'privacy.html'], ['/privacy/', 'privacy.html'], ['/privacy.html', 'privacy.html'],
      ['/datenschutz', 'datenschutz.html'], ['/datenschutz/', 'datenschutz.html'], ['/datenschutz.html', 'datenschutz.html'],
    ];
    for (const [p, file] of pages) {
      const r = await request(port, p);
      assert.equal(r.status, 200, p);
      assert.match(String(r.headers['content-type']), /^text\/html/, p);
      assert.equal(r.headers['cache-control'], 'no-cache', p);
      assert.match(String(r.headers['content-security-policy']), /default-src 'none'/, p);
      assert.equal(r.body, fs.readFileSync(path.join(SITE_DIR, file), 'utf8'), p);
    }
    assert.match((await request(port, '/privacy?x=1', 'www.incuzio.de')).body, /<title>Privacy Policy/);
    const head = await request(port, '/datenschutz', 'incuzio.com', 'HEAD');
    assert.deepEqual([head.status, head.body], [200, '']);

    for (const p of ['/imprint', '/impressum', '/impressum/', '/imprint?ref=x']) {
      const r = await request(port, p);
      assert.equal(r.status, 302, p);
      assert.equal(r.headers.location, IMPRINT, p);
    }
    assert.equal((await request(port, '/impressum', 'incuzio.com', 'HEAD')).headers.location, IMPRINT);
    // Kein Ziel für andere Methoden und keine Groß-/Kleinschreibungs-Varianten: Das geht wie bisher zur App
    const post = await request(port, '/impressum', 'incuzio.com', 'POST');
    assert.deepEqual([post.status, post.headers.location], [307, 'https://app.incuzio.com/impressum']);
    assert.equal((await request(port, '/Impressum')).headers.location, 'https://app.incuzio.com/Impressum');
    assert.equal((await request(port, '/privacy/x')).headers.location, 'https://app.incuzio.com/privacy/x');

    // Unter der App-Adresse bleibt alles bei der App
    for (const p of ['/privacy', '/datenschutz', '/imprint', '/impressum']) {
      assert.equal((await request(port, p, 'app.incuzio.com')).body, 'app', p);
    }
  });
});

test('Ohne IMPRINT_URL (oder mit ungültiger) antworten /imprint und /impressum mit 404 – kein fest verdrahtetes Impressum', async () => {
  for (const IMPRINT_URL of [undefined, '', '   ', 'javascript:alert(1)', 'impressum.html', 'ftp://example.com/impressum']) {
    await withServer(homepageFromEnv({ HOMEPAGE_HOSTS: HOSTS, APP_URL: 'https://app.incuzio.com', IMPRINT_URL }), async (port) => {
      for (const p of ['/imprint', '/impressum', '/impressum/']) {
        const r = await request(port, p);
        assert.equal(r.status, 404, `${String(IMPRINT_URL)} ${p}`);
        assert.equal(r.headers.location, undefined, `${String(IMPRINT_URL)} ${p}`);
      }
    });
  }
  // Eine eigene Instanz leitet auf ihr eigenes Impressum
  await withServer(homepage({ hosts: ['board.example.org'], dir, appUrl: 'https://app.example.org', imprintUrl: 'https://example.org/legal' }), async (port) => {
    const r = await request(port, '/impressum', 'board.example.org');
    assert.deepEqual([r.status, r.headers.location], [302, 'https://example.org/legal']);
  });
});

test('Fehlt die Datenschutz-Seite, antwortet die saubere Adresse mit 404 statt Umleitung', async () => {
  await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl: 'https://app.incuzio.com' }), async (port) => {
    for (const p of ['/privacy', '/datenschutz']) {
      const r = await request(port, p);
      assert.equal(r.status, 404, p);
      assert.equal(r.headers.location, undefined, p);
    }
  });
});

test('Verweise in site/*.html zeigen auf vorhandene Dateien', () => {
  const pages = fs.readdirSync(SITE_DIR).filter((f) => f.endsWith('.html'));
  assert.ok(pages.includes('privacy.html') && pages.includes('datenschutz.html'), pages.join(', '));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(SITE_DIR, page), 'utf8');
    // Keine Inline-Skripte oder -Styles: Die CSP der Startseite würde sie blockieren
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, `${page}: Inline-Skript`);
    assert.doesNotMatch(html, /\sstyle=|<style/i, `${page}: Inline-Style`);
    // Besucherstatistik auf jeder Seite: nur von STATS_ORIGIN, nur auf den echten Domains, „Do Not Track“ zählt nicht
    const stats = [...html.matchAll(/<script\b[^>]*\bsrc="https?:\/\/[^"]*"[^>]*>/gi)].map((m) => m[0]);
    assert.equal(stats.length, 1, `${page}: genau ein externes Skript erwartet`);
    assert.ok(stats[0].includes(`src="${STATS_ORIGIN}/script.js"`), `${page}: ${stats[0]}`);
    assert.match(stats[0], /\bdefer\b/, `${page}: Statistik-Skript ohne defer`);
    assert.match(stats[0], /data-domains="incuzio\.com,/, `${page}: Statistik ohne data-domains`);
    assert.match(stats[0], /data-do-not-track="true"/, `${page}: Statistik ohne Do Not Track`);
    for (const [, target] of html.matchAll(/(?:href|src|data-de-href)="(\/[^"#?]*)/g)) {
      // "/" ist die Startseite; /media/ sind Screenshots, die noch fehlen dürfen (gezeichneter Platzhalter)
      if (target === '/' || target.startsWith('/media/')) continue;
      assert.ok(fs.statSync(path.join(SITE_DIR, target), { throwIfNoEntry: false })?.isFile(), `${page}: ${target} fehlt`);
    }
  }
  // Fußzeile der Startseite: Englisch ohne JavaScript, Deutsch über site.js
  const index = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  assert.match(index, /href="\/privacy\.html"[^>]*data-de-href="\/datenschutz\.html"/);
  assert.ok(index.includes(`href="${IMPRINT}"`));
});

test('Ohne APP_URL (oder mit ungültiger) gibt es 404 statt Umleitung', async () => {
  for (const appUrl of [undefined, '', 'javascript:alert(1)', 'kein url']) {
    await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl }), async (port) => {
      const r = await request(port, '/login');
      assert.equal(r.status, 404, String(appUrl));
      assert.equal(r.headers.location, undefined);
      assert.equal((await request(port, '/')).status, 200);
    });
  }
});

test('Tour-Video: CSP erlaubt eigene Videos, Range-Anfragen liefern Teilstücke', async () => {
  const video = path.join(dir, 'media', 'tour.mp4');
  fs.writeFileSync(video, Buffer.alloc(4096, 7));
  try {
    await withServer(homepage({ hosts: ['incuzio.com'], dir, appUrl: 'https://app.incuzio.com' }), async (port) => {
      const r = await new Promise<Reply>((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: '/media/tour.mp4', headers: { Host: 'incuzio.com', Range: 'bytes=0-99' } }, (res) => {
          let body = '';
          res.on('data', (c) => { body += c; });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
        });
        req.on('error', reject);
        req.end();
      });
      assert.equal(r.status, 206);
      assert.equal(r.headers['content-range'], 'bytes 0-99/4096');
      assert.match(String(r.headers['content-type']), /^video\/mp4/);
      assert.match(String(r.headers['content-security-policy']), /media-src 'self'/);
      assert.doesNotMatch(String(r.headers['content-security-policy']), /media-src[^;]*https?:/);
    });
  } finally {
    fs.rmSync(video, { force: true });
  }
});

test('Hostliste wird sauber gelesen', () => {
  assert.deepEqual(parseHosts(' Incuzio.com , www.incuzio.com:443,,incuzio.com, incuzio.de. '), ['incuzio.com', 'www.incuzio.com', 'incuzio.de']);
  assert.deepEqual(parseHosts(undefined), []);
  assert.equal(normalizeHost('[::1]:4700'), '[::1]');
  assert.equal(normalizeHost(undefined), '');
});
