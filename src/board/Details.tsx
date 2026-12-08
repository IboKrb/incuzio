// Detail-Leiste eines Board-Elements: Titel, Beschreibung, Link, verknüpfte Aufgaben und der Thread dazu.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { BadgeCheck, ExternalLink, Expand, History, MessageSquare, Network, Plus, Send, Shapes, Sparkles, SquareCheck, Trash2, Unlink, X } from 'lucide-react';
import { carryProps, findKind, findRelation, reviewDaysOf, reviewOverdue } from '../../shared/structure.ts';
import type { StructField } from '../../shared/structure.ts';
import type { CodeRefInfo, Item, ItemThread, TaskStatus } from '../../shared/types.ts';
import { TASK_STATUSES } from '../../shared/types.ts';
import { api, fileUrl } from '../lib/api.ts';
import { optionKey } from '../lib/option-label.ts';
import { usePresence } from '../lib/presence.ts';
import { pinToken } from '../lib/repos.ts';
import { live } from '../lib/socket.ts';
import { cx, looksLikeUrl, safeUrl } from '../lib/util.ts';
import { i18n } from '../i18n/index.ts';
import { compareText, fmtAgo, fmtDate } from '../i18n/format.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { Avatar, toast } from '../ui.tsx';
import { flushNow, patchData, pushHistory, useBoard } from './store.ts';
import { WorkBox } from './marks.tsx';
import { CodeBox } from './code.tsx';

const STATUS_CHIP: Record<TaskStatus, string> = { backlog: '', todo: 'info', doing: 'accent', review: 'info', done: 'ok' };
const bold = { b: <b /> };

/** Ein Textfeld, das direkt ins Element schreibt (live für alle) und beim Verlassen einen Rückgängig-Schritt anlegt. */
function Field({ item, name, label, placeholder, multiline }: {
  item: Item; name: string; label: string; placeholder?: string; multiline?: boolean;
}) {
  const value: string = typeof item.data[name] === 'string' ? item.data[name] : '';
  const before = useRef(value);
  const common = {
    value,
    placeholder,
    onFocus: () => {
      before.current = value;
    },
    onChange: (e: { target: { value: string } }) => patchData(item.id, { [name]: e.target.value }, false),
    onBlur: () => {
      const current = useBoard.getState().items[item.id]?.data[name] ?? '';
      if (current === before.current) return;
      pushHistory({
        undo: [{ op: 'patch', id: item.id, patch: { data: { [name]: before.current } } }],
        redo: [{ op: 'patch', id: item.id, patch: { data: { [name]: current } } }],
      });
    },
  };
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? <textarea className="textarea" rows={3} {...common} /> : <input className="input" {...common} />}
    </label>
  );
}

/** Ist der Inhalt von einer KI geschrieben oder geändert und seitdem nicht geprüft? */
export const unverifiedAi = (item: Item) =>
  typeof item.data.aiEdit === 'number' && item.data.aiEdit > (typeof item.data.verified?.at === 'number' ? item.data.verified.at : 0);

/**
 * Herkunft und Prüfvermerk: wer das Element angelegt und zuletzt inhaltlich geändert hat, ob ein Mensch es geprüft hat.
 * KI-Inhalte gelten als ungeprüft, bis jemand sie prüft – so weiß jeder (und jede KI), worauf Verlass ist.
 */
function OriginBox({ item, origin }: { item: Item; origin?: ItemThread['origin'] }) {
  const { t } = useTranslation('items');
  const me = useAuth((s) => s.me)!;
  const structure = useTeam((s) => s.structure);
  const v = item.data.verified && typeof item.data.verified.at === 'number' ? item.data.verified : null;
  const ai = unverifiedAi(item);
  const changedSince = !!v && !!origin?.changedAt && origin.changedAt > v.at + 1000;
  // Lange nicht geprüft: Die Frist stellt das Team unter Einstellungen → Struktur ein
  const old = !!v && !ai && !changedSince && reviewOverdue(v.at, structure);
  const via = item.data.via === 'claude' ? 'claude' : item.data.via === 'api' ? 'api' : null;
  const createdKey = origin?.createdBy
    ? (via === 'claude' ? 'origin.createdByWithClaude' : via === 'api' ? 'origin.createdByWithAi' : 'origin.createdBy')
    : via === 'claude' ? 'origin.createdByClaude' : via === 'api' ? 'origin.createdByApi' : null;
  const verify = () => patchData(item.id, { verified: { by: me.id, name: me.displayName || me.username, at: Date.now() } });
  return (
    <div className={cx('origin-box', ai && 'ai', old && 'old', v && !ai && !changedSince && !old && 'ok')}>
      <div className="origin-lines">
        {createdKey && <span><Trans t={t} i18nKey={createdKey} values={{ name: origin?.createdBy ?? '' }} components={bold} /></span>}
        {origin?.changedBy && origin.changedAt && (
          <span><Trans t={t} i18nKey="origin.changedBy" values={{ name: origin.changedBy, ago: fmtAgo(origin.changedAt) }} components={bold} /></span>
        )}
        {v ? (
          <span className="origin-state">
            <BadgeCheck size={13} /><Trans t={t} i18nKey="origin.verifiedBy" values={{ name: String(v.name ?? ''), date: fmtDate(v.at) }} components={bold} />
            {(changedSince || ai) && <em> {t('origin.changedSince')}</em>}
          </span>
        ) : ai ? (
          <span className="origin-state"><Sparkles size={13} />{t('origin.aiUnverified')}</span>
        ) : null}
        {old && (
          <span className="origin-old">
            <History size={13} />{t('origin.old', { count: reviewDaysOf(structure) })}
          </span>
        )}
      </div>
      <div className="origin-actions">
        {(!v || changedSince || ai || old) && (
          <button type="button" className="btn small" onClick={verify} title={t('origin.verifyHint')}>
            <BadgeCheck size={14} />{v ? t('origin.reverify') : t('origin.markVerified')}
          </button>
        )}
        {v && !changedSince && !ai && !old && (
          <button type="button" className="btn ghost small" onClick={() => patchData(item.id, { verified: null })}>{t('origin.unverify')}</button>
        )}
      </div>
    </div>
  );
}

/** Ein Feld der Element-Art (Team-Struktur). Texte schreiben live, der Rückgängig-Schritt entsteht beim Verlassen. */
function PropField({ item, field }: { item: Item; field: StructField }) {
  const { t } = useTranslation(['items', 'structure']);
  const members = useTeam((s) => s.members);
  const multiRepo = useTeam((s) => (s.github?.repos.length ?? 0) > 1);
  const props: Record<string, string> = item.data.props && typeof item.data.props === 'object' ? item.data.props : {};
  const value = typeof props[field.id] === 'string' ? props[field.id] : '';
  const before = useRef(props);
  const write = (v: string, history: boolean) => {
    const cur = useBoard.getState().items[item.id]?.data.props;
    const next = { ...(cur && typeof cur === 'object' ? cur : {}) } as Record<string, string>;
    if (v.trim()) next[field.id] = v;
    else delete next[field.id];
    patchData(item.id, { props: Object.keys(next).length ? next : null }, history);
  };
  const live = {
    onFocus: () => { before.current = props; },
    onBlur: () => {
      const cur = useBoard.getState().items[item.id]?.data.props ?? null;
      if (JSON.stringify(cur) === JSON.stringify(before.current)) return;
      pushHistory({
        undo: [{ op: 'patch', id: item.id, patch: { data: { props: before.current } } }],
        redo: [{ op: 'patch', id: item.id, patch: { data: { props: cur } } }],
      });
    },
  };
  const missing = field.required && !value.trim();
  const label = <span>{field.name}{field.required && <em className={cx('prop-req', missing && 'missing')}> {missing ? t('prop.requiredMissing') : '*'}</em>}</span>;
  if (field.type === 'select' || field.type === 'person') {
    const options = field.type === 'select' ? field.options ?? [] : members.map((m) => m.displayName);
    // Auswahl-Werte der Vorlagen ('entschieden' …) in der Sprache der Oberfläche; gespeichert bleibt der Rohwert (value)
    const show = (o: string) => {
      const key = optionKey(field, o);
      return key ? t(key) : o;
    };
    return (
      <label className="field">
        {label}
        <select className="select" value={value} onChange={(e) => write(e.target.value, true)}>
          <option value="">–</option>
          {options.map((o) => <option key={o} value={o}>{show(o)}</option>)}
          {value && !options.includes(value) && <option value={value}>{show(value)}</option>}
        </select>
      </label>
    );
  }
  if (field.type === 'date') {
    return <label className="field">{label}<input className="input" type="date" value={value} onChange={(e) => write(e.target.value, true)} /></label>;
  }
  if (field.type === 'longtext') {
    return <label className="field">{label}<textarea className="textarea" rows={3} value={value} onChange={(e) => write(e.target.value, false)} {...live} /></label>;
  }
  const url = field.type === 'link' ? looksLikeUrl(value) : null;
  return (
    <div className="details-linkrow">
      <label className="field">
        {label}
        <input
          className={cx('input', field.type === 'code' && 'mono')} value={value} onChange={(e) => write(e.target.value, false)} {...live}
          placeholder={field.type === 'code' ? t(multiRepo ? 'prop.codePlaceholderRepos' : 'prop.codePlaceholder') : field.type === 'link' ? 'https://…' : ''}
        />
      </label>
      {url && <a className="btn icon" href={url} target="_blank" rel="noopener noreferrer" aria-label={t('link.open')} title={t('link.open')}><ExternalLink size={16} /></a>}
    </div>
  );
}

/** Art, Status und Felder aus der Team-Struktur – bei Pfeilen die Verbindungs-Art. */
function StructureSection({ item }: { item: Item }) {
  const { t } = useTranslation('items');
  const structure = useTeam((s) => s.structure);
  if (item.type === 'draw') return null;
  if (item.type === 'line') {
    const rel = findRelation(structure, item.data.rel);
    return (
      <section className="details-section">
        <h4><Shapes size={14} />{t('kind.connectionType')}</h4>
        <select
          className="select" value={rel?.id ?? ''}
          onChange={(e) => {
            const next = structure.relations.find((r) => r.id === e.target.value);
            const labelIsKind = !item.data.title || (rel && item.data.title === rel.name);
            patchData(item.id, { rel: next?.id ?? null, ...(labelIsKind ? { title: next?.name ?? null } : {}), ...(next ? { dash: !!next.dashed } : {}) });
          }}
        >
          <option value="">{t('kind.none')}</option>
          {structure.relations.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        {rel?.description && <p className="details-hint">{rel.description}</p>}
      </section>
    );
  }
  const kind = findKind(structure, item.data.role);
  return (
    <section className="details-section">
      <h4><Shapes size={14} />{t('kind.kindAndFields')}</h4>
      <div className="form-row">
        <label className="field">
          <span>{t('kind.kind')}</span>
          <select
            className="select" value={kind?.id ?? ''}
            onChange={(e) => {
              const next = structure.kinds.find((k) => k.id === e.target.value);
              // Passende Felder kommen mit, der Rest landet in der Beschreibung – nichts geht verloren
              const carried = carryProps(kind, next, item.data.props, item.data.desc);
              const hued = ['note', 'frame', 'shape', 'text', 'entity'].includes(item.type);
              patchData(item.id, { role: next?.id ?? null, props: carried.props, ...(carried.desc !== undefined ? { desc: carried.desc } : {}), ...(next && hued ? { color: next.color } : {}) });
            }}
          >
            <option value="">{t('kind.noKind')}</option>
            {structure.kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('kind.status')}</span>
          <select className="select" value={item.data.state ?? ''} onChange={(e) => patchData(item.id, { state: e.target.value || null })}>
            <option value="">–</option>
            {structure.statuses.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
          </select>
        </label>
      </div>
      {kind?.description && <p className="details-hint">{kind.description}</p>}
      {kind?.fields.map((f) => <PropField key={f.id} item={item} field={f} />)}
    </section>
  );
}

function suggestedTitle(item: Item): string {
  const raw = [item.data.title, item.data.name, item.data.text].find((v) => typeof v === 'string' && v.trim());
  return raw ? String(raw).trim().split('\n')[0].slice(0, 200) : '';
}

/** Wie viele Detail-Leisten gerade eingehängt sind. Beim Wechsel zum nächsten Element hängt die alte noch, wenn die neue rendert. */
let openPanels = 0;

export function DetailsPanel({ boardId }: { boardId: string }) {
  const item = useBoard((s) => (s.panel ? s.items[s.panel] : undefined));
  // Beim Schließen gleitet die Leiste kurz hinaus (motion.css .details.leaving) und zeigt so lange den letzten Stand
  const last = useRef<Item | undefined>(item);
  if (item) last.current = item;
  const { mounted, leaving } = usePresence(!!item, 160);
  const shown = item ?? last.current;
  if (!mounted || !shown) return null;
  return <Panel key={shown.id} item={shown} boardId={boardId} leaving={leaving} />;
}

function Panel({ item, boardId, leaving = false }: { item: Item; boardId: string; leaving?: boolean }) {
  const { t } = useTranslation(['items', 'common']);
  // Wechsel zwischen Elementen: Hängt beim ersten Rendern noch die Leiste des vorigen Elements, gleitet die neue nicht
  // erneut herein, nur ihr Inhalt blendet über (motion.css .details.swap). Einmal je Einhängen festgelegt – ein späteres
  // Entfernen der Klasse startete das Hereingleiten neu. Beim Ausgang gilt nur .leaving.
  const [swap] = useState(() => openPanels > 0);
  useEffect(() => {
    openPanels++;
    return () => {
      openPanels--;
    };
  }, []);
  const me = useAuth((s) => s.me)!;
  const myRole = useTeam((s) => s.team?.myRole ?? 'member');
  const tasks = useTeam((s) => s.tasks);
  const teamId = useTeam((s) => s.teamId);
  const [thread, setThread] = useState<ItemThread | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [newTask, setNewTask] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const base = `/boards/${boardId}/items/${item.id}`;

  const load = useCallback(async () => {
    try {
      setThread(await api.get<ItemThread>(`${base}/thread`));
    } catch {
      setThread((cur) => cur ?? { comments: [], tasks: [] });
    }
  }, [base]);

  useEffect(() => {
    void load();
    // Andere schreiben mit: Thread neu laden, sobald sich an diesem Element etwas tut
    return live.on((msg) => {
      if (msg.t === 'thread' && msg.item === item.id) void load();
    });
  }, [load, item.id]);

  // Code-Verweise hängen an Feldern, Prüfvermerk und dem Stand auf GitHub: nach Änderungen kurz warten (Speichern), dann neu laden
  const codeTick = useTeam((s) => s.codeTick);
  const codeKey = `${JSON.stringify(item.data.props ?? null)}|${item.data.verified?.at ?? 0}|${item.data.role ?? ''}|${codeTick}`;
  const firstCode = useRef(true);
  useEffect(() => {
    if (firstCode.current) {
      firstCode.current = false;
      return;
    }
    const timer = setTimeout(() => void load(), 900);
    return () => clearTimeout(timer);
  }, [codeKey, load]);

  const count = thread?.comments.length ?? 0;
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [count]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      flushNow();
      await api.post(`${base}/comments`, { text: body });
      setText('');
      await load();
    } catch (err: any) {
      toast(err?.message || i18n.t('items:details.commentFailed'), 'error');
    } finally {
      setSending(false);
    }
  }

  async function removeComment(id: string) {
    try {
      await api.del(`/comments/${id}`);
      await load();
    } catch (err: any) {
      toast(err?.message || i18n.t('items:details.deleteFailed'), 'error');
    }
  }

  async function link(taskId: string) {
    try {
      flushNow();
      await api.post(`${base}/tasks`, { taskId });
      await load();
    } catch (err: any) {
      toast(err?.message || i18n.t('items:details.linkFailed'), 'error');
    }
  }

  async function unlink(taskId: string) {
    try {
      await api.del(`${base}/tasks/${taskId}`);
      await load();
    } catch (err: any) {
      toast(err?.message || i18n.t('items:details.unlinkFailed'), 'error');
    }
  }

  async function createTask(e: FormEvent) {
    e.preventDefault();
    const title = (newTask ?? '').trim();
    if (!title) return;
    try {
      const task = await useTeam.getState().createTask({ title, boardId, status: 'todo', description: String(item.data.desc ?? '') });
      await link(task.id);
      setNewTask(null);
      toast(i18n.t('items:details.taskCreated'), 'ok');
    } catch (err: any) {
      toast(err?.message || i18n.t('items:details.taskCreateFailed'), 'error');
    }
  }

  /**
   * Mehrdeutiger Code-Verweis (den Pfad gibt es in mehreren Repos): das Repo festlegen – im Code-Feld wird aus „src/a.ts“
   * „api:src/a.ts“, bei einer Code-Karte wird ihr Repo gesetzt. Eine normale Änderung mit Rückgängig.
   */
  function pinRepo(ref: CodeRefInfo, alias: string) {
    const data = useBoard.getState().items[item.id]?.data;
    const repos = useTeam.getState().github?.repos ?? [];
    const target = repos.find((r) => r.alias === alias);
    let done = false;
    if (data && typeof ref.field === 'string') {
      const props: Record<string, string> = data.props && typeof data.props === 'object' ? data.props : {};
      const value = typeof props[ref.field] === 'string' ? props[ref.field] : '';
      const next = pinToken(value, ref.raw ?? ref.path, alias);
      if (next !== value) { patchData(item.id, { props: { ...props, [ref.field]: next } }); done = true; }
    } else if (data && ref.field === null && target && data.code && typeof data.code === 'object') {
      // Die Adresse der Karte zieht mit ins andere Repo (…/blob/<Hauptzweig>/pfad), sonst führte der Titel weiter ins alte
      const from = repos.find((r) => r.fullName === ref.repo);
      const m = from && typeof data.url === 'string' && data.url.startsWith(`${from.url}/`) ? /^(blob|tree)\/([^/]+)\/(.+)$/.exec(data.url.slice(from.url.length + 1)) : null;
      const url = m ? `${target.url}/${m[1]}/${m[2] === from!.defaultBranch ? target.defaultBranch : m[2]}/${m[3]}` : null;
      patchData(item.id, { code: { ...data.code, repo: target.fullName }, ...(url && { url }) });
      done = true;
    }
    if (!done) { toast(i18n.t('items:code.pinFailed'), 'error'); return; }
    toast(i18n.t('items:code.pinned', { alias }), 'ok');
    flushNow();
    setTimeout(() => void load(), 900);
  }

  const linked = new Set(thread?.tasks.map((task) => task.id));
  const choices = tasks
    .filter((task) => !linked.has(task.id))
    .sort((a, b) => TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status) || compareText(a.title, b.title));
  const statusName = (s: TaskStatus) => t(`taskStatus.${s}`);
  const imageSrc = item.type === 'image' ? (item.data.fileId ? fileUrl(item.data.fileId) : safeUrl(item.data.src)) : null;
  const ownUrl = item.type === 'link' || item.type === 'embed' ? safeUrl(item.data.url) : null;
  const extra = typeof item.data.link === 'string' ? looksLikeUrl(item.data.link) : null;

  return (
    <aside className={cx('details panel', swap && !leaving && 'swap', leaving && 'leaving')} aria-label={t('details.aria')} inert={leaving}>
      <header className="details-head">
        <span className="chip">{t(`type.${item.type}`)}</span>
        <b>{suggestedTitle(item) || t('details.untitled')}</b>
        {/* Wie hängt das Element mit dem Rest zusammen – Pfeile und Zeichnungen sind selbst keine Knoten */}
        {item.type !== 'line' && item.type !== 'draw' && teamId && (
          <Link
            className="tool-btn" to={`/t/${teamId}/graph?node=${encodeURIComponent(`${boardId}:${item.id}`)}`} onClick={() => flushNow()}
            title={t('details.showInGraph')} aria-label={t('details.showInGraph')}
          >
            <Network size={16} />
          </Link>
        )}
        <button className="tool-btn" onClick={() => useBoard.setState({ panel: null })} aria-label={t('common:actions.close')}>
          <X size={16} />
        </button>
      </header>

      <div className="details-body">
        <OriginBox item={item} origin={thread?.origin} />
        {item.type !== 'line' && <WorkBox boardId={boardId} itemId={item.id} />}
        <CodeBox code={thread?.code} itemId={item.id} onPin={pinRepo} />
        {imageSrc && (
          <button className="details-image" onClick={() => useBoard.setState({ lightbox: item.id })} title={t('details.viewLarge')}>
            <img src={imageSrc} alt={item.data.name ?? ''} referrerPolicy="no-referrer" />
            <span><Expand size={14} /></span>
          </button>
        )}

        <Field
          item={item} name="title" label={item.type === 'line' ? t('details.caption') : t('details.title')}
          placeholder={item.type === 'image' ? t('details.titlePlaceholderImage') : item.type === 'line' ? t('details.titlePlaceholderLine') : t('details.title')}
        />
        <Field item={item} name="desc" label={t('details.description')} placeholder={t('details.descriptionPlaceholder')} multiline />
        {ownUrl ? (
          <a className="details-link" href={ownUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /><span>{ownUrl}</span>
          </a>
        ) : (
          <div className="details-linkrow">
            <Field item={item} name="link" label={t('details.link')} placeholder="https://…" />
            {extra && (
              <a className="btn icon" href={extra} target="_blank" rel="noopener noreferrer" aria-label={t('link.open')} title={t('link.open')}>
                <ExternalLink size={16} />
              </a>
            )}
          </div>
        )}

        <StructureSection item={item} />

        <section className="details-section">
          <h4><SquareCheck size={14} />{t('details.linkedTasks')}</h4>
          {thread && thread.tasks.length > 0 && (
            <ul className="details-tasks">
              {thread.tasks.map((task) => (
                <li key={task.id}>
                  <span className={cx('chip', STATUS_CHIP[task.status])}>{statusName(task.status)}</span>
                  <span className={cx('details-task-title', task.status === 'done' && 'done')}>{task.title}</span>
                  <button className="tool-btn sm" onClick={() => unlink(task.id)} aria-label={t('details.unlinkTask')} title={t('details.unlinkTask')}>
                    <Unlink size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {newTask !== null ? (
            <form className="details-newtask" onSubmit={createTask}>
              <input className="input sm" value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder={t('details.taskTitlePlaceholder')} autoFocus maxLength={200} />
              <button className="btn primary sm" disabled={!newTask.trim()}>{t('common:actions.create')}</button>
              <button type="button" className="btn ghost sm" onClick={() => setNewTask(null)}>{t('common:actions.cancel')}</button>
            </form>
          ) : (
            <div className="details-addtask">
              <select className="select sm" value="" onChange={(e) => e.target.value && link(e.target.value)} aria-label={t('details.linkExisting')}>
                <option value="">{t('details.linkTaskOption')}</option>
                {choices.map((task) => (
                  <option key={task.id} value={task.id}>{statusName(task.status)} · {task.title}</option>
                ))}
              </select>
              <button className="btn sm" onClick={() => setNewTask(suggestedTitle(item))}><Plus size={14} />{t('details.newTask')}</button>
            </div>
          )}
        </section>

        <section className="details-section grow-section">
          <h4><MessageSquare size={14} />{t('details.thread')}{count > 0 && <i className="count">{count}</i>}</h4>
          <div className="thread" ref={listRef}>
            {thread === null ? (
              <p className="faint">{t('common:actions.loading')}</p>
            ) : thread.comments.length === 0 ? (
              <p className="faint">{t('details.noComments')}</p>
            ) : (
              thread.comments.map((c) => (
                <div key={c.id} className="comment">
                  <Avatar name={c.name} color={c.color} size={24} userId={c.userId} />
                  <div className="comment-body">
                    <div className="comment-meta">
                      <b>{c.name}</b>
                      <span className="faint">{fmtAgo(c.createdAt)}</span>
                      {(c.userId === me.id || myRole !== 'member') && (
                        <button className="comment-del" onClick={() => removeComment(c.id)} aria-label={t('details.deleteComment')} title={t('common:actions.delete')}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                    <p>{c.text}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <form className="details-compose" onSubmit={send}>
        <textarea
          className="textarea"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('details.commentPlaceholder')}
          maxLength={2000}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button className="btn primary icon" disabled={!text.trim() || sending} aria-label={t('details.send')}><Send size={16} /></button>
      </form>
    </aside>
  );
}
