// The limits on a display list and what the backends can draw of it. Every backend applies them,
// so a preview never draws a page that cannot be written.
import {
  type Color,
  type DisplayList,
  FORM_FIELD_KINDS,
  type FormFieldSpec,
  type GlyphRun,
  LAYERS,
  type Paint,
  type PathData,
  STRUCTURE_ROLES,
  type Stroke,
} from '@pageloom/display-list';
import { PdfError } from './error';
import { checkedLanguage } from './metadata';
import { formatNumber } from './syntax';

// The page size limit of PDF 1.7.
const MAX_PAGE = 14400;
// Longest destination string a ToUnicode entry may hold, in UTF-16 units.
const MAX_GLYPH_TEXT = 256;

export function checkPageSize(width: number, height: number): void {
  for (const side of [width, height]) {
    if (!(side > 0 && side <= MAX_PAGE)) throw new PdfError(`invalid page size: ${side}`);
  }
}

export function checkGlyph(fontId: string, id: number, glyphCount: number): void {
  if (!Number.isInteger(id) || id < 0 || id >= glyphCount) {
    throw new PdfError(`font ${fontId} has no glyph ${id}`);
  }
}

/** Positions and lengths must be numbers the file can hold. */
export function checkNumbers(...values: number[]): void {
  for (const value of values) formatNumber(value);
}

/** The colour of a paint. Gradients and transparency arrive with extension X.1. */
export function solidColor(paint: Paint): Color {
  if (paint.kind !== 'solid') throw new PdfError(`${paint.kind} paint is not supported yet`);
  if (paint.opacity !== undefined && paint.opacity !== 1) {
    throw new PdfError('transparent paint is not supported yet');
  }
  const { color } = paint;
  if (
    (color.length !== 3 && color.length !== 4) ||
    !color.every((part) => part >= 0 && part <= 1)
  ) {
    throw new PdfError('colour components must be from 0 to 1');
  }
  return color;
}

/** The most stops of one gradient. */
export const MOST_STOPS = 64;

/**
 * A fill: a solid colour, or a linear or radial gradient of opaque stops in order from 0 to 1.
 * Strokes and text stay solid.
 */
export function checkFill(paint: Paint): void {
  if (paint.kind === 'solid') {
    solidColor(paint);
    return;
  }
  const { stops } = paint;
  if (stops.length < 2 || stops.length > MOST_STOPS) {
    throw new PdfError(`a gradient has from 2 to ${MOST_STOPS} stops`);
  }
  for (const [i, stop] of stops.entries()) {
    solidColor({
      kind: 'solid',
      color: stop.color,
      ...(stop.opacity !== undefined && { opacity: stop.opacity }),
    });
    const before = stops[i - 1]?.at ?? 0;
    if (!(stop.at >= before && stop.at <= 1)) {
      throw new PdfError('gradient stops go in order from 0 to 1');
    }
  }
  if (paint.kind === 'linear') {
    const { from, to } = paint;
    checkNumbers(from.x, from.y, to.x, to.y);
    if (from.x === to.x && from.y === to.y) throw new PdfError('a linear gradient needs a length');
  } else {
    checkNumbers(paint.center.x, paint.center.y);
    if (!positive(paint.radius)) throw new PdfError('a radial gradient needs a radius');
  }
}

/** Whether a value is still above zero when written to the file. */
const positive = (value: number) => Number(formatNumber(value)) > 0;

export function checkRun(run: GlyphRun): void {
  const { size, text, glyphs, x, y, clusters } = run;
  if (!positive(size)) throw new PdfError(`invalid font size: ${size}`);
  solidColor(run.color);
  const count = glyphs.length;
  if (x.length !== count || y.length !== count || clusters.length !== count) {
    throw new PdfError('the arrays of a glyph run differ in length');
  }
  for (let i = 0; i < count; i++) checkNumbers(x[i] as number, y[i] as number);
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) throw new PdfError('text contains a lone surrogate');
  }
  const seen = new Set<number>();
  for (const [i, cluster] of clusters.entries()) {
    // The second half of a surrogate pair would split a character.
    const code = text.charCodeAt(cluster);
    if (cluster >= text.length || (code >= 0xdc00 && code <= 0xdfff)) {
      throw new PdfError(`invalid cluster: ${cluster}`);
    }
    if (cluster !== clusters[i - 1] && seen.has(cluster)) {
      throw new PdfError('the glyphs of a cluster must be next to each other');
    }
    seen.add(cluster);
  }
  if (count > 0 && !seen.has(0)) {
    throw new PdfError('no cluster starts at the beginning of the text');
  }
  if (glyphTexts(run).some((cluster) => cluster && cluster.length > MAX_GLYPH_TEXT)) {
    throw new PdfError('too much text for one glyph');
  }
}

/**
 * For each glyph of a checked run, the characters of its cluster if it is the first glyph drawn
 * for that cluster.
 */
export function glyphTexts({ text, clusters }: GlyphRun): (string | undefined)[] {
  const starts = [...new Set(clusters)].sort((a, b) => a - b);
  const texts = new Map(starts.map((start, i) => [start, text.slice(start, starts[i + 1])]));
  return Array.from(clusters, (cluster, i) =>
    cluster === clusters[i - 1] ? undefined : texts.get(cluster),
  );
}

function checkPath({ segments }: PathData): void {
  if (segments[0]?.[0] !== 'M') throw new PdfError('a path must start with a move');
  for (const [, ...values] of segments) checkNumbers(...values);
}

function checkStroke({ paint, width, dash = [] }: Stroke): void {
  solidColor(paint);
  if (!positive(width)) throw new PdfError(`invalid stroke width: ${width}`);
  checkNumbers(...dash);
  if (dash.some((length) => length < 0) || (dash.length > 0 && !dash.some(positive))) {
    throw new PdfError('dash lengths must not be negative or all zero');
  }
}

// The same list as the engine's: the writer does not rely on what made the page.
const SCHEMES = ['https:', 'http:', 'mailto:', 'tel:'];
const LONGEST_ADDRESS = 2048;

function checkAddress(url: string): void {
  const lower = url.slice(0, 8).toLowerCase();
  if (!SCHEMES.some((scheme) => lower.startsWith(scheme))) {
    throw new PdfError('a link may only be https, http, mailto or tel');
  }
  const printable = [...url].every((char) => char > ' ' && char < '\u007f');
  if (!printable || url.length > LONGEST_ADDRESS) {
    throw new PdfError('a link address must be short printable ASCII');
  }
}

/** The name of a destination, which must survive being written as UTF-8. */
function checkName(name: string): void {
  const whole = [...name].every((char) => {
    const code = char.codePointAt(0) as number;
    return code < 0xd800 || code > 0xdfff;
  });
  if (name === '' || !whole) throw new PdfError('a destination needs a name of whole characters');
}

/**
 * Checks everything about a page that does not need fonts. Tags are accepted and not written
 * yet.
 */
export function checkDisplayList({ pageSize, commands }: DisplayList): void {
  checkPageSize(pageSize.width, pageSize.height);
  let saved = 0;
  let open = 0;
  let layered = false;
  // Transforms in force, by save level: links and anchors are placed in page space, so none may be
  // drawn under one.
  const turned: boolean[] = [false];
  for (const command of commands) {
    switch (command.op) {
      case 'save':
        saved++;
        turned.push(turned.at(-1) ?? false);
        break;
      case 'restore':
        if (saved === 0) throw new PdfError('restore without save');
        saved--;
        turned.pop();
        break;
      case 'transform': {
        const [a, b, c, d, e, f] = command.m;
        checkNumbers(a, b, c, d, e, f);
        if (!(Math.abs(a * d - b * c) > 1e-9)) throw new PdfError('a transform must be invertible');
        turned[turned.length - 1] = true;
        break;
      }
      case 'text':
        checkRun(command.run);
        break;
      case 'path':
        if (!command.fill && !command.stroke) throw new PdfError('a path needs a fill or a stroke');
        checkPath(command.path);
        if (command.fill) checkFill(command.fill);
        if (command.stroke) checkStroke(command.stroke);
        break;
      case 'clip':
        checkPath(command.path);
        break;
      case 'opacity':
        if (!(command.value >= 0 && command.value <= 1)) {
          throw new PdfError('opacity must be from 0 to 1');
        }
        break;
      case 'image': {
        const { x, y, width, height, mask } = command;
        if (mask !== undefined) throw new PdfError('an image mask is not supported yet');
        if (!(positive(width) && positive(height))) throw new PdfError('an image needs a size');
        checkNumbers(x, y, x + width, pageSize.height - y - height);
        break;
      }
      case 'pdfPage': {
        const { x, y, width, height } = command;
        checkName(command.id);
        if (!(positive(width) && positive(height))) throw new PdfError('a PDF page needs a size');
        checkNumbers(x, y, x + width, pageSize.height - y - height);
        break;
      }
      case 'beginTag':
        open++;
        if (open > MOST_NESTED) throw new PdfError('tags are nested too deep');
        // Only the standard types: others would need a role map that says what they stand for.
        if (!(STRUCTURE_ROLES as readonly string[]).includes(command.role)) {
          throw new PdfError(`${command.role} is not a structure type`);
        }
        if (command.alt !== undefined) checkText(command.alt, 'alternative text');
        if (command.lang !== undefined) checkedLanguage(command.lang);
        // Only a header cell has a scope, and only these two are written.
        if (command.scope !== undefined) {
          const known = command.scope === 'Column' || command.scope === 'Row';
          if (!known || command.role !== 'TH') throw new PdfError('only a header cell has a scope');
        }
        for (const span of [command.colSpan, command.rowSpan]) {
          if (span === undefined) continue;
          if (command.role !== 'TD' && command.role !== 'TH') {
            throw new PdfError('only a table cell spans columns or rows');
          }
          if (!Number.isInteger(span) || span < 1 || span > MOST_SPAN) {
            throw new PdfError(`a cell spans 1 to ${MOST_SPAN} columns or rows`);
          }
        }
        break;
      case 'endTag':
        if (open === 0) throw new PdfError('the end of a tag without its start');
        open--;
        break;
      case 'anchor':
        if (turned.at(-1)) throw new PdfError('an anchor cannot stand under a transform');
        checkName(command.blockId);
        checkNumbers(command.x, pageSize.height - command.y);
        break;
      case 'link': {
        if (turned.at(-1)) throw new PdfError('a link cannot stand under a transform');
        const { x, y, width, height } = command.rect;
        checkNumbers(x, y, x + width, y + height);
        if ('url' in command.target) checkAddress(command.target.url);
        else checkName(command.target.blockId);
        if (command.text !== undefined) checkText(command.text, 'a link text');
        break;
      }
      case 'field': {
        if (turned.at(-1)) throw new PdfError('a form field cannot stand under a transform');
        const { x, y, width, height } = command.rect;
        checkNumbers(x, y, x + width, y + height);
        checkField(command.field);
        for (const run of command.field.lines ?? []) checkRun(run);
        break;
      }
      case 'beginLayer':
        if (layered) throw new PdfError('layers are not nested');
        if (!(LAYERS as readonly string[]).includes(command.layer)) {
          throw new PdfError(`${command.layer} is not a layer`);
        }
        layered = true;
        break;
      case 'endLayer':
        if (!layered) throw new PdfError('the end of a layer without its start');
        layered = false;
        break;
      default:
        throw new PdfError(`${command.op} is not supported yet`);
    }
  }
  if (saved > 0) throw new PdfError('save without restore');
  if (open > 0) throw new PdfError('a tag without its end');
  if (layered) throw new PdfError('a layer without its end');
}

// The deepest nesting of tags, and the longest text of one.
const MOST_NESTED = 256;
/** The most columns or rows one table cell may span. */
const MOST_SPAN = 1000;
const LONGEST_TEXT = 4096;

/** The most choices of one choice field. */
const MOST_OPTIONS = 500;

/** A form field's settings (adr/0176): its name is one part of a PDF field name, so has no dot. */
function checkField(field: FormFieldSpec): void {
  if (!(FORM_FIELD_KINDS as readonly string[]).includes(field.kind)) {
    throw new PdfError(`${field.kind} is not a form field kind`);
  }
  if (field.name === '' || field.name.length > 200 || field.name.includes('.')) {
    throw new PdfError('a form field needs a name of 1 to 200 characters without a dot');
  }
  checkText(field.name, 'a form field name');
  if (field.value !== undefined) checkText(field.value, 'a form field value');
  if (field.label !== undefined) checkText(field.label, 'a form field label');
  const options = field.options ?? [];
  if (options.length > MOST_OPTIONS)
    throw new PdfError(`a choice field has more than ${MOST_OPTIONS} choices`);
  for (const option of options) checkText(option, 'a choice');
  // A radio button stands for one of its group's choices (adr/0231).
  if (
    field.kind === 'radio' &&
    !(
      Number.isInteger(field.option) &&
      (field.option as number) >= 0 &&
      (field.option as number) < options.length
    )
  ) {
    throw new PdfError('a radio button stands for one of its choices');
  }
  if (
    field.maxLength !== undefined &&
    (!Number.isInteger(field.maxLength) || field.maxLength < 1)
  ) {
    throw new PdfError('a form field takes at least one character');
  }
  if (field.fontSize !== undefined && (!(field.fontSize >= 4) || field.fontSize > 72)) {
    throw new PdfError('a form field has text of 4 to 72 points');
  }
}

/** Text that a tag holds is whole characters and not very long. */
function checkText(text: string, what: string): void {
  if (text.length > LONGEST_TEXT) throw new PdfError(`${what} is longer than ${LONGEST_TEXT}`);
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) throw new PdfError(`${what} has a lone surrogate`);
    // Tabs and newlines may stand in a description, and no other control character.
    if ((code < 0x20 && code !== 9 && code !== 10) || code === 0x7f) {
      throw new PdfError(`${what} has a control character`);
    }
  }
}
