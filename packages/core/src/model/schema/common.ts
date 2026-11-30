import { Type } from '@sinclair/typebox';
import type {
  Block,
  Border,
  Box,
  Effect,
  Format,
  FormatOptions,
  GradientStop,
  ImageAdjust,
  ImageSource,
  JsonObject,
  Paint,
  PdfPageRef,
  Stroke,
  Value,
  Width,
} from '../types';
import {
  boolean,
  count,
  integer,
  length,
  list,
  literal,
  nonEmpty,
  number,
  object,
  oneOfStrings,
  patterned,
  positive,
  ratio,
  ref,
  string,
  union,
} from './helpers';
import { PATTERNS } from './patterns';

/** Free JSON; limits are enforced by the pre-check in `validate.ts`. */
export const jsonObject = Type.Unsafe<JsonObject>({ type: 'object' });
export const id = patterned(PATTERNS.id);
export const color = patterned(PATTERNS.color);
export const align = oneOfStrings('start', 'center', 'end', 'stretch');
export const edgeAlign = oneOfStrings('start', 'center', 'end');
export const verticalAlign = oneOfStrings('top', 'middle', 'bottom');

export const blockRef = ref<Block>('Block');
export const blocks = list(blockRef);
export const paintRef = ref<Paint>('Paint');
export const strokeRef = ref<Stroke>('Stroke');

export const box = object<Box>()({ top: length, right: length, bottom: length, left: length }, {});
export const partialBox = object<Partial<Box>>()(
  {},
  { top: length, right: length, bottom: length, left: length },
);

export const width = union(
  length,
  patterned<`${number}%`>(PATTERNS.percent),
  oneOfStrings('auto', 'fill'),
) satisfies { static: Width };

const stops = list(object<GradientStop>()({ at: ratio, color }, {}));

export const paint = union(
  object<Extract<Paint, { kind: 'solid' }>>()({ kind: literal('solid'), color }, {}),
  object<Extract<Paint, { kind: 'linear' }>>()(
    { kind: literal('linear'), angle: number, stops },
    {},
  ),
  object<Extract<Paint, { kind: 'radial' }>>()(
    {
      kind: literal('radial'),
      center: Type.Unsafe<[number, number]>({
        type: 'array',
        items: number,
        minItems: 2,
        maxItems: 2,
      }),
      radius: length,
      stops,
    },
    {},
  ),
  object<Extract<Paint, { kind: 'pattern' }>>()(
    {
      kind: literal('pattern'),
      tile: object<{ w: number; h: number }>()({ w: positive, h: positive }, {}),
      content: union(blocks, object<{ assetId: string }>()({ assetId: nonEmpty }, {})),
    },
    {},
  ),
);

export const stroke = object<Stroke>()(
  { width: length, paint: paintRef },
  {
    dash: list(length),
    cap: oneOfStrings('butt', 'round', 'square'),
    join: oneOfStrings('miter', 'round', 'bevel'),
  },
);

export const border = object<Border>()(
  {},
  { top: strokeRef, right: strokeRef, bottom: strokeRef, left: strokeRef },
);

export const effect = union(
  object<Extract<Effect, { kind: 'shadow' }>>()(
    {
      kind: literal('shadow'),
      dx: number,
      dy: number,
      blur: length,
      paint: paintRef,
      opacity: ratio,
    },
    {},
  ),
  object<Extract<Effect, { kind: 'glow' }>>()(
    { kind: literal('glow'), radius: length, paint: paintRef, opacity: ratio },
    {},
  ),
  object<Extract<Effect, { kind: 'blur' }>>()({ kind: literal('blur'), radius: length }, {}),
);

export const imageSource = union(
  object<Extract<ImageSource, { kind: 'asset' }>>()(
    { kind: literal('asset'), assetId: nonEmpty },
    {},
  ),
  object<Extract<ImageSource, { kind: 'url' }>>()(
    { kind: literal('url'), url: patterned(PATTERNS.httpsUrl) },
    {},
  ),
  object<Extract<ImageSource, { kind: 'binding' }>>()(
    { kind: literal('binding'), path: nonEmpty },
    {},
  ),
);

export const imageAdjust = object<ImageAdjust>()(
  {},
  { brightness: number, contrast: number, saturation: number, greyscale: boolean, preset: string },
);

export const pdfPageRef = object<PdfPageRef>()({ assetId: nonEmpty, page: count }, {});

export const value = union(
  string,
  object<{ binding: string }>()({ binding: nonEmpty }, {}),
) satisfies { static: Value };

const formatName = oneOfStrings(
  'text',
  'number',
  'integer',
  'currency',
  'percent',
  'date',
  'time',
  'dateTime',
  'amountInWords',
  'join',
);

export const format = union(
  formatName,
  object<FormatOptions>()(
    { type: formatName },
    {
      decimals: integer(0, 10),
      currency: patterned(PATTERNS.currency),
      locale: nonEmpty,
      dateStyle: oneOfStrings('short', 'medium', 'long', 'full'),
      separator: string,
    },
  ),
) satisfies { static: Format };
