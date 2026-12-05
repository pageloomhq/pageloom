import type { BlockPlugin } from '@pageloom/engine';
import { containerIssues } from '../shared/container';
import { issue } from '../shared/issues';
import type { StackBlock } from './layout';

export const validate: BlockPlugin<StackBlock>['validate'] = (block, { path }) => {
  const issues = containerIssues(block, path, ['columns', 'widths']);
  if (block.align !== undefined && block.align !== 'stretch') {
    issues.push(issue('render.unsupported', `${path}.align`));
  }
  return issues;
};
