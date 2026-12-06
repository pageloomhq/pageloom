// Copies a page of an existing PDF into the file being written, as a Form XObject (adr/0054).
import { PdfError } from './error';
import type { ObjectBody } from './object';
import { type PdfDocument, type PdfPage, type PdfValue, pageGraph } from './parse';
import { hexByte } from './syntax';

/** Keys of copied dictionaries that point back into the source file, or say what it is. */
const DROPPED = new Set([
  'Parent',
  'StructParent',
  'StructParents',
  'Metadata',
  'PieceInfo',
  'LastModified',
  'AF',
]);
/** A stream whose data is in another file. */
const EXTERNAL = ['F', 'FFilter', 'FDecodeParms'];
/** Values of one object are written at most this many times over, however they refer to each other. */
const MOST_NODES = 5_000_000;
const MOST_DEPTH = 64;

/** A page of another PDF that cannot be copied. `id` is the one the display list gave it. */
export class BackgroundError extends PdfError {
  override name = 'BackgroundError';
  constructor(
    readonly id: string,
    readonly kind: 'corrupt' | 'unsupported' | 'too_large',
    message: string,
  ) {
    super(message);
  }
}

export interface EmbeddedPage {
  /** The page as shown, in points: the crop box times the user unit, turned. */
  width: number;
  height: number;
  /** The Form XObject. */
  form: number;
  objects: { id: number; body: ObjectBody }[];
  /** Object numbers of the source file that were given numbers here, to share with its other pages. */
  added: Map<number, number>;
}

const delimiter = '#()<>[]{}/%';

function name(value: string): string {
  let out = '/';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const regular = code > 0x20 && code < 0x7f && !delimiter.includes(value[i] as string);
    out += regular ? value[i] : `#${hexByte(code & 255)}`;
  }
  return out;
}

function real(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 1e15)
    throw new PdfError('a number is out of range');
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(6).replace(/\.?0+$/, '');
}

const numbers = (...values: number[]): string => values.map(real).join(' ');

/** Maps what turns the crop box, as shown, to the points `0 0 width height` of the form. */
function matrix(page: PdfPage): number[] {
  const [x0, y0, x1, y1] = page.cropBox;
  const u = page.userUnit;
  switch (page.rotate) {
    case 90:
      return [0, -u, u, 0, -y0 * u, x1 * u];
    case 180:
      return [-u, 0, 0, -u, x1 * u, y1 * u];
    case 270:
      return [0, u, -u, 0, y1 * u, -x0 * u];
    default:
      return [u, 0, 0, u, -x0 * u, -y0 * u];
  }
}

export function embedPage(
  doc: PdfDocument,
  page: PdfPage,
  known: ReadonlyMap<number, number>,
  firstId: number,
): EmbeddedPage {
  const graph = pageGraph(doc, page);
  const contentNumbers = new Set(graph.contents.map((c) => c.num));
  const ids = new Map(known);
  const added = new Map<number, number>();
  let next = firstId;
  const copied: number[] = [];
  for (const [num, object] of graph.objects) {
    if (contentNumbers.has(num) || ids.has(num)) continue;
    // Anything else is written where it is used, so it takes no number.
    if (typeof object !== 'object' || object === null || Array.isArray(object)) continue;
    if (object.kind !== 'dict' && object.kind !== 'stream') continue;
    ids.set(num, next);
    added.set(num, next++);
    copied.push(num);
  }
  const form = next++;
  let nodes = 0;

  const value = (v: PdfValue, depth: number): string => {
    if (++nodes > MOST_NODES || depth > MOST_DEPTH)
      throw new PdfError('a copied page is too complex');
    if (v === null) return 'null';
    if (typeof v === 'boolean') return String(v);
    if (typeof v === 'number') return real(v);
    if (Array.isArray(v)) return `[${v.map((item) => value(item, depth + 1)).join(' ')}]`;
    switch (v.kind) {
      case 'name':
        return name(v.value);
      case 'string':
        return `<${Array.from(v.bytes, hexByte).join('')}>`;
      case 'dict':
        return `<< ${entries(v.map, depth + 1)} >>`;
      case 'stream':
        throw new PdfError('a stream stands where a value should');
      case 'ref': {
        const target = graph.objects.get(v.num);
        if (target === undefined || target === null) return 'null';
        if (
          typeof target === 'object' &&
          !Array.isArray(target) &&
          (target.kind === 'dict' || target.kind === 'stream')
        ) {
          const id = ids.get(v.num);
          return id === undefined ? 'null' : `${id} 0 R`;
        }
        // Not a dictionary or a stream, so it cannot be an object of its own here.
        return value(target, depth + 1);
      }
    }
  };
  const entries = (map: ReadonlyMap<string, PdfValue>, depth: number): string =>
    [...map]
      .filter(([key]) => !DROPPED.has(key))
      .map(([key, v]) => `${name(key)} ${value(v, depth)}`)
      .join(' ');

  const objects: EmbeddedPage['objects'] = [];
  for (const num of copied) {
    const object = graph.objects.get(num) as PdfValue;
    const id = ids.get(num) as number;
    if (typeof object !== 'object' || object === null || Array.isArray(object)) continue;
    if (object.kind === 'dict') {
      objects.push({ id, body: { dict: entries(object.map, 0) } });
    } else if (object.kind === 'stream') {
      if (EXTERNAL.some((key) => object.dict.map.has(key))) {
        throw new PdfError('a copied stream has its data in another file');
      }
      const map = new Map(object.dict.map);
      map.delete('Length');
      objects.push({
        id,
        body: { dict: entries(map, 0), stream: object.raw, filter: 'none' },
      });
    }
  }

  const parts: Uint8Array[] = [];
  let size = 0;
  for (const c of graph.contents) {
    const stream = graph.objects.get(c.num);
    if (
      typeof stream !== 'object' ||
      stream === null ||
      Array.isArray(stream) ||
      stream.kind !== 'stream'
    )
      continue;
    const data = doc.decode(stream);
    size += data.length + 1;
    if (size > doc.limits.maxStreamBytes) throw new PdfError('the content of a page is too large');
    parts.push(data, Uint8Array.of(10));
  }
  const content = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    content.set(part, at);
    at += part.length;
  }
  const resources = page.resources === null ? '<< >>' : value(page.resources, 0);
  const [x0, y0, x1, y1] = page.cropBox;
  objects.push({
    id: form,
    body: {
      dict: `/Type /XObject /Subtype /Form /FormType 1 /BBox [${numbers(x0, y0, x1, y1)}] /Matrix [${numbers(...matrix(page))}] /Resources ${resources}`,
      stream: content,
    },
  });
  return { width: page.width, height: page.height, form, objects, added };
}
