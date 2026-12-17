// Random valid templates, generated from the published schema, so new properties are covered as soon
// as they are added to it.
import fc, { type Arbitrary } from 'fast-check';
import type { Schema } from '../schema/check';
import { templateSchema } from '../schema/document';
import { PATTERNS } from '../schema/patterns';
import type { TemplateDocument } from '../types';

const root = templateSchema as unknown as Schema;

/**
 * References followed before arrays are left empty and optional properties omitted. Every recursion
 * passes through an array or an optional property.
 */
const MAX_REFS = 4;

const json = fc.jsonValue({ maxDepth: 2 });
const freeObject = fc.dictionary(fc.string({ maxLength: 6 }), json, { maxKeys: 3 });

/** Few distinct values, so that adjacent runs are often identical. */
const text = fc.oneof(fc.constantFrom('', 'a', 'b '), fc.string({ unit: 'binary', maxLength: 8 }));

function strings(schema: Schema): Arbitrary<string> {
  if (schema.enum) return fc.constantFrom(...(schema.enum as string[]));
  switch (schema.pattern) {
    case undefined:
      return schema.minLength ? text.filter((value) => value.length > 0) : text;
    case PATTERNS.httpsUrl:
      return fc.webPath().map((path) => `https://example.com${path}`);
    default:
      // Our own patterns, so a regular expression is safe here.
      return fc.stringMatching(new RegExp(schema.pattern));
  }
}

function numbers(schema: Schema): Arbitrary<number> {
  if (schema.enum) return fc.constantFrom(...(schema.enum as number[]));
  const min = schema.exclusiveMinimum ?? schema.minimum ?? -10_000;
  const max = schema.maximum ?? 10_000;
  if (schema.type === 'integer') return fc.integer({ min, max });
  const minExcluded = schema.exclusiveMinimum !== undefined;
  return fc.oneof(
    fc.double({ min, max, minExcluded, noNaN: true }),
    // Whole numbers and defaults.
    fc.integer({ min: Math.ceil(min) + (minExcluded ? 1 : 0), max: Math.floor(max) }),
  );
}

function build(schema: Schema, refs: number): Arbitrary<unknown> {
  if (schema.$ref) {
    const name = schema.$ref.slice('#/$defs/'.length);
    return definition(name, refs + 1);
  }
  if (schema.anyOf) return fc.oneof(...schema.anyOf.map((branch) => build(branch, refs)));
  if (schema.const !== undefined) return fc.constant(schema.const);

  switch (schema.type) {
    case 'string':
      return strings(schema);
    case 'number':
    case 'integer':
      return numbers(schema);
    case 'boolean':
      return fc.boolean();
    case 'null':
      return fc.constant(null);
    case 'array': {
      const items = schema.items as Schema;
      const minLength = schema.minItems ?? 0;
      const maxLength = refs >= MAX_REFS ? minLength : (schema.maxItems ?? (refs === 0 ? 3 : 2));
      // Nothing to generate; building the item arbitrary would recurse for ever.
      if (maxLength === 0) return fc.constant([]);
      return fc.array(build(items, refs), { minLength, maxLength });
    }
    case 'object':
      return objects(schema, refs);
    default:
      return json;
  }
}

const ABSENT = Symbol('absent');

function objects(schema: Schema, refs: number): Arbitrary<unknown> {
  if (!schema.properties) {
    const values = schema.additionalProperties;
    if (!values) return freeObject;
    const maxKeys = refs >= MAX_REFS ? 0 : 2;
    return fc.dictionary(fc.string({ maxLength: 6 }), build(values, refs), { maxKeys });
  }
  const required = new Set(schema.required);
  // Optional properties are mostly absent, and rarer when nested, to keep templates small.
  const absent = refs === 0 ? 2 : 8;
  const optional = (value: Arbitrary<unknown>) =>
    fc.oneof({ weight: absent, arbitrary: fc.constant(ABSENT) }, { weight: 1, arbitrary: value });

  const model: Record<string, Arbitrary<unknown>> = {};
  for (const [key, property] of Object.entries(schema.properties)) {
    if (required.has(key)) {
      model[key] = build(property, refs);
    } else if (refs < MAX_REFS) {
      const value = build(property, refs);
      model[key] = optional(
        property.default === undefined
          ? value
          : fc.oneof(value, fc.constant(structuredClone(property.default))),
      );
    }
  }
  model['x-test'] = optional(json);
  return fc
    .record(model)
    .map((value) =>
      Object.fromEntries(Object.entries(value).filter(([, child]) => child !== ABSENT)),
    );
}

const cache = new Map<string, Arbitrary<unknown>>();

function definition(name: string, refs: number): Arbitrary<unknown> {
  const depth = Math.min(refs, MAX_REFS);
  const key = `${name}:${depth}`;
  let arbitrary = cache.get(key);
  if (!arbitrary) {
    // Built on first use: the definitions refer to each other.
    let built: Arbitrary<unknown> | undefined;
    arbitrary = fc.constant(null).chain(() => {
      built ??= build(root.$defs?.[name] as Schema, depth);
      return built;
    });
    cache.set(key, arbitrary);
  }
  return arbitrary;
}

// The published JSON Schema lets `dataSchema` be any object; only a valid data schema (adr/0137) passes
// `validateTemplate`, so a generated one is replaced by one that is.
const dataSchemas: Arbitrary<unknown> = fc.letrec((tie) => ({
  node: fc.record(
    {
      type: fc.constantFrom('string', 'number', 'integer', 'boolean', 'object', 'array', 'null'),
      minLength: fc.nat(10),
      maximum: fc.integer(),
      enum: fc.array(json, { minLength: 1, maxLength: 3 }),
      properties: fc.dictionary(fc.string({ maxLength: 6 }), tie('node'), { maxKeys: 2 }),
      required: fc.array(fc.string({ maxLength: 6 }), { maxLength: 2 }),
      items: tie('node'),
    },
    { requiredKeys: [] },
  ),
})).node;

export const templates = (build(root, 0) as Arbitrary<Record<string, unknown>>).chain((template) =>
  template.dataSchema === undefined
    ? fc.constant(template)
    : dataSchemas.map((dataSchema) => ({ ...template, dataSchema })),
) as Arbitrary<TemplateDocument>;
