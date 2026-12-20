// What changed between two data schemas (adr/0162): each change says whether data the old schema accepted
// may now be refused. Publishing flags breaking changes; data callers send to an environment keeps working
// only while every change is additive or relaxes a rule.
import type { DataSchemaNode, DataType } from './schema';

export type SchemaChangeCode =
  | 'schema.added'
  | 'schema.removed'
  | 'field.added'
  | 'field.removed'
  | 'field.required'
  | 'field.optional'
  | 'field.type'
  | 'field.limit'
  | 'field.format'
  | 'field.values'
  | 'field.unique'
  | 'field.pattern';

export interface SchemaChange {
  code: SchemaChangeCode;
  /** The data path, such as `customer.name` or `items[].qty`; `''` for the data itself. */
  path: string;
  message: string;
  /** Data the old schema accepted may be refused by the new one. */
  breaking: boolean;
}

const ALL_TYPES: DataType[] = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];

/** The types a node accepts; `integer` is inside `number`. */
function typesOf(node: DataSchemaNode): Set<DataType> {
  const list =
    node.type === undefined ? ALL_TYPES : Array.isArray(node.type) ? node.type : [node.type];
  const set = new Set(list);
  if (set.has('number')) set.add('integer');
  return set;
}

const typeText = (node: DataSchemaNode) =>
  node.type === undefined ? 'any' : Array.isArray(node.type) ? node.type.join(' or ') : node.type;

const join = (path: string, key: string) =>
  /^[A-Za-z_$][\w$]*$/.test(key)
    ? path
      ? `${path}.${key}`
      : key
    : `${path}[${JSON.stringify(key)}]`;

const named = (path: string) => (path ? `"${path}"` : 'The data');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Limit =
  | 'minLength'
  | 'maxLength'
  | 'minimum'
  | 'maximum'
  | 'minItems'
  | 'maxItems'
  | 'decimals';
/** Whether a larger value makes the rule stricter. */
const LIMITS: [Limit, boolean, string][] = [
  ['minLength', true, 'shortest length'],
  ['maxLength', false, 'longest length'],
  ['minimum', true, 'smallest value'],
  ['maximum', false, 'largest value'],
  ['minItems', true, 'fewest items'],
  ['maxItems', false, 'most items'],
  ['decimals', false, 'most decimal places'],
];

function compareNode(
  before: DataSchemaNode,
  after: DataSchemaNode,
  path: string,
  out: SchemaChange[],
): void {
  const push = (code: SchemaChangeCode, message: string, breaking: boolean) =>
    out.push({ code, path, message, breaking });

  const was = typesOf(before);
  const now = typesOf(after);
  if (!same([...was].sort(), [...now].sort())) {
    const lost = [...was].filter((type) => !now.has(type));
    push(
      'field.type',
      `${named(path)} was ${typeText(before)} and is now ${typeText(after)}.`,
      lost.length > 0,
    );
  }

  for (const [key, stricterWhenLarger, label] of LIMITS) {
    const a = before[key];
    const b = after[key];
    if (a === b) continue;
    let breaking: boolean;
    let message: string;
    if (b === undefined) {
      breaking = false;
      message = `${named(path)} no longer has a ${label} (was ${a}).`;
    } else if (a === undefined) {
      breaking = true;
      message = `${named(path)} now has a ${label} of ${b}.`;
    } else {
      breaking = stricterWhenLarger ? b > a : b < a;
      message = `${named(path)}'s ${label} changed from ${a} to ${b}.`;
    }
    push('field.limit', message, breaking);
  }

  if (before.format !== after.format) {
    if (after.format === undefined)
      push('field.format', `${named(path)} no longer needs the ${before.format} format.`, false);
    else
      push(
        'field.format',
        before.format === undefined
          ? `${named(path)} must now be in the ${after.format} format.`
          : `${named(path)}'s format changed from ${before.format} to ${after.format}.`,
        true,
      );
  }

  if (!same(before.enum, after.enum)) {
    if (after.enum === undefined) {
      push('field.values', `${named(path)} no longer has a list of allowed values.`, false);
    } else if (before.enum === undefined) {
      push('field.values', `${named(path)} now allows only listed values.`, true);
    } else {
      const kept = new Set(after.enum.map((value) => JSON.stringify(value)));
      const gone = before.enum.filter((value) => !kept.has(JSON.stringify(value)));
      const had = new Set(before.enum.map((value) => JSON.stringify(value)));
      const added = after.enum.filter((value) => !had.has(JSON.stringify(value)));
      const parts = [
        gone.length > 0 && `no longer allows ${gone.map((v) => JSON.stringify(v)).join(', ')}`,
        added.length > 0 && `now also allows ${added.map((v) => JSON.stringify(v)).join(', ')}`,
      ].filter(Boolean);
      if (parts.length > 0)
        push('field.values', `${named(path)} ${parts.join(' and ')}.`, gone.length > 0);
    }
  }

  if (before.uniqueBy !== after.uniqueBy) {
    if (after.uniqueBy === undefined)
      push('field.unique', `${named(path)}'s items no longer need to differ.`, false);
    else push('field.unique', `${named(path)}'s items must now differ by ${after.uniqueBy}.`, true);
  }

  // Patterns and presets: any new or changed one may refuse data; only removing one relaxes.
  const shape = (node: DataSchemaNode) =>
    JSON.stringify([node.pattern ?? null, node.preset ?? null, node.normalize ?? []]);
  if (shape(before) !== shape(after)) {
    const loosened =
      (after.pattern === undefined || after.pattern === before.pattern) &&
      (after.preset === undefined || after.preset === before.preset) &&
      same(before.normalize, after.normalize);
    push(
      'field.pattern',
      loosened
        ? `${named(path)} no longer needs to match a pattern.`
        : `${named(path)} must now match ${after.preset ? `the ${after.preset} preset` : 'a new pattern'}.`,
      !loosened,
    );
  }

  // Objects: properties and which of them are required.
  const wasProps = before.properties ?? {};
  const nowProps = after.properties ?? {};
  const wasRequired = new Set(before.required ?? []);
  const nowRequired = new Set(after.required ?? []);
  const names = [
    ...new Set([
      ...Object.keys(wasProps),
      ...Object.keys(nowProps),
      ...nowRequired,
      ...wasRequired,
    ]),
  ];
  for (const name of names) {
    const where = join(path, name);
    const a = wasProps[name];
    const b = nowProps[name];
    const required = nowRequired.has(name);
    if (a === undefined && b !== undefined) {
      out.push({
        code: 'field.added',
        path: where,
        message: required
          ? `"${where}" was added and is required.`
          : `"${where}" was added (optional).`,
        breaking: required && !wasRequired.has(name),
      });
    } else if (a !== undefined && b === undefined) {
      out.push({
        code: 'field.removed',
        path: where,
        message: `"${where}" was removed; data that still sends it is accepted and the value ignored.`,
        breaking: false,
      });
    }
    // An added or removed field was told above; a required rule without a property still counts.
    if ((a === undefined) === (b === undefined)) {
      if (required && !wasRequired.has(name))
        out.push({
          code: 'field.required',
          path: where,
          message: `"${where}" is now required.`,
          breaking: true,
        });
      else if (!required && wasRequired.has(name))
        out.push({
          code: 'field.optional',
          path: where,
          message: `"${where}" is no longer required.`,
          breaking: false,
        });
    }
    if (a !== undefined && b !== undefined) compareNode(a, b, where, out);
  }

  if (before.items !== undefined || after.items !== undefined) {
    compareNode(before.items ?? {}, after.items ?? {}, `${path}[]`, out);
  }
}

/**
 * Every change from `before` to `after`, in schema order. Without a schema any data is accepted, so adding
 * one is breaking and removing one is not. Both schemas must have passed `checkDataSchema`.
 */
export function compareDataSchemas(
  before: DataSchemaNode | undefined,
  after: DataSchemaNode | undefined,
): SchemaChange[] {
  if (before === undefined && after === undefined) return [];
  if (before === undefined)
    return [
      {
        code: 'schema.added',
        path: '',
        message: 'A data schema was added: data is now checked against its rules.',
        breaking: true,
      },
    ];
  if (after === undefined)
    return [
      {
        code: 'schema.removed',
        path: '',
        message: 'The data schema was removed: data is no longer checked.',
        breaking: false,
      },
    ];
  const out: SchemaChange[] = [];
  compareNode(before, after, '', out);
  return out;
}
