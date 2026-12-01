// Text fields: text, multi-variable text, select, date, time and dateTime.
import * as build from '../../builder';
import { LIMITS } from '../../model/limits';
import type { Block, Box, Format, JsonValue, Run, Style } from '../../model/types';
import {
  type Context,
  type Converted,
  content,
  isDataName,
  isEmbedded,
  isFixed,
  positive,
  readColor,
  scalarText,
  warnExpression,
} from './context';
import { isObject, mm, num, obj, own, type PdfmeField, parseJson, str } from './input';

// A map, so that a value such as `constructor` finds nothing.
const ALIGN = new Map([
  ['left', 'start'],
  ['center', 'center'],
  ['right', 'end'],
  ['justify', 'justify'],
] as const);

export const readAlign = (value: unknown) => (ALIGN as Map<unknown, Align>).get(value);

type Align = 'start' | 'center' | 'end' | 'justify';

/** Text settings shared by pdfme text fields, table cells and lists, as a v2 style. */
export function textStyle(context: Context, source: Record<string, unknown>, path: string): Style {
  const style: Style = {
    size: positive(source.fontSize, 13),
    color: readColor(context, source.fontColor, `${path}.fontColor`) ?? '#000000',
    lineHeight: positive(source.lineHeight, 1),
    align: readAlign(source.alignment) ?? 'start',
  };
  const spacing = num(source.characterSpacing);
  if (spacing !== 0) style.letterSpacing = spacing;
  if (source.underline === true) style.underline = true;
  if (source.strikethrough === true) style.strike = true;
  const font = str(source.fontName);
  if (font !== '' && !isEmbedded(font)) style.font = context.font(font, `${path}.fontName`);
  return style;
}

/** Text that is not taken apart. */
const isWhole = (value: string) => value.length > LIMITS.stringLength || isEmbedded(value);

const BUILT_INS = new Set(['currentPage', 'totalPages', 'date', 'dateTime']);

/** Plain text, with line breaks as break runs. */
export function textRuns(context: Context, value: string): Run[] {
  // Left whole: validation rejects long text without a run for every line, and file content is
  // recognised and removed only in one piece.
  if (isWhole(value)) return [build.text(value)];
  const text = value.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  let breaks = 0;
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) breaks += 1;
  if (!context.canAddRuns(breaks)) return [build.text(value)];
  const lines = text.split('\n');
  return lines.flatMap((line, i): Run[] => [
    ...(i > 0 ? [{ r: 'break' } as const] : []),
    ...(line ? [build.text(line)] : []),
  ]);
}

type Placeholder = { name: string; start: number; end: number };

/** The `{…}` expressions of a pdfme string, matching nested braces. */
function placeholders(value: string): Placeholder[] {
  const found: Placeholder[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (value[i] === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) found.push({ name: value.slice(start + 1, i), start, end: i + 1 });
    }
  }
  return found;
}

/** The run for one expression, or `undefined` if it is more than a name. */
function expressionRun(context: Context, expression: string, path: string): Run[] | undefined {
  const name = expression.trim();
  if (name === 'currentPage') return [build.pageNumber()];
  if (name === 'totalPages') return [build.pageCount()];
  if (name === 'date' || name === 'dateTime') return [{ r: 'now', format: name }];
  if (name === '') return undefined;
  // pdfme reads a read-only field's content, which is only copied when it is plain text.
  if (context.fixed.has(name)) {
    const fixed = context.fixed.get(name);
    return fixed !== undefined && context.canCopy(fixed) ? textRuns(context, fixed) : undefined;
  }
  if (context.fieldNames.has(name)) return [build.field(context.dataName(name, path))];
  const [first = '', ...rest] = name.split('.');
  if (![first, ...rest].every(isDataName)) return undefined;
  return [build.field([context.dataName(first, path), ...rest].join('.'))];
}

/** Runs for read-only text, which may hold expressions. */
export function expressionRuns(context: Context, value: string, path: string): Run[] {
  if (isWhole(value)) return textRuns(context, value);
  // Collected in parts: spreading a long list into `push` would overflow the call stack.
  const parts: Run[][] = [];
  let done = 0;
  for (const { name, start, end } of placeholders(value)) {
    // Each expression adds a run.
    if (!context.canAddRuns(1)) break;
    const converted = expressionRun(context, name, path);
    if (!converted) {
      context.warn('convert.pdfme_expression', path);
      continue;
    }
    parts.push(textRuns(context, value.slice(done, start)), converted);
    done = end;
  }
  parts.push(textRuns(context, value.slice(done)));
  return parts.flat();
}

function boxOf(value: unknown): Box {
  const sides = obj(value);
  const side = (name: string) => mm(Math.max(0, num(sides[name])));
  return { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') };
}

/** A paragraph with the field's text settings, in a stack if the box has its own decoration. */
function textBlock(context: Context, field: PdfmeField, runs: Run[]): Converted {
  const { schema, path } = field;
  if (['middle', 'bottom'].includes(str(schema.verticalAlignment))) {
    context.warn('convert.pdfme_vertical_align', path);
  }
  if (isObject(schema.dynamicFontSize)) context.warn('convert.pdfme_auto_size', path);
  const paragraph = build.paragraph(runs, {
    style: context.style(textStyle(context, schema, path)),
  });

  const background = readColor(context, schema.backgroundColor, `${path}.backgroundColor`);
  const padding = boxOf(schema.padding);
  const widths = boxOf(schema.borderWidth);
  const borderColor = readColor(context, schema.borderColor, `${path}.borderColor`);
  const border = Object.fromEntries(
    Object.entries(widths)
      .filter(([, width]) => borderColor && width > 0)
      .map(([side, width]) => [side, { width, paint: { kind: 'solid', color: borderColor } }]),
  );
  const padded = Object.values(padding).some((side) => side > 0);
  const bordered = Object.keys(border).length > 0;
  const grows = schema.overflow === 'expand';
  if (!background && !padded && !bordered) return { block: paragraph, grows };

  const block: Block = build.stack([paragraph], {
    ...(background && { background: { kind: 'solid', color: background } }),
    ...(padded && { padding }),
    ...(bordered && { border }),
  });
  return { block, grows };
}

export function convertText(context: Context, field: PdfmeField, repeated: boolean): Converted {
  const { schema, path } = field;
  if (schema.textFormat === 'inline-markdown') context.warn('convert.pdfme_markdown', path);
  if (isFixed(field, repeated)) {
    // Repeated fields that are not read-only show their content as it is.
    const runs =
      schema.readOnly === true
        ? expressionRuns(context, content(field), `${path}.content`)
        : textRuns(context, content(field));
    return textBlock(context, field, runs);
  }
  const name = context.dataName(field.name, path);
  context.addSample(name, content(field), path);
  return textBlock(context, field, [build.field(name)]);
}

/** Template text with `{variable}` places, filled from one object per field. */
export function convertVariableText(
  context: Context,
  field: PdfmeField,
  repeated: boolean,
): Converted {
  const { schema, path } = field;
  if (schema.textFormat === 'inline-markdown') context.warn('convert.pdfme_markdown', path);
  const text = str(schema.text);
  const fixed = isFixed(field, repeated);

  // Some tools store the finished text of a read-only field in `content`.
  if (fixed && schema.contentSnapshot === true) {
    return textBlock(context, field, textRuns(context, content(field)));
  }
  const parsed = parseJson(content(field));
  if (content(field) !== '' && !isObject(parsed)) {
    context.warn('convert.pdfme_content', `${path}.content`);
  }
  const values = new Map(
    Object.entries(obj(parsed)).map(([key, value]) => [key, scalarText(value)]),
  );
  if (isWhole(text)) return textBlock(context, field, textRuns(context, text));

  const parts: Run[][] = [];
  const sample = new Map<string, JsonValue>();
  const name = fixed ? '' : context.dataName(field.name, path);
  let done = 0;
  for (const place of placeholders(text)) {
    if (!context.canAddRuns(1)) break;
    let replacement: Run[] | undefined;
    if (fixed) {
      const value = values.get(place.name);
      if (value !== undefined) {
        replacement = context.canCopy(value) ? textRuns(context, value) : undefined;
      } else if (BUILT_INS.has(place.name)) {
        replacement = expressionRun(context, place.name, path);
      }
    } else if (isDataName(place.name) && place.name.length <= LIMITS.keyLength) {
      sample.set(place.name, values.get(place.name) ?? '');
      replacement = [build.field(`${name}.${place.name}`)];
    }
    if (!replacement) {
      context.warn('convert.pdfme_expression', `${path}.text`);
      continue;
    }
    parts.push(textRuns(context, text.slice(done, place.start)), replacement);
    done = place.end;
  }
  parts.push(textRuns(context, text.slice(done)));
  if (!fixed) context.addSample(name, Object.fromEntries(sample), path);
  return textBlock(context, field, parts.flat());
}

export function convertSelect(context: Context, field: PdfmeField, repeated: boolean): Converted {
  context.warn('convert.pdfme_select', field.path);
  const converted = convertText(context, field, repeated);
  const options = own(field.schema, 'options');
  if (Array.isArray(options)) {
    converted.block.meta = { pdfme: { options: options.map((option) => str(option)) } };
  }
  return converted;
}

export function convertDate(
  context: Context,
  field: PdfmeField,
  repeated: boolean,
  type: 'date' | 'time' | 'dateTime',
): Converted {
  const { schema, path } = field;
  if (isFixed(field, repeated)) {
    warnExpression(context, field, content(field));
    return textBlock(context, field, textRuns(context, content(field)));
  }
  const name = context.dataName(field.name, path);
  context.addSample(name, content(field), path);
  const locale = str(schema.locale);
  const format: Format = locale ? { type, locale } : type;
  const pattern = str(schema.format);
  if (pattern) context.warn('convert.pdfme_date_format', `${path}.format`);
  const converted = textBlock(context, field, [build.field(name, { format })]);
  if (pattern) converted.block.meta = { pdfme: { format: pattern } };
  return converted;
}
