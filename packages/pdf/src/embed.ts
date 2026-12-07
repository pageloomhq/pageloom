// Copies pages of existing PDFs into the file being written, as Form XObjects (adr/0054). Everything that
// can fail happens in `embed`, before the writer has written a byte; `write` only numbers and writes.
import { zlibSync } from 'fflate';
import { PdfError } from './error';
import type { ObjectBody } from './object';
import { type PdfDocument, type PdfPage, PdfParseError, type PdfValue, pageGraph } from './parse';
import { hexByte } from './syntax';

/** Keys of copied dictionaries that point back into the source file, or say what it is. Not followed either. */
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
/** Values of one page are written at most this many times over, however they refer to each other. */
const MOST_NODES = 5_000_000;
/** Characters of copied dictionaries and values, for all the pages of a document: what is kept until written. */
const MOST_TEXT = 32 * 1024 * 1024;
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

/** A page copied: what it needs, by slot, in the order it is written. The form is the last. */
export interface EmbeddedPage {
  /** The page as shown, in points: the crop box times the user unit, turned. */
  width: number;
  height: number;
  slots: number[];
  form: number;
}

/** An object whose references are `\0<slot>\0` until it is written. */
type Draft = ObjectBody;

const delimiter = '#()<>[]{}/%';
const token = (slot: number): string => `\0${slot}\0`;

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
  if (!Number.isFinite(value) || Math.abs(value) > 1e15) {
    throw new PdfError('a number is out of range');
  }
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(6).replace(/\.?0+$/, '');
}

const numbers = (...values: number[]): string => values.map(real).join(' ');

/** Maps the crop box, as shown, to the points `0 0 width height` of the form. */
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

export interface Embedder {
  /** Reads and copies a page, or throws a `BackgroundError`. Nothing is written. */
  embed(id: string, doc: PdfDocument, page: PdfPage): EmbeddedPage;
  /**
   * The objects of the slots that have no number yet, from `first` on, in the order of `slots`: the numbers
   * they get, and the objects to write at them.
   */
  number(
    slots: readonly number[],
    numbered: ReadonlyMap<number, number>,
    first: number,
  ): { ids: Map<number, number>; objects: { id: number; body: ObjectBody }[] };
}

export function createEmbedder(): Embedder {
  let next = 0;
  // What the copied values have cost so far, in characters, however often a value is used.
  let text = 0;
  const charge = (characters: number): void => {
    text += characters;
    if (text > MOST_TEXT) throw new PdfParseError('pdf.limit', 'the pages to copy hold too much');
  };
  const counted = (piece: string): string => {
    charge(piece.length);
    return piece;
  };
  // The slot of each object of each file, so that pages of one file share what they have in common.
  const shared = new Map<PdfDocument, Map<number, number>>();
  const drafts = new Map<number, Draft>();

  function copy(doc: PdfDocument, page: PdfPage): EmbeddedPage {
    const graph = pageGraph(doc, page, DROPPED);
    const slotsOf = shared.get(doc) ?? new Map<number, number>();
    shared.set(doc, slotsOf);
    const contentNumbers = new Set(graph.contents.map((c) => c.num));
    const slots: number[] = [];
    const fresh: number[] = [];
    for (const [num, object] of graph.objects) {
      if (contentNumbers.has(num)) continue;
      // Anything but a dictionary or a stream is written where it is used, so it takes no number.
      if (typeof object !== 'object' || object === null || Array.isArray(object)) continue;
      if (object.kind !== 'dict' && object.kind !== 'stream') continue;
      let slot = slotsOf.get(num);
      if (slot === undefined) {
        slot = next++;
        slotsOf.set(num, slot);
        fresh.push(num);
      }
      slots.push(slot);
    }
    const here = new Set(slots);
    let nodes = 0;
    const value = (v: PdfValue, depth: number): string => {
      if (++nodes > MOST_NODES || depth > MOST_DEPTH) {
        throw new PdfError('a copied page is too complex');
      }
      if (v === null) return 'null';
      if (typeof v === 'boolean') return String(v);
      if (typeof v === 'number') return counted(real(v));
      if (Array.isArray(v)) return `[${v.map((item) => value(item, depth + 1)).join(' ')}]`;
      switch (v.kind) {
        case 'name':
          return counted(name(v.value));
        case 'string':
          // Before it is made, as it may be longer than anything else the page holds.
          charge(v.bytes.length * 2 + 2);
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
            // Only what this page copied: an object another page has, but this one reads as a content
            // stream, is nothing here, whether or not the other page is ever shown.
            const slot = slotsOf.get(v.num);
            return slot === undefined || !here.has(slot) ? 'null' : counted(token(slot));
          }
          return value(target, depth + 1);
        }
      }
    };
    const entries = (map: ReadonlyMap<string, PdfValue>, depth: number): string =>
      [...map]
        .filter(([key]) => !DROPPED.has(key))
        .map(([key, v]) => `${name(key)} ${value(v, depth)}`)
        .join(' ');

    const made = new Map<number, Draft>();
    for (const num of fresh) {
      const object = graph.objects.get(num) as PdfValue;
      const slot = slotsOf.get(num) as number;
      if (typeof object !== 'object' || object === null || Array.isArray(object)) continue;
      if (object.kind === 'dict') {
        made.set(slot, { dict: entries(object.map, 0) });
      } else if (object.kind === 'stream') {
        if (EXTERNAL.some((key) => object.dict.map.has(key))) {
          throw new PdfError('a copied stream has its data in another file');
        }
        const map = new Map(object.dict.map);
        map.delete('Length');
        made.set(slot, { dict: entries(map, 0), stream: object.raw, filter: 'none' });
      }
    }

    const parts: Uint8Array[] = [];
    let size = 0;
    for (const c of graph.contents) {
      const stream = graph.objects.get(c.num);
      if (typeof stream !== 'object' || stream === null || Array.isArray(stream)) continue;
      if (stream.kind !== 'stream') continue;
      const data = doc.decode(stream);
      size += data.length + 1;
      if (size > doc.limits.maxStreamBytes)
        throw new PdfError('the content of a page is too large');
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
    const form = next++;
    made.set(form, {
      dict: `/Type /XObject /Subtype /Form /FormType 1 /BBox [${numbers(x0, y0, x1, y1)}] /Matrix [${numbers(...matrix(page))}] /Resources ${resources}`,
      // Held compressed, so that what a document keeps is not the size of what it shows.
      stream: zlibSync(content, { level: 6 }),
      filter: 'FlateDecode',
    });
    // Nothing is kept until the whole page has been copied.
    for (const [slot, draft] of made) drafts.set(slot, draft);
    return { width: page.width, height: page.height, slots: [...slots, form], form };
  }

  return {
    embed(id, doc, page) {
      const known = new Map(shared.get(doc));
      const before = next;
      try {
        return copy(doc, page);
      } catch (error) {
        // What this page took is not kept: its slots are never written.
        shared.set(doc, known);
        next = before;
        if (!(error instanceof PdfError)) throw error;
        const code = error instanceof PdfParseError ? error.code : undefined;
        const kind =
          code === 'pdf.limit'
            ? 'too_large'
            : code === 'pdf.unsupported'
              ? 'unsupported'
              : 'corrupt';
        throw new BackgroundError(id, kind, error.message);
      }
    },

    number(slots, numbered, first) {
      const ids = new Map(numbered);
      const order: number[] = [];
      let id = first;
      for (const slot of slots) {
        if (ids.has(slot)) continue;
        ids.set(slot, id++);
        order.push(slot);
      }
      const objects = order.map((slot) => {
        const draft = drafts.get(slot) as Draft;
        const at = ids.get(slot) as number;
        const dict = draft.dict.replace(/\0(\d+)\0/g, (_, n) => {
          const found = ids.get(Number(n));
          return found === undefined ? 'null' : `${found} 0 R`;
        });
        return { id: at, body: { ...draft, dict } };
      });
      return { ids, objects };
    },
  };
}
