// Entscheidungs-Übersicht: alle offenen und getroffenen Entscheidungen des Teams an einem Ort,
// mit Begründung und dem Code, den sie betreffen. Die Entscheidungen selbst stehen als Elemente auf den Boards.
import { api, auth, param, requireMember } from './routes.ts';
import { teamDecisions } from './briefing.ts';

api.get('/teams/:teamId/decisions', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  requireMember(teamId, res);
  res.json({ decisions: teamDecisions(teamId) });
});
