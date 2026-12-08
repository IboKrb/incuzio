import type { LinkPreview } from '../shared/types.ts';
import { assertPublic } from './net-guard.ts';

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function meta(html: string, keys: string[]): string {
  for (const key of keys) {
    const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m =
      html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, 'i')) ||
      html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i'));
    if (m && m[1].trim()) return decodeEntities(m[1].trim());
  }
  return '';
}

/** Videoplattformen liefern Titel und Vorschaubild zuverlässiger über ihre oEmbed-Schnittstelle. */
const OEMBED: [RegExp, (u: string) => string][] = [
  [/(^|\.)youtube\.com$|^youtu\.be$/, (u) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`],
  [/(^|\.)vimeo\.com$/, (u) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(u)}`],
];

async function oembed(url: URL): Promise<LinkPreview | null> {
  const match = OEMBED.find(([re]) => re.test(url.hostname));
  if (!match) return null;
  try {
    const res = await fetch(match[1](url.href), { signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data: any = await res.json();
    if (typeof data?.title !== 'string' || !data.title) return null;
    const thumb = typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://') ? data.thumbnail_url : null;
    return {
      url: url.href,
      title: data.title.slice(0, 200),
      description: typeof data.author_name === 'string' ? data.author_name.slice(0, 120) : '',
      image: thumb,
      site: typeof data.provider_name === 'string' ? data.provider_name.slice(0, 80) : url.hostname,
    };
  } catch {
    return null;
  }
}

/** Vorschau eines Links. `lang`: Sprache der Person – die Seite soll ihren Titel möglichst in dieser Sprache liefern. */
export async function unfurl(rawUrl: string, lang = 'en'): Promise<LinkPreview> {
  let url = new URL(rawUrl);
  const viaOembed = await oembed(url);
  if (viaOembed) return viaOembed;
  const fallback: LinkPreview = {
    url: url.href, title: url.hostname.replace(/^www\./, ''), description: '', image: null,
    site: url.hostname.replace(/^www\./, ''),
  };
  try {
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      await assertPublic(url);
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': lang === 'en' ? 'en' : `${lang},en;q=0.8`,
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location')!, url);
        res = null;
        continue;
      }
      break;
    }
    if (!res || !res.ok || !res.body) return fallback;
    if (!/html/i.test(res.headers.get('content-type') || '')) return fallback;

    // Höchstens ~400 KB lesen – die Meta-Tags stehen im <head>
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < 400_000) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    reader.cancel().catch(() => {});
    const html = Buffer.concat(chunks).toString('utf8');

    const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = meta(html, ['og:title', 'twitter:title']) || (titleTag ? decodeEntities(titleTag[1].trim()) : '');
    const description = meta(html, ['og:description', 'twitter:description', 'description']);
    const site = meta(html, ['og:site_name']) || fallback.site;
    let image: string | null = null;
    const rawImage = meta(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']);
    if (rawImage) {
      try {
        const iu = new URL(rawImage, url);
        if (iu.protocol === 'http:' || iu.protocol === 'https:') image = iu.href;
      } catch { /* ungültige Bild-URL ignorieren */ }
    }
    return {
      url: fallback.url,
      title: (title || fallback.title).slice(0, 200),
      description: description.slice(0, 400),
      image,
      site: site.slice(0, 80),
    };
  } catch {
    return fallback;
  }
}
