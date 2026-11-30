// Visits every block, run, style and set of marks in a valid template, wherever it sits. It follows
// the schema, so new places that can hold them are covered as soon as they are added to it. Free
// JSON such as `meta` and `sampleData` is not entered.
import { childPath } from './limits';
import { branchResolver, type Schema } from './schema/check';
import { templateSchema } from './schema/document';
import type { Block, Marks, Run, Style, TemplateDocument } from './types';

export type Node =
  | { kind: 'Block'; value: Block }
  | { kind: 'Run'; value: Run }
  | { kind: 'Style'; value: Style }
  | { kind: 'Marks'; value: Marks };

/** Where a node sits. */
export type Scope = {
  /** The component whose definition holds the node. */
  component?: string;
  /** The number of blocks around the node, within its component or section. */
  depth: number;
};

export type Visitor = (node: Node, path: string, scope: Scope) => void;

const VISITED = new Set<string>(['Block', 'Run', 'Style', 'Marks']);

const root = templateSchema as unknown as Schema;
const branchOf = branchResolver(root);

export function walkTemplate(template: TemplateDocument, visit: Visitor): void {
  const walk = (raw: Schema, value: unknown, path: string, scope: Scope): void => {
    const kind = raw.$ref?.slice('#/$defs/'.length);
    let inner = scope;
    if (kind !== undefined && VISITED.has(kind)) {
      visit({ kind, value } as Node, path, scope);
      if (kind === 'Block') inner = { ...scope, depth: scope.depth + 1 };
    }

    const schema = branchOf(raw, value);
    if (Array.isArray(value)) {
      const { items } = schema;
      if (items) {
        for (const [i, item] of value.entries()) walk(items, item, childPath(path, i), inner);
      }
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, child] of Object.entries(value)) {
        const property = schema.properties
          ? Object.hasOwn(schema.properties, key)
            ? schema.properties[key]
            : undefined
          : schema.additionalProperties || undefined;
        if (property) walk(property, child, childPath(path, key), inner);
      }
    }
  };

  for (const [key, value] of Object.entries(template)) {
    const schema = root.properties?.[key];
    if (!schema) continue;
    if (key === 'components') {
      for (const [name, blocks] of Object.entries(value as Record<string, Block[]>)) {
        walk(schema.additionalProperties as Schema, blocks, childPath(key, name), {
          component: name,
          depth: 0,
        });
      }
    } else {
      walk(schema, value, key, { depth: 0 });
    }
  }
}
