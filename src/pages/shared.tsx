import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Accessibility, Check, ImagePlus, LogOut, Moon, Scale, ShieldCheck, Sun, Trash2, UserRound } from 'lucide-react';
import { useAuth } from '../state/auth.ts';
import { Avatar, Menu, MenuItem, Modal, toast, useTheme } from '../ui.tsx';
import { cx, safeUrl, VIVID } from '../lib/util.ts';
import { useMotion } from '../lib/motion.ts';
import { squareImage } from '../lib/image.ts';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher.tsx';

export function Logo({ size = 26, wordmark = true }: { size?: number; wordmark?: boolean }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="var(--surface-3)" />
        <rect x="6" y="7" width="11" height="11" rx="2.2" fill="#ffb224" />
        <rect x="19" y="7" width="7" height="7" rx="2" fill="#93c8ff" />
        <rect x="19" y="16" width="7" height="9" rx="2" fill="#a9e882" />
        <rect x="6" y="20" width="11" height="5" rx="2" fill="#ffa3d1" />
      </svg>
      {wordmark && <b>Incuzio</b>}
    </span>
  );
}

/** Datenschutzerklärung und Impressum, wie der Server sie eingestellt hat (PRIVACY_URL, IMPRINT_URL) – sonst nichts. */
export function useLegalLinks(): { privacy: string | null; imprint: string | null } {
  const privacy = useAuth((s) => safeUrl(s.config?.privacyUrl));
  const imprint = useAuth((s) => safeUrl(s.config?.imprintUrl));
  return { privacy, imprint };
}

/** Unauffällige Zeile „Datenschutz · Impressum“ (Anmeldung, Einladung). Ohne eingestellte Links: nichts. */
export function LegalLinks({ className }: { className?: string }) {
  const { t } = useTranslation('common');
  const { privacy, imprint } = useLegalLinks();
  if (!privacy && !imprint) return null;
  return (
    <nav className={cx('legal-links', className)} aria-label={t('legal.label')}>
      {privacy && <a href={privacy} target="_blank" rel="noopener noreferrer">{t('legal.privacy')}</a>}
      {privacy && imprint && <span aria-hidden="true">·</span>}
      {imprint && <a href={imprint} target="_blank" rel="noopener noreferrer">{t('legal.imprint')}</a>}
    </nav>
  );
}

/** Bild wählen oder entfernen. onPick bekommt das verkleinerte, quadratische Bild als data:-Adresse. */
export function ImagePick({ has, onPick, onRemove, disabled }: { has: boolean; onPick: (image: string) => void; onRemove: () => void; disabled?: boolean }) {
  const { t } = useTranslation('common');
  const input = useRef<HTMLInputElement>(null);
  async function chosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onPick(await squareImage(file));
    } catch (err: any) {
      toast(err?.message || t('image.readFailed'), 'error');
    }
  }
  return (
    <div className="row image-pick">
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={chosen} aria-label={t('image.file')} />
      <button type="button" className="btn sm" onClick={() => input.current?.click()} disabled={disabled}><ImagePlus size={14} />{has ? t('image.change') : t('image.upload')}</button>
      {has && <button type="button" className="btn sm ghost" onClick={onRemove} disabled={disabled}><Trash2 size={14} />{t('image.remove')}</button>}
    </div>
  );
}

const PROFILE_COLORS = ['#ff7a1a', '#f0453a', '#ee4d9b', '#8b5cf6', '#3b82f6', '#14b8a6', '#3fb950', '#f5b800', '#06b6d4', '#e879f9'];

function ProfileModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('common');
  const me = useAuth((s) => s.me)!;
  const [name, setName] = useState(me.displayName);
  const [color, setColor] = useState(me.color);
  // undefined = Bild bleibt, wie es ist; null = entfernen; sonst das neue Bild
  const [picture, setPicture] = useState<string | null | undefined>(undefined);
  const shown = picture === undefined ? me.avatar : picture;
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await useAuth.getState().updateProfile({ displayName: name.trim(), color });
      if (picture !== undefined) await useAuth.getState().setAvatar(picture);
      toast(t('profile.saved'), 'ok');
      onClose();
    } catch (err: any) {
      toast(err?.message || t('errors.saveFailed'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('profile.title')} onClose={onClose} width={420}>
      <form className="form" onSubmit={save}>
        <div className="row" style={{ gap: 14 }}>
          <Avatar name={name || me.username} color={color} size={64} src={shown} />
          <div className="profile-id">
            <b>@{me.username}</b>
            <div className="muted">{me.email || t('profile.noEmail')}</div>
            <ImagePick has={!!shown} onPick={setPicture} onRemove={() => setPicture(null)} disabled={busy} />
          </div>
        </div>
        <label className="field">
          <span>{t('profile.displayName')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        </label>
        <div className="field">
          <span>{t('profile.color')}</span>
          <div className="hue-row">
            {PROFILE_COLORS.map((c) => (
              <button key={c} type="button" className={cx('hue-dot', c === color && 'on')} style={{ background: c }} onClick={() => setColor(c)} aria-label={t('profile.colorOption', { color: c })} />
            ))}
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>{t('actions.cancel')}</button>
          <button className="btn primary" disabled={busy}>{t('actions.save')}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Avatar-Knopf mit Profil, Theme-Umschalter und Abmelden. */
export function UserMenu({ up = false, align = 'right', showName = false }: { up?: boolean; align?: 'left' | 'right'; showName?: boolean }) {
  const { t } = useTranslation('common');
  const me = useAuth((s) => s.me);
  const theme = useTheme((s) => s.theme);
  const motionReduced = useMotion((s) => s.reduced);
  const motionSystem = useMotion((s) => s.system);
  const navigate = useNavigate();
  const [profile, setProfile] = useState(false);
  const legal = useLegalLinks();
  if (!me) return null;
  return (
    <>
      <Menu
        label={t('userMenu.label')}
        up={up}
        align={align}
        className={cx('user-button', showName && 'wide')}
        button={
          <>
            <Avatar name={me.displayName} color={me.color} size={28} src={me.avatar} />
            {showName && (
              <span className="user-button-text">
                <b>{me.displayName}</b>
                <small>@{me.username}</small>
              </span>
            )}
          </>
        }
      >
        <MenuItem icon={<UserRound size={16} />} onClick={() => setProfile(true)}>{t('userMenu.editProfile')}</MenuItem>
        <MenuItem icon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} onClick={() => useTheme.getState().toggle()}>
          {theme === 'dark' ? t('userMenu.lightTheme') : t('userMenu.darkTheme')}
        </MenuItem>
        {/* Eigenes Element statt MenuItem: braucht einen Haken-Zustand (ui.tsx bleibt unverändert) */}
        <button
          type="button" className="menu-item" role="menuitemcheckbox" aria-checked={motionReduced || motionSystem} disabled={motionSystem}
          onClick={(e) => {
            e.preventDefault();
            useMotion.getState().toggle();
          }}
        >
          <Accessibility size={16} />
          {t('userMenu.reduceMotion')}
          {(motionReduced || motionSystem) && <Check size={14} className="menu-check" />}
        </button>
        {motionSystem && <div className="menu-note">{t('userMenu.reduceMotionSystem')}</div>}
        <LanguageSwitcher variant="menu" />
        {(legal.privacy || legal.imprint) && <div className="menu-sep" />}
        {legal.privacy && (
          <a className="menu-item" role="menuitem" href={legal.privacy} target="_blank" rel="noopener noreferrer">
            <ShieldCheck size={16} />
            {t('legal.privacy')}
          </a>
        )}
        {legal.imprint && (
          <a className="menu-item" role="menuitem" href={legal.imprint} target="_blank" rel="noopener noreferrer">
            <Scale size={16} />
            {t('legal.imprint')}
          </a>
        )}
        <div className="menu-sep" />
        <MenuItem
          icon={<LogOut size={16} />}
          onClick={async () => {
            await useAuth.getState().logout();
            navigate('/login');
          }}
        >
          {t('userMenu.signOut')}
        </MenuItem>
      </Menu>
      {profile && <ProfileModal onClose={() => setProfile(false)} />}
    </>
  );
}

export const hueVivid = (hue: string) => VIVID[hue] ?? VIVID.yellow;
