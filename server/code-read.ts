// Code lesen: die reine Auswertung eines Repos – ohne Netz und Datenbank.
// Aus den Dateien entsteht der Graph: welche Datei welche benutzt, welche Funktionen, Methoden, Schnittstellen und
// Tabellen es gibt. Dazu das, was der Code über sich selbst sagt: der Kommentar über einer Funktion oder Klasse, der
// Kommentar am Anfang einer Datei, die README eines Ordners und die Beschreibung eines Pakets. Nichts davon erfindet
// Incuzio – steht im Code nichts, bleibt die Beschreibung leer.
// TypeScript und JavaScript liest ein richtiger Parser (@babel/parser); scheitert er an einer Datei, greifen die
// Suchmuster von früher. Alle anderen Sprachen werden mit Suchmustern gelesen.
// Der Code stammt aus fremden Repos und wird im einen Prozess für alle Teams gelesen. Deshalb hat der Parser eine
// Zeitgrenze, und Kommentare, README-Zeilen und Pfade von Schnittstellen werden gekürzt, bevor ein Suchmuster sie liest.
// Aus demselben Grund haben Namen, Konstanten und Tabellen Obergrenzen, und kein Suchmuster darf an einer Datei länger
// rechnen, als sie lang ist (keine Muster, die bei offenen Klammern oder langen Lücken jede Aufteilung durchprobieren).
import vm from 'node:vm';
import { parse } from '@babel/parser';
import type { ParserOptions, ParserPlugin } from '@babel/parser';
import { hiddenPath } from './github.ts';
import type { CodeDescFrom, CodeFileRole, CodeRoute, CodeSymbol, CodeTable } from '../shared/types.ts';

/**
 * Fassung des gespeicherten Graphen. Karten einer älteren Fassung liest Incuzio beim nächsten Ansehen von selbst neu ein –
 * die Zahl steigt deshalb auch dann, wenn der Leser dieselben Dateien anders liest (3: Präfix je App, gekürzte Namen).
 */
export const GRAPH_V = 3;

export interface GraphFile {
  path: string; lang: string; lines: number; imports: string[]; packages: string[]; symbols: CodeSymbol[]; routes: CodeRoute[];
  /** Was die Datei über sich sagt: der Kommentar am Anfang, sonst der über ihrer wichtigsten Klasse oder Funktion */
  doc?: string;
}
/** Was ein Ordner über sich sagt: Paketname (pkg) und -beschreibung (pd), der erste Absatz seiner README (rd), die Zeile über ihn in der README einen Ordner höher (ld) */
export interface DirNote { pkg?: string; pd?: string; rd?: string; ld?: string }
export interface CodeGraph {
  v?: number; files: GraphFile[]; tables: CodeTable[]; skipped: number;
  /** Ordner mit Beschreibung ('' = das Repo selbst) */
  dirs?: Record<string, DirNote>;
  /** Ordner, die ein eigenes Paket sind (mit package.json, pyproject.toml, Cargo.toml, go.mod …) */
  roots?: string[];
  /** So viele TypeScript- und JavaScript-Dateien wurden wegen der Zeitgrenze des Parsers nur mit Suchmustern gelesen (ohne Methoden, Kommentare, NestJS-Schnittstellen) */
  rough?: number;
}
/** Eine Datei, die kein Code ist, aber etwas über einen Ordner sagt: README oder Paket-Datei */
export interface CodeExtra { path: string; text: string }

const LANG: Record<string, string> = {
  ts: 'ts', tsx: 'ts', mts: 'ts', cts: 'ts', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', vue: 'js', svelte: 'js',
  py: 'py', gd: 'gd', cs: 'cs', go: 'go', rs: 'rs', lua: 'lua', sql: 'sql', prisma: 'prisma',
};
const SKIP_DIR = /(^|\/)(node_modules|dist|build|out|vendor|coverage|target|bin|obj|__pycache__|\.next|\.nuxt|\.godot|\.venv|venv|Library|Temp)\//;
const SYMBOL_MAX = 200;
/**
 * So lang wird der Name einer Funktion, Klasse oder Methode höchstens. Er steht im Graphen an jeder Methode der Klasse und an
 * jeder Schnittstelle der Methode – ein einziger Name von 300.000 Zeichen wurde so zu über 100 MB.
 */
const NAME_MAX = 120;
/** Wo ein Text nach n Zeichen gekürzt wird: eine Stelle früher, wenn dort ein Zeichenpaar (Emoji, 𝐀) beginnt – sonst bliebe eine halbe Hälfte stehen */
const cutAt = (s: string, n: number) => {
  const c = s.charCodeAt(n - 1);
  return c >= 0xd800 && c <= 0xdbff ? n - 1 : n;
};
const cutName = (s: string) => (s.length <= NAME_MAX ? s : `${s.slice(0, cutAt(s, NAME_MAX))}…`);

/** Pfade, die länger oder tiefer sind, gibt es in echten Repos nicht – sie werden nicht eingelesen (sonst kostet jeder Ordner-Schritt Zeit und Speicher). */
export const PATH_MAX = 400;
export const DEPTH_MAX = 40;
export const pathOk = (p: string) => p.length <= PATH_MAX && p.split('/').length <= DEPTH_MAX;

export const extOf = (p: string) => (/\.([A-Za-z0-9]+)$/.exec(p)?.[1] ?? '').toLowerCase();
export const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
/** Die Sprache einer Datei. Nur eigene Einträge von LANG zählen – eine Datei „x.constructor“ träfe sonst ein geerbtes Mitglied. */
const langOf = (path: string): string | undefined => {
  const ext = extOf(path);
  return Object.hasOwn(LANG, ext) ? LANG[ext] : undefined;
};

/** Soll diese Datei ausgewertet werden? (Code in einer bekannten Sprache, nicht erzeugt, kein Geheimnis) */
export function analyzable(path: string): boolean {
  return !!langOf(path) && !SKIP_DIR.test(`${path}`) && !hiddenPath(path) && !/\.min\.(js|css)$|\.d\.ts$|\.bundle\.js$/.test(path);
}

const README = /^readme(\.(md|mdx|markdown|txt|rst))?$/i;
const MANIFEST = /^(package\.json|pyproject\.toml|cargo\.toml|go\.mod|project\.godot|composer\.json|pubspec\.ya?ml)$|\.csproj$/i;

/** Sagt diese Datei etwas über ihren Ordner? (README oder Paket-Datei, nicht in erzeugten oder fremden Ordnern) */
export function describesFolder(path: string): boolean {
  const name = baseOf(path);
  return (README.test(name) || MANIFEST.test(name)) && !SKIP_DIR.test(path) && !hiddenPath(path);
}

function joinPath(base: string, rel: string): string {
  const out: string[] = base ? base.split('/') : [];
  for (const part of rel.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

// ───────── Kommentare zu Beschreibungen machen ─────────

const DIRECTIVE = /^(eslint|@ts-|ts-(ignore|expect|nocheck)|prettier-|istanbul|c8\s|v8\s|biome-|globals?\s|jshint|jslint|@jest|@vitest|@flow|noinspection|#?region\b|#?endregion\b|sourceMappingURL|type:\s*ignore|noqa|pylint:|mypy:|fmt:|nolint|todo\b|fixme\b)/i;
const LICENSE = /copyright|\(c\)\s*\d{4}|licen[cs]ed? |spdx-|all rights reserved|auto-?generated|generated by|do not edit|nicht bearbeiten|automatisch erzeugt/i;
const RULER = /^[\s\-=_*#~─━═╌┄·•.+<>|/\\]*$/;
// Eine Überschrift zwischen Linien (─── Titel ───): vorn und hinten je drei Linienzeichen. Bewusst zwei kurze Prüfungen
// statt eines Musters mit „.*“ in der Mitte – das probierte bei einer langen Zeile alle Aufteilungen durch (Länge hoch drei).
const BANNER_EDGE = /^[─━═\-=*#~]{3}$/;
const isBanner = (l: string) => l.length >= 6 && BANNER_EDGE.test(l.slice(0, 3)) && BANNER_EDGE.test(l.slice(-3)) && !/[\p{Zl}\p{Zp}]/u.test(l);
/** So viel von einem Kommentar wird höchstens gelesen – heraus kommen ohnehin nur ein paar hundert Zeichen */
const DOC_IN = 4000;

const clip = (text: string, max: number) => {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(' ', max - 1);
  return `${text.slice(0, cut > max * 0.6 ? cut : max - 1).replace(/[\s,;:–-]+$/, '')}…`;
};

/**
 * Macht aus dem Text eines Kommentars eine kurze Beschreibung. Leer, wenn er nichts über den Code sagt: eine Trennlinie,
 * eine Überschrift zwischen Abschnitten oder eine Anweisung an ein Werkzeug (eslint-disable, @ts-ignore …).
 */
export function cleanDoc(raw: string, max = 280): string {
  const out: string[] = [];
  for (const line of raw.slice(0, DOC_IN).replace(/\r/g, '').split('\n')) {
    const l = line.replace(/^(?:\/+!?)?\s*(?:\*+(?=\s|$))?\s?/, '').trim();
    if (/^@[a-zA-Z]/.test(l)) break; // ab hier Angaben wie @param und @returns
    if (RULER.test(l) || isBanner(l)) continue;
    out.push(l);
  }
  // {@link X} wird zu X; die Backticks um Code (`GET /x`) fallen weg – übrig bleibt lesbarer Text
  const text = out.join(' ').replace(/\{@link(?:code|plain)?\s+([^}\s|]+)(?:[\s|][^}]*)?\}/g, '$1').replace(/`+/g, '').replace(/\s+/g, ' ').trim();
  if (!text || DIRECTIVE.test(text) || (text.match(/\p{L}/gu)?.length ?? 0) < 3) return '';
  return clip(text, max);
}

/**
 * Schneidet das Ende eines Block-Kommentars ab: die Sterne, den Schrägstrich und den Leerraum dahinter – wie
 * `.replace(/\*+\/\s*$/, '')`, aber von hinten gelesen. Das Muster probierte in einer langen Kette von Sternen an jeder
 * Stelle die ganze restliche Kette durch (Länge zum Quadrat).
 */
function cutBlockEnd(s: string): string {
  let e = s.length;
  while (e > 0 && /\s/.test(s[e - 1])) e--;
  if (e < 2 || s[e - 1] !== '/' || s[e - 2] !== '*') return s;
  e -= 2;
  while (e > 0 && s[e - 1] === '*') e--;
  return s.slice(0, e);
}

/** Der Kommentar direkt über einer Zeile (für Sprachen ohne Parser): zusammenhängende Kommentarzeilen oder ein Block, der dort endet. */
function docAbove(lines: string[], i: number, mark: RegExp): string {
  let j = i - 1;
  while (j >= 0 && /^\s*(@[\w.]|\[[\w(]|#\[)/.test(lines[j])) j--; // Dekoratoren und Attribute zwischen Kommentar und Deklaration
  if (j < 0) return '';
  // Angaben in einem Tag reichen nur bis zur nächsten spitzen Klammer ([^<>]) – sonst liefe jedes offene „<see“ bis ans Textende.
  // Deshalb wird ein Tag mit „<“ in einer Angabe (<see cref="List<T>"/>) nicht erkannt und bleibt roh stehen – das ist selten.
  const tags = (s: string) => s.replace(/<\/?(summary|remarks|para|returns|value|example|c|code|see\b[^<>]*|paramref\b[^<>]*|param\b[^<>]*|typeparam\b[^<>]*)\s*\/?>/gi, ' ');
  if (/\*\/\s*$/.test(lines[j])) {
    const part: string[] = [];
    for (let k = j; k >= 0 && k > j - 40; k--) {
      part.unshift(lines[k]);
      if (lines[k].includes('/*')) return cleanDoc(cutBlockEnd(part.join('\n').replace(/^[\s\S]*?\/\*+/, '')));
    }
    return '';
  }
  const part: string[] = []; // von unten nach oben gesammelt, am Ende gedreht (vorn einfügen kostet bei vielen Zeilen jedes Mal die ganze Liste)
  for (; j >= 0 && mark.test(lines[j]); j--) part.push(lines[j].replace(mark, ''));
  return part.length ? cleanDoc(tags(part.reverse().join('\n').slice(0, DOC_IN))) : '';
}

/** Der Kommentar ganz oben in einer Datei (für Sprachen ohne Parser) – nicht, wenn es ein Lizenz- oder „erzeugt“-Hinweis ist. */
function docOnTop(lines: string[], mark: RegExp): string {
  let i = 0;
  while (i < lines.length && (!lines[i].trim() || lines[i].startsWith('#!'))) i++;
  let text = '';
  if (/^\s*\/\*/.test(lines[i] ?? '')) {
    const part: string[] = [];
    for (let k = i; k < lines.length && k < i + 40; k++) {
      part.push(lines[k]);
      if (lines[k].includes('*/')) break;
    }
    text = cleanDoc(part.join('\n').replace(/^\s*\/\*+/, '').slice(0, DOC_IN).replace(/\*+\/[\s\S]*$/, ''), 400);
  } else {
    const part: string[] = [];
    for (; i < lines.length && mark.test(lines[i]); i++) part.push(lines[i].replace(mark, ''));
    text = cleanDoc(part.join('\n'), 400);
  }
  return LICENSE.test(text) ? '' : text;
}

const HASH = /^\s*#+(?!!)\s?/;
const SLASH = /^\s*\/\/+!?\s?/;
const DASH = /^\s*--+(?!\[)\s?/;

// ───────── TypeScript und JavaScript: mit dem Parser ─────────

/* eslint-disable @typescript-eslint/no-explicit-any -- der Syntaxbaum wird nur gelesen; seine vielen Knotenarten einzeln zu typisieren, brächte hier nichts */
type Node = { type: string; start: number; end: number; loc: { start: { line: number }; end: { line: number } }; [key: string]: any };

const JS_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte'];
const PARSEABLE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TS_FILE = /\.(ts|tsx|mts|cts)$/;
const UI_FILE = /\.(tsx|jsx|vue|svelte)$/;

/** So lange darf der Parser an einer Datei rechnen. Echte Dateien brauchen einen Bruchteil davon (150 KB: rund 15 ms). */
export const PARSE_MS = 1000;
/**
 * Kein Zähler, sondern ein Vielfaches der Grenze: Hat der Parser in einem Einlese-Lauf so viel Rechenzeit verbraucht
 * (eine Zeitüberschreitung mit echtem Rechnen zählt eine ganze Grenze, Dateien, die für ihre Größe auffällig lange
 * brauchen, zählen anteilig), wird er nicht mehr versucht – der Rest des Repos wird mit Suchmustern gelesen.
 */
const PARSE_TIMEOUTS = 3;
/**
 * Das ist der Zähler: So viele Zeitüberschreitungen nimmt ein Lauf höchstens hin, auch wenn sie nicht voll zählen. Auf
 * einer ausgelasteten Maschine läuft die Uhr ab, ohne dass der Parser viel gerechnet hat – der Lauf soll trotzdem enden.
 */
const PARSE_STALLS = 20;
/** Läuft die Uhr ab, ohne dass der Parser viel gerechnet hat, bekommt dieselbe Datei einen zweiten Versuch mit dieser vielfachen Grenze */
const PARSE_RETRY = 5;
/**
 * So viele zweite Versuche gibt es in einem Lauf höchstens – gezählt wird jeder, auch einer, der gelingt. Jeder hält den
 * Server am Stück auf (bis zu fünf Sekunden). Das Zeitkonto bremst das nicht: Unter Last bekommt ein Versuch wenig
 * Rechenzeit, und gebucht wird nur die.
 */
const RETRIES = 2;
/**
 * So ungenau kann die Rechenzeit gemessen sein (ms): Windows zählt sie in Schritten von 15,6 ms – für 50 ms Rechnen
 * meldet es zwischen 0 und 94 ms. Im Zweifel zählt eine Zeitüberschreitung deshalb voll.
 */
const CPU_GRAIN = 50;
/**
 * Die Konten eines Einlese-Laufs. Für den Parser: `ms` ist die Grenze je Datei, `slow` die Rechenzeit, die bisher in
 * auffällig langsamen Dateien verging, `timeouts` die Zahl der Zeitüberschreitungen, `rough` die Zahl der Dateien, die
 * deshalb nur mit Suchmustern gelesen wurden. Dazu: wie viele Konstanten der Lauf schon gemerkt (`consts`) und wie viele
 * Namen er beim Einsetzen schon aufgelöst hat (`fills`), und wie viele zweite Versuche der Parser schon bekommen hat (`retries`).
 */
interface ParseBudget { ms: number; slow: number; timeouts: number; rough: number; consts: number; fills: number; retries: number }
/** Ist der Parser für den Rest des Laufs abgeschaltet? */
const parserOff = (b: ParseBudget) => b.slow >= PARSE_TIMEOUTS * b.ms || b.timeouts >= PARSE_STALLS;

// Der Parser rechnet am Stück und kann bei eigens gebautem (gültigem!) Code beliebig lange brauchen. Abbrechen lässt
// sich laufender Code nur über node:vm – deshalb wird parse() von dort aus aufgerufen, mit Zeitgrenze.
const parseBox: { parse: typeof parse; text: string; options: ParserOptions | null } = { parse, text: '', options: null };
vm.createContext(parseBox);
const parseCall = new vm.Script('parse(text, options)');

function parseJs(path: string, text: string, budget: ParseBudget): Node | null {
  if (!PARSEABLE.test(path)) return null;
  if (parserOff(budget)) {
    budget.rough++;
    return null;
  }
  const ts = TS_FILE.test(path);
  const plugins: ParserPlugin[] = ['decorators-legacy'];
  if (ts) plugins.push('typescript');
  if (!ts || path.endsWith('.tsx')) plugins.push('jsx');
  const options: ParserOptions = {
    sourceType: ts ? 'module' : 'unambiguous', errorRecovery: true, locations: true, plugins,
    allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, allowUndeclaredExports: true, allowSuperOutsideMethod: true, allowNewTargetOutsideFunction: true,
  };
  /** Ein Versuch mit dieser Grenze. `wall` ist die Uhrzeit, `busy` die Rechenzeit dieses Prozesses in der Zeit (ms). */
  const run = (ms: number) => {
    const start = performance.now();
    const cpu = process.cpuUsage();
    let ast: Node | null = null;
    let timedOut = false;
    try {
      parseBox.text = text;
      parseBox.options = options;
      ast = parseCall.runInContext(parseBox, { timeout: ms }) as unknown as Node;
    } catch (err) {
      timedOut = (err as { code?: string } | null)?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT';
    } finally {
      parseBox.text = '';
      parseBox.options = null;
    }
    const wall = performance.now() - start;
    const used = process.cpuUsage(cpu);
    return { ast, timedOut, wall, busy: Math.min((used.user + used.system) / 1000, wall) };
  };
  // Aufs Zeitkonto geht die Rechenzeit dieses Prozesses, nicht die Uhrzeit: Teilt er sich den Rechner gerade mit
  // anderen, brauchen auch gewöhnliche Dateien lange – das darf den Parser nicht für das ganze Repo abschalten.
  // Was die Größe der Datei erklärt: ein Zwanzigstel der Grenze und noch einmal so viel je 50.000 Zeichen, höchstens ein
  // Viertel (gewöhnliche Dateien brauchen davon weniger als ein Drittel). Was darüber hinausgeht, zählt – so halten auch
  // viele kleine Dateien, die weit unter der Grenze bleiben, den Server nicht beliebig lange auf.
  const fair = Math.min(budget.ms / 4, budget.ms / 20 + (text.length * budget.ms) / 1_000_000);
  const extra = (busy: number) => (busy > fair ? Math.min(busy, budget.ms) - fair : 0);
  /** Lief die Uhr ab, ohne dass in der Zeit wirklich gerechnet wurde? (weniger als die Hälfte, mit Spielraum für die Messung) */
  const idle = (r: { busy: number; wall: number }) => r.busy + CPU_GRAIN < r.wall / 2;
  let r = run(budget.ms);
  if (r.timedOut && idle(r) && budget.retries < RETRIES) {
    // Der Prozess hat sich den Rechner geteilt: Die Datei ist nicht schwer, sie kam nur nicht dran. Einmal mit längerer
    // Grenze neu versuchen, statt sie gleich nur mit Suchmustern zu lesen. Eine Datei, an der der Parser wirklich rechnet,
    // bekommt keinen zweiten Versuch. Scheitert auch der zweite, zählt er wie eine gewöhnliche Zeitüberschreitung. Nach
    // RETRIES zweiten Versuchen – gelungen oder nicht – gibt es in diesem Lauf keinen mehr.
    budget.slow += extra(r.busy);
    budget.retries++;
    r = run(budget.ms * PARSE_RETRY);
  }
  if (r.timedOut) {
    budget.timeouts++;
    budget.rough++;
  }
  // Eine Zeitüberschreitung zählt voll, wenn in der Zeit auch wirklich gerechnet wurde. Sonst zählt nur, was über das hinausgeht, was die Größe erklärt.
  if (r.timedOut && !idle(r)) budget.slow += budget.ms;
  else budget.slow += extra(r.busy);
  return r.ast;
}

/** Platzhalter für einen Namen, dessen Wert erst feststeht, wenn alle Dateien gelesen sind (z. B. FACH_PFADE.vormerkungen) */
const REF = (name: string) => `\u0001${name}\u0002`;
const RX_REF = /\u0001([^\u0002]+)\u0002/g;
/** Trennt bei einer Schnittstelle den Pfad der Klasse vom Pfad der Methode */
const SEP = '\u0000';
/** So lang wird der Pfad einer Schnittstelle höchstens – und jeder Text, der beim Einsetzen von Konstanten in ihn fließt */
const ROUTE_MAX = 300;
/** So viele Namen werden beim Einsetzen je Datei höchstens aufgelöst */
const FILL_MAX = 4000;
/**
 * … und so viele in einem ganzen Einlese-Lauf. Jede Datei löst ihre Namen für sich auf (ihre eigenen Konstanten gehen
 * vor); ohne diese Grenze kosteten 400 Start-Dateien mit eigens gebauten Präfixen 50 Sekunden.
 */
const FILLS_MAX = 100_000;
/** So viele Konstanten merkt sich ein Einlese-Lauf höchstens, über alle Dateien */
const CONSTS_MAX = 200_000;
/** … und so viele eine einzelne Datei */
const CONSTS_PER_FILE = 4000;
/** Kürzt einen Pfad auf ROUTE_MAX Zeichen, ohne einen Platzhalter zu zerschneiden */
const cutPath = (s: string): string => {
  if (s.length <= ROUTE_MAX) return s;
  const head = s.slice(0, cutAt(s, ROUTE_MAX));
  const open = head.lastIndexOf('\u0001');
  return `${open > head.lastIndexOf('\u0002') ? head.slice(0, open) : head}…`;
};

const HTTP: Record<string, string> = { Get: 'GET', Post: 'POST', Put: 'PUT', Patch: 'PATCH', Delete: 'DELETE', All: 'ALL', Head: 'HEAD', Options: 'OPTIONS' };
const CONTROLLER = /^(Controller|JsonController|RestController|Route)$/;

const unwrap = (n: Node | null | undefined): Node | null => {
  let x = n ?? null;
  for (let i = 0; x && i < 6; i++) {
    if (/^(TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|ParenthesizedExpression|TSTypeAssertion)$/.test(x.type)) x = x.expression;
    else if (x.type === 'CallExpression' && memberName(x.callee) === 'Object.freeze') x = x.arguments[0] ?? null;
    else break;
  }
  return x;
};
const isFn = (n: Node | null | undefined) => !!n && (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression');

/** `A`, `A.b`, `A.b.c` als Text – null, wenn es kein einfacher Name ist. Ohne Rekursion: Eine Kette a.a.a.… kann beliebig lang sein. */
function memberName(n: Node | null | undefined): string | null {
  const parts: string[] = [];
  let x = n;
  while (x && (x.type === 'MemberExpression' || x.type === 'OptionalMemberExpression')) {
    const prop = !x.computed && x.property?.type === 'Identifier' ? x.property.name : x.property?.type === 'StringLiteral' ? x.property.value : null;
    if (!prop) return null;
    parts.push(prop);
    x = x.object;
  }
  if (!x || x.type !== 'Identifier' || !x.name) return null;
  parts.push(x.name);
  return parts.reverse().join('.');
}

/** Ein Text, der schon im Code steht: 'x', `x`, 'a' + B, `${A}/x`. Namen werden zu Platzhaltern. null = kein Text. */
function textOf(n: Node | null | undefined): string | null {
  const x = unwrap(n);
  if (!x) return null;
  if (x.type === 'StringLiteral') return x.value;
  if (x.type === 'TemplateLiteral') {
    let out = '';
    for (let i = 0; i < x.quasis.length; i++) {
      out += x.quasis[i].value.cooked ?? '';
      if (i < x.expressions.length) {
        const name = memberName(unwrap(x.expressions[i]));
        if (!name) return null;
        out += REF(name);
      }
    }
    return out;
  }
  if (x.type === 'BinaryExpression' && x.operator === '+') {
    const a = textOf(x.left);
    const b = textOf(x.right);
    return a != null && b != null ? a + b : null;
  }
  return null;
}

/** Der Pfad in einem Dekorator wie @Get('…'): Text, Name (Platzhalter), Liste (der erste) oder { path: … } */
function pathOf(n: Node | null | undefined): string {
  const x = unwrap(n);
  if (!x) return '';
  const text = textOf(x);
  if (text != null) return text;
  const name = memberName(x);
  if (name) return REF(name);
  if (x.type === 'ArrayExpression') return pathOf(x.elements[0]);
  if (x.type === 'ObjectExpression') {
    const p = x.properties.find((q: Node) => q.type === 'ObjectProperty' && !q.computed && (q.key.name ?? q.key.value) === 'path');
    return p ? pathOf(p.value) : '';
  }
  return '{…}';
}

const decoratorName = (d: Node): string => {
  const e = d.expression;
  const callee = e?.type === 'CallExpression' ? e.callee : e;
  return callee?.type === 'Identifier' ? callee.name : callee?.type === 'MemberExpression' && callee.property?.type === 'Identifier' ? callee.property.name : '';
};
const decoratorArg = (d: Node): Node | undefined => (d.expression?.type === 'CallExpression' ? d.expression.arguments[0] : undefined);

interface JsRead {
  symbols: CodeSymbol[];
  doc: string;
  /** Texte mit Namen: NAME oder NAME.schluessel → Wert (kann selbst Platzhalter enthalten) */
  consts: Map<string, string>;
  /** Schnittstellen aus Dekoratoren; der Pfad enthält noch Platzhalter und den Trenner zwischen Klasse und Methode */
  routes: CodeRoute[];
  /** Das Argument von app.setGlobalPrefix(…) als Pfad (Text oder Platzhalter) – gilt für die Dekorator-Schnittstellen dieser App */
  prefix: string;
}

/**
 * Das erste Argument des ersten Aufrufs `….setGlobalPrefix(…)` in der Datei – gelesen wie der Pfad in einem Dekorator:
 * Text bleibt Text, ein Name wird zum Platzhalter, alles andere zu „{…}“. Der Aufruf steht meist tief in einer Funktion,
 * deshalb wird der ganze Baum durchsucht (ohne Rekursion). Kommentare und Texte zählen so von selbst nicht mit.
 */
function globalPrefix(ast: Node): string {
  let call: Node | null = null;
  const todo: unknown[] = [ast.program];
  while (todo.length) {
    const n = todo.pop();
    if (Array.isArray(n)) {
      for (const x of n) if (x && typeof x === 'object') todo.push(x);
      continue;
    }
    const node = n as Node;
    if (typeof node.type !== 'string') continue;
    if ((node.type === 'CallExpression' || node.type === 'OptionalCallExpression') && (node.callee?.type === 'MemberExpression' || node.callee?.type === 'OptionalMemberExpression')
      && !node.callee.computed && node.callee.property?.name === 'setGlobalPrefix' && (!call || node.start < call.start)) call = node;
    for (const key in node) {
      const child = node[key];
      if (child && typeof child === 'object' && key !== 'loc' && !key.endsWith('Comments')) todo.push(child);
    }
  }
  return call ? cutPath(pathOf(call.arguments?.[0])) : '';
}

function readJs(path: string, text: string, budget: ParseBudget): JsRead | null {
  const ast = parseJs(path, text, budget);
  if (!ast?.program) return null;
  const ui = UI_FILE.test(path);
  const body: Node[] = ast.program.body ?? [];
  const symbols: CodeSymbol[] = [];
  const hidden = new Map<string, CodeSymbol>();
  const exportedLater = new Set<string>();
  const routes: CodeRoute[] = [];
  const consts = new Map<string, string>();
  const seen = new Set<string>();

  /** Steht der Kommentar allein auf seiner Zeile? Rückwärts bis zum Zeilenanfang – ohne die Zeile für jeden Kommentar neu auszuschneiden. */
  const ownLine = (c: Node) => {
    for (let i = c.start - 1; i >= 0; i--) {
      const ch = text[i];
      if (ch === '\n') return true;
      if (ch !== ' ' && ch !== '\t') return false;
    }
    return true;
  };
  /** Der Kommentar direkt über einer Deklaration (bei `export …` hängt er am äußeren Knoten) */
  const docOf = (...nodes: (Node | null | undefined)[]): string => {
    const real = nodes.filter((n): n is Node => !!n);
    const comments: Node[] | undefined = real.find((n) => n.leadingComments?.length)?.leadingComments;
    if (!comments?.length) return '';
    const startLine = Math.min(...real.map((n) => n.loc.start.line));
    let i = comments.length - 1;
    if (comments[i].loc.end.line < startLine - 1) return ''; // eine Leerzeile dazwischen: gehört nicht dazu
    if (comments[i].type === 'CommentBlock') return ownLine(comments[i]) ? cleanDoc(comments[i].value) : '';
    const run = [comments[i].value as string];
    while (i > 0 && comments[i - 1].type === 'CommentLine' && comments[i - 1].loc.end.line === comments[i].loc.start.line - 1) run.push(comments[--i].value);
    return ownLine(comments[i]) ? cleanDoc(run.reverse().join('\n')) : '';
  };
  const add = (name: string, kind: CodeSymbol['kind'], line: number, exported: boolean, doc: string, parent?: string): CodeSymbol => {
    const s: CodeSymbol = { name: cutName(name), kind, line, exported };
    if (parent) s.parent = cutName(parent);
    if (doc) s.doc = doc;
    if (symbols.length < SYMBOL_MAX) symbols.push(s);
    return s;
  };
  const constsOf = (name: string, init: Node | null, depth = 0) => {
    if (consts.size > CONSTS_PER_FILE || !init) return;
    const value = textOf(init);
    if (value != null) {
      if (value.length <= ROUTE_MAX) consts.set(name, value);
    } else if (init.type === 'ObjectExpression' && depth < 3) {
      for (const p of init.properties as Node[]) {
        if (p.type !== 'ObjectProperty' || p.computed) continue;
        const key = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : null;
        if (key) constsOf(`${name}.${key}`, unwrap(p.value), depth + 1);
      }
    }
  };
  const readClass = (cls: Node, outer: Node, exported: boolean) => {
    const name: string | undefined = cls.id?.name;
    if (!name) return;
    add(name, 'class', cls.id.loc.start.line, exported, docOf(outer, cls));
    const ctrl = (cls.decorators as Node[] | undefined)?.find((d) => CONTROLLER.test(decoratorName(d)));
    const base = ctrl ? cutPath(pathOf(decoratorArg(ctrl))) : null;
    const done = new Set<string>();
    for (const m of (cls.body?.body ?? []) as Node[]) {
      const method = m.type === 'ClassMethod' || m.type === 'ClassPrivateMethod' || m.type === 'TSDeclareMethod' || (/^Class(Private|Accessor)?Property$/.test(m.type) && isFn(unwrap(m.value)));
      if (!method || m.kind === 'constructor' || m.kind === 'set' || m.computed) continue;
      const key: Node | undefined = m.key;
      const mname: string | null = key?.type === 'Identifier' ? key.name : key?.type === 'PrivateName' ? `#${key.id.name}` : key?.type === 'StringLiteral' ? key.value : null;
      if (!mname || done.has(mname)) continue; // Überladungen nur einmal
      done.add(mname);
      const closed = m.type.includes('Private') || m.accessibility === 'private' || m.accessibility === 'protected';
      const doc = docOf(m);
      add(mname, 'method', (key?.loc ?? m.loc).start.line, !closed, doc, name);
      if (base == null) continue;
      for (const d of (m.decorators ?? []) as Node[]) {
        const deco = decoratorName(d);
        const verb = Object.hasOwn(HTTP, deco) ? HTTP[deco] : undefined; // nur eigene Einträge: @constructor() ist kein Verb
        if (!verb || routes.length >= 400) continue;
        const r: CodeRoute = { method: verb, path: `${base}${SEP}${cutPath(pathOf(decoratorArg(d)))}`, line: d.loc.start.line, name: cutName(mname) };
        if (doc) r.doc = doc;
        routes.push(r);
      }
    }
  };

  for (const st of body) {
    let d = st;
    let exported = false;
    if (st.type === 'ExportNamedDeclaration') {
      if (!st.declaration) {
        if (!st.source) for (const sp of (st.specifiers ?? []) as Node[]) if (sp.local?.name) exportedLater.add(sp.local.name);
        continue;
      }
      d = st.declaration;
      exported = true;
    } else if (st.type === 'ExportDefaultDeclaration') {
      d = st.declaration;
      exported = true;
      if (d?.type === 'Identifier') { exportedLater.add(d.name); continue; }
    }
    if (!d) continue;
    const comp = (name: string): CodeSymbol['kind'] => (ui && /^[A-Z]/.test(name) ? 'component' : 'function');
    if (d.type === 'FunctionDeclaration' || d.type === 'TSDeclareFunction') {
      const name: string | undefined = d.id?.name;
      if (name && !seen.has(name)) { seen.add(name); add(name, comp(name), d.id.loc.start.line, exported, docOf(st, d)); }
    } else if (d.type === 'ClassDeclaration') {
      readClass(d, st, exported);
    } else if (d.type === 'VariableDeclaration') {
      for (const v of d.declarations as Node[]) {
        if (v.id?.type !== 'Identifier') continue;
        const name: string = v.id.name;
        const init = unwrap(v.init);
        constsOf(name, init);
        const line = v.id.loc.start.line;
        const doc = docOf(st, d, v);
        // Eine Funktion – oder in der Oberfläche ein Bauteil, das in memo(…), forwardRef(…) o. Ä. steckt
        const fn = isFn(init) || (ui && /^[A-Z]/.test(name) && init?.type === 'CallExpression' && (init.arguments as Node[]).some((a) => isFn(unwrap(a))));
        if (fn) add(name, comp(name), line, exported, doc);
        else if (exported) add(name, 'const', line, true, doc);
        else hidden.set(name, { name: cutName(name), kind: 'const', line, exported: true, ...(doc && { doc }) });
      }
    } else if (d.type === 'TSInterfaceDeclaration' || d.type === 'TSTypeAliasDeclaration' || d.type === 'TSEnumDeclaration') {
      const name: string | undefined = d.id?.name;
      if (!name) continue;
      if (d.type === 'TSEnumDeclaration') {
        for (const m of (d.body?.members ?? d.members ?? []) as Node[]) {
          const key = m.id?.type === 'Identifier' ? m.id.name : m.id?.type === 'StringLiteral' ? m.id.value : null;
          const value = textOf(m.initializer);
          if (key && value != null && value.length <= ROUTE_MAX && consts.size <= CONSTS_PER_FILE) consts.set(`${name}.${key}`, value); // dieselben Grenzen wie in constsOf
        }
      }
      const doc = docOf(st, d);
      if (exported) add(name, 'type', d.id.loc.start.line, true, doc);
      else hidden.set(name, { name: cutName(name), kind: 'type', line: d.id.loc.start.line, exported: true, ...(doc && { doc }) });
    }
  }
  // `export { a, b }` am Ende der Datei: Was dort steht, gilt als exportiert
  for (const name of exportedLater) {
    const shown = cutName(name);
    const s = symbols.find((x) => x.name === shown && !x.parent);
    if (s) s.exported = true;
    else if (hidden.has(name) && symbols.length < SYMBOL_MAX) symbols.push(hidden.get(name)!);
  }
  symbols.sort((a, b) => a.line - b.line);

  return { symbols, doc: fileDoc(ast, body, symbols, ownLine), consts, routes, prefix: text.includes('setGlobalPrefix') ? globalPrefix(ast) : '' };
}

/**
 * Was eine Datei über sich sagt: der Kommentar ganz oben (wenn er nicht nur zur ersten Deklaration gehört und kein
 * Lizenzhinweis ist). Sonst der Kommentar über ihrer exportierten Klasse – oder über dem einzigen, was sie exportiert.
 */
function fileDoc(ast: Node, body: Node[], symbols: CodeSymbol[], ownLine: (c: Node) => boolean): string {
  const first = body[0];
  const before = ((ast.comments ?? []) as Node[]).filter((c) => !first || c.start < first.start);
  // Gruppen: ein Block für sich, oder Zeilenkommentare direkt untereinander
  const groups: Node[][] = [];
  for (const c of before) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    if (prev && c.type === 'CommentLine' && prev.type === 'CommentLine' && prev.loc.end.line === c.loc.start.line - 1) last.push(c);
    else groups.push([c]);
  }
  for (const g of groups) {
    if (!ownLine(g[0])) continue;
    const text = cleanDoc(g.map((c) => c.value).join('\n'), 400);
    if (!text || LICENSE.test(text)) continue;
    const touches = !!first && g[g.length - 1].loc.end.line >= first.loc.start.line - 1;
    const plain = !first || first.type === 'ImportDeclaration' || first.type === 'ExpressionStatement' || first.type === 'ExportAllDeclaration' || (first.type === 'ExportNamedDeclaration' && !first.declaration);
    if (touches && !plain) break; // der Kommentar gehört zur ersten Deklaration, nicht zur Datei
    return text;
  }
  const exported = symbols.filter((s) => s.exported && !s.parent);
  const cls = exported.find((s) => (s.kind === 'class' || s.kind === 'component') && s.doc);
  if (cls) return cls.doc!;
  const real = exported.filter((s) => s.kind !== 'type');
  return real.length === 1 ? (real[0].doc ?? '') : '';
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ───────── TypeScript und JavaScript: Abhängigkeiten und der Rückfall auf Suchmuster ─────────

/** Findet zu einem Import die Datei im Repo – oder null, wenn es ein Paket von außen ist. */
function resolveJs(from: string, spec: string, has: (p: string) => boolean): string | null {
  let base: string;
  if (spec.startsWith('.')) base = joinPath(dirOf(from), spec);
  else if (spec.startsWith('@/') || spec.startsWith('~/')) base = `src/${spec.slice(2)}`;
  else return null;
  if (has(base)) return base;
  const bare = base.replace(/\.(js|jsx|mjs|cjs)$/, '');
  for (const stem of bare === base ? [base] : [bare, base]) {
    for (const ext of JS_EXT) if (has(stem + ext)) return stem + ext;
    for (const ext of JS_EXT) if (has(`${stem}/index${ext}`)) return `${stem}/index${ext}`;
  }
  return null;
}

const NODE_BUILTIN = /^(node:|(fs|path|os|http|https|crypto|util|url|zlib|stream|events|child_process|net|assert|buffer|worker_threads|readline|timers|dns|tls)(\/|$))/;
const pkgName = (spec: string) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

const RX_IMPORT_AT = /(?:^|[\n;])[ \t]*(?:import|export)(?=\s)/g;
const RX_IMPORT_STOP = /['"`;]/g;
const RX_IMPORT_CLOSE = /['"\n]/g;
const RX_DYNAMIC = /\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
/** Leerraum, wie `\s` ihn kennt */
const isSpace = (code: number) => code === 32 || (code >= 9 && code <= 13) || (code >= 160 && /\s/.test(String.fromCharCode(code)));

/**
 * Die Pfade hinter `import … from '…'`, `import '…'` und `export … from '…'` – genau das, was früher ein einziges
 * Suchmuster fand: /(?:^|[\n;])[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"\n]+)['"]/g.
 * Das Muster lief aber hinter jedem `import`, dem kein Anführungszeichen folgt, bis ans Ende der Datei (Dateigröße zum
 * Quadrat: 300 KB aus „import“ und Leerzeichen kosteten zwei Minuten). Hier wird jede Stelle der Datei nur einmal
 * angesehen: Wo das nächste Anführungszeichen steht, ob davor „from“ steht und wo der Text endet, wird einmal ermittelt
 * und gilt für alle `import` davor.
 */
export function importSpecs(text: string): string[] {
  const out: string[] = [];
  let stop = -1; // das nächste ' " ` oder ; hinter dem zuletzt geprüften import
  let from = -1; // dazu: wo davor „ from“ beginnt (-1: dort steht keines)
  let close = -1; // dazu: wo der Text in Anführungszeichen endet (-1: nicht auf dieser Zeile, oder er ist leer)
  RX_IMPORT_AT.lastIndex = 0;
  while (RX_IMPORT_AT.exec(text)) {
    const p = RX_IMPORT_AT.lastIndex; // hinter import/export – dort steht Leerraum
    if (stop < p) {
      RX_IMPORT_STOP.lastIndex = p;
      const s = RX_IMPORT_STOP.exec(text);
      if (!s) break; // kein Anführungszeichen mehr bis zum Ende der Datei
      stop = s.index;
      from = close = -1;
      if (s[0] === "'" || s[0] === '"') {
        let e = stop;
        while (e > 0 && isSpace(text.charCodeAt(e - 1))) e--;
        if (e >= 5 && text.startsWith('from', e - 4) && isSpace(text.charCodeAt(e - 5))) from = e - 5;
        RX_IMPORT_CLOSE.lastIndex = stop + 1;
        const c = RX_IMPORT_CLOSE.exec(text);
        if (c && c[0] !== '\n' && c.index > stop + 1) close = c.index;
      }
    }
    if (close < 0) continue;
    // Zwischen import/export und dem Anführungszeichen steht nur Leerraum, nur „type“ – oder etwas, das auf „ from“ endet
    let q = p;
    while (q < stop && isSpace(text.charCodeAt(q))) q++;
    let fits = q === stop || from > p;
    if (!fits && text.startsWith('type', q)) {
      let t = q + 4;
      while (t < stop && isSpace(text.charCodeAt(t))) t++;
      fits = t === stop && t > q + 4;
    }
    if (!fits) continue;
    out.push(text.slice(stop + 1, close));
    RX_IMPORT_AT.lastIndex = close + 1;
  }
  return out;
}
const RX_FN = /^(export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/;
const RX_CLASS = /^(export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/;
const RX_ARROW = /^(export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+?)?=>|[A-Za-z_$][\w$]*\s*=>)/;
const RX_TYPE = /^export\s+(?:declare\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/;
const RX_CONST = /^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/;
const RX_ROUTE = /\b[A-Za-z_$][\w$]*\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`\s]*)['"`]\s*,\s*(?:[\w$.]+(?:\([^)]*\))?\s*,\s*)*(?:async\b|\(|function\b|[\w$.]+\s*\))/;
const RX_PY_ROUTE = /^\s*@[\w.]+\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/;

/** So viele Pakete (JS und Python) und Python-Schnittstellen werden je Datei höchstens aufgenommen */
const PKG_MAX = 200;
const PY_ROUTE_MAX = 400;
/**
 * So viele Dateien des Repos zählen je Datei höchstens als benutzt (in allen Sprachen). Die Karte gibt sie bei jeder Anfrage
 * mit aus: 1700 Dateien, die einander alle importieren, ergaben eine Karte von 41 MB.
 */
const IMPORT_MAX = 300;

/** Was beim Lesen einer JS/TS-Datei anfällt, aber erst mit allen Dateien zusammen aufgelöst werden kann */
interface JsLater { consts: Map<string, string>; routes: CodeRoute[]; prefix: string }

function analyzeJs(path: string, text: string, has: (p: string) => boolean, later: Map<string, JsLater>, budget: ParseBudget): GraphFile {
  const lines = text.split('\n');
  const imports = new Set<string>();
  const packages = new Set<string>();
  const specs = importSpecs(text);
  RX_DYNAMIC.lastIndex = 0;
  for (let m = RX_DYNAMIC.exec(text); m; m = RX_DYNAMIC.exec(text)) specs.push(m[1]);
  for (const spec of specs) {
    const hit = resolveJs(path, spec, has);
    if (hit) {
      if (hit !== path && imports.size < IMPORT_MAX) imports.add(hit);
    } else if (packages.size < PKG_MAX && !spec.startsWith('.') && !NODE_BUILTIN.test(spec) && /^[@\w]/.test(spec)) packages.add(pkgName(spec));
  }
  const ui = UI_FILE.test(path);
  // Scheitert der Parser oder das Durchgehen seines Baums (z. B. Stapelüberlauf bei irrwitzig tiefem Code), bleibt es bei den Suchmustern
  let read: JsRead | null = null;
  try {
    read = readJs(path, text, budget);
  } catch {
    read = null;
  }
  const symbols: CodeSymbol[] = read?.symbols ?? [];
  const routes: CodeRoute[] = [];
  const add = (name: string, kind: CodeSymbol['kind'], line: number, exported: boolean) => {
    if (symbols.length < 120) symbols.push({ name: cutName(name), kind, line, exported });
  };
  lines.forEach((l, i) => {
    if (l.length > 400) return;
    let m: RegExpExecArray | null;
    if (!read) {
      // Der Parser kam mit der Datei nicht zurecht (oder es ist .vue/.svelte): Suchmuster, Zeile für Zeile
      if ((m = RX_FN.exec(l))) add(m[2], ui && /^[A-Z]/.test(m[2]) ? 'component' : 'function', i + 1, !!m[1]);
      else if ((m = RX_CLASS.exec(l))) add(m[2], 'class', i + 1, !!m[1]);
      else if ((m = RX_ARROW.exec(l))) add(m[2], ui && /^[A-Z]/.test(m[2]) ? 'component' : 'function', i + 1, !!m[1]);
      else if ((m = RX_TYPE.exec(l))) add(m[1], 'type', i + 1, true);
      else if ((m = RX_CONST.exec(l))) add(m[1], 'const', i + 1, true);
    }
    if (!ui && routes.length < 400 && (m = RX_ROUTE.exec(l))) routes.push({ method: m[1].toUpperCase(), path: m[2], line: i + 1 });
  });
  if (read) {
    // Konstanten merkt sich ein Lauf nur bis CONSTS_MAX: Aus Dateien danach lassen sich Namen nicht mehr einsetzen, sie bleiben als {Name} stehen
    const keep = read.consts.size > 0 && budget.consts < CONSTS_MAX;
    if (keep) budget.consts += read.consts.size;
    if (read.routes.length || read.prefix || keep) later.set(path, { consts: keep ? read.consts : new Map(), routes: read.routes, prefix: read.prefix });
  }
  const out: GraphFile = { path, lang: LANG[extOf(path)], lines: lines.length, imports: [...imports].sort(), packages: [...packages].sort(), symbols, routes };
  if (read?.doc) out.doc = read.doc;
  return out;
}

// ───────── Andere Sprachen: mit Suchmustern ─────────

/** Der Text zwischen dreifachen Anführungszeichen ab dieser Zeile (Python) */
function pyDocstring(lines: string[], from: number): string {
  let k = from;
  while (k < lines.length && !lines[k].trim()) k++;
  const m = /^\s*[rRuUbB]{0,2}("""|''')([\s\S]*)$/.exec(lines[k] ?? '');
  if (!m) return '';
  const end = m[2].indexOf(m[1]);
  if (end >= 0) return cleanDoc(m[2].slice(0, end));
  const part = [m[2]];
  for (let n = k + 1; n < lines.length && n < k + 40; n++) {
    const e = lines[n].indexOf(m[1]);
    if (e >= 0) { part.push(lines[n].slice(0, e)); break; }
    part.push(lines[n]);
  }
  return cleanDoc(part.join('\n'));
}

/** So viele Import-Zeilen einer Python-Datei werden höchstens ausgewertet */
const PY_IMPORTS = 2000;
const isLineEnd = (c: string) => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';

/**
 * Endet auf dieser Zeile der Kopf einer def oder class? Dasselbe wie /:\s*(#.*)?$/.test(l), aber jede Stelle wird nur
 * einmal angesehen. Das Muster lief auf einer langen Zeile, deren Ende „.“ nicht schluckt (\r, U+2028), von jedem
 * Doppelpunkt bis ans Ende und zurück (Länge zum Quadrat) – 300 KB kosteten 30 Sekunden.
 */
function pyHeadEnds(l: string): boolean {
  let e = l.length;
  while (e > 0 && /\s/.test(l[e - 1])) e--;
  if (e > 0 && l[e - 1] === ':') return true; // „:“ und nur Leerraum dahinter
  // Sonst ein „#“, hinter dem bis zum Ende kein Zeilenende steht, und davor (über Leerraum hinweg) ein „:“
  for (let i = l.length - 1; i >= 0 && !isLineEnd(l[i]); i--) {
    if (l[i] !== '#') continue;
    let j = i;
    while (j > 0 && /\s/.test(l[j - 1])) j--;
    if (j > 0 && l[j - 1] === ':') return true;
  }
  return false;
}

function analyzePy(path: string, text: string, has: (p: string) => boolean): GraphFile {
  const lines = text.split('\n');
  const imports = new Set<string>();
  const packages = new Set<string>();
  const symbols: CodeSymbol[] = [];
  const routes: CodeRoute[] = [];
  const tryMod = (base: string) => (has(`${base}.py`) ? `${base}.py` : has(`${base}/__init__.py`) ? `${base}/__init__.py` : null);
  const resolve = (mod: string): string | null => {
    const dots = /^\.+/.exec(mod)?.[0].length ?? 0;
    const rest = mod.slice(dots).replace(/\./g, '/');
    if (dots) {
      let base = dirOf(path);
      for (let i = 1; i < dots; i++) base = dirOf(base);
      return rest ? tryMod(joinPath(base, rest)) : null;
    }
    for (let base = dirOf(path); ; base = dirOf(base)) {
      const hit = tryMod(joinPath(base, rest));
      if (hit) return hit;
      if (!base) return null;
    }
  };
  // Jedes Modul wird je Datei nur einmal gesucht, und höchstens PY_IMPORTS Import-Zeilen werden ausgewertet: Die Suche
  // läuft vom Ordner der Datei bis zur Wurzel – 33.000 gleiche Zeilen „import a“ kosteten so Sekunden bis Minuten.
  const found = new Map<string, string | null>();
  let importLines = 0;
  /** Die Beschreibung einer Funktion oder Klasse: der Text in """…""" direkt darunter, sonst die #-Zeilen direkt darüber */
  const docAt = (i: number) => {
    let end = i;
    while (end < lines.length - 1 && end < i + 30 && !pyHeadEnds(lines[end])) end++;
    return pyDocstring(lines, end + 1) || docAbove(lines, i, HASH);
  };
  const sym = (name: string, kind: CodeSymbol['kind'], i: number) => {
    const s: CodeSymbol = { name: cutName(name), kind, line: i + 1, exported: !name.startsWith('_') };
    const doc = docAt(i);
    if (doc) s.doc = doc;
    symbols.push(s);
  };
  lines.forEach((l, i) => {
    let m: RegExpExecArray | null;
    if ((m = /^\s*from\s+([.\w]+)\s+import\s+(.+)/.exec(l)) || (m = /^\s*import\s+([\w.]+)/.exec(l))) {
      if (importLines++ < PY_IMPORTS) {
        let hit = found.get(m[1]);
        if (hit === undefined) found.set(m[1], (hit = resolve(m[1])));
        if (hit) {
          if (hit !== path && imports.size < IMPORT_MAX) imports.add(hit);
        } else if (!m[1].startsWith('.') && packages.size < PKG_MAX) packages.add(m[1].split('.')[0]);
      }
    } else if ((m = /^(?:async\s+)?def\s+(\w+)/.exec(l))) sym(m[1], 'function', i);
    else if ((m = /^class\s+(\w+)/.exec(l))) sym(m[1], 'class', i);
    if (routes.length < PY_ROUTE_MAX && (m = RX_PY_ROUTE.exec(l))) routes.push({ method: m[1] === 'route' ? 'ROUTE' : m[1].toUpperCase(), path: cutPath(m[2]), line: i + 1 });
  });
  const out: GraphFile = { path, lang: 'py', lines: lines.length, imports: [...imports].sort(), packages: [...packages].sort(), symbols: symbols.slice(0, 120), routes };
  // Die Datei beschreibt sich mit """…""" ganz oben, sonst mit #-Zeilen
  let top = 0;
  while (top < lines.length && (!lines[top].trim() || lines[top].startsWith('#!') || /^#.*coding[:=]/.test(lines[top]))) top++;
  const doc = pyDocstring(lines, top) || docOnTop(lines.slice(top), HASH);
  if (doc && !LICENSE.test(doc)) out.doc = clip(doc, 400);
  return out;
}

/** Godot: so viele Zeilen mit res:// werden je Datei höchstens ausgewertet, und in so vielen Wurzeln wird höchstens gesucht */
const GD_LINES = 400;
const GD_ROOTS_MAX = 50;

/** Andere Sprachen: nur Funktionen und Klassen, dazu bei Godot die geladenen Dateien. */
function analyzeOther(path: string, text: string, lang: string, has: (p: string) => boolean, godotRoots: string[]): GraphFile {
  const lines = text.split('\n');
  const imports = new Set<string>();
  const symbols: CodeSymbol[] = [];
  const rules: [RegExp, CodeSymbol['kind']][] =
    lang === 'gd' ? [[/^(?:static\s+)?func\s+(\w+)/, 'function'], [/^class_name\s+(\w+)/, 'class'], [/^class\s+(\w+)/, 'class']]
    : lang === 'cs' ? [[/^\s*(?:(?:public|private|protected|internal|static|abstract|sealed|partial)\s+)*(?:class|struct|interface|enum|record)\s+(\w+)/, 'class'], [/^\s*(?:public|private|protected|internal)\s+(?:(?:static|virtual|override|async|abstract|sealed)\s+)*[\w<>\[\],.? ]+\s+(\w+)\s*\(/, 'function']]
    : lang === 'go' ? [[/^func\s+(?:\([^)]*\)\s*)?(\w+)/, 'function'], [/^type\s+(\w+)\s+(?:struct|interface)/, 'class']]
    : lang === 'rs' ? [[/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/, 'function'], [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+(\w+)/, 'class']]
    : lang === 'lua' ? [[/^\s*(?:local\s+)?function\s+([\w.:]+)/, 'function']]
    : [];
  const mark = lang === 'gd' ? HASH : lang === 'lua' ? DASH : SLASH;
  // Godot: jeder res://-Pfad wird je Datei nur einmal in den Wurzeln gesucht, und höchstens GD_LINES Zeilen mit res:// werden
  // ausgewertet – jede Zeile probierte sonst alle Wurzeln durch (15.000 Zeilen × 4000 Wurzeln: 34 Sekunden für eine Datei)
  const found = new Map<string, string | null>();
  let resLines = 0;
  lines.forEach((l, i) => {
    if (l.length > 400 || symbols.length >= 120) return;
    // C#: Lücken zu einem Leerzeichen zusammengezogen – das Methoden-Muster probierte in einer langen Lücke jede Aufteilung durch (Länge hoch drei)
    const line = lang === 'cs' ? l.replace(/\s+/g, ' ') : l;
    for (const [rx, kind] of rules) {
      const m = rx.exec(line);
      if (m) {
        const s: CodeSymbol = { name: cutName(m[1]), kind, line: i + 1, exported: lang === 'gd' || lang === 'lua' ? !m[1].startsWith('_') : lang === 'go' ? /^[A-Z]/.test(m[1]) : /\bpub\b|\bpublic\b/.test(l) };
        const doc = docAbove(lines, i, mark);
        if (doc) s.doc = doc;
        symbols.push(s);
        break;
      }
    }
    if (lang === 'gd' && l.includes('res://') && resLines++ < GD_LINES) {
      // „(?:\(\s*)?“ statt „\(?\s*“: dieselben Treffer, aber eine lange Lücke wird nur einmal abgelaufen
      for (const m of l.matchAll(/(?:preload|load|extends)\s*(?:\(\s*)?"res:\/\/([^"]+)"/g)) {
        let hit = found.get(m[1]);
        if (hit === undefined) {
          hit = null;
          for (const root of godotRoots) {
            const p = joinPath(root, m[1]);
            if (has(p) && p !== path) { hit = p; break; }
          }
          found.set(m[1], hit);
        }
        if (hit && imports.size < IMPORT_MAX) imports.add(hit);
      }
    }
  });
  const out: GraphFile = { path, lang, lines: lines.length, imports: [...imports].sort(), packages: [], symbols, routes: [] };
  const doc = docOnTop(lines, mark);
  // Ein Kommentar direkt über der ersten Funktion gehört zu ihr, nicht zur Datei
  if (doc && !symbols.some((s) => s.doc === doc)) out.doc = doc;
  return out;
}

// ───────── Tabellen ─────────

const SERVER_PKG = /^(express|fastify|koa|hono|@hono\/.+|restify|polka|@nestjs\/.+|h3|elysia)$/;
const SQL_NOT_COLUMN = /^(primary|foreign|unique|check|constraint|key|index)$/i;

/** So viele Tabellen kommen aus einer Prisma-Datei höchstens (aus einer Datei mit CREATE TABLE: 80) … */
const PRISMA_MAX = 500;
/** … und so viele aus einem ganzen Repo */
const TABLES_MAX = 2000;
/** So weit wird hinter `CREATE TABLE x (` höchstens nach der schließenden Klammer gesucht */
export const TABLE_SPAN = 8000;

/**
 * Zeilennummern für Stellen, die von vorn nach hinten abgefragt werden: Es wird fortlaufend mitgezählt. (Jedes Mal von
 * vorn zu zählen, kostete bei vielen Treffern je Treffer die ganze Datei.)
 */
function lineCounter(text: string): (idx: number) => number {
  let at = 0;
  let line = 1;
  return (idx) => {
    for (let i = text.indexOf('\n', at); i >= 0 && i < idx; i = text.indexOf('\n', i + 1)) line++;
    at = Math.max(at, idx);
    return line;
  };
}

/**
 * Läuft eine Tabelle ab `from` (direkt hinter `CREATE TABLE x (`) bis zu ihrer schließenden Klammer ab, höchstens TABLE_SPAN
 * Zeichen weit, und teilt sie an den Kommas der obersten Ebene in Spalten und Einschränkungen. `end` ist die Stelle, an der
 * der Lauf aufhörte; `open` sagt, ob dort noch ein Text oder Name in Anführungszeichen offen war.
 */
function scanTable(text: string, from: number, quotes: boolean): { parts: string[]; end: number; open: boolean } {
  let depth = 1;
  let i = from;
  let part = '';
  const parts: string[] = [];
  // Kommentare (-- bis zum Zeilenende, /* … */) werden übersprungen: Ein Komma oder eine Klammer darin teilte sonst die
  // Spalten falsch („-- 65 Byte (87 Zeichen), auth ein …“ ergab erfundene Spalten)
  let note: '' | 'line' | 'block' = '';
  // Mit `quotes` zählt in einem Text in einfachen Anführungszeichen (DEFAULT 'a--b, c') nichts davon – kein Kommentar, kein
  // Komma, keine Klammer. „''“ darin ist ein Zeichen: Das Zeichen schließt und öffnet gleich wieder. „\'“ (MySQL) ist auch
  // eines: Das Zeichen hinter einem Backslash gehört zum Text. Namen in "…" oder `…` laufen genauso durch – ein Apostroph
  // darin ("user's") öffnet keinen Text.
  let quoted: '' | "'" | '"' | '`' = '';
  const stop = Math.min(text.length, from + TABLE_SPAN);
  for (; i < stop && depth > 0; i++) {
    const ch = text[i];
    if (quoted) {
      part += ch;
      if (ch === '\\' && quoted === "'" && i + 1 < stop) part += text[++i];
      else if (ch === quoted) quoted = '';
      continue;
    }
    if (quotes && !note && (ch === "'" || ch === '"' || ch === '`')) {
      quoted = ch;
      part += ch;
      continue;
    }
    if (note === 'line') {
      if (ch === '\n') { note = ''; part += ch; }
      continue;
    }
    if (note === 'block') {
      if (ch === '*' && text[i + 1] === '/') { note = ''; part += ' '; i++; }
      continue;
    }
    if (ch === '-' && text[i + 1] === '-') { note = 'line'; i++; continue; }
    if (ch === '/' && text[i + 1] === '*') { note = 'block'; i++; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0) break;
    if (ch === ',' && depth === 1) { parts.push(part); part = ''; } else part += ch;
  }
  parts.push(part);
  return { parts, end: i, open: quoted !== '' };
}

/** Tabellen aus `CREATE TABLE …` (in SQL-Dateien und in Code, der SQL als Text enthält) und aus Prisma-Modellen. */
export function tablesIn(path: string, text: string): CodeTable[] {
  const out: CodeTable[] = [];
  let lineAt = lineCounter(text);
  const rx = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?(\w+)[`"\]]?\s*\(/gi;
  // Jede Tabelle wird bis zu ihrer schließenden Klammer abgelaufen – zusammen höchstens die Datei. Fehlt die Klammer, läuft
  // die Suche TABLE_SPAN Zeichen weit, bei der nächsten Tabelle wieder: Das dürfen sich in einer Datei nur wenige leisten.
  let span = text.length + 10 * TABLE_SPAN;
  for (let m = rx.exec(text); m; m = rx.exec(text)) {
    const from = rx.lastIndex;
    let scan = scanTable(text, from, true);
    span -= scan.end - from;
    // Ist am Ende noch ein Text oder Name in Anführungszeichen offen, kam die Verfolgung aus dem Takt – etwa durch einen
    // Apostroph in einem #-Kommentar (MySQL) oder durch 'C:\' (in PostgreSQL und SQLite ist der Backslash kein Escape, der
    // Text endet dort). Dann wird die Tabelle noch einmal ohne Anführungszeichen gelesen. Das kostet höchstens denselben Weg
    // ein zweites Mal und zählt auch so.
    if (scan.open) {
      scan = scanTable(text, from, false);
      span -= scan.end - from;
    }
    const columns: CodeTable['columns'] = [];
    const named = new Set<string>();
    const refs = new Set<string>();
    for (const raw of scan.parts) {
      // Kommentare hat scanTable schon entfernt; „--“ steht hier nur noch in einem Text in Anführungszeichen ('a--b') und bleibt
      const p = raw.trim();
      const ref = /REFERENCES\s+[`"[]?(\w+)/i.exec(p);
      if (ref && ref[1] !== m[1]) refs.add(ref[1]);
      const col = /^[`"[]?(\w+)[`"\]]?\s+([A-Za-z]+(?:\(\d+(?:,\s*\d+)?\))?)?/.exec(p);
      if (col && !SQL_NOT_COLUMN.test(col[1]) && !named.has(col[1])) {
        named.add(col[1]); // jede Spalte nur einmal
        columns.push({ name: col[1], type: (col[2] ?? '').toUpperCase() });
      }
    }
    if (columns.length && !out.some((t) => t.name === m![1])) out.push({ name: m[1], file: path, line: lineAt(m.index), columns: columns.slice(0, 60), refs: [...refs] });
    if (out.length >= 80 || span <= 0) break;
  }
  if (path.endsWith('.prisma')) {
    // `model Name { … }` bis zur nächsten schließenden Klammer. Die Klammer wird je Modell einmal gesucht – das Muster
    // /^model\s+(\w+)\s*\{([^}]*)\}/ lief ohne schließende Klammer bei jedem „model“ bis ans Ende der Datei.
    lineAt = lineCounter(text);
    const rxModel = /^model\s+(\w+)\s*\{/gm;
    for (let m = rxModel.exec(text); m && out.length < PRISMA_MAX; m = rxModel.exec(text)) {
      const end = text.indexOf('}', rxModel.lastIndex);
      if (end < 0) break;
      const columns = text.slice(rxModel.lastIndex, end).split('\n').map((l) => /^\s*(\w+)\s+([\w[\]?]+)/.exec(l)).filter((x): x is RegExpExecArray => !!x && !x[1].startsWith('@')).map((x) => ({ name: x[1], type: x[2] }));
      out.push({ name: m[1], file: path, line: lineAt(m.index), columns: columns.slice(0, 60), refs: [] });
      rxModel.lastIndex = end + 1;
    }
  }
  return out;
}

// ───────── Was Ordner über sich sagen: README und Paket-Dateien ─────────

/** So viel Text geht höchstens durch plainMd: Seine Muster suchen bei offenen Klammern bis ans Textende – das muss kurz bleiben. */
const MD_IN = 2000;
const plainMd = (s: string) => s
  .slice(0, MD_IN)
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\][]+)\]\([^()]*\)/g, '$1') // ohne „[“/„(“ im Inneren, sonst quadratisch bei vielen „[“
  .replace(/<[^>]+>/g, ' ')
  .replace(/(\*\*|__)(.+?)\1/g, '$2')
  .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/\s+/g, ' ')
  .trim();
/** So viele Stücke von je MD_IN Zeichen werden von einem langen Absatz höchstens gelesen */
const MD_PARTS = 4;

/**
 * Wo ein langer Text hinter `at` geteilt werden kann, ohne einen Link oder ein Tag zu zerschneiden: am letzten Leerzeichen
 * innerhalb von MD_IN Zeichen, an dem keine Klammer offen ist. Gibt es keines, wird nach MD_IN Zeichen geteilt.
 */
function mdCut(s: string, at: number): number {
  const end = at + MD_IN;
  if (end >= s.length) return s.length;
  let square = 0;
  let round = 0;
  let angle = 0;
  let good = -1;
  for (let i = at; i < end; i++) {
    const c = s[i];
    if (c === '[') square++;
    else if (c === ']') square = Math.max(0, square - 1);
    else if (c === '(') round++;
    else if (c === ')') round = Math.max(0, round - 1);
    else if (c === '<' && /[A-Za-z/!]/.test(s[i + 1] ?? '')) angle++; // nur der Anfang eines Tags, nicht „a < b“
    else if (c === '>') angle = Math.max(0, angle - 1);
    else if (c === ' ' && !square && !round && !angle) good = i;
  }
  return good > at ? good : cutAt(s, end);
}

/**
 * plainMd für einen ganzen Absatz oder Eintrag. Ein langer wird in Stücken gelesen, bis `want` Zeichen Text beisammen
 * sind: So endet die Beschreibung nicht mitten in einem Link, und der Text hinter einer langen Reihe von Bildern geht nicht verloren.
 */
function plainLong(s: string, want: number): string {
  if (s.length <= MD_IN) return plainMd(s);
  let out = '';
  for (let at = 0, n = 0; at < s.length && n < MD_PARTS && out.length <= want; n++) {
    const end = mdCut(s, at);
    const part = plainMd(s.slice(at, end));
    if (part) out = out ? `${out} ${part}` : part;
    at = end;
  }
  return out;
}
/**
 * Eine Link-Definition (`[name]: adresse`, dahinter höchstens ein Titel in Anführungszeichen oder Klammern) oder eine Fußnote
 * (`[^1]: …`). Mehrere Wörter hinter dem Doppelpunkt sind dagegen Fließtext: „[Hinweis]: Dieses Paket wird nicht mehr gepflegt.“
 */
const LINK_DEF = /^\[(?:\^[^\]]*\]:|[^\]]+\]:\s*(?:(?:<[^>]*>|\S+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?)?\s*$)/;

/**
 * Liest eine README: der erste erklärende Absatz – und was sie über Unterordner sagt. Dafür zählen Tabellenzeilen
 * (`| auth | Anmeldung … |`) und Listenpunkte (`- auth/ – Anmeldung …`), deren erster Eintrag wie ein Pfad aussieht.
 */
export function readReadme(raw: string): { desc: string; children: Map<string, string> } {
  const whole = raw.slice(0, 40_000).replace(/\r/g, '');
  // HTML-Kommentare fallen weg. Gesucht wird nur bis zum letzten „-->“ – sonst liefe jedes offene „<!--“ bis ans Textende.
  const close = whole.lastIndexOf('-->');
  const lines = (close < 0 ? whole : whole.slice(0, close + 3).replace(/<!--[\s\S]*?-->/g, '') + whole.slice(close + 3)).split('\n');
  const children = new Map<string, string>();
  const para: string[] = [];
  let desc = '';
  let fence = false;
  let i = 0;
  if (lines[0]?.trim() === '---') { // Kopfdaten (Front Matter)
    i = 1;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    i++;
  }
  const name = (cell: string) => {
    const n = plainMd(cell).replace(/^\.\//, '').replace(/\/+$/, '');
    return /^[\w.@-]+(\/[\w.@-]+)*$/.test(n) && n.length <= 80 ? n : '';
  };
  const flush = () => {
    if (!desc && para.length) desc = clip(plainLong(para.join(' '), 300), 300);
    para.length = 0;
  };
  for (; i < lines.length; i++) {
    const l = lines[i];
    const t = l.trim().replace(/\s+/g, ' '); // Lücken zusammengezogen: Das Listen-Muster unten probierte sonst jede Aufteilung langer Lücken durch
    if (/^(```|~~~)/.test(t)) { fence = !fence; flush(); continue; }
    if (fence) continue;
    if (t.startsWith('|')) {
      flush();
      const cells = t.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
      const key = name(cells[0] ?? '');
      const text = plainLong((cells[1] ?? '').replace(/\\\|/g, '|'), 240);
      if (key && text && !/^:?-{2,}:?$/.test(cells[1] ?? '') && !children.has(key)) children.set(key, clip(text, 240));
      continue;
    }
    const item = /^[-*+]\s+(.+?)\s+(?:[–—:]|-{1,2}|->|→)\s+(.+)$/.exec(t) ?? /^[-*+]\s+(\S+?):\s+(.+)$/.exec(t);
    if (item) {
      flush();
      const key = name(item[1]);
      if (key && !children.has(key)) children.set(key, clip(plainLong(item[2], 240), 240));
      continue;
    }
    // Überschrift mit Unterstreichung (Titel, darunter ==== oder ----): Der Titel ist kein Absatz
    const underline = /^(=+|-{3,})$/.test(t);
    if (underline && para.length === 1) { para.length = 0; continue; }
    // Kein Fließtext: Überschrift, Bild oder Abzeichen, HTML, Linie, Liste, Zitat-Zeichen allein, Link-Definition ([name]: adresse)
    if (!t || /^#{1,6}\s/.test(t) || underline || /^(\*{3,}|_{3,})$/.test(t) || /^[-*+]\s|^\d+[.)]\s/.test(t) || /^(\[!\[|!\[|<)/.test(t) || LINK_DEF.test(t)) { flush(); continue; }
    para.push(t.replace(/^>\s?/, ''));
  }
  flush();
  return { desc, children };
}

/** Name und Beschreibung aus einer Paket-Datei */
function readManifest(file: string, text: string): { pkg?: string; desc?: string } {
  const lower = file.toLowerCase();
  const pick = (rx: RegExp, from = text) => rx.exec(from)?.[1]?.trim() || undefined;
  if (lower.endsWith('.json')) {
    try {
      const j = JSON.parse(text) as { name?: unknown; description?: unknown };
      return { pkg: typeof j.name === 'string' ? j.name : undefined, desc: typeof j.description === 'string' ? j.description : undefined };
    } catch {
      return {};
    }
  }
  if (lower === 'go.mod') return { pkg: pick(/^module\s+(\S+)/m) };
  if (lower === 'project.godot') return { pkg: pick(/^config\/name\s*=\s*"([^"]+)"/m), desc: pick(/^config\/description\s*=\s*"([^"]+)"/m) };
  if (lower.startsWith('pubspec')) {
    // Die Beschreibung nur in einem kurzen Stück ab ihrer Zeile suchen: Das Muster probiert in einer langen Lücke jede Stelle durch
    const at = text.search(/^description:/m);
    return { pkg: pick(/^name:\s*(\S+)/m), desc: at < 0 ? undefined : pick(/^description:\s*["']?(.+?)["']?\s*$/m, text.slice(at, at + 2000)) };
  }
  if (lower.endsWith('.toml')) return { pkg: pick(/^name\s*=\s*"([^"]+)"/m), desc: pick(/^description\s*=\s*"([^"]+)"/m) };
  return { pkg: file.replace(/\.csproj$/i, '') };
}

/**
 * Sammelt, was README und Paket-Dateien über Ordner sagen – nur für Ordner, in denen ausgewerteter Code liegt.
 * In Häppchen (yield nach jeder Datei), damit der Server auch bei vielen README dazwischen zum Zug kommt.
 */
function* notesOf(extras: CodeExtra[], codePaths: string[]): Generator<void, { dirs: Record<string, DirNote>; roots: string[] }> {
  const withCode = new Set<string>(['']);
  for (const p of codePaths) for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) withCode.add(p.slice(0, i));
  // Eine Map, kein gewöhnliches Objekt: Die Schlüssel sind Ordnernamen aus dem Repo – „__proto__“ oder „constructor“
  // träfen in einem Objekt dessen Prototyp und schrieben in jedes Objekt des Prozesses.
  const dirs = new Map<string, DirNote>();
  const roots = new Set<string>();
  const note = (dir: string): DirNote => {
    let n = dirs.get(dir);
    if (!n) dirs.set(dir, (n = {}));
    return n;
  };
  const line = (s: string | undefined, max: number) => clip((s ?? '').replace(/\s+/g, ' ').trim(), max);
  for (const f of extras) {
    const dir = dirOf(f.path);
    if (!withCode.has(dir)) continue;
    const file = baseOf(f.path);
    if (README.test(file)) {
      const r = readReadme(f.text);
      if (r.desc && !note(dir).rd) note(dir).rd = r.desc;
      for (const [child, text] of r.children) {
        const key = dir ? `${dir}/${child}` : child;
        if (withCode.has(key) && !note(key).ld) note(key).ld = text;
      }
    } else {
      const m = readManifest(file, f.text.slice(0, 200_000));
      const n = note(dir);
      if (m.pkg && !n.pkg) n.pkg = line(m.pkg, 100);
      if (m.desc && !n.pd) n.pd = line(m.desc, 300);
      if (dir) roots.add(dir);
    }
    yield;
  }
  for (const [k, n] of dirs) if (!n.pkg && !n.pd && !n.rd && !n.ld) dirs.delete(k);
  return { dirs: Object.fromEntries(dirs), roots: [...roots].sort() };
}

/** Die Beschreibung eines Ordners und woher sie stammt: Paket-Datei vor eigener README vor der Zeile in der README darüber */
export function dirDesc(graph: CodeGraph, dir: string): { desc: string; from: CodeDescFrom } | null {
  // Nur eigene Schlüssel: „constructor“ oder „toString“ als Ordnername zeigten sonst auf geerbte Mitglieder
  const n = graph.dirs && Object.hasOwn(graph.dirs, dir) ? graph.dirs[dir] : undefined;
  if (n?.pd) return { desc: n.pd, from: 'package' };
  if (n?.rd) return { desc: n.rd, from: 'readme' };
  if (n?.ld) return { desc: n.ld, from: 'list' };
  return null;
}

// ───────── Alles zusammen ─────────

/** Der Pfad einer Schnittstelle aus seinen Teilen: genau ein Schrägstrich dazwischen, einer am Anfang */
const joinRoute = (...parts: string[]) => `/${parts.flatMap((p) => p.split('/')).filter(Boolean).join('/')}`;

function* analyzeSteps(all: { path: string; text: string }[], skipped: number, extras: CodeExtra[], parseMs: number): Generator<void, CodeGraph> {
  // Überlange oder übertiefe Pfade fallen weg, bevor irgendetwas sie Ordner für Ordner abläuft (sie zählen auch nicht als übersprungen)
  const input = all.filter((f) => pathOk(f.path));
  const set = new Set(input.map((f) => f.path));
  const has = (p: string) => set.has(p);
  let godotRoots = [...new Set(input.filter((f) => f.path.endsWith('.gd')).map((f) => dirOf(f.path)))]
    .reduce<string[]>((roots, d) => {
      // nächstgelegener Ordner mit project.godot wäre richtig; ohne die Datei im Archiv gilt: Wurzel und oberster Ordner
      const top = d.split('/')[0] ?? '';
      for (const r of ['', top]) if (!roots.includes(r)) roots.push(r);
      return roots;
    }, []);
  if (godotRoots.length > GD_ROOTS_MAX) {
    // Zu viele Wurzeln (jede Datei in einem eigenen obersten Ordner): Ordner mit project.godot zuerst, dann die übrigen der Reihe nach
    const homes = new Set(extras.filter((e) => baseOf(e.path).toLowerCase() === 'project.godot').map((e) => dirOf(e.path)));
    godotRoots = [...godotRoots.filter((r) => homes.has(r)), ...godotRoots.filter((r) => !homes.has(r))].slice(0, GD_ROOTS_MAX);
  }
  const files: GraphFile[] = [];
  const tables: CodeTable[] = [];
  const tableNames = new Set<string>(); // jede Tabelle nur einmal – nachgeschlagen, nicht jedes Mal alle bisherigen verglichen
  const later = new Map<string, JsLater>();
  const budget: ParseBudget = { ms: Math.max(1, Math.round(parseMs)), slow: 0, timeouts: 0, rough: 0, consts: 0, fills: 0, retries: 0 };
  for (const f of input) {
    const lang = langOf(f.path);
    if (!lang) continue;
    if (lang === 'ts' || lang === 'js') files.push(analyzeJs(f.path, f.text, has, later, budget));
    else if (lang === 'py') files.push(analyzePy(f.path, f.text, has));
    else if (lang === 'sql' || lang === 'prisma') files.push({ path: f.path, lang, lines: f.text.split('\n').length, imports: [], packages: [], symbols: [], routes: [] });
    else files.push(analyzeOther(f.path, f.text, lang, has, godotRoots));
    if (tables.length < TABLES_MAX && (/CREATE\s+TABLE/i.test(f.text) || lang === 'prisma')) {
      for (const t of tablesIn(f.path, f.text)) {
        if (tableNames.has(t.name) || tables.length >= TABLES_MAX) continue;
        tableNames.add(t.name);
        tables.push(t);
      }
    }
    yield;
  }
  // Schnittstellen gibt es nur auf dem Server: Dateien, die ein Server-Paket benutzen, und Dateien, die auf solchen aufbauen.
  // (Sonst zählten auch Aufrufe in der Oberfläche wie api.get('/teams', …) als Schnittstelle.)
  const serverish = new Set(files.filter((f) => f.packages.some((p) => SERVER_PKG.test(p))).map((f) => f.path));
  if (serverish.size) {
    for (let round = 0, grew = true; grew && round < 4; round++) {
      grew = false;
      for (const f of files) {
        if (!serverish.has(f.path) && f.imports.some((p) => serverish.has(p))) { serverish.add(f.path); grew = true; }
      }
    }
    for (const f of files) if ((f.lang === 'ts' || f.lang === 'js') && !serverish.has(f.path)) f.routes = [];
  }

  const { dirs, roots } = yield* notesOf(extras, files.map((f) => f.path));
  // Schnittstellen aus Dekoratoren (@Controller, @Get …): Namen wie FACH_PFADE.vormerkungen durch ihren Text ersetzen und
  // den Präfix der App davorsetzen. Ein Name gilt, wenn er im ganzen Repo nur einen Wert hat – die eigene Datei geht vor.
  const everywhere = new Map<string, string | null>();
  for (const l of later.values()) {
    for (const [k, v] of l.consts) everywhere.set(k, everywhere.has(k) && everywhere.get(k) !== v ? null : v);
    yield;
  }
  /**
   * Das Einsetzen für eine Datei (`own` = ihre Konstanten). Konstanten können einander oder sich selbst nennen – ohne
   * Grenze wüchse der Text mit jeder Stufe um das Hundertfache. Deshalb: jeden Namen je Stufe nur einmal auflösen und
   * merken, jedes Ergebnis kürzen, und je Datei höchstens FILL_MAX Namen auflösen, im ganzen Lauf höchstens FILLS_MAX
   * (der Rest bleibt als {Name} stehen).
   */
  const filler = (own: Map<string, string>) => {
    const memo = new Map<string, string>();
    const fill = (s: string, depth = 0): string => cutPath(s.replace(RX_REF, (_m, name: string) => {
      const v = own.get(name) ?? everywhere.get(name);
      if (v == null || depth > 3) return `{${name}}`;
      const key = `${depth}:${name}`;
      let out = memo.get(key);
      if (out == null) {
        if (memo.size >= FILL_MAX || budget.fills >= FILLS_MAX) return `{${name}}`;
        budget.fills++;
        memo.set(key, (out = fill(v, depth + 1)));
      }
      return out;
    }));
    return fill;
  };
  const byLength = [...roots].sort((a, b) => b.length - a.length);
  const rootOf = (p: string) => byLength.find((r) => p.startsWith(`${r}/`)) ?? '';
  // Der Präfix einer App (setGlobalPrefix) gilt für den Ordner um ihre Start-Datei – so weit nach oben, wie darin keine
  // andere App einen anderen Präfix setzt, höchstens bis zum Paket: apps/admin/src/bootstrap/main.ts → apps/admin, solange
  // es daneben apps/public gibt; ohne andere App das ganze Paket. Zwei Start-Dateien mit demselben Präfix (main.ts und
  // lambda.ts) sind dieselbe App; zwei mit verschiedenem Präfix im selben Ordner heben sich auf – dort und darunter gilt
  // keiner, außer in einer App tiefer darunter. Testdateien zählen nicht, sie setzen den Präfix nur für sich selbst.
  const starts: { root: string; dir: string; prefix: string }[] = [];
  const prefixUnder = new Map<string, string | null>(); // Ordner → der eine Präfix, der darin gesetzt wird (null: verschiedene)
  const sameDir = new Map<string, string | null>(); // dasselbe, aber nur für Start-Dateien direkt in diesem Ordner
  for (const f of files) {
    const l = later.get(f.path);
    if (!l?.prefix || roleOfFile(f) === 'test') continue;
    const start = { root: rootOf(f.path), dir: dirOf(f.path), prefix: filler(l.consts)(l.prefix) };
    starts.push(start);
    const here = sameDir.get(start.dir);
    sameDir.set(start.dir, here === undefined || here === start.prefix ? start.prefix : null);
    for (let d = start.dir; ; d = dirOf(d)) {
      const had = prefixUnder.get(d);
      prefixUnder.set(d, had === undefined || had === start.prefix ? start.prefix : null);
      if (d === start.root || !d) break;
    }
    yield;
  }
  const scopes = new Map<string, string>(); // Ordner, für den ein Präfix gilt → Präfix ('' = hier gilt keiner)
  for (const s of starts) {
    // Setzt schon im eigenen Ordner eine andere Start-Datei einen anderen Präfix, gilt hier keiner – sonst entschiede die
    // Reihenfolge der Dateien. Der Ordner wird dann gesperrt: prefixFor steigt dort nicht weiter hinauf, sonst bekäme er den
    // Präfix einer App weiter oben. (Nur der eigene Ordner zählt: Eine App tiefer darunter mit eigenem Präfix nimmt dieser
    // hier nicht den Präfix.)
    if (sameDir.get(s.dir) !== s.prefix) {
      scopes.set(s.dir, '');
      continue;
    }
    let scope = s.dir;
    for (let d = s.dir; prefixUnder.get(d) === s.prefix; d = dirOf(d)) {
      scope = d;
      if (d === s.root || !d) break;
    }
    if (!scopes.has(scope)) scopes.set(scope, s.prefix);
    yield;
  }
  /** Der Präfix für eine Datei: der des nächstgelegenen Ordners darüber, für den einer gilt – nicht über das eigene Paket hinaus */
  const prefixFor = (path: string): string => {
    const root = rootOf(path);
    for (let d = dirOf(path); ; d = dirOf(d)) {
      const hit = scopes.get(d);
      if (hit !== undefined) return hit;
      if (d === root || !d) return '';
    }
  };
  for (const f of files) {
    const l = later.get(f.path);
    if (!l?.routes.length) continue;
    const fill = filler(l.consts);
    const prefix = prefixFor(f.path);
    for (const r of l.routes) f.routes.push({ ...r, path: cutPath(joinRoute(prefix, ...r.path.split(SEP).map((part) => fill(part)))) });
    f.routes.sort((a, b) => a.line - b.line);
    yield;
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const graph: CodeGraph = { v: GRAPH_V, files, tables, skipped };
  if (Object.keys(dirs).length) graph.dirs = dirs;
  if (roots.length) graph.roots = roots;
  if (budget.rough) graph.rough = budget.rough;
  return graph;
}

/**
 * Wertet die Dateien eines Repos aus: Abhängigkeiten, Funktionen, Schnittstellen, Tabellen – und was der Code über sich sagt.
 * `parseMs` ist die Zeitgrenze des Parsers je Datei (nur Tests wählen sie kleiner).
 */
export function analyzeFiles(input: { path: string; text: string }[], skipped = 0, extras: CodeExtra[] = [], parseMs = PARSE_MS): CodeGraph {
  const steps = analyzeSteps(input, skipped, extras, parseMs);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** Dasselbe, aber in Häppchen: Zwischen den Dateien kommt der Server zum Zug, damit er während des Einlesens weiter antwortet. */
export async function analyzeFilesGently(input: { path: string; text: string }[], skipped = 0, extras: CodeExtra[] = [], parseMs = PARSE_MS): Promise<CodeGraph> {
  const steps = analyzeSteps(input, skipped, extras, parseMs);
  let since = Date.now();
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (Date.now() - since > 25) {
      await new Promise((go) => setImmediate(go));
      since = Date.now();
    }
  }
}

// ───────── Bereiche und Bausteine vorschlagen ─────────

export interface CodeLayout {
  /** Datei → Baustein (ein Ordner) */
  moduleOf: Map<string, string>;
  /** Baustein → Bereich: das Paket, in dem er liegt, sonst der Ordner ganz oben */
  areaOf: Map<string, string>;
}

/**
 * Teilt das Repo in Bereiche und Bausteine. Ein Bereich ist ein Paket (Ordner mit eigener Paket-Datei, z. B. apps/api) –
 * oder, wo es keine Pakete gibt, ein Ordner ganz oben. Darin ist jeder Ordner ein Baustein; große Ordner mit
 * Unterordnern werden weiter geteilt, bis die Teile überschaubar sind (apps/api/src/modules/auth statt apps/api/src).
 */
export function layoutOf(paths: string[], roots: string[] = []): CodeLayout {
  const moduleOf = new Map<string, string>();
  const areaOf = new Map<string, string>();
  const byLength = roots.filter(Boolean).sort((a, b) => b.length - a.length);
  const byArea = new Map<string, string[]>();
  for (const p of paths) {
    const area = byLength.find((r) => p.startsWith(`${r}/`)) ?? (p.includes('/') ? p.slice(0, p.indexOf('/')) : '');
    byArea.set(area, [...(byArea.get(area) ?? []), p]);
  }
  for (const [area, list] of byArea) {
    const put = (p: string, key: string) => { moduleOf.set(p, key); areaOf.set(key, area); };
    const split = (dir: string, files: string[], depth: number) => {
      const prefix = dir ? `${dir}/` : '';
      const direct: string[] = [];
      const subs = new Map<string, string[]>();
      for (const p of files) {
        const rest = p.slice(prefix.length);
        const cut = rest.indexOf('/');
        if (cut < 0) direct.push(p);
        else subs.set(rest.slice(0, cut), [...(subs.get(rest.slice(0, cut)) ?? []), p]);
      }
      // Ganz lassen: klein, ohne Unterordner – oder schon tief unten und nicht mehr riesig
      const whole = files.length <= 12 || subs.size === 0 || depth >= 5 || (depth >= 2 && files.length <= 40);
      if (whole) {
        for (const p of files) put(p, dir);
        return;
      }
      for (const p of direct) put(p, dir);
      for (const [name, sub] of subs) split(prefix + name, sub, depth + 1);
    };
    split(area, list, 0);
  }
  return { moduleOf, areaOf };
}

/** Ordnet jede Datei einem vorgeschlagenen Baustein zu (siehe layoutOf). */
export const modulesOf = (paths: string[], roots: string[] = []): Map<string, string> => layoutOf(paths, roots).moduleOf;

/** Name eines Bausteins in Texten für KIs (englisch); die App zeigt den obersten Ordner selbst in der Sprache der Person. */
export const moduleName = (key: string) => key || '(root)';

// ───────── Wozu eine Datei da ist ─────────

/**
 * Die Rolle einer Datei, abgelesen an Namen, Ordner und Inhalt: Schnittstelle, Logik, Daten, Oberfläche, Aufbau, Test.
 * Das ist eine Einordnung fürs Auge – sie sortiert die Dateien eines Bausteins, sie behauptet nichts über den Code.
 */
export function roleOfFile(f: Pick<GraphFile, 'path' | 'lang' | 'symbols' | 'routes'>): CodeFileRole {
  const p = f.path.toLowerCase();
  const name = baseOf(p);
  if (/(^|\/)(tests?|__tests__|__mocks__|e2e|specs?|fixtures)\//.test(p) || /[._-](test|spec|e2e|stories|mock)\.[a-z]+$/.test(name) || /^test_|_test\.(go|py)$/.test(name)) return 'test';
  if (f.routes.length || /[._-](controller|routes?|router|handlers?|resolver|gateway|endpoints?)\.[a-z]+$/.test(name) || /^(routes?|router|urls)\.[a-z]+$/.test(name) || /(^|\/)(controllers?|routes|handlers|endpoints)\//.test(p)) return 'api';
  if (/[._-](module|config|setup|bootstrap|plugin|providers?)\.[a-z]+$/.test(name) || /^[\w-]+\.config\.[a-z]+$/.test(name) || /(^|\/)(config|configs|settings)\//.test(p)) return 'setup';
  if (/[._-](service|usecase|use-case|manager|worker|job|processor|guard|interceptor|middleware|pipe|strategy|store|hook)\.[a-z]+$/.test(name) || /^use[A-Z]\w*\.[a-z]+$/.test(baseOf(f.path)) || /(^|\/)(services?|usecases?|hooks|middleware|stores?|jobs|workers)\//.test(p)) return 'logic';
  if (f.lang === 'sql' || f.lang === 'prisma' || /[._-](dto|entity|entities|model|models|schema|types?|repository|repo|dao|enum|constants?|migration|interface)\.[a-z]+$/.test(name)
    || /^(types?|schema|models?|constants?|entities)\.[a-z]+$/.test(name) || /(^|\/)(migrations?|models?|entities|dtos?|schemas?|types)\//.test(p)) return 'data';
  if (UI_FILE.test(name) || /[._-](component|page|view|screen|layout)\.[a-z]+$/.test(name)) return 'ui';
  if (/^(index|main|app|server|mod|lib|__init__|program|startup)\.[a-z]+$/.test(name)) return 'setup';
  if (f.symbols.some((s) => s.kind === 'type') && f.symbols.every((s) => s.kind === 'type' || s.kind === 'const')) return 'data';
  return 'other';
}
