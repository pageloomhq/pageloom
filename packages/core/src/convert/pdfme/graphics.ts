// Images, signatures, shapes, barcodes, check boxes, radio buttons and unknown field types.
import * as build from '../../builder';
import { LIMITS } from '../../model/limits';
import type { ImageSource, JsonValue, Stroke } from '../../model/types';
import {
  type Context,
  type Converted,
  content,
  isEmbedded,
  isFixed,
  readColor,
  warnExpression,
} from './context';
import { mm, num, type PdfmeField, str } from './input';

/** An image kept in the template: an HTTPS URL, or embedded content turned into an asset. */
function fixedSource(context: Context, value: string): ImageSource | undefined {
  if (value.startsWith('https://')) return { kind: 'url', url: value };
  const assetId = context.asset(value);
  return assetId ? { kind: 'asset', assetId } : undefined;
}

const POSITION = new Map([
  ['left', 'start'],
  ['top', 'start'],
  ['center', 'center'],
  ['right', 'end'],
  ['bottom', 'end'],
] as const) as Map<string, 'start' | 'center' | 'end'>;

function imageOptions(field: PdfmeField) {
  const { schema, name } = field;
  const [x = '', y = ''] = str(schema.objectPosition).split(' ');
  const opacity = num(schema.opacity, 1);
  const align = {
    x: POSITION.get(x) ?? 'center',
    y: POSITION.get(y) ?? 'center',
  };
  return {
    fit: schema.objectFit === 'cover' ? ('cover' as const) : ('contain' as const),
    align,
    ...(name && { alt: name }),
    ...(opacity >= 0 && opacity < 1 && { opacity }),
  };
}

/** Images and SVG graphics. `undefined` if a fixed image has no usable content. */
export function convertImage(
  context: Context,
  field: PdfmeField,
  repeated: boolean,
): Converted | undefined {
  const { path } = field;
  if (field.type === 'svg') context.warn('convert.pdfme_svg', path);
  const value = content(field);
  if (isFixed(field, repeated)) {
    const source = fixedSource(context, value);
    if (!source) {
      context.warn('convert.pdfme_content', `${path}.content`);
      return undefined;
    }
    return { block: build.image(source, imageOptions(field)) };
  }
  const name = context.dataName(field.name, path);
  addImageSample(context, name, value, path);
  return { block: build.image({ kind: 'binding', path: name }, imageOptions(field)) };
}

/** Sample data names embedded images by asset ID, never inline. */
function addImageSample(context: Context, name: string, value: string, path: string): void {
  if (value === '') return;
  const source = fixedSource(context, value);
  if (!source) context.warn('convert.pdfme_content', `${path}.content`);
  else if (source.kind === 'asset') context.addSample(name, `asset:${source.assetId}`, path);
  else if (source.kind === 'url') context.addSample(name, source.url, path);
}

export function convertSignature(context: Context, field: PdfmeField, repeated: boolean) {
  // A fixed signature that is already drawn is just a picture.
  if (isFixed(field, repeated) && content(field) !== '') {
    return convertImage(context, field, repeated);
  }
  const name = context.dataName(field.name, field.path);
  addImageSample(context, name, content(field), field.path);
  return { block: build.block({ t: 'signature', field: name }) };
}

const solid = (color: string) => ({ kind: 'solid', color }) as const;

/** A pdfme line is a filled bar as tall as its box. */
export function convertLine(context: Context, field: PdfmeField): Converted {
  const color = readColor(context, field.schema.color, `${field.path}.color`);
  return {
    block: build.block({ t: 'shape', kind: 'rect', ...(color && { fill: solid(color) }) }),
  };
}

export function convertShape(context: Context, field: PdfmeField): Converted {
  const { schema, path } = field;
  const kind = field.type === 'ellipse' ? 'ellipse' : 'rect';
  if (num(schema.radius) > 0) context.warn('convert.pdfme_radius', path);
  const fill = readColor(context, schema.color, `${path}.color`);
  const color = readColor(context, schema.borderColor, `${path}.borderColor`);
  const width = mm(Math.max(0, num(schema.borderWidth)));
  const stroke: Stroke | undefined =
    color && width > 0 ? { width, paint: solid(color) } : undefined;
  return {
    block: build.block({
      t: 'shape',
      kind,
      ...(fill && { fill: solid(fill) }),
      ...(stroke && { stroke }),
    }),
    // v2 strokes are centred on the outline; pdfme draws the border inside the box.
    inset: stroke ? width / 2 : 0,
  };
}

export function convertBarcode(context: Context, field: PdfmeField, repeated: boolean): Converted {
  const { schema, path } = field;
  const colors = [
    [schema.barColor, '#000000'],
    [schema.backgroundColor, '#ffffff'],
  ];
  if (colors.some(([value, usual]) => str(value) && str(value).toLowerCase() !== usual)) {
    context.warn('convert.pdfme_barcode_style', path);
  }
  const t = field.type === 'qrcode' ? 'qr' : 'barcode';
  let value: string | { binding: string } = content(field);
  if (isFixed(field, repeated)) {
    warnExpression(context, field, content(field));
  } else {
    const name = context.dataName(field.name, path);
    context.addSample(name, content(field), path);
    value = { binding: name };
  }
  return { block: build.block({ t, value, ...(t === 'barcode' && { symbology: field.type }) }) };
}

export function convertChoice(context: Context, field: PdfmeField, repeated: boolean): Converted {
  const { schema, path } = field;
  const radio = field.type === 'radioGroup';
  // Radio buttons of one group share one value: the name of the chosen button.
  const group = radio ? str(schema.group) || field.name : field.name;
  const name = context.dataName(group, path);
  const checked = content(field) === 'true';
  if (isFixed(field, repeated)) context.warn('convert.pdfme_fixed_choice', path);
  else if (!radio) context.addSample(name, checked, path);
  else if (checked) context.addSample(name, field.name, path);
  // A radio button stands for its own name: buttons of one group with the same field (adr/0231).
  const block = build.block({
    t: 'formField',
    kind: radio ? 'radio' : 'checkbox',
    field: name,
    ...(radio && { options: [field.name] }),
  });
  block.meta = { pdfme: { value: field.name, checked } };
  return { block };
}

const MAX_PROP_LENGTH = 1000;

/** A type without a v2 equivalent becomes a placeholder block that keeps its settings. */
export function convertUnknown(context: Context, field: PdfmeField): Converted {
  context.warn('convert.pdfme_unknown_type', field.path);
  const type = [...field.type.toLowerCase()]
    .map((char) => ('abcdefghijklmnopqrstuvwxyz0123456789-'.includes(char) ? char : '-'))
    .join('')
    .slice(0, 64);
  const props: Record<string, JsonValue> = {};
  // Only short plain values: a long string of an unknown field may be a file.
  for (const [key, value] of Object.entries(field.schema)) {
    // The position is in the frame, and an empty setting is nothing to lose.
    if (key === 'position' || value === null) continue;
    const kept =
      typeof value === 'boolean' ||
      Number.isFinite(value) ||
      (typeof value === 'string' && value.length <= MAX_PROP_LENGTH);
    if (kept && key.length <= LIMITS.keyLength && !isEmbedded(key)) props[key] = value as JsonValue;
    else context.warn('convert.pdfme_content', `${field.path}.${key.slice(0, 40)}`);
  }
  return { block: build.block({ t: `x-pdfme/${type || 'unknown'}`, props }) };
}
