// Auswahlleiste: Element-Art (bzw. bei Pfeilen Verbindungs-Art) aus der Team-Struktur setzen.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Shapes, X } from 'lucide-react';
import type { Item, Op } from '../../shared/types.ts';
import { carryProps, findKind, findRelation } from '../../shared/structure.ts';
import { KindIcon } from '../lib/kind-icons.tsx';
import { cx, ink, pastel } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { commit } from './store.ts';

/** Typen, die eine Farbe als Farbton tragen (Notizen, Rahmen, Formen, Text). */
const HUED = new Set<Item['type']>(['note', 'frame', 'shape', 'text', 'entity']);

export function RoleMenu({ items }: { items: Item[] }) {
  const { t } = useTranslation('items');
  const structure = useTeam((s) => s.structure);
  const [open, setOpen] = useState(false);
  const lines = items.filter((i) => i.type === 'line');
  const things = items.filter((i) => i.type !== 'line' && i.type !== 'draw');
  const forLines = things.length === 0 && lines.length > 0;
  if (!things.length && !lines.length) return null;

  const current = forLines
    ? (lines.every((l) => l.data.rel === lines[0].data.rel) ? findRelation(structure, lines[0].data.rel) : undefined)
    : (things.every((t) => t.data.role === things[0].data.role) ? findKind(structure, things[0].data.role) : undefined);

  function setKind(id: string | null) {
    const kind = id ? structure.kinds.find((k) => k.id === id) : undefined;
    const ops: Op[] = things.map((it) => {
      // Felder gehören zur Art: Passendes kommt mit, der Rest landet in der Beschreibung
      const carried = carryProps(findKind(structure, it.data.role), kind, it.data.props, it.data.desc);
      return {
        op: 'patch', id: it.id,
        patch: {
          data: {
            role: kind?.id ?? null,
            props: carried.props,
            ...(carried.desc !== undefined ? { desc: carried.desc } : {}),
            ...(kind && HUED.has(it.type) ? { color: kind.color } : {}),
          },
        },
      };
    });
    commit(ops);
    setOpen(false);
  }

  function setRelation(id: string | null) {
    const rel = id ? structure.relations.find((r) => r.id === id) : undefined;
    const ops: Op[] = lines.map((l) => {
      const old = findRelation(structure, l.data.rel);
      // Trug der Pfeil nur den Namen der alten Art, wandert die Beschriftung mit
      const labelIsKind = !l.data.title || (old && l.data.title === old.name);
      return {
        op: 'patch', id: l.id,
        patch: { data: { rel: rel?.id ?? null, ...(labelIsKind ? { title: rel?.name ?? null } : {}), ...(rel ? { dash: !!rel.dashed } : {}) } },
      };
    });
    commit(ops);
    setOpen(false);
  }

  const label = forLines ? t('roleMenu.connectionType') : t('roleMenu.kind');
  const tip = current
    ? (forLines ? t('roleMenu.currentConnectionType', { name: current.name }) : t('roleMenu.currentKind', { name: current.name }))
    : (forLines ? t('roleMenu.pickConnectionType') : t('roleMenu.pickKind'));
  return (
    <div className="selbar-pop-wrap">
      <button
        className={cx('tool-btn', 'role-btn', current && 'on')} onClick={() => setOpen((o) => !o)}
        aria-label={label} data-tip={tip}
      >
        {current && !forLines && 'icon' in current ? <KindIcon name={current.icon} size={16} /> : <Shapes size={17} />}
        {current && <span className="role-btn-name">{current.name}</span>}
      </button>
      {open && (
        <div className="selbar-pop panel role-pop">
          <div className="role-pop-title">{label}</div>
          {forLines
            ? structure.relations.map((r) => (
              <button key={r.id} className={cx('role-opt', current?.id === r.id && 'on')} onClick={() => setRelation(r.id)} title={r.description}>
                <span className="role-opt-line" style={{ borderTopStyle: r.dashed ? 'dashed' : 'solid' }} /><span>{r.name}</span>
              </button>
            ))
            : structure.kinds.map((k) => (
              <button key={k.id} className={cx('role-opt', current?.id === k.id && 'on')} onClick={() => setKind(k.id)} title={k.description}>
                <span className="role-opt-icon" style={{ background: pastel(k.color), color: ink(k.color) }}><KindIcon name={k.icon} size={13} /></span>
                <span>{k.name}</span>
              </button>
            ))}
          <button className="role-opt muted" onClick={() => (forLines ? setRelation(null) : setKind(null))}>
            <span className="role-opt-icon"><X size={13} /></span><span>{forLines ? t('roleMenu.noConnectionType') : t('roleMenu.noKind')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
