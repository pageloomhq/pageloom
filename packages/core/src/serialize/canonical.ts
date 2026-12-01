// The canonical form of a template (docs/design/model.md, "Template JSON quality"): fixed key order,
// free maps sorted by key, defaults omitted, lengths rounded to 0.01 pt, colours and percentages
// normalized, and adjacent identical text runs merged. It follows the published schema.
import { LIMITS } from '../model/limits';
import { branchResolver, type Schema } from '../model/schema/check';
import { templateSchema } from '../model/schema/document';
import { PATTERNS } from '../model/schema/patterns';
import type { JsonValue, TemplateDocument } from '../model/types';

type JsonMap = { [key: string]: JsonValue };

const root = templateSchema as unknown as Schema;
const branchOf = branchResolver(root);

const isMap = (value: JsonValue): value is JsonMap =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Sorts every key. `Object.fromEntries` keeps a `__proto__` key as an ordinary property. */
function canonicalJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (isMap(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalJson(value[key] as JsonValue)]),
    );
  }
  // Negative zero is written as 0.
  return value === 0 ? 0 : value;
}

function roundPoints(value: number, positive: boolean): number {
  // Beyond this, doubles cannot hold hundredths, and multiplying could overflow.
  if (Math.abs(value) >= 1e12) return value;
  const rounded = Math.round(value * 100) / 100;
  if (rounded !== 0) return rounded;
  // A length that must be positive stays positive.
  return positive ? 0.01 : 0;
}

function normalizeString(schema: Schema, value: string): string {
  if (schema.pattern === PATTERNS.color) return value.toLowerCase();
  if (schema.pattern === PATTERNS.percent) return `${Number(value.slice(0, -1))}%`;
  return value;
}

/** Equality that ignores key order and stops at the first difference. */
function sameJson(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i] as JsonValue))
    );
  }
  if (!isMap(a) || !isMap(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameJson(a[k] as JsonValue, b[k] as JsonValue))
  );
}

export function mergeTextRuns(runs: JsonValue[]): JsonValue[] {
  const merged: JsonValue[] = [];
  for (const run of runs) {
    const last = merged.at(-1);
    if (last !== undefined && isMap(last) && isMap(run) && last.r === 'text' && run.r === 'text') {
      const { text: before, ...lastRest } = last as JsonMap & { text: string };
      const { text: after, ...runRest } = run as JsonMap & { text: string };
      // Never build a string that loading would reject.
      const fits = before.length + after.length <= LIMITS.stringLength;
      if (fits && sameJson(lastRest, runRest)) {
        merged[merged.length - 1] = { ...last, text: before + after };
        continue;
      }
    }
    merged.push(run);
  }
  return merged;
}

/** An object with only `type` says no more than the name alone. */
const isBareFormat = (value: JsonMap) =>
  Object.keys(value).length === 1 && typeof value.type === 'string';

function walk(raw: Schema, value: JsonValue): JsonValue {
  const schema = branchOf(raw, value);

  if (typeof value === 'string') return normalizeString(schema, value);
  if (typeof value === 'number') {
    if (schema['x-unit'] !== 'pt') return value === 0 ? 0 : value;
    return roundPoints(value, schema.exclusiveMinimum !== undefined);
  }
  if (Array.isArray(value)) {
    const { items } = schema;
    const result = items ? value.map((item) => walk(items, item)) : value.map(canonicalJson);
    return items?.$ref === '#/$defs/Run' ? mergeTextRuns(result) : result;
  }
  if (!isMap(value)) return value;

  const { properties } = schema;
  if (!properties) {
    // A map: either free JSON or values of one schema.
    const values = schema.additionalProperties;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => {
          const child = value[key] as JsonValue;
          return [key, values ? walk(values, child) : canonicalJson(child)];
        }),
    );
  }

  // Known properties in schema order, then the `x-` namespace sorted.
  const entries: [string, JsonValue][] = [];
  for (const [key, property] of Object.entries(properties)) {
    if (!Object.hasOwn(value, key)) continue;
    let child = walk(property, value[key] as JsonValue);
    if (key === 'format' && isMap(child) && isBareFormat(child)) child = child.type as string;
    if (property.default !== undefined && sameJson(child, property.default as JsonValue)) continue;
    entries.push([key, child]);
  }
  for (const key of Object.keys(value).sort()) {
    if (!Object.hasOwn(properties, key)) {
      entries.push([key, canonicalJson(value[key] as JsonValue)]);
    }
  }
  return Object.fromEntries(entries);
}

/** The canonical form of a valid template. The input is not changed. */
export function canonicalTemplate(template: TemplateDocument): TemplateDocument {
  return walk(root, template as unknown as JsonValue) as unknown as TemplateDocument;
}
