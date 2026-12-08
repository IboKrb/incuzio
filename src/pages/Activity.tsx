import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bot, ChevronRight, LayoutGrid, MessageSquare, Rocket, Shapes, SquareKanban, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Activity, ActivityCategory } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { i18n } from '../i18n/index.ts';
import { fmtDate, fmtTime } from '../i18n/format.ts';
import { useTeam } from '../state/team.ts';
import { Avatar, Spinner, toast } from '../ui.tsx';
import { cx } from '../lib/util.ts';
import { activityText } from '../lib/activity-text.ts';

// Nur Symbole auf Modul-Ebene – die Namen kommen beim Anzeigen aus activity:category.*
const CATEGORY_ICON: Record<ActivityCategory, LucideIcon> = {
  tasks: SquareKanban,
  sprints: Rocket,
  comments: MessageSquare,
  boards: LayoutGrid,
  items: Shapes,
  members: Users,
};
const FILTERS: ActivityCategory[] = ['tasks', 'sprints', 'comments', 'boards', 'items', 'members'];
const PAGE = 60;

const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
function dayLabel(ts: number): string {
  const now = new Date();
  if (dayKey(ts) === dayKey(now.getTime())) return i18n.t('activity:day.today');
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(ts) === dayKey(yesterday.getTime())) return i18n.t('activity:day.yesterday');
  const d = new Date(ts);
  return fmtDate(d, {
    weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

/** Nur Pfade innerhalb der App zulassen. */
const appPath = (a: Activity): string | null => {
  const p = a.meta?.path;
  return typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? p : null;
};

function Row({ a }: { a: Activity }) {
  const { t } = useTranslation('activity');
  const category = CATEGORY_ICON[a.category] ? a.category : 'items';
  const Icon = CATEGORY_ICON[category];
  const label = t(`category.${category}`);
  const path = appPath(a);
  const body = (
    <>
      {a.userId ? (
        <Avatar name={a.actor} color={a.color ?? 'var(--line-strong)'} size={30} userId={a.userId} />
      ) : (
        <span className="ac-bot" title={t('viaApi')}><Bot size={16} /></span>
      )}
      <p className="ac-text"><b>{a.actor}</b> {activityText(a)}</p>
      <span className="ac-cat" title={label}><Icon size={14} /></span>
      <time className="ac-time num" dateTime={new Date(a.createdAt).toISOString()}>{fmtTime(a.createdAt)}</time>
      {path && <ChevronRight size={15} className="ac-go" />}
    </>
  );
  return (
    <li>
      {path ? <Link className="ac-row ac-link" to={path}>{body}</Link> : <div className="ac-row">{body}</div>}
    </li>
  );
}

export default function ActivityPage() {
  const { t } = useTranslation(['activity', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const latest = useTeam((s) => s.activity);
  const loaded = useTeam((s) => s.activityLoaded);
  const [older, setOlder] = useState<Activity[]>([]);
  const [exhausted, setExhausted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<ActivityCategory | 'all'>('all');

  useEffect(() => {
    void useTeam.getState().loadActivity();
  }, [teamId]);

  // Neueste Einträge kommen live aus dem Speicher, ältere werden hier seitenweise angehängt
  const all = useMemo(() => {
    const seen = new Set(latest.map((a) => a.id));
    return [...latest, ...older.filter((a) => !seen.has(a.id))].sort((a, b) => b.id - a.id);
  }, [latest, older]);

  const shown = useMemo(() => (filter === 'all' ? all : all.filter((a) => a.category === filter)), [all, filter]);

  // Nach Tagen gruppiert; die Überschrift („Heute“, Datum) entsteht erst beim Zeichnen – so folgt sie der Sprache
  const groups = useMemo(() => {
    const out: { key: string; ts: number; rows: Activity[] }[] = [];
    for (const a of shown) {
      const key = dayKey(a.createdAt);
      const last = out[out.length - 1];
      if (last && last.key === key) last.rows.push(a);
      else out.push({ key, ts: a.createdAt, rows: [a] });
    }
    return out;
  }, [shown]);

  const mayHaveMore = !exhausted && all.length >= PAGE;

  async function loadMore() {
    if (!all.length) return;
    setBusy(true);
    try {
      const before = all[all.length - 1].id;
      const data = await api.get<{ activity: Activity[] }>(`/teams/${teamId}/activity?before=${before}&limit=${PAGE}`);
      setOlder((o) => [...o, ...data.activity]);
      if (data.activity.length < PAGE) setExhausted(true);
    } catch (err) {
      toast((err as { message?: string })?.message || t('loadFailed'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="ac-filters" role="group" aria-label={t('filter.label')}>
        <button className={cx('chip', filter === 'all' && 'accent')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t('filter.all')}</button>
        {FILTERS.map((c) => {
          const Icon = CATEGORY_ICON[c];
          return (
            <button key={c} className={cx('chip', filter === c && 'accent')} aria-pressed={filter === c} onClick={() => setFilter(c)}>
              <Icon size={13} />{t(`category.${c}`)}
            </button>
          );
        })}
      </div>

      {!loaded ? (
        <div className="splash" style={{ height: 200 }}><Spinner /></div>
      ) : all.length === 0 ? (
        <div className="empty">
          <h3>{t('empty.title')}</h3>
          <p>{t('empty.text')}</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="empty">
          <h3>{t('emptyFiltered.title', { category: filter !== 'all' ? t(`category.${filter}`) : '' })}</h3>
          <p>{mayHaveMore ? t('emptyFiltered.textMore') : t('emptyFiltered.text')}</p>
          <div className="row">
            <button className="btn" onClick={() => setFilter('all')}>{t('emptyFiltered.showAll')}</button>
            {mayHaveMore && <button className="btn" onClick={loadMore} disabled={busy}>{busy ? t('common:actions.loading') : t('loadOlderShort')}</button>}
          </div>
        </div>
      ) : (
        <>
          {groups.map((g) => {
            const label = dayLabel(g.ts);
            return (
              <section key={g.key} className="ac-day" aria-label={label}>
                <h2 className="ac-day-head">{label}</h2>
                <ul className="ac-list card">
                  {g.rows.map((a) => <Row key={a.id} a={a} />)}
                </ul>
              </section>
            );
          })}
          {mayHaveMore && (
            <div className="ac-more">
              <button className="btn" onClick={loadMore} disabled={busy}>{busy ? t('common:actions.loading') : t('loadOlder')}</button>
            </div>
          )}
        </>
      )}
    </>
  );
}
