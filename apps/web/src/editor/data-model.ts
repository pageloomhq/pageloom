// The data panel's model (build item 4.7): the schema as a tree of named fields, a schema made from the
// sample data, and calculations shown with their values on the sample data. Checks are core's
// `validateData` and the expression evaluator, the ones the API runs.
import {
  createCalculations,
  type DataSchemaNode,
  type JsonValue,
  parseExpression,
  type TemplateDocument,
} from '@pageloom/core';

/** A field's place: names from the top; a list's item fields come after the list's name. */
export type FieldPath = string[];

export type FieldKind = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'list';

/** The kind a field shows as: a list of groups is `array`, a list of plain values `list`. */
export function kindOf(node: DataSchemaNode): FieldKind {
  const type = Array.isArray(node.type) ? node.type.find((t) => t !== 'null') : node.type;
  if (type === 'array')
    return node.items?.type === 'object' || node.items?.properties ? 'array' : 'list';
  if (type === 'object' || (!type && node.properties)) return 'object';
  return (type as FieldKind | undefined) ?? 'string';
}

/** The fields a node holds: an object's properties, or a list's item properties. */
export function fieldsOf(node: DataSchemaNode): Record<string, DataSchemaNode> {
  return (kindOf(node) === 'array' ? node.items?.properties : node.properties) ?? {};
}

function withFields(
  node: DataSchemaNode,
  fields: Record<string, DataSchemaNode>,
  required?: string[],
) {
  if (kindOf(node) === 'array') {
    const items = { ...(node.items ?? { type: 'object' as const }), properties: fields };
    if (required) {
      if (required.length) items.required = required;
      else delete items.required;
    }
    return { ...node, items };
  }
  const next: DataSchemaNode = { ...node, properties: fields };
  if (required) {
    if (required.length) next.required = required;
    else delete next.required;
  }
  return next;
}

const requiredOf = (node: DataSchemaNode) =>
  (kindOf(node) === 'array' ? node.items?.required : node.required) ?? [];

export function nodeAt(schema: DataSchemaNode, path: FieldPath): DataSchemaNode | undefined {
  let node: DataSchemaNode | undefined = schema;
  for (const name of path) node = node && fieldsOf(node)[name];
  return node;
}

export function isRequired(schema: DataSchemaNode, path: FieldPath): boolean {
  const parent = nodeAt(schema, path.slice(0, -1));
  return !!parent && requiredOf(parent).includes(path.at(-1) as string);
}

/** Changes the parent of `path` through `change`, rebuilding the nodes above it. */
function updateParent(
  schema: DataSchemaNode,
  path: FieldPath,
  change: (parent: DataSchemaNode) => DataSchemaNode,
): DataSchemaNode {
  if (path.length === 1) return change(schema);
  const [first, ...rest] = path as [string, ...string[]];
  const child = fieldsOf(schema)[first];
  if (!child) return schema;
  return withFields(schema, { ...fieldsOf(schema), [first]: updateParent(child, rest, change) });
}

export function setField(
  schema: DataSchemaNode,
  path: FieldPath,
  node: DataSchemaNode,
): DataSchemaNode {
  const name = path.at(-1) as string;
  return updateParent(schema, path, (parent) =>
    withFields(parent, { ...fieldsOf(parent), [name]: node }),
  );
}

export function setRequired(schema: DataSchemaNode, path: FieldPath, on: boolean): DataSchemaNode {
  const name = path.at(-1) as string;
  return updateParent(schema, path, (parent) => {
    const rest = requiredOf(parent).filter((n) => n !== name);
    return withFields(parent, fieldsOf(parent), on ? [...rest, name] : rest);
  });
}

export function removeField(schema: DataSchemaNode, path: FieldPath): DataSchemaNode {
  const name = path.at(-1) as string;
  return updateParent(schema, path, (parent) => {
    const { [name]: _, ...fields } = fieldsOf(parent);
    return withFields(
      parent,
      fields,
      requiredOf(parent).filter((n) => n !== name),
    );
  });
}

/** Renames a field in place, keeping its order and whether it is required. */
export function renameField(schema: DataSchemaNode, path: FieldPath, to: string): DataSchemaNode {
  const name = path.at(-1) as string;
  if (!to || to === name) return schema;
  return updateParent(schema, path, (parent) => {
    const fields = fieldsOf(parent);
    if (Object.hasOwn(fields, to)) return parent;
    const renamed = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [key === name ? to : key, value]),
    );
    return withFields(
      parent,
      renamed,
      requiredOf(parent).map((n) => (n === name ? to : n)),
    );
  });
}

/** A new field name not used among the siblings: field, field2, … */
export function freshName(node: DataSchemaNode, base = 'field'): string {
  const used = fieldsOf(node);
  if (!Object.hasOwn(used, base)) return base;
  for (let i = 2; ; i += 1) if (!Object.hasOwn(used, `${base}${i}`)) return `${base}${i}`;
}

/** Switches a field's kind, keeping only the settings the new kind takes. */
export function changeKind(node: DataSchemaNode, kind: FieldKind): DataSchemaNode {
  const keep = {
    ...(node.description && { description: node.description }),
    ...(node.message && { message: node.message }),
  };
  if (kind === 'object') return { ...keep, type: 'object', properties: fieldsOf(node) };
  if (kind === 'array')
    return { ...keep, type: 'array', items: { type: 'object', properties: fieldsOf(node) } };
  if (kind === 'list') return { ...keep, type: 'array', items: { type: 'string' } };
  return { ...keep, type: kind };
}

/** A schema matching the sample data: types from the values, a list's fields from all its items. */
export function schemaFromSample(value: JsonValue | undefined, depth = 0): DataSchemaNode {
  if (depth > 16 || value === null || value === undefined) return { type: 'string' };
  if (Array.isArray(value)) {
    const objects = value.filter((v) => v && typeof v === 'object' && !Array.isArray(v)) as Record<
      string,
      JsonValue
    >[];
    if (objects.length) {
      const merged: Record<string, JsonValue> = {};
      for (const item of objects)
        for (const [k, v] of Object.entries(item)) if (!(k in merged)) merged[k] = v;
      return { type: 'array', items: schemaFromSample(merged, depth + 1) };
    }
    return { type: 'array', items: schemaFromSample(value[0], depth + 1) };
  }
  if (typeof value === 'object') {
    return {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, schemaFromSample(v, depth + 1)]),
      ),
    };
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  return { type: 'string' };
}

/** The data the preview shows: the chosen named set, else the default sample data. */
export function previewData(template: TemplateDocument, set: string | null): JsonValue {
  const chosen = set ? template.sampleSets?.find((s) => s.id === set) : undefined;
  return (chosen?.data ?? template.sampleData ?? {}) as JsonValue;
}

/** A set id not used yet: set1, set2, … */
export function freshSetId(template: TemplateDocument): string {
  const used = new Set((template.sampleSets ?? []).map((s) => s.id));
  for (let i = 1; ; i += 1) if (!used.has(`set${i}`)) return `set${i}`;
}

/** Each calculation's value on the sample data, or why it cannot be worked out. */
export function calculationValues(
  template: TemplateDocument,
  data: JsonValue = (template.sampleData ?? {}) as JsonValue,
): Map<string, { value: string } | { problem: string }> {
  const computed = template.computed ?? {};
  const results = new Map<string, { value: string } | { problem: string }>();
  const calc = createCalculations(computed, data);
  for (const name of Object.keys(computed)) {
    try {
      results.set(name, { value: shown(calc.evaluate(parseExpression(name))) });
    } catch (error) {
      results.set(name, { problem: (error as Error).message });
    }
  }
  return results;
}

function shown(value: unknown): string {
  if (value === null || value === undefined) return 'empty';
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (
    typeof value === 'object' &&
    value !== null &&
    'toString' in value &&
    !Array.isArray(value) &&
    value.constructor?.name !== 'Object'
  )
    return String(value);
  return JSON.stringify(value);
}
