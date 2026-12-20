// Checks data against a template's data schema (adr/0137): every problem at once, with paths such as
// `items[3].qty`, up to `MOST_DATA_ERRORS`. User patterns run only through re2js (`./patterns`, adr/0166).
import { ERROR_CODES, type ErrorCode, type PageloomError } from '../errors/catalog';
import { parseLatex } from '../math/parse';
import { matchesPattern, matchesPreset, normalizeValue, presetById } from './patterns';
import type { DataSchemaNode, DataType } from './schema';

/** Problems listed at most; past this, one `data.limit` says there are more. */
export const MOST_DATA_ERRORS = 100;

export interface DataValidation {
  ok: boolean;
  errors: PageloomError[];
}

const kindOf = (value: unknown): DataType => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value as DataType;
};

const fits = (value: unknown, type: DataType) => {
  const kind = kindOf(value);
  return kind === type || (type === 'number' && kind === 'integer');
};

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

function validDate(text: string): boolean {
  const m = DATE.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

// Linear and fixed: one `@`, no spaces, a dot in the domain. Not a user pattern.
function validEmail(text: string): boolean {
  if (text.length > 254 || /\s/.test(text)) return false;
  const at = text.indexOf('@');
  if (at < 1 || at !== text.lastIndexOf('@')) return false;
  const domain = text.slice(at + 1);
  return domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.');
}

const decimalsOf = (n: number) => {
  if (Number.isInteger(n)) return 0;
  const text = String(n);
  const e = text.indexOf('e-');
  if (e >= 0) return Number(text.slice(e + 2)) + (text.slice(0, e).split('.')[1]?.length ?? 0);
  return text.split('.')[1]?.length ?? 0;
};

const join = (path: string, key: string) =>
  /^[A-Za-z_$][\w$]*$/.test(key)
    ? path
      ? `${path}.${key}`
      : key
    : `${path}[${JSON.stringify(key)}]`;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Every problem of `data` against `schema`; the schema must have passed `checkDataSchema`. */
export function validateData(schema: DataSchemaNode | undefined, data: unknown): DataValidation {
  const errors: PageloomError[] = [];
  let more = false;
  const fail = (
    code: ErrorCode,
    path: string,
    node: DataSchemaNode,
    detail: string,
    details?: Record<string, unknown>,
  ) => {
    if (errors.length >= MOST_DATA_ERRORS) {
      more = true;
      return;
    }
    errors.push({
      code,
      message: node.message ?? `${ERROR_CODES[code]} ${detail}`,
      path: path || '$',
      stage: 'data',
      ...(details && { details }),
    });
  };

  const visit = (node: DataSchemaNode, value: unknown, path: string) => {
    if (more) return;
    if (node.type !== undefined) {
      const types = Array.isArray(node.type) ? node.type : [node.type];
      if (!types.some((t) => fits(value, t))) {
        fail('data.type', path, node, `Expected ${types.join(' or ')}, got ${kindOf(value)}.`, {
          expected: types,
        });
        return;
      }
    }
    if (node.enum && !node.enum.some((allowed) => same(allowed, value))) {
      fail(
        'data.allowed',
        path,
        node,
        `Allowed: ${node.enum.map((v) => JSON.stringify(v)).join(', ')}.`,
        {
          allowed: node.enum,
        },
      );
    }
    if (typeof value === 'string') {
      const length = [...value].length;
      if (node.minLength !== undefined && length < node.minLength)
        fail('data.length', path, node, `At least ${node.minLength} characters.`, {
          min: node.minLength,
        });
      if (node.maxLength !== undefined && length > node.maxLength)
        fail('data.length', path, node, `At most ${node.maxLength} characters.`, {
          max: node.maxLength,
        });
      if (node.format === 'date' && !validDate(value))
        fail('data.format', path, node, 'Expected a date such as 2026-03-31.', { format: 'date' });
      if (
        node.format === 'date-time' &&
        !(
          DATE_TIME.test(value) &&
          validDate(value.slice(0, 10)) &&
          !Number.isNaN(Date.parse(value))
        )
      )
        fail('data.format', path, node, 'Expected a date and time such as 2026-03-31T09:30:00Z.', {
          format: 'date-time',
        });
      if (node.format === 'email' && !validEmail(value))
        fail('data.format', path, node, 'Expected an email address.', { format: 'email' });
      if (node.pattern !== undefined || node.preset !== undefined) {
        const seen = normalizeValue(value, node.normalize);
        const preset = node.preset === undefined ? undefined : presetById(node.preset);
        if (preset && !matchesPreset(preset, seen))
          fail('data.pattern', path, node, `Expected ${preset.label}, such as ${preset.example}.`, {
            preset: preset.id,
          });
        else if (node.pattern !== undefined && !matchesPattern(node.pattern, seen))
          fail('data.pattern', path, node, 'It does not match the pattern.', {
            pattern: node.pattern,
          });
      }
      if (node.format === 'latex' || node.format === 'latex-chem') {
        // Chemistry is the inside of `\ce{…}`; positions count in the value itself.
        const chem = node.format === 'latex-chem';
        const parsed = parseLatex(chem ? `\\ce{${value}}` : value);
        if (!parsed.ok) {
          const position = Math.max(0, parsed.error.position - (chem ? 4 : 0));
          fail('data.format', path, node, `${parsed.error.message} (at ${position})`, {
            format: node.format,
            position,
          });
        }
      }
    }
    if (typeof value === 'number') {
      if (node.minimum !== undefined && value < node.minimum)
        fail('data.range', path, node, `At least ${node.minimum}.`, { min: node.minimum });
      if (node.maximum !== undefined && value > node.maximum)
        fail('data.range', path, node, `At most ${node.maximum}.`, { max: node.maximum });
      if (node.decimals !== undefined && decimalsOf(value) > node.decimals)
        fail('data.decimals', path, node, `At most ${node.decimals} decimal places.`, {
          max: node.decimals,
        });
    }
    if (Array.isArray(value)) {
      if (node.minItems !== undefined && value.length < node.minItems)
        fail('data.count', path, node, `At least ${node.minItems} items.`, { min: node.minItems });
      if (node.maxItems !== undefined && value.length > node.maxItems)
        fail('data.count', path, node, `At most ${node.maxItems} items.`, { max: node.maxItems });
      if (node.uniqueBy !== undefined) {
        const seen = new Map<string, number>();
        value.forEach((item, i) => {
          const key =
            node.uniqueBy === '.'
              ? item
              : item && typeof item === 'object' && !Array.isArray(item)
                ? (item as Record<string, unknown>)[node.uniqueBy as string]
                : undefined;
          if (key === undefined) return;
          const text = JSON.stringify(key);
          const first = seen.get(text);
          if (first === undefined) seen.set(text, i);
          else
            fail(
              'data.unique',
              node.uniqueBy === '.' ? `${path}[${i}]` : `${path}[${i}].${node.uniqueBy}`,
              node,
              `The same as item ${first + 1}.`,
              { first },
            );
        });
      }
      if (node.items) {
        for (const [i, item] of value.entries()) visit(node.items, item, `${path}[${i}]`);
      }
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      for (const name of node.required ?? []) {
        const child = node.properties?.[name] ?? {};
        if (record[name] === undefined || record[name] === null)
          fail('data.required', join(path, name), child, '');
      }
      for (const [name, child] of Object.entries(node.properties ?? {})) {
        const v = record[name];
        if (v === undefined) continue;
        // A null that is not required and whose type does not allow it counts as missing.
        if (v === null && !(node.required ?? []).includes(name)) {
          const types =
            child.type === undefined ? [] : Array.isArray(child.type) ? child.type : [child.type];
          if (types.length > 0 && !types.includes('null')) continue;
        }
        visit(child, v, join(path, name));
      }
    }
  };

  if (schema) visit(schema, data, '');
  if (more) {
    errors.push({
      code: 'data.limit',
      message: `${ERROR_CODES['data.limit']} The first ${MOST_DATA_ERRORS} are listed.`,
      stage: 'data',
    });
  }
  // Messages built from the catalog end with a space when the rule adds nothing.
  for (const error of errors) error.message = error.message.trimEnd();
  return { ok: errors.length === 0, errors };
}
