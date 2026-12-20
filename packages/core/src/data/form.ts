// A form generated from a data schema (docs/design/data.md, "Form-fill pages"; adr/0163): inputs for
// values, lists of rows, groups for objects. The form only describes; the studio draws it, and the data
// it builds is checked with `validateData`, the same check as the API.
import type { JsonObject, JsonValue } from '../model/types';
import type { DataSchemaNode, DataType } from './schema';

interface Base {
  /** Data path, with `[]` for "each item": `items[].qty`. */
  path: string;
  /** The field's own name, or `''` for a list's items and the top. */
  name: string;
  label: string;
  required: boolean;
  /** The schema's `description`, as help. */
  help?: string;
}

export type FormField =
  | (Base & {
      kind: 'text';
      format?: 'email' | 'date' | 'date-time' | 'latex' | 'latex-chem';
      minLength?: number;
      maxLength?: number;
      /** Long text: more than 200 characters allowed and no format. */
      multiline: boolean;
    })
  | (Base & {
      kind: 'number';
      integer: boolean;
      minimum?: number;
      maximum?: number;
      decimals?: number;
    })
  | (Base & { kind: 'boolean' })
  | (Base & { kind: 'choice'; options: (string | number | boolean | null)[] })
  | (Base & { kind: 'group'; fields: FormField[] })
  | (Base & { kind: 'list'; item: FormField; minItems?: number; maxItems?: number });

/** A label from a field name: `dueDate` and `due_date` become "Due date". */
export function labelOf(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words[0]?.toUpperCase() + words.slice(1) : 'Value';
}

/** The type a field takes: the first that is not `null` (a nullable field is optional). */
function typeOf(node: DataSchemaNode): { type: DataType | undefined; nullable: boolean } {
  const types = Array.isArray(node.type) ? node.type : node.type ? [node.type] : [];
  return { type: types.find((t) => t !== 'null'), nullable: types.includes('null') };
}

/** Text fields without a length limit that take several lines. */
const MULTILINE = /address|notes?$|comments?$|message$|terms$/i;

/** The deepest a form nests: deeper parts are left out. */
const MOST_DEPTH = 8;

function field(
  node: DataSchemaNode,
  path: string,
  name: string,
  required: boolean,
  depth: number,
): FormField | null {
  const { type, nullable } = typeOf(node);
  const base: Base = {
    path,
    name,
    label: labelOf(name),
    required: required && !nullable,
    ...(node.description && { help: node.description }),
  };
  if (node.enum && node.enum.length > 0) {
    return { ...base, kind: 'choice', options: node.enum as (string | number | boolean | null)[] };
  }
  if (type === 'object' || (type === undefined && node.properties)) {
    if (depth >= MOST_DEPTH) return null;
    const needed = new Set(node.required ?? []);
    // Stored templates have sorted keys, so the schema's `required` list gives the order: required
    // fields as listed, then the optional ones.
    const rank = (key: string) => {
      const at = (node.required ?? []).indexOf(key);
      return at < 0 ? Number.MAX_SAFE_INTEGER : at;
    };
    const fields = Object.entries(node.properties ?? {})
      .map((entry, at) => ({ entry, at }))
      .sort((a, b) => rank(a.entry[0]) - rank(b.entry[0]) || a.at - b.at)
      .map(({ entry }) => entry)
      .map(([key, child]) =>
        field(child, path ? `${path}.${key}` : key, key, needed.has(key), depth + 1),
      )
      .filter((f): f is FormField => f !== null);
    return { ...base, kind: 'group', fields };
  }
  if (type === 'array') {
    if (depth >= MOST_DEPTH) return null;
    const item = field(node.items ?? {}, `${path}[]`, '', true, depth + 1);
    if (!item) return null;
    return {
      ...base,
      kind: 'list',
      item,
      ...(node.minItems !== undefined && { minItems: node.minItems }),
      ...(node.maxItems !== undefined && { maxItems: node.maxItems }),
    };
  }
  if (type === 'number' || type === 'integer') {
    return {
      ...base,
      kind: 'number',
      integer: type === 'integer',
      ...(node.minimum !== undefined && { minimum: node.minimum }),
      ...(node.maximum !== undefined && { maximum: node.maximum }),
      ...(node.decimals !== undefined && { decimals: node.decimals }),
    };
  }
  if (type === 'boolean') return { ...base, kind: 'boolean' };
  return {
    ...base,
    kind: 'text',
    ...(node.format && { format: node.format }),
    ...(node.minLength !== undefined && { minLength: node.minLength }),
    ...(node.maxLength !== undefined && { maxLength: node.maxLength }),
    multiline:
      !node.format && (node.maxLength === undefined ? MULTILINE.test(name) : node.maxLength > 200),
  };
}

/** The form of a data schema: a group at the top. No schema gives an empty group. */
export function formFromSchema(schema: DataSchemaNode | undefined): FormField & { kind: 'group' } {
  const top = field(schema ?? { type: 'object' }, '', '', true, 0);
  if (top?.kind === 'group') return top;
  return { path: '', name: '', label: 'Data', required: true, kind: 'group', fields: [] };
}

/**
 * Data for a new record: required groups and lists are made (lists with their fewest rows), required
 * booleans are false, optional plain texts are empty strings, and nothing else is filled in, so the
 * check names what is still missing.
 */
export function emptyRecord(form: FormField): JsonValue {
  switch (form.kind) {
    case 'group': {
      const out: JsonObject = {};
      for (const child of form.fields) {
        // An optional plain text is an empty string: a template that shows it still renders.
        if (!child.required) {
          if (child.kind === 'text' && !child.format) out[child.name] = '';
          continue;
        }
        if (child.kind === 'group' || child.kind === 'list' || child.kind === 'boolean')
          out[child.name] = emptyRecord(child);
      }
      return out;
    }
    case 'list':
      return Array.from({ length: form.minItems ?? 0 }, () => emptyRecord(form.item));
    case 'boolean':
      return false;
    case 'text':
      return '';
    default:
      return null;
  }
}

/** `items[].qty` with indexes: `items[2].qty`. */
export function concretePath(path: string, indexes: readonly number[]): string {
  let i = 0;
  return path.replace(/\[\]/g, () => `[${indexes[i++] ?? 0}]`);
}
