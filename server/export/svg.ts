// Die Zeichnung als SVG. Zwei Fassungen aus derselben Zeichnung:
//   • `text`    – echte Textzeilen mit eingebetteten Schriften: klein, durchsuchbar, im Browser und in
//                 Zeichenprogrammen weiter bearbeitbar. Das ist die Datei, die man herunterlädt.
//   • `outline` – jeder Buchstabe als Umriss: braucht keine Schrift mehr. Daraus rechnet der Server das PNG.
import { chainFor, CSS_FAMILY, embedData, glyphs } from './fonts.ts';
import type { Face } from './fonts.ts';
import type { Box, Node, Paint, Scene } from './scene.ts';

export interface SvgOptions {
  text: 'text' | 'outline';
  /** Titel der Datei (Name des Bereichs) */
  title?: string;
  /** Fläche in Board-Farbe hinter allem (Standard) – ohne ist der Hintergrund durchsichtig */
  background?: boolean;
  /** Rand um den Inhalt in Pixeln */
  margin?: number;
}

/** Fläche der fertigen Datei: der Inhalt mit Rand, auf ganze Pixel gerundet. */
export function pageOf(scene: Scene, margin = 48): Box {
  const b = scene.bounds;
  const x = Math.floor(b.x - margin);
  const y = Math.floor(b.y - margin);
  return { x, y, w: Math.max(1, Math.ceil(b.x + b.w + margin) - x), h: Math.max(1, Math.ceil(b.y + b.h + margin) - y) };
}

/** Zahl mit höchstens zwei Nachkommastellen. */
const n = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return r === 0 ? '0' : String(r);
};

/** Zeichen, die in XML stehen dürfen (keine Steuerzeichen, keine halben Zeichenpaare). */
const allowed = (cp: number) => cp === 9 || cp === 10 || cp === 13 || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || cp >= 0x10000;

/** Text für XML: Sonderzeichen maskieren, und raus mit allem, was in XML nicht stehen darf. */
export function xml(s: string): string {
  let out = '';
  for (const ch of s) {
    if (!allowed(ch.codePointAt(0)!)) continue;
    out += ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : ch;
  }
  return out;
}

function paint(p: Paint): string {
  let out = ` fill="${p.fill ?? 'none'}"`;
  if (p.fill && p.fillOpacity !== undefined && p.fillOpacity < 1) out += ` fill-opacity="${n(p.fillOpacity)}"`;
  if (p.stroke) {
    out += ` stroke="${p.stroke}" stroke-width="${n(p.strokeWidth ?? 1)}"`;
    if (p.dash) out += ` stroke-dasharray="${n(p.dash[0])} ${n(p.dash[1])}"`;
    if (p.round) out += ' stroke-linecap="round" stroke-linejoin="round"';
  }
  if (p.opacity !== undefined && p.opacity < 1) out += ` opacity="${n(p.opacity)}"`;
  return out;
}

const fontFace = (face: Face, data: string) =>
  `@font-face{font-family:'${face.family}';font-style:normal;font-weight:${face.weight};src:url(data:font/woff2;base64,${data}) format('woff2');` +
  `${face.embed?.range ? `unicode-range:${face.embed.range};` : ''}}`;

export function toSvg(scene: Scene, opts: SvgOptions): string {
  const page = pageOf(scene, opts.margin);
  const defs: string[] = [];
  const glyphIds = new Map<string, string>();
  let clips = 0;

  const draw = (node: Node): string => {
    switch (node.t) {
      case 'rect':
        return `<rect x="${n(node.x)}" y="${n(node.y)}" width="${n(node.w)}" height="${n(node.h)}"${node.r ? ` rx="${n(node.r)}"` : ''}${paint(node)}/>`;
      case 'ellipse':
        return `<ellipse cx="${n(node.cx)}" cy="${n(node.cy)}" rx="${n(node.rx)}" ry="${n(node.ry)}"${paint(node)}/>`;
      case 'path': {
        const move = node.at ? `translate(${n(node.at.x)} ${n(node.at.y)})` : '';
        const size = node.scale ? `scale(${Math.round(node.scale.x * 10000) / 10000} ${Math.round(node.scale.y * 10000) / 10000})` : '';
        const transform = move || size ? ` transform="${[move, size].filter(Boolean).join(' ')}"` : '';
        return `<path d="${node.d}"${transform}${paint(node)}/>`;
      }
      case 'image': {
        const img = scene.images.get(node.key);
        if (!img) return '';
        return `<image x="${n(node.x)}" y="${n(node.y)}" width="${n(node.w)}" height="${n(node.h)}" preserveAspectRatio="xMidYMid slice"` +
          `${node.opacity !== undefined && node.opacity < 1 ? ` opacity="${n(node.opacity)}"` : ''} href="data:${img.mime};base64,${img.data.toString('base64')}"/>`;
      }
      case 'text': {
        if (!node.lines.length) return '';
        const { style } = node;
        const opacity = node.opacity !== undefined && node.opacity < 1 ? ` opacity="${n(node.opacity)}"` : '';
        if (opts.text === 'outline') {
          let out = `<g fill="${node.color}"${opacity}>`;
          for (const line of node.lines) {
            for (const run of line.runs) {
              for (const g of glyphs(run, style)) {
                let id = glyphIds.get(g.key);
                if (!id) {
                  id = `g${glyphIds.size}`;
                  glyphIds.set(g.key, id);
                  defs.push(`<path id="${id}" d="${g.d}"/>`);
                }
                const s = Math.round(g.scale * 100000) / 100000;
                out += `<use href="#${id}" transform="translate(${n(line.x + run.x + g.x)} ${n(line.y + g.y)}) scale(${s} ${-s})"/>`;
              }
            }
          }
          return `${out}</g>`;
        }
        // Im SVG steht die Strichstärke der Schrift, mit der gemessen wurde – nicht die gewünschte dazwischen (550 → 500)
        const weight = chainFor(style.role, style.weight)[0].weight;
        let out = `<g font-family="${CSS_FAMILY[style.role]}" font-size="${n(style.size)}" font-weight="${weight}" fill="${node.color}"` +
          `${style.tracking ? ` letter-spacing="${n(style.tracking)}"` : ''}${opacity}>`;
        for (const line of node.lines) {
          out += line.centered
            ? `<text x="${n(line.x + line.width / 2)}" y="${n(line.y)}" text-anchor="middle" xml:space="preserve">${xml(line.text)}</text>`
            : `<text x="${n(line.x)}" y="${n(line.y)}" xml:space="preserve">${xml(line.text)}</text>`;
        }
        return `${out}</g>`;
      }
      case 'group': {
        let inner = node.children.map(draw).join('');
        if (!inner) return '';
        if (node.clip) {
          const id = `c${++clips}`;
          const c = node.clip;
          defs.push(`<clipPath id="${id}"><rect x="${n(c.x)}" y="${n(c.y)}" width="${n(c.w)}" height="${n(c.h)}"${c.r ? ` rx="${n(c.r)}"` : ''}/></clipPath>`);
          inner = `<g clip-path="url(#${id})">${inner}</g>`;
        }
        if (node.href && opts.text === 'text') inner = `<a href="${xml(node.href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
        return node.id ? `<g id="item-${xml(node.id)}" data-type="${node.kind ?? ''}">${inner}</g>` : inner;
      }
    }
  };

  const body = scene.nodes.map(draw).join('\n');
  if (opts.text === 'text') {
    const faces = [...scene.faces].filter((f) => f.embed).sort((a, b) => a.id.localeCompare(b.id));
    const css = faces.map((f) => [f, embedData(f)] as const).filter(([, data]) => data).map(([f, data]) => fontFace(f, data!)).join('\n');
    if (css) defs.unshift(`<style>\n${css}\n</style>`);
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${page.w}" height="${page.h}" viewBox="${page.x} ${page.y} ${page.w} ${page.h}">`,
    ...(opts.title ? [`<title>${xml(opts.title)}</title>`] : []),
    ...(defs.length ? [`<defs>\n${defs.join('\n')}\n</defs>`] : []),
    ...(opts.background === false ? [] : [`<rect x="${page.x}" y="${page.y}" width="${page.w}" height="${page.h}" fill="${scene.theme.canvas}"/>`]),
    body,
    '</svg>',
    '',
  ].join('\n');
}
