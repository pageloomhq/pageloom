// Table and list fields. pdfme stores their content as JSON in a string.
import * as build from '../../builder';
import type { Column, Marks, TableCell } from '../../model/types';
import { type Context, type Converted, isFixed } from './context';
import { num, obj, own, type PdfmeField, parseJson, str } from './input';
import { readAlign, textRuns, textStyle } from './text';

const MAX_LIST_LEVEL = 5;

const cellText = (value: unknown): string =>
  typeof value === 'number' || typeof value === 'boolean' ? String(value) : str(value);

/** The rows of a table's content; empty if it is blank, `undefined` if it is not a table. */
function readRows(value: unknown): string[][] | undefined {
  if (value === undefined || value === '') return [];
  const rows = parseJson(value);
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) return undefined;
  return rows.map((row: unknown[]) => row.map(cellText));
}

const percent = (value: number) =>
  `${Math.min(999, Math.max(0, Math.round(value * 100) / 100))}%` as const;

/** `undefined` if a fixed table has too many cells. */
export function convertTable(
  context: Context,
  field: PdfmeField,
  repeated: boolean,
): Converted | undefined {
  const { schema, path } = field;
  const head = Array.isArray(schema.head) ? schema.head.map(cellText) : [];
  const widths = Array.isArray(schema.headWidthPercentages) ? schema.headWidthPercentages : [];
  let rows = readRows(own(schema, 'content'));
  if (!rows) {
    context.warn('convert.pdfme_content', `${path}.content`);
    rows = [];
  }
  // Not `Math.max(...)`: a long list of rows would overflow the call stack.
  const count = rows.reduce(
    (n, row) => Math.max(n, row.length),
    Math.max(head.length, widths.length),
  );

  const fixed = isFixed(field, repeated);
  if (fixed) {
    context.cellBudget -= count * rows.length;
    if (context.cellBudget < 0) {
      context.warn('convert.pdfme_table_size', path);
      return undefined;
    }
  }

  if (['tableStyles', 'headStyles', 'bodyStyles'].some((key) => key in schema)) {
    context.warn('convert.pdfme_table_style', path);
  }
  const columnStyles = obj(schema.columnStyles);
  if (Object.values(obj(columnStyles.cellType)).includes('image')) {
    context.warn('convert.pdfme_table_images', path);
  }
  const body = obj(schema.bodyStyles);
  const headStyle = textStyle(context, obj(schema.headStyles), `${path}.headStyles`);
  const { align: headAlign, lineHeight, ...headMarks } = headStyle;
  const marks: Marks = headMarks;
  const alignments = obj(columnStyles.alignment);
  const showHead = schema.showHead !== false;

  const columns = Array.from({ length: count }, (_, i): Column => {
    const width = num(widths[i]);
    const align = readAlign(alignments[i]) ?? readAlign(body.alignment);
    return {
      ...(width > 0 && { width: percent(width) }),
      ...(showHead && { header: [build.text(head[i] ?? '', marks)] }),
      ...(align && align !== 'justify' && { align }),
    };
  });

  // The column sets the alignment of each cell, so the table's style must not.
  const { align: _align, ...style } = textStyle(context, body, `${path}.bodyStyles`);
  const options = {
    style: context.style(style),
    headerRows: showHead ? 1 : 0,
    repeatHeaderRows: schema.repeatHead === true,
  };

  if (!fixed) {
    const binding = context.dataName(field.name, path);
    context.addSample(binding, rows);
    const bound = columns.map((column, i) => ({ ...column, path: String(i) }));
    return { block: build.table(bound, { ...options, binding }), grows: true };
  }

  if (rows.some((row) => row.some((cell) => cell.includes('{')))) {
    context.warn('convert.pdfme_expression', `${path}.content`);
  }
  const cells = rows.map((row) =>
    columns.map((column, i): TableCell => {
      const paragraph = build.paragraph(textRuns(row[i] ?? ''));
      return { blocks: [paragraph], ...(column.align && { align: column.align }) };
    }),
  );
  return { block: build.table(columns, { ...options, rows: cells }), grows: true };
}

export function convertList(context: Context, field: PdfmeField, repeated: boolean): Converted {
  const { schema, path } = field;
  const value = str(schema.content);
  const parsed = parseJson(value);
  const lines = Array.isArray(parsed)
    ? parsed.map(cellText)
    : value.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n').filter(Boolean);
  // Leading tabs give an item's level.
  const items = lines.map((line) => {
    let level = 0;
    while (line[level] === '\t') level += 1;
    return { level: Math.min(level, MAX_LIST_LEVEL), text: line.slice(level) };
  });
  const ordered = schema.listStyle === 'ordered';
  const style = context.style(textStyle(context, schema, path));
  if (['markerWidth', 'markerGap', 'itemSpacing', 'indentSize'].some((key) => num(schema[key]))) {
    context.warn('convert.pdfme_list_spacing', path);
  }

  if (!isFixed(field, repeated)) {
    const binding = context.dataName(field.name, path);
    if (items.some((item) => item.level > 0)) context.warn('convert.pdfme_list_levels', path);
    context.addSample(
      binding,
      items.map((item) => item.text),
    );
    const block = build.block({ t: 'list', ordered, items: [], binding, style });
    return { block, grows: true };
  }

  const kind = ordered ? 'number' : 'bullet';
  const blocks = items.map(({ level, text }) => [
    build.paragraph(textRuns(text), { paragraph: { list: { kind, level } } }),
  ]);
  return { block: build.block({ t: 'list', ordered, items: blocks, style }), grows: true };
}
