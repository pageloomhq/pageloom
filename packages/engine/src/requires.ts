// What a published version requires of the engine and its plugins (adr/0055).
import { type PageloomError, type TemplateDocument, walkTemplate } from '@pageloom/core';
import type { PluginRegistry } from './contracts/plugin';

export interface Requires {
  /** `major.minor.patch`. */
  engine: string;
  /** The version of the plugin of every block type the template uses. */
  plugins: Record<string, number>;
}

/** Three whole numbers, or undefined. */
function parse(version: string): [number, number, number] | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/** Negative if `a` is older than `b`. Throws on a version that is not `major.minor.patch`. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) throw new Error(`Not a major.minor.patch version: ${x ? b : a}`);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The plugin versions a template needs, or an error for each block type that has no plugin. */
export function computeRequires(
  template: TemplateDocument,
  registry: PluginRegistry,
  engine: string,
): { requires: Requires; errors: PageloomError[] } {
  compareVersions(engine, engine);
  const plugins: Record<string, number> = {};
  const errors: PageloomError[] = [];
  walkTemplate(template, (node, path) => {
    if (node.kind !== 'Block') return;
    const type = node.value.t;
    const plugin = registry.get(type);
    if (plugin) plugins[type] = plugin.version;
    else {
      errors.push({
        code: 'template.block_type',
        message: `No plugin handles the block type ${type}.`,
        path,
        stage: 'template',
      });
    }
  });
  const sorted = Object.fromEntries(Object.entries(plugins).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { requires: { engine, plugins: sorted }, errors };
}

/** Every reason this engine and registry cannot render what `requires` describes. */
export function checkRequires(
  requires: Requires,
  registry: PluginRegistry,
  engine: string,
): PageloomError[] {
  const errors: PageloomError[] = [];
  if (compareVersions(engine, requires.engine) < 0) {
    errors.push({
      code: 'engine.too_old',
      message: `Needs engine ${requires.engine} or newer; this is ${engine}.`,
      stage: 'template',
      details: { required: requires.engine, actual: engine },
    });
  }
  for (const [type, needed] of Object.entries(requires.plugins)) {
    const plugin = registry.get(type);
    if (!plugin) {
      errors.push({
        code: 'plugin.missing',
        message: `The block type ${type} is not available.`,
        stage: 'template',
        details: { type },
      });
    } else if (plugin.version < needed) {
      errors.push({
        code: 'plugin.too_old',
        message: `Needs ${type} version ${needed}; this engine has ${plugin.version}.`,
        stage: 'template',
        details: { type, required: needed, actual: plugin.version },
      });
    }
  }
  return errors;
}
