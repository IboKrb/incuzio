// Hochladen von Dateien und Anlegen von Links/Einbettungen auf dem Board.
import type { LinkPreview } from '../../shared/types.ts';
import { i18n } from '../i18n/index.ts';
import { api, uploadFile } from '../lib/api.ts';
import { safeUrl } from '../lib/util.ts';
import { dismissToast, toast, updateToast } from '../ui.tsx';
import { addItem, makeItem, commit, patchData, setSelection, useBoard } from './store.ts';
import type { Pt } from './store.ts';
import type { Op } from '../../shared/types.ts';

// ───────── Einbettungen ─────────

export interface Embed { provider: string; key: string; label: string; ratio: number }

/** Erkennt bekannte Dienste. Gespeichert wird nur Anbieter + Schlüssel – die iframe-Adresse bauen wir selbst. */
export function detectEmbed(raw: string): Embed | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const path = u.pathname;
  if (host === 'youtu.be') {
    const id = path.slice(1).split('/')[0];
    if (/^[\w-]{6,15}$/.test(id)) return { provider: 'youtube', key: id, label: 'YouTube', ratio: 16 / 9 };
  }
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const m = path.match(/^\/(?:shorts|embed|live)\/([\w-]{6,15})/);
    const id = m ? m[1] : u.searchParams.get('v');
    if (id && /^[\w-]{6,15}$/.test(id)) {
      return { provider: 'youtube', key: id, label: 'YouTube', ratio: path.startsWith('/shorts/') ? 9 / 16 : 16 / 9 };
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = path.match(/(\d{6,12})/);
    if (m) return { provider: 'vimeo', key: m[1], label: 'Vimeo', ratio: 16 / 9 };
  }
  if (host === 'open.spotify.com') {
    const m = path.match(/\/(track|album|playlist|episode|show)\/([A-Za-z0-9]{10,30})/);
    if (m) return { provider: 'spotify', key: `${m[1]}/${m[2]}`, label: 'Spotify', ratio: m[1] === 'track' ? 3.2 : 1.2 };
  }
  if (host === 'sketchfab.com') {
    const m = path.match(/([0-9a-f]{32})/);
    if (m) return { provider: 'sketchfab', key: m[1], label: 'Sketchfab', ratio: 16 / 10 };
  }
  if (host === 'figma.com' && /^\/(file|design|proto|board)\//.test(path)) {
    return { provider: 'figma', key: u.href, label: 'Figma', ratio: 16 / 10 };
  }
  if (host === 'soundcloud.com' && path.split('/').filter(Boolean).length >= 2) {
    return { provider: 'soundcloud', key: u.href, label: 'SoundCloud', ratio: 3.2 };
  }
  return null;
}

export function embedSrc(provider: string, key: string): string | null {
  switch (provider) {
    case 'youtube':
      return /^[\w-]{6,15}$/.test(key) ? `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&rel=0` : null;
    case 'vimeo':
      return /^\d{6,12}$/.test(key) ? `https://player.vimeo.com/video/${key}?autoplay=1` : null;
    case 'spotify':
      return /^(track|album|playlist|episode|show)\/[A-Za-z0-9]{10,30}$/.test(key) ? `https://open.spotify.com/embed/${key}` : null;
    case 'sketchfab':
      return /^[0-9a-f]{32}$/.test(key) ? `https://sketchfab.com/models/${key}/embed?autostart=1` : null;
    case 'figma':
      return safeUrl(key) ? `https://www.figma.com/embed?embed_host=incuzio&url=${encodeURIComponent(key)}` : null;
    case 'soundcloud':
      return safeUrl(key) ? `https://w.soundcloud.com/player/?url=${encodeURIComponent(key)}&auto_play=true` : null;
    default:
      return null;
  }
}

const PROVIDER_NAMES: Record<string, string> = {
  youtube: 'YouTube', vimeo: 'Vimeo', spotify: 'Spotify', sketchfab: 'Sketchfab', figma: 'Figma', soundcloud: 'SoundCloud',
};

/** Name des Anbieters, wie er auf dem Platzhalter steht (Markennamen werden nicht übersetzt). */
export function embedProviderName(provider: unknown): string {
  const id = typeof provider === 'string' ? provider.trim() : '';
  return PROVIDER_NAMES[id] ?? (id ? id[0].toUpperCase() + id.slice(1) : '');
}

export const embedPoster = (provider: string, key: string): string | null =>
  provider === 'youtube' && /^[\w-]{6,15}$/.test(key) ? `https://i.ytimg.com/vi/${key}/hqdefault.jpg` : null;

// ───────── Links ─────────

const IMAGE_URL = /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i;

function imageSize(src: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fit(w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, 1));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

/** Legt für eine Adresse das passende Element an: Bild, Einbettung oder Link-Karte. */
export async function addLink(rawUrl: string, at: Pt) {
  const url = safeUrl(rawUrl);
  if (!url) {
    toast(i18n.t('board:media.invalidUrl'), 'error');
    return;
  }
  const embed = detectEmbed(url);
  if (embed) {
    const w = embed.ratio < 1 ? 300 : 480;
    const h = Math.round(w / embed.ratio) + 34;
    const item = addItem('embed', { x: at.x - w / 2, y: at.y - h / 2, w, h }, { url, provider: embed.provider, key: embed.key, title: embed.label });
    void api.get<LinkPreview>(`/unfurl?url=${encodeURIComponent(url)}`).then((p) => {
      if (p.title && useBoard.getState().items[item.id]) patchData(item.id, { title: p.title }, false);
    }).catch(() => {});
    return;
  }
  if (IMAGE_URL.test(new URL(url).pathname)) {
    const size = await imageSize(url);
    if (size) {
      const { w, h } = fit(size.w, size.h, 480);
      addItem('image', { x: at.x - w / 2, y: at.y - h / 2, w, h }, { src: url, name: url.split('/').pop()?.split('?')[0] || i18n.t('board:media.imageName') });
      return;
    }
  }
  const host = new URL(url).hostname.replace(/^www\./, '');
  const item = addItem('link', { x: at.x - 160, y: at.y - 50, w: 320, h: 100 }, { url, title: host, description: '', image: null, site: host });
  try {
    const p = await api.get<LinkPreview>(`/unfurl?url=${encodeURIComponent(url)}`);
    if (!useBoard.getState().items[item.id]) return;
    commit([{
      op: 'patch', id: item.id,
      patch: { h: p.image ? 290 : p.description ? 128 : 100, data: { title: p.title, description: p.description, image: p.image, site: p.site } },
    }], { history: false });
  } catch { /* Karte bleibt schlicht */ }
}

// ───────── Datei-Uploads ─────────

async function measureImage(file: File): Promise<{ w: number; h: number } | null> {
  try {
    const bmp = await createImageBitmap(file);
    const size = { w: bmp.width, h: bmp.height };
    bmp.close();
    return size;
  } catch {
    const url = URL.createObjectURL(file);
    const size = await imageSize(url);
    URL.revokeObjectURL(url);
    return size;
  }
}

function measureVideo(file: File): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (size: { w: number; h: number } | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(size);
    };
    const timer = setTimeout(() => done(null), 4000);
    v.preload = 'metadata';
    v.onloadedmetadata = () => done(v.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/** Lädt Dateien hoch und legt sie nebeneinander ab; die erste Datei landet mittig auf `at`. */
export async function addFiles(teamId: string, files: File[], at: Pt, maxUploadMb = 200) {
  if (!files.length) return;
  const gap = 24;
  let x = at.x;
  let y = at.y;
  let originX = at.x;
  let placed = false;
  let rowHeight = 0;
  let inRow = 0;
  const created: string[] = [];
  // Eine Datei: mit Namen, mehrere: mit Anzahl (Mehrzahlform _one/_other)
  const tid = toast(i18n.t('board:media.uploading', { count: files.length, name: files[0].name }), 'info', 0);
  let failed = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > maxUploadMb * 1024 * 1024) {
      failed++;
      toast(i18n.t('board:media.tooLarge', { name: file.name, max: maxUploadMb }), 'error', 6000);
      continue;
    }
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    const isAudio = file.type.startsWith('audio/');
    let w = 300;
    let h = 76;
    if (isImage) {
      const s = await measureImage(file);
      ({ w, h } = s ? fit(s.w, s.h, 460) : { w: 320, h: 240 });
    } else if (isVideo) {
      const s = await measureVideo(file);
      ({ w, h } = s ? fit(s.w, s.h, 520) : { w: 520, h: 292 });
      if (w < 240) { h = Math.round((240 / w) * h); w = 240; }
    } else if (isAudio) {
      h = 128;
    }
    if (!placed) {
      placed = true;
      x = originX = at.x - w / 2;
      y = at.y - h / 2;
    }
    try {
      updateToast(tid, {
        text: files.length > 1
          ? i18n.t('board:media.uploadingProgress', { n: i + 1, total: files.length })
          : i18n.t('board:media.uploading', { count: 1, name: file.name }),
        progress: 0,
      });
      const info = await uploadFile(teamId, file, (p) => updateToast(tid, { progress: p }));
      const type = info.mime.startsWith('image/') ? 'image' : info.mime.startsWith('video/') && /mp4|webm|ogg|quicktime/.test(info.mime) ? 'video' : 'file';
      if (type === 'file' && (isImage || isVideo)) { w = 300; h = 76; }
      const item = makeItem(type, { x, y, w, h }, { fileId: info.id, name: info.name, mime: info.mime, size: info.size });
      commit([{ op: 'put', item } as Op]);
      created.push(item.id);
      x += w + gap;
      rowHeight = Math.max(rowHeight, h);
      if (++inRow >= 4) {
        inRow = 0;
        x = originX;
        y += rowHeight + gap;
        rowHeight = 0;
      }
    } catch (err: any) {
      failed++;
      toast(i18n.t('board:media.uploadError', { name: file.name, error: err?.message || i18n.t('board:media.uploadFailed') }), 'error', 6000);
    }
  }
  dismissToast(tid);
  if (created.length) {
    setSelection(created.filter((id) => useBoard.getState().items[id]));
    useBoard.setState({ tool: 'select', editingId: null });
    if (!failed) toast(i18n.t('board:media.added', { count: created.length }), 'ok', 1800);
  }
}
