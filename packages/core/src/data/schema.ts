// The data schema of a template (adr/0137): a small subset of JSON Schema, so the shape of the data and
// its rules are written in a form most tools read. Checked when a template is validated; anything this
// engine does not know is refused rather than ignored, so a rule is never silently skipped.
import { type PageloomError, templateError } from '../errors/catalog';

export type DataType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';
/** `latex` and `latex-chem` are formulas, checked by the LaTeX reader (adr/0147). */
export type DataFormat = 'date' | 'date-time' | 'email' | 'latex' | 'latex-chem';

export interface DataSchemaNode {
  type?: DataType | DataType[];
  /** Shown in place of the rule's own message. */
  description?: string;
  message?: string;
  // object
  properties?: Record<string, DataSchemaNode>;
  required?: string[];
  // array
  items?: DataSchemaNode;
  minItems?: number;
  maxItems?: number;
  /** Each item's value at this field (or the item itself, for `.`) must differ. */
  uniqueBy?: string;
  // string
  minLength?: number;
  maxLength?: number;
  format?: DataFormat;
  // number
  minimum?: number;
  maximum?: number;
  /** At most this many decimal places. */
  decimals?: number;
  // any
  enum?: unknown[];
}

const TYPES = new Set<DataType>([
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
  'null',
]);
const FORMATS = new Set<DataFormat>(['date', 'date-time', 'email', 'latex', 'latex-chem']);
const KEYS = new Set([
  'type',
  'description',
  'message',
  'properties',
  'required',
  'items',
  'minItems',
  'maxItems',
  'uniqueBy',
  'minLength',
  'maxLength',
  'format',
  'minimum',
  'maximum',
  'decimals',
  'enum',
  // Accepted and ignored, so schemas from other tools read as they are.
  '$schema',
  'title',
  'examples',
  'default',
  'additionalProperties',
]);

/** Deepest schema nesting accepted. */
export const MOST_SCHEMA_DEPTH = 32;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;

/** Every problem of a data schema, as template errors with the schema path. */
export function checkDataSchema(schema: unknown, path = 'dataSchema', depth = 0): PageloomError[] {
  const errors: PageloomError[] = [];
  const bad = (where: string, why: string) =>
    errors.push(templateError('template.data_schema', where, `${why}`));
  if (!isRecord(schema)) {
    bad(path, 'A schema must be an object.');
    return errors;
  }
  if (depth > MOST_SCHEMA_DEPTH) {
    bad(path, `A schema may be nested at most ${MOST_SCHEMA_DEPTH} deep.`);
    return errors;
  }
  for (const key of Object.keys(schema)) {
    if (!KEYS.has(key)) bad(`${path}.${key}`, `"${key}" is not a rule this engine knows.`);
  }
  const { type } = schema;
  if (type !== undefined) {
    const list = Array.isArray(type) ? type : [type];
    if (list.length === 0 || !list.every((t) => TYPES.has(t as DataType))) {
      bad(`${path}.type`, `A type is one of ${[...TYPES].join(', ')}, or a list of them.`);
    }
  }
  for (const key of ['description', 'message', 'uniqueBy'] as const) {
    if (schema[key] !== undefined && typeof schema[key] !== 'string')
      bad(`${path}.${key}`, `"${key}" must be text.`);
  }
  for (const key of ['minItems', 'maxItems', 'minLength', 'maxLength', 'decimals'] as const) {
    if (schema[key] !== undefined && !isCount(schema[key]))
      bad(`${path}.${key}`, `"${key}" must be a whole number, 0 or more.`);
  }
  for (const key of ['minimum', 'maximum'] as const) {
    if (schema[key] !== undefined && !Number.isFinite(schema[key]))
      bad(`${path}.${key}`, `"${key}" must be a number.`);
  }
  if (schema.format !== undefined && !FORMATS.has(schema.format as DataFormat)) {
    bad(`${path}.format`, `A format is one of ${[...FORMATS].join(', ')}.`);
  }
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || schema.enum.length === 0)) {
    bad(`${path}.enum`, '"enum" must be a list of at least one value.');
  }
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required) || !schema.required.every((r) => typeof r === 'string'))
      bad(`${path}.required`, '"required" must be a list of property names.');
  }
  if (schema.properties !== undefined) {
    if (!isRecord(schema.properties)) bad(`${path}.properties`, '"properties" must be an object.');
    else
      for (const [name, child] of Object.entries(schema.properties))
        errors.push(...checkDataSchema(child, `${path}.properties.${name}`, depth + 1));
  }
  if (schema.items !== undefined)
    errors.push(...checkDataSchema(schema.items, `${path}.items`, depth + 1));
  return errors;
}
