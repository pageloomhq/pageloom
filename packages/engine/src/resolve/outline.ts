// The bookmarks of a document: its outline, in the order the blocks stand on the pages (adr/0080).
import type { Block } from '@pageloom/core';
import type { Page } from '../contracts/pagination';
import type { ValueReader } from '../contracts/plugin';
import { renderError } from '../render/error';
import type { Captioned } from './captions';
import { type Blocks, plain } from './refs';

export interface OutlineEntry {
  /** The block the entry leads to: where it first stands. */
  blockId: string;
  title: string;
  /** From 1 to 6. */
  level: number;
  /** The number of its page in the document. */
  page: number;
}

/** The text of a bookmark that sets none: a heading's, or the text of a block's caption. */
function titleOf(
  block: Block,
  captions: ReadonlyMap<string, Captioned>,
  valuesOf: (id: string) => ValueReader,
): string {
  const { bookmark } = block;
  if (typeof bookmark === 'string') return bookmark;
  if (block.t === 'heading') return plain(block.runs, valuesOf(block.id));
  const caption = captions.get(block.id);
  if (caption) return plain(caption.runs, valuesOf(block.id));
  const detail = 'A bookmark with no title needs a heading or a caption.';
  throw renderError('render.unsupported', `${block.id}.bookmark`, detail);
}

/**
 * The entries of the blocks that ask for a bookmark, in the order they first stand on the pages. A
 * heading's level is its own; another block is one level under the entry before it.
 */
export function outlineOf(
  pages: readonly Page[],
  blocks: Blocks,
  captions: ReadonlyMap<string, Captioned>,
  valuesOf: (id: string) => ValueReader,
): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  const seen = new Set<string>();
  const visit = (box: Page['content'][number]['box'], page: number) => {
    const block = blocks.get(box.id);
    if (block?.bookmark && !seen.has(box.id)) {
      seen.add(box.id);
      const title = titleOf(block, captions, valuesOf).trim();
      if (title === '') {
        throw renderError('render.unsupported', `${block.id}.bookmark`, 'The title is empty.');
      }
      const level =
        block.t === 'heading' ? (block.level ?? 1) : Math.min(6, (entries.at(-1)?.level ?? 0) + 1);
      entries.push({ blockId: box.id, title, level, page });
    }
    for (const child of box.children) visit(child, page);
  };
  for (const page of pages) for (const { box } of page.content) visit(box, page.index + 1);
  return entries;
}
