import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { decodeDisplayList, encodeDisplayList } from './binary';
import { DisplayListError } from './error';
import {
  type DisplayCommand,
  type DisplayList,
  FORM_FIELD_KINDS,
  type GlyphRun,
  type Paint,
  type PathData,
  STRUCTURE_ROLES,
} from './types';

const coordinate = fc.double({ noNaN: true, noDefaultInfinity: true });
const length = fc.double({ min: 0, noNaN: true, noDefaultInfinity: true });
const fraction = fc.double({ min: 0, max: 1, noNaN: true });
const text = fc.string({ unit: 'grapheme', maxLength: 12 });
const point = fc.record({ x: coordinate, y: coordinate });
const color = fc.tuple(fraction, fraction, fraction);
const stops = fc.array(
  fc.record({ at: fraction, color, opacity: fraction }, { requiredKeys: ['at', 'color'] }),
  { maxLength: 3 },
);
const paint: fc.Arbitrary<Paint> = fc.oneof(
  fc.record(
    { kind: fc.constant('solid' as const), color, opacity: fraction },
    { requiredKeys: ['kind', 'color'] },
  ),
  fc.record({ kind: fc.constant('linear' as const), from: point, to: point, stops }),
  fc.record({ kind: fc.constant('radial' as const), center: point, radius: length, stops }),
);
const path: fc.Arbitrary<PathData> = fc.record(
  {
    segments: fc.array(
      fc.oneof(
        fc.tuple(fc.constantFrom('M' as const, 'L' as const), coordinate, coordinate),
        fc.tuple(
          fc.constant('C' as const),
          coordinate,
          coordinate,
          coordinate,
          coordinate,
          coordinate,
          coordinate,
        ),
        fc.tuple(fc.constant('Z' as const)),
      ),
      { maxLength: 4 },
    ),
    rule: fc.constantFrom('nonzero' as const, 'evenodd' as const),
  },
  { requiredKeys: ['segments'] },
);
function characterStarts(value: string): number[] {
  let offset = 0;
  return [...value].map((char) => {
    offset += char.length;
    return offset - char.length;
  });
}
const position = fc.float({ noNaN: true, noDefaultInfinity: true });
const run: fc.Arbitrary<GlyphRun> = fc
  .tuple(
    fc.string({ unit: 'grapheme', minLength: 1, maxLength: 8 }),
    fc.array(fc.tuple(fc.nat(0xffff), position, position, fc.nat()), { maxLength: 6 }),
    fc.record(
      {
        fontId: text,
        size: fc.double({ min: Number.MIN_VALUE, noNaN: true, noDefaultInfinity: true }),
        color: paint,
        direction: fc.constantFrom('ltr' as const, 'rtl' as const),
        script: text,
        lang: text,
      },
      { requiredKeys: ['fontId', 'size', 'color', 'direction', 'script'] },
    ),
  )
  .map(([value, glyphs, rest]) => ({
    ...rest,
    text: value,
    glyphs: Uint16Array.from(glyphs, (g) => g[0]),
    x: Float32Array.from(glyphs, (g) => g[1]),
    y: Float32Array.from(glyphs, (g) => g[2]),
    // Offsets of whole characters, the first of them 0.
    clusters: Uint32Array.from(glyphs, (g, i) =>
      i === 0 ? 0 : (characterStarts(value)[g[3] % [...value].length] ?? 0),
    ),
  }));

const op = <T extends string>(name: T) => fc.constant({ op: name });
const command: fc.Arbitrary<DisplayCommand> = fc.oneof(
  op('save'),
  op('restore'),
  op('endGroup'),
  op('endTag'),
  fc.record({
    op: fc.constant('transform' as const),
    m: fc.tuple(coordinate, coordinate, coordinate, coordinate, coordinate, coordinate),
  }),
  fc.record({ op: fc.constant('clip' as const), path }),
  fc.record({ op: fc.constant('opacity' as const), value: fraction }),
  fc.record(
    {
      op: fc.constant('beginGroup' as const),
      softMask: fc.oneof(path, fc.constant('luminosity' as const)),
    },
    { requiredKeys: ['op'] },
  ),
  fc.record({ op: fc.constant('text' as const), run }),
  fc.record(
    {
      op: fc.constant('path' as const),
      path,
      fill: paint,
      stroke: fc.record(
        {
          paint,
          width: length,
          dash: fc.array(length, { maxLength: 3 }),
          cap: fc.constantFrom('butt' as const, 'round' as const, 'square' as const),
          join: fc.constantFrom('miter' as const, 'round' as const, 'bevel' as const),
        },
        { requiredKeys: ['paint', 'width'] },
      ),
    },
    { requiredKeys: ['op', 'path'] },
  ),
  fc.record(
    {
      op: fc.constant('image' as const),
      assetId: text,
      x: coordinate,
      y: coordinate,
      width: length,
      height: length,
      mask: text,
    },
    { requiredKeys: ['op', 'assetId', 'x', 'y', 'width', 'height'] },
  ),
  fc.record({
    op: fc.constant('link' as const),
    rect: fc.record({ x: coordinate, y: coordinate, width: length, height: length }),
    target: fc.oneof(fc.record({ url: text }), fc.record({ blockId: text })),
  }),
  fc.record(
    {
      op: fc.constant('beginTag' as const),
      role: fc.constantFrom(...STRUCTURE_ROLES),
      alt: text,
      lang: text,
    },
    { requiredKeys: ['op', 'role'] },
  ),
  fc.record({ op: fc.constant('anchor' as const), blockId: text, x: coordinate, y: coordinate }),
) as fc.Arbitrary<DisplayCommand>;

const list: fc.Arbitrary<DisplayList> = fc.record({
  pageSize: fc.record({ width: length, height: length }),
  commands: fc.array(command, { maxLength: 8 }),
  resources: fc.record({
    fonts: fc.array(text, { maxLength: 3 }),
    images: fc.array(text, { maxLength: 3 }),
  }),
});

const black: Paint = { kind: 'solid', color: [0, 0, 0] };
const sampleRun: GlyphRun = {
  fontId: 'f',
  size: 12,
  color: black,
  text: 'hi',
  glyphs: Uint16Array.of(1, 2),
  x: Float32Array.of(0, 6),
  y: Float32Array.of(10, 10),
  clusters: Uint32Array.of(0, 1),
  direction: 'ltr',
  script: 'Latn',
};
const page = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 100, height: 50 },
  commands,
  resources: { fonts: ['f'], images: [] },
});
const sample = page({ op: 'save' }, { op: 'text', run: sampleRun }, { op: 'restore' });
const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const at = { x: 1, y: 2 };
const stopsOf = [
  { at: 0, color: [0, 0, 0] as [number, number, number] },
  { at: 1, color: [0, 0.2, 1, 0.1] as [number, number, number, number], opacity: 0.5 },
];
const linear: Paint = { kind: 'linear', from: at, to: { x: 3, y: 4 }, stops: stopsOf };
const radial: Paint = { kind: 'radial', center: at, radius: 5, stops: stopsOf };
const shape: PathData = {
  segments: [['M', 0, 0], ['L', 1, 0], ['C', 1, 1, 2, 2, 3, 3], ['Z']],
  rule: 'evenodd',
};
const everything: DisplayList = {
  pageSize: { width: 595.28, height: 841.89 },
  print: { bleed: 8.5, marks: 'crop' },
  resources: { fonts: ['f'], images: ['i', 'm'], pdfPages: ['form#2'] },
  commands: [
    { op: 'save' },
    { op: 'transform', m: [1, 0, 0, 1, 5, 6] },
    { op: 'clip', path: shape },
    { op: 'opacity', value: 0.25 },
    { op: 'beginGroup', softMask: shape },
    { op: 'beginGroup', softMask: 'luminosity' },
    { op: 'endGroup' },
    { op: 'text', run: { ...sampleRun, direction: 'rtl', lang: 'ar', color: radial } },
    { op: 'path', path: shape, fill: linear },
    {
      op: 'path',
      path: { segments: [] },
      stroke: { paint: black, width: 1, dash: [2, 1], cap: 'square', join: 'bevel' },
    },
    { op: 'image', assetId: 'i', x: 1, y: 2, width: 3, height: 4, mask: 'm' },
    { op: 'pdfPage', id: 'form#2', x: 5, y: 6, width: 7, height: 8 },
    // Different values in every field, so that reordering fields changes the bytes.
    { op: 'link', rect: { x: 1, y: 2, width: 3, height: 4 }, target: { url: 'https://a.test' } },
    { op: 'link', rect: { x: 5, y: 6, width: 7, height: 8 }, target: { blockId: 'b' }, text: 'T' },
    {
      op: 'path',
      path: { segments: [] },
      fill: { kind: 'solid', color: [0.1, 0.2, 0.3], opacity: 0.4 },
    },
    { op: 'beginTag', role: 'Figure', alt: 'Logo', lang: 'en' },
    { op: 'beginTag', role: 'TH', scope: 'Column', colSpan: 3, rowSpan: 2 },
    { op: 'endTag' },
    { op: 'anchor', blockId: 'b', x: 3, y: 4 },
    {
      op: 'field',
      rect: { x: 1, y: 2, width: 30, height: 12 },
      field: {
        name: 'n',
        kind: 'choice',
        value: 'a',
        checked: true,
        options: ['a', 'b'],
        label: 'L',
        required: true,
        readOnly: false,
        maxLength: 5,
        fontSize: 9,
        option: 1,
      },
    },
    { op: 'beginLayer', layer: 'print' },
    { op: 'beginLayer', layer: 'screen' },
    { op: 'endLayer' },
    // Every value of every list is written out here, so that reordering one changes the bytes.
    ...(
      [
        'Document',
        'Sect',
        'Div',
        'H1',
        'H2',
        'H3',
        'H4',
        'H5',
        'H6',
        'P',
        'L',
        'LI',
        'Lbl',
        'LBody',
        'Table',
        'THead',
        'TBody',
        'TFoot',
        'TR',
        'TH',
        'TD',
        'Caption',
        'Figure',
        'Formula',
        'Link',
        'Span',
        'Artifact',
      ] as const
    ).map((role) => ({ op: 'beginTag' as const, role })),
    ...(['butt', 'round', 'square'] as const).map((cap) => ({
      op: 'path' as const,
      path: { segments: [], rule: 'nonzero' as const },
      stroke: { paint: black, width: 1, cap },
    })),
    ...(['miter', 'round', 'bevel'] as const).map((join) => ({
      op: 'path' as const,
      path: { segments: [], rule: 'evenodd' as const },
      stroke: { paint: black, width: 1, join },
    })),
    ...(['ltr', 'rtl'] as const).map((direction) => ({
      op: 'text' as const,
      run: { ...sampleRun, direction },
    })),
    ...FORM_FIELD_KINDS.map((kind) => ({
      op: 'field' as const,
      rect: { x: 0, y: 0, width: 1, height: 1 },
      field: { name: kind, kind },
    })),
    { op: 'restore' },
  ],
};

describe('binary form', () => {
  test('gives every valid list back', () => {
    fc.assert(
      fc.property(list, (value) => {
        const bytes = encodeDisplayList(value);
        const decoded = decodeDisplayList(bytes);
        expect(decoded).toStrictEqual(value);
        expect(encodeDisplayList(decoded)).toEqual(bytes);
      }),
      { numRuns: 500 },
    );
  });

  test('reads from the middle of a larger buffer', () => {
    const bytes = encodeDisplayList(sample);
    const larger = new Uint8Array(bytes.length + 7);
    larger.set(bytes, 3);
    expect(decodeDisplayList(larger.subarray(3, 3 + bytes.length))).toStrictEqual(sample);
  });

  test('keeps long lists, which outgrow the first buffer', () => {
    const many = page(
      ...Array.from({ length: 500 }, () => ({ op: 'text', run: sampleRun }) as const),
    );
    expect(decodeDisplayList(encodeDisplayList(many))).toStrictEqual(many);
  });

  test('keeps a byte order mark at the start of a text', () => {
    const value = page({ op: 'anchor', blockId: '\ufeffa', x: 0, y: 0 });
    expect(decodeDisplayList(encodeDisplayList(value))).toStrictEqual(value);
  });

  test('keeps a run without glyphs', () => {
    const empty = {
      ...sampleRun,
      text: '\u00ad',
      glyphs: new Uint16Array(),
      x: new Float32Array(),
      y: new Float32Array(),
      clusters: new Uint32Array(),
    };
    const value = page({ op: 'text', run: empty });
    expect(decodeDisplayList(encodeDisplayList(value))).toStrictEqual(value);
  });

  test('has a fixed header', () => {
    // "PLDL", version 9, then the page width and height as 64-bit floats.
    expect(hex(encodeDisplayList(page()).subarray(0, 21))).toBe(
      '504c444c0900000000000059400000000000004940',
    );
  });

  // Every command, paint and optional value. A new hash means the format changed: raise
  // FORMAT_VERSION, because stored or transferred pages no longer read the same.
  test('has a fixed form', () => {
    const bytes = encodeDisplayList(everything);
    expect(decodeDisplayList(bytes)).toStrictEqual(everything);
    expect(new Bun.CryptoHasher('sha256').update(bytes).digest('hex')).toBe(
      'c7cfe4f6af4b88e081014855242851fc085f1b83679f35cb0aad6f50f098f804',
    );
  });

  test('rejects every truncation', () => {
    const bytes = encodeDisplayList(sample);
    for (let size = 0; size < bytes.length; size++) {
      expect(() => decodeDisplayList(bytes.subarray(0, size))).toThrow(DisplayListError);
    }
  });

  test('rejects extra data, another magic number and another version', () => {
    const bytes = encodeDisplayList(sample);
    expect(() => decodeDisplayList(Uint8Array.of(...bytes, 0))).toThrow('extra data');
    expect(() => decodeDisplayList(bytes.map((b, i) => (i === 0 ? 0 : b)))).toThrow('not a');
    expect(() => decodeDisplayList(bytes.map((b, i) => (i === 4 ? 10 : b)))).toThrow('version: 10');
  });

  test.each([
    ['a small list', sample],
    ['every command', everything],
  ])('only ever throws its own error for changed or random bytes of %s', (_, value) => {
    const bytes = encodeDisplayList(value);
    const read = (data: Uint8Array) => {
      try {
        decodeDisplayList(data);
      } catch (error) {
        expect(error).toBeInstanceOf(DisplayListError);
      }
    };
    fc.assert(
      fc.property(fc.nat(bytes.length - 1), fc.nat(255), (at, value) => {
        read(bytes.map((byte, i) => (i === at ? value : byte)));
      }),
      { numRuns: 2000 },
    );
    fc.assert(
      fc.property(fc.nat(bytes.length), fc.uint8Array({ maxLength: 200 }), (cut, tail) => {
        read(Uint8Array.of(...bytes.subarray(0, cut), ...tail));
      }),
      { numRuns: 1000 },
    );
  });

  test('rejects a huge count without allocating for it', () => {
    const bytes = encodeDisplayList(page());
    // The command count follows the header, the two numbers of the page size and the print marks' flag.
    new DataView(bytes.buffer).setUint32(22, 0xffffffff, true);
    expect(() => decodeDisplayList(bytes)).toThrow('ends too soon');
  });

  test.each<[string, DisplayList]>([
    ['a number that is not finite', page({ op: 'opacity', value: Number.NaN })],
    ['opacity above one', page({ op: 'opacity', value: 2 })],
    ['a negative page size', { ...page(), pageSize: { width: -1, height: 1 } }],
    ['too much bleed', { ...page(), print: { bleed: 73, marks: 'none' } }],
    [
      'a colour out of range',
      page({
        op: 'path',
        path: { segments: [] },
        fill: { kind: 'solid', color: [2, 0, 0] },
      }),
    ],
    [
      'a colour of two parts',
      page({ op: 'path', path: { segments: [] }, fill: { kind: 'solid', color: [0, 0] as never } }),
    ],
    ['a short path segment', page({ op: 'clip', path: { segments: [['L', 1] as never] } })],
    ['a size of zero', page({ op: 'text', run: { ...sampleRun, size: 0 } })],
    ['unequal glyph arrays', page({ op: 'text', run: { ...sampleRun, x: Float32Array.of(1) } })],
    [
      'a cluster outside the text',
      page({
        op: 'text',
        run: { ...sampleRun, clusters: Uint32Array.of(0, 2) },
      }),
    ],
    [
      'an infinite position',
      page({
        op: 'text',
        run: { ...sampleRun, y: Float32Array.of(0, Number.POSITIVE_INFINITY) },
      }),
    ],
    ['half a surrogate pair', page({ op: 'anchor', blockId: 'a\ud800', x: 0, y: 0 })],
    [
      'a cluster inside a character',
      page({
        op: 'text',
        run: { ...sampleRun, text: '\u{1f600}', clusters: Uint32Array.of(0, 1) },
      }),
    ],
    [
      'text before the first cluster',
      page({ op: 'text', run: { ...sampleRun, clusters: Uint32Array.of(1, 1) } }),
    ],
    ['a missing command', page(undefined as never)],
    ['a text command without a run', page({ op: 'text' } as never)],
    ['a fill of null', page({ op: 'path', path: { segments: [] }, fill: null as never })],
    ['commands that are not a list', { ...page(), commands: 3 as never }],
    ['a matrix that is not a list', page({ op: 'transform', m: null as never })],
    [
      'a link target that is text',
      page({ op: 'link', rect: { x: 0, y: 0, width: 1, height: 1 }, target: 'a' as never }),
    ],
    ['an unknown command', page({ op: 'fill' } as never)],
    ['an unknown role', page({ op: 'beginTag', role: 'X' as never })],
    [
      'a link with two targets',
      page({
        op: 'link',
        rect: { x: 0, y: 0, width: 1, height: 1 },
        target: { url: 'a', blockId: 'b' },
      }),
    ],
  ])('refuses to write %s', (_, value) => {
    expect(() => encodeDisplayList(value)).toThrow(DisplayListError);
  });
});
