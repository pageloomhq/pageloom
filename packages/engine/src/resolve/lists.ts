// Numbers the paragraphs of lists, in document order, and sets each one's marker and indent as
// text and paragraph settings (adr/0077).
import type { Block, ListStyle, NumberStyle } from '@pageloom/core';
import { renderError } from '../render/error';
import type { HeldBy } from './expand';
import { formatNumber } from './number-format';

/** Points of indent for each level, which is also the room for the marker. */
export const LEVEL_INDENT = 24;

// What the fonts that come with Pageloom cover: ◦ ▪ and ☐ are in none of them, so a template whose
// fonts have them sets them with `format`.
const BULLETS = ['•', '–', '‣'] as const;
const NUMBER_STYLES: readonly NumberStyle[] = ['1', 'a', 'i'];
const TOKEN = /%([1-6])(?::([1aAiI]))?/g;

/** The marker of an item: its text, with the counters of the levels above it as they stand. */
export function markerOf(list: ListStyle, counters: readonly (number | undefined)[], at: string) {
  const { kind, level, format } = list;
  if (kind !== 'number')
    return format ?? (kind === 'check' ? '[ ]' : (BULLETS[level % 3] as string));
  const shown = format ?? `%${level + 1}:${NUMBER_STYLES[level % 3]}.`;
  return shown.replace(TOKEN, (_, place: string, style?: NumberStyle) => {
    const upTo = Number(place) - 1;
    if (upTo > level) {
      throw renderError(
        'render.unsupported',
        at,
        `The format counts level ${place}, below this one.`,
      );
    }
    // A level that was never counted shows 1.
    return formatNumber(counters[upTo] ?? 1, style ?? '1');
  });
}

/** Blocks with the paragraphs of lists numbered, wherever the blocks hold others. */
export function numberLists(blocks: readonly Block[], heldBy: HeldBy): Block[] {
  let counters: (number | undefined)[] = [];
  let active = false;
  const walk = (list: readonly Block[]): Block[] =>
    list.map((block) => {
      const held = heldBy(block);
      if (held) {
        // A container is passed through: a list goes on across what it holds.
        const shown = held.blocks.map((child) => walk([child]));
        return held.with(shown);
      }
      const { paragraph } = block as Block & {
        paragraph?: { list?: ListStyle; direction?: string };
      };
      const list = block.t === 'paragraph' ? paragraph?.list : undefined;
      if (!list) {
        active = false;
        return block;
      }
      const { level } = list;
      if (paragraph?.direction === 'rtl') {
        throw renderError(
          'render.unsupported',
          `${block.id}.paragraph.direction`,
          'Right-to-left list items.',
        );
      }
      if (!Number.isInteger(level) || level < 0 || level > 5) {
        throw renderError('render.unsupported', `${block.id}.paragraph.list.level`, 'From 0 to 5.');
      }
      if (!active || list.restart) counters = list.restart ? counters.slice(0, level) : [];
      active = true;
      const first = counters[level] === undefined;
      counters[level] = list.restart
        ? (list.start ?? 1)
        : first
          ? (list.start ?? 1)
          : (counters[level] as number) + 1;
      // What is deeper starts again.
      counters.length = level + 1;
      return withMarker(block, list, markerOf(list, counters, `${block.id}.paragraph.list.format`));
    });
  return walk(blocks);
}

/** The paragraph with its marker and a tab in front of its text, hung at its level's indent. */
function withMarker(block: Block, list: ListStyle, marker: string): Block {
  const { paragraph = {}, runs } = block as Block & {
    paragraph?: Record<string, unknown> & { indent?: Record<string, number>; tabStops?: unknown[] };
    runs: Block[];
  };
  const { list: _, indent = {}, tabStops = [], ...rest } = paragraph;
  if (indent.firstLine !== undefined || indent.hanging !== undefined) {
    throw renderError('render.unsupported', `${block.id}.paragraph.indent`, 'A list sets its own.');
  }
  if (rest.dropCap !== undefined) {
    throw renderError('render.unsupported', `${block.id}.paragraph.dropCap`, 'Not in a list.');
  }
  const start = LEVEL_INDENT * (list.level + 1) + (indent.start ?? 0);
  return {
    ...block,
    runs: [{ r: 'text', text: marker }, { r: 'text', text: '\t' }, ...runs],
    paragraph: {
      ...rest,
      indent: { ...indent, start, hanging: LEVEL_INDENT },
      tabStops: [...tabStops, { position: start, kind: 'left' }],
    },
  } as Block;
}
