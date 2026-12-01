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
  /** Cells that fixed tables may still create: columns times rows can far exceed the input. */
  cellBudget: number = LIMITS.blocks;
  /** Characters that expressions may still copy: repeating one value can far exceed the input. */
  copyBudget: number = LIMITS.stringLength;
  private readonly styleIds = new Map<string, string>();
  private readonly fontIds = new Map<string, string>();
  private readonly assetIds = new Map<string, string>();
  /** The names of all fields, which expressions may use even if they are not data names. */
  readonly fieldNames = new Set<string>();
  /** Read-only fields by pdfme name, whose content expressions may refer to. */
  readonly fixed = new Map<string, string>();

  warn(code: ErrorCode, path: string): void {
    this.warnings.push(templateError(code, path));
  }

  /** The data name for a pdfme field name. The same name always gives the same result. */
  dataName(name: string, path: string): string {
    const known = this.names.get(name);
    if (known !== undefined) return known;
    const base = toDataName(name);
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
  addSample(name: string, value: JsonValue): void {
    if (!this.sample.has(name)) this.sample.set(name, value);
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

export const positive = (value: unknown, fallback: number): number =>
  num(value) > 0 ? num(value) : fallback;
