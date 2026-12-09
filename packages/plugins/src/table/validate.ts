import { type BlockPlugin, checkFormat, RenderError, type ValidationIssue } from '@pageloom/engine';
import { strokeIssues } from '../shared/container';
import { issue } from '../shared/issues';
import { carriedColumn } from './carry';
import { CELL_RUNS, type TableBlock } from './data';
import { gridOf } from './static';

// What only a bound table adds at its breaks (adr/0074).
const AT_BREAKS = ['carryForward', 'continuationRows', 'columnsFrom', 'groups'] as const;

// What a column of a static table does not take: its cells and header are in its rows (adr/0072).
const BOUND_ONLY = ['header', 'path', 'cell', 'footer', 'format'] as const;

/** Issues with the rows of a static table. */
function staticIssues(block: TableBlock, path: string): ValidationIssue[] {
  const { rows = [], rowHeights = [] } = block;
  const issues: ValidationIssue[] = [];
  const unsupported = (at: string, detail?: string) =>
    issues.push(issue('render.unsupported', at, detail));
  if (rows.length === 0) unsupported(`${path}.rows`, 'A table without rows.');
  if (block.rowStyleWhen?.length) unsupported(`${path}.rowStyleWhen`, 'Styles of bound rows.');
  for (const key of AT_BREAKS) {
    if (block[key] !== undefined)
      unsupported(`${path}.${key}`, 'Rows a bound table adds at its breaks.');
  }
  if (block.footer === 'everyPage')
    unsupported(`${path}.footer`, 'A static table has no footer row.');
  block.columns.forEach((column, i) => {
    for (const key of BOUND_ONLY) {
      if (column[key] !== undefined) {
        unsupported(`${path}.columns[${i}].${key}`, 'A static table has its cells in its rows.');
      }
    }
  });
  for (const problem of gridOf(block).problems) {
    // The grid names its places from the block's ID.
    unsupported(`${path}${problem.path.slice(block.id.length)}`, problem.detail);
  }
  for (const [r, row] of rows.entries()) {
    for (const [c, cell] of row.entries()) {
      if (!cell) continue;
      const at = `${path}.rows[${r}][${c}]`;
      // Text is aligned by the blocks a cell holds.
      if (cell.align !== undefined) unsupported(`${at}.align`, 'Align the blocks in the cell.');
      if (cell.background && cell.background.kind !== 'solid') {
        unsupported(`${at}.background`, 'Only solid colours.');
      }
      for (const [side, stroke] of Object.entries(cell.borders ?? {})) {
        issues.push(...strokeIssues(stroke, `${at}.borders.${side}`));
      }
    }
  }
  if (rowHeights.length > rows.length) {
    unsupported(`${path}.rowHeights`, 'More heights than rows.');
  }
  rowHeights.forEach(({ mode, value }, r) => {
    if (mode !== 'auto' && value === undefined) {
      unsupported(`${path}.rowHeights[${r}].value`, `A ${mode} height needs a value.`);
    }
  });
  return issues;
}

export const validate: BlockPlugin<TableBlock>['validate'] = (block, { values, path }) => {
  const issues: ValidationIssue[] = [];
  // A footer on every page comes with the rows a table adds at each break (2.4d).
  if (block.carryForward !== undefined && carriedColumn(block) === undefined) {
    const detail = 'It names the path of no column.';
    issues.push(issue('render.unsupported', `${path}.carryForward`, detail));
  }
  block.columns.forEach(({ cell = [] }, i) => {
    cell.forEach((run, at) => {
      if (!CELL_RUNS.has(run.r)) {
        const detail = `"${run.r}" runs in a column's cell.`;
        issues.push(issue('render.unsupported', `${path}.columns[${i}].cell[${at}]`, detail));
      }
    });
  });
  const fixed = block.rows !== undefined;
  block.columns.forEach((column, i) => {
    // In a static table, the blocks in its cells align their text.
    if (column.align === 'stretch' || (fixed && column.align !== undefined)) {
      issues.push(issue('render.unsupported', `${path}.columns[${i}].align`));
    }
  });
  if (block.columns.length === 0) {
    issues.push(issue('render.unsupported', `${path}.columns`, 'A table without columns.'));
  }
  if (fixed) {
    if (block.binding !== undefined) {
      const detail = 'A table has a binding or rows, not both.';
      issues.push(issue('render.unsupported', `${path}.binding`, detail));
    }
    return [...issues, ...staticIssues(block, path)];
  }
  if ((block.headerRows ?? 1) > 1) {
    const detail = 'More than one header row in a bound table.';
    issues.push(issue('render.unsupported', `${path}.headerRows`, detail));
  }
  if (block.rowHeights?.length) {
    const detail = 'Heights of bound rows.';
    issues.push(issue('render.unsupported', `${path}.rowHeights`, detail));
  }
  if (block.binding === undefined) {
    const detail = 'A table needs a binding or rows.';
    issues.push(issue('render.unsupported', `${path}.binding`, detail));
    return issues;
  }
  const check = (task: () => void) => {
    try {
      task();
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      issues.push(...error.errors.map((found) => ({ ...found, severity: 'error' as const })));
    }
  };
  // Checked here too, so that a table without rows reports them.
  block.columns.forEach(({ format, cell = [] }, i) => {
    if (format !== undefined) check(() => checkFormat(format, `${path}.columns[${i}].format`));
    cell.forEach((run, at) => {
      if (run.r === 'field' && run.format !== undefined) {
        check(() => checkFormat(run.format as never, `${path}.columns[${i}].cell[${at}].format`));
      }
    });
  });
  const { binding, columnsFrom, groups } = block;
  const paths = block.columns.map((column) => column.path);
  // Columns are added and summed by the path of a column (adr/0075).
  if (columnsFrom?.insertAfter !== undefined && !paths.includes(columnsFrom.insertAfter)) {
    const detail = 'It names the path of no column.';
    issues.push(issue('render.unsupported', `${path}.columnsFrom.insertAfter`, detail));
  }
  for (const [place, runs] of [
    ['columnsFrom.header', columnsFrom?.header],
    ['columnsFrom.cell', columnsFrom?.cell],
    ['groups.header', groups?.header],
  ] as const) {
    runs?.forEach((run, at) => {
      if (!CELL_RUNS.has(run.r)) {
        const detail = `"${run.r}" runs in a ${place.replace('.', "'s ")}.`;
        issues.push(issue('render.unsupported', `${path}.${place}[${at}]`, detail));
      }
    });
  }
  groups?.subtotal?.columns.forEach((named, at) => {
    if (!paths.includes(named)) {
      const detail = 'It names the path of no column.';
      issues.push(issue('render.unsupported', `${path}.groups.subtotal.columns[${at}]`, detail));
    }
  });
  check(() => values.list(binding));
  if (columnsFrom) check(() => values.list(columnsFrom.binding));
  return issues;
};
