import { i18n } from '../i18n/index.ts';

/**
 * Macht aus einer Bilddatei ein kleines, quadratisches Bild (die Mitte wird ausgeschnitten) und gibt es als
 * data:-Adresse zurück – fertig zum Hochladen als Profil- oder Team-Bild.
 */
export async function squareImage(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(i18n.t('common:image.notImage'));
  if (file.size > 25 * 1024 * 1024) throw new Error(i18n.t('common:image.tooBig', { max: 25 }));
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error(i18n.t('common:image.unreadable')); });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error(i18n.t('common:image.unreadable'));
    const side = Math.min(w, h);
    const out = Math.min(size, side);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(i18n.t('common:image.resizeFailed'));
    ctx.imageSmoothingQuality = 'high';
    const draw = () => ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
    draw();
    const webp = canvas.toDataURL('image/webp', 0.88);
    if (webp.startsWith('data:image/webp')) return webp;
    // Browser ohne WebP: JPEG – das kennt keine Durchsicht, deshalb weiß hinterlegen
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out, out);
    draw();
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}
