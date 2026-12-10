// Gives each block with a caption the paragraph that shows it, above or below, numbered by its kind in
// document order (adr/0078).
import type { Block, Caption } from '@pageloom/core';
import type { HeldBy } from './expand';

/** The words before a caption's number, unless the template sets a caption style that says otherwise. */
export const CAPTION_LABELS = { figure: 'Figure', table: 'Table', equation: 'Equation' } as const;

/** How far each kind has counted. Shared by the sections of a document, whose numbers go on. */
export type CaptionCounters = Record<Caption['kind'], number>;

export const newCounters = (): CaptionCounters => ({ figure: 0, table: 0, equation: 0 });

export interface CaptionSettings {
  counters: CaptionCounters;
  /** The template names a style `caption`, which the paragraphs use. */
  styled: boolean;
}

/**
 * The blocks with their captions set: a paragraph before or after each block that has one. A caption
 * above stays with its block on the page; one below makes its block stay with it. Inside a container
 * the paginator sees only the container, so there they stand together as the container divides them.
 */
export function numberCaptions(
  blocks: readonly Block[],
  heldBy: HeldBy,
  { counters, styled }: CaptionSettings,
): Block[] {
  const walk = (list: readonly Block[], keeps: boolean): Block[] =>
    list.flatMap((block): Block[] => {
      const held = heldBy(block);
      // Columns carry out the keep rules of what they hold.
      const own = held
        ? (held.with(held.blocks.map((child) => walk([child], block.t === 'columns'))) as Block)
        : block;
      const { caption, ...rest } = own;
      if (!caption) return [own];
      const label = caption.numbered
        ? `${CAPTION_LABELS[caption.kind]} ${++counters[caption.kind]}. `
        : '';
      const above = caption.position === 'above';
      const text = {
        id: `${block.id}.caption`,
        t: 'paragraph',
        ...(styled && { style: 'caption' }),
        runs: [...(label ? [{ r: 'text', text: label }] : []), ...caption.runs],
        ...(keeps && above && { keepWithNext: true }),
      } as Block;
      const shown =
        keeps && !above && rest.keepWithNext === undefined ? { ...rest, keepWithNext: true } : rest;
      return above ? [text, shown as Block] : [shown as Block, text];
    });
  return walk(blocks, true);
}
