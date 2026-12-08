import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { Check, CodeXml, MousePointer2 } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useAuth } from '../state/auth.ts';
import { SOURCE_URL } from '../../shared/brand.ts';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher.tsx';
import { LegalLinks, Logo } from './shared.tsx';

/** Kleine Bühne links: zeigt auf einen Blick, was man hier macht. */
function Showcase() {
  const { t } = useTranslation('auth');
  return (
    <div className="auth-stage" aria-hidden="true">
      <div className="stage-frame" style={{ left: '8%', top: '12%', width: '58%', height: '46%' }}>
        <span>{t('showcase.frame')}</span>
      </div>
      <div className="stage-note" style={{ left: '13%', top: '22%', background: '#ffe066', rotate: '-3deg' }}>
        {t('showcase.goal')}
      </div>
      <div className="stage-note" style={{ left: '38%', top: '27%', background: '#93c8ff', rotate: '2deg' }}>
        {t('showcase.idea')}
      </div>
      <div className="stage-image" style={{ left: '58%', top: '8%', rotate: '3deg' }}>
        <div className="stage-art" />
        <small>inspiration_03.png</small>
      </div>
      <div className="stage-list" style={{ left: '56%', top: '56%' }}>
        <b>{t('showcase.sprint')}</b>
        <span className="done"><i><Check size={11} strokeWidth={3} /></i>{t('showcase.requirements')}</span>
        <span className="done"><i><Check size={11} strokeWidth={3} /></i>{t('showcase.sketch')}</span>
        <span><i />{t('showcase.prototype')}</span>
        <span><i />{t('showcase.testRound')}</span>
      </div>
      <div className="stage-note" style={{ left: '16%', top: '66%', background: '#a9e882', rotate: '2deg' }}>
        {t('showcase.budget')}
      </div>
      <svg className="stage-scribble" viewBox="0 0 200 80" style={{ left: '30%', top: '52%', width: '26%' }}>
        <path d="M6 60 C 40 10, 70 70, 104 34 S 160 20, 188 44" fill="none" stroke="#ff7a1a" strokeWidth="5" strokeLinecap="round" />
        <path d="M172 30 L190 45 L168 54" fill="none" stroke="#ff7a1a" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="stage-cursor" style={{ left: '49%', top: '44%', color: '#ee4d9b' }}>
        <MousePointer2 size={18} fill="currentColor" />
        <span>Sam</span>
      </div>
      <div className="stage-cursor" style={{ left: '86%', top: '64%', color: '#14b8a6' }}>
        <MousePointer2 size={18} fill="currentColor" />
        <span>Alex</span>
      </div>
    </div>
  );
}

export default function AuthPage() {
  const { t } = useTranslation(['auth', 'common']);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const me = useAuth((s) => s.me);
  const config = useAuth((s) => s.config);
  const invite = params.get('invite') || '';
  const next = params.get('next') || '/';
  const [mode, setMode] = useState<'login' | 'register'>(
    params.get('mode') === 'register' || config?.firstUser ? 'register' : 'login',
  );
  const [inviteTeam, setInviteTeam] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');

  const target = invite ? `/join/${invite}` : next.startsWith('/') && !next.startsWith('//') ? next : '/';
  // Nur mit Einladung (und nicht das erste Konto): Registrieren gibt es hier gar nicht – der Server lehnt es ohnehin ab
  const inviteOnly = config?.signupMode === 'invite' && !config.firstUser && !invite;
  const view = inviteOnly ? 'login' : mode;

  useEffect(() => {
    if (me && !submitting.current) navigate(target, { replace: true });
  }, [me, navigate, target]);

  useEffect(() => {
    if (!invite) return;
    api.get<{ name: string }>(`/invite/${invite}`).then((r) => setInviteTeam(r.name)).catch(() => setInviteTeam(null));
  }, [invite]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    submitting.current = true;
    try {
      if (view === 'login') {
        await useAuth.getState().login(identifier.trim(), password);
      } else {
        await useAuth.getState().register({
          username: username.trim(),
          email: email.trim() || undefined,
          displayName: displayName.trim() || undefined,
          password,
          invite: invite || undefined,
        });
      }
      navigate(target, { replace: true, state: invite ? { autoJoin: true } : undefined });
    } catch (err: any) {
      setError(err?.message || t('login.failed'));
      submitting.current = false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-side">
        <Logo size={30} />
        <div className="auth-pitch">
          <h1>{t('pitch.title')}</h1>
          <p>{t('pitch.text')}</p>
        </div>
        <Showcase />
      </section>

      <section className="auth-main">
        <LanguageSwitcher className="auth-lang" />
        <form className="auth-card form" onSubmit={submit}>
          <div>
            <h2>{view === 'login' ? t('login.welcomeBack') : config?.firstUser ? t('login.firstAccount') : t('login.createAccount')}</h2>
            <p className="muted" style={{ marginTop: 6 }}>
              {inviteTeam
                ? <Trans t={t} i18nKey="login.invitedTo" values={{ team: inviteTeam }} components={{ team: <b style={{ color: 'var(--text)' }} /> }} />
                : view === 'login'
                  ? t('login.loginHint')
                  : t('login.registerHint')}
            </p>
          </div>

          {!inviteOnly && (
            <div className="seg" style={{ alignSelf: 'flex-start' }}>
              <button type="button" className={view === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setError(''); }}>{t('login.signIn')}</button>
              <button type="button" className={view === 'register' ? 'on' : ''} onClick={() => { setMode('register'); setError(''); }}>{t('login.signUp')}</button>
            </div>
          )}

          {view === 'login' ? (
            <>
              <label className="field">
                <span>{t('login.identifier')}</span>
                <input className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" autoFocus required />
              </label>
              <label className="field">
                <span>{t('login.password')}</span>
                <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              </label>
            </>
          ) : (
            <>
              <div className="form-row">
                <label className="field">
                  <span>{t('login.username')}</span>
                  <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required minLength={3} maxLength={24} pattern="[A-Za-z0-9_.\-]+" />
                </label>
                <label className="field">
                  <span>{t('login.displayName')}</span>
                  <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={username || t('login.optionalPlaceholder')} maxLength={40} autoComplete="nickname" />
                </label>
              </div>
              <label className="field">
                <span>{t('login.email')} <span className="faint">{t('common:ui.optional')}</span></span>
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </label>
              <label className="field">
                <span>{t('login.password')}</span>
                <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
                <small>{t('login.passwordHint', { min: 8 })}</small>
              </label>
            </>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}

          <button className="btn primary lg block" disabled={busy}>
            {busy ? t('login.wait') : view === 'login' ? t('login.signIn') : t('login.createAccount')}
          </button>

          {inviteOnly && <p className="auth-note muted">{t('login.inviteOnly')}</p>}
        </form>

        <footer className="auth-foot">
          <a className="auth-source" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">
            <CodeXml size={14} aria-hidden="true" />
            {t('login.source')}
          </a>
          <LegalLinks />
        </footer>
      </section>
    </div>
  );
}
