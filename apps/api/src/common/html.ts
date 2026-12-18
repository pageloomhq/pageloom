// HTML templates and raw HTML (build item 3.9, N5; adr/0145). An HTML document is the
// `@pageloom/print` options a workspace may give, stored as JSON with `kind: 'html'`. Each render
// turns it, with one record's data, into a v2 template (`printTemplate`: `{{}}` placeholders by the
// safe evaluator, HTML and CSS to blocks), then it goes through the same preparation, render,
// limits and billing as a designed template. Remote images go through the SSRF-safe fetcher and
// every image is cleaned; no font is loaded from the HTML.
import { asset } from '@pageloom/db';
import { type ImageDecoder, PrintError, type PrintWarning, printTemplate } from '@pageloom/print';
import { NOTO_FACES } from '@pageloom/print-fonts-noto';
import { cleanInThread, sniff } from '@pageloom/worker/assets';
import { and, eq, inArray } from 'drizzle-orm';
import { storage, transaction } from 'temenos';
import { db } from '../database/db';
import { fontsService } from '../modules/fonts/fonts.service';
import {
  cleaned,
  fetchImage,
  type PreparedRender,
  prepareRender,
  withFetchBudget,
} from './prepare';

/** What an HTML document may set: layout options only. Output, signing and files are not stored. */
export const HTML_KEYS = [
  'kind',
  'html',
  'css',
  'baseUrl',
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
  'images',
  'math',
  'metadata',
  'dataSchema',
] as const;

/** HTML bytes one document may have (with its CSS, header and footer). */
export const MOST_HTML_BYTES = 5 * 1024 * 1024;

export interface HtmlDocument {
  kind: 'html';
  html: string;
  dataSchema?: unknown;
  [key: string]: unknown;
}

export interface HtmlProblem {
  code: string;
  message: string;
  path?: string;
}

/** Thrown for an HTML document or render that cannot be used, with every problem found. */
export class HtmlProblems extends Error {
  constructor(readonly problems: HtmlProblem[]) {
    super(problems[0]?.message ?? 'The HTML could not be used.');
  }
}

export const isHtmlDocument = (doc: unknown): doc is HtmlDocument =>
  !!doc && typeof doc === 'object' && (doc as { kind?: unknown }).kind === 'html';

const problemOf = (error: unknown): HtmlProblem => {
  if (error instanceof PrintError) {
    return { code: error.code, message: error.message, ...(error.path && { path: error.path }) };
  }
  throw error;
};

/** Families the bundled fonts have, which CSS `font-family` may always choose. */
const BUILTIN_FAMILIES = [...new Set(NOTO_FACES.map((face) => face.family))];

/**
 * Checks an HTML document and gives it in canonical form (keys in a fixed order). Throws
 * `HtmlProblems`. The options are checked by `@pageloom/print` itself, without data.
 */
export function checkHtmlDocument(input: Record<string, unknown>): HtmlDocument {
  const problems: HtmlProblem[] = [];
  for (const key of Object.keys(input)) {
    if (!(HTML_KEYS as readonly string[]).includes(key)) {
      problems.push({
        code: 'html.option_not_allowed',
        message: `${key} cannot be stored in an HTML template.`,
        path: key,
      });
    }
  }
  if (typeof input.html !== 'string') {
    problems.push({
      code: 'print.invalid_options',
      message: 'html must be a string.',
      path: 'html',
    });
  }
  const size = new TextEncoder().encode(JSON.stringify(input)).length;
  if (size > MOST_HTML_BYTES) {
    problems.push({
      code: 'html.too_large',
      message: `The document is over ${MOST_HTML_BYTES} bytes.`,
    });
  }
  if (problems.length > 0) throw new HtmlProblems(problems);
  const { kind: _, dataSchema: __, ...options } = input;
  try {
    // Laid out to blocks once, without data, so a broken document fails now and not per record.
    printTemplate({ ...(options as { html: string }) }, BUILTIN_FAMILIES);
  } catch (error) {
    throw new HtmlProblems([problemOf(error)]);
  }
  const doc: Record<string, unknown> = {};
  for (const key of HTML_KEYS) if (input[key] !== undefined) doc[key] = input[key];
  return doc as HtmlDocument;
}

/** Letters, digits, `-` and `_`: what an asset ID is made of. */
const idChar = (code: number) =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 45 ||
  code === 95;

/** `asset:<id>` names in the document's strings. */
function assetNames(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    let at = value.indexOf('asset:');
    while (at >= 0) {
      let end = at + 6;
      while (end < value.length && idChar(value.charCodeAt(end))) end += 1;
      if (end > at + 6) found.add(value.slice(at + 6, end));
      at = value.indexOf('asset:', end);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) assetNames(item, found);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) assetNames(item, found);
  }
  return found;
}

/** Pictures in other formats than JPEG and PNG, cleaned into one of them (adr/0142). */
const decoder: ImageDecoder = {
  formats: ['webp', 'avif', 'tiff', 'bmp', 'gif'],
  matches: (bytes) => ['webp', 'avif', 'tiff', 'bmp', 'gif'].includes(sniff(bytes)),
  decode: async (bytes) => (await cleanInThread(bytes)).data,
};

export interface HtmlRender {
  /** A v2 template with the record's data already in it. */
  template: unknown;
  images: { id: string; data: Uint8Array }[];
  warnings: PrintWarning[];
}

/** One record's document as a v2 template, in the current workspace. Throws `HtmlProblems`. */
export function htmlToRender(doc: HtmlDocument, data: unknown): Promise<HtmlRender> {
  return withFetchBudget(1, () => htmlWithin(doc, data));
}

async function htmlWithin(doc: HtmlDocument, data: unknown): Promise<HtmlRender> {
  const { kind: _, dataSchema: __, ...options } = doc;
  const ids = [...assetNames(options)];
  const rows =
    ids.length === 0
      ? []
      : await transaction(() =>
          db
            .select({ id: asset.id, key: asset.normalizedKey })
            .from(asset)
            .where(and(inArray(asset.id, ids), eq(asset.kind, 'image'))),
        );
  const images: Record<string, Uint8Array> = {};
  for (const row of rows) {
    const file = await storage.get(row.key);
    if (file) images[row.id] = new Uint8Array(await file.arrayBuffer());
  }
  const own = await fontsService.families();
  const families = [...new Set([...BUILTIN_FAMILIES, ...own])];
  const print = {
    ...(options as { html: string }),
    // Plain objects again: the request parser gives objects without a prototype.
    ...(data !== null &&
      data !== undefined && { data: JSON.parse(JSON.stringify(data)) as Record<string, unknown> }),
    resources: { images, decoders: [decoder] },
  };
  const fetched = new Map<string, Uint8Array>();
  const decoded = new Map<string, Uint8Array | null>();
  try {
    // Each pass lists what it still needs: remote images, then pictures to convert.
    for (let pass = 0; ; pass += 1) {
      const out = printTemplate(print, families, fetched, decoded);
      if ((out.remote.length === 0 && out.undecoded.length === 0) || pass === 3) {
        const ownFamilies = new Set(own);
        const template = out.template as { fonts?: { family: string; source: string }[] };
        const fonts = (template.fonts ?? []).map((font) =>
          ownFamilies.has(font.family) ? { ...font, source: 'upload' } : font,
        );
        // Images from data URLs are cleaned like any other (metadata removed).
        const clean = await Promise.all(
          out.images.map(async (image) => ({
            id: image.id,
            data: await cleaned(image.data, 'html'),
          })),
        );
        return { template: { ...template, fonts }, images: clean, warnings: out.warnings };
      }
      for (const url of out.remote) fetched.set(url, await fetchImage(url, 'html'));
      for (const item of out.undecoded) {
        if (!decoded.has(item.key)) decoded.set(item.key, await cleaned(item.data, 'html'));
      }
    }
  } catch (error) {
    if (error instanceof PrintError) throw new HtmlProblems([problemOf(error)]);
    throw error;
  }
}

export interface ReadyRender {
  template: unknown;
  data: unknown;
  images: { id: string; data: Uint8Array }[];
  fonts: PreparedRender['fonts'];
  pdfs: PreparedRender['pdfs'];
  /** Skipped HTML features and other notes of an HTML template; empty for a designed one. */
  warnings: PrintWarning[];
}

/**
 * One record ready for the render: an HTML template becomes a v2 template with the data in it,
 * then either kind goes through the preparation stage (adr/0143). Throws `HtmlProblems` or the
 * preparation's `IMAGE_REJECTED`.
 */
export function prepareOne(template: unknown, data: unknown): Promise<ReadyRender> {
  // One budget for the HTML pass and the preparation after it.
  return withFetchBudget(1, () => prepareOneWithin(template, data));
}

async function prepareOneWithin(template: unknown, data: unknown): Promise<ReadyRender> {
  if (!isHtmlDocument(template)) {
    const prepared = await prepareRender(template, [data]);
    return {
      template: prepared.template,
      data: prepared.records[0],
      images: prepared.images,
      fonts: prepared.fonts,
      pdfs: prepared.pdfs,
      warnings: [],
    };
  }
  const html = await htmlToRender(template, data);
  const prepared = await prepareRender(html.template, [null]);
  return {
    template: prepared.template,
    data: null,
    images: [...prepared.images, ...html.images],
    fonts: prepared.fonts,
    pdfs: prepared.pdfs,
    warnings: html.warnings,
  };
}

/** Warnings for a response header: URI-encoded JSON, at most 20 and 4,000 characters. */
export function warningsHeader(warnings: readonly PrintWarning[]): string {
  const list = warnings.slice(0, 20).map(({ code, message }) => ({ code, message }));
  let encoded = encodeURIComponent(JSON.stringify(list));
  while (encoded.length > 4000 && list.length > 0) {
    list.pop();
    encoded = encodeURIComponent(JSON.stringify(list));
  }
  return encoded;
}
