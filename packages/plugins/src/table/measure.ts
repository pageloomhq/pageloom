// What a table needs across: the widest word and line of each column, by its widths.
import type { MeasureContext, Measurement } from '@pageloom/engine';
import { sizeOfColumns } from '../shared/columns';
import { textContent } from '../shared/runs';
import { bodyRows, hasHeader, type TableBlock } from './data';
import { PADDING } from './layout';

export function measure(block: TableBlock, ctx: MeasureContext): Measurement {
  const body = bodyRows(block, ctx.values);
  // A table hidden for want of rows takes no room.
  if (body.length === 0 && block.whenEmpty === 'hide') return { min: 0, max: 0 };
  const header = hasHeader(block) ? [block.columns.map((column) => column.header ?? [])] : [];
  const rows = [...header, ...body];
  return sizeOfColumns(
    block.columns.map((column) => column.width),
    (column) => {
      let min = 0;
      let max = 0;
      for (const row of rows) {
        const content = textContent(row[column] ?? [], ctx.style, ctx, block.id);
        const size = ctx.text.measure(content);
        min = Math.max(min, size.min);
        max = Math.max(max, size.max);
      }
      return { min: min + 2 * PADDING, max: max + 2 * PADDING };
    },
    0,
  );
}
