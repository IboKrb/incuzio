// Types for scripts/i18n-check.mjs (imported by tests/i18n.test.ts).
export interface CheckOptions {
  /** Repo root with locales/ (default: this repo) */
  root?: string;
  langs?: readonly string[];
  namespaces?: readonly string[];
  /** Reference language (default 'en') */
  reference?: string;
  /** Folders searched for tr(lang, 'ns:key') (default ['server', 'shared']) */
  scan?: readonly string[];
  /** Also report texts that are identical to the reference */
  listSame?: boolean;
}

export interface CheckResult {
  errors: string[];
  warnings: string[];
  summary: string;
  keyCount: number;
}

export function checkLocales(options?: CheckOptions): CheckResult;
export function findDuplicateKeys(text: string): string[];
