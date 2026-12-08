import { create } from 'zustand';
import { DEFAULT_PRESET, localizedStructure, presetCopy } from '../../shared/structure.ts';
import { DEFAULT_LANG, matchLang } from '../../shared/i18n-config.ts';
import type { Structure } from '../../shared/structure.ts';
import type { Activity, Board, GithubBranch, GithubStatus, Member, Sprint, Task, Team, TeamEvent, WorkMark } from '../../shared/types.ts';
import { currentLang, i18n } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { live } from '../lib/socket.ts';

interface TeamState {
  teamId: string | null;
  team: Team | null;
  members: Member[];
  boards: Board[];
  tasks: Task[];
  sprints: Sprint[];
  /** Ereignisse auf dem Zeitstrahl (Meilensteine, Termine) */
  events: TeamEvent[];
  /** Struktur des Teams: Element-Arten, Verbindungs-Arten, Status */
  structure: Structure;
  /** Letzte Aktivitäten (neueste zuerst); wird erst geladen, wenn eine Seite sie braucht */
  activity: Activity[];
  activityLoaded: boolean;
  /** „Hier arbeite ich gerade“: gültige Markierungen im Team (abgelaufene fallen von selbst heraus) */
  marks: WorkMark[];
  /** Offene Vorschläge von KIs (Zeichen im Menü) und ein Zähler, der bei jeder KI-Änderung weiterspringt */
  aiProposals: number;
  aiTick: number;
  /** GitHub-Anbindung des Teams (null = noch nicht geladen), Branches und ein Zähler, der bei jeder Meldung von GitHub weiterspringt */
  github: GithubStatus | null;
  branches: GithubBranch[];
  codeTick: number;
  /** Springt weiter, sobald jemand im Team (auch eine KI) einen Bericht erstellt, ändert oder löscht */
  reportsTick: number;
  loaded: boolean;
  /** 'gone' = Team existiert nicht (mehr) oder kein Zugriff */
  error: 'gone' | 'network' | null;

  open: (teamId: string) => Promise<void>;
  close: () => void;
  reload: () => Promise<void>;
  reloadTasks: () => Promise<void>;
  loadActivity: () => Promise<void>;
  loadMarks: () => Promise<void>;
  loadAiCount: () => Promise<void>;
  loadGithub: () => Promise<void>;

  createTask: (body: Partial<Task> & { title: string }) => Promise<Task>;
  updateTask: (id: string, patch: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  createSprint: (body: Partial<Sprint> & { name: string }) => Promise<Sprint>;
  updateSprint: (id: string, patch: Partial<Sprint>) => Promise<void>;
  deleteSprint: (id: string) => Promise<void>;
  createEvent: (body: Partial<TeamEvent> & { title: string; date: string }) => Promise<TeamEvent>;
  updateEvent: (id: string, patch: Partial<TeamEvent>) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
}

// Solange eigene Änderungen unterwegs sind, überschreiben Server-Antworten den lokalen Stand nicht.
let pending = 0;
async function mutate<T>(fn: () => Promise<T>): Promise<T> {
  pending++;
  try {
    return await fn();
  } finally {
    pending--;
    if (pending === 0) void useTeam.getState().reloadTasks();
  }
}

export const useTeam = create<TeamState>((set, get) => ({
  teamId: null,
  team: null,
  members: [],
  boards: [],
  tasks: [],
  sprints: [],
  events: [],
  structure: presetCopy(DEFAULT_PRESET, currentLang()),
  activity: [],
  activityLoaded: false,
  marks: [],
  aiProposals: 0,
  aiTick: 0,
  github: null,
  branches: [],
  codeTick: 0,
  reportsTick: 0,
  loaded: false,
  error: null,

  async open(teamId) {
    if (get().teamId !== teamId) {
      set({ teamId, team: null, members: [], boards: [], tasks: [], sprints: [], events: [], activity: [], activityLoaded: false, marks: [], github: null, branches: [], loaded: false, error: null });
    }
    live.setTeam(teamId);
    await Promise.all([get().reload(), get().reloadTasks(), get().loadMarks(), get().loadAiCount(), get().loadGithub()]);
  },

  close() {
    live.setTeam(null);
    set({ teamId: null, team: null, members: [], boards: [], tasks: [], sprints: [], events: [], activity: [], activityLoaded: false, marks: [], github: null, branches: [], loaded: false, error: null });
  },

  async loadGithub() {
    const teamId = get().teamId;
    if (!teamId) return;
    try {
      const github = await api.get<GithubStatus>(`/teams/${teamId}/github`);
      const branches = github.connected ? (await api.get<{ branches: GithubBranch[] }>(`/teams/${teamId}/github/branches`)).branches : [];
      if (get().teamId === teamId) set({ github, branches });
    } catch {
      /* beim nächsten Ereignis erneut */
    }
  },

  async loadAiCount() {
    const teamId = get().teamId;
    if (!teamId) return;
    try {
      const data = await api.get<{ proposals: number }>(`/teams/${teamId}/ai-review/count`);
      if (get().teamId === teamId) set({ aiProposals: data.proposals });
    } catch {
      /* beim nächsten Ereignis erneut */
    }
  },

  async loadMarks() {
    const teamId = get().teamId;
    if (!teamId) return;
    try {
      const data = await api.get<{ marks: WorkMark[] }>(`/teams/${teamId}/marks`);
      if (get().teamId === teamId) set({ marks: data.marks });
    } catch {
      /* beim nächsten Ereignis erneut */
    }
  },

  async loadActivity() {
    const teamId = get().teamId;
    if (!teamId) return;
    try {
      const data = await api.get<{ activity: Activity[] }>(`/teams/${teamId}/activity?limit=120`);
      if (get().teamId === teamId) set({ activity: data.activity, activityLoaded: true });
    } catch {
      /* beim nächsten Ereignis erneut */
    }
  },

  async reload() {
    const teamId = get().teamId;
    if (!teamId) return;
    try {
      const data = await api.get<{ team: Team; members: Member[]; boards: Board[]; structure?: Structure }>(`/teams/${teamId}`);
      if (get().teamId !== teamId) return;
      set({ team: data.team, members: data.members, boards: data.boards, ...(data.structure ? { structure: data.structure } : {}), loaded: true, error: null });
    } catch (err: any) {
      if (get().teamId !== teamId) return;
      set({ error: err?.status === 404 ? 'gone' : 'network', loaded: true });
    }
  },

  async reloadTasks() {
    const teamId = get().teamId;
    if (!teamId) return;
    try {
      const data = await api.get<{ tasks: Task[]; sprints: Sprint[]; events?: TeamEvent[] }>(`/teams/${teamId}/tasks`);
      if (get().teamId !== teamId || pending > 0) return;
      set({ tasks: data.tasks, sprints: data.sprints, events: data.events ?? [] });
    } catch {
      /* beim nächsten Ereignis erneut */
    }
  },

  createTask(body) {
    return mutate(async () => {
      const { task } = await api.post<{ task: Task }>(`/teams/${get().teamId}/tasks`, body);
      set((s) => ({ tasks: [...s.tasks, { ...task, refs: task.refs ?? [] }] }));
      return task;
    });
  },

  updateTask(id, patch) {
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    return mutate(async () => {
      await api.patch(`/tasks/${id}`, patch);
    });
  },

  deleteTask(id) {
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
    return mutate(async () => {
      await api.del(`/tasks/${id}`);
    });
  },

  createSprint(body) {
    return mutate(async () => {
      const { sprint } = await api.post<{ sprint: Sprint }>(`/teams/${get().teamId}/sprints`, body);
      set((s) => ({ sprints: [...s.sprints, sprint] }));
      return sprint;
    });
  },

  updateSprint(id, patch) {
    set((s) => ({ sprints: s.sprints.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    return mutate(async () => {
      await api.patch(`/sprints/${id}`, patch);
    });
  },

  createEvent(body) {
    return mutate(async () => {
      const { event } = await api.post<{ event: TeamEvent }>(`/teams/${get().teamId}/events`, body);
      set((s) => ({ events: [...s.events, event] }));
      return event;
    });
  },

  updateEvent(id, patch) {
    set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
    return mutate(async () => {
      await api.patch(`/events/${id}`, patch);
    });
  },

  deleteEvent(id) {
    set((s) => ({ events: s.events.filter((e) => e.id !== id) }));
    return mutate(async () => {
      await api.del(`/events/${id}`);
    });
  },

  deleteSprint(id) {
    set((s) => ({
      sprints: s.sprints.filter((x) => x.id !== id),
      tasks: s.tasks.map((t) => (t.sprintId === id ? { ...t, sprintId: null } : t)),
    }));
    return mutate(async () => {
      await api.del(`/sprints/${id}`);
    });
  },
}));

// Live-Ereignisse: Wenn jemand im Team etwas ändert, laden wir die betroffenen Daten neu.
live.on((msg) => {
  const s = useTeam.getState();
  if (msg.t === 'team' && msg.team === s.teamId) {
    if (msg.what === 'tasks') void s.reloadTasks();
    else if (msg.what === 'marks') void s.loadMarks();
    else if (msg.what === 'code') {
      useTeam.setState({ codeTick: s.codeTick + 1 });
      void s.loadGithub();
    } else if (msg.what === 'ai') {
      useTeam.setState({ aiTick: s.aiTick + 1 });
      void s.loadAiCount();
    }
    else if (msg.what === 'activity') {
      if (s.activityLoaded) void s.loadActivity();
    } else if (msg.what === 'reports') useTeam.setState({ reportsTick: s.reportsTick + 1 });
    else void s.reload();
  } else if (msg.t === 'kicked' && msg.team === s.teamId) {
    useTeam.setState({ error: 'gone' });
  }
});
// Nach einer Verbindungsunterbrechung einmal alles auffrischen
let wasOffline = false;
live.onStatus((status) => {
  if (status !== 'online') {
    wasOffline = true;
    return;
  }
  if (wasOffline && useTeam.getState().teamId) {
    void useTeam.getState().reload();
    void useTeam.getState().reloadTasks();
    void useTeam.getState().loadMarks();
    // Berichtsliste und -ansicht laden neu – in der Pause kann einer dazugekommen oder weg sein
    useTeam.setState((s) => ({ reportsTick: s.reportsTick + 1 }));
  }
  wasOffline = false;
});

// Sprache gewechselt: Die Struktur kommt vom Server in der Sprache der Anfrage. Ist sie eine unveränderte Vorlage,
// erscheinen Namen von Element-Arten, Feldern, Verbindungs-Arten und Status jetzt in der neuen Sprache; eigene Namen des
// Teams bleiben, wie sie sind (localizedStructure).
i18n.on('languageChanged', (lng: string) => {
  const { structure } = useTeam.getState();
  const next = localizedStructure(structure, matchLang(lng) ?? DEFAULT_LANG);
  if (next !== structure) useTeam.setState({ structure: next });
});

// Abgelaufene Markierungen verschwinden auch ohne Nachricht vom Server
setInterval(() => {
  const { marks } = useTeam.getState();
  const now = Date.now();
  if (marks.some((m) => m.expiresAt <= now)) useTeam.setState({ marks: marks.filter((m) => m.expiresAt > now) });
}, 30_000);
