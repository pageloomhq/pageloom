import type { BlockTree, ComponentUse } from './index-template';

export type Cycle = {
  /** The use that closes the cycle. */
  use: ComponentUse;
  /** Component names from the start of the cycle back to it. */
  names: string[];
};

/**
 * Depth-first search over components. Returns them with every component after those it uses, and the
 * uses that close a cycle. Iterative, because a chain of components can be thousands long.
 */
export function orderComponents(components: Map<string, BlockTree>) {
  const order: string[] = [];
  const cycles: Cycle[] = [];
  const state = new Map<string, 'open' | 'done'>();

  for (const start of components.keys()) {
    if (state.has(start)) continue;
    const stack = [{ name: start, next: 0 }];
    state.set(start, 'open');

    while (stack.length > 0) {
      const frame = stack[stack.length - 1] as (typeof stack)[number];
      const use = components.get(frame.name)?.uses[frame.next++];
      if (!use) {
        state.set(frame.name, 'done');
        order.push(frame.name);
        stack.pop();
      } else if (state.get(use.name) === 'open') {
        const from = stack.findIndex((open) => open.name === use.name);
        const names = [...stack.slice(from).map((open) => open.name), use.name];
        cycles.push({ use, names });
      } else if (!state.has(use.name) && components.has(use.name)) {
        state.set(use.name, 'open');
        stack.push({ name: use.name, next: 0 });
      }
    }
  }

  return { order, cycles };
}
