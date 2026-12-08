import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronsUpDown, FileText, FolderGit2, Network, Settings, Signpost, LayoutGrid, SquareKanban } from 'lucide-react';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { BoardIcon, TeamBadge } from '../ui.tsx';
import { cx, pastel } from '../lib/util.ts';
import { Logo, UserMenu } from './shared.tsx';
import { inSettings } from './SettingsLayout.tsx';

export default function TeamLayout() {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const boards = useTeam((s) => s.boards);
  const aiProposals = useTeam((s) => s.aiProposals);
  const tasks = useTeam((s) => s.tasks);
  const me = useAuth((s) => s.me)!;
  const myOpen = tasks.filter((t) => t.assigneeId === me.id && t.status !== 'done').length;
  const base = `/t/${team.id}`;
  const settingsOpen = inSettings(useLocation().pathname);

  return (
    <div className="shell">
      <aside className="side">
        <Link to="/" className="side-brand" title={t('nav.allTeams')}><Logo /></Link>

        <Link to="/" className="side-team" title={t('nav.switchTeam')}>
          <TeamBadge team={team} size={30} />
          <span className="grow side-team-text">
            <b>{team.name}</b>
            <small>{t('nav.switchTeam')}</small>
          </span>
          <ChevronsUpDown size={15} />
        </Link>

        <nav className="side-nav">
          <NavLink end to={base}>
            <LayoutGrid size={17} /><span>{t('nav.boards')}</span><i className="count">{boards.length}</i>
          </NavLink>
          <NavLink to={`${base}/tasks`}>
            <SquareKanban size={17} /><span>{t('nav.tasks')}</span>
            {myOpen > 0 && <i className="count accent" title={t('nav.myOpenTasks')}>{myOpen}</i>}
          </NavLink>
          <NavLink to={`${base}/code`}>
            <FolderGit2 size={17} /><span>{t('nav.code')}</span>
          </NavLink>
          <NavLink to={`${base}/decisions`}>
            <Signpost size={17} /><span>{t('nav.decisions')}</span>
          </NavLink>
          <NavLink to={`${base}/graph`}>
            <Network size={17} /><span>{t('nav.graph')}</span>
          </NavLink>
          <NavLink to={`${base}/reports`}>
            <FileText size={17} /><span>{t('nav.reports')}</span>
          </NavLink>
          {/* Alles, was man einrichtet statt täglich benutzt, liegt in den Einstellungen: Name und Bild, Mitglieder, Struktur, Integrationen, Aktivität */}
          <Link to={`${base}/settings`} className={cx('side-settings', settingsOpen && 'active')} title={t('nav.settingsHint')}>
            <Settings size={17} /><span>{t('common:actions.settings')}</span>
            {aiProposals > 0 && <i className="count accent" title={t('nav.aiProposalsHint')}>{aiProposals}</i>}
          </Link>
        </nav>

        {boards.length > 0 && (
          <>
            <div className="side-label">{t('nav.boards')}</div>
            <div className="side-boards">
              {boards.map((b) => (
                <Link key={b.id} to={`${base}/b/${b.id}`} title={b.name}>
                  <span className="board-dot" style={{ background: pastel(b.color) }}><BoardIcon name={b.icon} size={13} /></span>
                  <span>{b.name}</span>
                </Link>
              ))}
            </div>
          </>
        )}

        <div className="side-foot">
          <UserMenu up align="left" showName />
        </div>
      </aside>

      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
