// Finds the blocks held inside a block, wherever it keeps them: children, list items or cells.
import type { Block } from '@pageloom/core';

// Free JSON, in which nothing is a block.
const FREE = new Set(['meta', 'props']);

export function blocksWithin(block: Block): Block[] {
  const found: Block[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (typeof value === 'object' && value !== null) {
      const { t, id } = value as Partial<Block>;
      if (typeof t === 'string' && typeof id === 'string') found.push(value as Block);
      for (const [key, child] of Object.entries(value)) {
        if (!FREE.has(key)) visit(child);
      }
    }
  };
  for (const [key, child] of Object.entries(block)) {
    if (!FREE.has(key)) visit(child);
  }
  return found;
}
