import type { BlockPlugin } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import type { ColumnsBlock } from './layout';

/** How many columns the flow needs: one more than the breaks to a column that fall between blocks. */
function needed({ children }: ColumnsBlock): number {
  let columns = 1;
  children.forEach((child, i) => {
    const before = i > 0 && child.breakBefore === 'column';
    const after = i > 0 && children[i - 1]?.breakAfter === 'column';
    if (before || after) columns++;
  });
  return columns;
}

export const validate: BlockPlugin<ColumnsBlock>['validate'] = (block, { path }) => {
  // A style on the block would not reach the blocks inside it, so it is not taken silently.
  const issues = unsupported(block, ['style', 'styleWhen'], path);
  const { count, widths } = block;
  if (widths !== undefined && widths.length > 0) {
    if (widths.length !== count) {
      issues.push(issue('render.unsupported', `${path}.widths`, 'One width for each column.'));
    } else if (widths.some((own) => !(own > 0))) {
      issues.push(issue('render.unsupported', `${path}.widths`, 'Each above zero.'));
    }
  }
  if (needed(block) > count) {
    const detail = 'More column breaks than columns.';
    issues.push(issue('render.unsupported', path, detail));
  }
  return issues;
};
