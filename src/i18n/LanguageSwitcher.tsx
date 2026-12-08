// Language picker: a native <select> (keyboard and screen readers work out of the box), languages under
// their own names. variant="menu" fits as a row into the account menu (Menu/MenuItem from ui.tsx).
import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import { LANGS, isLang } from '../../shared/i18n-config.ts';
import { cx } from '../lib/util.ts';
import { setLanguage, useLang } from './index.ts';

// Clicks must not reach the menu around it – it would close and take the open select with it
const keepOpen = (e: MouseEvent) => e.stopPropagation();

export function LanguageSwitcher({ variant = 'inline', className }: { variant?: 'inline' | 'menu'; className?: string }) {
  const { t } = useTranslation('common');
  const lang = useLang();
  const select = (
    <select
      className="select sm"
      value={lang}
      aria-label={t('language.label')}
      onChange={(e) => {
        if (isLang(e.target.value)) void setLanguage(e.target.value);
      }}
    >
      {LANGS.map((l) => (
        <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>
      ))}
    </select>
  );

  if (variant === 'menu') {
    return (
      <label className={cx('menu-item lang-row', className)} onClick={keepOpen}>
        <Languages size={16} aria-hidden="true" />
        <span className="grow">{t('language.label')}</span>
        {select}
      </label>
    );
  }
  return (
    <label className={cx('lang-switch', className)} title={t('language.label')}>
      <Languages size={14} aria-hidden="true" />
      {select}
    </label>
  );
}
