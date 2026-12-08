// Einstellungen → Allgemein: Name und Aussehen des Teams, worum es geht, Statistik pro Person, Team löschen oder verlassen.
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChartColumn, LogOut, Trash2 } from 'lucide-react';
import { PROJECT_DESCRIPTION_MAX } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { BOARD_ICONS, boardIconLabel, confirmDialog, TeamBadge, toast } from '../ui.tsx';
import { cx, hueLabel, HUES, initials, pastel } from '../lib/util.ts';
import { ImagePick } from './shared.tsx';

const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

// ───────── Name und Aussehen ─────────
function LookCard({ canAdmin }: { canAdmin: boolean }) {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const [name, setName] = useState(team.name);
  const [icon, setIcon] = useState(team.icon);
  const [color, setColor] = useState(team.color);
  // undefined = Bild bleibt, wie es ist; null = entfernen; sonst das neue Bild
  const [picture, setPicture] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setName(team.name); setIcon(team.icon); setColor(team.color); }, [team.name, team.icon, team.color]);

  const shown = picture === undefined ? team.avatar : picture;
  const next = name.trim();
  const dirty = (!!next && next !== team.name) || icon !== team.icon || color !== team.color || picture !== undefined;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!next) return;
    setBusy(true);
    try {
      const patch: Record<string, string> = {};
      if (next !== team.name) patch.name = next;
      if (icon !== team.icon) patch.icon = icon;
      if (color !== team.color) patch.color = color;
      if (Object.keys(patch).length) await api.patch(`/teams/${team.id}`, patch);
      if (picture === null) await api.del(`/teams/${team.id}/avatar`);
      else if (picture !== undefined) await api.put(`/teams/${team.id}/avatar`, { image: picture });
      await useTeam.getState().reload();
      setPicture(undefined);
      toast(t('common:feedback.saved'), 'ok');
    } catch (err) {
      toast(errText(err, t('common:errors.saveFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!canAdmin) {
    return (
      <section className="card mb-card">
        <div className="set-look-head">
          <TeamBadge team={team} size={64} />
          <div>
            <h2>{team.name}</h2>
            <p className="faint">{t('general.look.readOnly')}</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="card mb-card">
      <h2>{t('general.look.title')}</h2>
      <form className="form" onSubmit={save}>
        <div className="set-look-head">
          <TeamBadge team={{ name: next || team.name, icon, color, avatar: shown }} size={64} />
          <div className="set-look-pick">
            <ImagePick has={!!shown} onPick={setPicture} onRemove={() => setPicture(null)} disabled={busy} />
            <small className="faint">{shown ? t('general.look.imageHint') : t('general.look.noImageHint')}</small>
          </div>
        </div>
        <label className="field">
          <span>{t('general.look.name')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
        </label>
        <div className="field">
          <span>{shown ? t('general.look.iconWithImage') : t('general.look.icon')}</span>
          <div className="icon-grid" role="radiogroup" aria-label={t('general.look.icon')}>
            <button type="button" role="radio" aria-checked={!icon} className={cx('icon-pick set-initials', !icon && 'on')} onClick={() => setIcon('')} title={t('general.look.initials')}>
              {initials(next || team.name)}
            </button>
            {Object.entries(BOARD_ICONS).map(([key, Icon]) => (
              <button key={key} type="button" role="radio" aria-checked={icon === key} aria-label={boardIconLabel(key)} title={boardIconLabel(key)} className={cx('icon-pick', icon === key && 'on')} onClick={() => setIcon(key)}>
                <Icon size={18} />
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>{t('common:ui.color')}</span>
          <div className="hue-row" role="radiogroup" aria-label={t('common:ui.color')}>
            <button type="button" role="radio" aria-checked={!color} aria-label={t('general.look.defaultColor')} title={t('general.look.defaultColor')} className={cx('hue-dot', !color && 'on')} style={{ background: 'var(--accent)' }} onClick={() => setColor('')} />
            {HUES.map((h) => (
              <button key={h} type="button" role="radio" aria-checked={color === h} aria-label={hueLabel(h)} className={cx('hue-dot', color === h && 'on')} style={{ background: pastel(h) }} onClick={() => setColor(h)} />
            ))}
          </div>
        </div>
        <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy || !dirty || !next}>{t('common:actions.save')}</button>
      </form>
    </section>
  );
}

// ───────── Projektbeschreibung (steht oben im Briefing für KIs) ─────────
function ProjectCard({ canAdmin }: { canAdmin: boolean }) {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const [text, setText] = useState(team.description);
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(team.description), [team.description]);
  const dirty = text.trim() !== team.description.trim();

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.patch(`/teams/${team.id}`, { description: text.trim() });
      await useTeam.getState().reload();
      toast(t('general.project.saved'), 'ok');
    } catch (err) {
      toast(errText(err, t('common:errors.saveFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card mb-card">
      <h2><BookOpen size={17} />{t('general.project.title')}</h2>
      <p className="muted mb-project-hint">
        {t('general.project.hint')}
      </p>
      {canAdmin ? (
        <form className="form" onSubmit={save}>
          <textarea
            className="textarea" rows={5} value={text} maxLength={PROJECT_DESCRIPTION_MAX} onChange={(e) => setText(e.target.value)}
            placeholder={t('general.project.placeholder')}
            aria-label={t('general.project.label')}
          />
          <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={busy || !dirty}>{t('general.project.save')}</button>
        </form>
      ) : team.description ? (
        <p className="mb-project-text">{team.description}</p>
      ) : (
        <p className="faint">{t('general.project.empty')}</p>
      )}
    </section>
  );
}

// ───────── Statistik pro Person ─────────
function StatsCard() {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const [busy, setBusy] = useState(false);
  async function setPerPerson(on: boolean) {
    setBusy(true);
    try {
      await api.patch(`/teams/${team.id}`, { statsPerPerson: on });
      await useTeam.getState().reload();
      toast(on ? t('general.stats.turnedOn') : t('general.stats.turnedOff'), 'ok');
    } catch (err) {
      toast(errText(err, t('common:errors.changeFailed')), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card mb-card">
      <h2><ChartColumn size={17} />{t('general.stats.title')}</h2>
      <label className="ig-check">
        <input type="checkbox" checked={team.statsPerPerson} disabled={busy} onChange={(e) => setPerPerson(e.target.checked)} />
        <span>
          <b>{t('general.stats.label')}</b>
          <small>{t('general.stats.hint')}</small>
        </span>
      </label>
    </section>
  );
}

// ───────── Team löschen oder verlassen ─────────
function DangerCard({ isOwner }: { isOwner: boolean }) {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const me = useAuth((s) => s.me)!;
  const navigate = useNavigate();

  async function removeTeam() {
    const ok = await confirmDialog({
      title: t('general.danger.deleteTitle', { name: team.name }),
      text: t('general.danger.deleteText'),
      confirmLabel: t('general.danger.deleteConfirm'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/teams/${team.id}`);
      toast(t('general.danger.deleted'), 'ok');
      navigate('/');
    } catch (err) {
      toast(errText(err, t('common:errors.deleteFailed')), 'error');
    }
  }

  async function leave() {
    const ok = await confirmDialog({
      title: t('leave.title', { name: team.name }),
      text: t('leave.text'),
      confirmLabel: t('leave.confirm'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/teams/${team.id}/members/${me.id}`);
      navigate('/');
    } catch (err) {
      toast(errText(err, t('common:errors.didntWork')), 'error');
    }
  }

  return isOwner ? (
    <section className="card mb-card mb-danger">
      <h2>{t('general.danger.title')}</h2>
      <p className="muted">{t('general.danger.intro')}</p>
      <button className="btn danger" style={{ alignSelf: 'flex-start' }} onClick={removeTeam}><Trash2 size={15} />{t('general.danger.deleteConfirm')}</button>
    </section>
  ) : (
    <section className="card mb-card">
      <h2>{t('leave.confirm')}</h2>
      <p className="muted">{t('leave.intro')}</p>
      <button className="btn danger" style={{ alignSelf: 'flex-start' }} onClick={leave}><LogOut size={15} />{t('leave.confirm')}</button>
    </section>
  );
}

export default function TeamSettingsPage() {
  const { t } = useTranslation('teams');
  const myRole = useTeam((s) => s.team!.myRole);
  const canAdmin = myRole !== 'member';
  return (
    <div className="page set-page">
      <div className="page-head">
        <div>
          <h1>{t('settingsTabs.general')}</h1>
          <p className="muted">{t('general.intro')}</p>
        </div>
      </div>
      <div className="set-stack">
        <LookCard canAdmin={canAdmin} />
        <ProjectCard canAdmin={canAdmin} />
        {canAdmin && <StatsCard />}
        <DangerCard isOwner={myRole === 'owner'} />
      </div>
    </div>
  );
}
