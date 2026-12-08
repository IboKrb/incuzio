import { lazy, Suspense, useEffect } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TriangleAlert } from 'lucide-react';
import { useAuth } from './state/auth.ts';
import { useTeam } from './state/team.ts';
import { ConfirmHost, Spinner, Toaster } from './ui.tsx';
import AuthPage from './pages/Auth.tsx';
import JoinPage from './pages/Join.tsx';
import ConnectPage from './pages/Connect.tsx';
import TeamsPage from './pages/Teams.tsx';
import TeamLayout from './pages/TeamLayout.tsx';
import BoardsPage from './pages/Boards.tsx';
import TasksPage from './pages/Tasks.tsx';
import MembersPage from './pages/Members.tsx';
import SettingsLayout from './pages/SettingsLayout.tsx';
import TeamSettingsPage from './pages/TeamSettings.tsx';
import ActivityPage from './pages/Activity.tsx';
import ActivityHub from './pages/ActivityHub.tsx';
import IntegrationsPage from './pages/Integrations.tsx';
import { CodePage } from './pages/Code.tsx';
import { DecisionsPage } from './pages/Decisions.tsx';
import StructurePage from './pages/Structure.tsx';
import AiReviewPage from './pages/AiReview.tsx';
import BoardPage from './board/BoardPage.tsx';

// Der Wissensgraph (Seite, Fläche, Anordnung) kommt als eigener Teil nach – erst wenn man ihn öffnet. Scheitert das
// Nachladen (offline, oder nach einem Update gibt es die alte Datei nicht mehr), steht dort ein Hinweis mit „Erneut
// versuchen“ (lädt die Seite neu) statt einer leeren App.
const GraphPage = lazy(() => import('./pages/Graph.tsx').then(
  (m) => ({ default: m.GraphPage }),
  () => ({ default: GraphUnavailable }),
));

function GraphUnavailable() {
  const { t } = useTranslation('graph');
  return (
    <div className="page">
      <div className="page-head"><div><h1>{t('title')}</h1></div></div>
      <div className="empty">
        <TriangleAlert size={28} />
        <h3>{t('loadFailed')}</h3>
        <button type="button" className="btn" onClick={() => window.location.reload()}>{t('retry')}</button>
      </div>
    </div>
  );
}

// Die Berichte (Liste und Ansicht) kommen ebenso als eigener Teil nach – das hält das Hauptpaket klein. Scheitert das
// Nachladen, steht dort ein Hinweis mit „Erneut versuchen“.
const ReportsPage = lazy(() => import('./pages/Reports.tsx').then(
  (m) => ({ default: m.ReportsPage }),
  () => ({ default: ReportsUnavailable }),
));
const ReportPage = lazy(() => import('./pages/ReportView.tsx').then(
  (m) => ({ default: m.ReportPage }),
  () => ({ default: ReportsUnavailable }),
));

function ReportsUnavailable() {
  const { t } = useTranslation(['reports', 'common']);
  return (
    <div className="page">
      <div className="page-head"><div><h1>{t('title')}</h1></div></div>
      <div className="empty">
        <TriangleAlert size={28} />
        <h3>{t('partFailed')}</h3>
        <button type="button" className="btn" onClick={() => window.location.reload()}>{t('common:actions.retry')}</button>
      </div>
    </div>
  );
}

const lazyPage = (page: ReactNode) => <Suspense fallback={<div className="splash"><Spinner /></div>}>{page}</Suspense>;

function RequireAuth({ children }: { children: ReactNode }) {
  const me = useAuth((s) => s.me);
  const loc = useLocation();
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

/** Lädt das Team zur URL und hält es geöffnet, solange man sich darin bewegt. */
function TeamGate() {
  const { t } = useTranslation(['teams', 'common']);
  const { teamId } = useParams();
  const loaded = useTeam((s) => s.loaded && s.teamId === teamId);
  const error = useTeam((s) => s.error);
  const team = useTeam((s) => s.team);

  useEffect(() => {
    if (teamId) void useTeam.getState().open(teamId);
  }, [teamId]);
  useEffect(() => () => useTeam.getState().close(), []);

  if (error === 'gone') {
    return (
      <div className="splash">
        <div className="empty" style={{ border: 0 }}>
          <h3>{t('gate.goneTitle')}</h3>
          <p>{t('gate.goneText')}</p>
          <Link className="btn primary" to="/">{t('gate.toTeams')}</Link>
        </div>
      </div>
    );
  }
  if (!loaded || !team) {
    return (
      <div className="splash">
        {error === 'network' ? <p className="muted">{t('common:errors.reconnecting')}</p> : <Spinner />}
      </div>
    );
  }
  return <Outlet />;
}

export default function App() {
  const ready = useAuth((s) => s.ready);
  useEffect(() => {
    void useAuth.getState().init();
  }, []);

  if (!ready) {
    return (
      <div className="splash">
        <Spinner />
      </div>
    );
  }
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/join/:code" element={<JoinPage />} />
        <Route path="/connect/:id" element={<RequireAuth><ConnectPage /></RequireAuth>} />
        <Route path="/" element={<RequireAuth><TeamsPage /></RequireAuth>} />
        <Route path="/t/:teamId" element={<RequireAuth><TeamGate /></RequireAuth>}>
          <Route element={<TeamLayout />}>
            <Route index element={<BoardsPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="code" element={<CodePage />} />
            <Route path="decisions" element={<DecisionsPage />} />
            <Route path="graph" element={<Suspense fallback={<div className="splash"><Spinner /></div>}><GraphPage /></Suspense>} />
            <Route path="reports" element={lazyPage(<ReportsPage />)} />
            <Route path="reports/:reportId" element={lazyPage(<ReportPage />)} />
            {/* Einstellungen: ein Bereich mit Reitern. Die Adressen der Seiten sind die alten geblieben, damit Links aus dem Protokoll, aus Benachrichtigungen und von GitHub weiter stimmen. */}
            <Route element={<SettingsLayout />}>
              <Route path="settings" element={<TeamSettingsPage />} />
              <Route path="team" element={<MembersPage />} />
              <Route path="structure" element={<StructurePage />} />
              <Route path="integrations" element={<IntegrationsPage />} />
              <Route path="activity" element={<ActivityHub />}>
                <Route index element={<ActivityPage />} />
                <Route path="ki" element={<AiReviewPage />} />
              </Route>
            </Route>
            {/* Alte Adresse der Seite „KI-Änderungen“ – steht noch in älteren Einträgen und Benachrichtigungen */}
            <Route path="ki" element={<Navigate to="../activity/ki" replace />} />
          </Route>
          <Route path="b/:boardId" element={<BoardPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
      <ConfirmHost />
    </BrowserRouter>
  );
}
