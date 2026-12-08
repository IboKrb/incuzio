import type { FileInfo } from '../../shared/types.ts';
import { i18n, langHeaders } from '../i18n/index.ts';

export class ApiError extends Error {
  status: number;
  /** Die ganze Antwort des Servers (z. B. Zahlen zu einem Konflikt) */
  data: any;
  constructor(status: number, message: string, data: any = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + url, {
      method,
      // X-Lang: the server answers (error messages, generated texts) in the interface language
      headers: { ...langHeaders(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, i18n.t('common:errors.network'));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/') && url !== '/me') onUnauthorized?.();
    throw new ApiError(res.status, data?.error || i18n.t('common:errors.generic'), data);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body: unknown = {}) => request<T>('POST', url, body),
  patch: <T>(url: string, body: unknown = {}) => request<T>('PATCH', url, body),
  put: <T>(url: string, body: unknown = {}) => request<T>('PUT', url, body),
  del: <T>(url: string) => request<T>('DELETE', url),
};

/** Lädt eine Datei ins Team hoch; onProgress bekommt einen Wert zwischen 0 und 1. */
export function uploadFile(teamId: string, file: File, onProgress?: (fraction: number) => void): Promise<FileInfo> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('name', file.name);
    form.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/teams/${teamId}/files`);
    for (const [name, value] of Object.entries(langHeaders())) xhr.setRequestHeader(name, value);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as FileInfo);
      else reject(new ApiError(xhr.status, xhr.response?.error || i18n.t('common:errors.uploadFailed')));
    };
    xhr.onerror = () => reject(new ApiError(0, i18n.t('common:errors.uploadOffline')));
    xhr.send(form);
  });
}

export const fileUrl = (fileId: string, download = false) => `/api/files/${fileId}${download ? '?dl=1' : ''}`;
