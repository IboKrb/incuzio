// Chat mit Claude neben dem Board: gemeinsam planen, und Claude legt die Ergebnisse direkt aufs Board oder in die Aufgaben.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUp, Check, FileText, KeyRound, LocateFixed, Plus, Sparkles, Square, Trash2, TriangleAlert, X } from 'lucide-react';
import type { AiToolCall, AiTurn } from '../../shared/types.ts';
import { Markdown } from '../lib/markdown.tsx';
import { cx } from '../lib/util.ts';
import { i18n } from '../i18n/index.ts';
import { fmtAgo } from '../i18n/format.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { Avatar, confirmDialog, Spinner, toast } from '../ui.tsx';
import { deleteChat, openAssistant, selectChat, sendMessage, stopAnswer, useAssistant } from './assistant.ts';
import { fitView, setAssistant, useBoard } from './store.ts';
import { usePresence } from '../lib/presence.ts';

/** Vorschläge für die erste Frage – Schlüssel unter assistant:ideas.* */
const IDEAS = ['summarize', 'structure', 'tasksFromNotes', 'nextStep'] as const;
/** Im Notizbuch – Schlüssel unter assistant:notebookIdeas.* */
const NOTEBOOK_IDEAS = ['summarize', 'brainstorm', 'tasks', 'tidy'] as const;

function showItems(ids: string[]) {
  const st = useBoard.getState();
  const alive = ids.filter((id) => st.items[id]);
  if (!alive.length) {
    toast(i18n.t('assistant:itemsGone'), 'info');
    return;
  }
  useBoard.setState({ selection: alive, tool: 'select', editingId: null });
  fitView(alive);
}

function ToolRow({ tool, boardId, notebook }: { tool: AiToolCall; boardId: string; notebook?: boolean }) {
  const { t } = useTranslation('assistant');
  // Im Notizbuch gibt es keine Elemente zum Hinspringen – geänderte Seiten erscheinen von selbst
  const here = !notebook && tool.boardId === boardId && tool.items.length > 0;
  const text = tool.state === 'running' ? t('toolRunning', { label: tool.label }) : tool.summary || tool.label;
  const icon = tool.state === 'running' ? <span className="spinner" aria-hidden />
    : tool.state === 'ok' ? <Check size={13} strokeWidth={2.6} /> : <TriangleAlert size={13} />;
  if (!here) return <div className={cx('ai-tool', tool.state)}>{icon}<span>{text}</span></div>;
  return (
    <button className={cx('ai-tool', tool.state, 'go')} onClick={() => showItems(tool.items)} title={t('showOnBoard')}>
      {icon}<span>{text}</span><LocateFixed size={13} className="ai-tool-go" />
    </button>
  );
}

function Turn({ turn, boardId, pending, notebook }: { turn: AiTurn; boardId: string; pending?: boolean; notebook?: boolean }) {
  const { t } = useTranslation('assistant');
  const mine = turn.role === 'user';
  return (
    // Eigene Klassennamen: „assistant“ allein ist die Klasse des ganzen Chat-Fensters
    <div className={cx('ai-turn', mine ? 'ai-turn-user' : 'ai-turn-claude')}>
      {mine ? <Avatar name={turn.name} color={turn.color ?? '#8b90a0'} size={24} userId={turn.userId} /> : <span className="ai-mark"><Sparkles size={13} /></span>}
      <div className="ai-turn-body">
        <div className="ai-turn-meta">
          <b>{turn.name}</b>
          {!pending && <span className="faint">{fmtAgo(turn.createdAt)}</span>}
        </div>
        {turn.parts.map((p, i) =>
          p.type === 'tool' ? <ToolRow key={p.tool.id} tool={p.tool} boardId={boardId} notebook={notebook} />
            : mine ? <p key={i} className="ai-user-text">{p.text}</p> : <Markdown key={i} text={p.text} />,
        )}
        {pending && !turn.parts.some((p) => p.type === 'tool' && p.tool.state === 'running') && (
          <div className="ai-typing" aria-label={t('typing')}><i /><i /><i /></div>
        )}
        {turn.note && <div className={cx('ai-note', turn.note.kind)}>{turn.note.text}</div>}
      </div>
    </div>
  );
}

/** notebook: Chat neben einem Notizbuch (andere Vorschläge, statt der Auswahl zählt die offene Seite – pageTitle). */
export function AssistantPanel({ teamId, boardId, notebook, pageTitle }: { teamId: string; boardId: string; notebook?: boolean; pageTitle?: string | null }) {
  const open = useBoard((s) => s.assistant);
  useEffect(() => {
    if (open) void openAssistant(boardId);
  }, [open, boardId]);
  // Beim Schließen kurz hinausgleiten (motion.css .leaving), dann aushängen
  const { mounted, leaving } = usePresence(open, 160);
  if (!mounted) return null;
  return <Panel teamId={teamId} boardId={boardId} leaving={leaving} notebook={notebook} pageTitle={pageTitle} />;
}

function Panel({ teamId, boardId, leaving = false, notebook = false, pageTitle = null }: {
  teamId: string; boardId: string; leaving?: boolean; notebook?: boolean; pageTitle?: string | null;
}) {
  const { t } = useTranslation(['assistant', 'common']);
  const me = useAuth((s) => s.me)!;
  const myRole = useTeam((s) => s.team?.myRole ?? 'member');
  const status = useAssistant((s) => s.status);
  const chatId = useAssistant((s) => s.chatId);
  const turns = useAssistant((s) => s.turns);
  const live = useAssistant((s) => s.live);
  const loading = useAssistant((s) => s.loading);
  const sending = useAssistant((s) => s.sending);
  const selected = useBoard((s) => (notebook ? 0 : s.selection.length));
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  // Vorbereitete Frage übernehmen (kommt z. B. vom Knopf „Erklärung entwerfen lassen“)
  const draft = useAssistant((s) => s.draft);
  useEffect(() => {
    if (!draft) return;
    setText(draft);
    useAssistant.setState({ draft: '' });
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [draft]);

  const busy = sending || !!live;
  const chat = status?.chats.find((c) => c.id === chatId);
  const canDelete = !!chat && (chat.createdBy === me.id || myRole !== 'member');

  // Unten bleiben, solange man nicht selbst nach oben gescrollt hat
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  useEffect(() => {
    stick.current = true;
  }, [chatId]);

  useEffect(() => {
    if (status?.enabled) inputRef.current?.focus();
  }, [status?.enabled, chatId]);

  // Eingabefeld wächst mit dem Text
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(150, el.scrollHeight + 2)}px`;
  }, [text]);

  async function submit(value = text) {
    const body = value.trim();
    if (!body || busy) return;
    stick.current = true;
    setText('');
    const ok = await sendMessage(body);
    if (!ok) setText((cur) => cur || body);
  }

  async function remove() {
    if (!chat) return;
    const ok = await confirmDialog({
      title: t('deleteConfirm.title'),
      text: t('deleteConfirm.text'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
    });
    if (ok) void deleteChat(chat.id);
  }

  return (
    <aside className={cx('ai-panel panel', leaving && 'leaving')} aria-label={t('panelAria')} inert={leaving} onPointerDown={(e) => e.stopPropagation()}>
      <header className="ai-head">
        <span className="ai-mark lg"><Sparkles size={15} /></span>
        {status?.enabled && status.chats.length > 0 ? (
          <select className="select sm ai-pick" value={chatId ?? ''} onChange={(e) => selectChat(e.target.value || null)} aria-label={t('pickChat')}>
            <option value="">{t('newChat')}</option>
            {status.chats.map((c) => (
              <option key={c.id} value={c.id}>{c.title || t('untitled')}{c.running ? ` · ${t('running')}` : ''}</option>
            ))}
          </select>
        ) : (
          <b className="ai-title">Claude</b>
        )}
        {chatId && (
          <button className="tool-btn" onClick={() => selectChat(null)} aria-label={t('newChat')} title={t('newChat')}><Plus size={16} /></button>
        )}
        {canDelete && !busy && (
          <button className="tool-btn danger" onClick={remove} aria-label={t('deleteChat')} title={t('deleteChat')}><Trash2 size={15} /></button>
        )}
        <button className="tool-btn" onClick={() => setAssistant(false)} aria-label={t('common:actions.close')}><X size={16} /></button>
      </header>

      <div
        className="ai-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        {!status || loading ? (
          <div className="ai-center"><Spinner /></div>
        ) : !status.enabled ? (
          <div className="ai-center ai-setup">
            <span className="ai-mark xl"><KeyRound size={20} /></span>
            <h3>{t('setup.title')}</h3>
            {status.canConfigure ? (
              <>
                <p>{t('setup.canConfigure')}</p>
                <Link className="btn primary" to={`/t/${teamId}/integrations`}>{t('setup.addKey')}</Link>
              </>
            ) : (
              <p>{t('setup.askAdmin')}</p>
            )}
          </div>
        ) : turns.length === 0 && !live ? (
          <div className="ai-welcome">
            <h3>{t(notebook ? 'notebookWelcome.title' : 'welcome.title')}</h3>
            <p>{t(notebook ? 'notebookWelcome.text' : 'welcome.text')}</p>
            <div className="ai-ideas">
              {notebook
                ? NOTEBOOK_IDEAS.map((id) => {
                  const idea = t(`notebookIdeas.${id}`);
                  return <button key={id} onClick={() => void submit(idea)} disabled={busy}>{idea}</button>;
                })
                : IDEAS.map((id) => {
                  const idea = t(`ideas.${id}`);
                  return <button key={id} onClick={() => void submit(idea)} disabled={busy}>{idea}</button>;
                })}
            </div>
          </div>
        ) : (
          <>
            {turns.map((t) => <Turn key={t.id} turn={t} boardId={boardId} notebook={notebook} />)}
            {live ? <Turn turn={live} boardId={boardId} pending notebook={notebook} />
              : sending && <Turn turn={{ id: 'wait', role: 'assistant', userId: null, name: 'Claude', color: null, parts: [], createdAt: 0 }} boardId={boardId} pending notebook={notebook} />}
          </>
        )}
      </div>

      {status?.enabled && (
        <form
          className="ai-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {selected > 0 && (
            <div className="ai-selection">
              <LocateFixed size={12} />{t('selectionContext', { count: selected })}
            </div>
          )}
          {notebook && pageTitle != null && (
            <div className="ai-selection">
              <FileText size={12} />{t('pageContext', { title: pageTitle })}
            </div>
          )}
          <div className="ai-compose-row">
            <textarea
              ref={inputRef}
              className="textarea"
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={live ? t('answering') : t('inputPlaceholder')}
              maxLength={8000}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
            {live ? (
              <button type="button" className="btn icon" onClick={() => void stopAnswer()} aria-label={t('stop')} title={t('common:actions.cancel')}><Square size={14} fill="currentColor" /></button>
            ) : (
              <button className="btn primary icon" disabled={!text.trim() || busy} aria-label={t('send')}><ArrowUp size={17} /></button>
            )}
          </div>
          <small className="ai-fine">{t('finePrint')}</small>
        </form>
      )}
    </aside>
  );
}
