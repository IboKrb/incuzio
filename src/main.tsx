import { createRoot } from 'react-dom/client';
// Language first: texts must be ready before anything renders
import { useLang } from './i18n/index.ts';
import '@fontsource-variable/geist';
import '@fontsource-variable/bricolage-grotesque';
import './styles/base.css';
import './styles/app.css';
import './styles/board.css';
import './styles/details.css';
import './styles/tasks.css';
import './styles/stats.css';
import './styles/reports.css';
import './styles/code.css';
import './styles/graph.css';
import './styles/assistant.css';
import './styles/outline.css';
import './styles/notebook.css';
import './styles/motion.css';
import './lib/kanban-flip.ts';
import App from './App.tsx';

/** Renders the app again when the language changes – also parts that only format dates or numbers. */
function Root() {
  useLang();
  return <App />;
}

createRoot(document.getElementById('root')!).render(<Root />);
