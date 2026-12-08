// Zustand des Claude-Chats im Board: welche Unterhaltung offen ist, ihre Nachrichten und die Antwort, die gerade entsteht.
import { create } from 'zustand';
import type { AiChat, AiEvent, AiStatus, AiTurn } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { live } from '../lib/socket.ts';
import { i18n } from '../i18n/index.ts';
import { useAuth } from '../state/auth.ts';
import { toast } from '../ui.tsx';
import { setAssistant, useBoard } from './store.ts';

interface AssistantState {
  boardId: string | null;
  status: AiStatus | null;
  /** Offene Unterhaltung; null = eine neue, die mit der ersten Nachricht entsteht */
  chatId: string | null;
  turns: AiTurn[];
  /** Antwort, die gerade live hereinkommt */
  live: AiTurn | null;
  loading: boolean;
  /** Eigene Nachricht ist unterwegs zum Server */
  sending: boolean;
  /** Vorbereitete Frage (z. B. „Erklär diesen Baustein“): landet im Eingabefeld, abgeschickt wird von Hand */
  draft: string;
}

const initial: AssistantState = { boardId: null, status: null, chatId: null, turns: [], live: null, loading: false, sending: false, draft: '' };

export const useAssistant = create<AssistantState>(() => initial);
const S = () => useAssistant.getState();
const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

async function loadStatus() {
  const boardId = S().boardId;
  if (!boardId) return;
  try {
    const status = await api.get<AiStatus>(`/boards/${boardId}/ai`);
    if (S().boardId === boardId) useAssistant.setState({ status });
  } catch {
    /* beim nächsten Ereignis erneut */
  }
}

async function loadChat(chatId: string) {
  useAssistant.setState({ chatId, loading: true });
  try {
    const chat = await api.get<AiChat>(`/ai/chats/${chatId}`);
    if (S().chatId === chatId) useAssistant.setState({ turns: chat.turns, live: chat.live, loading: false });
  } catch (err) {
    if (S().chatId !== chatId) return;
    // Unterhaltung wurde inzwischen gelöscht
    useAssistant.setState({ chatId: null, turns: [], live: null, loading: false });
    toast(errText(err, i18n.t('assistant:loadFailed')), 'error');
  }
}

/** Beim Öffnen des Panels: Status holen und die zuletzt benutzte Unterhaltung dieses Bereichs zeigen. */
export async function openAssistant(boardId: string) {
  if (S().boardId !== boardId) useAssistant.setState({ ...initial, boardId });
  await loadStatus();
  const s = S();
  if (s.boardId !== boardId || s.chatId || s.turns.length) return;
  const latest = s.status?.chats[0];
  // Nur automatisch öffnen, was frisch ist – sonst lieber mit einer leeren Unterhaltung anfangen
  if (latest && (latest.running || Date.now() - latest.updatedAt < 12 * 3600_000)) await loadChat(latest.id);
}

/** Öffnet den Chat mit einer vorbereiteten Frage im Eingabefeld. */
export function askAssistant(text: string) {
  useAssistant.setState({ draft: text });
  setAssistant(true);
}

export function selectChat(chatId: string | null) {
  if (chatId) void loadChat(chatId);
  else useAssistant.setState({ chatId: null, turns: [], live: null, loading: false });
}

// Im Notizbuch: die Seite, die gerade offen ist – Claude bekommt sie als Zusammenhang (statt einer Auswahl auf der Fläche)
let openPage: string | null = null;
export function setAssistantPage(pageId: string | null) {
  openPage = pageId;
}

export async function sendMessage(text: string): Promise<boolean> {
  const s = S();
  const me = useAuth.getState().me;
  if (!s.boardId || !me || s.sending || s.live) return false;
  const temp: AiTurn = {
    id: `tmp-${Date.now()}`, role: 'user', userId: me.id, name: me.displayName, color: me.color,
    parts: [{ type: 'text', text }], createdAt: Date.now(),
  };
  useAssistant.setState({ sending: true, turns: [...s.turns, temp] });
  try {
    const res = await api.post<{ chatId: string }>(`/boards/${s.boardId}/ai/messages`, {
      chatId: s.chatId,
      text,
      selection: useBoard.getState().selection.slice(0, 40),
      ...(openPage ? { page: openPage } : {}),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    // Neue Unterhaltung: Die Ereignisse dazu kamen an, bevor wir ihre ID kannten – einmal sauber laden
    if (S().chatId !== res.chatId) await loadChat(res.chatId);
    useAssistant.setState({ sending: false });
    return true;
  } catch (err) {
    useAssistant.setState((st) => ({ sending: false, turns: st.turns.filter((t) => t.id !== temp.id) }));
    toast(errText(err, i18n.t('assistant:sendFailed')), 'error', 6000);
    return false;
  }
}

export async function stopAnswer() {
  const { chatId } = S();
  if (!chatId) return;
  try {
    await api.post(`/ai/chats/${chatId}/stop`);
  } catch {
    /* Antwort war schon fertig */
  }
}

export async function deleteChat(chatId: string) {
  try {
    await api.del(`/ai/chats/${chatId}`);
    if (S().chatId === chatId) selectChat(null);
    await loadStatus();
  } catch (err) {
    toast(errText(err, i18n.t('assistant:deleteFailed')), 'error');
  }
}

live.on((msg: AiEvent | { t: string }) => {
  if (msg.t !== 'ai') return;
  const e = msg as AiEvent;
  const s = S();
  if (!s.boardId) return;
  if (e.ev === 'chats') {
    void loadStatus();
    return;
  }
  if (e.chat !== s.chatId) return;
  switch (e.ev) {
    case 'turn':
      if (s.turns.some((t) => t.id === e.turn.id)) return;
      // Die eigene, vorläufig angezeigte Nachricht durch die gespeicherte ersetzen
      useAssistant.setState({ turns: [...s.turns.filter((t) => !(t.id.startsWith('tmp-') && t.userId === e.turn.userId)), e.turn] });
      break;
    case 'live':
      useAssistant.setState({ live: e.turn });
      break;
    case 'delta': {
      if (!s.live) return;
      const parts = [...s.live.parts];
      const last = parts[parts.length - 1];
      if (last?.type === 'text') parts[parts.length - 1] = { type: 'text', text: last.text + e.text };
      else parts.push({ type: 'text', text: e.text });
      useAssistant.setState({ live: { ...s.live, parts } });
      break;
    }
    case 'end':
      useAssistant.setState({
        live: null,
        turns: e.turn ? [...s.turns.filter((t) => t.id !== e.turn!.id), e.turn] : s.turns,
      });
      break;
  }
});

// Nach einer Verbindungsunterbrechung fehlen womöglich Ereignisse – den offenen Stand neu holen
let wasOffline = false;
live.onStatus((status) => {
  if (status !== 'online') {
    wasOffline = true;
    return;
  }
  if (wasOffline && S().boardId) {
    void loadStatus();
    const { chatId } = S();
    if (chatId) void loadChat(chatId);
  }
  wasOffline = false;
});
