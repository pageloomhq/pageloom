// Reads a pdfme template of unknown shape. Nothing here trusts the input.
import { LIMITS } from '../../model/limits';

export type Obj = Record<string, unknown>;

export const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const own = (object: Obj, key: string): unknown =>
  Object.hasOwn(object, key) ? object[key] : undefined;

export const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

export const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export const obj = (value: unknown): Obj => (isObject(value) ? value : {});

/** pdfme measures positions and boxes in millimetres; font sizes are already points. */
export const mm = (value: number): number => (value * 72) / 25.4;

/** Parses JSON stored in a string, such as table rows. `undefined` if it is not JSON. */
export function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export type PdfmeField = {
  schema: Obj;
  name: string;
  type: string;
  /** Where the field is in the input, for warnings. */
  path: string;
};

export type PdfmeBase =
  | { kind: 'blank'; width: number; height: number; padding: boolean; statics: PdfmeField[] }
  | { kind: 'pdf' };

export type PdfmeTemplate = { base: PdfmeBase; pages: PdfmeField[][] };

export type ReadFailure = 'invalid' | 'tooLarge';
export type ReadResult =
  | { ok: true; template: PdfmeTemplate }
  | { ok: false; reason: ReadFailure; path: string };

class ReadError extends Error {
  constructor(
    readonly reason: ReadFailure,
    readonly path: string,
  ) {
    super(reason);
  }
}

function readFields(page: unknown, path: string, budget: { fields: number }): PdfmeField[] {
  // Older templates key each page's fields by name; current ones are lists.
  let entries: [string | undefined, unknown, string][];
  if (Array.isArray(page)) {
    entries = page.map((schema, i) => [undefined, schema, `${path}[${i}]`]);
  } else if (isObject(page)) {
    entries = Object.entries(page).map(([key, schema]) => [key, schema, `${path}.${key}`]);
  } else {
    throw new ReadError('invalid', path);
  }
  budget.fields -= entries.length;
  if (budget.fields < 0) throw new ReadError('tooLarge', path);

  return entries.map(([key, schema, at]) => {
    if (!isObject(schema) || typeof own(schema, 'type') !== 'string') {
      throw new ReadError('invalid', at);
    }
    if (!isObject(own(schema, 'position'))) throw new ReadError('invalid', `${at}.position`);
    return { schema, name: key ?? str(own(schema, 'name')), type: str(schema.type), path: at };
  });
}

function readBase(basePdf: unknown, budget: { fields: number }): PdfmeBase {
  // Anything but a blank page object is an existing PDF: a base64 string or bytes.
  if (!isObject(basePdf) || !('width' in basePdf || 'height' in basePdf)) {
    if (typeof basePdf === 'string' || basePdf instanceof Uint8Array) return { kind: 'pdf' };
    if (basePdf instanceof ArrayBuffer) return { kind: 'pdf' };
    throw new ReadError('invalid', 'basePdf');
  }
  const width = num(own(basePdf, 'width'));
  const height = num(own(basePdf, 'height'));
  if (width <= 0 || height <= 0) throw new ReadError('invalid', 'basePdf');
  const padding = own(basePdf, 'padding');
  const statics = own(basePdf, 'staticSchema');
  return {
    kind: 'blank',
    width,
    height,
    padding: Array.isArray(padding) && padding.some((side) => num(side) !== 0),
    statics: statics === undefined ? [] : readFields(statics, 'basePdf.staticSchema', budget),
  };
}

export function readTemplate(input: unknown): ReadResult {
  try {
    if (!isObject(input)) throw new ReadError('invalid', '');
    const schemas = own(input, 'schemas');
    if (!Array.isArray(schemas)) throw new ReadError('invalid', 'schemas');
    if (schemas.length > LIMITS.blocks) throw new ReadError('tooLarge', 'schemas');
    const budget = { fields: LIMITS.blocks };
    const base = readBase(own(input, 'basePdf'), budget);
    const pages = schemas.map((page, i) => readFields(page, `schemas[${i}]`, budget));
    return { ok: true, template: { base, pages } };
  } catch (error) {
    if (error instanceof ReadError) return { ok: false, reason: error.reason, path: error.path };
    throw error;
  }
}
