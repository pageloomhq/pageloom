// Which computed values an expression asks for, as far as can be told without data.
import type { Expression } from './parse';

const OVER_ITEMS = new Set(['sum', 'count', 'min', 'max', 'avg']);

/**
 * The names an expression may look up in the outermost scope: bare ones outside the items of a
 * list, and those after `$root` or after `$parent` one list down. A name worked out from data, as
 * in `$root[key]`, is not seen.
 */
export function outerNames(expression: Expression): string[] {
  return namesIn(expression).outer;
}

/**
 * `outer` as `outerNames` gives them. `bare` are those of them written alone, and `items` the bare
 * names looked up in a list's items.
 */
export function namesIn(expression: Expression): {
  outer: string[];
  bare: string[];
  items: string[];
} {
  const found: string[] = [];
  const bare: string[] = [];
  const items: string[] = [];
  const visit = (node: Expression, lists: number): void => {
    switch (node.kind) {
      case 'literal':
        return;
      case 'name':
        if (node.name.startsWith('$')) return;
        if (lists > 0) {
          items.push(node.name);
          return;
        }
        found.push(node.name);
        bare.push(node.name);
        return;
      case 'member': {
        const { object, key } = node;
        const from = object.kind === 'name' ? object.name : undefined;
        const outer = from === '$root' || (from === '$parent' && lists === 1);
        if (outer && key.kind === 'literal' && typeof key.value === 'string') found.push(key.value);
        visit(object, lists);
        visit(key, lists);
        return;
      }
      case 'not':
      case 'negate':
        visit(node.argument, lists);
        return;
      case 'binary':
        visit(node.left, lists);
        visit(node.right, lists);
        return;
      case 'choose':
        for (const part of [node.test, node.yes, node.no]) visit(part, lists);
        return;
      case 'call':
        for (const [i, argument] of node.arguments.entries()) {
          visit(argument, i === 1 && OVER_ITEMS.has(node.name) ? lists + 1 : lists);
        }
    }
  };
  visit(expression, 0);
  return { outer: found, bare, items };
}
