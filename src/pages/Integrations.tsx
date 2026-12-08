import { Fragment, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { Bot, Check, Copy, FolderGit2, KeyRound, Map as MapIcon, Plug, PlugZap, Plus, Send, Sparkles, Terminal, Trash2, TriangleAlert, Unlink, Webhook } from 'lucide-react';
import type { ActivityCategory, AiConnectionInfo, ApiTokenInfo, GithubRepo, Integrations } from '../../shared/types.ts';
import { ACTIVITY_CATEGORIES, AI_MODELS, REPO_ROLES } from '../../shared/types.ts';
import { agentsMd, codexSetup } from '../../shared/agents-md.ts';
import { api, ApiError } from '../lib/api.ts';
import { i18n, langHeaders } from '../i18n/index.ts';
import { fmtAgo, fmtNumber } from '../i18n/format.ts';
import { useTeam } from '../state/team.ts';
import { confirmDialog, Spinner, toast } from '../ui.tsx';
import { copyText, cx } from '../lib/util.ts';

const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

/** Was kopiert wurde – der Text der Meldung steht unter integrations:copied.* */
type CopyWhat = 'key' | 'address' | 'command' | 'config' | 'example' | 'agentsTemplate';
async function copy(text: string, what: CopyWhat) {
  const ok = await copyText(text);
  toast(ok ? i18n.t(`integrations:copied.${what}`) : i18n.t('integrations:copyFailed'), ok ? 'ok' : 'error', 1800);
}

/**
 * Hinweis zu einem Modell: AI_MODELS[].hint ist ein i18n-Schlüssel ('models:<id>.hint'). Solange der Schlüssel
 * (noch) fehlt, steht dort der Text selbst – dann wird er unverändert gezeigt.
 */
function modelHint(hint: string): string {
  return i18n.exists(hint) ? String(i18n.t(hint as never)) : hint;
}

/** Namen als <code>-Liste mit Komma („A, B, C“) – als Komponente <list/> für <Trans>. */
function codeList(names: string[]): ReactElement {
  return <>{names.map((m, i) => <Fragment key={m}>{i ? ', ' : null}<code>{m}</code></Fragment>)}</>;
}

/** PUT gibt es im gemeinsamen api-Helfer (noch) nicht – deshalb hier lokal, mit derselben Fehlerbehandlung. */
async function put<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...langHeaders() },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, i18n.t('common:errors.network'));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || i18n.t('common:errors.generic'));
  return data as T;
}

// ───────── Claude ─────────
function ClaudeCard({ teamId, data, onChange }: { teamId: string; data: Integrations; onChange: (d: Integrations) => void }) {
  const { t } = useTranslation(['integrations', 'common']);
  const c = data.claude;
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'cut' | 'model' | null>(null);
  const url = `/teams/${teamId}/integrations/claude`;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy('save');
    try {
      onChange(await put<Integrations>(url, { apiKey: key.trim() }));
      setKey('');
      toast(t('claude.saved'), 'ok', 6000);
    } catch (err) {
      toast(errText(err, t('claude.saveFailed')), 'error', 7000);
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy('test');
    try {
      await api.post(`${url}/test`);
      toast(t('claude.testOk'), 'ok');
    } catch (err) {
      toast(errText(err, t('claude.testFailed')), 'error', 7000);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: t('claude.removeTitle'),
      text: t('claude.removeText'),
      confirmLabel: t('common:actions.remove'),
      danger: true,
    });
    if (!ok) return;
    setBusy('cut');
    try {
      onChange(await put<Integrations>(url, { apiKey: '' }));
      toast(t('claude.removed'), 'ok');
    } catch (err) {
      toast(errText(err, t('claude.removeFailed')), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function pick(model: string) {
    if (model === c.model) return;
    setBusy('model');
    try {
      onChange(await put<Integrations>(url, { model }));
    } catch (err) {
      toast(errText(err, t('claude.modelFailed')), 'error', 6000);
    } finally {
      setBusy(null);
    }
  }

  const hl = { hl: <b /> };
  return (
    <section className="card ig-card" aria-label={t('claude.title')}>
      <header className="ig-head">
        <span className="ig-icon"><Sparkles size={19} /></span>
        <div className="grow">
          <h2>{t('claude.title')}</h2>
          <p className="muted">{t('claude.intro')}</p>
        </div>
        <span className={cx('chip', c.configured && 'ok')}>{c.configured ? t('claude.configured') : t('claude.notConfigured')}</span>
      </header>

      {c.source === 'team' ? (
        <div className="ig-connected">
          <code className="ig-code" title={t('claude.keyStored')}>sk-ant-{c.keyHint}</code>
          <button className="btn sm" onClick={test} disabled={busy !== null}><PlugZap size={14} />{busy === 'test' ? t('checking') : t('claude.test')}</button>
          <button className="btn sm danger" onClick={remove} disabled={busy !== null}><Unlink size={14} />{t('common:actions.remove')}</button>
        </div>
      ) : c.source === 'server' ? (
        <p className="ig-note"><Trans t={t} i18nKey="claude.serverKey" components={{ code: <code /> }} /></p>
      ) : (
        <ol className="ig-steps">
          <li><Trans t={t} i18nKey="claude.step1" components={{ link: <a href="https://platform.claude.com/" target="_blank" rel="noopener noreferrer" /> }} /></li>
          <li><Trans t={t} i18nKey="claude.step2" components={hl} /></li>
          <li><Trans t={t} i18nKey="claude.step3" components={{ code: <code /> }} /></li>
        </ol>
      )}

      <form className="ig-form" onSubmit={save}>
        <label className="field grow">
          <span>{c.source === 'team' ? t('claude.otherKey') : t('claude.keyLabel')}</span>
          <input
            className="input"
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-ant-…"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button className="btn primary" disabled={busy !== null || !key.trim()}>{busy === 'save' ? t('checking') : c.source === 'team' ? t('replace') : t('claude.checkSave')}</button>
      </form>

      <fieldset className="ig-models" disabled={busy !== null}>
        <legend>{t('claude.modelLegend')}</legend>
        {AI_MODELS.map((m) => (
          <label key={m.id} className="ig-check">
            <input type="radio" name="claude-model" checked={c.model === m.id} onChange={() => pick(m.id)} />
            <span><b>{m.label}</b><small>{modelHint(m.hint)}</small></span>
          </label>
        ))}
      </fieldset>

      <div className="ig-usage">
        <span><Trans t={t} i18nKey="claude.usage" count={c.usage.replies} values={{ n: fmtNumber(c.usage.replies) }} components={hl} /></span>
        <span><Trans t={t} i18nKey="claude.tokensIn" values={{ n: fmtNumber(c.usage.input) }} components={hl} /></span>
        <span><Trans t={t} i18nKey="claude.tokensOut" values={{ n: fmtNumber(c.usage.output) }} components={hl} /></span>
      </div>
      <p className="ig-fine">{t('claude.fine')}</p>
    </section>
  );
}

// ───────── Discord ─────────
function DiscordCard({ teamId, data, onChange }: { teamId: string; data: Integrations; onChange: (d: Integrations) => void }) {
  const { t } = useTranslation(['integrations', 'common']);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'cut' | null>(null);
  const connected = !!data.discordWebhook;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy('save');
    try {
      onChange(await put<Integrations>(`/teams/${teamId}/integrations/discord`, { webhook: url.trim() }));
      setUrl('');
      toast(t('discord.saved'), 'ok');
    } catch (err) {
      toast(errText(err, t('saveFailed')), 'error', 6000);
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy('test');
    try {
      await api.post(`/teams/${teamId}/integrations/discord/test`);
      toast(t('discord.testOk'), 'ok');
    } catch (err) {
      toast(errText(err, t('discord.testFailed')), 'error', 6000);
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    const ok = await confirmDialog({
      title: t('discord.disconnectTitle'),
      text: t('discord.disconnectText'),
      confirmLabel: t('disconnect'),
      danger: true,
    });
    if (!ok) return;
    setBusy('cut');
    try {
      onChange(await put<Integrations>(`/teams/${teamId}/integrations/discord`, { webhook: '' }));
      toast(t('discord.disconnected'), 'ok');
    } catch (err) {
      toast(errText(err, t('disconnectFailed')), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function toggle(category: ActivityCategory) {
    const before = data;
    const events = data.discordEvents.includes(category)
      ? data.discordEvents.filter((c) => c !== category)
      : [...data.discordEvents, category];
    onChange({ ...data, discordEvents: events });
    try {
      onChange(await put<Integrations>(`/teams/${teamId}/integrations/discord`, { events }));
    } catch (err) {
      onChange(before);
      toast(errText(err, t('saveFailed')), 'error');
    }
  }

  const hl = { hl: <b /> };
  return (
    <section className="card ig-card" aria-label={t('discord.title')}>
      <header className="ig-head">
        <span className="ig-icon"><Webhook size={19} /></span>
        <div className="grow">
          <h2>{t('discord.title')}</h2>
          <p className="muted">{t('discord.intro')}</p>
        </div>
        <span className={cx('chip', connected && 'ok')}>{connected ? t('discord.connected') : t('discord.notConnected')}</span>
      </header>

      {connected ? (
        <div className="ig-connected">
          <code className="ig-code" title={t('discord.urlShort')}>{data.discordWebhook}</code>
          <button className="btn sm" onClick={test} disabled={busy !== null}><Send size={14} />{busy === 'test' ? t('discord.sending') : t('discord.test')}</button>
          <button className="btn sm danger" onClick={disconnect} disabled={busy !== null}><Unlink size={14} />{t('disconnect')}</button>
        </div>
      ) : (
        <ol className="ig-steps">
          <li><Trans t={t} i18nKey="discord.step1" components={hl} /></li>
          <li><Trans t={t} i18nKey="discord.step2" components={hl} /></li>
          <li><Trans t={t} i18nKey="discord.step3" components={hl} /></li>
        </ol>
      )}

      <form className="ig-form" onSubmit={save}>
        <label className="field grow">
          <span>{connected ? t('discord.otherUrl') : t('discord.urlLabel')}</span>
          <input
            className="input"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://discord.com/api/webhooks/…"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button className="btn primary" disabled={busy !== null || !url.trim()}>{busy === 'save' ? t('discord.saving') : connected ? t('replace') : t('common:actions.save')}</button>
      </form>

      <fieldset className="ig-events">
        <legend>{t('discord.eventsLegend')}</legend>
        {ACTIVITY_CATEGORIES.map((c) => (
          <label key={c} className="ig-check">
            <input type="checkbox" checked={data.discordEvents.includes(c)} onChange={() => toggle(c)} />
            <span><b>{t(`events.${c}.title`)}</b><small>{t(`events.${c}.hint`)}</small></span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}

// ───────── API-Schlüssel ─────────
function TokensCard({
  teamId, tokens, fresh, onFresh, onTokens,
}: {
  teamId: string;
  tokens: ApiTokenInfo[];
  fresh: string | null;
  onFresh: (token: string | null) => void;
  onTokens: (tokens: ApiTokenInfo[]) => void;
}) {
  const { t } = useTranslation(['integrations', 'common']);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await api.post<{ token: string; info: ApiTokenInfo }>(`/teams/${teamId}/tokens`, { name: name.trim() });
      onTokens([...tokens, res.info]);
      onFresh(res.token);
      setName('');
    } catch (err) {
      toast(errText(err, t('tokens.createFailed')), 'error', 6000);
    } finally {
      setBusy(false);
    }
  }

  async function allowDelete(tk: ApiTokenInfo, canDelete: boolean) {
    try {
      const res = await api.patch<{ info: ApiTokenInfo }>(`/teams/${teamId}/tokens/${tk.id}`, { canDelete });
      onTokens(tokens.map((x) => (x.id === tk.id ? res.info : x)));
      toast(canDelete ? t('tokens.canDeleteOn', { name: tk.name }) : t('tokens.canDeleteOff', { name: tk.name }), 'ok', 5000);
    } catch (err) {
      toast(errText(err, t('changeFailed')), 'error');
    }
  }

  async function remove(tk: ApiTokenInfo) {
    const ok = await confirmDialog({
      title: t('tokens.removeTitle', { name: tk.name }),
      text: t('tokens.removeText'),
      confirmLabel: t('tokens.remove'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/teams/${teamId}/tokens/${tk.id}`);
      onTokens(tokens.filter((x) => x.id !== tk.id));
      toast(t('tokens.removed'), 'ok');
    } catch (err) {
      toast(errText(err, t('tokens.removeFailed')), 'error');
    }
  }

  return (
    <section className="card ig-card" aria-label={t('tokens.title')}>
      <header className="ig-head">
        <span className="ig-icon"><KeyRound size={19} /></span>
        <div className="grow">
          <h2>{t('tokens.title')}</h2>
          <p className="muted">{t('tokens.intro')}</p>
        </div>
      </header>

      {fresh && (
        <div className="ig-fresh" role="status">
          <div className="ig-fresh-head">
            <TriangleAlert size={16} />
            <b>{t('tokens.copyNow')}</b>
          </div>
          <div className="ig-fresh-row">
            <code className="ig-code">{fresh}</code>
            <button className="btn primary sm" onClick={() => copy(fresh, 'key')}><Copy size={14} />{t('common:actions.copy')}</button>
            <button className="btn sm" onClick={() => onFresh(null)}><Check size={14} />{t('tokens.gotIt')}</button>
          </div>
        </div>
      )}

      {tokens.length > 0 ? (
        <ul className="ig-tokens">
          {tokens.map((tk) => (
            <li key={tk.id}>
              <div className="grow ig-token-main">
                <b>{tk.name}</b>
                <small>
                  <code>{tk.prefix}…</code> · {t('tokens.created', { ago: fmtAgo(tk.createdAt) })} · {tk.lastUsedAt ? t('tokens.lastUsed', { ago: fmtAgo(tk.lastUsedAt) }) : t('tokens.neverUsed')}
                </small>
              </div>
              <label className="ig-token-perm" title={t('tokens.permHint')}>
                <input type="checkbox" checked={tk.canDelete} onChange={(e) => allowDelete(tk, e.target.checked)} />
                {t('canDelete')}
              </label>
              <button className="btn icon sm ghost" onClick={() => remove(tk)} aria-label={t('tokens.removeAria', { name: tk.name })} title={t('common:actions.delete')}><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
      ) : (
        !fresh && <p className="ig-none">{t('tokens.none')}</p>
      )}

      <form className="ig-form" onSubmit={create}>
        <label className="field grow">
          <span>{t('tokens.newLabel')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('tokens.newPlaceholder')} maxLength={40} />
        </label>
        <button className="btn" disabled={busy || !name.trim()}><Plus size={15} />{t('tokens.create')}</button>
      </form>
    </section>
  );
}

// ───────── Doku ─────────
/** Die Endpunkte der Auswahl; Titel und Hinweis stehen unter integrations:docs.endpoints.<id> */
type EndpointId =
  | 'overview' | 'boards' | 'items' | 'createItems' | 'map' | 'diagrams' | 'move' | 'connections' | 'tidy'
  | 'tasks' | 'createTask' | 'updateTask' | 'sprints' | 'activity' | 'images' | 'fromUrl';
interface Endpoint { id: EndpointId; method: 'GET' | 'POST' | 'PATCH'; path: string; title: string; hint?: string; curl: string }

function DocsCard({ token }: { token: string | null }) {
  const { t } = useTranslation(['integrations', 'common']);
  const boards = useTeam((s) => s.boards);
  const [boardId, setBoardId] = useState('');
  const base = `${location.origin}/api/v1`;
  const placeholderKey = t('docs.placeholders.key');
  const key = token ?? placeholderKey;
  const board = boardId || boards[0]?.id || t('docs.placeholders.boardId');

  const mcpUrl = `${location.origin}/mcp`;
  const mcpCli = `claude mcp add --transport http incuzio ${mcpUrl} --header "Authorization: Bearer ${key}"`;
  const mcpJson = JSON.stringify({ mcpServers: { incuzio: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);

  const endpoints = useMemo<Endpoint[]>(() => {
    const auth = `-H "Authorization: Bearer ${key}"`;
    const json = '-H "Content-Type: application/json"';
    // Platzhalter in spitzen Klammern (<Rahmen-ID>) – die Klammern kommen hier dazu, der Name aus der Übersetzung
    const tok = (k: 'frameId' | 'text' | 'sprintId' | 'username' | 'label' | 'timestamp') => `<${t(`docs.tokens.${k}`)}>`;
    const itemId = t('docs.placeholders.itemId');
    const otherId = t('docs.placeholders.otherId');
    const yes = t('docs.samples.yes');
    const body = (data: unknown) => JSON.stringify(data);
    const vars = { frameId: tok('frameId'), text: tok('text'), sprintId: tok('sprintId'), username: tok('username'), label: tok('label'), timestamp: tok('timestamp') };
    const ep = (id: EndpointId, method: Endpoint['method'], path: string, curl: string): Endpoint => ({
      id, method, path, curl,
      title: t(`docs.endpoints.${id}.title`),
      hint: id === 'boards' || id === 'sprints' ? undefined : t(`docs.endpoints.${id}.hint`, vars),
    });
    return [
      ep('overview', 'GET', '/', `curl ${auth} ${base}/`),
      ep('boards', 'GET', '/boards', `curl ${auth} ${base}/boards`),
      ep('items', 'GET', '/boards/:boardId/items', `curl ${auth} "${base}/boards/${board}/items?types=note"`),
      ep('createItems', 'POST', '/boards/:boardId/items',
        `curl -X POST ${base}/boards/${board}/items \\\n  ${auth} \\\n  ${json} \\\n  -d '${body({ items: [{ type: 'note', text: t('docs.samples.note'), color: 'orange' }] })}'`),
      ep('map', 'GET', '/boards/:boardId/map', `curl ${auth} ${base}/boards/${board}/map`),
      ep('diagrams', 'POST', '/boards/:boardId/diagrams',
        `curl -X POST ${base}/boards/${board}/diagrams \\\n  ${auth} \\\n  ${json} \\\n  -d '${body({
          title: t('docs.samples.flowTitle'),
          nodes: [
            { id: 'a', text: t('docs.samples.openApp'), shape: 'ellipse' },
            { id: 'b', text: t('docs.samples.signedIn'), shape: 'diamond' },
            { id: 'c', text: t('docs.samples.home') },
          ],
          edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: yes }],
        })}'`),
      ep('move', 'POST', '/boards/:boardId/move',
        `curl -X POST ${base}/boards/${board}/move \\\n  ${auth} \\\n  ${json} \\\n  -d '${body({ moves: [{ id: itemId, rightOf: otherId }] })}'`),
      ep('connections', 'POST', '/boards/:boardId/connections',
        `curl -X POST ${base}/boards/${board}/connections \\\n  ${auth} \\\n  ${json} \\\n  -d '${body({ connections: [{ from: itemId, to: otherId, label: yes }] })}'`),
      ep('tidy', 'POST', '/boards/:boardId/tidy', `curl -X POST ${base}/boards/${board}/tidy \\\n  ${auth} \\\n  ${json} \\\n  -d '{}'`),
      ep('tasks', 'GET', '/tasks', `curl ${auth} "${base}/tasks?status=open"`),
      ep('createTask', 'POST', '/tasks',
        `curl -X POST ${base}/tasks \\\n  ${auth} \\\n  ${json} \\\n  -d '${body({ title: t('docs.samples.task'), status: 'todo', priority: 'high' })}'`),
      ep('updateTask', 'PATCH', '/tasks/:id',
        `curl -X PATCH ${base}/tasks/${t('docs.placeholders.taskId')} \\\n  ${auth} \\\n  ${json} \\\n  -d '{"status":"done"}'`),
      ep('sprints', 'GET', '/sprints', `curl ${auth} ${base}/sprints`),
      ep('activity', 'GET', '/activity', `curl ${auth} "${base}/activity?limit=50"`),
      ep('images', 'POST', '/boards/:boardId/images',
        `curl -X POST ${base}/boards/${board}/images \\\n  ${auth} \\\n  -F "file=@screenshot.png" \\\n  -F "title=${t('docs.samples.imageTitle')}"`),
      ep('fromUrl', 'POST', '/boards/:boardId/files/from-url',
        `curl -X POST ${base}/boards/${board}/files/from-url \\\n  ${auth} \\\n  ${json} \\\n  -d '${body({ url: t('docs.samples.imageUrl'), title: t('docs.samples.imageTitle') })}'`),
    ];
  }, [base, key, board, t]);

  return (
    <section className="card ig-card" aria-label={t('docs.aria')}>
      <header className="ig-head">
        <span className="ig-icon"><Terminal size={19} /></span>
        <div className="grow">
          <h2>{t('docs.title')}</h2>
          <p className="muted">{t('docs.intro')}</p>
        </div>
      </header>

      <dl className="ig-facts">
        <div><dt>{t('docs.baseUrl')}</dt><dd><code className="ig-code">{base}</code><button className="btn icon sm ghost" onClick={() => copy(base, 'address')} aria-label={t('docs.copyBase')}><Copy size={14} /></button></dd></div>
        <div><dt>{t('docs.auth')}</dt><dd><code className="ig-code">Authorization: Bearer {placeholderKey}</code></dd></div>
        <div><dt>{t('docs.limit')}</dt><dd>{t('docs.limitValue')}</dd></div>
        <div>
          <dt>{t('docs.forBots')}</dt>
          <dd>
            <span>
              <Trans
                t={t} i18nKey="docs.forBotsText"
                components={{
                  endpoints: <a href={`${base}/endpoints`} target="_blank" rel="noopener noreferrer" />,
                  openapi: <a href={`${base}/openapi.json`} target="_blank" rel="noopener noreferrer" />,
                }}
              />
            </span>
          </dd>
        </div>
      </dl>
      {token && <p className="ig-note">{t('docs.tokenUsed')}</p>}

      <div className="ig-mcp">
        <h3>{t('docs.mcpTitle')}</h3>
        <p className="muted">
          <Trans t={t} i18nKey="docs.mcpText" values={{ url: mcpUrl }} components={{ code: <code /> }} />
        </p>
        <div className="ig-curl">
          <pre>{mcpCli}</pre>
          <button className="btn icon sm ghost" onClick={() => copy(mcpCli, 'command')} aria-label={t('docs.copyCli')} title={t('common:actions.copy')}><Copy size={14} /></button>
        </div>
        <p className="ig-ep-hint">{t('docs.mcpJsonHint')}</p>
        <div className="ig-curl">
          <pre>{mcpJson}</pre>
          <button className="btn icon sm ghost" onClick={() => copy(mcpJson, 'config')} aria-label={t('docs.copyJson')} title={t('common:actions.copy')}><Copy size={14} /></button>
        </div>
      </div>

      {boards.length > 0 && (
        <label className="field ig-board">
          <span>{t('docs.boardLabel')}</span>
          <select className="select" value={boardId || boards[0].id} onChange={(e) => setBoardId(e.target.value)}>
            {boards.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.id}</option>)}
          </select>
        </label>
      )}

      <ul className="ig-endpoints">
        {endpoints.map((ep) => (
          <li key={ep.method + ep.path}>
            <div className="ig-ep-head">
              <span className={cx('ig-method', ep.method.toLowerCase())}>{ep.method}</span>
              <code>{ep.path}</code>
              <b>{ep.title}</b>
            </div>
            {ep.hint && <p className="ig-ep-hint">{ep.hint}</p>}
            <div className="ig-curl">
              <pre>{ep.curl}</pre>
              <button className="btn icon sm ghost" onClick={() => copy(ep.curl, 'example')} aria-label={t('docs.copyExample', { title: ep.title })} title={t('common:actions.copy')}><Copy size={14} /></button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ───────── Eigene KI verbinden (für alle Mitglieder) ─────────
/** Gehostete Instanz: Dorthin verbindet sich das Plugin, solange INCUZIO_URL nicht gesetzt ist (claude-plugin/plugins/incuzio/.mcp.json) */
const HOSTED_ORIGIN = 'https://app.incuzio.com';

/** Plugin für Claude Code: liegt im Repo IboKrb/incuzio im Ordner claude-plugin/ (Marktplatz-Datei: .claude-plugin/marketplace.json) */
const PLUGIN_SETUP = [
  'claude plugin marketplace add IboKrb/incuzio',
  'claude plugin install incuzio@incuzio --scope project',
];

function AiConnectCard({ teamId, admin }: { teamId: string; admin: boolean }) {
  const { t } = useTranslation(['integrations', 'common']);
  const [list, setList] = useState<AiConnectionInfo[] | null>(null);
  const mcpUrl = `${location.origin}/mcp`;
  const cli = `claude mcp add --transport http incuzio ${mcpUrl}`;
  const codex = codexSetup(mcpUrl);
  // Eigener Server: Das Plugin muss die Adresse kennen, sonst landet es bei der gehosteten Instanz
  const ownServer = location.origin !== HOSTED_ORIGIN;
  const pluginEnv: [shell: string, cmd: string][] = [
    ['bash', `export INCUZIO_URL=${location.origin}`],
    ['PowerShell', `$env:INCUZIO_URL = "${location.origin}"`],
  ];

  useEffect(() => {
    let alive = true;
    api.get<{ connections: AiConnectionInfo[] }>(`/teams/${teamId}/ai-connections`)
      .then((d) => alive && setList(d.connections))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [teamId]);

  async function allowDelete(c: AiConnectionInfo, canDelete: boolean) {
    try {
      const d = await api.patch<{ connections: AiConnectionInfo[] }>(`/teams/${teamId}/ai-connections/${c.id}`, { canDelete });
      setList(d.connections);
      toast(canDelete ? t('aiConnect.canDeleteOn', { name: c.label }) : t('aiConnect.canDeleteOff', { name: c.label }), 'ok', 5000);
    } catch (err) {
      toast(errText(err, t('changeFailed')), 'error');
    }
  }

  async function disconnect(c: AiConnectionInfo) {
    const ok = await confirmDialog({
      title: c.mine ? t('aiConnect.disconnectTitle', { name: c.label }) : t('aiConnect.disconnectTitleOther', { name: c.label, owner: c.owner.name }),
      text: t('aiConnect.disconnectText'),
      confirmLabel: t('disconnect'),
      danger: true,
    });
    if (!ok) return;
    try {
      const d = await api.del<{ connections: AiConnectionInfo[] }>(`/teams/${teamId}/ai-connections/${c.id}`);
      setList(d.connections);
      toast(t('aiConnect.disconnected'), 'ok');
    } catch (err) {
      toast(errText(err, t('disconnectFailed')), 'error');
    }
  }

  const mine = (list ?? []).filter((c) => c.mine);
  const others = (list ?? []).filter((c) => !c.mine);
  const code = { code: <code /> };
  const row = (c: AiConnectionInfo) => (
    <li key={c.id}>
      <div className="grow ig-token-main">
        <b>{c.mine ? c.label : t('aiConnect.ofOwner', { name: c.label, owner: c.owner.name })}</b>
        <small>
          {c.clientName} · {t('aiConnect.connectedAgo', { ago: fmtAgo(c.createdAt) })} · {c.lastUsedAt ? t('aiConnect.lastActive', { ago: fmtAgo(c.lastUsedAt) }) : t('aiConnect.notUsed')}
        </small>
      </div>
      <label className="ig-token-perm" title={t('aiConnect.permHint')}>
        <input type="checkbox" checked={c.canDelete} onChange={(e) => allowDelete(c, e.target.checked)} />
        {t('canDelete')}
      </label>
      <button className="btn icon sm ghost" onClick={() => disconnect(c)} aria-label={t('aiConnect.disconnectAria', { name: c.label })} title={t('disconnect')}><Unlink size={15} /></button>
    </li>
  );

  return (
    <section className="card ig-card" aria-label={t('aiConnect.title')}>
      <header className="ig-head">
        <span className="ig-icon"><Bot size={19} /></span>
        <div className="grow">
          <h2>{t('aiConnect.title')}</h2>
          <p className="muted">{t('aiConnect.intro')}</p>
        </div>
      </header>

      <div className="ig-mcp">
        <h3>{t('aiConnect.pluginTitle')}</h3>
        {ownServer && (
          <>
            <p className="muted">{t('aiConnect.ownServer', { host: HOSTED_ORIGIN.replace('https://', '') })}</p>
            {pluginEnv.map(([shell, cmd]) => (
              <div className="ig-curl" key={cmd}>
                <pre>{cmd}</pre>
                <button className="btn icon sm ghost" onClick={() => copy(cmd, 'command')} aria-label={t('aiConnect.copyShell', { shell })} title={t('common:actions.copy')}><Copy size={14} /></button>
              </div>
            ))}
          </>
        )}
        <p className="muted">
          <Trans t={t} i18nKey={ownServer ? 'aiConnect.pluginStepsThen' : 'aiConnect.pluginSteps'} components={code} />
        </p>
        {PLUGIN_SETUP.map((cmd) => (
          <div className="ig-curl" key={cmd}>
            <pre>{cmd}</pre>
            <button className="btn icon sm ghost" onClick={() => copy(cmd, 'command')} aria-label={t('aiConnect.copyCommand')} title={t('common:actions.copy')}><Copy size={14} /></button>
          </div>
        ))}
        <h3>{t('aiConnect.noPluginTitle')}</h3>
        <p className="muted"><Trans t={t} i18nKey="aiConnect.noPluginText" components={code} /></p>
        <div className="ig-curl">
          <pre>{cli}</pre>
          <button className="btn icon sm ghost" onClick={() => copy(cli, 'command')} aria-label={t('docs.copyCli')} title={t('common:actions.copy')}><Copy size={14} /></button>
        </div>
        <h3>Codex (OpenAI)</h3>
        <p className="muted"><Trans t={t} i18nKey="aiConnect.codexText" components={code} /></p>
        {codex.map((cmd) => (
          <div className="ig-curl" key={cmd}>
            <pre>{cmd}</pre>
            <button className="btn icon sm ghost" onClick={() => copy(cmd, 'command')} aria-label={t('aiConnect.copyCodex')} title={t('common:actions.copy')}><Copy size={14} /></button>
          </div>
        ))}
        <button className="btn sm ig-agents" onClick={() => copy(agentsMd(mcpUrl), 'agentsTemplate')}><Copy size={14} />{t('aiConnect.copyAgents')}</button>
        <h3>{t('aiConnect.othersTitle')}</h3>
        <p className="muted">{t('aiConnect.othersText')}</p>
        <div className="ig-curl">
          <pre>{mcpUrl}</pre>
          <button className="btn icon sm ghost" onClick={() => copy(mcpUrl, 'address')} aria-label={t('aiConnect.copyMcp')} title={t('common:actions.copy')}><Copy size={14} /></button>
        </div>
      </div>

      {list === null ? (
        <Spinner />
      ) : (
        <>
          <h3 className="ig-sub">{t('aiConnect.mine')}</h3>
          {mine.length ? <ul className="ig-tokens">{mine.map(row)}</ul> : <p className="ig-none">{t('aiConnect.none')}</p>}
          {admin && others.length > 0 && (
            <>
              <h3 className="ig-sub"><Trans t={t} i18nKey="aiConnect.others" components={{ note: <span className="faint" /> }} /></h3>
              <ul className="ig-tokens">{others.map(row)}</ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

// ───────── GitHub ─────────
/** Rückmeldung von GitHub (?github=… vom Server) → Schlüssel unter integrations:github.result.* und Art der Meldung */
type GhResult = 'ok' | 'accountAdded' | 'cancelled' | 'requested' | 'noAccess' | 'noRights' | 'expired' | 'githubLogin' | 'notConfigured' | 'error';
const GH_RESULT: Record<string, [result: GhResult, kind: 'ok' | 'error' | 'info']> = {
  ok: ['ok', 'ok'],
  'konto-hinzugefuegt': ['accountAdded', 'ok'],
  abgebrochen: ['cancelled', 'info'],
  angefragt: ['requested', 'info'],
  'kein-zugriff': ['noAccess', 'error'],
  'keine-rechte': ['noRights', 'error'],
  abgelaufen: ['expired', 'error'],
  'github-anmeldung': ['githubLogin', 'error'],
  'nicht-eingerichtet': ['notConfigured', 'error'],
  fehler: ['error', 'error'],
};

/**
 * Ein Repo im Projekt (bei mehreren Repos): Kurzname, Rolle, „Wofür ist es da?“, Haupt-Repo, gehört zum Projekt, KIs dürfen lesen.
 * Admins ändern es – Schalter und Auswahl sofort, Textfelder beim Verlassen. Mitglieder sehen dieselben Angaben nur.
 */
function RepoSettings({ teamId, repo: r, admin, busy, teamAi, onSave }: {
  teamId: string; repo: GithubRepo; admin: boolean; busy: boolean; teamAi: boolean; onSave: (id: number, body: Record<string, unknown>) => Promise<boolean>;
}) {
  const { t } = useTranslation(['integrations', 'common']);
  const [alias, setAlias] = useState(r.alias);
  const [about, setAbout] = useState(r.about ?? '');
  // Neuer Stand vom Server: Felder nachziehen
  useEffect(() => setAlias(r.alias), [r.alias]);
  useEffect(() => setAbout(r.about ?? ''), [r.about]);
  const saveText = async (field: 'alias' | 'about', value: string, old: string, reset: () => void) => {
    if (value.trim() === old) return reset();
    // Lehnt der Server ab (Meldung als Toast), kommt der gespeicherte Wert zurück ins Feld
    if (!(await onSave(r.id, { [field]: value.trim() }))) reset();
  };
  const files = r.files === null ? t('github.readingFiles') : t('github.files', { count: r.files, n: fmtNumber(r.files) });
  return (
    <li className="ig-repo">
      <div className="ig-repo-head">
        <div className="grow ig-token-main">
          <b>
            {!admin && <code className="ig-alias">{r.alias}</code>}
            <a href={r.url} target="_blank" rel="noopener noreferrer">{r.fullName}</a>
            {r.primary && <span className="chip ok" title={t('github.primaryHint')}>{t('github.primary')}</span>}
          </b>
          <small>{r.private ? t('github.private') : t('github.public')} · {t('github.defaultBranch', { branch: r.defaultBranch })} · {files}</small>
        </div>
        <Link className="btn sm ghost" to={`/t/${teamId}/code?repo=${r.id}`}><MapIcon size={14} />{t('github.openMap')}</Link>
      </div>
      {admin ? (
        <>
          <div className="ig-repo-grid">
            <label className="field">
              <span>{t('github.alias')}</span>
              <input
                className="input sm mono" value={alias} maxLength={30} spellCheck={false}
                onChange={(e) => setAlias(e.target.value.toLowerCase())}
                onBlur={() => void saveText('alias', alias, r.alias, () => setAlias(r.alias))}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setAlias(r.alias); e.currentTarget.blur(); } }}
              />
            </label>
            <label className="field">
              <span>{t('github.role')}</span>
              <select className="select sm" value={r.role ?? ''} disabled={busy} onChange={(e) => void onSave(r.id, { role: e.target.value || null })}>
                <option value="">{t('github.noRole')}</option>
                {REPO_ROLES.map((role) => <option key={role} value={role}>{t(`github.roles.${role}`)}</option>)}
              </select>
            </label>
            <label className="field ig-repo-about">
              <span>{t('github.about')}</span>
              <input
                className="input sm" value={about} maxLength={200} placeholder={t('github.aboutPlaceholder')}
                onChange={(e) => setAbout(e.target.value)}
                onBlur={() => void saveText('about', about, r.about ?? '', () => setAbout(r.about ?? ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setAbout(r.about ?? ''); e.currentTarget.blur(); } }}
              />
            </label>
          </div>
          <p className="ig-ep-hint ig-repo-hint">{t('github.aliasHint', { alias: r.alias })}</p>
          <div className="ig-repo-flags">
            <label className="ig-token-perm" title={t('github.primaryHint')}>
              <input type="radio" name={`gh-primary-${teamId}`} checked={r.primary} disabled={busy} onChange={() => void onSave(r.id, { primary: true })} />
              {t('github.primary')}
            </label>
            <label className="ig-token-perm" title={t('github.activeHint')}>
              <input type="checkbox" checked disabled={busy} onChange={() => void onSave(r.id, { active: false })} />
              {t('github.active')}
            </label>
            <label className={cx('ig-token-perm', !teamAi && 'is-off')} title={teamAi ? undefined : t('github.repoAiTeamOff')}>
              <input type="checkbox" checked={r.aiAccess} disabled={busy || !teamAi} onChange={(e) => void onSave(r.id, { aiAccess: e.target.checked })} />
              {t('github.repoAi')}
            </label>
          </div>
        </>
      ) : (
        <>
          <p className="ig-repo-read">
            <span>{r.role ? t(`github.roles.${r.role}`) : t('github.noRole')}</span>
            {r.about && <span>{r.about}</span>}
          </p>
          {/* Mitglieder sehen dieselben Schalter, nur gesperrt – vor allem, ob KIs (ihr Claude Code) dieses Repo lesen dürfen */}
          <div className="ig-repo-flags is-readonly">
            <label className="ig-token-perm" title={t('github.primaryHint')}>
              <input type="radio" checked={r.primary} disabled readOnly />
              {t('github.primary')}
            </label>
            <label className="ig-token-perm" title={t('github.activeHint')}>
              <input type="checkbox" checked={r.active} disabled readOnly />
              {t('github.active')}
            </label>
            <label className={cx('ig-token-perm', !teamAi && 'is-off')} title={teamAi ? undefined : t('github.repoAiTeamOff')}>
              <input type="checkbox" checked={r.aiAccess} disabled readOnly />
              {t('github.repoAi')}
            </label>
          </div>
        </>
      )}
    </li>
  );
}

function GitHubCard({ teamId, admin }: { teamId: string; admin: boolean }) {
  const { t } = useTranslation(['integrations', 'common']);
  const gh = useTeam((s) => s.github);
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();

  // Rücksprung von GitHub: Ergebnis einmal melden, dann aus der Adresse nehmen
  useEffect(() => {
    const result = params.get('github');
    if (!result) return;
    const [key, kind] = GH_RESULT[result] ?? GH_RESULT.fehler;
    toast(i18n.t(`integrations:github.result.${key}`), kind, 7000);
    params.delete('github');
    setParams(params, { replace: true });
    void useTeam.getState().loadGithub();
  }, [params, setParams]);

  async function call(fn: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    try {
      await fn();
      await useTeam.getState().loadGithub();
    } catch (err) {
      toast(errText(err, fallback), 'error', 6000);
    } finally {
      setBusy(false);
    }
  }
  const connect = () => call(async () => {
    const { url } = await api.post<{ url: string }>(`/teams/${teamId}/github/connect`);
    window.location.assign(url);
  }, t('github.connectFailed'));
  /** Ganz trennen: löscht Branches, Änderungsspur und Landkarten aller Repos (server/github.ts disconnect) – darum deutlich warnen. */
  async function disconnect() {
    const ok = await confirmDialog({
      title: t('github.disconnectTitle'),
      warning: t('github.disconnectWarning'),
      text: t('github.disconnectText'),
      // Mehrere Repos: der Weg, der nichts löscht
      hint: (gh?.repos.length ?? 0) > 1 ? t('github.disconnectRepoHint') : undefined,
      confirmLabel: t('github.disconnectConfirm'),
      danger: true,
      focusCancel: true,
    });
    if (ok) await call(() => api.del(`/teams/${teamId}/github`), t('github.disconnectFailed'));
  }
  /** Ein GitHub-Konto entfernen (Repos aus mehreren Konten): Incuzio vergisst dessen Repos, die App bleibt auf GitHub installiert. */
  async function removeAccount(a: { installationId: number; account: string }) {
    const ok = await confirmDialog({
      title: t('github.removeAccountTitle', { account: a.account }),
      text: t('github.removeAccountText'),
      confirmLabel: t('github.removeAccount'),
      danger: true,
    });
    if (ok) await call(() => api.del(`/teams/${teamId}/github/installations/${a.installationId}`), t('github.removeAccountFailed'));
  }
  /** Einstellungen eines Repos ändern (Kurzname, Rolle, Beschreibung, Haupt-Repo, gehört zum Projekt, KIs). true = gespeichert. */
  async function saveRepo(id: number, body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    try {
      await api.patch(`/teams/${teamId}/github/repos/${id}`, body);
      await useTeam.getState().loadGithub();
      return true;
    } catch (err) {
      toast(errText(err, t('github.saveFailed')), 'error', 6000);
      return false;
    } finally {
      setBusy(false);
    }
  }
  // Mehrere Repos (im Projekt oder nur freigegeben): Liste mit Einstellungen je Repo. Ein einziges Repo sieht aus wie bisher.
  const manyRepos = !!gh && (gh.repos.length > 1 || gh.otherRepos.length > 0);
  // Repos aus mehreren GitHub-Konten: eigener Abschnitt mit den Konten. Mit einem Konto steht nur der Knopf zum Hinzufügen da.
  const accounts = gh?.accounts ?? [];
  const manyAccounts = accounts.length > 1;

  return (
    <section className="card ig-card" aria-label="GitHub">
      <header className="ig-head">
        <span className="ig-icon"><FolderGit2 size={19} /></span>
        <div className="grow">
          <h2>GitHub</h2>
          <p className="muted"><Trans t={t} i18nKey="github.intro" components={{ code: <code /> }} /></p>
        </div>
        {gh?.connected && <span className="chip ok">{t('github.connected')}</span>}
      </header>

      {!gh ? <Spinner /> : !gh.configured ? (
        <div className="ig-note">
          <Trans t={t} i18nKey="github.notConfigured" components={{ hl: <b />, code: <code /> }} />
          {admin && gh.missing.length > 0 && <> <Trans t={t} i18nKey="github.missing" components={{ list: codeList(gh.missing) }} /></>}
          {admin && gh.invalid.length > 0 && <> <Trans t={t} i18nKey="github.invalid" components={{ list: codeList(gh.invalid) }} /></>}
        </div>
      ) : !gh.connected ? (
        admin ? (
          <>
            <p className="ig-ep-hint">{t('github.connectHint')}</p>
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={connect} disabled={busy}><FolderGit2 size={15} />{t('github.connect')}</button>
          </>
        ) : <p className="ig-none">{t('github.notConnected')}</p>
      ) : (
        <>
          {manyRepos ? (
            <>
              {!gh.repos.length && gh.otherRepos.length > 0 && <p className="ig-note">{t('github.pickRepos', { max: gh.maxRepos })}</p>}
              <h3 className="ig-sub ig-repos-title">{t('github.reposTitle')} <span className="faint">{t('github.limit', { n: gh.repos.length, max: gh.maxRepos })}</span></h3>
              <ul className="ig-tokens ig-repos">
                {gh.repos.map((r) => (
                  <RepoSettings key={r.id} teamId={teamId} repo={r} admin={admin} busy={busy} teamAi={gh.connected!.aiAccess} onSave={saveRepo} />
                ))}
                {!gh.repos.length && <li><span className="ig-none">{t('github.noRepos')}</span></li>}
              </ul>
              {gh.otherRepos.length > 0 && (
                <details className="ig-others" open={!gh.repos.length}>
                  <summary>{t('github.otherRepos', { count: gh.otherRepos.length })}</summary>
                  <ul className="ig-tokens">
                    {gh.otherRepos.map((r) => (
                      <li key={r.id}>
                        <div className="grow ig-token-main">
                          <b><a href={r.url} target="_blank" rel="noopener noreferrer">{r.fullName}</a></b>
                          <small>{r.private ? t('github.private') : t('github.public')} · {t('github.defaultBranch', { branch: r.defaultBranch })}</small>
                        </div>
                        {admin && (
                          <label className="ig-token-perm" title={t('github.activeHint')}>
                            <input type="checkbox" checked={false} disabled={busy} onChange={() => void saveRepo(r.id, { active: true })} />
                            {t('github.active')}
                          </label>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          ) : (
            <ul className="ig-tokens">
              {gh.repos.map((r) => (
                <li key={r.id}>
                  <div className="grow ig-token-main">
                    <b><a href={r.url} target="_blank" rel="noopener noreferrer">{r.fullName}</a></b>
                    <small>
                      {r.private ? t('github.private') : t('github.public')} · {t('github.defaultBranch', { branch: r.defaultBranch })} · {r.files === null ? t('github.readingFiles') : t('github.files', { count: r.files, n: fmtNumber(r.files) })}
                    </small>
                  </div>
                </li>
              ))}
              {!gh.repos.length && <li><span className="ig-none">{t('github.noRepos')}</span></li>}
            </ul>
          )}
          {manyAccounts && (
            <>
              <h3 className="ig-sub">{t('github.accounts')}</h3>
              <ul className="ig-tokens">
                {accounts.map((a) => (
                  <li key={a.installationId}>
                    <div className="grow ig-token-main">
                      <b>{a.account}</b>
                      <small>{t('github.accountRepos', { count: a.repos })}</small>
                    </div>
                    {admin && (
                      <button className="btn sm ghost danger-text" onClick={() => void removeAccount(a)} disabled={busy}>
                        <Unlink size={14} />{t('github.removeAccount')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {admin && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={connect} disabled={busy}><Plus size={14} />{t('github.addAccount')}</button>}
            </>
          )}
          <p className="ig-ep-hint">
            {manyAccounts
              ? <Trans t={t} i18nKey="github.secretsHint" components={{ code: <code /> }} />
              : <Trans t={t} i18nKey="github.account" values={{ account: gh.connected.account }} components={{ hl: <b />, code: <code /> }} />}
          </p>
          {admin && (
            <>
              <label className="ig-token-perm" style={{ alignSelf: 'flex-start' }} title={t('github.aiAccessHint')}>
                <input type="checkbox" checked={gh.connected.aiAccess} disabled={busy} onChange={(e) => call(() => api.patch(`/teams/${teamId}/github`, { aiAccess: e.target.checked }), t('changeFailed'))} />
                {t('github.aiAccess')}
              </label>
              <label className="ig-token-perm" style={{ alignSelf: 'flex-start' }} title={t('github.autoStatusHint')}>
                <input type="checkbox" checked={gh.connected.autoStatus} disabled={busy} onChange={(e) => call(() => api.patch(`/teams/${teamId}/github`, { autoStatus: e.target.checked }), t('changeFailed'))} />
                {t('github.autoStatus')}
              </label>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <button className="btn sm" onClick={() => call(() => api.post(`/teams/${teamId}/github/refresh`), t('github.refreshFailed'))} disabled={busy}>{t('github.refresh')}</button>
                <a className="btn sm ghost" href={gh.connected.installUrl} target="_blank" rel="noopener noreferrer">{t('github.changeRepos')}</a>
                {!manyAccounts && <button className="btn sm ghost" onClick={connect} disabled={busy}><Plus size={14} />{t('github.addAccount')}</button>}
                <button className="btn sm ghost danger-text" onClick={disconnect} disabled={busy}><Unlink size={14} />{t('disconnect')}</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

// ───────── Seite ─────────
export default function IntegrationsPage() {
  const { t } = useTranslation('integrations');
  const teamId = useTeam((s) => s.teamId)!;
  const myRole = useTeam((s) => s.team?.myRole ?? 'member');
  const allowed = myRole !== 'member';
  const [data, setData] = useState<Integrations | null>(null);
  const [failed, setFailed] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    setData(null);
    setFailed('');
    api.get<Integrations>(`/teams/${teamId}/integrations`)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setFailed(errText(err, i18n.t('integrations:loadFailed'))));
    return () => {
      alive = false;
    };
  }, [teamId, allowed]);

  return (
    <div className="page ig-page">
      <div className="page-head">
        <div>
          <h1>{t('page.title')}</h1>
          <p className="muted">{t('page.intro')}</p>
        </div>
      </div>

      {!allowed ? (
        <div className="ig-layout">
          <div className="ig-col">
            <AiConnectCard teamId={teamId} admin={false} />
            <GitHubCard teamId={teamId} admin={false} />
          </div>
          <div className="ig-col">
            <div className="empty">
              <Plug size={26} />
              <h3>{t('page.restTitle')}</h3>
              <p>{t('page.restText')}</p>
            </div>
          </div>
        </div>
      ) : failed ? (
        <div className="empty"><h3>{t('errorTitle')}</h3><p>{failed}</p></div>
      ) : !data ? (
        <div className="splash" style={{ height: 200 }}><Spinner /></div>
      ) : (
        <div className="ig-layout">
          <div className="ig-col">
            <AiConnectCard teamId={teamId} admin />
            <GitHubCard teamId={teamId} admin />
            <ClaudeCard teamId={teamId} data={data} onChange={setData} />
            <DiscordCard teamId={teamId} data={data} onChange={setData} />
            <TokensCard
              teamId={teamId}
              tokens={data.tokens}
              fresh={fresh}
              onFresh={setFresh}
              onTokens={(tokens) => setData((d) => (d ? { ...d, tokens } : d))}
            />
          </div>
          <div className="ig-col">
            <DocsCard token={fresh} />
          </div>
        </div>
      )}
    </div>
  );
}
