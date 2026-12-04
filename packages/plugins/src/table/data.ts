// The strings of a table: its header row and one row for each item of the bound list.
import type { BuiltInBlock, Run } from '@pageloom/core';
import type { ValueReader } from '@pageloom/engine';

export type TableBlock = Extract<BuiltInBlock, { t: 'table' }>;

/** One header row, if the table asks for it and a column names a header. */
export const hasHeader = ({ headerRows = 1, columns }: TableBlock) =>
  headerRows > 0 && columns.some((column) => column.header !== undefined);

/** The cells of the body rows, as runs. */
export function bodyRows({ binding = '', columns }: TableBlock, values: ValueReader): Run[][][] {
  return values.list(binding).map((_, i) =>
    columns.map(({ path, format }) => {
      if (path === undefined) return [];
      return [{ r: 'text', text: values.text(`${binding}.${i}.${path}`, format) }];
    }),
  );
}
