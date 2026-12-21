// What a reference to a block reads: the number and text of its caption, or a heading's text (adr/0079).
import type { Block, Run } from '@pageloom/core';
import type { ValueReader } from '../contracts/plugin';
import { renderError } from '../render/error';
import type { Captioned } from './captions';
import type { HeldBy } from './expand';

/** The blocks of the body by ID. */
export type Blocks = ReadonlyMap<string, Block>;

/** Every block the bodies show, by ID, through the blocks that hold others. */
export function indexBlocks(bodies: readonly (readonly Block[])[], heldBy: HeldBy): Blocks {
  const found = new Map<string, Block>();
  const walk = (list: readonly Block[]) => {
    for (const block of list) {
      found.set(block.id, block);
      const held = heldBy(block);
      if (held) walk(held.blocks);
    }
  };
  for (const body of bodies) walk(body);
  return found;
}

/** The text of runs, as they show without pages: text, fields and line breaks. */
/** What text outside the page shows for redacted text. */
export const REDACTED = '[redacted]';

export function plain(runs: readonly Run[], values: ValueReader): string {
  return runs
    .map((run) => {
      // Bookmarks, references and running titles never show redacted text (adr/0216).
      if ((run.r === 'text' || run.r === 'field') && run.marks?.redact !== undefined) {
        return REDACTED;
      }
      if (run.r === 'text') return run.text;
      if (run.r === 'field') return values.text(run.path, run.format);
      return run.r === 'break' ? ' ' : '';
    })
    .join('');
}

/**
 * The number or the text of the block `target`, for the reference at `path`. A number is a numbered
 * caption's label and count; a text is a heading's, or a captioned block's caption.
 */
export function referenceText(
  show: 'number' | 'title',
  target: string,
  path: string,
  blocks: Blocks,
  captions: ReadonlyMap<string, Captioned>,
  valuesOf: (id: string) => ValueReader,
): string {
  const caption = captions.get(target);
  const block = blocks.get(target);
  if (show === 'number') {
    if (caption?.label !== undefined) return caption.label;
    throw renderError('render.unsupported', path, `"${target}" has no numbered caption.`);
  }
  if (block?.t === 'heading') return plain(block.runs, valuesOf(target));
  if (caption) return plain(caption.runs, valuesOf(target));
  throw renderError(
    'render.unsupported',
    path,
    `"${target}" is not a heading or a captioned block.`,
  );
}
