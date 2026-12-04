import type { BlockPlugin, ValidationIssue } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import type { StackBlock } from './data';

export const validate: BlockPlugin<StackBlock>['validate'] = (block, { path }) => {
  // A style on a container would not reach the blocks inside it, so it is not taken silently.
  const issues: ValidationIssue[] = unsupported(
    block,
    ['columns', 'widths', 'style', 'styleWhen'],
    path,
  );
  if (block.align !== undefined && block.align !== 'stretch') {
    issues.push(issue('render.unsupported', `${path}.align`));
  }
  if (block.background && block.background.kind !== 'solid') {
    issues.push(issue('render.unsupported', `${path}.background`, 'Only solid colours.'));
  }
  for (const [side, stroke] of Object.entries(block.border ?? {})) {
    if (stroke.paint.kind !== 'solid') {
      issues.push(issue('render.unsupported', `${path}.border.${side}`, 'Only solid colours.'));
    }
  }
  return issues;
};
