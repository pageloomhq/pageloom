// The formula editor's view of the math tree (4.9; docs/specs/math-chem-design.md, section 7): row keys
// shared with the engine worker, which marks caret places under them, and hit testing on those marks.
import {
  type Block,
  type MathCursor,
  type MathPath,
  type MathRow,
  mathSlots,
  type TemplateDocument,
  walkTemplate,
} from '@pageloom/core';

/** A row's key: its path as `node.slot` steps joined by `/`; the root is ''. */
export const pathKey = (path: MathPath) => path.map(([node, slot]) => `${node}.${slot}`).join('/');

export function keyPath(key: string): MathPath {
  if (key === '') return [];
  return key.split('/').map((step) => {
    const [node, slot] = step.split('.').map(Number);
    return [node ?? 0, slot ?? 0] as const;
  });
}

/** Every row of the tree under its key. */
export function rowKeys(tree: MathRow): Map<MathRow, string> {
  const keys = new Map<MathRow, string>();
  const walk = (row: MathRow, path: MathPath) => {
    keys.set(row, pathKey(path));
    row.items.forEach((node, i) => {
      for (const [s, slot] of mathSlots(node).entries()) walk(slot, [...path, [i, s]]);
    });
  };
  walk(tree, []);
  return keys;
}

/** A caret place (or, with `index` -1, a row's box) in points from the drawing's top-left corner. */
export interface FormulaMark {
  row: string;
  index: number;
  x: number;
  top: number;
  bottom: number;
  width?: number;
}

/** The caret's mark, if the drawing has it. */
export const caretMark = (
  marks: readonly FormulaMark[],
  cursor: { path: MathPath; index: number },
) => {
  const key = pathKey(cursor.path);
  return marks.find((mark) => mark.row === key && mark.index === cursor.index);
};

/** A row's box. */
export const rowBox = (marks: readonly FormulaMark[], key: string) =>
  marks.find((mark) => mark.row === key && mark.index === -1);

/**
 * The cursor for a click at (x, y): the innermost row whose box holds the point (else the root), at
 * its nearest caret place.
 */
export function hitFormula(marks: readonly FormulaMark[], x: number, y: number): MathCursor {
  let best: FormulaMark | undefined;
  for (const mark of marks) {
    if (mark.index !== -1) continue;
    const width = mark.width ?? 0;
    const pad = 1;
    if (x < mark.x - pad || x > mark.x + width + pad || y < mark.top - pad || y > mark.bottom + pad)
      continue;
    // Deeper rows have longer keys; among rows at one depth, the narrower is inside.
    const depth = (key: string) => (key === '' ? 0 : key.split('/').length);
    if (
      !best ||
      depth(mark.row) > depth(best.row) ||
      (depth(mark.row) === depth(best.row) && width < (best.width ?? 0))
    ) {
      best = mark;
    }
  }
  const row = best?.row ?? '';
  let index = 0;
  let distance = Number.POSITIVE_INFINITY;
  for (const mark of marks) {
    if (mark.row !== row || mark.index < 0) continue;
    const d = Math.abs(mark.x - x);
    if (d < distance) {
      distance = d;
      index = mark.index;
    }
  }
  return { path: keyPath(row), index };
}

export function blockById(template: TemplateDocument, id: string): Block | undefined {
  let found: Block | undefined;
  walkTemplate(template, (node) => {
    if (!found && node.kind === 'Block' && node.value.id === id) found = node.value;
  });
  return found;
}
