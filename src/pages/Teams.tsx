import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, LayoutGrid, Plus, Users } from 'lucide-react';
import type { TeamSummary } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useAuth } from '../state/auth.ts';
import { Modal, Spinner, TeamBadge, toast } from '../ui.tsx';
import { roleLabel } from '../lib/util.ts';
import { Logo, UserMenu } from './shared.tsx';

function NewTeamModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['teams', 'common']);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { id } = await api.post<{ id: string }>('/teams', { name: name.trim() });
      navigate(`/t/${id}`);
    } catch (err: any) {
      toast(err?.message || t('newTeam.failed'), 'error');
      setBusy(false);
    }
  }
  return (
    <Modal title={t('newTeam.title')} onClose={onClose} width={420}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>{t('newTeam.name')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('newTeam.placeholder')} maxLength={60} autoFocus required />
          <small>{t('newTeam.hint')}</small>
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={busy || !name.trim()}>{t('newTeam.submit')}</button>
        </div>
      </form>
    </Modal>
  );
}

function JoinModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['teams', 'common']);
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    // Akzeptiert den ganzen Link oder nur den Code
    const code = value.trim().split(/[/?#]/).filter(Boolean).pop() || '';
    if (code) navigate(`/join/${encodeURIComponent(code)}`);
  }
  return (
    <Modal title={t('joinTeam.title')} onClose={onClose} width={420}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>{t('joinTeam.label')}</span>
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…/join/abc123" autoFocus required />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="btn primary" disabled={!value.trim()}>{t('common:actions.next')}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function TeamsPage() {
  const { t } = useTranslation('teams');
  const me = useAuth((s) => s.me)!;
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [modal, setModal] = useState<'new' | 'join' | null>(null);

  useEffect(() => {
    api.get<{ teams: TeamSummary[] }>('/teams').then((r) => setTeams(r.teams)).catch(() => setFailed(true));
  }, []);

  return (
    <div className="lobby">
      <header className="lobby-top">
        <Logo />
        <UserMenu />
      </header>

      <main className="lobby-main">
        <div className="page-head">
          <div>
            <h1>{t('lobby.hello', { name: me.displayName })}</h1>
            <p className="muted">{t('lobby.intro')}</p>
          </div>
          <div className="row">
            <button className="btn" onClick={() => setModal('join')}>{t('lobby.joinWithInvite')}</button>
            <button className="btn primary" onClick={() => setModal('new')}><Plus size={16} />{t('newTeam.title')}</button>
          </div>
        </div>

        {failed ? (
          <div className="empty"><h3>{t('lobby.loadFailed')}</h3><p>{t('lobby.reload')}</p></div>
        ) : teams === null ? (
          <div className="splash" style={{ height: 200 }}><Spinner /></div>
        ) : teams.length === 0 ? (
          <div className="empty">
            <h3>{t('lobby.emptyTitle')}</h3>
            <p>{t('lobby.emptyText')}</p>
            <button className="btn primary lg" onClick={() => setModal('new')}><Plus size={17} />{t('lobby.firstTeam')}</button>
          </div>
        ) : (
          <div className="team-grid">
            {teams.map((team) => (
              <Link key={team.id} to={`/t/${team.id}`} className="team-card card">
                <TeamBadge team={team} />
                <div className="grow">
                  <h3>{team.name}</h3>
                  <div className="team-meta">
                    <span><Users size={13} />{team.memberCount}</span>
                    <span><LayoutGrid size={13} />{t('lobby.boardCount', { count: team.boardCount })}</span>
                    <span className="chip">{roleLabel(team.myRole)}</span>
                  </div>
                </div>
                <ArrowRight size={18} className="team-arrow" />
              </Link>
            ))}
          </div>
        )}
      </main>

      {modal === 'new' && <NewTeamModal onClose={() => setModal(null)} />}
      {modal === 'join' && <JoinModal onClose={() => setModal(null)} />}
    </div>
  );
}
