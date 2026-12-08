import type { Priority, SprintStatus, TaskStatus, TeamRole } from '../../shared/types.ts';
import { JOB_ROLE_SUGGESTIONS, PRIORITIES, SPRINT_STATUSES, TASK_STATUSES } from '../../shared/types.ts';
import { PASTEL, VIVID } from '../../shared/colors.ts';
import { i18n } from '../i18n/index.ts';
import { fmtAgo, fmtDate, fmtNumber, locale } from '../i18n/format.ts';

export { PASTEL, VIVID };

export const HUES = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'] as const;
export type Hue = (typeof HUES)[number];

/** Name einer Farbe für Screenreader ('yellow' → 'Gelb'); unbekannte Farben behalten ihre ID. */
export const hueLabel = (hue: string) => ((HUES as readonly string[]).includes(hue) ? i18n.t(`common:hues.${hue as Hue}`) : hue);

export const pastel = (hue: string | undefined) => PASTEL[hue ?? ''] ?? PASTEL.yellow;
/** 'auto' folgt dem Theme (hell auf dunklem Board, dunkel auf hellem). */
export const ink = (hue: string | undefined) => (hue && VIVID[hue]) || 'var(--ink)';

// ───────── Bezeichnungen (in der Sprache der Oberfläche) ─────────
// Die Texte stehen in locales/<lang>/common.json und werden erst beim Gebrauch übersetzt – die Sprache kann
// zur Laufzeit wechseln.
export const statusLabel = (status: TaskStatus) => i18n.t(`common:taskStatus.${status}`);
export const priorityLabel = (priority: Priority) => i18n.t(`common:priority.${priority}`);
export const sprintStatusLabel = (status: SprintStatus) => i18n.t(`common:sprintStatus.${status}`);
export const roleLabel = (role: TeamRole) => i18n.t(`common:role.${role}`);

/**
 * Objekt mit einem Getter pro ID: LABEL[id] übersetzt bei jedem Zugriff neu (kein fester Text auf Modul-Ebene).
 * Für bestehenden Code wie STATUS_LABEL[task.status]; neuer Code nimmt besser statusLabel() & Co.
 */
function lazyLabels<K extends string>(ids: readonly K[], label: (id: K) => string): Readonly<Record<K, string>> {
  const out = {} as Record<K, string>;
  for (const id of ids) Object.defineProperty(out, id, { get: () => label(id), enumerable: true });
  return out;
}
export const STATUS_LABEL = lazyLabels(TASK_STATUSES, statusLabel);
export const PRIORITY_LABEL = lazyLabels(PRIORITIES, priorityLabel);
export const SPRINT_STATUS_LABEL = lazyLabels(SPRINT_STATUSES, sprintStatusLabel);
export const ROLE_LABEL = lazyLabels(['owner', 'admin', 'member'] as const satisfies readonly TeamRole[], roleLabel);

// Vorschläge für Rollen im Team (shared/types.ts → JOB_ROLE_SUGGESTIONS) – Schlüssel in derselben Reihenfolge
const JOB_ROLE_KEYS = [
  'projectLead', 'planning', 'programming', 'design', 'uiux', 'content', 'marketing', 'research', 'qa', 'production',
  'gameDesign', 'levelDesign', 'art2d', 'art3d', 'animation', 'sound', 'music', 'story',
] as const;
/** Rollen-Vorschläge in der Sprache der Oberfläche (deutsch: genau JOB_ROLE_SUGGESTIONS). */
export function jobRoleSuggestions(): string[] {
  return JOB_ROLE_KEYS.map((key, i) => (i18n.exists(`common:jobRoles.${key}`) ? i18n.t(`common:jobRoles.${key}`) : JOB_ROLE_SUGGESTIONS[i]));
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toLocaleUpperCase(locale());
}

export function formatBytes(n: number): string {
  const num = (value: number, digits: number) => fmtNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (n < 1024) return `${num(n, 0)} B`;
  if (n < 1024 ** 2) return `${num(n / 1024, 0)} KB`;
  if (n < 1024 ** 3) return `${num(n / 1024 ** 2, 1)} MB`;
  return `${num(n / 1024 ** 3, 2)} GB`;
}

/** 'gerade eben', 'vor 5 Minuten' … – gleichbedeutend mit fmtAgo() aus src/i18n/format.ts. */
export function timeAgo(ts: number): string {
  return fmtAgo(ts);
}

/** 'YYYY-MM-DD' → '14. Nov.' / 'Nov 14' / '14 Kas' (in der Sprache der Oberfläche) */
export function formatDate(iso: string | null | undefined, withYear = false): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return fmtDate(new Date(y, m - 1, d), { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Nur http(s)-Links zulassen – alles andere wird verworfen. */
export function safeUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function looksLikeUrl(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  if (/^https?:\/\//i.test(t)) return safeUrl(t);
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t)) return safeUrl('https://' + t);
  return null;
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export const inviteLink = (code: string) => `${location.origin}/join/${code}`;
