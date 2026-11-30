import type { BlockTree, ComponentUse } from './index-template';

/** The most component names listed for one cycle. */
export const MAX_CYCLE_NAMES = 10;

export type Cycle = {
  /** The use that closes the cycle. */
  use: ComponentUse;
  /** Component names from one component back to itself, shortened in the middle if long. */
  names: string[];
  /** The number of components in the cycle. */
  length: number;
};

export type ComponentOrder = {
  /** Every component, after those it uses unless they depend on each other. */
  order: string[];
  /** One cycle for each group of components that depend on each other. */
  cycles: Cycle[];
};

type Components = Map<string, BlockTree>;

/** The shortest cycle through `start` that stays inside its group. */
function cycleThrough(
  components: Components,
  group: Set<string>,
  start: string,
): Cycle | undefined {
  const parent = new Map<string, string>();
  const queue = [start];
  for (const name of queue) {
    for (const use of components.get(name)?.uses ?? []) {
      if (use.name === start) {
        const path = [name];
        for (let at = parent.get(name); at !== undefined; at = parent.get(at)) path.push(at);
        path.reverse();
        const shown = path.length < MAX_CYCLE_NAMES ? path : path.slice(0, MAX_CYCLE_NAMES - 1);
        return { use, names: [...shown, start], length: path.length };
      }
      if (group.has(use.name) && !parent.has(use.name)) {
        parent.set(use.name, name);
        queue.push(use.name);
      }
    }
  }
  return undefined;
}

/**
 * Tarjan's strongly connected components, in linear time. Iterative, because a chain of components
 * can be thousands long.
 */
export function orderComponents(components: Components): ComponentOrder {
  const order: string[] = [];
  const cycles: Cycle[] = [];
  /** When each component was first visited. */
  const visited = new Map<string, number>();
  /** The earliest visit reachable from each component. */
  const low = new Map<string, number>();
  const pending: string[] = [];
  const isPending = new Set<string>();
  const stack: { name: string; next: number }[] = [];

  const enter = (name: string) => {
    visited.set(name, visited.size);
    low.set(name, visited.size - 1);
    pending.push(name);
    isPending.add(name);
    stack.push({ name, next: 0 });
  };
  const lower = (name: string, to: number) => low.set(name, Math.min(low.get(name) as number, to));

  for (const start of components.keys()) {
    if (visited.has(start)) continue;
    enter(start);

    while (stack.length > 0) {
      const frame = stack[stack.length - 1] as (typeof stack)[number];
      const { name } = frame;
      const use = components.get(name)?.uses[frame.next++];
      if (use) {
        if (!visited.has(use.name)) {
          if (components.has(use.name)) enter(use.name);
        } else if (isPending.has(use.name)) {
          lower(name, visited.get(use.name) as number);
        }
        continue;
      }

      stack.pop();
      const caller = stack.at(-1);
      if (caller) lower(caller.name, low.get(name) as number);
      if (low.get(name) !== visited.get(name)) continue;

      // `name` is the first visited of its group, which is everything pending since.
      const group = new Set<string>();
      let member: string;
      do {
        member = pending.pop() as string;
        isPending.delete(member);
        group.add(member);
        order.push(member);
      } while (member !== name);
      const cycle = cycleThrough(components, group, name);
      if (cycle) cycles.push(cycle);
    }
  }

  return { order, cycles };
}
