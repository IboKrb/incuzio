// Erlauben-Seite für eine KI, die sich mit dem eigenen Konto verbinden will (Gegenstück zu server/oauth.ts).
// Die KI (z. B. Claude Code) öffnet /oauth/authorize, der Server leitet hierher weiter. Man wählt das Team, erlaubt –
// und der Browser springt mit einem Code zurück zur KI.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { Bot, Check, ShieldCheck } from 'lucide-react';
import type { OAuthPending } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { i18n } from '../i18n/index.ts';
import { useAuth } from '../state/auth.ts';
import { Spinner } from '../ui.tsx';
import { Logo } from './shared.tsx';

export default function ConnectPage() {
  const { t } = useTranslation('integrations');
  const { id = '' } = useParams();
  const me = useAuth((s) => s.me)!;
  const [info, setInfo] = useState<OAuthPending | string | null>(null);
  const [teamId, setTeamId] = useState('');
  const [canDelete, setCanDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'allowed' | 'denied' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<OAuthPending>(`/oauth/pending/${encodeURIComponent(id)}`)
      .then((d) => {
        setInfo(d);
        setTeamId(d.teams[0]?.id ?? '');
      })
      .catch((err) => setInfo(err?.message || i18n.t('integrations:connect.expired')));
  }, [id]);

  async function answer(allow: boolean) {
    setBusy(true);
    setError('');
    try {
      const { redirect } = await api.post<{ redirect: string }>(`/oauth/pending/${encodeURIComponent(id)}`, { allow, teamId, canDelete });
      setDone(allow ? 'allowed' : 'denied');
      // Zurück zur KI – bei Claude Code ein kleiner Server auf diesem Rechner, der den Code entgegennimmt
      window.location.assign(redirect);
    } catch (err: any) {
      setError(err?.message || i18n.t('integrations:connect.failed'));
      setBusy(false);
    }
  }

  const team = typeof info === 'object' && info ? info.teams.find((x) => x.id === teamId) : undefined;

  return (
    <div className="center-page">
      <Link to="/"><Logo size={30} /></Link>
      <div className="card join-card connect-card">
        {info === null ? (
          <Spinner />
        ) : typeof info === 'string' ? (
          <>
            <h2>{t('connect.invalidTitle')}</h2>
            <p className="muted">{info}</p>
            <Link className="btn" to="/">{t('connect.toHome')}</Link>
          </>
        ) : done ? (
          <>
            <span className="join-badge"><Check size={22} /></span>
            <h2>{done === 'allowed' ? t('connect.connected', { client: info.client.label }) : t('connect.denied')}</h2>
            <p className="muted">
              {done === 'allowed' ? t('connect.connectedText') : t('connect.deniedText')}
            </p>
          </>
        ) : !info.teams.length ? (
          <>
            <h2>{t('connect.noTeamTitle')}</h2>
            <p className="muted">{t('connect.noTeamText')}</p>
            <Link className="btn" to="/">{t('connect.toTeams')}</Link>
          </>
        ) : (
          <>
            <span className="join-badge"><Bot size={22} /></span>
            <div>
              <h1 className="connect-title">{info.client.name}</h1>
              <p className="muted">{t('connect.wants')}</p>
            </div>

            <ul className="connect-list">
              <li><ShieldCheck size={15} />{t('connect.rights')}</li>
              <li><ShieldCheck size={15} />{t('connect.activity', { client: info.client.label, name: me.displayName })}</li>
              <li><ShieldCheck size={15} />{t('connect.disconnect')}</li>
            </ul>

            {info.teams.length > 1 ? (
              <label className="field connect-field">
                <span>{t('connect.whichTeam')}</span>
                <select className="select" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  {info.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
            ) : (
              <p className="connect-team"><Trans t={t} i18nKey="connect.team" values={{ team: team?.name ?? '' }} components={{ hl: <b /> }} /></p>
            )}

            <label className="connect-delete" title={t('connect.deleteHint')}>
              <input type="checkbox" checked={canDelete} onChange={(e) => setCanDelete(e.target.checked)} />
              <span><Trans t={t} i18nKey="connect.canDelete" components={{ note: <span className="faint" /> }} /></span>
            </label>

            {error && <p className="form-error">{error}</p>}
            <div className="connect-actions">
              <button className="btn ghost" onClick={() => answer(false)} disabled={busy}>{t('connect.deny')}</button>
              <button className="btn primary" onClick={() => answer(true)} disabled={busy || !teamId}>{busy ? t('connect.connecting') : t('connect.allow')}</button>
            </div>
            <p className="faint connect-return">{t('connect.returnsTo', { target: info.client.returnsTo })}</p>
          </>
        )}
      </div>
    </div>
  );
}
