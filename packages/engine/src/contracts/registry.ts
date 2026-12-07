// Builds the registry an engine is given, and refuses plugins that break the naming and version rules
// (docs/design/model.md, "Plugin compatibility rules").
import type { BlockPlugin, PluginRegistry, StoredBlock } from './plugin';

/** Built-in names are plain; third-party names are `x-vendor/name`. */
const BUILT_IN = /^[a-z][a-zA-Z0-9]*$/;
const THIRD_PARTY = /^x-[a-z0-9]+(-[a-z0-9]+)*\/[a-z0-9]+(-[a-z0-9]+)*$/;

type AnyPlugin = BlockPlugin<StoredBlock>;

/** Why a plugin cannot be registered, or `undefined` if it can. */
export function pluginProblem(
  plugin: AnyPlugin,
  kind: 'builtin' | 'thirdParty',
): string | undefined {
  if (plugin.apiVersion !== 1) {
    return `${plugin.type}: apiVersion ${String(plugin.apiVersion)} is not supported`;
  }
  if (!Number.isInteger(plugin.version) || plugin.version < 1) {
    return `${plugin.type}: version must be a whole number from 1`;
  }
  if (kind === 'builtin' && !BUILT_IN.test(plugin.type)) {
    return `${plugin.type}: a built-in name has no slash or prefix`;
  }
  if (kind === 'thirdParty' && !THIRD_PARTY.test(plugin.type)) {
    return `${plugin.type}: a third-party name must look like x-vendor/name`;
  }
  // Changed props need a bump and a way to read the old ones (model.md, compatibility rules).
  if (plugin.version > 1 && !plugin.migrate) {
    return `${plugin.type}: version ${plugin.version} needs a migrate from the older versions`;
  }
  if (plugin.version === 1 && plugin.migrate) {
    return `${plugin.type}: version 1 has no older version to migrate from`;
  }
  return undefined;
}

/**
 * A registry of the built-in plugins and any third-party ones. Throws, naming the plugin, on a bad
 * name or version or on a type used twice; this is a start-up mistake, not a document error. Names
 * are kept apart by their form and by which list a plugin is in; the host is trusted to put its own
 * plugins in the right one.
 */
export function createPluginRegistry(
  builtIn: readonly AnyPlugin[],
  thirdParty: readonly AnyPlugin[] = [],
): PluginRegistry {
  const byType = new Map<string, AnyPlugin>();
  const add = (plugin: AnyPlugin, kind: 'builtin' | 'thirdParty') => {
    const problem = pluginProblem(plugin, kind);
    if (problem) throw new Error(`Plugin refused: ${problem}`);
    if (byType.has(plugin.type)) {
      throw new Error(`Plugin refused: ${plugin.type} is registered twice`);
    }
    byType.set(plugin.type, plugin);
  };
  for (const plugin of builtIn) add(plugin, 'builtin');
  for (const plugin of thirdParty) add(plugin, 'thirdParty');
  return { get: (type) => byType.get(type) };
}
