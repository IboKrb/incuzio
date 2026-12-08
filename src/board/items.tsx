import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { nanoid } from 'nanoid';
import {
  Check, Download, ExternalLink, File as FileIcon, FileArchive, FileText, Film, Globe, History, Image as ImageIcon, Link2,
  KeyRound, MessageSquare, Music, Play, Plus, SquareCheck, Table2, Sparkles, X,
} from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { midpoint } from '../../shared/route.ts';
import { lineDrawing, roundedPath } from '../../shared/geometry.ts';
import { entityFields, entityHeight, isCard, isRelation, notationOf, relationMarks } from '../../shared/er.ts';
import type { ErField } from '../../shared/er.ts';
import { strokePath } from '../../shared/stroke.ts';
import { fileUrl } from '../lib/api.ts';
import { cx, formatBytes, ink, pastel, safeUrl, VIVID } from '../lib/util.ts';
import { commit, patchData, pushHistory, setEditing, syncHeight, useBoard } from './store.ts';
import { playEnter, playGlide } from './motion.ts';
import { useTeam } from '../state/team.ts';
import { findKind, findStatus, reviewDaysOf, reviewOverdue } from '../../shared/structure.ts';
import { KindIcon } from '../lib/kind-icons.tsx';
import { MarkChip } from './marks.tsx';
import { embedPoster, embedProviderName, embedSrc } from './media.ts';
import { useAuth } from '../state/auth.ts';
import { confirmDialog } from '../ui.tsx';

// ───────────────────────── Text bearbeiten ─────────────────────────

const readText = (el: HTMLElement) => {
  const t = el.innerText.replace(/ /g, ' ');
  return t === '\n' ? '' : t;
};
function caretToEnd(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

interface EditableProps {
  value: string;
  editing: boolean;
  autoFocus?: boolean;
  singleLine?: boolean;
  /** Markiert das Feld als „zweiter Klick setzt den Cursor“ (für Checklisten) */
  inline?: boolean;
  className?: string;
  placeholder?: string;
  style?: CSSProperties;
  onChange: (text: string) => void;
  onDone?: (before: string, after: string) => void;
  onEnter?: () => void;
  onBackspaceEmpty?: () => void;
}

function Editable(p: EditableProps) {
  const ref = useRef<HTMLDivElement>(null);
  const before = useRef(p.value);
  const focused = useRef(false);

  // Text von außen (z. B. von anderen) nur übernehmen, solange man nicht selbst tippt
  useLayoutEffect(() => {
    const el = ref.current!;
    if (focused.current) return;
    // Leer (frisch eingehängt): schreiben ohne zu lesen – innerText zu lesen erzwingt ein Layout des ganzen Boards,
    // bei 40 neuen Notizen sonst 40-mal hintereinander
    if (!el.firstChild) {
      if (p.value) el.innerText = p.value;
    } else if (el.innerText !== p.value) el.innerText = p.value;
  }, [p.value]);

  useEffect(() => {
    const el = ref.current!;
    if (p.editing && p.autoFocus !== false) {
      el.focus();
      caretToEnd(el);
    } else if (!p.editing && focused.current) {
      el.blur();
    }
  }, [p.editing, p.autoFocus]);

  return (
    <div
      ref={ref}
      className={cx('editable', p.className)}
      style={p.style}
      data-placeholder={p.placeholder}
      data-edit={p.inline ? '' : undefined}
      contentEditable={p.editing ? 'plaintext-only' : undefined}
      suppressContentEditableWarning
      spellCheck={false}
      onFocus={() => {
        focused.current = true;
        before.current = p.value;
      }}
      onBlur={() => {
        focused.current = false;
        const el = ref.current!;
        const text = readText(el).trimEnd();
        if (el.innerText !== text) el.innerText = text;
        p.onDone?.(before.current, text);
      }}
      onInput={() => {
        const el = ref.current!;
        const text = readText(el);
        if (!text) el.innerHTML = '';
        p.onChange(text);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        const el = ref.current!;
        if (e.key === 'Escape') {
          e.preventDefault();
          el.blur();
          setEditing(null);
        } else if (e.key === 'Enter' && !e.shiftKey && (p.singleLine || p.onEnter)) {
          e.preventDefault();
          if (p.onEnter) p.onEnter();
          else el.blur();
        } else if (e.key === 'Backspace' && p.onBackspaceEmpty && !readText(el)) {
          e.preventDefault();
          p.onBackspaceEmpty();
        }
      }}
    />
  );
}

/** Verdrahtet ein einfaches Textfeld (data[field]) mit Speichern + Rückgängig. */
function textField(item: Item, field: string, opts: { autoHeight?: boolean; deleteIfEmpty?: boolean } = {}) {
  return {
    onChange(text: string) {
      patchData(item.id, { [field]: text }, false);
      if (opts.autoHeight) syncHeight(item.id);
    },
    onDone(before: string, after: string) {
      if (useBoard.getState().editingId === item.id) setEditing(null);
      const current = useBoard.getState().items[item.id];
      if (!current) return;
      if (opts.deleteIfEmpty && !after.trim()) {
        commit([{ op: 'del', id: item.id }], { history: false });
        return;
      }
      if (current.data[field] !== after) patchData(item.id, { [field]: after }, false);
      if (after !== before) {
        pushHistory({
          undo: [{ op: 'patch', id: item.id, patch: { data: { [field]: before } } }],
          redo: [{ op: 'patch', id: item.id, patch: { data: { [field]: after } } }],
        });
      }
      if (opts.autoHeight) syncHeight(item.id);
    },
  };
}

// ───────────────────────── Elementtypen ─────────────────────────

/** `t` kommt von der Hülle (ein useTranslation je Element statt einem je Teil). */
interface BodyProps { item: Item; editing: boolean; single: boolean; t: TFunction<['items', 'common']> }

function NoteBody({ item, editing, t }: BodyProps) {
  const ref = useRef<HTMLDivElement>(null);
  const field = textField(item, 'text');
  return (
    <div className="note" ref={ref} style={{ background: pastel(item.data.color) }}>
      <Editable
        className="note-text"
        value={item.data.text ?? ''}
        editing={editing}
        placeholder={t('note.placeholder')}
        onChange={(text) => {
          field.onChange(text);
          // Notiz wächst mit, wenn der Text nicht mehr passt
          const need = ref.current!.scrollHeight;
          if (need > item.h + 1) commit([{ op: 'patch', id: item.id, patch: { h: need } }], { history: false });
        }}
        onDone={field.onDone}
      />
    </div>
  );
}

function TextBody({ item, editing, t }: BodyProps) {
  const field = textField(item, 'text', { autoHeight: true, deleteIfEmpty: true });
  const size = Number(item.data.size) || 24;
  return (
    <Editable
      className="text-body"
      style={{ fontSize: size, color: ink(item.data.color), fontWeight: size >= 32 ? 650 : 450 }}
      value={item.data.text ?? ''}
      editing={editing}
      placeholder={t('text.placeholder')}
      {...field}
    />
  );
}

function ShapeBody({ item, editing }: BodyProps) {
  const { w, h } = item;
  const sw = 2.5;
  const stroke = ink(item.data.color);
  const base = VIVID[item.data.color] ?? 'var(--ink)';
  const style: CSSProperties = { stroke, strokeWidth: sw, fill: `color-mix(in srgb, ${base} ${VIVID[item.data.color] ? 20 : 7}%, transparent)` };
  const kind = item.data.kind ?? 'rect';
  return (
    <>
      <svg className="shape-svg" width={w} height={h}>
        {kind === 'ellipse' ? (
          <ellipse cx={w / 2} cy={h / 2} rx={Math.max(1, w / 2 - sw / 2)} ry={Math.max(1, h / 2 - sw / 2)} style={style} />
        ) : kind === 'diamond' ? (
          <polygon points={`${w / 2},${sw / 2} ${w - sw / 2},${h / 2} ${w / 2},${h - sw / 2} ${sw / 2},${h / 2}`} style={{ ...style, strokeLinejoin: 'round' }} />
        ) : (
          <rect x={sw / 2} y={sw / 2} width={Math.max(1, w - sw)} height={Math.max(1, h - sw)} rx={Math.min(12, w / 4, h / 4)} style={style} />
        )}
      </svg>
      <Editable className="shape-text" value={item.data.text ?? ''} editing={editing} {...textField(item, 'text')} />
    </>
  );
}

function ImageBody({ item, t }: BodyProps) {
  const src = item.data.fileId ? fileUrl(item.data.fileId) : safeUrl(item.data.src);
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className="media placeholder">
        <ImageIcon size={22} />
        <small>{item.data.name || t('image.unavailable')}</small>
      </div>
    );
  }
  return (
    <div className="media">
      <img src={src} alt={item.data.name ?? ''} draggable={false} decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    </div>
  );
}

function VideoBody({ item, editing, t }: BodyProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <div className="media">
      <video
        ref={ref}
        src={fileUrl(item.data.fileId)}
        preload="metadata"
        playsInline
        controls={editing}
        loop={!!item.data.loop}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        style={{ pointerEvents: editing ? 'auto' : 'none' }}
      />
      {!editing && !playing && (
        <button
          className="media-play"
          data-interactive
          aria-label={t('video.play')}
          onClick={() => {
            useBoard.setState({ selection: [item.id], editingId: item.id });
            void ref.current?.play().catch(() => {});
          }}
        >
          <Play size={22} fill="currentColor" />
        </button>
      )}
    </div>
  );
}

function FileBody({ item, t }: BodyProps) {
  const name: string = item.data.name ?? t('file.fallbackName');
  const mime: string = item.data.mime ?? '';
  const ext = name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 5) : t('file.fallbackExt');
  const audio = mime.startsWith('audio/');
  const Icon = audio ? Music : mime.startsWith('video/') ? Film : mime.startsWith('image/') ? ImageIcon
    : mime === 'application/pdf' || mime.startsWith('text/') ? FileText
      : /zip|rar|7z|tar|gz/i.test(ext) ? FileArchive : FileIcon;
  return (
    <div className="file">
      <div className="file-row">
        <span className="file-icon"><Icon size={20} /></span>
        <div className="grow">
          <b title={name}>{name}</b>
          <small>{ext} · {formatBytes(Number(item.data.size) || 0)}</small>
        </div>
        <a data-interactive className="btn icon sm ghost" href={fileUrl(item.data.fileId, true)} title={t('common:actions.download')} aria-label={t('common:actions.download')}>
          <Download size={16} />
        </a>
      </div>
      {audio && <audio data-interactive controls preload="none" src={fileUrl(item.data.fileId)} />}
    </div>
  );
}

function LinkBody({ item, t }: BodyProps) {
  const url = safeUrl(item.data.url);
  const image = safeUrl(item.data.image);
  const [broken, setBroken] = useState(false);
  return (
    <div className="link">
      {image && !broken && (
        <div className="link-image">
          <img src={image} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        </div>
      )}
      <div className="link-text">
        <small><Globe size={12} />{item.data.site || t('link.fallbackSite')}</small>
        <b>{item.data.title || url}</b>
        {item.data.description && <p>{item.data.description}</p>}
      </div>
      {url && (
        <a data-interactive className="link-open" href={url} target="_blank" rel="noopener noreferrer" title={t('link.openInNewTab')} aria-label={t('link.open')}>
          <ExternalLink size={15} />
        </a>
      )}
    </div>
  );
}

/** Kleinste Schriftgröße (in Bildschirm-Pixeln), ab der der Hinweis auf dem Platzhalter als lesbar gilt. */
const MIN_NOTICE_PX = 9;

/** Passen Knopf und Hinweis ganz in den Platzhalter? (Layout-Pixel, unabhängig vom Zoom des Boards) */
function gateFits(gate: HTMLElement, full: HTMLElement): boolean {
  return full.offsetHeight <= gate.clientHeight + 1 && full.scrollWidth <= full.clientWidth + 1;
}

/** Ist der Hinweis ganz im Fenster und beim aktuellen Zoom des Boards groß genug, um ihn zu lesen? */
function noticeReadable(gate: HTMLElement, notice: HTMLElement): boolean {
  const r = notice.getBoundingClientRect();
  if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth) return false;
  const scale = gate.offsetHeight > 0 ? gate.getBoundingClientRect().height / gate.offsetHeight : 0;
  return (parseFloat(getComputedStyle(notice).fontSize) || 0) * scale >= MIN_NOTICE_PX;
}

/**
 * Einbettung (YouTube, Vimeo, Spotify …). Der fremde iframe lädt erst, wenn man auf dem Platzhalter ausdrücklich auf
 * „Laden“ klickt – nicht beim Öffnen des Boards und auch nicht beim Bearbeiten (Doppelklick, Enter). Der Platzhalter nennt
 * vorher den Anbieter, sagt, dass er dabei Daten wie die IP-Adresse bekommt (ggf. in den USA, mit den Risiken dort) und
 * Cookies setzen kann, und verlinkt die Datenschutzerklärung, wenn der Server eine eingestellt hat (PRIVACY_URL).
 * Der Knopf lädt nur dann sofort, wenn dieser Hinweis ganz und lesbar zu sehen ist. Ist das Element dafür zu klein (Größe
 * frei wählbar, auch über KI und API), das Board zu weit herausgezoomt oder ragt der Hinweis aus dem Fenster, fragt er
 * erst in einem Dialog mit dem ganzen Hinweis nach. Der Klick gilt nur für dieses Element, diese Adresse und diese Sitzung: Ändert jemand die Adresse,
 * erscheint wieder der Platzhalter.
 */
function EmbedBody({ item, editing, t }: BodyProps) {
  const src = embedSrc(item.data.provider, item.data.key);
  // Die Adresse, für die hier jemand auf „Laden“ geklickt hat
  const [allowed, setAllowed] = useState<string | null>(null);
  const loaded = !!src && allowed === src;
  const poster = embedPoster(item.data.provider, item.data.key);
  const url = safeUrl(item.data.url);
  const provider = embedProviderName(item.data.provider);
  const privacyUrl = useAuth((s) => safeUrl(s.config?.privacyUrl));
  const consent = t('embed.consent', { provider });
  const gateRef = useRef<HTMLDivElement>(null);
  const fullRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // Zu klein für Knopf und ganzen Hinweis: Dann zeigt der Platzhalter nur einen Knopf, der erst nachfragt
  const [compact, setCompact] = useState(false);
  const gated = !!src && !loaded;
  useLayoutEffect(() => {
    const gate = gateRef.current;
    const full = fullRef.current;
    if (!gated || !gate || !full) return;
    const measure = () => setCompact(!gateFits(gate, full));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(gate);
    ro.observe(full);
    return () => ro.disconnect();
  }, [gated]);

  const load = (target: string) => {
    if (!useBoard.getState().items[item.id]) return;
    setAllowed(target);
    useBoard.setState({ selection: [item.id], editingId: item.id });
  };
  const ask = async (target: string) => {
    const ok = await confirmDialog({
      title: t('embed.askTitle', { provider }),
      text: consent,
      confirmLabel: t('embed.load', { provider }),
      link: privacyUrl ? { href: privacyUrl, label: t('embed.privacy') } : undefined,
    });
    // Hat sich die Adresse inzwischen geändert, passt „allowed“ nicht mehr, und der Platzhalter bleibt
    if (ok) load(target);
  };
  const onLoadClick = () => {
    if (!src) return;
    const gate = gateRef.current;
    const full = fullRef.current;
    const notice = noticeRef.current;
    // Beim Klick frisch geprüft: Nur wenn der ganze Hinweis lesbar zu sehen ist, lädt der Knopf sofort
    if (!compact && gate && full && notice && gateFits(gate, full) && noticeReadable(gate, notice)) load(src);
    else void ask(src);
  };
  return (
    <div className="embed">
      <div className="embed-bar">
        <span className="embed-provider">{provider}</span>
        <span className="embed-title">{item.data.title}</span>
        {url && (
          <a data-interactive href={url} target="_blank" rel="noopener noreferrer" title={t('link.openInNewTab')} aria-label={t('embed.openInNewTab')}>
            <ExternalLink size={14} />
          </a>
        )}
      </div>
      <div className="embed-body">
        {loaded && src ? (
          <>
            <iframe
              src={src}
              title={item.data.title || provider}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              style={{ pointerEvents: editing ? 'auto' : 'none' }}
            />
            {!editing && <span className="embed-hint">{t('embed.hint')}</span>}
          </>
        ) : (
          <>
            {poster && <img src={poster} alt="" draggable={false} referrerPolicy="no-referrer" />}
            {src && (
              <div ref={gateRef} className={cx('embed-gate', compact && 'compact')}>
                {/* Immer im Layout, damit sich messen lässt, ob alles passt; im kompakten Zustand unsichtbar und nicht bedienbar */}
                <div ref={fullRef} className="embed-gate-full" aria-hidden={compact || undefined}>
                  <button type="button" className="embed-load" data-interactive tabIndex={compact ? -1 : undefined} onClick={onLoadClick}>
                    <Play size={14} fill="currentColor" aria-hidden="true" />
                    {t('embed.load', { provider })}
                  </button>
                  <p ref={noticeRef} className="embed-consent">
                    {consent}
                    {privacyUrl && (
                      <>
                        {' '}
                        <a data-interactive href={privacyUrl} target="_blank" rel="noopener noreferrer" tabIndex={compact ? -1 : undefined}>
                          {t('embed.privacy')}
                        </a>
                      </>
                    )}
                  </p>
                </div>
                {compact && (
                  <button type="button" className="embed-load embed-ask" data-interactive title={consent} onClick={() => void ask(src)}>
                    <Play size={14} fill="currentColor" aria-hidden="true" />
                    <span>{t('embed.loadAsk', { provider })}</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DrawBody({ item }: BodyProps) {
  const pts: number[] = item.data.pts ?? [];
  const size = Number(item.data.size) || 4;
  const d = useMemo(() => strokePath(pts, size, !!item.data.marker), [pts, size, item.data.marker]);
  const hit = useMemo(() => {
    let s = '';
    for (let i = 0; i + 1 < pts.length; i += 2) s += `${pts[i]},${pts[i + 1]} `;
    return s;
  }, [pts]);
  const bw = Number(item.data.bw) || item.w;
  const bh = Number(item.data.bh) || item.h;
  return (
    <svg className="vec" width={item.w} height={item.h} viewBox={`0 0 ${bw} ${bh}`} preserveAspectRatio="none">
      <path d={d} style={{ fill: ink(item.data.color), opacity: item.data.marker ? 0.42 : 1 }} />
      <polyline className="hit" points={hit} strokeWidth={Math.max(14, size + 10)} />
    </svg>
  );
}

function LineBody({ item }: BodyProps) {
  const { pts, shown, head, width } = lineDrawing(item);
  const color = ink(item.data.color);
  const label = typeof item.data.title === 'string' ? item.data.title.trim() : '';
  const at = label ? midpoint(pts) : null;
  const relation = isRelation(item);
  const notation = relation ? notationOf(item) : 'crow';
  const marks = relation ? relationMarks(pts, isCard(item.data.cardA) ? item.data.cardA : null, isCard(item.data.cardB) ? item.data.cardB : null, notation) : [];
  const markWidth = Math.max(1.6, width * 0.8);
  return (
    <svg className="vec" width={Math.max(1, item.w)} height={Math.max(1, item.h)}>
      {marks.map((m, i) => (m.d
        ? <path key={i} d={m.d} style={{ fill: 'none', stroke: color, strokeWidth: markWidth, strokeLinecap: 'round' }} />
        : m.circle
          ? <circle key={i} cx={m.circle.cx} cy={m.circle.cy} r={m.circle.r} style={{ fill: 'var(--canvas)', stroke: color, strokeWidth: markWidth }} />
          : m.text && <text key={i} className="line-label rel-card" x={m.text.x} y={m.text.y} style={{ fill: color }}>{m.text.s}</text>))}
      {relation && notation === 'chen' && at && (
        <polygon
          className="rel-diamond"
          points={(() => {
            const hw = label.length * 4.1 + 22, hh = 17;
            return `${at.x - hw},${at.y} ${at.x},${at.y - hh} ${at.x + hw},${at.y} ${at.x},${at.y + hh}`;
          })()}
          style={{ stroke: color, strokeWidth: markWidth }}
        />
      )}
      <path
        d={roundedPath(shown, 12)}
        style={{ fill: 'none', stroke: color, strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: item.data.dash ? `${width * 2.6} ${width * 2.6}` : undefined }}
      />
      {head && <polygon points={head.map((p) => `${p.x},${p.y}`).join(' ')} style={{ fill: color, stroke: color, strokeWidth: width * 0.5, strokeLinejoin: 'round' }} />}
      {at && <text className="line-label" x={at.x} y={at.y}>{label}</text>}
      <polyline className="hit" points={pts.map((p) => `${p.x},${p.y}`).join(' ')} strokeWidth={Math.max(16, width + 12)} />
    </svg>
  );
}

// ───────── Tabelle (ER-Modell) ─────────

/** Typ, wie er im Feld steht: Datentyp plus NOT NULL / UNIQUE als Schlüsselwörter. */
const typeText = (f: ErField) => [f.type, f.nn && !f.pk ? 'NOT NULL' : '', f.uq && !f.pk ? 'UNIQUE' : ''].filter(Boolean).join(' ');

/** Liest den Typ zurück: Schlüsselwörter werden zu Häkchen (PK, FK, NOT NULL, UNIQUE), der Rest ist der Datentyp. */
export function parseTypeText(text: string, f: ErField): ErField {
  let t = ` ${text.trim()} `;
  const flag = (re: RegExp) => {
    const hit = re.test(t);
    t = t.replace(re, ' ');
    return hit;
  };
  const pk = flag(/\s(PRIMARY\s+KEY|PK)(?=\s)/gi);
  const fk = flag(/\s(FOREIGN\s+KEY|FK)(?=\s)/gi);
  const nn = flag(/\s(NOT\s+NULL|NN)(?=\s)/gi);
  const uq = flag(/\s(UNIQUE|UQ)(?=\s)/gi);
  const type = t.replace(/\s+/g, ' ').trim().toUpperCase();
  const next: ErField = { ...f, type };
  delete next.nn;
  delete next.uq;
  if (nn) next.nn = true;
  if (uq) next.uq = true;
  if (pk) next.pk = true;
  if (fk) next.fk = true;
  return next;
}

function EntityBody({ item, editing, single, t }: BodyProps) {
  const fields = entityFields(item);
  const live = editing || single;
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef<{ id: string; part: 'name' | 'type' } | null>(null);
  const color = pastel(item.data.color ?? 'blue');

  useEffect(() => {
    if (!focus.current) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-field="${focus.current.id}"] .entity-${focus.current.part} .editable, [data-field="${focus.current.id}"] .editable.entity-${focus.current.part}`);
    focus.current = null;
    if (el) {
      el.focus();
      caretToEnd(el);
    }
  });

  /** Felder speichern – die Höhe der Tabelle wächst und schrumpft mit. */
  const setFields = (next: ErField[], history = true) => {
    commit([{ op: 'patch', id: item.id, patch: { h: entityHeight(next.length), data: { fields: next } } }], { history });
  };
  const current = (): ErField[] => entityFields(useBoard.getState().items[item.id] ?? item);
  const addField = (after = fields.length - 1) => {
    const f: ErField = { id: nanoid(8), name: '', type: 'INT' };
    const next = [...current()];
    next.splice(after + 1, 0, f);
    focus.current = { id: f.id, part: 'name' };
    if (!live) useBoard.setState({ selection: [item.id] });
    setFields(next);
  };
  const removeField = (index: number) => {
    const next = current().filter((_, i) => i !== index);
    const prev = next[index - 1];
    if (prev) focus.current = { id: prev.id, part: 'type' };
    setFields(next);
  };
  const cycleKey = (f: ErField) => {
    // keiner → PK → FK → PK + FK → keiner
    const state = (f.pk ? 1 : 0) + (f.fk ? 2 : 0);
    const nextState = state === 0 ? 1 : state === 1 ? 2 : state === 2 ? 3 : 0;
    setFields(current().map((x) => (x.id === f.id ? { ...x, pk: nextState === 1 || nextState === 3 || undefined, fk: nextState >= 2 || undefined } : x)));
  };
  /** Text eines Feldes ändern; beim Verlassen ein Schritt im Verlauf. */
  const edit = (f: ErField, part: 'name' | 'type') => ({
    onChange: (text: string) => {
      setFields(current().map((x) => (x.id === f.id ? (part === 'name' ? { ...x, name: text } : x) : x)), false);
    },
    onDone: (before: string, after: string) => {
      const cur = current();
      const old = cur.find((x) => x.id === f.id);
      if (!old) return;
      const updated = part === 'name' ? { ...old, name: after.trim().slice(0, 80) } : parseTypeText(after.slice(0, 80), old);
      const next = cur.map((x) => (x.id === f.id ? updated : x));
      if (JSON.stringify(next) === JSON.stringify(cur)) return;
      const undo = cur.map((x) => (x.id === f.id ? (part === 'name' ? { ...x, name: before } : parseTypeText(before, x)) : x));
      commit([{ op: 'patch', id: item.id, patch: { data: { fields: next } } }], { history: false });
      pushHistory({
        undo: [{ op: 'patch', id: item.id, patch: { data: { fields: undo } } }],
        redo: [{ op: 'patch', id: item.id, patch: { data: { fields: next } } }],
      });
    },
  });

  return (
    <div className="entity" ref={root} style={{ ['--ec' as string]: color }}>
      <div className="entity-head">
        <Table2 size={15} className="entity-icon" />
        <Editable
          className="entity-title"
          singleLine
          inline
          autoFocus={editing}
          value={item.data.name ?? ''}
          editing={live}
          placeholder={t('entity.placeholder')}
          {...textField(item, 'name')}
          onDone={(before, after) => {
            if (after !== before) textField(item, 'name').onDone(before, after);
          }}
          onEnter={() => (fields[0] ? (focus.current = { id: fields[0].id, part: 'name' }, setFields(current(), false)) : addField(-1))}
        />
      </div>
      {fields.map((f, index) => (
        <div key={f.id} className={cx('entity-row', f.pk && 'pk', f.fk && 'fk')} data-field={f.id}>
          <button
            className="entity-key"
            data-interactive={live ? '' : undefined}
            tabIndex={-1}
            title={live ? t('entity.keyHint') : f.pk && f.fk ? t('entity.pkFk') : f.pk ? t('entity.pk') : f.fk ? (f.ref ? t('entity.fkRef', { ref: f.ref }) : t('entity.fk')) : undefined}
            onClick={() => live && cycleKey(f)}
          >
            {f.pk && <KeyRound size={12} className="k-pk" />}
            {f.fk && <Link2 size={12} className="k-fk" />}
          </button>
          <Editable
            className="entity-name"
            singleLine
            inline
            autoFocus={false}
            value={f.name}
            editing={live}
            placeholder={t('entity.fieldPlaceholder')}
            {...edit(f, 'name')}
            onEnter={() => {
              focus.current = { id: f.id, part: 'type' };
              setFields(current(), false);
            }}
            onBackspaceEmpty={() => removeField(index)}
          />
          <Editable
            className="entity-type"
            singleLine
            inline
            autoFocus={false}
            value={live ? typeText(f) : f.type}
            editing={live}
            placeholder={t('entity.typePlaceholder')}
            {...edit(f, 'type')}
            onEnter={() => addField(index)}
          />
          {!live && (f.nn || f.uq) && !f.pk && <span className="entity-flags">{[f.nn && 'NN', f.uq && 'UQ'].filter(Boolean).join(' ')}</span>}
          {live && (
            <button className="entity-remove" data-interactive aria-label={t('entity.removeField')} tabIndex={-1} onClick={() => removeField(index)}>
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      {!fields.length && <div className="entity-empty">{t('entity.noFields')}</div>}
      {live && (
        <button className="entity-add" data-interactive onClick={() => addField()}>
          <Plus size={13} />{t('entity.addField')}
        </button>
      )}
    </div>
  );
}

function FrameBody({ item, editing, t }: BodyProps) {
  const color = pastel(item.data.color);
  return (
    <>
      <div className="frame-box" style={{ borderColor: color, background: `color-mix(in srgb, ${color} 7%, transparent)` }} />
      <div className="frame-title" style={{ color }}>
        <Editable singleLine value={item.data.title ?? ''} editing={editing} placeholder={t('frame.placeholder')} {...textField(item, 'title')} />
      </div>
    </>
  );
}

interface Row { id: string; text: string; done: boolean }

function ChecklistBody({ item, editing, single, t }: BodyProps) {
  const rows: Row[] = Array.isArray(item.data.items) ? item.data.items : [];
  const live = editing || single;
  const root = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | null>(null);
  const done = rows.filter((r) => r.done).length;

  useEffect(() => {
    if (!focusRow.current) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-row="${focusRow.current}"] .editable`);
    focusRow.current = null;
    if (el) {
      el.focus();
      caretToEnd(el);
    }
  });

  const setRows = (next: Row[], history = true) => {
    patchData(item.id, { items: next }, history);
    syncHeight(item.id);
  };
  const addRow = (after = rows.length - 1) => {
    const row: Row = { id: nanoid(6), text: '', done: false };
    const next = [...rows];
    next.splice(after + 1, 0, row);
    focusRow.current = row.id;
    if (!live) useBoard.setState({ selection: [item.id] });
    setRows(next);
  };
  const removeRow = (index: number) => {
    focusRow.current = rows[index - 1]?.id ?? null;
    setRows(rows.filter((_, i) => i !== index));
  };

  return (
    <div className="checklist" ref={root}>
      <div className="checklist-head">
        <Editable
          className="checklist-title"
          singleLine
          inline
          autoFocus={false}
          value={item.data.title ?? ''}
          editing={live}
          placeholder={t('checklist.placeholder')}
          {...textField(item, 'title')}
          onDone={(before, after) => {
            if (after !== before) textField(item, 'title').onDone(before, after);
          }}
        />
        {rows.length > 0 && <span className="checklist-count">{done}/{rows.length}</span>}
      </div>
      {rows.length > 0 && (
        <div className="checklist-bar"><i style={{ width: `${(done / rows.length) * 100}%` }} /></div>
      )}
      {rows.map((row, index) => (
        <div key={row.id} className={cx('check-row', row.done && 'done')} data-row={row.id}>
          <button
            className="check-box"
            data-interactive
            role="checkbox"
            aria-checked={row.done}
            aria-label={row.text || t('checklist.entry')}
            onClick={() => setRows(rows.map((r) => (r.id === row.id ? { ...r, done: !r.done } : r)))}
          >
            {row.done && <Check size={12} strokeWidth={3.2} />}
          </button>
          <Editable
            className="check-text"
            inline
            autoFocus={false}
            value={row.text}
            editing={live}
            placeholder={t('checklist.entryPlaceholder')}
            onChange={(text) => setRows(rows.map((r) => (r.id === row.id ? { ...r, text } : r)), false)}
            onDone={(before, after) => {
              const cur: Row[] = useBoard.getState().items[item.id]?.data.items ?? [];
              if (after === before || !cur.some((r) => r.id === row.id)) return;
              pushHistory({
                undo: [{ op: 'patch', id: item.id, patch: { data: { items: cur.map((r) => (r.id === row.id ? { ...r, text: before } : r)) } } }],
                redo: [{ op: 'patch', id: item.id, patch: { data: { items: cur.map((r) => (r.id === row.id ? { ...r, text: after } : r)) } } }],
              });
            }}
            onEnter={() => addRow(index)}
            onBackspaceEmpty={() => removeRow(index)}
          />
          {live && (
            <button className="check-remove" data-interactive aria-label={t('checklist.removeEntry')} onClick={() => removeRow(index)}>
              <X size={13} />
            </button>
          )}
        </div>
      ))}
      <button className="check-add" data-interactive onClick={() => addRow()}>
        <Plus size={14} />{t('checklist.addEntry')}
      </button>
    </div>
  );
}

const BODIES: Record<Item['type'], (p: BodyProps) => ReactNode> = {
  note: NoteBody, text: TextBody, shape: ShapeBody, image: ImageBody, video: VideoBody, file: FileBody,
  link: LinkBody, embed: EmbedBody, draw: DrawBody, line: LineBody, frame: FrameBody, checklist: ChecklistBody, entity: EntityBody,
};

// ───────────────────────── Hülle mit Auswahlrahmen & Griffen ─────────────────────────

const CORNERS = ['nw', 'ne', 'se', 'sw'];
const ALL_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const AUTO_HEIGHT = new Set<Item['type']>(['text', 'checklist']);
export const KEEP_ASPECT = new Set<Item['type']>(['image', 'video']);

function handlesFor(type: Item['type']): string[] {
  if (type === 'line') return [];
  if (AUTO_HEIGHT.has(type) || type === 'entity') return ['e', 'w'];
  if (KEEP_ASPECT.has(type)) return CORNERS;
  return ALL_HANDLES;
}

function itemStyle(item: Item): CSSProperties {
  return {
    left: item.x,
    top: item.y,
    width: Math.max(1, item.w),
    height: AUTO_HEIGHT.has(item.type) ? undefined : Math.max(1, item.h),
    zIndex: Math.round(item.z) - (item.type === 'frame' ? 1_000_000 : 0),
  };
}

export function ItemShell({ item, selected = false, single = false, editing = false, draft = false, target = false, hover = false }: {
  item: Item; selected?: boolean; single?: boolean; editing?: boolean; draft?: boolean; target?: boolean; hover?: boolean;
}) {
  const { t } = useTranslation(['items', 'common']);
  const Body = BODIES[item.type];
  if (!Body) return null;
  const comments = Number(item.data.cc) || 0;
  const tasks = Number(item.data.tc) || 0;
  const hasLink = typeof item.data.link === 'string' && !!item.data.link.trim() && item.type !== 'link' && item.type !== 'embed';
  const caption = (item.type === 'image' || item.type === 'video') && typeof item.data.title === 'string' ? item.data.title.trim() : '';
  return (
    <div
      className={cx('item', `t-${item.type}`, selected && 'sel', single && 'single', editing && 'editing', draft && 'draft', target && 'bind-target', hover && 'hl')}
      data-id={draft ? undefined : item.id}
      style={itemStyle(item)}
    >
      <Body item={item} editing={editing} single={single} t={t} />
      {caption && <div className="item-caption">{caption}</div>}
      {!draft && item.type !== 'line' && (item.data.role || item.data.state) && <RoleTag item={item} />}
      {!draft && item.type !== 'line' && item.type !== 'draw' && <MarkChip itemId={item.id} />}
      {!draft && item.type !== 'line' && item.type !== 'draw' && (typeof item.data.aiEdit === 'number' &&
        item.data.aiEdit > (typeof item.data.verified?.at === 'number' ? item.data.verified.at : 0) ? (
          <span className="item-ai" title={t('badge.ai')}><Sparkles size={10} /></span>
        ) : typeof item.data.verified?.at === 'number' ? <OldMark at={item.data.verified.at} /> : null)}
      {!draft && (comments > 0 || tasks > 0 || hasLink) && (
        <button
          className="item-badge"
          data-interactive
          aria-label={t('badge.openDetails')}
          onClick={() => useBoard.setState({ selection: [item.id], panel: item.id, tool: 'select' })}
        >
          {comments > 0 && <span><MessageSquare size={11} />{comments}</span>}
          {tasks > 0 && <span><SquareCheck size={11} />{tasks}</span>}
          {hasLink && <span><Link2 size={11} /></span>}
        </button>
      )}
      {single && !editing && item.type === 'line' && !draft && <LineHandles item={item} />}
      {single && !editing && item.type === 'line' && (
        <>
          <i className={cx('handle end', item.data.from && 'bound')} data-handle="a" style={{ left: item.data.a?.[0] ?? 0, top: item.data.a?.[1] ?? 0 }} />
          <i className={cx('handle end', item.data.to && 'bound')} data-handle="b" style={{ left: item.data.b?.[0] ?? item.w, top: item.data.b?.[1] ?? item.h }} />
        </>
      )}
      {single && !editing && handlesFor(item.type).map((h) => <i key={h} className={`handle h-${h}`} data-handle={h} />)}
    </div>
  );
}

/**
 * Griffe einer ausgewählten Linie: in der Mitte jedes Stücks einer zum Ziehen – bei einer geraden Linie entsteht dort
 * ein neuer Knick, bei einer rechtwinkligen wandert das ganze Stück quer. Knicke einer geraden Linie haben eigene
 * Griffe (Doppelklick nimmt sie weg). Auf zu kurzen Stücken wäre kein Platz für einen Griff.
 */
function LineHandles({ item }: { item: Item }) {
  const k = useBoard((s) => s.view.k);
  const { pts } = lineDrawing(item);
  const elbow = item.data.route === 'elbow';
  const bent = Array.isArray(item.data.bends) && item.data.bends.length >= 2;
  const out: ReactNode[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    if (Math.hypot(q.x - p.x, q.y - p.y) * k < (elbow ? 30 : 40)) continue;
    const horizontal = Math.abs(p.y - q.y) < 0.5;
    out.push(
      <i
        key={`s${i}`}
        className={cx('handle seg', elbow && (horizontal ? 'seg-h' : 'seg-v'))}
        data-handle={`seg-${i}`}
        style={{ left: (p.x + q.x) / 2, top: (p.y + q.y) / 2 }}
      />,
    );
  }
  if (!elbow && bent) {
    for (let i = 1; i + 1 < pts.length; i++) out.push(<i key={`b${i}`} className="handle bend" data-handle={`bend-${i}`} style={{ left: pts[i].x, top: pts[i].y }} />);
  }
  return <>{out}</>;
}

/** Etikett über einem Element: Art aus der Team-Struktur und Status – so sieht man auf einen Blick, was was ist. */
/** Kleiner Hinweis am Element, wenn der Prüfvermerk älter ist als die Frist des Teams (Einstellungen → Struktur). */
function OldMark({ at }: { at: number }) {
  const { t } = useTranslation('items');
  const structure = useTeam((s) => s.structure);
  if (!reviewOverdue(at, structure)) return null;
  return (
    <span className="item-ai old" title={t('badge.old', { count: reviewDaysOf(structure) })}>
      <History size={10} />
    </span>
  );
}

function RoleTag({ item }: { item: Item }) {
  const structure = useTeam((s) => s.structure);
  const kind = findKind(structure, item.data.role);
  const state = findStatus(structure, item.data.state);
  if (!kind && !state) return null;
  return (
    <span className="item-role" style={kind ? { color: ink(kind.color) } : undefined} title={[kind?.name, state?.name].filter(Boolean).join(' · ')}>
      {kind && <KindIcon name={kind.icon} size={11} />}
      {kind && <span>{kind.name}</span>}
      {state && <i className="item-role-state" style={{ background: ink(state.color) }} />}
      {state && <span className="item-role-statename">{state.name}</span>}
    </span>
  );
}

export const ItemView = memo(function ItemView({ id }: { id: string }) {
  const item = useBoard((s) => s.items[id]);
  const selected = useBoard((s) => s.selection.includes(id));
  const single = useBoard((s) => s.selection.length === 1 && s.selection[0] === id);
  const editing = useBoard((s) => s.editingId === id);
  const target = useBoard((s) => s.bindTarget === id);
  const hover = useBoard((s) => s.hover === id);
  // Bewegung (motion.ts): Neues blendet ein, Aufgeräumtes gleitet – nach dem DOM-Commit, vor dem ersten Bild
  useLayoutEffect(() => {
    playEnter(id);
  }, [id]);
  useLayoutEffect(() => {
    if (item) playGlide(id);
  }, [id, item]);
  if (!item) return null;
  return <ItemShell item={item} selected={selected} single={single} editing={editing} target={target} hover={hover} />;
});
