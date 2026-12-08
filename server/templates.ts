import { nanoid } from 'nanoid';
import { tr } from './i18n.ts';
import type { BoardTemplate, Item } from '../shared/types.ts';

let z = 0;
const frame = (title: string, x: number, y: number, w: number, h: number, color: string): Item => ({
  id: nanoid(12), type: 'frame', x, y, w, h, z: ++z, data: { title, color },
});
const note = (text: string, x: number, y: number, color = 'yellow', w = 200, h = 160): Item => ({
  id: nanoid(12), type: 'note', x, y, w, h, z: ++z, data: { text, color },
});
const text = (value: string, x: number, y: number, size = 40): Item => ({
  id: nanoid(12), type: 'text', x, y, w: 720, h: size * 1.3, z: ++z, data: { text: value, size, color: 'auto' },
});
const checklist = (title: string, entries: string[], x: number, y: number): Item => ({
  id: nanoid(12), type: 'checklist', x, y, w: 300, h: 60 + entries.length * 34 + 40, z: ++z,
  data: { title, items: entries.map((t) => ({ id: nanoid(8), text: t, done: false })) },
});

/**
 * Startinhalt für einen neuen Bereich – in der Sprache der Anfrage (`lang`: req.lang; ohne Angabe Englisch).
 * Die Texte stehen in locales/<Sprache>/server-content.json unter templates.<Vorlage>.
 */
export function templateItems(kind: BoardTemplate, lang?: string | null): Item[] {
  z = 0;
  const t = (key: string) => tr(lang, `server-content:templates.${kind}.${key}`);
  switch (kind) {
    case 'project':
      return [
        text(t('title'), 0, -110),
        frame(t('goal'), 0, 0, 620, 440, 'yellow'),
        frame(t('milestones'), 660, 0, 620, 440, 'blue'),
        frame(t('who'), 1320, 0, 620, 440, 'green'),
        frame(t('risks'), 0, 480, 620, 440, 'red'),
        frame(t('questions'), 660, 480, 620, 440, 'orange'),
        frame(t('decisions'), 1320, 480, 620, 440, 'purple'),
        note(t('goalNote'), 40, 60, 'yellow'),
        checklist(t('milestones'), [t('start'), t('midpoint'), t('done')], 700, 60),
        note(t('risksNote'), 40, 540, 'red'),
        note(t('questionsNote'), 700, 540, 'orange'),
      ];
    case 'brainstorm':
      return [
        text(t('title'), 0, -110),
        frame(t('collect'), 0, 0, 1000, 640, 'yellow'),
        frame(t('group'), 1040, 0, 760, 640, 'blue'),
        frame(t('rate'), 0, 680, 1000, 440, 'green'),
        frame(t('next'), 1040, 680, 760, 440, 'orange'),
        note(t('collectNote'), 40, 60, 'yellow', 240, 160),
        note(t('rateNote'), 40, 740, 'green'),
        checklist(t('after'), [t('pickBest'), t('assign'), t('createTasks')], 1080, 740),
      ];
    case 'moodboard':
      return [
        text(t('title'), 0, -110),
        frame(t('inspiration'), 0, 0, 760, 560, 'pink'),
        frame(t('colors'), 800, 0, 760, 560, 'orange'),
        frame(t('examples'), 0, 600, 760, 560, 'green'),
        frame(t('drafts'), 800, 600, 760, 560, 'blue'),
        note(t('dropNote'), 40, 60, 'yellow', 240, 150),
      ];
    case 'gdd':
      return [
        text(t('title'), 0, -110),
        frame(t('vision'), 0, 0, 620, 440, 'yellow'),
        frame(t('coreLoop'), 660, 0, 620, 440, 'orange'),
        frame(t('mechanics'), 1320, 0, 620, 440, 'blue'),
        frame(t('story'), 0, 480, 620, 440, 'purple'),
        frame(t('characters'), 660, 480, 620, 440, 'pink'),
        frame(t('questions'), 1320, 480, 620, 440, 'red'),
        note(t('pitchNote'), 40, 60, 'yellow'),
        note(t('loopNote'), 700, 60, 'orange'),
        note(t('questionsNote'), 1360, 540, 'red'),
      ];
    case 'level':
      return [
        text(t('title'), 0, -110),
        frame(t('overview'), 0, 0, 900, 520, 'green'),
        frame(t('sketches'), 940, 0, 900, 520, 'blue'),
        frame(t('enemies'), 0, 560, 900, 520, 'red'),
        frame(t('references'), 940, 560, 900, 520, 'orange'),
        note(t('penNote'), 980, 60, 'blue'),
      ];
    case 'sprint':
      return [
        text(t('title'), 0, -110),
        frame(t('goals'), 0, 0, 560, 480, 'yellow'),
        frame(t('ideas'), 600, 0, 560, 480, 'blue'),
        frame(t('blockers'), 1200, 0, 560, 480, 'red'),
        frame(t('retroGood'), 0, 520, 860, 420, 'green'),
        frame(t('retroBetter'), 900, 520, 860, 420, 'orange'),
        checklist(t('thisWeek'), [t('setGoal'), t('assignTasks'), t('checkResult')], 40, 60),
      ];
    default:
      return [];
  }
}
