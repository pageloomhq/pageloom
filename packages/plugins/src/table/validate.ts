import { type BlockPlugin, checkFormat, RenderError, type ValidationIssue } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import { CELL_RUNS, type TableBlock } from './data';

// Items 2.4 and later.
const NOT_YET = [
  'rows',
  'headerColumn',
  'rowHeights',
  'carryForward',
  'continuationRows',
  'columnsFrom',
] as const;

export const validate: BlockPlugin<TableBlock>['validate'] = (block, { values, path }) => {
  const issues: ValidationIssue[] = [...unsupported(block, NOT_YET, path)];
  // A footer on every page comes with the rows a table adds at each break (2.4d).
  if (block.footer === 'everyPage') {
    issues.push(issue('render.unsupported', `${path}.footer`, 'A footer row on every page.'));
  }
  block.columns.forEach(({ cell = [] }, i) => {
    cell.forEach((run, at) => {
      if (!CELL_RUNS.has(run.r)) {
        const detail = `"${run.r}" runs in a column's cell.`;
        issues.push(issue('render.unsupported', `${path}.columns[${i}].cell[${at}]`, detail));
      }
    });
  });
  block.columns.forEach((column, i) => {
    if (column.align === 'stretch') {
      issues.push(issue('render.unsupported', `${path}.columns[${i}].align`));
    }
  });
  if ((block.headerRows ?? 1) > 1) {
    issues.push(issue('render.unsupported', `${path}.headerRows`));
  }
  if (block.columns.length === 0) {
    issues.push(issue('render.unsupported', `${path}.columns`, 'A table without columns.'));
  }
  if (block.binding === undefined) {
    issues.push(issue('render.unsupported', `${path}.binding`, 'A table without a binding.'));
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
  const { binding } = block;
  check(() => values.list(binding));
  return issues;
};
