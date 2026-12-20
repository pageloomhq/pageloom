// Print options: their types, checking, lengths and defaults (docs/specs/print-package.md, section 3).
// Everything is checked before any work starts; a wrong option throws `print.invalid_options` with its path.
import { PAGE_PRESETS, type PagePreset } from '@pageloom/core';
import { INVOICE_LEVELS, type InvoiceLevel, invoiceFileName, invoiceLevelOf } from '@pageloom/pdf';
import { PrintError } from './errors';

/** Numbers are points; 1px is 0.75pt, as in CSS. */
export type Length = number | `${number}${'pt' | 'mm' | 'cm' | 'in' | 'px'}`;
export type Margins = { top?: Length; right?: Length; bottom?: Length; left?: Length };
export type NumberFormat = '1' | 'i' | 'I' | 'a' | 'A';

export interface HeaderFooter {
  html: string;
  css?: string;
  height?: Length | 'auto';
  distance?: Length;
}
/** `null` removes the header or footer on those pages; left out, the default one shows. */
export interface Variant {
  header?: HeaderFooter | null;
  footer?: HeaderFooter | null;
}

export type FontInput =
  | Uint8Array
  | { data: Uint8Array; family?: string; weight?: number; style?: 'normal' | 'italic' };

/** An image decoder from `@pageloom/print-images` or the caller. */
/**
 * Reads an image format the core does not, such as those of `@pageloom/print-images`, and converts it to
 * PNG when the image is loaded (adr/0108).
 */
export interface ImageDecoder {
  /** Names of the formats, such as `webp`, for messages. */
  formats: string[];
  /** Whether the file is one this decoder reads, from its first bytes. */
  matches(bytes: Uint8Array): boolean;
  /** The picture as a PNG file. */
  decode(bytes: Uint8Array): Uint8Array | Promise<Uint8Array>;
}

export type SignerFn = (digest: Uint8Array) => Promise<Uint8Array> | Uint8Array;
export type Permission = 'print' | 'copy' | 'modify' | 'annotate';

export interface PrintOptions {
  /** The body: a full document or a fragment. */
  html: string;
  css?: string | string[];
  baseUrl?: string;
  /** Turns on `{{}}` templating in the body, header and footer. */
  data?: Record<string, unknown>;
  /** Pure formatting helpers only. */
  helpers?: Record<string, (...args: unknown[]) => string>;
  page?: {
    size?: PagePreset | { width: Length; height: Length };
    orientation?: 'portrait' | 'landscape';
    margins?: Margins | Length;
    mirrorMargins?: boolean;
    /** Room printed past each edge, cut off later; up to 1 inch. `@page { bleed }` when left out. */
    bleed?: Length;
    /** Lines at the corners where the sheet is cut. `@page { marks: crop }` when left out. */
    cropMarks?: boolean;
    background?: string | { image: string; fit?: 'cover' | 'contain' | 'repeat' };
    /** Pages to keep, such as `1-3,5`. */
    ranges?: string;
  };
  header?: HeaderFooter | null;
  footer?: HeaderFooter | null;
  firstPage?: Variant;
  evenPages?: Variant;
  lastPage?: Variant;
  pageNumbers?: { start?: number; format?: NumberFormat };
  variables?: Record<string, string>;
  toc?: { enabled: boolean; levels?: number[]; title?: string; position?: 'start' | 'marker' };
  bookmarks?: boolean | { levels?: number[] };
  watermark?: {
    text?: string;
    image?: string;
    opacity?: number;
    angle?: number;
    pages?: 'all' | 'first';
  };
  prepend?: Uint8Array[];
  append?: Uint8Array[];
  attachments?: {
    name: string;
    data: Uint8Array;
    mime: string;
    relationship?: 'Data' | 'Source' | 'Alternative';
  }[];
  resources?: {
    fonts?: FontInput[];
    /** For `src="asset:name"`. */
    images?: Record<string, Uint8Array>;
    /** The only way anything remote is loaded. */
    fetch?: (url: string) => Promise<Uint8Array>;
    decoders?: ImageDecoder[];
  };
  images?: { maxDpi?: number; jpegQuality?: number; colorSpace?: 'srgb' };
  math?: {
    latexDelimiters?: boolean;
    font?: 'STIX Two Math' | 'Noto Sans Math' | 'Latin Modern Math' | 'Fira Math';
  };
  metadata?: {
    title?: string;
    author?: string;
    subject?: string;
    keywords?: string[];
    language?: string;
    creator?: string;
  };
  output?: {
    tagged?: boolean;
    pdfA?: false | '2b' | '3b';
    /** PDF/UA-1 (accessible PDF): needs `metadata.title` and `metadata.language` and tagged output (adr/0174). */
    pdfUA?: false | '1';
    /**
     * An e-invoice (Factur-X, ZUGFeRD 2, XRechnung): the invoice's CII XML is attached as
     * `factur-x.xml` (`xrechnung.xml`) and the file is PDF/A-3b. The XML is the caller's; the profile
     * is the one its guideline ID names unless given, and the two must agree (adr/0175).
     */
    invoice?: { xml: string | Uint8Array; profile?: InvoiceLevel };
    /**
     * `cmyk` writes every colour and picture as printer inks, converted without colour management.
     * Not with `pdfA`. CMYK colours from CSS `device-cmyk()` stay CMYK either way (adr/0130).
     */
    color?: 'rgb' | 'cmyk';
    compress?: boolean;
    /** Linearized ("fast web view"): the first page shows before the rest arrives (adr/0127). */
    linearized?: boolean;
    password?: { user?: string; owner: string; permissions?: Permission[] };
    signature?: {
      certificate: Uint8Array;
      key: Uint8Array | SignerFn;
      reason?: string;
      /** Not supported yet: it needs the SSRF-safe fetcher. Use `timestamp`. */
      timestampUrl?: string;
      /**
       * Sends an RFC 3161 TimeStampReq to your timestamp authority and returns its TimeStampResp
       * (PAdES B-T). Print opens no connection itself (adr/0126).
       */
      timestamp?: (request: Uint8Array) => Promise<Uint8Array>;
    };
    viewer?: { displayTitle?: boolean; openOutline?: boolean; fitWindow?: boolean };
    /** The document's date; never read from the clock. */
    createdAt?: string;
  };
  limits?: {
    maxPages?: number;
    maxHtmlBytes?: number;
    timeoutMs?: number;
    /** A missing image fails the print instead of leaving a placeholder. */
    strictResources?: boolean;
  };
  debug?: { overlay?: boolean; trace?: boolean };
}

// Resolved options --------------------------------------------------------------------------------

export interface Box {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface ResolvedHeaderFooter {
  html: string;
  css?: string;
  /** Points, or `auto`: as tall as its content. */
  height: number | 'auto';
  /** Points from the page's edge; left out, it sits in the middle of its margin. */
  distance?: number;
}
export interface ResolvedVariant {
  header?: ResolvedHeaderFooter | null;
  footer?: ResolvedHeaderFooter | null;
}

/** The options with lengths in points and every default filled in. */
export interface ResolvedOptions {
  html: string;
  css: string[];
  baseUrl?: string;
  data?: Record<string, unknown>;
  helpers: Record<string, (...args: unknown[]) => string>;
  page: {
    size: PagePreset | { width: number; height: number };
    orientation: 'portrait' | 'landscape';
    margins: Box;
    mirrorMargins: boolean;
    bleed?: number;
    cropMarks?: boolean;
    background?: { image: string; fit: 'cover' | 'contain' | 'repeat' };
    /** Pages to keep, first and last of each range, from 1. */
    ranges?: [number, number][];
  };
  header: ResolvedHeaderFooter | null;
  footer: ResolvedHeaderFooter | null;
  firstPage?: ResolvedVariant;
  evenPages?: ResolvedVariant;
  lastPage?: ResolvedVariant;
  pageNumbers: { start: number; format: NumberFormat };
  variables: Record<string, string>;
  toc?: { enabled: boolean; levels: number[]; title?: string; position: 'start' | 'marker' };
  /** Heading levels with bookmarks; none when empty. */
  bookmarks: number[];
  watermark?: {
    text?: string;
    image?: string;
    opacity: number;
    angle: number;
    pages: 'all' | 'first';
  };
  prepend: Uint8Array[];
  append: Uint8Array[];
  attachments: NonNullable<PrintOptions['attachments']>;
  resources: {
    fonts: FontInput[];
    images: Record<string, Uint8Array>;
    fetch?: (url: string) => Promise<Uint8Array>;
    decoders: ImageDecoder[];
  };
  images: { maxDpi?: number; jpegQuality: number; colorSpace: 'srgb' };
  math: { latexDelimiters: boolean; font: NonNullable<NonNullable<PrintOptions['math']>['font']> };
  metadata: NonNullable<PrintOptions['metadata']>;
  output: {
    tagged: boolean;
    pdfA: false | '2b' | '3b';
    pdfUA: false | '1';
    invoice?: { xml: Uint8Array; profile: InvoiceLevel };
    color: 'rgb' | 'cmyk';
    compress: boolean;
    linearized: boolean;
    password?: { user?: string; owner: string; permissions: Permission[] };
    signature?: NonNullable<NonNullable<PrintOptions['output']>['signature']>;
    viewer: { displayTitle: boolean; openOutline: boolean; fitWindow: boolean };
    createdAt?: string;
  };
  limits: { maxPages: number; maxHtmlBytes: number; timeoutMs: number; strictResources: boolean };
  debug: { overlay: boolean; trace: boolean };
}

export const DEFAULTS = {
  size: 'A4' as PagePreset,
  /** 20 mm. */
  margin: (20 * 72) / 25.4,
  bookmarkLevels: [1, 2, 3],
  tocLevels: [1, 2, 3],
  watermarkOpacity: 0.15,
  /** Degrees clockwise, as in CSS: -45 rises from the bottom left. */
  watermarkAngle: -45,
  jpegQuality: 85,
  mathFont: 'STIX Two Math' as const,
  limits: { maxPages: 1_000, maxHtmlBytes: 10_000_000, timeoutMs: 30_000 },
};

/** Points in one of each unit. */
const UNITS: Record<string, number> = { pt: 1, mm: 72 / 25.4, cm: 72 / 2.54, in: 72, px: 0.75 };
/** The largest page side the engine takes, which also bounds any other length. */
const MOST_POINTS = 14_400;

// Checking ----------------------------------------------------------------------------------------

const fail = (path: string, message: string): never => {
  throw new PrintError('print.invalid_options', message, path);
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Uint8Array);

/** A plain object with only the given keys; undefined values count as left out. */
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (!isObject(value)) return fail(path, 'Must be an object.');
  for (const key of Object.keys(value)) {
    if (!keys.includes(key) && value[key] !== undefined) fail(join(path, key), 'Unknown option.');
  }
  return value;
}

/** A plain object with keys of any name. */
function open(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) return fail(path, 'Must be an object.');
  return value;
}

const join = (path: string, key: string | number) =>
  typeof key === 'number' ? `${path}[${key}]` : path === '' ? key : `${path}.${key}`;

function string(value: unknown, path: string): string {
  if (typeof value !== 'string') return fail(path, 'Must be a string.');
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') return fail(path, 'Must be true or false.');
  return value;
}

function number(value: unknown, path: string, min: number, max: number, whole = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return fail(path, `Must be a number from ${min} to ${max}.`);
  }
  if (whole && !Number.isInteger(value)) fail(path, 'Must be a whole number.');
  return value;
}

function oneOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    return fail(path, `Must be one of ${allowed.join(', ')}.`);
  }
  return value as T;
}

function bytes(value: unknown, path: string): Uint8Array {
  if (!(value instanceof Uint8Array)) return fail(path, 'Must be a Uint8Array.');
  return value;
}

function list<T>(value: unknown, path: string, item: (value: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) return fail(path, 'Must be an array.');
  return value.map((entry, i) => item(entry, join(path, i)));
}

function func<T>(value: unknown, path: string): T {
  if (typeof value !== 'function') return fail(path, 'Must be a function.');
  return value as T;
}

/** A length in points: a number of points, or a number with pt, mm, cm, in or px. */
export function length(value: unknown, path = 'length', min = 0): number {
  let points: number | undefined;
  if (typeof value === 'number') points = value;
  // As in CSS, nothing needs no unit.
  else if (value === '0') points = 0;
  else if (typeof value === 'string') {
    const unit = value.slice(-2);
    const amount = value.slice(0, -2);
    const scale = UNITS[unit];
    // Number() takes spaces, hex and an empty string, which are not lengths.
    const plain = amount !== '' && amount.trim() === amount && !amount.includes('x');
    if (scale !== undefined && plain && Number.isFinite(Number(amount))) {
      points = Number(amount) * scale;
    }
  }
  if (points === undefined || !Number.isFinite(points)) {
    return fail(path, 'Must be a length: points, or a number with pt, mm, cm, in or px.');
  }
  if (points < min || points > MOST_POINTS) {
    return fail(path, `Must be from ${min} to ${MOST_POINTS} points.`);
  }
  return points;
}

function margins(value: unknown, path: string): Box {
  if (!isObject(value)) {
    const all = length(value, path);
    return { top: all, right: all, bottom: all, left: all };
  }
  const given = record(value, path, ['top', 'right', 'bottom', 'left']);
  const side = (key: keyof Box) =>
    given[key] === undefined ? DEFAULTS.margin : length(given[key], join(path, key));
  return { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') };
}

/** `1-3,5` as [[1, 3], [5, 5]]. */
export function pageRanges(value: unknown, path: string): [number, number][] {
  const text = string(value, path);
  const page = (part: string) => {
    const n = Number(part);
    if (part === '' || part.trim() !== part || !Number.isInteger(n) || n < 1) {
      return fail(path, 'Must be page numbers from 1 and ranges, such as 1-3,5.');
    }
    return n;
  };
  return text.split(',').map((part) => {
    const dash = part.indexOf('-');
    const first = page(dash < 0 ? part.trim() : part.slice(0, dash).trim());
    const last = dash < 0 ? first : page(part.slice(dash + 1).trim());
    if (last < first) fail(path, `The range ${part.trim()} runs backwards.`);
    return [first, last] as [number, number];
  });
}

function headerFooter(value: unknown, path: string): ResolvedHeaderFooter | null {
  if (value === null) return null;
  const given = record(value, path, ['html', 'css', 'height', 'distance']);
  return {
    html: string(given.html, join(path, 'html')),
    ...(given.css !== undefined && { css: string(given.css, join(path, 'css')) }),
    height:
      given.height === undefined || given.height === 'auto'
        ? 'auto'
        : length(given.height, join(path, 'height')),
    ...(given.distance !== undefined && {
      distance: length(given.distance, join(path, 'distance')),
    }),
  };
}

function variant(value: unknown, path: string): ResolvedVariant {
  const given = record(value, path, ['header', 'footer']);
  return {
    ...(given.header !== undefined && { header: headerFooter(given.header, join(path, 'header')) }),
    ...(given.footer !== undefined && { footer: headerFooter(given.footer, join(path, 'footer')) }),
  };
}

const levels = (value: unknown, path: string) => {
  const found = list(value, path, (level, at) => number(level, at, 1, 6, true));
  return [...new Set(found)].sort((a, b) => a - b);
};

/** A date and time as ISO 8601 gives it, such as 2027-01-31 or 2027-01-31T09:30:00Z. */
function isoDate(value: unknown, path: string): string {
  const text = string(value, path);
  const digits = (from: number, to: number) =>
    [...text.slice(from, to)].every((c) => c >= '0' && c <= '9');
  const shaped = text.length >= 10 && digits(0, 4) && text[4] === '-' && text[7] === '-';
  if (!shaped || Number.isNaN(Date.parse(text))) {
    fail(path, 'Must be an ISO 8601 date, such as 2027-01-31T09:30:00Z.');
  }
  return text;
}

const TOP_LEVEL = [
  'html',
  'css',
  'baseUrl',
  'data',
  'helpers',
  'page',
  'header',
  'footer',
  'firstPage',
  'evenPages',
  'lastPage',
  'pageNumbers',
  'variables',
  'toc',
  'bookmarks',
  'watermark',
  'prepend',
  'append',
  'attachments',
  'resources',
  'images',
  'math',
  'metadata',
  'output',
  'limits',
  'debug',
] as const;

const optional = <T>(
  given: Record<string, unknown>,
  key: string,
  path: string,
  read: (value: unknown, path: string) => T,
): T | undefined => (given[key] === undefined ? undefined : read(given[key], join(path, key)));

/**
 * Checks print options and fills in the defaults: A4 portrait, 20 mm margins, no header or footer,
 * page numbers from 1 in digits, bookmarks for h1 to h3, tagged and compressed output. Throws
 * `print.invalid_options` with the path of the first wrong option.
 */
export function resolveOptions(input: unknown): ResolvedOptions {
  const given = record(input, '', TOP_LEVEL);
  const html = string(given.html, 'html');

  const css =
    given.css === undefined
      ? []
      : typeof given.css === 'string'
        ? [given.css]
        : list(given.css, 'css', string);

  const page = record(given.page ?? {}, 'page', [
    'size',
    'orientation',
    'margins',
    'mirrorMargins',
    'bleed',
    'cropMarks',
    'background',
    'ranges',
  ]);
  const bleed = optional(page, 'bleed', 'page', (value, path) => {
    const points = length(value, path);
    if (points > 72) fail(path, 'Bleed may be 1 inch (72 pt) at most.');
    return points;
  });
  let size: ResolvedOptions['page']['size'] = DEFAULTS.size;
  if (isObject(page.size)) {
    const custom = record(page.size, 'page.size', ['width', 'height']);
    size = {
      width: length(custom.width, 'page.size.width', 1),
      height: length(custom.height, 'page.size.height', 1),
    };
  } else if (page.size !== undefined) size = oneOf(page.size, 'page.size', PAGE_PRESETS);
  const background = optional(page, 'background', 'page', (value, path) => {
    if (typeof value === 'string') return { image: value, fit: 'cover' as const };
    const found = record(value, path, ['image', 'fit']);
    return {
      image: string(found.image, join(path, 'image')),
      fit: found.fit === undefined ? 'cover' : oneOf(found.fit, join(path, 'fit'), FITS),
    };
  });
  const ranges = optional(page, 'ranges', 'page', pageRanges);

  const numbers = record(given.pageNumbers ?? {}, 'pageNumbers', ['start', 'format']);
  const variables = open(given.variables ?? {}, 'variables');
  for (const [key, value] of Object.entries(variables)) string(value, join('variables', key));

  const helpers = open(given.helpers ?? {}, 'helpers');
  for (const [key, value] of Object.entries(helpers)) func(value, join('helpers', key));

  const toc = optional(given, 'toc', '', (value, path) => {
    const found = record(value, path, ['enabled', 'levels', 'title', 'position']);
    const title = optional(found, 'title', path, string);
    return {
      enabled: boolean(found.enabled, join(path, 'enabled')),
      levels: optional(found, 'levels', path, levels) ?? DEFAULTS.tocLevels,
      ...(title !== undefined && { title }),
      position: optional(found, 'position', path, (v, p) => oneOf(v, p, POSITIONS)) ?? 'start',
    };
  });

  let bookmarks = DEFAULTS.bookmarkLevels;
  if (given.bookmarks === false) bookmarks = [];
  else if (given.bookmarks !== undefined && given.bookmarks !== true) {
    const found = record(given.bookmarks, 'bookmarks', ['levels']);
    bookmarks = optional(found, 'levels', 'bookmarks', levels) ?? DEFAULTS.bookmarkLevels;
  }

  const watermark = optional(given, 'watermark', '', (value, path) => {
    const found = record(value, path, ['text', 'image', 'opacity', 'angle', 'pages']);
    const text = optional(found, 'text', path, string);
    const image = optional(found, 'image', path, string);
    if (text === undefined && image === undefined) fail(path, 'Needs a text or an image.');
    return {
      ...(text !== undefined && { text }),
      ...(image !== undefined && { image }),
      opacity:
        optional(found, 'opacity', path, (v, p) => number(v, p, 0, 1)) ?? DEFAULTS.watermarkOpacity,
      angle:
        optional(found, 'angle', path, (v, p) => number(v, p, -360, 360)) ??
        DEFAULTS.watermarkAngle,
      pages: optional(found, 'pages', path, (v, p) => oneOf(v, p, WATERMARK_PAGES)) ?? 'all',
    };
  });

  const attachments = list(given.attachments ?? [], 'attachments', (value, path) => {
    const found = record(value, path, ['name', 'data', 'mime', 'relationship']);
    const relationship = optional(found, 'relationship', path, (v, p) =>
      oneOf(v, p, RELATIONSHIPS),
    );
    return {
      name: string(found.name, join(path, 'name')),
      data: bytes(found.data, join(path, 'data')),
      mime: string(found.mime, join(path, 'mime')),
      ...(relationship !== undefined && { relationship }),
    };
  });

  const resources = record(given.resources ?? {}, 'resources', [
    'fonts',
    'images',
    'fetch',
    'decoders',
  ]);
  const images = open(resources.images ?? {}, 'resources.images');
  for (const [key, value] of Object.entries(images)) bytes(value, join('resources.images', key));
  const fetch = optional(
    resources,
    'fetch',
    'resources',
    func<(url: string) => Promise<Uint8Array>>,
  );

  const imageOptions = record(given.images ?? {}, 'images', [
    'maxDpi',
    'jpegQuality',
    'colorSpace',
  ]);
  const maxDpi = optional(imageOptions, 'maxDpi', 'images', (v, p) => number(v, p, 1, 10_000));
  const math = record(given.math ?? {}, 'math', ['latexDelimiters', 'font']);

  const metadata = record(given.metadata ?? {}, 'metadata', [
    'title',
    'author',
    'subject',
    'keywords',
    'language',
    'creator',
  ]);
  for (const key of ['title', 'author', 'subject', 'language', 'creator']) {
    optional(metadata, key, 'metadata', string);
  }
  optional(metadata, 'keywords', 'metadata', (v, p) => list(v, p, string));

  const output = record(given.output ?? {}, 'output', [
    'tagged',
    'pdfA',
    'pdfUA',
    'invoice',
    'color',
    'compress',
    'linearized',
    'password',
    'signature',
    'viewer',
    'createdAt',
  ]);
  const password = optional(output, 'password', 'output', (value, path) => {
    const found = record(value, path, ['user', 'owner', 'permissions']);
    const user = optional(found, 'user', path, string);
    const owner = string(found.owner, join(path, 'owner'));
    if (owner === '') fail(join(path, 'owner'), 'Must not be empty.');
    for (const [name, value] of [
      ['user', user],
      ['owner', owner],
    ] as const) {
      const control = [...(value ?? '')].some((c) => c < ' ' || c === '\u007f');
      if (control) fail(join(path, name), 'Must not hold control characters.');
    }
    return {
      ...(user !== undefined && { user }),
      owner,
      permissions:
        optional(found, 'permissions', path, (v, p) =>
          list(v, p, (item, at) => oneOf(item, at, PERMISSIONS)),
        ) ?? [],
    };
  });
  const signature = optional(output, 'signature', 'output', (value, path) => {
    const found = record(value, path, [
      'certificate',
      'key',
      'reason',
      'timestampUrl',
      'timestamp',
    ]);
    const keyPath = join(path, 'key');
    const reason = optional(found, 'reason', path, string);
    const timestampUrl = optional(found, 'timestampUrl', path, string);
    if (timestampUrl !== undefined) {
      fail(
        join(path, 'timestampUrl'),
        'Not supported yet: pass signature.timestamp, which calls your authority.',
      );
    }
    const timestamp =
      found.timestamp === undefined
        ? undefined
        : func<(request: Uint8Array) => Promise<Uint8Array>>(
            found.timestamp,
            join(path, 'timestamp'),
          );
    return {
      certificate: bytes(found.certificate, join(path, 'certificate')),
      key:
        typeof found.key === 'function'
          ? func<SignerFn>(found.key, keyPath)
          : bytes(found.key, keyPath),
      ...(reason !== undefined && { reason }),
      ...(timestamp !== undefined && { timestamp }),
    };
  });
  const viewer = record(output.viewer ?? {}, 'output.viewer', [
    'displayTitle',
    'openOutline',
    'fitWindow',
  ]);
  const createdAt = optional(output, 'createdAt', 'output', isoDate);
  const invoice = optional(output, 'invoice', 'output', (value, path) => {
    const found = record(value, path, ['xml', 'profile']);
    const xml =
      typeof found.xml === 'string'
        ? new TextEncoder().encode(found.xml)
        : bytes(found.xml, join(path, 'xml'));
    // Only a look at what it is: the XML is the caller's, and checked by their e-invoice tools.
    const head = new TextDecoder().decode(xml.subarray(0, 8192));
    if (!head.includes('CrossIndustryInvoice')) {
      fail(join(path, 'xml'), 'Needs the CII XML of the invoice (rsm:CrossIndustryInvoice).');
    }
    // The profile the XML names (its guideline ID), unless the caller names one; both must agree.
    const named = invoiceLevelOf(head);
    const profile =
      found.profile === undefined
        ? (named ?? fail(join(path, 'profile'), 'The XML names no profile: give one.'))
        : oneOf(found.profile, join(path, 'profile'), INVOICE_LEVELS);
    if (named !== undefined && named !== profile) {
      fail(join(path, 'profile'), `The XML says ${named}.`);
    }
    const name = invoiceFileName(profile);
    if (attachments.some((file) => file.name.toLowerCase() === name)) {
      fail('attachments', `${name} is attached by output.invoice.`);
    }
    return { xml, profile };
  });
  // An e-invoice is a PDF/A-3b file (adr/0175).
  const pdfA =
    output.pdfA === undefined || output.pdfA === false
      ? invoice
        ? ('3b' as const)
        : false
      : oneOf(output.pdfA, 'output.pdfA', ['2b', '3b'] as const);
  if (invoice && pdfA !== '3b') fail('output.pdfA', 'An e-invoice is a PDF/A-3b file.');
  const pdfUA =
    output.pdfUA === undefined || output.pdfUA === false
      ? false
      : oneOf(output.pdfUA, 'output.pdfUA', ['1'] as const);
  // An accessible file says what it is called and what language it is in (adr/0174).
  if (pdfUA !== false) {
    if (output.tagged === false) fail('output.tagged', 'PDF/UA needs tagged output.');
    for (const key of ['title', 'language'] as const) {
      if (typeof metadata[key] !== 'string') fail(`metadata.${key}`, 'Needed for output.pdfUA.');
    }
  }
  const linearized = optional(output, 'linearized', 'output', boolean) ?? false;
  const color =
    optional(output, 'color', 'output', (v, p) => oneOf(v, p, ['rgb', 'cmyk'] as const)) ?? 'rgb';
  // PDF/A here has an sRGB output intent; a CMYK one needs a profile we do not ship (adr/0130).
  if (color === 'cmyk' && pdfA !== false) fail('output.color', 'Not allowed with output.pdfA.');
  // A linearized file is rewritten whole; an encrypted or signed one would need its keys (adr/0127).
  if (linearized && password !== undefined) {
    fail('output.linearized', 'Not allowed with output.password yet.');
  }
  if (linearized && signature !== undefined) {
    fail('output.linearized', 'Not allowed with output.signature yet.');
  }
  // The signature signs the finished file; an encrypted one would need its keys (adr/0126).
  if (signature !== undefined && password !== undefined) {
    fail('output.signature', 'Not allowed with output.password yet.');
  }
  // What a PDF/A file cannot hold, or what this release cannot check for it (adr/0123).
  if (pdfA !== false) {
    if (password !== undefined) fail('output.password', 'A PDF/A file cannot be encrypted.');
    for (const path of ['prepend', 'append'] as const) {
      if (Array.isArray(given[path]) && (given[path] as unknown[]).length > 0)
        fail(path, 'Not allowed with output.pdfA.');
    }
    if (pdfA === '2b' && Array.isArray(given.attachments) && given.attachments.length > 0) {
      fail('attachments', 'PDF/A-2b carries no attachments: use output.pdfA "3b".');
    }
  }

  const limits = record(given.limits ?? {}, 'limits', [
    'maxPages',
    'maxHtmlBytes',
    'timeoutMs',
    'strictResources',
  ]);
  const debug = record(given.debug ?? {}, 'debug', ['overlay', 'trace']);
  const flag = (from: Record<string, unknown>, key: string, path: string, fallback: boolean) =>
    optional(from, key, path, boolean) ?? fallback;

  const baseUrl = optional(given, 'baseUrl', '', string);
  const data = optional(given, 'data', '', open);
  const header = optional(given, 'header', '', headerFooter) ?? null;
  const footer = optional(given, 'footer', '', headerFooter) ?? null;
  const firstPage = optional(given, 'firstPage', '', variant);
  const evenPages = optional(given, 'evenPages', '', variant);
  const lastPage = optional(given, 'lastPage', '', variant);

  return {
    html,
    css,
    ...(baseUrl !== undefined && { baseUrl }),
    ...(data !== undefined && { data }),
    helpers: helpers as ResolvedOptions['helpers'],
    page: {
      size,
      orientation:
        optional(page, 'orientation', 'page', (v, p) => oneOf(v, p, ORIENTATIONS)) ?? 'portrait',
      margins:
        page.margins === undefined
          ? margins(DEFAULTS.margin, 'page.margins')
          : margins(page.margins, 'page.margins'),
      mirrorMargins: flag(page, 'mirrorMargins', 'page', false),
      ...(bleed !== undefined && { bleed }),
      ...(page.cropMarks !== undefined && {
        cropMarks: flag(page, 'cropMarks', 'page', false),
      }),
      ...(background !== undefined && { background }),
      ...(ranges !== undefined && { ranges }),
    },
    header,
    footer,
    ...(firstPage !== undefined && { firstPage }),
    ...(evenPages !== undefined && { evenPages }),
    ...(lastPage !== undefined && { lastPage }),
    pageNumbers: {
      start:
        optional(numbers, 'start', 'pageNumbers', (v, p) => number(v, p, 0, 1_000_000, true)) ?? 1,
      format: optional(numbers, 'format', 'pageNumbers', (v, p) => oneOf(v, p, FORMATS)) ?? '1',
    },
    variables: variables as Record<string, string>,
    ...(toc !== undefined && { toc }),
    bookmarks,
    ...(watermark !== undefined && { watermark }),
    prepend: list(given.prepend ?? [], 'prepend', bytes),
    append: list(given.append ?? [], 'append', bytes),
    attachments,
    resources: {
      fonts: list(resources.fonts ?? [], 'resources.fonts', font),
      images: images as Record<string, Uint8Array>,
      ...(fetch !== undefined && { fetch }),
      decoders: list(resources.decoders ?? [], 'resources.decoders', decoder),
    },
    images: {
      ...(maxDpi !== undefined && { maxDpi }),
      jpegQuality:
        optional(imageOptions, 'jpegQuality', 'images', (v, p) => number(v, p, 1, 100, true)) ??
        DEFAULTS.jpegQuality,
      colorSpace:
        optional(imageOptions, 'colorSpace', 'images', (v, p) => oneOf(v, p, ['srgb'] as const)) ??
        'srgb',
    },
    math: {
      latexDelimiters: flag(math, 'latexDelimiters', 'math', true),
      font: optional(math, 'font', 'math', (v, p) => oneOf(v, p, MATH_FONTS)) ?? DEFAULTS.mathFont,
    },
    metadata: metadata as ResolvedOptions['metadata'],
    output: {
      tagged: flag(output, 'tagged', 'output', true),
      pdfA,
      pdfUA,
      ...(invoice !== undefined && { invoice }),
      color,
      compress: flag(output, 'compress', 'output', true),
      linearized,
      ...(password !== undefined && { password }),
      ...(signature !== undefined && { signature }),
      viewer: {
        displayTitle: flag(viewer, 'displayTitle', 'output.viewer', true),
        openOutline: flag(viewer, 'openOutline', 'output.viewer', false),
        fitWindow: flag(viewer, 'fitWindow', 'output.viewer', false),
      },
      ...(createdAt !== undefined && { createdAt }),
    },
    limits: {
      maxPages:
        optional(limits, 'maxPages', 'limits', (v, p) => number(v, p, 1, 100_000, true)) ??
        DEFAULTS.limits.maxPages,
      maxHtmlBytes:
        optional(limits, 'maxHtmlBytes', 'limits', (v, p) =>
          number(v, p, 1, 1_000_000_000, true),
        ) ?? DEFAULTS.limits.maxHtmlBytes,
      timeoutMs:
        optional(limits, 'timeoutMs', 'limits', (v, p) => number(v, p, 1, 3_600_000, true)) ??
        DEFAULTS.limits.timeoutMs,
      strictResources: flag(limits, 'strictResources', 'limits', false),
    },
    debug: {
      overlay: flag(debug, 'overlay', 'debug', false),
      trace: flag(debug, 'trace', 'debug', false),
    },
  };
}

const FITS = ['cover', 'contain', 'repeat'] as const;
const POSITIONS = ['start', 'marker'] as const;
const WATERMARK_PAGES = ['all', 'first'] as const;
const RELATIONSHIPS = ['Data', 'Source', 'Alternative'] as const;
const PERMISSIONS = ['print', 'copy', 'modify', 'annotate'] as const;
const ORIENTATIONS = ['portrait', 'landscape'] as const;
const FORMATS = ['1', 'i', 'I', 'a', 'A'] as const;
const MATH_FONTS = ['STIX Two Math', 'Noto Sans Math', 'Latin Modern Math', 'Fira Math'] as const;

function font(value: unknown, path: string): FontInput {
  if (value instanceof Uint8Array) return value;
  const found = record(value, path, ['data', 'family', 'weight', 'style']);
  const family = optional(found, 'family', path, string);
  const weight = optional(found, 'weight', path, (v, p) => number(v, p, 1, 1000, true));
  const style = optional(found, 'style', path, (v, p) =>
    oneOf(v, p, ['normal', 'italic'] as const),
  );
  return {
    data: bytes(found.data, join(path, 'data')),
    ...(family !== undefined && { family }),
    ...(weight !== undefined && { weight }),
    ...(style !== undefined && { style }),
  };
}

function decoder(value: unknown, path: string): ImageDecoder {
  const found = record(value, path, ['formats', 'matches', 'decode']);
  list(found.formats, join(path, 'formats'), string);
  func(found.matches, join(path, 'matches'));
  func(found.decode, join(path, 'decode'));
  return value as ImageDecoder;
}
