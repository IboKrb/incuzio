// Types for t(): keys are checked against the English texts (locales/en/*.json). A wrong or missing key is a
// type error – add the key to locales/en/<ns>.json (and de, tr) first, then use it. Details: docs/I18N.md.
//
// Only the namespaces the app loads are listed here. The server (server/i18n.ts) uses its own instance and
// takes keys as plain strings; scripts/i18n-check.mjs checks the keys it uses.
import 'i18next';
import type common from '../../locales/en/common.json';
import type auth from '../../locales/en/auth.json';
import type teams from '../../locales/en/teams.json';
import type board from '../../locales/en/board.json';
import type items from '../../locales/en/items.json';
import type assistant from '../../locales/en/assistant.json';
import type tasks from '../../locales/en/tasks.json';
import type decisions from '../../locales/en/decisions.json';
import type graph from '../../locales/en/graph.json';
import type code from '../../locales/en/code.json';
import type structure from '../../locales/en/structure.json';
import type models from '../../locales/en/models.json';
import type stats from '../../locales/en/stats.json';
import type activity from '../../locales/en/activity.json';
import type ai from '../../locales/en/ai.json';
import type integrations from '../../locales/en/integrations.json';
import type reports from '../../locales/en/reports.json';
import type notebook from '../../locales/en/notebook.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    returnNull: false;
    resources: {
      common: typeof common;
      auth: typeof auth;
      teams: typeof teams;
      board: typeof board;
      items: typeof items;
      assistant: typeof assistant;
      tasks: typeof tasks;
      decisions: typeof decisions;
      graph: typeof graph;
      code: typeof code;
      structure: typeof structure;
      models: typeof models;
      stats: typeof stats;
      activity: typeof activity;
      ai: typeof ai;
      integrations: typeof integrations;
      reports: typeof reports;
      notebook: typeof notebook;
    };
  }
}
