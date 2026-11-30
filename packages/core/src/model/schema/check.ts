// Checks a value against the published JSON Schema itself, so the two can never differ. Supports
// only the keywords the template schema uses; an unknown keyword is a programming error.
import { type PageloomError, templateError } from '../../errors/catalog';
import { childPath, MAX_ERRORS } from '../limits';
import { PATTERN_CHECKS } from './patterns';

export interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  anyOf?: Schema[];
  const?: unknown;
  enum?: unknown[];
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: false | Schema;
  patternProperties?: Record<string, Schema>;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minLength?: number;
  pattern?: string;
  default?: unknown;
  'x-unit'?: 'pt';
}

export const KEYWORDS = new Set([
  '$schema',
  '$id',
  'title',
  '$ref',
  '$defs',
  'anyOf',
  'const',
  'enum',
  'type',
  'properties',
  'required',
  'additionalProperties',
  'patternProperties',
  'items',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'minLength',
  'pattern',
  // Annotations for the canonical serializer.
  'default',
  'x-unit',
]);

/** Properties whose fixed value names a block or run type. */
const TYPE_KEYS = ['t', 'r'];
/** Tells apart branches that have no type, such as paints. On a block it is an ordinary value. */
const KIND_KEYS = ['kind'];

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function hasType(value: unknown, type: NonNullable<Schema['type']>): boolean {
  switch (type) {
    case 'object':
      return isObject(value);
    case 'array':
      return Array.isArray(value);
    case 'null':
      return value === null;
    case 'integer':
      return Number.isInteger(value);
    default:
      return typeof value === type;
  }
}

function createChecker(root: Schema) {
  const resolve = (schema: Schema): Schema => {
    if (!schema.$ref) return schema;
    const target = root.$defs?.[schema.$ref.slice('#/$defs/'.length)];
    if (!target) throw new Error(`Unknown schema reference ${schema.$ref}`);
    return target;
  };

  /** Whether a union branch agrees with the value's type and the given properties. */
  const selects = (branch: Schema, value: unknown, keys: string[]): boolean => {
    const schema = resolve(branch);
    if (schema.type && !hasType(value, schema.type)) return false;
    if (!isObject(value)) return true;
    return keys.every((key) => {
      const rule = schema.properties?.[key];
      if (!rule) return true;
      const actual = value[key];
      if (rule.const !== undefined) return actual === rule.const;
      if (rule.enum) return rule.enum.includes(actual);
      if (rule.pattern) return typeof actual === 'string' && matches(rule.pattern, actual);
      return true;
    });
  };

  const matches = (pattern: string, value: string): boolean => {
    const check = PATTERN_CHECKS[pattern];
    if (!check) throw new Error(`No checker for schema pattern ${pattern}`);
    return check(value);
  };

  /** The union branches the value may be meant to match. */
  const candidatesFor = (branches: Schema[], value: unknown): Schema[] => {
    const typed = branches.filter((branch) => selects(branch, value, TYPE_KEYS));
    if (typed.length <= 1) return typed;
    const kinded = typed.filter((branch) => selects(branch, value, KIND_KEYS));
    // With an unknown kind, keep them all, so that the errors point at it.
    return kinded.length > 0 ? kinded : typed;
  };

  const walk = (raw: Schema, value: unknown, path: string, errors: PageloomError[]): void => {
    if (errors.length >= MAX_ERRORS) return;
    const schema = resolve(raw);
    const fail = (message: string, at = path) => {
      if (errors.length < MAX_ERRORS) errors.push(templateError('template.schema', at, message));
    };

    if (schema.anyOf) {
      const candidates = candidatesFor(schema.anyOf, value);
      let best: PageloomError[] | undefined;
      for (const branch of candidates) {
        const found: PageloomError[] = [];
        walk(branch, value, path, found);
        if (found.length === 0) return;
        if (!best || found.length < best.length) best = found;
      }
      if (best) errors.push(...best.slice(0, MAX_ERRORS - errors.length));
      else fail('Value does not match any allowed form.');
      return;
    }

    if (schema.const !== undefined && value !== schema.const) {
      fail(`Expected ${JSON.stringify(schema.const)}.`);
      return;
    }
    if (schema.type && !hasType(value, schema.type)) {
      fail(`Expected ${schema.type}.`);
      return;
    }
    if (schema.enum && !schema.enum.includes(value)) {
      fail(`Expected one of ${schema.enum.join(', ')}.`);
      return;
    }

    if (typeof value === 'string') {
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        fail('Must not be empty.');
      } else if (schema.pattern && !matches(schema.pattern, value)) {
        fail(`Must match ${schema.pattern}.`);
      }
    } else if (typeof value === 'number') {
      if (schema.minimum !== undefined && value < schema.minimum) {
        fail(`Must be at least ${schema.minimum}.`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        fail(`Must be at most ${schema.maximum}.`);
      }
      if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
        fail(`Must be greater than ${schema.exclusiveMinimum}.`);
      }
    } else if (Array.isArray(value)) {
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        fail(`Needs at least ${schema.minItems} items.`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        fail(`Allows at most ${schema.maxItems} items.`);
      }
      const { items } = schema;
      if (items) {
        for (const [i, item] of value.entries()) walk(items, item, childPath(path, i), errors);
      }
    } else if (isObject(value)) {
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key)) fail('Required property is missing.', childPath(path, key));
      }
      for (const [key, child] of Object.entries(value)) {
        if (errors.length >= MAX_ERRORS) break;
        const known =
          schema.properties && Object.hasOwn(schema.properties, key)
            ? schema.properties[key]
            : undefined;
        if (known) {
          walk(known, child, childPath(path, key), errors);
        } else if (schema.patternProperties && key.startsWith('x-')) {
          // The only pattern property is `^x-`, which allows any value.
        } else if (schema.additionalProperties === false) {
          fail('Unknown property.', childPath(path, key));
        } else if (schema.additionalProperties) {
          walk(schema.additionalProperties, child, childPath(path, key), errors);
        }
      }
    }
  };

  /** The non-union schema that a valid value matches. */
  const branchOf = (raw: Schema, value: unknown): Schema => {
    const schema = resolve(raw);
    if (!schema.anyOf) return schema;
    const candidates = candidatesFor(schema.anyOf, value);
    const match =
      candidates.length === 1
        ? candidates[0]
        : candidates.find((branch) => {
            const errors: PageloomError[] = [];
            walk(branch, value, '', errors);
            return errors.length === 0;
          });
    if (!match) throw new Error('The value does not match the schema.');
    return branchOf(match, value);
  };

  return { walk, branchOf };
}

export function checkSchema(root: Schema, input: unknown): PageloomError[] {
  const errors: PageloomError[] = [];
  createChecker(root).walk(root, input, '', errors);
  return errors;
}

/** Finds the schema of each part of a value that has already passed `checkSchema`. */
export function branchResolver(root: Schema): (schema: Schema, value: unknown) => Schema {
  return createChecker(root).branchOf;
}
