import { type BlockPlugin, RenderError, type ValidationIssue } from '@pageloom/engine';
import { divide } from '../shared/divide';
import { issue } from '../shared/issues';
import { textRequests } from '../shared/runs';
import { itemsOf, type KeyValueBlock } from './data';
import { layout, measure } from './layout';
import { keyValueSchema } from './schema';

export const keyValue: BlockPlugin<KeyValueBlock> = {
  apiVersion: 1,
  type: 'keyValue',
  version: 1,
  schema: keyValueSchema,
  defaults: { layout: 'columns' },
  validate(block, { values, path }) {
    const issues: ValidationIssue[] = [];
    if ((block.binding === undefined) === (block.items === undefined)) {
      const detail = 'A key-value list takes either items or a binding.';
      issues.push(issue('render.unsupported', `${path}.items`, detail));
    }
    const { labelWidth, binding } = block;
    if (labelWidth !== undefined && (block.layout === 'inline' || !(labelWidth > 0))) {
      const detail = 'Only the columns layout has a label width, above zero.';
      issues.push(issue('render.unsupported', `${path}.labelWidth`, detail));
    }
    if (binding !== undefined) {
      try {
        values.list(binding);
      } catch (error) {
        if (!(error instanceof RenderError)) throw error;
        issues.push(...error.errors.map((found) => ({ ...found, severity: 'error' as const })));
      }
    }
    return issues;
  },
  dataPaths({ binding, items = [] }) {
    if (binding !== undefined) return [binding];
    const runs = items.flatMap(({ label, value }) => [...label, ...value]);
    return runs.flatMap((run) => (run.r === 'field' ? [run.path] : []));
  },
  resources(block, _, values) {
    const runs = itemsOf(block, values).flatMap(({ label, value }) => [...label, ...value]);
    // The space that parts an inline label from its value.
    return textRequests([...runs, { r: 'text', text: ' ' }], block.id);
  },
  measure,
  layout,
  fragment: divide,
  // Its boxes hold only text.
  draw: () => {},
  tags: () => 'Div',
};
