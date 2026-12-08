// Einstellungen eines Teams: ein Bereich mit Reitern. Hier liegt alles, was man einrichtet statt täglich benutzt –
// Name und Bild, Mitglieder, Struktur, Integrationen – und die Aktivität zum Nachsehen. Die Adressen der einzelnen
// Seiten sind dieselben wie früher (/team, /structure, /integrations, /activity), damit alte Links weiter stimmen.
import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { History, Plug, Settings, Shapes, SlidersHorizontal, Users } from 'lucide-react';
import { useTeam } from '../state/team.ts';

/** Liegt diese Adresse in den Einstellungen? (für die Markierung in der Seitenleiste) */
export const inSettings = (pathname: string) => /^\/t\/[^/]+\/(settings|team|structure|integrations|activity)(\/|$)/.test(pathname);

export default function SettingsLayout() {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const members = useTeam((s) => s.members);
  const aiProposals = useTeam((s) => s.aiProposals);
  const base = `/t/${team.id}`;
  return (
    <div className="set">
      <header className="set-top">
        <div className="set-title"><Settings size={14} />{t('common:actions.settings')}<span>·</span><b>{team.name}</b></div>
        <nav className="set-tabs" aria-label={t('common:actions.settings')}>
          <NavLink to={`${base}/settings`}><SlidersHorizontal size={15} />{t('settingsTabs.general')}</NavLink>
          <NavLink to={`${base}/team`}><Users size={15} />{t('settingsTabs.members')}<i className="count">{members.length}</i></NavLink>
          <NavLink to={`${base}/structure`}><Shapes size={15} />{t('settingsTabs.structure')}</NavLink>
          <NavLink to={`${base}/integrations`}><Plug size={15} />{t('settingsTabs.integrations')}</NavLink>
          <NavLink to={`${base}/activity`} title={t('settingsTabs.activityHint')}>
            <History size={15} />{t('settingsTabs.activity')}
            {aiProposals > 0 && <i className="count accent" title={t('settingsTabs.aiProposals')}>{aiProposals}</i>}
          </NavLink>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
