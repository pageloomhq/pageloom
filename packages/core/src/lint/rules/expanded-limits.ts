// A few small components that include each other many times can expand into a huge document, so the
// block limits must also hold after expansion. Data repetition is not counted.
import { LIMITS } from '../../model/limits';
import type { BlockTree } from '../index-template';
import { lintError, type Rule } from '../issue';

type Size = { blocks: number; depth: number };

export const expandedLimits: Rule = ({ sections, components, componentOrder }) => {
  const { order, cycles } = componentOrder;
  // A cycle has no finite expansion; it is reported by its own rule.
  if (cycles.length > 0) return [];

  const sizes = new Map<string, Size>();
  const expand = (tree: BlockTree): Size => {
    let { blocks, depth } = tree;
    for (const use of tree.uses) {
      const used = sizes.get(use.name);
      if (!used) continue;
      // Capped: doubling at every level would overflow to Infinity.
      blocks = Math.min(blocks + used.blocks, LIMITS.blocks + 1);
      depth = Math.max(depth, use.depth + used.depth);
    }
    return { blocks, depth };
  };
  for (const name of order) sizes.set(name, expand(components.get(name) as BlockTree));

  const total = expand(sections);
  const issues = [];
  if (total.depth > LIMITS.blockDepth) {
    issues.push(lintError('lint.expanded_depth', 'sections', { depth: total.depth }));
  }
  if (total.blocks > LIMITS.blocks) {
    issues.push(lintError('lint.expanded_blocks', 'sections', { blocks: total.blocks }));
  }
  return issues;
};
