// Abrufe ins Internet, die ein Mensch oder ein Agent auslöst (Link-Vorschau, Datei von einer Web-Adresse).
// Der Server steht neben anderen Diensten – deshalb gehen solche Abrufe nur an öffentliche http(s)-Adressen,
// nie an ihn selbst, ins interne Netz oder an die Verwaltungsadressen des Hosters.
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { fmtNumber, tr } from './i18n.ts';

const BLOCKED = new net.BlockList();
// IPv4: „dieses Netz“, private Netze, Carrier-NAT, Loopback, Link-Local (dort liegen Cloud-Metadaten), Test- und Messnetze, Multicast, reserviert
for (const [addr, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) BLOCKED.addSubnet(addr, bits, 'ipv4');
// IPv6: unbestimmt/Loopback/IPv4-kompatibel, NAT64, Discard, Teredo, Doku, 6to4, Unique-Local, Link-/Site-Local, Multicast.
// IPv4 in IPv6-Schreibweise (::ffff:…) prüft die BlockList von selbst gegen die IPv4-Regeln.
for (const [addr, bits] of [
  ['::', 96], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(addr, bits, 'ipv6');

/** true für alles, was keine öffentliche Internet-Adresse ist – im Zweifel gesperrt. */
export function isPrivateIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (!kind) return true;
  return BLOCKED.check(ip, kind === 4 ? 'ipv4' : 'ipv6');
}

/** Megabytes in der Schreibweise der Sprache: unter 10 MB mit einer Nachkommastelle („1,5“ / „1.5“), sonst ohne. */
function mbIn(lang: string | null | undefined, bytes: number): string {
  const digits = bytes < 10 * 1024 * 1024 ? 1 : 0;
  return fmtNumber(lang, bytes / 1024 / 1024, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}

/**
 * Ein Abruf ist an etwas gescheitert, das der Aufrufer ändern kann. Die Meldung ist für ihn gedacht:
 * `message` ist Englisch, `textIn(lang)` liefert sie in der Sprache der Person. `key` ist ein Text-Schlüssel
 * ('server-errors:fetch.…'), `params` seine Werte (bei `bytes` wird `mb` je Sprache geschrieben).
 */
export class FetchProblem extends Error {
  key: string;
  params?: Record<string, unknown>;
  constructor(key: string, params?: Record<string, unknown>) {
    const withMb = params && typeof params.bytes === 'number' ? { ...params, mb: mbIn('en', params.bytes) } : params;
    super(tr('en', key, withMb));
    this.key = key;
    this.params = withMb;
  }
  textIn(lang: string | null | undefined): string {
    const p = this.params && typeof this.params.bytes === 'number' ? { ...this.params, mb: mbIn(lang, this.params.bytes) } : this.params;
    return tr(lang, this.key, p);
  }
}

/** Welche Ziele ein Abruf erreichen darf. Im Betrieb gilt immer PUBLIC_ONLY; etwas anderes übergeben nur die Tests. */
export interface Guard {
  /** true = diese IP-Adresse ist gesperrt */
  blocked: (ip: string) => boolean;
  /** true = auch andere Ports als 80 und 443 */
  anyPort: boolean;
}
const PUBLIC_ONLY: Guard = { blocked: isPrivateIp, anyPort: false };
const NOT_PUBLIC = 'server-errors:fetch.notPublic';

/** Prüft die Adresse selbst: Protokoll, Port, keine Zugangsdaten, keine interne IP. Namen prüft erst die Auflösung. */
export function checkUrl(u: URL, guard: Guard = PUBLIC_ONLY): void {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new FetchProblem('server-errors:fetch.httpOnly');
  if (!guard.anyPort && u.port && u.port !== '80' && u.port !== '443') throw new FetchProblem('server-errors:fetch.noPort');
  if (u.username || u.password) throw new FetchProblem('server-errors:fetch.noCredentials');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && guard.blocked(host)) throw new FetchProblem(NOT_PUBLIC);
}

/** Wie checkUrl, löst aber zusätzlich den Namen auf. Für Abrufe mit fetch, das keine eigene Namensauflösung annimmt. */
export async function assertPublic(u: URL): Promise<void> {
  checkUrl(u);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return;
  const addrs = await dns.promises.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new FetchProblem(NOT_PUBLIC);
}

/**
 * Namensauflösung für http(s).request, die interne Ziele ablehnt. Weil die Verbindung genau die hier geprüften
 * Adressen benutzt, kann ein Name nicht zwischen Prüfung und Verbindung auf eine interne Adresse umspringen.
 */
const safeLookup = (guard: Guard) => (hostname: string, options: dns.LookupOptions, callback: (err: NodeJS.ErrnoException | null, address?: any, family?: number) => void) => {
  dns.lookup(hostname, { ...options, all: true }, (err, result) => {
    if (err) {
      callback(err);
      return;
    }
    const addrs = result as unknown as dns.LookupAddress[];
    if (!addrs.length || addrs.some((a) => guard.blocked(a.address))) {
      callback(Object.assign(new Error('Not a public address'), { code: 'ENOTPUBLIC' }));
      return;
    }
    if (options.all) callback(null, addrs);
    else callback(null, addrs[0].address, addrs[0].family);
  });
};

function get(url: URL, signal: AbortSignal, guard: Guard): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'GET',
      agent: false,
      lookup: safeLookup(guard) as never,
      signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FileImport/1.0)', Accept: '*/*', 'Accept-Encoding': 'identity' },
    }, resolve);
    req.on('error', reject);
    req.end();
  });
}

/** Dateiname aus dem Kopf Content-Disposition, falls der Server einen nennt. */
function dispositionName(header: string | undefined): string {
  if (!header) return '';
  const star = header.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch { /* kaputt kodiert – dann eben der einfache Name */ }
  }
  const plain = header.match(/filename\s*=\s*(?:"([^"]*)"|([^;]+))/i);
  return (plain?.[1] ?? plain?.[2] ?? '').trim();
}

export interface Downloaded {
  /** Größe in Bytes */
  size: number;
  /** Medientyp laut Server, ohne Zusätze (klein geschrieben) – leer, wenn er keinen nennt */
  type: string;
  /** Dateiname laut Server oder aus der Adresse – leer, wenn keiner erkennbar ist */
  name: string;
  /** Adresse nach allen Weiterleitungen */
  url: string;
}

/**
 * Lädt eine Datei von einer öffentlichen Web-Adresse nach `dest`. Folgt höchstens fünf Weiterleitungen (jede wird
 * neu geprüft), bricht bei `maxBytes` und nach `timeoutMs` ab und hinterlässt bei einem Fehler keine halbe Datei.
 * Wirft FetchProblem mit einer Meldung, die sagt, was an der Adresse nicht passt.
 */
export async function download(rawUrl: string, dest: string, maxBytes: number, timeoutMs = 45_000, guard: Guard = PUBLIC_ONLY): Promise<Downloaded> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new FetchProblem('server-errors:fetch.invalidUrl');
  }
  const signal = AbortSignal.timeout(timeoutMs);
  const tooSlow = () => new FetchProblem('server-errors:fetch.tooSlow', { seconds: Math.round(timeoutMs / 1000) });
  const tooBig = () => new FetchProblem('server-errors:fetch.tooBig', { bytes: maxBytes });

  for (let hop = 0; hop <= 5; hop++) {
    checkUrl(url, guard);
    let res: http.IncomingMessage;
    try {
      res = await get(url, signal, guard);
    } catch (err: any) {
      if (signal.aborted) throw tooSlow();
      if (err?.code === 'ENOTPUBLIC') throw new FetchProblem(NOT_PUBLIC);
      if (err?.code === 'ENOTFOUND' || err?.code === 'EAI_AGAIN') throw new FetchProblem('server-errors:fetch.hostUnknown', { host: url.hostname });
      throw new FetchProblem('server-errors:fetch.unreachable', { host: url.hostname, code: err?.code ? ` (${err.code})` : '' });
    }
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy();
      try {
        url = new URL(res.headers.location, url);
      } catch {
        throw new FetchProblem('server-errors:fetch.badRedirect');
      }
      continue;
    }
    if (status < 200 || status >= 300) {
      res.destroy();
      const key = status === 401 || status === 403 ? 'server-errors:fetch.statusAuth'
        : status === 404 || status === 410 ? 'server-errors:fetch.statusGone' : 'server-errors:fetch.status';
      throw new FetchProblem(key, { status });
    }
    if (Number(res.headers['content-length']) > maxBytes) {
      res.destroy();
      throw tooBig();
    }
    const type = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (type === 'text/html' || type === 'application/xhtml+xml') {
      res.destroy();
      throw new FetchProblem('server-errors:fetch.isWebpage');
    }
    // Manche Server packen trotz „identity“ – dann auspacken, die Größe zählt danach
    const packed = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
    const unpack = packed === 'gzip' || packed === 'x-gzip' ? [zlib.createGunzip()] : packed === 'deflate' ? [zlib.createInflate()] : packed === 'br' ? [zlib.createBrotliDecompress()] : [];
    let size = 0;
    const limit = async function* (source: AsyncIterable<Buffer>) {
      for await (const chunk of source) {
        size += chunk.length;
        if (size > maxBytes) throw tooBig();
        yield chunk;
      }
    };
    try {
      await pipeline([res, ...unpack, limit, fs.createWriteStream(dest, { flags: 'wx' })] as never, { signal });
    } catch (err) {
      res.destroy();
      await fs.promises.rm(dest, { force: true });
      if (err instanceof FetchProblem) throw err;
      if (signal.aborted) throw tooSlow();
      throw new FetchProblem('server-errors:fetch.interrupted');
    }
    if (!size) {
      await fs.promises.rm(dest, { force: true });
      throw new FetchProblem('server-errors:fetch.empty');
    }
    let name = dispositionName(res.headers['content-disposition']);
    if (!name) {
      const last = url.pathname.split('/').filter(Boolean).pop() ?? '';
      try {
        name = decodeURIComponent(last);
      } catch {
        name = last;
      }
    }
    return { size, type, name, url: url.href };
  }
  throw new FetchProblem('server-errors:fetch.tooManyRedirects');
}
