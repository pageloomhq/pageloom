import type { BlockPlugin, ValidationIssue } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import type { TableBlock } from './data';

// Items 2.4 and later.
const NOT_YET = [
  'rows',
  'headerColumn',
  'rowHeights',
  'carryForward',
  'continuationRows',
  'columnsFrom',
  'rowStyleWhen',
] as const;
const COLUMN_NOT_YET = ['min', 'cell', 'footer', 'format'] as const;

export const validate: BlockPlugin<TableBlock>['validate'] = (block, { data, path }) => {
  const issues: ValidationIssue[] = [
    ...unsupported(block, NOT_YET, path),
    ...block.columns.flatMap((column, i) =>
      unsupported(column, COLUMN_NOT_YET, `${path}.columns[${i}]`),
    ),
  ];
  // There is no footer row yet, so only the default may be asked for.
  if (block.footer !== undefined && block.footer !== 'lastPage') {
    issues.push(issue('render.unsupported', `${path}.footer`));
  }
  block.columns.forEach((column, i) => {
    if (column.align === 'stretch') {
      issues.push(issue('render.unsupported', `${path}.columns[${i}].align`));
    }
  });
  if ((block.headerRows ?? 1) > 1) {
    issues.push(issue('render.unsupported', `${path}.headerRows`));
  }
  if (block.columns.some((column) => column.width === 'auto')) {
    issues.push(issue('render.unsupported', `${path}.columns`, 'Automatic column widths.'));
  }
  if (block.columns.length === 0) {
    issues.push(issue('render.unsupported', `${path}.columns`, 'A table without columns.'));
  }
  if (block.binding === undefined) {
    issues.push(issue('render.unsupported', `${path}.binding`, 'A table without a binding.'));
    return issues;
  }
  const bound = block.binding.split('.').reduce<unknown>((value, key) => {
    return typeof value === 'object' && value !== null && Object.hasOwn(value, key)
      ? (value as Record<string, unknown>)[key]
      : undefined;
  }, data);
  if (bound === undefined) issues.push(issue('data.required', block.binding));
  else if (!Array.isArray(bound)) issues.push(issue('data.type', block.binding));
  return issues;
};
