// Fills each `toc` block with a paragraph for every heading of the levels it lists: the heading's text
// as a link, a dot leader and the page the heading stands on (adr/0081).
import type { Block, PageloomError } from '@pageloom/core';
import { renderError } from '../render/error';
import type { HeldBy } from './expand';

/** Points of indent for each heading level below the first. */
export const ENTRY_INDENT = 18;

export interface ContentsSettings {
  /** The text of a heading, as the body shows it. */
  titleOf: (heading: Block) => string;
  /** The template names a style `toc`, which the entries use. */
  styled: boolean;
  /** Where blocks that list nothing are reported. */
  warnings: PageloomError[];
}

/**
 * The bodies with their contents filled. The headings of all sections are listed in document order, so
 * a contents in one section lists those of the next. `widths` are the sections' content widths, where
 * the page numbers end.
 */
export function fillContents(
  bodies: readonly (readonly Block[])[],
  widths: readonly number[],
  heldBy: HeldBy,
  { titleOf, styled, warnings }: ContentsSettings,
): Block[][] {
  const headings: { block: Block; level: number }[] = [];
  const collect = (list: readonly Block[]) => {
    for (const block of list) {
      if (block.t === 'heading') headings.push({ block, level: block.level ?? 1 });
      const held = heldBy(block);
      if (held) collect(held.blocks);
    }
  };
  for (const body of bodies) collect(body);

  const entriesOf = (block: Block & { levels: number[] }, width: number): Block[] => {
    const { levels } = block;
    if (levels.length === 0) {
      throw renderError('render.unsupported', `${block.id}.levels`, 'List at least one level.');
    }
    const shown = headings.filter(({ level }) => levels.includes(level));
    if (shown.length === 0) {
      const { errors } = renderError(
        'render.unsupported',
        block.id,
        'The contents lists no heading: none has these levels.',
      );
      warnings.push(...errors);
    }
    return shown.map(
      ({ block: heading, level }, at): Block =>
        ({
          id: `${block.id}.e${at + 1}`,
          t: 'paragraph',
          ...(styled && { style: 'toc' }),
          runs: [
            { r: 'text', text: titleOf(heading), marks: { link: `#${heading.id}` } },
            { r: 'text', text: '\t' },
            { r: 'ref', target: heading.id, show: 'page' },
          ],
          paragraph: {
            indent: { start: ENTRY_INDENT * (level - 1) },
            tabStops: [{ position: width, kind: 'right', leader: 'dot' }],
          },
        }) as Block,
    );
  };

  const refuseHeld = (list: readonly Block[]) => {
    for (const block of list) {
      if (block.t === 'toc') {
        const detail = 'A contents stands in the body of a section, not inside another block.';
        throw renderError('render.unsupported', block.id, detail);
      }
      const held = heldBy(block);
      if (held) refuseHeld(held.blocks);
    }
  };

  return bodies.map((body, at) =>
    body.flatMap((block): Block[] => {
      if (block.t === 'toc')
        return entriesOf(block as Block & { levels: number[] }, widths[at] as number);
      const held = heldBy(block);
      if (held) refuseHeld(held.blocks);
      return [block];
    }),
  );
}
