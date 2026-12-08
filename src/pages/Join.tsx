import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Users } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useAuth } from '../state/auth.ts';
import { Spinner } from '../ui.tsx';
import { LegalLinks, Logo } from './shared.tsx';

interface InviteInfo { teamId: string; name: string; memberCount: number }

export default function JoinPage() {
  const { t } = useTranslation('auth');
  const { code = '' } = useParams();
  const me = useAuth((s) => s.me);
  const navigate = useNavigate();
  const location = useLocation();
  const [info, setInfo] = useState<InviteInfo | 'invalid' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const autoTried = useRef(false);

  useEffect(() => {
    api.get<InviteInfo>(`/invite/${encodeURIComponent(code)}`).then(setInfo).catch(() => setInfo('invalid'));
  }, [code]);

  const join = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const { teamId } = await api.post<{ teamId: string }>('/join', { code });
      navigate(`/t/${teamId}`, { replace: true });
    } catch (err: any) {
      setError(err?.message || t('join.failed'));
      setBusy(false);
    }
  }, [code, navigate, t]);

  // Direkt nach Registrierung/Anmeldung über den Einladungslink ohne Extra-Klick beitreten
  useEffect(() => {
    if (me && (location.state as any)?.autoJoin && !autoTried.current) {
      autoTried.current = true;
      void join();
    }
  }, [me, location.state, join]);

  return (
    <div className="center-page">
      <Link to="/"><Logo size={30} /></Link>
      <div className="card join-card">
        {info === null ? (
          <Spinner />
        ) : info === 'invalid' ? (
          <>
            <h2>{t('join.invalidTitle')}</h2>
            <p className="muted">{t('join.invalidText')}</p>
            <Link className="btn" to="/">{t('join.toHome')}</Link>
          </>
        ) : (
          <>
            <span className="join-badge"><Users size={22} /></span>
            <div>
              <p className="muted">{t('join.invitedTo')}</p>
              <h1>{info.name}</h1>
              <p className="faint" style={{ marginTop: 4 }}>
                {t('join.members', { count: info.memberCount })}
              </p>
            </div>
            {error && <p className="form-error">{error}</p>}
            {me ? (
              <button className="btn primary lg block" onClick={join} disabled={busy}>
                {busy ? t('join.joining') : t('join.joinAs', { name: me.displayName })}
              </button>
            ) : (
              <>
                <Link className="btn primary lg block" to={`/login?mode=register&invite=${encodeURIComponent(code)}`}>{t('join.createAccount')}</Link>
                <Link className="btn ghost block" to={`/login?invite=${encodeURIComponent(code)}`}>{t('join.haveAccount')}</Link>
              </>
            )}
          </>
        )}
      </div>
      <LegalLinks />
    </div>
  );
}
