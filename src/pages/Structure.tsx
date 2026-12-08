// Einstellungen → Struktur: der gemeinsame Wortschatz für Menschen und KIs.
// Besitzer und Admins wählen eine Vorlage und passen Element-Arten, Felder, Verbindungs-Arten und Status an; alle anderen
// sehen die Struktur. Wird eine benutzte Art entfernt, fragt die Seite, was aus den betroffenen Elementen werden soll.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { BadgeCheck, ChevronDown, Plus, Shapes, Trash2, Undo2 } from 'lucide-react';
import {
  FIELD_TYPES, HUES, KIND_ICONS, KIND_SHAPES, LIMITS, PRESET_IDS, presetCopy,
  localizedStructure, REVIEW_DAYS_CHOICES, REVIEW_DAYS_DEFAULT, reviewDaysOf, slugId,
} from '../../shared/structure.ts';
import type { FieldType, Hue, KindIcon as KindIconName, KindShape, PresetId, StructField, StructKind, Structure } from '../../shared/structure.ts';
import { optionKey } from '../lib/option-label.ts';
import { currentLang, useLang } from '../i18n/index.ts';
import { api, ApiError } from '../lib/api.ts';
import { KindIcon, kindIconLabel } from '../lib/kind-icons.tsx';
import { cx, hueLabel, ink, pastel } from '../lib/util.ts';
import { useTeam } from '../state/team.ts';
import { confirmDialog, Modal, Spinner, toast } from '../ui.tsx';

// Vorlagen (Namen, Beschreibungen) und die Namen der Vorlagen-Arten in allen Sprachen kommen aus derselben Übersetzung
// wie die Oberfläche (Namensraum „structure“) – angemeldet in src/i18n/index.ts (setStructureTexts).

interface Usage { kinds: Record<string, number>; relations: Record<string, number>; statuses: Record<string, number> }
interface Loaded { structure: Structure; version: number; custom: boolean; usage: Usage }
type Missing = Usage;

function HuePick({ value, onChange, disabled }: { value: Hue; onChange: (h: Hue) => void; disabled?: boolean }) {
  const { t } = useTranslation('structure');
  return (
    <div className="st-hues" role="radiogroup" aria-label={t('kindCard.color')}>
      {HUES.map((h) => (
        <button
          key={h} type="button" role="radio" aria-checked={value === h} aria-label={hueLabel(h)} title={hueLabel(h)} disabled={disabled}
          className={cx('st-hue', value === h && 'on')} style={{ background: pastel(h), borderColor: ink(h) }}
          onClick={() => onChange(h)}
        />
      ))}
    </div>
  );
}

function KindCard({ kind, used, edit, onChange, onRemove }: {
  kind: StructKind; used: number; edit: boolean; onChange: (k: StructKind) => void; onRemove: () => void;
}) {
  // Als Liste, damit auch Schlüssel mit Namensraum (structure:options.…, aus optionKey) gelten
  const { t } = useTranslation(['structure']);
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<StructKind>) => onChange({ ...kind, ...patch });
  const setField = (i: number, patch: Partial<StructKind['fields'][number]>) =>
    set({ fields: kind.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  // Die Werte bleiben, wie sie gespeichert sind (bearbeitbar); der Hinweis zeigt, wie sie in der Oberfläche erscheinen
  const shownAs = (f: StructField): string | undefined => {
    const list = f.options ?? [];
    const shown = list.map((o) => {
      const key = optionKey(f, o);
      return key ? t(key) : o;
    });
    return shown.some((s, i) => s !== list[i]) ? t('kindCard.optionsShown', { list: shown.join(', ') }) : undefined;
  };
  return (
    <div className={cx('st-kind card', open && 'open')}>
      <div className="st-kind-head">
        <span className="st-kind-icon" style={{ background: pastel(kind.color), color: ink(kind.color) }}><KindIcon name={kind.icon} size={17} /></span>
        {edit ? (
          <input className="input st-kind-name" value={kind.name} maxLength={LIMITS.name} onChange={(e) => set({ name: e.target.value })} aria-label={t('kindCard.nameAria')} />
        ) : <b className="st-kind-name">{kind.name}</b>}
        <span className="st-kind-sub muted">{kind.fields.length ? kind.fields.map((f) => f.name).join(' · ') : t('kindCard.noFields')}</span>
        <span className={cx('chip', used > 0 && 'info')}>{used ? t('kindCard.used', { n: used }) : t('kindCard.unused')}</span>
        <button type="button" className="tool-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? t('kindCard.collapse') : t('kindCard.expand')}>
          <ChevronDown size={16} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>
      {open && (
        <div className="st-kind-body">
          <label className="field">
            <span>{t('kindCard.description')}</span>
            <input className="input" value={kind.description} maxLength={LIMITS.description} disabled={!edit} onChange={(e) => set({ description: e.target.value })} />
          </label>
          <div className="form-row">
            <label className="field">
              <span>{t('kindCard.icon')}</span>
              <select className="select" value={kind.icon} disabled={!edit} onChange={(e) => set({ icon: e.target.value as KindIconName })}>
                {KIND_ICONS.map((i) => <option key={i} value={i}>{kindIconLabel(i)}</option>)}
              </select>
            </label>
            <label className="field">
              <span>{t('kindCard.shape')}</span>
              <select className="select" value={kind.shape} disabled={!edit} onChange={(e) => set({ shape: e.target.value as KindShape })}>
                {KIND_SHAPES.map((sh) => <option key={sh} value={sh}>{t(`shapes.${sh}`)}</option>)}
              </select>
            </label>
          </div>
          <div className="field"><span>{t('kindCard.color')}</span><HuePick value={kind.color} onChange={(color) => set({ color })} disabled={!edit} /></div>

          <div className="st-fields">
            <div className="st-fields-head"><b>{t('kindCard.fields')}</b><span className="muted">{t('kindCard.fieldsHint')}</span></div>
            {kind.fields.map((f, i) => (
              <div key={f.id} className="st-field">
                <input className="input" value={f.name} maxLength={LIMITS.name} disabled={!edit} onChange={(e) => setField(i, { name: e.target.value })} aria-label={t('kindCard.fieldName')} />
                <select
                  className="select" value={f.type} disabled={!edit} aria-label={t('kindCard.fieldType')}
                  onChange={(e) => setField(i, { type: e.target.value as FieldType, ...(e.target.value === 'select' && !f.options?.length ? { options: [t('kindCard.defaultYes'), t('kindCard.defaultNo')] } : {}) })}
                >
                  {FIELD_TYPES.map((ft) => <option key={ft} value={ft}>{t(`fieldTypes.${ft}`)}</option>)}
                </select>
                {f.type === 'select' ? (
                  <input
                    className="input" value={(f.options ?? []).join(', ')} disabled={!edit} placeholder={t('kindCard.optionsPlaceholder')}
                    title={shownAs(f)}
                    onChange={(e) => setField(i, { options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })} aria-label={t('kindCard.options')}
                  />
                ) : <span />}
                <label className="st-req" title={t('kindCard.requiredTitle')}>
                  <input type="checkbox" checked={!!f.required} disabled={!edit} onChange={(e) => setField(i, { required: e.target.checked })} /> {t('kindCard.required')}
                </label>
                {edit && (
                  <button type="button" className="tool-btn" onClick={() => set({ fields: kind.fields.filter((_, j) => j !== i) })} aria-label={t('kindCard.removeField')}><Trash2 size={15} /></button>
                )}
              </div>
            ))}
            {edit && kind.fields.length < LIMITS.fields && (
              <button
                type="button" className="btn ghost small"
                // 'Feld' ist nur der Ausgangspunkt für die ID (feld, feld-2 …) und wird nicht angezeigt
                onClick={() => set({ fields: [...kind.fields, { id: slugId('Feld', kind.fields.map((f) => f.id)), name: t('kindCard.newField'), type: 'text' }] })}
              ><Plus size={14} />{t('kindCard.addField')}</button>
            )}
          </div>
          {edit && (
            <div className="st-kind-foot">
              <button type="button" className="btn ghost small danger-text" onClick={onRemove}><Trash2 size={14} />{t('kindCard.remove')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Fragt, was aus Elementen werden soll, deren Art, Verbindungs-Art oder Status entfernt wird. */
function MappingDialog({ missing, before, next, onCancel, onDone }: {
  missing: Missing; before: Structure; next: Structure; onCancel: () => void;
  onDone: (mapping: { kinds: Record<string, string | null>; relations: Record<string, string | null>; statuses: Record<string, string | null> }) => void;
}) {
  const { t } = useTranslation(['structure', 'common']);
  const [kinds, setKinds] = useState<Record<string, string>>({});
  const [relations, setRelations] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const nameOf = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? id;
  const row = (key: string, label: string, n: number, value: string, options: { id: string; name: string }[], none: string, onChange: (v: string) => void) => (
    <div className="st-map-row" key={key}>
      <span><Trans t={t} i18nKey="mapping.row" values={{ label, n }} components={{ b: <b />, muted: <span className="muted" /> }} /></span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );
  const finish = () => {
    const pack = (keys: string[], v: Record<string, string>) => Object.fromEntries(keys.map((k) => [k, v[k] || null]));
    onDone({ kinds: pack(Object.keys(missing.kinds), kinds), relations: pack(Object.keys(missing.relations), relations), statuses: pack(Object.keys(missing.statuses), statuses) });
  };
  return (
    <Modal
      title={t('mapping.title')} onClose={onCancel} width={520}
      footer={<><button className="btn ghost" onClick={onCancel}>{t('common:actions.cancel')}</button><button className="btn primary" onClick={finish}>{t('mapping.confirm')}</button></>}
    >
      <p className="muted" style={{ marginTop: 0 }}>{t('mapping.intro')}</p>
      <div className="st-map">
        {Object.entries(missing.kinds).map(([id, n]) => row(`k:${id}`, nameOf(before.kinds, id), n, kinds[id] ?? '', next.kinds, t('mapping.noKind'), (v) => setKinds((m) => ({ ...m, [id]: v }))))}
        {Object.entries(missing.relations).map(([id, n]) => row(`r:${id}`, t('mapping.relation', { name: nameOf(before.relations, id) }), n, relations[id] ?? '', next.relations, t('mapping.noRelation'), (v) => setRelations((m) => ({ ...m, [id]: v }))))}
        {Object.entries(missing.statuses).map(([id, n]) => row(`s:${id}`, t('mapping.status', { name: nameOf(before.statuses, id) }), n, statuses[id] ?? '', next.statuses, t('mapping.noStatus'), (v) => setStatuses((m) => ({ ...m, [id]: v }))))}
      </div>
    </Modal>
  );
}

export default function StructurePage() {
  const { t } = useTranslation(['structure', 'common']);
  const team = useTeam((s) => s.team)!;
  const edit = team.myRole !== 'member';
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Structure | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<Missing | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  async function load() {
    try {
      const data = await api.get<Loaded>(`/teams/${team.id}/structure`);
      setLoaded(data);
      setDraft(JSON.parse(JSON.stringify(data.structure)));
    } catch (err) {
      setFailed((err as Error).message);
    }
  }
  useEffect(() => { void load(); }, [team.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => !!loaded && !!draft && JSON.stringify(loaded.structure) !== JSON.stringify(draft), [loaded, draft]);

  // Sprache gewechselt: eine unveränderte Vorlage erscheint in der neuen Sprache. Ungespeicherte Änderungen bleiben,
  // wie sie sind (dann steht die Vorlage bis zum Speichern oder Verwerfen in der alten Sprache da).
  const lang = useLang();
  const shownLang = useRef(lang);
  useEffect(() => {
    if (shownLang.current === lang) return;
    shownLang.current = lang;
    if (!loaded || dirty) return;
    const structure = localizedStructure(loaded.structure, lang);
    if (structure === loaded.structure) return;
    setLoaded({ ...loaded, structure });
    setDraft(JSON.parse(JSON.stringify(structure)));
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(mapping?: object) {
    if (!draft) return;
    setBusy(true);
    try {
      const data = await api.put<Loaded & { changed: number }>(`/teams/${team.id}/structure`, { structure: draft, ...(mapping ? { mapping } : {}) });
      setLoaded(data);
      setDraft(JSON.parse(JSON.stringify(data.structure)));
      setMissing(null);
      useTeam.setState({ structure: data.structure });
      toast(data.changed ? t('page.savedChanged', { count: data.changed }) : t('page.saved'), 'ok');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.missing) setMissing(err.data.missing);
      else toast((err as Error).message || t('page.saveFailed'), 'error', 6000);
    } finally {
      setBusy(false);
    }
  }

  async function usePreset(id: PresetId) {
    if (!draft) return;
    const ok = await confirmDialog({
      title: t('usePreset.title', { name: t(`presets.${id}.label`) }),
      text: t('usePreset.text'),
      confirmLabel: t('common:actions.apply'),
    });
    // Die Vorlage kommt in der Sprache der Oberfläche; die Frist für den Prüfvermerk gehört nicht zur Vorlage und bleibt
    if (ok) setDraft({ ...presetCopy(id, currentLang()), ...(draft.reviewDays !== undefined ? { reviewDays: draft.reviewDays } : {}) });
  }

  if (failed) return <div className="page"><div className="empty"><h3>{t('page.loadFailed')}</h3><p>{failed}</p></div></div>;
  if (!loaded || !draft) return <div className="page"><div className="splash" style={{ height: 200 }}><Spinner /></div></div>;

  const usage = loaded.usage;
  const setKind = (i: number, k: StructKind) => setDraft({ ...draft, preset: 'custom', kinds: draft.kinds.map((x, j) => (j === i ? k : x)) });
  const mark = (patch: Partial<Structure>) => setDraft({ ...draft, preset: 'custom', ...patch });
  const reviewLabel = (d: number) => (d === 0 ? t('review.never') : d === 365 ? t('review.year') : t('review.days', { days: d }));

  return (
    <div className="page st-page">
      <div className="page-head">
        <div>
          <h1>{t('page.title')}</h1>
          <p className="muted">{t('page.intro')}</p>
        </div>
        <span className="chip">{t(`presets.${draft.preset}.label`)}</span>
      </div>

      {!edit && <div className="st-note">{t('page.readOnly')}</div>}

      {edit && (
        <section className="st-presets">
          {PRESET_IDS.map((id) => (
            <button key={id} type="button" className={cx('st-preset card', draft.preset === id && 'on')} onClick={() => void usePreset(id)}>
              <b>{t(`presets.${id}.label`)}</b>
              <span className="muted">{t(`presets.${id}.hint`)}</span>
            </button>
          ))}
        </section>
      )}

      <section className="st-section">
        <h2><Shapes size={17} />{t('kindList.title')} <span className="muted">({draft.kinds.length})</span></h2>
        <div className="st-kinds">
          {draft.kinds.map((k, i) => (
            <KindCard
              key={k.id} kind={k} used={usage.kinds[k.id] ?? 0} edit={edit}
              onChange={(next) => setKind(i, next)}
              onRemove={() => mark({ kinds: draft.kinds.filter((_, j) => j !== i) })}
            />
          ))}
        </div>
        {edit && draft.kinds.length < LIMITS.kinds && (
          <button
            type="button" className="btn ghost"
            // 'Neue Art' ist nur der Ausgangspunkt für die ID (neue-art …) und wird nicht angezeigt
            onClick={() => mark({ kinds: [...draft.kinds, { id: slugId('Neue Art', draft.kinds.map((x) => x.id)), name: t('kindList.newName'), icon: 'star', color: 'blue', shape: 'rect', description: '', fields: [] }] })}
          ><Plus size={15} />{t('kindList.add')}</button>
        )}
      </section>

      <div className="st-two">
        <section className="st-section card st-list">
          <h2>{t('relationList.title')}</h2>
          <p className="muted">{t('relationList.intro')}</p>
          {draft.relations.map((r, i) => (
            <div key={r.id} className="st-row">
              <input className="input" value={r.name} maxLength={LIMITS.name} disabled={!edit} aria-label={t('relationList.name')}
                onChange={(e) => mark({ relations: draft.relations.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <input className="input" value={r.description} maxLength={LIMITS.description} disabled={!edit} placeholder={t('relationList.meaning')} aria-label={t('relationList.meaning')}
                onChange={(e) => mark({ relations: draft.relations.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} />
              <label className="st-req"><input type="checkbox" checked={!!r.dashed} disabled={!edit}
                onChange={(e) => mark({ relations: draft.relations.map((x, j) => (j === i ? { ...x, dashed: e.target.checked || undefined } : x)) })} /> {t('relationList.dashed')}</label>
              <span className="chip">{usage.relations[r.id] ?? 0}×</span>
              {edit && <button type="button" className="tool-btn" aria-label={t('common:actions.remove')} onClick={() => mark({ relations: draft.relations.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>}
            </div>
          ))}
          {edit && draft.relations.length < LIMITS.relations && (
            // 'Verbindung' ist nur der Ausgangspunkt für die ID und wird nicht angezeigt
            <button type="button" className="btn ghost small" onClick={() => mark({ relations: [...draft.relations, { id: slugId('Verbindung', draft.relations.map((x) => x.id)), name: t('relationList.newName'), description: '' }] })}>
              <Plus size={14} />{t('relationList.add')}
            </button>
          )}
        </section>

        <section className="st-section card st-list">
          <h2>{t('statusList.title')}</h2>
          <p className="muted">{t('statusList.intro')}</p>
          {draft.statuses.map((st, i) => (
            <div key={st.id} className="st-row">
              <span className="st-dot" style={{ background: ink(st.color) }} />
              <input className="input" value={st.name} maxLength={LIMITS.name} disabled={!edit} aria-label={t('statusList.name')}
                onChange={(e) => mark({ statuses: draft.statuses.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <select className="select" value={st.color} disabled={!edit} aria-label={t('statusList.color')}
                onChange={(e) => mark({ statuses: draft.statuses.map((x, j) => (j === i ? { ...x, color: e.target.value as Hue } : x)) })}>
                {HUES.map((h) => <option key={h} value={h}>{hueLabel(h)}</option>)}
              </select>
              <span className="chip">{usage.statuses[st.id] ?? 0}×</span>
              {edit && <button type="button" className="tool-btn" aria-label={t('common:actions.remove')} onClick={() => mark({ statuses: draft.statuses.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>}
            </div>
          ))}
          {edit && draft.statuses.length < LIMITS.statuses && (
            // 'Status' ist nur der Ausgangspunkt für die ID und wird nicht angezeigt
            <button type="button" className="btn ghost small" onClick={() => mark({ statuses: [...draft.statuses, { id: slugId('Status', draft.statuses.map((x) => x.id)), name: t('statusList.newName'), color: 'gray' }] })}>
              <Plus size={14} />{t('statusList.add')}
            </button>
          )}
        </section>
      </div>

      <section className="st-section card st-list">
        <h2><BadgeCheck size={17} />{t('review.title')}</h2>
        <p className="muted">{t('review.intro')}</p>
        <div className="st-row">
          <select
            className="select st-review" value={reviewDaysOf(draft)} disabled={!edit} aria-label={t('review.aria')}
            onChange={(e) => setDraft({ ...draft, reviewDays: Number(e.target.value) })}
          >
            {REVIEW_DAYS_CHOICES.map((d) => (
              <option key={d} value={d}>{d === REVIEW_DAYS_DEFAULT ? t('review.withDefault', { label: reviewLabel(d) }) : reviewLabel(d)}</option>
            ))}
          </select>
        </div>
      </section>

      {edit && dirty && (
        <div className="st-savebar card">
          <span>{t('page.unsaved')}</span>
          <button type="button" className="btn ghost" onClick={() => setDraft(JSON.parse(JSON.stringify(loaded.structure)))} disabled={busy}><Undo2 size={15} />{t('page.discard')}</button>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={busy}>{busy ? t('page.saving') : t('common:actions.save')}</button>
        </div>
      )}

      {missing && (
        <MappingDialog
          missing={missing} before={loaded.structure} next={draft}
          onCancel={() => setMissing(null)}
          onDone={(mapping) => void save(mapping)}
        />
      )}
    </div>
  );
}
