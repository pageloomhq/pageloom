// pdfme templates to model v2 (docs/design/model.md; adr/0008-pdfme-conversion.md). Each pdfme page
// becomes a section whose body is one page-sized canvas, with zero margins, so positions carry over.

import * as build from '../../builder';
import { BuilderError } from '../../builder/document';
import { type PageloomError, templateError } from '../../errors/catalog';
import { LIMITS } from '../../model/limits';
import type { CanvasItem, PageSetup, TemplateDocument } from '../../model/types';
import { Context, type Converted, type PdfmeAsset } from './context';
import {
  convertBarcode,
  convertChoice,
  convertImage,
  convertLine,
  convertShape,
  convertSignature,
  convertUnknown,
} from './graphics';
import { mm, num, obj, type PdfmeField, readTemplate } from './input';
import { convertList, convertTable } from './table';
import { convertDate, convertSelect, convertText, convertVariableText } from './text';

export type PdfmeOptions = {
  /** Needed for a template on an existing PDF, which this converter does not read. */
  basePdf?: {
    /** Asset ID of the PDF, stored by the caller. */
    assetId: string;
    /** Size of each of its pages, in points. */
    pages: readonly { width: number; height: number }[];
  };
};

export type PdfmeResult =
  | {
      ok: true;
      template: TemplateDocument;
      /** Embedded files for the caller to store under their IDs. */
      assets: PdfmeAsset[];
      /** What was lost or approximated; paths point into the pdfme template. */
      warnings: PageloomError[];
    }
  | { ok: false; errors: PageloomError[] };

/** Characters of repeated fields over all pages, as compact JSON. */
const MAX_REPEATED_SIZE = 5_000_000;

type Converter = (context: Context, field: PdfmeField, repeated: boolean) => Converted | undefined;

const CONVERTERS = new Map<string, Converter>([
  ['text', convertText],
  ['multiVariableText', convertVariableText],
  ['select', convertSelect],
  ['date', (context, field, repeated) => convertDate(context, field, repeated, 'date')],
  ['time', (context, field, repeated) => convertDate(context, field, repeated, 'time')],
  ['dateTime', (context, field, repeated) => convertDate(context, field, repeated, 'dateTime')],
  ['image', convertImage],
  ['svg', convertImage],
  ['signature', convertSignature],
  ['line', convertLine],
  ['rectangle', convertShape],
  ['ellipse', convertShape],
  ['checkbox', convertChoice],
  ['radioGroup', convertChoice],
  ['table', convertTable],
  ['list', convertList],
  ...[
    'qrcode',
    'japanpost',
    'ean13',
    'ean8',
    'code39',
    'code128',
    'nw7',
    'itf14',
    'upca',
    'upce',
    'gs1datamatrix',
    'pdf417',
  ].map((type): [string, Converter] => [type, convertBarcode]),
]);

type Placed = { item: CanvasItem; grows: boolean };

function convertField(context: Context, field: PdfmeField, repeated: boolean): Placed | undefined {
  // pdfme does not draw an unnamed field of a page.
  if (!repeated && field.name === '') {
    context.warn('convert.pdfme_unnamed', field.path);
    return undefined;
  }
  const converter = CONVERTERS.get(field.type) ?? convertUnknown;
  const converted = converter(context, field, repeated);
  if (!converted) return undefined;

  const { schema, path } = field;
  const { block, grows = false, inset = 0 } = converted;
  const position = obj(schema.position);
  const width = num(schema.width);
  const height = num(schema.height);
  if (width < 0 || height < 0) context.warn('convert.pdfme_size', path);
  const opacity = num(schema.opacity, 1);
  if (opacity < 1 && block.t !== 'image') context.warn('convert.pdfme_opacity', path);
  const rotation = num(schema.rotate);

  if (field.name) block.name = field.name;
  if (schema.required === true) {
    block.meta = { ...block.meta, pdfme: { ...obj(block.meta?.pdfme), required: true } };
  }
  const frame = {
    x: mm(num(position.x)) + inset,
    y: mm(num(position.y)) + inset,
    w: Math.max(0, mm(Math.max(0, width)) - 2 * inset),
    h: Math.max(0, mm(Math.max(0, height)) - 2 * inset),
    // Both measure degrees clockwise about the centre of the box.
    ...(rotation !== 0 && { rotation }),
  };
  return { item: { frame, block: context.scrub(block, path) }, grows };
}

function convertFields(context: Context, fields: PdfmeField[], repeated: boolean): Placed[] {
  return fields.flatMap((field) => convertField(context, field, repeated) ?? []);
}

/** Items below content that can grow move down with it, as in pdfme's dynamic layout. */
function pushDown(placed: Placed[]): CanvasItem[] {
  const ends = placed.filter((p) => p.grows).map((p) => p.item.frame.y + p.item.frame.h);
  const first = ends.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
  // Frames are rounded to 0.01 pt later, so touching boxes count as below.
  return placed.map(({ item }) =>
    item.frame.y >= first - 0.01 ? { ...item, pushDown: true } : item,
  );
}

const fail = (code: Parameters<typeof templateError>[0], path: string): PdfmeResult => ({
  ok: false,
  errors: [templateError(code, path)],
});

/** Converts a pdfme template (parsed JSON). Never throws on bad input. */
export function convertPdfme(input: unknown, options: PdfmeOptions = {}): PdfmeResult {
  const read = readTemplate(input);
  if (!read.ok) {
    const code = read.reason === 'tooLarge' ? 'convert.pdfme_too_large' : 'convert.pdfme_invalid';
    return fail(code, read.path);
  }
  const { base, pages } = read.template;
  const context = new Context();

  let setups: PageSetup[];
  if (base.kind === 'blank') {
    if (base.padding) context.warn('convert.pdfme_padding', 'basePdf.padding');
    const size = { width: mm(base.width), height: mm(base.height) };
    setups = pages.map(() => ({ size, margins: { top: 0, right: 0, bottom: 0, left: 0 } }));
  } else {
    const pdf = options.basePdf;
    // pdfme outputs one page per page of the PDF, so there cannot be more pages of fields.
    if (!pdf || pdf.pages.length < pages.length) return fail('convert.pdfme_base_pdf', 'basePdf');
    setups = pdf.pages.map(({ width, height }, i) => ({
      size: { width, height },
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      background: { pdf: { assetId: pdf.assetId, page: i + 1 } },
    }));
  }
  if (setups.length === 0) return fail('convert.pdfme_invalid', 'schemas');

  const statics = base.kind === 'blank' ? base.statics : [];
  // Repeated fields are copied to every page.
  if (statics.length * setups.length > LIMITS.blocks) {
    return fail('convert.pdfme_too_large', 'basePdf.staticSchema');
  }
  for (const field of [...statics, ...pages.flat()]) context.define(field);

  // Repeated fields are converted once. pdfme draws them first, under each page's own.
  const underlay = convertFields(context, statics, true).map((p) => p.item);
  const repeatedSize = underlay.length > 0 ? JSON.stringify(underlay).length : 0;
  if (repeatedSize * setups.length > MAX_REPEATED_SIZE) {
    return fail('convert.pdfme_too_large', 'basePdf.staticSchema');
  }

  const sections = setups.map((page, i) => {
    const fields = convertFields(context, pages[i] ?? [], false);
    const children = base.kind === 'blank' ? pushDown(fields) : fields.map((p) => p.item);
    return build.section([build.block({ t: 'canvas', height: 'page', children })], {
      page,
      ...(underlay.length > 0 && { underlay }),
    });
  });

  if (context.tooManyRuns) return fail('convert.pdfme_too_large', 'schemas');

  // A field can raise the same warning more than once.
  const warnings = new Map(
    context.warnings.map((warning) => [`${warning.code} ${warning.path}`, warning]),
  );
  try {
    const template = build.template(sections, {
      styles: context.styles,
      fonts: context.fonts,
      sampleData: context.sampleData,
    });
    return { ok: true, template, assets: context.assets, warnings: [...warnings.values()] };
  } catch (error) {
    if (error instanceof BuilderError) return { ok: false, errors: error.errors };
    throw error;
  }
}
