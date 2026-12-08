// Export eines Bereichs als Datei. Gerechnet wird auf dem Server (dort liegen Schriften und Bilder) – hier wird die
// fertige Datei abgeholt und gespeichert.
import { dismissToast, toast, useTheme } from '../ui.tsx';
import { i18n, langHeaders } from '../i18n/index.ts';

export type ExportFormat = 'png' | 'pdf' | 'svg' | 'json';

/** Dateiname aus dem Kopf „Content-Disposition“ (filename*=UTF-8''…). */
export function nameFrom(header: string | null): string | null {
  const m = header?.match(/filename\*=UTF-8''([^;]+)/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** Reicht eine fertige Datei an den Browser zum Speichern weiter. */
export function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

let busy = false;

/**
 * Lädt den Bereich als Datei herunter – ohne `ids` ganz, mit `ids` nur diese Elemente (Rahmen bringen ihren Inhalt mit,
 * Pfeile zwischen ausgewählten Elementen kommen dazu). Die Zeichnung folgt dem gerade eingestellten Design.
 */
export async function exportBoard(boardId: string, format: ExportFormat, ids?: string[]): Promise<void> {
  if (busy) return;
  busy = true;
  const note = toast(i18n.t(`board:export.creating.${format}`), 'info', 0);
  try {
    let res: Response;
    try {
      res = await fetch(`/api/boards/${boardId}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...langHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ format, theme: useTheme.getState().theme, ...(ids?.length ? { ids } : {}) }),
      });
    } catch {
      throw new Error(i18n.t('common:errors.network'));
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || i18n.t('board:export.failed'));
    }
    const name = nameFrom(res.headers.get('Content-Disposition')) ?? `export.${format}`;
    save(await res.blob(), name);
    const scale = Number(res.headers.get('X-Export-Scale'));
    if (format === 'png' && scale > 0 && scale < 1) {
      toast(i18n.t('board:export.savedScaled', { name, percent: Math.round(scale * 100) }), 'info', 9000);
    } else {
      toast(i18n.t('board:export.saved', { name }), 'ok');
    }
  } catch (err: any) {
    toast(err?.message || i18n.t('board:export.failed'), 'error', 6000);
  } finally {
    dismissToast(note);
    busy = false;
  }
}
