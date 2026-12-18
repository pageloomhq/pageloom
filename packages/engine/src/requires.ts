// What a published version requires of the engine and its plugins (adr/0055).
import { type PageloomError, validateTemplate, walkTemplate } from '@pageloom/core';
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

/** Whether `version` is `major.minor.patch`. */
export const isVersion = (version: unknown): version is string =>
  typeof version === 'string' && parse(version) !== undefined;

/** Negative if `a` is older than `b`. Throws on a version that is not `major.minor.patch`. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) throw new Error(`Not a major.minor.patch version: ${x ? b : a}`);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Block types the engine turns into other blocks (resolve/expand.ts): no plugin draws them. */
const EXPANDED = new Set(['if', 'repeat', 'component', 'list']);

/**
 * The plugin versions a template needs, or the errors that stop it: the template is checked first,
 * since the walk only reaches blocks where the schema allows them, and a block it missed would be
 * left out of the record. A block type with no plugin is an error. A component definition that is
 * never used still counts, so the record may ask for more than a render needs, never less.
 */
export function computeRequires(
  input: unknown,
  registry: PluginRegistry,
  engine: string,
): { requires: Requires; errors: PageloomError[] } {
  if (!isVersion(engine)) throw new Error(`Not a major.minor.patch version: ${String(engine)}`);
  const plugins: Record<string, number> = {};
  const checked = validateTemplate(input);
  if (!checked.ok) return { requires: { engine, plugins }, errors: checked.errors };
  const errors: PageloomError[] = [];
  walkTemplate(checked.template, (node, path) => {
    if (node.kind !== 'Block') return;
    const type = node.value.t;
    // Expanded by the engine itself before any plugin sees the document.
    if (EXPANDED.has(type)) return;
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

/** What is wrong with the shape of a stored record, if anything. */
function requiresProblem(requires: unknown): string | undefined {
  if (typeof requires !== 'object' || requires === null)
    return 'The requirements are not an object.';
  const { engine, plugins } = requires as Record<string, unknown>;
  if (!isVersion(engine)) return 'The required engine version is not major.minor.patch.';
  if (typeof plugins !== 'object' || plugins === null || Array.isArray(plugins)) {
    return 'The required plugins are not an object.';
  }
  for (const [type, version] of Object.entries(plugins)) {
    if (!Number.isInteger(version) || (version as number) < 1) {
      return `The required version of ${type} is not a whole number from 1.`;
    }
  }
  return undefined;
}

/** Every reason this engine and registry cannot render what `requires` describes. */
export function checkRequires(
  requires: unknown,
  registry: PluginRegistry,
  engine: string,
): PageloomError[] {
  if (!isVersion(engine)) throw new Error(`Not a major.minor.patch version: ${String(engine)}`);
  // The record comes from storage: a damaged one is refused, not trusted.
  const shape = requiresProblem(requires);
  if (shape) {
    return [{ code: 'template.schema', message: shape, path: 'requires', stage: 'template' }];
  }
  const { engine: needsEngine, plugins } = requires as Requires;
  const errors: PageloomError[] = [];
  if (compareVersions(engine, needsEngine) < 0) {
    errors.push({
      code: 'engine.too_old',
      message: `Needs engine ${needsEngine} or newer; this is ${engine}.`,
      stage: 'template',
      details: { required: needsEngine, actual: engine },
    });
  }
  for (const [type, needed] of Object.entries(plugins)) {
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
