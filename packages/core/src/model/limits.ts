// Size limits (docs/design/model.md, "Template JSON quality"), checked before the schema so that
// no later stage walks an unbounded structure.
import { type PageloomError, templateError } from '../errors/catalog';

export const LIMITS = {
  /** Blocks inside blocks. */
  blockDepth: 64,
  /** Nesting of any objects and arrays; protects recursive code. */
  jsonDepth: 512,
  blocks: 50_000,
  stringLength: 100_000,
  /** Property names, including style and component names. */
  keyLength: 200,
  /** UTF-8 bytes of the compact sample data. */
  sampleDataBytes: 1_048_576,
  /** Named sample sets, and the UTF-8 bytes of all of them, compact (adr/0157). */
  sampleSets: 20,
  sampleSetsBytes: 4_194_304,
  /** Languages a template is translated into (adr/0173). */
  languages: 20,
} as const;

export const MAX_ERRORS = 100;

/** Properties holding free JSON, in which `t` does not mark a block. */
const FREE_JSON = new Set(['meta', 'sampleData', 'sampleSets', 'dataSchema', 'props']);
/** Maps whose keys are chosen by the author, so a key such as `meta` means nothing there. */
const NAMED_MAPS = new Set(['styles', 'components', 'translations']);

/** Extension data is free JSON too. */
const isFreeKey = (key: string) => FREE_JSON.has(key) || key.startsWith('x-');

type Frame = {
  value: unknown;
  path: string;
  depth: number;
  blockDepth: number;
  free: boolean;
  named: boolean;
};

export function childPath(path: string, key: string | number): string {
  if (typeof key === 'number') return `${path}[${key}]`;
  return path ? `${path}.${key}` : key;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Iterative walk: safe on any input, including cycles (they exceed the depth limit). */
export function checkLimits(input: unknown): PageloomError[] {
  const errors: PageloomError[] = [];
  const stack: Frame[] = [
    { value: input, path: '', depth: 0, blockDepth: 0, free: false, named: false },
  ];
  let blocks = 0;

  while (stack.length > 0 && errors.length < MAX_ERRORS) {
    const { value, path, depth, blockDepth, free, named } = stack.pop() as Frame;

    if (typeof value === 'string') {
      if (value.length > LIMITS.stringLength) {
        errors.push(templateError('template.string_length', path));
      }
      continue;
    }
    if (value === null || typeof value === 'boolean') continue;
    if (typeof value === 'number' && Number.isFinite(value)) continue;
    if (typeof value !== 'object' || !(Array.isArray(value) || isPlainObject(value))) {
      errors.push(templateError('template.not_json', path));
      continue;
    }
    // Stop at the first structural limit: continuing could take unbounded time on hostile input.
    if (depth > LIMITS.jsonDepth) return [...errors, templateError('template.depth', path)];

    let childBlockDepth = blockDepth;
    if (!free && !Array.isArray(value) && typeof (value as { t?: unknown }).t === 'string') {
      blocks += 1;
      childBlockDepth += 1;
      if (blocks > LIMITS.blocks) return [...errors, templateError('template.blocks', path)];
      if (childBlockDepth > LIMITS.blockDepth) {
        return [...errors, templateError('template.depth', path)];
      }
    }

    let entries: [string | number, unknown][] = Array.isArray(value)
      ? Array.from(value, (item, index) => [index, item])
      : Object.entries(value);
    entries = entries.filter(([key]) => {
      if (typeof key === 'number' || key.length <= LIMITS.keyLength) return true;
      // The path stops at the parent, so that errors never carry the long name.
      if (errors.length < MAX_ERRORS) errors.push(templateError('template.key_length', path));
      return false;
    });
    // Reversed, so that the stack visits children in document order.
    for (let i = entries.length - 1; i >= 0; i--) {
      const [key, child] = entries[i] as [string | number, unknown];
      stack.push({
        value: child,
        path: childPath(path, key),
        depth: depth + 1,
        blockDepth: childBlockDepth,
        free: free || (!named && typeof key === 'string' && isFreeKey(key)),
        named: !free && depth === 0 && typeof key === 'string' && NAMED_MAPS.has(key),
      });
    }
  }

  const sample = (input as { sampleData?: unknown } | null)?.sampleData;
  if (errors.length === 0 && sample !== undefined) {
    const bytes = new TextEncoder().encode(JSON.stringify(sample)).length;
    if (bytes > LIMITS.sampleDataBytes) {
      errors.push(templateError('template.sample_data_size', 'sampleData'));
    }
  }
  const sets = (input as { sampleSets?: unknown } | null)?.sampleSets;
  if (errors.length === 0 && sets !== undefined) {
    const bytes = new TextEncoder().encode(JSON.stringify(sets)).length;
    if (
      bytes > LIMITS.sampleSetsBytes ||
      (Array.isArray(sets) && sets.length > LIMITS.sampleSets)
    ) {
      errors.push(templateError('template.sample_data_size', 'sampleSets'));
    }
  }
  return errors;
}
