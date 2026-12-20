// HTML to PDF: options → @pageloom/html → template → engine → PDF (adr/0091). No layout here.

import { MAX_STEPS, type TemplateDocument } from '@pageloom/core';
import type { DisplayList } from '@pageloom/display-list';
import {
  createFontCache,
  createMemoryResources,
  layoutDocument,
  type MemoryFont,
  mergePdfFiles,
  type Page,
  type PdfOptions,
  RenderError,
  writeDocument,
} from '@pageloom/engine';
import { type HtmlOptions, htmlToTemplate } from '@pageloom/html';
import {
  fontFace,
  invoiceAttachment,
  linearizePdf,
  PdfError,
  type PdfSignature,
  signPdf,
} from '@pageloom/pdf';
import { builtinPlugins } from '@pageloom/plugins';
import { PrintError, type PrintWarning } from './errors';
import { type FontFallbacks, fallbackLoader, withFallbacks } from './fallbacks';
import {
  decodeImages,
  fetchImages,
  type ImageAsset,
  type ImageSources,
  imageSources,
  knownFormat,
} from './images';
import {
  type FontInput,
  type PrintOptions,
  type ResolvedHeaderFooter,
  type ResolvedOptions,
  type ResolvedVariant,
  resolveOptions,
} from './options';
import { fieldsOf } from './placeholders';
import { ENGINE_DISTANCE, withRunning } from './running';
import { applyTemplate, checkData } from './templates';
import { withWatermark } from './watermark';

/** A font the printer always has, such as the faces of `@pageloom/print-fonts-noto`. */
export interface PrinterFont {
  family: string;
  weight?: number;
  style?: 'normal' | 'italic';
  /** Scripts it stands in for when the chosen font lacks them, such as `Latn` or `Arab`. */
  scripts?: MemoryFont['scripts'];
  data: Uint8Array;
}

export interface PrinterSetup {
  /** The content of `harfbuzzjs/dist/harfbuzz-subset.wasm`, which subsets fonts for the PDF. */
  subsetter: Uint8Array;
  /** Fonts for every print, before those a print brings itself. */
  fonts?: readonly PrinterFont[];
  /**
   * Fonts for scripts and families the others lack, such as `notoFonts()` of
   * `@pageloom/print-fonts-noto`; each file is loaded when a print first needs it.
   */
  fallbacks?: FontFallbacks;
}

/** What a print reports once its last byte is written. */
export interface PrintSummary {
  pages: number;
  warnings: PrintWarning[];
  /** Milliseconds. Layout covers paginating; `paginate` is part of it. */
  timings: { parse: number; layout: number; paginate: number; write: number };
}

export interface PrintResult extends PrintSummary {
  pdf: Uint8Array;
  /** SHA-256 of the PDF, in hex. */
  hash: string;
}

/**
 * A print laid out but not written (adr/0112): the display list of each page and the fonts and images
 * they draw with, for a canvas preview that matches the PDF. Plain data, so it crosses to and from a worker.
 */
export interface PrintLayout {
  pages: DisplayList[];
  fonts: { id: string; data: Uint8Array }[];
  images: { id: string; data: Uint8Array }[];
  /** How many `prepend` and `append` files there are: copied into the PDF, not laid out or shown. */
  copiedFiles: { before: number; after: number };
  warnings: PrintWarning[];
}

/** Takes the PDF a piece at a time; a promise holds the print back until it settles. */
export type PrintSink = (chunk: Uint8Array) => void | Promise<void>;

/** A streamed print: the bytes, and the summary once they are all out. */
export interface PrintStream {
  stream: ReadableStream<Uint8Array>;
  /** Settles when the print ends: rejects if it fails, or if the reader cancels before its end. */
  summary: Promise<PrintSummary>;
}

/** What `merge` takes besides the files: the new file's metadata and date. */
export interface MergeOptions {
  metadata?: PrintOptions['metadata'];
  output?: { createdAt?: string | Date };
}

export interface MergeResult {
  pdf: Uint8Array;
  pages: number;
  /** SHA-256 of the PDF, in hex. */
  hash: string;
}

export interface Printer {
  print(options: PrintOptions): Promise<PrintResult>;
  /**
   * One PDF of the pages of `files`, in order, copied as they are: no re-rendering, no header or
   * footer (adr/0104). Links, bookmarks, form fields and tags of the files are not kept.
   */
  merge(files: readonly Uint8Array[], options?: MergeOptions): Promise<MergeResult>;
  /**
   * Writes the PDF to `sink` as pages are written, so memory stays flat. Nothing reaches the sink
   * until the document is laid out and within its limits. Chunks are only valid during the call.
   */
  printTo(options: PrintOptions, sink: PrintSink): Promise<PrintSummary>;
  /** The PDF as a web stream, read at the reader's pace. */
  printStream(options: PrintOptions): PrintStream;
  /** Lays the print out without writing a PDF, for a preview (adr/0112). Same checks and limits. */
  layout(options: PrintOptions): Promise<PrintLayout>;
}

/** Chunks a stream holds before the print waits for its reader. */
const STREAM_CHUNKS = 16;

/** Parsed fonts kept between prints. */
const FONT_CACHE_BYTES = 64 * 1024 * 1024;

const now = () => globalThis.performance.now();

/**
 * A clock that fails the print once `limits.timeoutMs` has passed since `started`. The engine and writer
 * read the clock only for timings, at every stage and section, so this stops a long print between steps
 * without the engine knowing about deadlines. A worker pool also stops a worker that overruns (adr/0132).
 */
function deadlineClock(started: number, timeoutMs: number): () => number {
  return () => {
    const time = now();
    if (time - started > timeoutMs) {
      throw new PrintError('render.timeout', `The print took longer than ${timeoutMs} ms.`);
    }
    return time;
  };
}

/**
 * Signs the file. A certificate or key that cannot be used is a bad option; a timestamp that fails, or
 * a signer whose signature does not verify, fails the signing (adr/0126).
 */
async function signed(pdf: Uint8Array, signature: PdfSignature): Promise<Uint8Array> {
  try {
    return await signPdf(pdf, signature);
  } catch (error) {
    if (!(error instanceof PdfError)) throw error;
    const [field, message] = splitOnce(error.message, ': ');
    if (field === 'signature.certificate' || field === 'signature.key') {
      // A signer callback that signs wrongly is a failure of the signer, not of the options.
      const usable = !message.includes('does not verify') || typeof signature.key !== 'function';
      if (usable) throw new PrintError('print.invalid_options', message, `output.${field}`);
    }
    throw new PrintError('output.signature_failed', error.message);
  }
}

function splitOnce(text: string, separator: string): [string, string] {
  const at = text.indexOf(separator);
  return at < 0 ? ['', text] : [text.slice(0, at), text.slice(at + separator.length)];
}

function joined(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Header and footer HTML takes no table of contents. */
const withoutToc = ({ toc: _, ...rest }: HtmlOptions): HtmlOptions => rest;

/**
 * Options this release does not carry out yet. Those that protect or certify a file fail rather than
 * print without what was asked; the rest are left out with a warning.
 */
function notYet(given: PrintOptions, resolved: ResolvedOptions): PrintWarning[] {
  const refused: [boolean, string][] = [[resolved.page.ranges !== undefined, 'page.ranges']];
  for (const [asked, path] of refused) {
    if (asked) throw new PrintError('print.invalid_options', 'Not supported yet.', path);
  }
  const skipped = [
    ['page.background', given.page?.background],
    ['pageNumbers.start', given.pageNumbers?.start],
    ['images', given.images],
    ['output.compress', given.output?.compress],
    ['output.viewer', given.output?.viewer],
    ['debug', given.debug],
  ] as const;
  return skipped
    .filter(([, value]) => value !== undefined)
    .map(([path]) => ({
      code: 'print.not_supported',
      message: `${path} is not supported yet and is left out.`,
    }));
}

const memoryFont = (font: PrinterFont, id: string): MemoryFont => ({
  id,
  family: font.family,
  weight: font.weight ?? 400,
  style: font.style ?? 'normal',
  scripts: font.scripts ?? [],
  data: font.data,
});

/** A font of the print; what the file says fills in what the option leaves out. */
function ownFont(font: FontInput, i: number): MemoryFont {
  const path = `resources.fonts[${i}]`;
  const data = font instanceof Uint8Array ? font : font.data;
  const given: Partial<Exclude<FontInput, Uint8Array>> = font instanceof Uint8Array ? {} : font;
  const read =
    given.family === undefined || given.weight === undefined ? fontFace(data) : undefined;
  const family = given.family ?? read?.family;
  if (family === undefined) {
    throw new PrintError('print.invalid_options', 'The font file names no family; give one.', path);
  }
  return memoryFont(
    {
      family,
      weight: given.weight ?? read?.weight ?? 400,
      style: given.style ?? read?.style ?? 'normal',
      data,
    },
    `print-${i}`,
  );
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Errors of the engine and the HTML reader with a code of the spec keep it; the rest pass on as they are. */
const TOO_LARGE = new Set([
  'html.too_deep',
  'html.too_complex',
  'template.blocks',
  'template.depth',
  'template.key_length',
  'template.string_length',
]);

function translated(error: unknown): unknown {
  // A file to prepend or append that cannot be copied is a bad option.
  const copied = error instanceof RenderError ? error.errors[0] : undefined;
  if (copied?.path?.startsWith('copied.')) {
    const path = copied.path.replace('copied.before', 'prepend').replace('copied.after', 'append');
    return new PrintError('print.invalid_options', `${copied.code}: ${copied.message}`, path);
  }
  const code =
    error instanceof RenderError
      ? error.errors[0]?.code
      : error instanceof Error && 'code' in error
        ? String(error.code)
        : undefined;
  const kept = ['render.page_limit', 'html.too_large', 'resource.font_missing'] as const;
  const found = kept.find((known) => known === code);
  if (found && error instanceof Error) return new PrintError(found, error.message);
  // Input over a structural limit of the HTML reader or the template is too large, not a server fault.
  if (code !== undefined && TOO_LARGE.has(code) && error instanceof Error) {
    return new PrintError('html.too_large', `${code}: ${error.message}`);
  }
  return error;
}

/**
 * The asset ID of `watermark.image`: `asset:<name>` from `resources.images`, a data URL or a remote URL
 * as for the HTML's images. One that is not found warns, or fails when resources are strict.
 */
function watermarkImage(
  resolved: ResolvedOptions,
  lookup: (src: string) => string | undefined,
  warnings: PrintWarning[],
): string | undefined {
  const src = resolved.watermark?.image;
  if (src === undefined) return undefined;
  if (src.startsWith('asset:')) {
    const name = src.slice('asset:'.length);
    if (Object.hasOwn(resolved.resources.images, name)) return name;
    const message = `The watermark image ${src} is not in resources.images; it is left out.`;
    if (resolved.limits.strictResources) {
      throw new PrintError('resource.image_missing', message, 'watermark.image');
    }
    warnings.push({ code: 'resource.image_missing', message });
    return undefined;
  }
  // A data URL that is not an image, or a remote one not fetched yet, is reported by the lookup.
  return lookup(src);
}

/** Header and footer tags that the placeholders fill, which data templates leave as they are. */
const FIELDS = new Set(['page', 'pages', 'title', 'date', 'url', 'section']);
const isField = (content: string) => FIELDS.has(content) || content.startsWith('date:');

/** The options with `data` applied to the body, header and footer HTML (adr/0106). */
function withData(resolved: ResolvedOptions, warnings: PrintWarning[]): ResolvedOptions {
  if (resolved.data === undefined) return resolved;
  const data = checkData(resolved.data);
  const budget = { steps: MAX_STEPS };
  const shared = {
    data,
    helpers: resolved.helpers,
    warnings,
    budget,
    maxLength: resolved.limits.maxHtmlBytes,
  };
  const running = <T extends ResolvedHeaderFooter | null>(part: T, where: string): T =>
    part && {
      ...part,
      html: applyTemplate(part.html, { ...shared, where, keep: isField, leaveMissing: true }),
    };
  const variant = (found: ResolvedVariant | undefined, name: string) =>
    found && {
      ...(found.header !== undefined && { header: running(found.header, `${name}.header.html`) }),
      ...(found.footer !== undefined && { footer: running(found.footer, `${name}.footer.html`) }),
    };
  const firstPage = variant(resolved.firstPage, 'firstPage');
  const evenPages = variant(resolved.evenPages, 'evenPages');
  const lastPage = variant(resolved.lastPage, 'lastPage');
  return {
    ...resolved,
    html: applyTemplate(resolved.html, { ...shared, where: 'html' }),
    header: running(resolved.header, 'header.html'),
    footer: running(resolved.footer, 'footer.html'),
    ...(firstPage && { firstPage }),
    ...(evenPages && { evenPages }),
    ...(lastPage && { lastPage }),
  };
}

/** A header or footer taller than its room: an automatic one pushes the body, a fixed one overflows. */
function runningWarnings(
  pages: readonly Page[],
  template: TemplateDocument,
  resolved: ResolvedOptions,
  given: PrintOptions,
): PrintWarning[] {
  const margins = template.sections[0]?.page.margins;
  const warnings: PrintWarning[] = [];
  for (const kind of ['header', 'footer'] as const) {
    const parts = [
      given[kind] === undefined ? null : resolved[kind],
      resolved.firstPage?.[kind],
      resolved.evenPages?.[kind],
      resolved.lastPage?.[kind],
    ].filter((part): part is ResolvedHeaderFooter => part !== null && part !== undefined);
    if (parts.length === 0 || !margins) continue;
    const tallest = Math.max(0, ...pages.map((page) => page[kind]?.height ?? 0));
    const distance = parts.find((part) => part.distance !== undefined)?.distance ?? ENGINE_DISTANCE;
    const fixed = parts.every((part) => part.height !== 'auto');
    const room = fixed
      ? Math.max(...parts.map((part) => (part.height === 'auto' ? 0 : part.height)))
      : (kind === 'header' ? margins.top : margins.bottom) - distance;
    if (tallest > room + 0.01) {
      const what = fixed ? 'overlaps the body' : 'pushes the body away from the edge';
      warnings.push({
        code: `print.${kind}_too_tall`,
        message: `The ${kind} is ${tallest.toFixed(1)}pt tall, more than the ${room.toFixed(1)}pt it has, so it ${what}.`,
      });
    }
  }
  return warnings;
}

/** The template a print lays out, with the options resolved and the warnings so far. No fonts are read. */
export function printTemplate(
  options: PrintOptions,
  /** Families the printer always has, which `font-family` may choose as well as the print's own. */
  families: readonly string[] = [],
  /** Bytes of remote images, by absolute URL, fetched after an earlier pass listed them. */
  fetched: ReadonlyMap<string, Uint8Array> = new Map(),
  /** PNG files of images the decoders converted after an earlier pass listed them (adr/0108). */
  decoded: ReadonlyMap<string, Uint8Array | null> = new Map(),
): {
  resolved: ResolvedOptions;
  template: TemplateDocument;
  warnings: PrintWarning[];
  /** Images from data URLs and fetches, by the asset IDs the template uses. */
  images: ImageAsset[];
  /** Remote images the HTML asked for that `fetched` does not have. */
  remote: string[];
  /** Images a decoder reads that `decoded` does not have yet. */
  undecoded: ImageSources['undecoded'];
  /** The print's own fonts, named from their files where the options do not name them. */
  fonts: MemoryFont[];
} {
  const given = resolveOptions(options);
  const warnings = notYet(options, given);
  const resolved = withData(given, warnings);
  const fonts = resolved.resources.fonts.map(ownFont);
  const htmlBytes = new TextEncoder().encode(resolved.html).length;
  if (htmlBytes > resolved.limits.maxHtmlBytes) {
    throw new PrintError(
      'html.too_large',
      `The HTML is ${htmlBytes} bytes, over the limit of ${resolved.limits.maxHtmlBytes}.`,
    );
  }

  // Options win over the document's @page rules, which win over the defaults (spec, section 3).
  const page = options.page ?? {};
  const sources = imageSources({
    ...(resolved.baseUrl !== undefined && { baseUrl: resolved.baseUrl }),
    fetched,
    decoded,
    decoders: resolved.resources.decoders,
    taken: new Set(Object.keys(resolved.resources.images)),
    strict: resolved.limits.strictResources,
    warnings,
  });
  const htmlOptions: HtmlOptions = {
    css: resolved.css,
    images: sources.lookup,
    bookmarks: resolved.bookmarks,
    ...(resolved.toc?.enabled && {
      toc: {
        levels: resolved.toc.levels,
        position: resolved.toc.position,
        ...(resolved.toc.title !== undefined && { title: resolved.toc.title }),
      },
    }),
    fonts: [...new Set([...families, ...fonts.map((font) => font.family)])],
    math: { latexDelimiters: resolved.math.latexDelimiters },
    page: {
      ...(page.size !== undefined && { size: resolved.page.size }),
      ...(page.orientation !== undefined && { orientation: resolved.page.orientation }),
      ...(page.margins !== undefined && { margins: resolved.page.margins }),
      ...(resolved.page.mirrorMargins && { mirrored: true }),
      ...(resolved.page.bleed !== undefined && { bleed: resolved.page.bleed }),
      ...(resolved.page.cropMarks !== undefined && { cropMarks: resolved.page.cropMarks }),
    },
  };
  let parsed: ReturnType<typeof htmlToTemplate>;
  try {
    parsed = htmlToTemplate(resolved.html, htmlOptions);
  } catch (error) {
    throw translated(error);
  }
  for (const item of parsed.unsupported) {
    warnings.push({ code: 'html.unsupported', message: `${item} is not supported.` });
  }
  const missing = new Set<string>();
  const template = withRunning(
    withWatermark(parsed.template, resolved, watermarkImage(resolved, sources.lookup, warnings)),
    resolved,
    options,
    { ...withoutToc(htmlOptions), css: [], bookmarks: [], fields: fieldsOf(resolved, missing) },
    warnings,
  );
  for (const name of missing) {
    warnings.push({
      code: 'print.missing_value',
      message: `{{${name}}} has no value; it is left empty.`,
    });
  }
  return {
    resolved,
    template,
    warnings,
    fonts,
    images: sources.images,
    remote: sources.remote,
    undecoded: sources.undecoded,
  };
}

/** A printer with the subsetter and fonts every print shares, and caches kept between prints. */
export function createPrinter(setup: PrinterSetup): Printer {
  if (!(setup.subsetter instanceof Uint8Array)) {
    throw new PrintError(
      'print.invalid_options',
      'Must be the subsetter WebAssembly.',
      'subsetter',
    );
  }
  const shared = (setup.fonts ?? []).map((font, i) => memoryFont(font, `printer-${i}`));
  const fontCache = createFontCache({ limit: FONT_CACHE_BYTES });
  const { fallbacks } = setup;
  const loadFallback = fallbacks && fallbackLoader(fallbacks);

  /** Everything a print needs before layout: options checked, images loaded, the template assembled. */
  async function prepare(options: PrintOptions) {
    const started = now();
    const families = [
      ...new Set([
        ...shared.map((font) => font.family),
        ...(setup.fallbacks?.faces.map((face) => face.family) ?? []),
      ]),
    ];
    let printed = printTemplate(options, families);
    // Remote images load, and other formats are converted, between passes: a pass lists them, the
    // next uses them. A converted remote image is listed only once it is fetched, so three passes.
    const loadWarnings: PrintWarning[] = [];
    let fetched = new Map<string, Uint8Array>();
    let decoded = new Map<string, Uint8Array | null>();
    const strict = printed.resolved.limits.strictResources;
    if (printed.remote.length > 0) {
      fetched = await fetchImages(
        printed.remote,
        printed.resolved.resources.fetch,
        strict,
        loadWarnings,
      );
      printed = printTemplate(options, families, fetched);
    }
    if (printed.undecoded.length > 0) {
      decoded = await decodeImages(printed.undecoded, strict, loadWarnings);
      printed = printTemplate(options, families, fetched, decoded);
    }
    printed.warnings.push(...loadWarnings);
    const { resolved, template, warnings, fonts: own } = printed;
    // The caller's own images in other formats are converted too; theirs fail the print if they cannot be.
    const assets = await decodeImages(
      Object.entries(resolved.resources.images).flatMap(([id, data]) => {
        const decoder = knownFormat(data)
          ? undefined
          : resolved.resources.decoders.find((one) => one.matches(data));
        return decoder ? [{ key: id, data, decoder }] : [];
      }),
      true,
      warnings,
    );
    const parse = now() - started;

    const images = [
      ...Object.entries(resolved.resources.images).map(([id, data]) => ({
        id,
        data: assets.get(id) ?? data,
      })),
      ...printed.images,
    ];
    const fonts = [...own, ...shared];
    const { title, author, subject, keywords, creator, language } = resolved.metadata;
    const pdfOptions: PdfOptions = {
      plugins: builtinPlugins,
      resources:
        fallbacks && loadFallback
          ? withFallbacks(await createMemoryResources(fonts, images), fallbacks, loadFallback)
          : await createMemoryResources(fonts, images),
      fontCache,
      // Only a family the caller names: the default is whatever math font the resources list.
      ...(options.math?.font !== undefined && { mathFont: resolved.math.font }),
      subsetter: setup.subsetter,
      tagged: resolved.output.tagged,
      clock: deadlineClock(started, resolved.limits.timeoutMs),
      ...(resolved.output.createdAt !== undefined && {
        now: new Date(resolved.output.createdAt),
      }),
      metadata: {
        ...(title !== undefined && { title }),
        ...(author !== undefined && { author }),
        ...(subject !== undefined && { subject }),
        ...(keywords !== undefined && { keywords }),
        ...(creator !== undefined && { creator }),
        ...(language !== undefined && { language }),
      },
      ...((resolved.attachments.length > 0 || resolved.output.invoice) && {
        attachments: [
          ...resolved.attachments.map(({ name, data, mime, relationship }) => ({
            name,
            data,
            mime,
            ...(relationship !== undefined && { relationship }),
          })),
          // The invoice's XML (adr/0175).
          ...(resolved.output.invoice
            ? [invoiceAttachment(resolved.output.invoice.xml, resolved.output.invoice.profile)]
            : []),
        ],
      }),
      ...(resolved.output.invoice && { invoice: resolved.output.invoice.profile }),
      // Their pages are copied as they are: no header, footer, watermark or page number (adr/0103).
      copied: { before: resolved.prepend, after: resolved.append },
      ...(resolved.output.pdfA !== false && { pdfA: resolved.output.pdfA }),
      ...(resolved.output.pdfUA !== false && { pdfUA: resolved.output.pdfUA }),
      ...(resolved.output.color === 'cmyk' && { color: 'cmyk' as const }),
      // Random keys for each file, so encrypted output is not byte-identical (adr/0122).
      ...(resolved.output.password && {
        encryption: {
          ...(resolved.output.password.user !== undefined && {
            userPassword: resolved.output.password.user,
          }),
          ownerPassword: resolved.output.password.owner,
          permissions: resolved.output.password.permissions,
        },
      }),
    };
    pdfOptions.clock?.();
    return { started, parse, resolved, template, warnings, pdfOptions };
  }

  async function printTo(options: PrintOptions, sink: PrintSink): Promise<PrintSummary> {
    const { started, parse, resolved, template, warnings, pdfOptions } = await prepare(options);
    const writing = now();
    const signature = resolved.output.signature;
    const linearized = resolved.output.linearized;
    // A signature covers the whole file and linearizing rewrites it, so such a file is kept until it
    // is finished (adr/0126, adr/0127).
    const held: Uint8Array[] = [];
    let document: Awaited<ReturnType<typeof writeDocument>>;
    try {
      document = await writeDocument(
        signature || linearized ? (chunk) => void held.push(chunk.slice()) : sink,
        template,
        {},
        {
          ...pdfOptions,
          beforeWrite: ({ pages }, copied) => {
            const total = pages.length + copied;
            if (total > resolved.limits.maxPages) {
              throw new PrintError(
                'render.page_limit',
                `The document has ${total} pages, over the limit of ${resolved.limits.maxPages}.`,
              );
            }
          },
        },
      );
      if (linearized) await sink(linearizePdf(joined(held)));
      if (signature) {
        const { certificate, key, reason, timestamp } = signature;
        await sink(
          await signed(joined(held), {
            certificate,
            key,
            ...(reason !== undefined && { reason }),
            ...(timestamp !== undefined && { timestamp }),
            ...(resolved.output.createdAt !== undefined && {
              signedAt: new Date(resolved.output.createdAt),
            }),
          }),
        );
      }
    } catch (error) {
      throw error instanceof PrintError ? error : translated(error);
    }
    const pages = document.pages.length + document.copied.before + document.copied.after;
    warnings.push(...runningWarnings(document.pages, template, resolved, options));
    const stages = document.report.timings ?? {};
    const layout = (stages.resolve ?? 0) + (stages.layout ?? 0) + (stages.paginate ?? 0);
    for (const warning of document.warnings) {
      warnings.push({ code: warning.code, message: warning.message });
    }
    return {
      pages,
      warnings,
      timings: {
        parse,
        layout,
        paginate: stages.paginate ?? 0,
        write: Math.max(0, now() - writing - layout),
      },
    };
  }

  async function layout(options: PrintOptions): Promise<PrintLayout> {
    const { resolved, template, warnings, pdfOptions } = await prepare(options);
    const copied = { before: resolved.prepend.length, after: resolved.append.length };
    let laid: Awaited<ReturnType<typeof layoutDocument>>;
    try {
      laid = await layoutDocument(template, {}, pdfOptions);
    } catch (error) {
      throw error instanceof PrintError ? error : translated(error);
    }
    if (laid.pages.length > resolved.limits.maxPages) {
      throw new PrintError(
        'render.page_limit',
        `The document has ${laid.pages.length} pages, over the limit of ${resolved.limits.maxPages}.`,
      );
    }
    warnings.push(...runningWarnings(laid.pages, template, resolved, options));
    for (const warning of laid.warnings) {
      warnings.push({ code: warning.code, message: warning.message });
    }
    if (copied.before + copied.after > 0) {
      warnings.push({
        code: 'print.not_supported',
        message: 'Pages of prepend and append are in the PDF only, not in the preview.',
      });
    }
    return {
      pages: laid.displayLists,
      fonts: laid.fonts.map(({ id, data }) => ({ id, data })),
      images: laid.images.map(({ id, data }) => ({ id, data })),
      copiedFiles: copied,
      warnings,
    };
  }

  return {
    printTo,
    layout,
    async merge(files, options = {}) {
      if (!Array.isArray(files) || files.length === 0) {
        throw new PrintError('print.invalid_options', 'Give at least one PDF.', 'files');
      }
      for (const [i, file] of files.entries()) {
        if (!(file instanceof Uint8Array)) {
          throw new PrintError(
            'print.invalid_options',
            'Must be the bytes of a PDF.',
            `files[${i}]`,
          );
        }
      }
      // The same checks as a print's, so the same metadata and dates are accepted.
      const resolved = resolveOptions({
        html: '',
        ...(options.metadata !== undefined && { metadata: options.metadata }),
        ...(options.output?.createdAt !== undefined && {
          output: { createdAt: options.output.createdAt },
        }),
      });
      const { title, author, subject, keywords, creator, language } = resolved.metadata;
      const chunks: Uint8Array[] = [];
      let pages: number;
      try {
        ({ pages } = await mergePdfFiles((chunk) => void chunks.push(chunk.slice()), files, {
          subsetter: setup.subsetter,
          ...(resolved.output.createdAt !== undefined && {
            now: new Date(resolved.output.createdAt),
          }),
          metadata: {
            ...(title !== undefined && { title }),
            ...(author !== undefined && { author }),
            ...(subject !== undefined && { subject }),
            ...(keywords !== undefined && { keywords }),
            ...(creator !== undefined && { creator }),
            ...(language !== undefined && { language }),
          },
        }));
      } catch (error) {
        // A file that cannot be copied is a bad argument, named by its place in `files`.
        const first = error instanceof RenderError ? error.errors[0] : undefined;
        if (first?.path?.startsWith('copied.before')) {
          const path = first.path.replace('copied.before', 'files');
          throw new PrintError('print.invalid_options', `${first.code}: ${first.message}`, path);
        }
        throw error;
      }
      const pdf = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        pdf.set(chunk, at);
        at += chunk.length;
      }
      return { pdf, pages, hash: await sha256(pdf) };
    },
    async print(options) {
      const chunks: Uint8Array[] = [];
      const summary = await printTo(options, (chunk) => void chunks.push(chunk.slice()));
      const pdf = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        pdf.set(chunk, at);
        at += chunk.length;
      }
      return { ...summary, pdf, hash: await sha256(pdf) };
    },
    printStream(options) {
      let resume: (() => void) | undefined;
      let cancelled: unknown;
      let settle!: { resolve: (s: PrintSummary) => void; reject: (e: unknown) => void };
      const summary = new Promise<PrintSummary>((resolve, reject) => {
        settle = { resolve, reject };
      });
      // Read or not, a failed print must not be an unhandled rejection.
      summary.catch(() => {});
      const stream = new ReadableStream<Uint8Array>(
        {
          start(controller) {
            printTo(options, async (chunk) => {
              if (cancelled !== undefined)
                throw new PrintError('print.cancelled', 'The reader cancelled.');
              controller.enqueue(chunk.slice());
              while ((controller.desiredSize ?? 1) <= 0 && cancelled === undefined) {
                await new Promise<void>((wake) => {
                  resume = wake;
                });
              }
            }).then(
              (done) => {
                if (cancelled === undefined) controller.close();
                settle.resolve(done);
              },
              (error) => {
                if (cancelled === undefined) controller.error(error);
                settle.reject(error);
              },
            );
          },
          pull() {
            resume?.();
            resume = undefined;
          },
          cancel(reason) {
            cancelled = reason ?? 'cancelled';
            resume?.();
            resume = undefined;
          },
        },
        { highWaterMark: STREAM_CHUNKS },
      );
      return { stream, summary };
    },
  };
}
