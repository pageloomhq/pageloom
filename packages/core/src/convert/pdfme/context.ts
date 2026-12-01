// State shared by the field converters: data names, sample data, styles, fonts, assets, warnings.
import { type ErrorCode, type PageloomError, templateError } from '../../errors/catalog';
import { LIMITS } from '../../model/limits';
import type { Block, FontRef, JsonValue, Style } from '../../model/types';
import { num, own, type PdfmeField, str } from './input';

/** A file embedded in the pdfme template, for the caller to store under `id`. */
export type PdfmeAsset = {
  id: string;
  mediaType: string;
  encoding: 'base64' | 'utf8';
  data: string;
};

export type Converted = {
  block: Block;
  /** The content can grow past the field's box. */
  grows?: boolean;
  /** Points taken off each side of the frame, for a stroke that pdfme draws inside the box. */
  inset?: number;
};

const DIGITS = '0123456789';
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

function isNameChar(char: string): boolean {
  const code = char.codePointAt(0) as number;
  if (code > 127) return char.trim() !== '';
  const lower = char.toLowerCase();
  return char === '_' || DIGITS.includes(char) || (lower >= 'a' && lower <= 'z');
}

/** Whether a name can be used as one step of a data path. */
export function isDataName(name: string): boolean {
  if (name === '' || DIGITS.includes(name.charAt(0)) || RESERVED.has(name)) return false;
  return [...name].every(isNameChar);
}

function toDataName(name: string): string {
  const safe = [...name].map((char) => (isNameChar(char) ? char : '_')).join('');
  return isDataName(safe) ? safe : `_${safe}`;
}

const LETTERS_AND_DIGITS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MEDIA_TYPE = `${LETTERS_AND_DIGITS}.+-/`;
const PARAMETER = `${LETTERS_AND_DIGITS}.+-_=`;

/** The end of the run of `alphabet` characters that begins at `from`. */
function skip(value: string, from: number, alphabet: string): number {
  let i = from;
  while (i < value.length && alphabet.includes(value.charAt(i))) i += 1;
  return i;
}

/**
 * Whether a data URL begins at `start`: a media type or `;base64`, a comma and then content. Text that
 * only mentions `data:` or `;base64,` does not have this shape.
 */
function isDataUrlAt(value: string, start: number): boolean {
  const from = start + 'data:'.length;
  let i = skip(value, from, MEDIA_TYPE);
  const mediaType = value.slice(from, i);
  const slash = mediaType.indexOf('/');
  if (mediaType !== '' && (slash <= 0 || slash === mediaType.length - 1)) return false;
  let base64 = false;
  while (value[i] === ';') {
    const end = skip(value, i + 1, PARAMETER);
    base64 = value.slice(i + 1, end) === 'base64';
    i = end;
  }
  if (mediaType === '' && !base64) return false;
  return value[i] === ',' && value.charAt(i + 1).trim() !== '';
}

/** Whether a string has an SVG element: an opening tag, and a closing tag or a self-closed end. */
function hasSvg(value: string): boolean {
  for (let i = value.indexOf('<svg'); i >= 0; i = value.indexOf('<svg', i + 1)) {
    if (' \t\r\n>/'.includes(value.charAt(i + 4))) {
      return value.includes('</svg>') || value.trimEnd().endsWith('/>');
    }
  }
  return false;
}

/** Whether a string holds file content: a data URL or SVG markup, alone or inside other text. */
export function isEmbedded(value: string): boolean {
  const lower = value.toLowerCase();
  // A web address names a file; it does not hold one.
  if (lower.startsWith('https://') && !lower.includes(' ') && !lower.includes('\n')) return false;
  for (let i = lower.indexOf('data:'); i >= 0; i = lower.indexOf('data:', i + 1)) {
    if (isDataUrlAt(lower, i)) return true;
  }
  return hasSvg(lower);
}

/** A pdfme value as text; anything but a string, number or boolean is empty. */
export const scalarText = (value: unknown): string =>
  typeof value === 'number' || typeof value === 'boolean' ? String(value) : str(value);

/** Shortens a data name so that it, with a numbering suffix, fits in a property name. */
function shorten(name: string): string {
  const short = name.slice(0, LIMITS.keyLength - 10);
  // Not through the middle of a surrogate pair.
  const last = short.charCodeAt(short.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? short.slice(0, -1) : short;
}

export class Context {
  readonly warnings: PageloomError[] = [];
  readonly styles: Record<string, Style> = {};
  readonly fonts: FontRef[] = [];
  readonly assets: PdfmeAsset[] = [];
  private readonly sample = new Map<string, JsonValue>();
  private readonly names = new Map<string, string>();
  private readonly taken = new Set<string>();
  /** The next suffix to try for each name, so that many clashes stay fast. */
  private readonly suffixes = new Map<string, number>();
  /**
   * Table cells and list items that fixed content may still create, checked before they are built:
   * columns times rows can far exceed the input.
   */
  private blockBudget: number = LIMITS.blocks;
  /** Line breaks and expressions that may still become runs, over all fields. */
  private runBudget: number = 2 * LIMITS.blocks;

  /** Takes `blocks` from the budget if they fit, so that one large field leaves room for others. */
  canBuild(blocks: number): boolean {
    if (blocks > this.blockBudget) return false;
    this.blockBudget -= blocks;
    return true;
  }

  /** Counts runs about to be built; false once there are too many, which fails the conversion. */
  canAddRuns(count: number): boolean {
    this.runBudget -= count;
    return this.runBudget >= 0;
  }

  get tooManyRuns(): boolean {
    return this.runBudget < 0;
  }
  /** Characters that expressions may still copy: repeating one value can far exceed the input. */
  copyBudget: number = LIMITS.stringLength;
  private readonly styleIds = new Map<string, string>();
  private readonly fontIds = new Map<string, string>();
  private readonly assetIds = new Map<string, string>();
  /** The names of all fields, which expressions may use even if they are not data names. */
  readonly fieldNames = new Set<string>();
  /**
   * Read-only fields by pdfme name, with the content an expression copies from them: `undefined`
   * if it cannot be copied.
   */
  readonly fixed = new Map<string, string | undefined>();

  /** Makes a field known to expressions. Its content is checked here, once. */
  define(field: PdfmeField): void {
    if (field.name === '') return;
    this.fieldNames.add(field.name);
    if (field.schema.readOnly !== true) return;
    const value = content(field);
    const copied =
      value.length <= LIMITS.stringLength && !value.includes('{') && !isEmbedded(value);
    this.fixed.set(field.name, copied ? value : undefined);
  }

  warn(code: ErrorCode, path: string): void {
    this.warnings.push(templateError(code, path));
  }

  /** The data name for a pdfme field name. The same name always gives the same result. */
  dataName(name: string, path: string): string {
    const known = this.names.get(name);
    if (known !== undefined) return known;
    // A data name made from file content would still carry its bytes.
    const base = shorten(toDataName(isEmbedded(name) ? 'field' : name));
    let result = base;
    let n = this.suffixes.get(base) ?? 2;
    for (; this.taken.has(result); n += 1) result = `${base}_${n}`;
    this.suffixes.set(base, n);
    if (result !== name) this.warn('convert.pdfme_renamed', path);
    this.names.set(name, result);
    this.taken.add(result);
    return result;
  }

  /** Takes `text` from the copy budget; false once it is used up. */
  canCopy(text: string): boolean {
    this.copyBudget -= text.length;
    return this.copyBudget >= 0;
  }

  /** Records sample data; the first value of a name wins. */
  addSample(name: string, value: JsonValue, path: string): void {
    if (!this.sample.has(name)) this.sample.set(name, this.scrub(value, path));
  }

  /**
   * A copy of converted output without file content: a template names files only by asset ID.
   * Everything taken from the pdfme template passes through here.
   */
  scrub<T>(value: T, path: string): T {
    if (typeof value === 'string') {
      if (!isEmbedded(value)) return value;
      this.warn('convert.pdfme_embedded', path);
      const id = this.asset(value.trim());
      return (id ? `asset:${id}` : '[embedded file]') as T;
    }
    if (Array.isArray(value)) return value.map((item) => this.scrub(item, path)) as T;
    if (typeof value !== 'object' || value === null) return value;
    const entries = Object.entries(value).map(([key, child]) => [key, this.scrub(child, path)]);
    return Object.fromEntries(entries) as T;
  }

  get sampleData(): Record<string, JsonValue> {
    return Object.fromEntries(this.sample);
  }

  /** A named style with these settings, shared by every field that has the same ones. */
  style(style: Style): string {
    const key = JSON.stringify(style);
    let id = this.styleIds.get(key);
    if (id === undefined) {
      id = `pdfme-text-${this.styleIds.size + 1}`;
      this.styleIds.set(key, id);
      this.styles[id] = style;
    }
    return id;
  }

  /** The font reference for a pdfme font name. The font file has to be uploaded separately. */
  font(family: string, path: string): string {
    let id = this.fontIds.get(family);
    if (id === undefined) {
      id = `pdfme-font-${this.fontIds.size + 1}`;
      this.fontIds.set(family, id);
      this.fonts.push({ id, family, source: 'upload' });
      this.warn('convert.pdfme_font', path);
    }
    return id;
  }

  /**
   * The asset ID for embedded content: a base64 data URL, or SVG markup. `undefined` if the content
   * is neither.
   */
  asset(content: string): string | undefined {
    const known = this.assetIds.get(content);
    if (known !== undefined) return known;
    const parsed = parseEmbedded(content);
    if (!parsed) return undefined;
    const id = `pdfme-asset-${this.assets.length + 1}`;
    this.assetIds.set(content, id);
    this.assets.push({ id, ...parsed });
    return id;
  }
}

function parseEmbedded(content: string): Omit<PdfmeAsset, 'id'> | undefined {
  if (content.startsWith('data:')) {
    const comma = content.indexOf(',');
    const [mediaType = '', ...parameters] = content.slice(5, comma).split(';');
    if (comma < 0 || !mediaType || parameters.at(-1) !== 'base64') return undefined;
    const data = content.slice(comma + 1);
    return data ? { mediaType, encoding: 'base64', data } : undefined;
  }
  if (content.trimStart().startsWith('<') && content.includes('<svg')) {
    return { mediaType: 'image/svg+xml', encoding: 'utf8', data: content };
  }
  return undefined;
}

const HEX = '0123456789abcdefABCDEF';

/**
 * A pdfme colour (`#rgb`, `#rrggbb`, with optional alpha) as `#rrggbb`. `undefined` for an empty,
 * invalid or fully transparent colour. Partial transparency is dropped with a warning.
 */
export function readColor(context: Context, value: unknown, path: string): string | undefined {
  const raw = str(value);
  if (raw === '') return undefined;
  let digits = raw.slice(1);
  const valid =
    raw.startsWith('#') &&
    [3, 4, 6, 8].includes(digits.length) &&
    [...digits].every((char) => HEX.includes(char));
  if (!valid) {
    context.warn('convert.pdfme_color', path);
    return undefined;
  }
  if (digits.length < 6) digits = [...digits].map((char) => char + char).join('');
  const alpha = digits.slice(6).toLowerCase();
  if (alpha === '00') return undefined;
  if (alpha !== '' && alpha !== 'ff') context.warn('convert.pdfme_opacity', path);
  return `#${digits.slice(0, 6)}`;
}

/** Content is fixed for read-only fields and for fields repeated on every page. */
export const isFixed = (field: PdfmeField, repeated: boolean): boolean =>
  repeated || own(field.schema, 'readOnly') === true;

export const content = (field: PdfmeField): string => str(own(field.schema, 'content'));

/** pdfme evaluates expressions in read-only fields; only text fields convert them. */
export function warnExpression(context: Context, field: PdfmeField, value: string): void {
  const open = value.indexOf('{');
  if (field.schema.readOnly === true && open >= 0 && value.indexOf('}', open) > open) {
    context.warn('convert.pdfme_expression', `${field.path}.content`);
  }
}

export const positive = (value: unknown, fallback: number): number =>
  num(value) > 0 ? num(value) : fallback;
