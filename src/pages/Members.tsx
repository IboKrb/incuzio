import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Crown, Ellipsis, LogOut, Plus, RefreshCw, Shield, Trash2, UserPlus, X } from 'lucide-react';
import type { Member, TeamRole } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useAuth } from '../state/auth.ts';
import { useTeam } from '../state/team.ts';
import { Avatar, confirmDialog, Menu, MenuItem, toast } from '../ui.tsx';
import { copyText, cx, inviteLink, jobRoleSuggestions, roleLabel } from '../lib/util.ts';

const MAX_JOB_ROLES = 8;
const errText = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

/** Setzt ein Mitglied im lokalen Stand sofort um; der Server-Stand kommt per Live-Ereignis nach. */
function patchMemberLocal(userId: string, patch: Partial<Member>) {
  useTeam.setState((s) => ({ members: s.members.map((m) => (m.userId === userId ? { ...m, ...patch } : m)) }));
}

// ───────── Aufgaben-Rollen (Programmierung, Art, Sound …) ─────────
function RoleEditor({ member, editable }: { member: Member; editable: boolean }) {
  const { t } = useTranslation(['teams', 'common']);
  const teamId = useTeam((s) => s.teamId)!;
  const members = useTeam((s) => s.members);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function save(next: string[]) {
    const before = member.jobRoles;
    patchMemberLocal(member.userId, { jobRoles: next });
    try {
      await api.patch(`/teams/${teamId}/members/${member.userId}`, { jobRoles: next });
    } catch (err) {
      patchMemberLocal(member.userId, { jobRoles: before });
      toast(errText(err, t('roles.saveFailed')), 'error');
    }
  }

  function add(raw: string) {
    const role = raw.trim().slice(0, 30);
    if (!role || member.jobRoles.some((r) => r.toLowerCase() === role.toLowerCase())) return;
    if (member.jobRoles.length >= MAX_JOB_ROLES) {
      toast(t('roles.tooMany', { max: MAX_JOB_ROLES }));
      return;
    }
    void save([...member.jobRoles, role]);
  }

  const taken = new Set(member.jobRoles.map((r) => r.toLowerCase()));
  const seen = new Set<string>();
  const suggestions = [...jobRoleSuggestions(), ...members.flatMap((m) => m.jobRoles)].filter((r) => {
    const key = r.toLowerCase();
    if (taken.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <div className="mb-roles" ref={ref}>
      {member.jobRoles.map((r) => (
        <span key={r} className="chip mb-role">
          {r}
          {editable && (
            <button onClick={() => save(member.jobRoles.filter((x) => x !== r))} aria-label={t('roles.removeRole', { role: r })} title={t('common:actions.remove')}>
              <X size={11} strokeWidth={3} />
            </button>
          )}
        </span>
      ))}
      {member.jobRoles.length === 0 && !editable && <span className="faint">{t('roles.none')}</span>}
      {editable && (
        <button className="chip mb-role-add" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Plus size={12} strokeWidth={2.6} />{t('roles.add')}
        </button>
      )}
      {open && (
        <div className="mb-pop" role="dialog" aria-label={t('roles.popup', { name: member.displayName })}>
          {suggestions.length > 0 && (
            <div className="mb-pop-list">
              {suggestions.map((r) => (
                <button key={r} className="chip" onClick={() => add(r)}>{r}</button>
              ))}
            </div>
          )}
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              add(custom);
              setCustom('');
            }}
          >
            <input className="input sm" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t('roles.customPlaceholder')} aria-label={t('roles.customLabel')} maxLength={30} autoFocus />
            <button className="btn sm" disabled={!custom.trim()}>{t('common:actions.add')}</button>
          </form>
        </div>
      )}
    </div>
  );
}

// ───────── Einladung ─────────
function InviteCard({ canAdmin }: { canAdmin: boolean }) {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const link = inviteLink(team.inviteCode);

  async function copy() {
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast(t('invite.copied'), 'ok');
    } else {
      toast(t('invite.copyFailed'), 'error');
    }
  }

  async function regenerate() {
    const ok = await confirmDialog({
      title: t('invite.regenerateTitle'),
      text: t('invite.regenerateText'),
      confirmLabel: t('invite.regenerate'),
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.post(`/teams/${team.id}/invite`);
      await useTeam.getState().reload();
      toast(t('invite.regenerated'), 'ok');
    } catch (err) {
      toast(errText(err, t('common:errors.didntWork')), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card mb-card">
      <div className="mb-card-head">
        <span className="mb-icon"><UserPlus size={18} /></span>
        <div>
          <h2>{t('invite.title')}</h2>
          <p className="muted">{t('invite.intro')}</p>
        </div>
      </div>
      <div className="mb-invite">
        <input className="input" value={link} readOnly aria-label={t('invite.linkLabel')} onFocus={(e) => e.target.select()} />
        <button className="btn primary" onClick={copy}>
          {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? t('common:actions.copied') : t('common:actions.copy')}
        </button>
      </div>
      {canAdmin && (
        <div className="mb-invite-foot">
          <small className="faint">{t('invite.leakHint')}</small>
          <button className="btn sm ghost" onClick={regenerate} disabled={busy}><RefreshCw size={14} />{t('invite.regenerate')}</button>
        </div>
      )}
    </section>
  );
}

// ───────── Seite ─────────
export default function MembersPage() {
  const { t } = useTranslation(['teams', 'common']);
  const team = useTeam((s) => s.team)!;
  const members = useTeam((s) => s.members);
  const tasks = useTeam((s) => s.tasks);
  const me = useAuth((s) => s.me)!;
  const navigate = useNavigate();
  const myRole = team.myRole;
  const isOwner = myRole === 'owner';
  const canAdmin = myRole !== 'member';

  async function changeRole(m: Member, role: TeamRole) {
    const before = m.role;
    patchMemberLocal(m.userId, { role });
    try {
      await api.patch(`/teams/${team.id}/members/${m.userId}`, { role });
      toast(t('members.roleChanged', { name: m.displayName, role: roleLabel(role) }), 'ok');
    } catch (err) {
      patchMemberLocal(m.userId, { role: before });
      toast(errText(err, t('members.roleChangeFailed')), 'error');
    }
  }

  async function remove(m: Member) {
    const ok = await confirmDialog({
      title: t('members.removeTitle', { name: m.displayName }),
      text: t('members.removeText'),
      confirmLabel: t('common:actions.remove'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/teams/${team.id}/members/${m.userId}`);
      await useTeam.getState().reload();
      toast(t('members.removed', { name: m.displayName }), 'ok');
    } catch (err) {
      toast(errText(err, t('common:errors.removeFailed')), 'error');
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

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('settingsTabs.members')}</h1>
          <p className="muted">{t('members.intro')}</p>
        </div>
      </div>

      <div className="mb-layout">
        <section className="card mb-members">
          <header className="mb-members-head">
            <h2>{t('settingsTabs.members')} <span className="count">{members.length}</span></h2>
            <p className="faint">
              {t('members.explain')}
            </p>
          </header>

          {members.map((m) => {
            const self = m.userId === me.id;
            const open = tasks.filter((task) => task.assigneeId === m.userId && task.status !== 'done').length;
            const canRemove = !self && m.role !== 'owner' && (isOwner || (myRole === 'admin' && m.role === 'member'));
            const canLeave = self && !isOwner;
            return (
              <div key={m.userId} className="mb-row">
                <Avatar name={m.displayName} color={m.color} size={40} src={m.avatar} />
                <div className="mb-who">
                  <b>{m.displayName}{self && <span className="chip">{t('members.you')}</span>}</b>
                  <small>
                    @{m.username} · {t('members.openTasks', { count: open })}
                  </small>
                </div>

                <RoleEditor member={m} editable={self || canAdmin} />

                <div className="mb-perm">
                  {/* Wer Rechte vergibt, sieht neben dem Auswahlfeld dasselbe Schild wie alle anderen */}
                  {isOwner && !self && m.role === 'admin' && (
                    <span className="chip info mb-perm-icon" title={roleLabel('admin')} aria-hidden="true"><Shield size={12} /></span>
                  )}
                  {isOwner && !self && m.role !== 'owner' ? (
                    <select
                      className="select sm"
                      value={m.role}
                      onChange={(e) => changeRole(m, e.target.value as TeamRole)}
                      aria-label={t('members.permissionsOf', { name: m.displayName })}
                    >
                      <option value="admin">{roleLabel('admin')}</option>
                      <option value="member">{roleLabel('member')}</option>
                    </select>
                  ) : (
                    <span className={cx('chip', m.role === 'owner' && 'accent', m.role === 'admin' && 'info')}>
                      {m.role === 'owner' && <Crown size={12} />}
                      {m.role === 'admin' && <Shield size={12} />}
                      {roleLabel(m.role)}
                    </span>
                  )}
                </div>

                <div className="mb-actions">
                  {(canRemove || canLeave) && (
                    <Menu button={<Ellipsis size={17} />} label={t('members.optionsFor', { name: m.displayName })} className="btn icon sm ghost">
                      {canRemove && <MenuItem icon={<Trash2 size={15} />} danger onClick={() => remove(m)}>{t('members.removeFromTeam')}</MenuItem>}
                      {canLeave && <MenuItem icon={<LogOut size={15} />} danger onClick={leave}>{t('leave.confirm')}</MenuItem>}
                    </Menu>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        <aside className="mb-aside">
          <InviteCard canAdmin={canAdmin} />
        </aside>
      </div>
    </div>
  );
}
