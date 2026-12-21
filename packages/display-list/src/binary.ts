// The compact binary form of a display list, for moving pages between a worker and the main thread.
// Equal lists give equal bytes. Changing the form means a new version number.
import {
  type Codec,
  check,
  list,
  number,
  oneOf,
  optional,
  Reader,
  type Shape,
  string,
  struct,
  tuple,
  union,
  variant,
  Writer,
} from './codec';
import { DisplayListError } from './error';
import {
  type Color,
  type ColorStop,
  type DisplayCommand,
  type DisplayList,
  FORM_FIELD_KINDS,
  type FormFieldSpec,
  type GlyphRun,
  LAYERS,
  type LinkTarget,
  MAX_BLEED,
  type Matrix,
  type Paint,
  type PathData,
  type PathSegment,
  type Point,
  type PrintMarks,
  type Rect,
  type Size,
  STRUCTURE_ROLES,
  type Stroke,
} from './types';

export const FORMAT_VERSION = 9;
// "PLDL"
const MAGIC = [0x50, 0x4c, 0x44, 0x4c];

const coordinate = number();
const length = number(0);
const fraction = number(0, 1);

const point = struct<Point>({ x: coordinate, y: coordinate });
const size = struct<Size>({ width: length, height: length });
const rect = struct<Rect>({ x: coordinate, y: coordinate, width: length, height: length });
// RGB or CMYK: the count of parts first (adr/0130).
const rgb = tuple<[number, number, number]>(fraction, fraction, fraction);
const cmyk = tuple<[number, number, number, number]>(fraction, fraction, fraction, fraction);
const color: Codec<Color> = {
  min: 1 + rgb.min,
  write(out, value) {
    check(Array.isArray(value) && (value.length === 3 || value.length === 4), 'not a colour');
    out.u8(value.length);
    (value.length === 3 ? rgb : cmyk).write(out, value as never);
  },
  read(from) {
    const parts = from.u8();
    check(parts === 3 || parts === 4, 'not a colour');
    return parts === 3 ? rgb.read(from) : cmyk.read(from);
  },
};
const stop = struct<ColorStop>({ at: fraction, color, opacity: optional(fraction) });

type PaintKind = Paint['kind'];
type PaintShape<K extends PaintKind> = Shape<Omit<Extract<Paint, { kind: K }>, 'kind'>>;
const kind = <K extends PaintKind>(
  name: K,
  shape: NoInfer<PaintShape<K>>,
): [PaintKind, Codec<Paint>] => [name, variant<Paint>('kind', name, shape)];

const paint = union<Paint, PaintKind>(
  (value) => value.kind,
  [
    kind('solid', { color, opacity: optional(fraction) }),
    kind('linear', { from: point, to: point, stops: list(stop) }),
    kind('radial', { center: point, radius: length, stops: list(stop) }),
  ],
);

const segmentOf = (verb: PathSegment[0], points: number): [PathSegment[0], Codec<PathSegment>] => [
  verb,
  {
    min: points * 8,
    write(out, segment) {
      check(segment.length === points + 1, `wrong number of values for ${verb}`);
      for (const value of segment.slice(1) as number[]) coordinate.write(out, value);
    },
    read: (from) =>
      [verb, ...Array.from({ length: points }, () => coordinate.read(from))] as PathSegment,
  },
];
const segment = union<PathSegment, PathSegment[0]>(
  (value) => value[0],
  [segmentOf('M', 2), segmentOf('L', 2), segmentOf('C', 6), segmentOf('Z', 0)],
);
const path = struct<PathData>({
  segments: list(segment),
  rule: optional(oneOf(['nonzero', 'evenodd'])),
});

const stroke = struct<Stroke>({
  paint,
  width: length,
  dash: optional(list(length)),
  cap: optional(oneOf(['butt', 'round', 'square'])),
  join: optional(oneOf(['miter', 'round', 'bevel'])),
});

type RunFields = Omit<GlyphRun, 'glyphs' | 'x' | 'y' | 'clusters'>;
const runFields = struct<RunFields>({
  fontId: string,
  size: number(Number.MIN_VALUE),
  color: paint,
  text: string,
  direction: oneOf(['ltr', 'rtl']),
  script: string,
  lang: optional(string),
});

// A glyph's ID, position and cluster.
const GLYPH_BYTES = 2 + 4 + 4 + 4;

function checkClusters(clusters: Uint32Array, text: string): void {
  let first = clusters.length === 0;
  for (const cluster of clusters) {
    check(cluster < text.length, `cluster ${cluster} is outside the text`);
    // The second half of a surrogate pair, which would split a character.
    const code = text.charCodeAt(cluster);
    check(code < 0xdc00 || code > 0xdfff, `cluster ${cluster} is inside a character`);
    first ||= cluster === 0;
  }
  check(first, 'no cluster starts at the beginning of the text');
}

/** The arrays are stored one after another, with one count for all four. */
const glyphRun: Codec<GlyphRun> = {
  min: runFields.min + 4,
  write(out, run) {
    check(typeof run === 'object' && run !== null, 'a glyph run must be an object');
    const { glyphs, x, y, clusters } = run;
    check(
      glyphs instanceof Uint16Array &&
        x instanceof Float32Array &&
        y instanceof Float32Array &&
        clusters instanceof Uint32Array,
      'a glyph run needs typed arrays',
    );
    const count = glyphs.length;
    check(
      x.length === count && y.length === count && clusters.length === count,
      'the arrays of a glyph run differ in length',
    );
    runFields.write(out, run);
    out.u32(count);
    for (const id of glyphs) out.u16(id);
    for (const values of [x, y]) {
      for (const value of values) {
        check(Number.isFinite(value), `number out of range: ${value}`);
        out.f32(value);
      }
    }
    checkClusters(clusters, run.text);
    for (const cluster of clusters) out.u32(cluster);
  },
  read(from) {
    const fields = runFields.read(from);
    const count = from.count(GLYPH_BYTES);
    const position = () => {
      const value = from.f32();
      check(Number.isFinite(value), `number out of range: ${value}`);
      return value;
    };
    const glyphs = new Uint16Array(count).map(() => from.u16());
    const x = new Float32Array(count).map(position);
    const y = new Float32Array(count).map(position);
    const clusters = new Uint32Array(count).map(() => from.u32());
    checkClusters(clusters, fields.text);
    return { ...fields, glyphs, x, y, clusters };
  },
};

const softMask = union<PathData | 'luminosity', 'path' | 'luminosity'>(
  (value) => (value === 'luminosity' ? 'luminosity' : 'path'),
  [
    ['path', path as Codec<PathData | 'luminosity'>],
    ['luminosity', { min: 0, write: () => {}, read: () => 'luminosity' }],
  ],
);

const url = struct<{ url: string }>({ url: string });
const blockId = struct<{ blockId: string }>({ blockId: string });
const target = union<LinkTarget, 'url' | 'blockId'>(
  (value) => {
    check(typeof value === 'object', 'a link target must be an object');
    check('url' in value !== 'blockId' in value, 'a link needs a URL or a block ID');
    return 'url' in value ? 'url' : 'blockId';
  },
  [
    ['url', url as Codec<LinkTarget>],
    ['blockId', blockId as Codec<LinkTarget>],
  ],
);

const flag: Codec<boolean> = {
  min: 1,
  write(out, value) {
    check(typeof value === 'boolean', 'not a true or false');
    out.u8(value ? 1 : 0);
  },
  read(from) {
    const value = from.u8();
    check(value <= 1, 'not a true or false');
    return value === 1;
  },
};

// Version 7: form fields (adr/0176).
const formField = struct<FormFieldSpec>({
  name: string,
  kind: oneOf(FORM_FIELD_KINDS),
  value: optional(string),
  checked: optional(flag),
  options: optional(list(string)),
  label: optional(string),
  required: optional(flag),
  readOnly: optional(flag),
  maxLength: optional(number(1)),
  fontSize: optional(number(0)),
  lines: optional(list(glyphRun)),
  // Version 9: the choice a radio button stands for (adr/0231).
  option: optional(number(0)),
});

type Op = DisplayCommand['op'];
type CommandShape<K extends Op> = Shape<Omit<Extract<DisplayCommand, { op: K }>, 'op'>>;
const command = <K extends Op>(
  op: K,
  shape: NoInfer<CommandShape<K>>,
): [Op, Codec<DisplayCommand>] => [op, variant<DisplayCommand>('op', op, shape)];

const matrix = tuple<Matrix>(
  coordinate,
  coordinate,
  coordinate,
  coordinate,
  coordinate,
  coordinate,
);

// The order gives each command its number. Any change to commands or fields changes the format.
const displayCommand = union<DisplayCommand, Op>(
  (value) => value.op,
  [
    command('save', {}),
    command('restore', {}),
    command('transform', { m: matrix }),
    command('clip', { path }),
    command('opacity', { value: fraction }),
    command('beginGroup', { softMask: optional(softMask) }),
    command('endGroup', {}),
    command('text', { run: glyphRun }),
    command('path', { path, fill: optional(paint), stroke: optional(stroke) }),
    command('image', {
      assetId: string,
      x: coordinate,
      y: coordinate,
      width: length,
      height: length,
      mask: optional(string),
    }),
    command('pdfPage', { id: string, x: coordinate, y: coordinate, width: length, height: length }),
    // Version 9: the link's visible text (adr/0233).
    command('link', { rect, target, text: optional(string) }),
    command('beginTag', {
      role: oneOf(STRUCTURE_ROLES),
      alt: optional(string),
      lang: optional(string),
      scope: optional(oneOf(['Column', 'Row'] as const)),
      // Version 6: the columns and rows a table cell spans (adr/0174).
      colSpan: optional(number(1)),
      rowSpan: optional(number(1)),
    }),
    command('endTag', {}),
    command('anchor', { blockId: string, x: coordinate, y: coordinate }),
    command('field', { rect, field: formField }),
    command('beginLayer', { layer: oneOf(LAYERS) }),
    command('endLayer', {}),
  ],
);

const displayList = struct<DisplayList>({
  pageSize: size,
  print: optional(
    struct<PrintMarks>({ bleed: number(0, MAX_BLEED), marks: oneOf(['none', 'crop'] as const) }),
  ),
  commands: list(displayCommand),
  resources: struct<DisplayList['resources']>({
    fonts: list(string),
    images: list(string),
    pdfPages: optional(list(string)),
  }),
});

/**
 * Throws `DisplayListError` for values outside their range. It does not check that saves, groups
 * and tags are balanced, or that `resources` names everything the commands use.
 */
export function encodeDisplayList(value: DisplayList): Uint8Array {
  const out = new Writer();
  for (const byte of MAGIC) out.u8(byte);
  out.u8(FORMAT_VERSION);
  displayList.write(out, value);
  return out.result();
}

/** Accepts any bytes: anything that is not a whole, valid list throws `DisplayListError`. */
export function decodeDisplayList(bytes: Uint8Array): DisplayList {
  const from = new Reader(bytes);
  check(
    MAGIC.every((byte) => from.u8() === byte),
    'not a display list',
  );
  const version = from.u8();
  if (version !== FORMAT_VERSION) {
    throw new DisplayListError(`unsupported format version: ${version}`);
  }
  const value = displayList.read(from);
  check(from.remaining === 0, 'extra data after the display list');
  return value;
}
