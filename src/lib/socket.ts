// Eine dauerhafte WebSocket-Verbindung für Live-Updates (Team-Ereignisse + Board-Zusammenarbeit).
import { currentLang } from '../i18n/index.ts';

export type LiveStatus = 'offline' | 'connecting' | 'online';
type Listener = (msg: any) => void;

class Live {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<(s: LiveStatus) => void>();
  private team: string | null = null;
  private board: string | null = null;
  private wanted = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  status: LiveStatus = 'offline';

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.connect();
  }

  stop() {
    this.wanted = false;
    clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
    this.setStatus('offline');
  }

  private setStatus(s: LiveStatus) {
    if (this.status === s) return;
    this.status = s;
    for (const fn of this.statusListeners) fn(s);
  }

  private connect() {
    if (!this.wanted || this.ws) return;
    this.setStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    // ?lang=: language for texts the server might send over this connection (taken when connecting)
    const ws = new WebSocket(`${proto}//${location.host}/ws?lang=${encodeURIComponent(currentLang())}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setStatus('online');
      if (this.team) this.raw({ t: 'sub', team: this.team });
      if (this.board) this.raw({ t: 'join', board: this.board });
    };
    ws.onmessage = (e) => {
      let msg: any;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      for (const fn of this.listeners) fn(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setStatus(this.wanted ? 'connecting' : 'offline');
      if (this.wanted) {
        const delay = Math.min(8000, 500 * 2 ** this.retry++);
        this.timer = setTimeout(() => this.connect(), delay);
      }
    };
    ws.onerror = () => ws.close();
  }

  private raw(msg: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  /** Sendet eine Nachricht; false, wenn gerade keine Verbindung besteht. */
  send(msg: unknown): boolean {
    return this.raw(msg);
  }

  setTeam(teamId: string | null) {
    if (this.team === teamId) return;
    if (this.team) this.raw({ t: 'unsub', team: this.team });
    this.team = teamId;
    if (teamId) this.raw({ t: 'sub', team: teamId });
  }

  setBoard(boardId: string | null) {
    if (this.board === boardId) return;
    this.board = boardId;
    this.raw(boardId ? { t: 'join', board: boardId } : { t: 'leave' });
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: (s: LiveStatus) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }
}

export const live = new Live();
