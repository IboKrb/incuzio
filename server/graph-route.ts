// Wissensgraph für die App: alle Bausteine des Teams mit ihren Verbindungen (Legenden in der Sprache der Person).
// Die Logik steht in graph.ts – dort ohne Route, weil ai-tools.ts sie importiert (sonst registriert jeder Import die Route).
import { api, auth, param, requireMember } from './routes.ts';
import { buildGraph, GRAPH_APP_MAX, missingNode, sendJson } from './graph.ts';

api.get('/teams/:teamId/graph', auth, (req, res) => {
  const teamId = param(req, 'teamId');
  // Kein Mitglied → 404, wie bei allen Team-Routen
  requireMember(teamId, res);
  const scope = req.query.scope === 'all' ? 'all' : 'core';
  const graph = buildGraph(teamId, { scope, sameName: true, limit: GRAPH_APP_MAX, lang: req.lang });
  // ?node= ist die Auswahl der Seite: Fehlt dieser Knoten, sagt `missing` warum – gelöscht, kein Teil des Graphen oder
  // nur nicht in diesem Ergebnis. Sonst müsste die App bei jedem Rahmen ohne Pfeil „gibt es nicht mehr“ melden.
  const node = typeof req.query.node === 'string' ? req.query.node.slice(0, 200) : '';
  const missing = node && !graph.nodes.some((n) => n.id === node) ? missingNode(teamId, node) : undefined;
  sendJson(req, res, missing ? { ...graph, missing } : graph);
});
