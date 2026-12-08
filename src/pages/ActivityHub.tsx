// Aktivität: ein Bereich mit zwei Reitern – das Protokoll von allem, was im Team passiert ist, und die KI-Änderungen
// (Vorschläge annehmen, Änderungen übernehmen oder zurücknehmen).
import { NavLink, Outlet, useMatch } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bot, History } from 'lucide-react';
import { useTeam } from '../state/team.ts';
import { cx } from '../lib/util.ts';

export default function ActivityHub() {
  const { t } = useTranslation('teams');
  const aiProposals = useTeam((s) => s.aiProposals);
  const onAi = !!useMatch('/t/:teamId/activity/ki');
  const tab = ({ isActive }: { isActive: boolean }) => cx(isActive && 'on');
  return (
    <div className="page ac-page">
      <div className="page-head">
        <div>
          <h1>{t('activityHub.title')}</h1>
          <p className="muted">
            {onAi ? t('activityHub.aiIntro') : t('activityHub.logIntro')}
          </p>
        </div>
        <nav className="seg ac-tabs" aria-label={t('activityHub.view')}>
          <NavLink end to="." className={tab}><History size={14} />{t('activityHub.log')}</NavLink>
          <NavLink to="ki" className={tab}>
            <Bot size={14} />{t('activityHub.aiChanges')}
            {aiProposals > 0 && <i className="count accent" title={t('settingsTabs.aiProposals')}>{aiProposals}</i>}
          </NavLink>
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
