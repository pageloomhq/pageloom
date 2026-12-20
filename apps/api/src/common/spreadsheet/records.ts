// Rows to records (adr/0168): each column goes to a field of the template's data schema (`customer.name`,
// `items[].qty`), values take the field's type, and rows that share a group value become one record
// whose lists take one item per row (an invoice and its lines).
import type { DataSchemaNode, DataType } from '@pageloom/core';
import type { Cell } from './csv';

export interface Field {
  /** `customer.name`, `items[].qty`. */
  path: string;
  type: DataType | undefined;
  format: string | undefined;
}

const typeOf = (node: DataSchemaNode): DataType | undefined =>
  Array.isArray(node.type) ? node.type.find((t) => t !== 'null') : node.type;

/**
 * The fields a column can fill: scalars at any depth of objects, and scalar fields of the items of
 * lists of objects (one level of list). Lists of plain values and lists in lists are left out.
 */
export function fieldsOf(schema: DataSchemaNode | undefined): Field[] {
  const out: Field[] = [];
  const walk = (node: DataSchemaNode, prefix: string, inList: boolean) => {
    for (const [name, child] of Object.entries(node.properties ?? {})) {
      const path = prefix ? `${prefix}.${name}` : name;
      const type = typeOf(child);
      if (type === 'object' || (type === undefined && child.properties)) walk(child, path, inList);
      else if (type === 'array') {
        const items = child.items;
        if (!inList && items && (typeOf(items) === 'object' || items.properties)) {
          walk(items, `${path}[]`, true);
        }
      } else out.push({ path, type, format: child.format });
    }
  };
  if (schema) walk(schema, '', false);
  return out;
}

/** Lower case letters and digits only, so `Invoice No.` meets `invoice_no`. */
const squash = (text: string) => {
  let out = '';
  for (const ch of text.toLowerCase()) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch.charCodeAt(0) > 127) out += ch;
  }
  return out;
};

/** For each column, the field whose path, or last name, reads the same; null when none or several. */
export function suggestMapping(columns: string[], fields: Field[]): (string | null)[] {
  const taken = new Set<string>();
  return columns.map((column) => {
    const key = squash(column);
    if (!key) return null;
    const exact = fields.filter((f) => squash(f.path) === key);
    const byName = fields.filter((f) => squash(f.path.slice(f.path.lastIndexOf('.') + 1)) === key);
    const pick =
      exact.length === 1
        ? exact[0]
        : exact.length === 0 && byName.length === 1
          ? byName[0]
          : undefined;
    if (!pick || taken.has(pick.path)) return null;
    taken.add(pick.path);
    return pick.path;
  });
}

const isDigits = (text: string) =>
  text.length > 0 && [...text].every((ch) => ch >= '0' && ch <= '9');

/** `1234.5`, `-12`, `1,234.50`: a number; anything else stays text for the data check to report. */
function toNumber(text: string): number | undefined {
  let t = text.trim();
  if (!t) return undefined;
  const negative = t.startsWith('-');
  if (negative || t.startsWith('+')) t = t.slice(1);
  const [whole = '', fraction, extra] = t.split('.');
  if (extra !== undefined) return undefined;
  const groups = whole.split(',');
  if (groups.length > 1) {
    if (!(groups[0] as string).length || (groups[0] as string).length > 3) return undefined;
    if (!groups.slice(1).every((g) => g.length === 3)) return undefined;
  }
  const digits = groups.join('');
  if (!isDigits(digits) || (fraction !== undefined && !isDigits(fraction))) return undefined;
  const n = Number(
    `${negative ? '-' : ''}${digits}${fraction !== undefined ? `.${fraction}` : ''}`,
  );
  return Number.isFinite(n) ? n : undefined;
}

/** A cell as the field's type; undefined for an empty cell. */
export function coerce(cell: Cell, field: Field): unknown {
  if (cell === null || cell === '') return undefined;
  switch (field.type) {
    case 'number':
    case 'integer': {
      if (typeof cell === 'number') return cell;
      if (typeof cell === 'boolean') return cell ? 1 : 0;
      return toNumber(cell) ?? cell;
    }
    case 'boolean': {
      if (typeof cell === 'boolean') return cell;
      if (typeof cell === 'number') return cell !== 0;
      const t = cell.trim().toLowerCase();
      if (['true', 'yes', 'y', '1'].includes(t)) return true;
      if (['false', 'no', 'n', '0'].includes(t)) return false;
      return cell;
    }
    default:
      // Text fields take numbers as written; a whole number keeps no `.0`.
      return typeof cell === 'string' ? cell : String(cell);
  }
}

function setPath(target: Record<string, unknown>, path: string[], value: unknown) {
  let node = target;
  for (let i = 0; i < path.length - 1; i += 1) {
    const key = path[i] as string;
    const next = node[key];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) node[key] = {};
    node = node[key] as Record<string, unknown>;
  }
  node[path[path.length - 1] as string] = value;
}

export interface MapOptions {
  /** One field path (or null to leave out) per column. */
  mapping: (string | null)[];
  fields: Field[];
  /** A column whose equal values join rows into one record. */
  groupBy?: number | undefined;
}

/** The records of the data rows (the header row left out). */
export function rowsToRecords(rows: Cell[][], options: MapOptions): Record<string, unknown>[] {
  const byPath = new Map(options.fields.map((f) => [f.path, f]));
  const columns = options.mapping.map((path, index) => {
    const field = path ? byPath.get(path) : undefined;
    if (!field || !path) return null;
    const list = path.indexOf('[]');
    return list < 0
      ? { index, field, top: path.split('.'), list: null, item: null }
      : {
          index,
          field,
          top: null,
          list: path.slice(0, list).split('.'),
          item: path.slice(list + 3).split('.'),
        };
  });
  const records: Record<string, unknown>[] = [];
  const groups = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    if (row.every((cell) => cell === null || cell === '')) continue;
    const key =
      options.groupBy === undefined
        ? undefined
        : String(row[options.groupBy] ?? '').trim() || undefined;
    let record = key === undefined ? undefined : groups.get(key);
    const first = record === undefined;
    if (!record) {
      record = {};
      records.push(record);
      if (key !== undefined) groups.set(key, record);
    }
    // Each list gets one item from this row when any of its columns has a value.
    const items = new Map<string, { path: string[]; item: Record<string, unknown> }>();
    for (const column of columns) {
      if (!column) continue;
      const value = coerce(row[column.index] ?? null, column.field);
      if (value === undefined) continue;
      if (column.top) {
        // The group's first row gives the record's own fields.
        if (first) setPath(record, column.top, value);
        continue;
      }
      const listKey = (column.list as string[]).join('.');
      let entry = items.get(listKey);
      if (!entry) {
        entry = { path: column.list as string[], item: {} };
        items.set(listKey, entry);
      }
      setPath(entry.item, column.item as string[], value);
    }
    for (const { path, item } of items.values()) {
      let node: Record<string, unknown> = record;
      for (const key of path.slice(0, -1)) {
        if (typeof node[key] !== 'object' || node[key] === null) node[key] = {};
        node = node[key] as Record<string, unknown>;
      }
      const name = path[path.length - 1] as string;
      if (!Array.isArray(node[name])) node[name] = [];
      (node[name] as unknown[]).push(item);
    }
  }
  return records;
}
