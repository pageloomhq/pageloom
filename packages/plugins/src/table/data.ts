// The strings of a table: its header row and one row for each item of the bound list.
import type { BuiltInBlock, JsonValue, Run } from '@pageloom/core';
import { readPath, renderError, textOf } from '@pageloom/engine';

export type TableBlock = Extract<BuiltInBlock, { t: 'table' }>;

/** One header row, if the table asks for it and a column names a header. */
export const hasHeader = ({ headerRows = 1, columns }: TableBlock) =>
  headerRows > 0 && columns.some((column) => column.header !== undefined);

export function items(block: TableBlock, data: JsonValue): JsonValue[] {
  const { binding = '' } = block;
  const found = readPath(data, binding);
  if (!Array.isArray(found)) throw renderError('data.type', binding);
  return found;
}

/** The cells of the body rows, as runs. */
export function bodyRows(block: TableBlock, data: JsonValue): Run[][][] {
  return items(block, data).map((_, i) =>
    block.columns.map(({ path }) => {
      if (path === undefined) return [];
      const full = `${block.binding}.${i}.${path}`;
      return [{ r: 'text', text: textOf(readPath(data, full), full) }];
    }),
  );
}
