// Renders a published version for the API and the worker: the built-in blocks and the bundled Noto
// fonts, read once per process and kept with their parsed faces (docs/design/backend.md,
// "Generation flow"). The engine never reads the clock: the caller gives `now`.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { JsonValue } from '@pageloom/core';
import { templateToDocx } from '@pageloom/docx';
import {
  createFontCache,
  createLayoutCache,
  createMemoryResources,
  type DesignCheckOptions,
  type EditOptions,
  editPdfFiles,
  type LaidOutDocument,
  layoutDocument,
  type MemoryImage,
  type MemoryPdf,
  type PdfOptions,
  type ResourceProvider,
  renderError,
  type WrittenDocument,
  writeDocument,
} from '@pageloom/engine';
import { type InvoiceLevel, invoiceAttachment, type PdfPermission } from '@pageloom/pdf';
import { builtinPlugins } from '@pageloom/plugins';
import { notoFontsFromDisk } from '@pageloom/print-fonts-noto/server';

type Shared = Pick<PdfOptions, 'plugins' | 'resources' | 'subsetter' | 'fontCache' | 'layoutCache'>;

let shared: Promise<Shared> | undefined;

/** The plugins, fonts and subsetter every render shares: read on first use, then kept. */
export function renderResources(): Promise<Shared> {
  shared ??= (async () => {
    // The fonts of assets/fonts (their manifest), each set as its family for `source: 'builtin'`.
    const noto = notoFontsFromDisk();
    const fonts = await Promise.all(
      noto.faces.map(async (face) => ({
        id: face.file,
        family: face.family,
        weight: face.weight,
        style: face.style,
        scripts: face.scripts,
        data: await noto.load(face),
      })),
    );
    const wasm = createRequire(import.meta.url).resolve('harfbuzzjs/dist/harfbuzz-subset.wasm');
    return {
      plugins: builtinPlugins,
      resources: await createMemoryResources(fonts),
      subsetter: new Uint8Array(await readFile(wasm)),
      // Every bundled face fits; uploaded fonts (3.8) share the same budget.
      fontCache: createFontCache({ limit: 64 * 1024 * 1024 }),
      // Text laid out once is reused, so records that share a template set only what differs (adr/0058).
      layoutCache: createLayoutCache(),
    };
  })();
  // A failed start is tried again next time.
  shared.catch(() => {
    shared = undefined;
  });
  return shared;
}

/** A workspace font face (uploaded or copied from Google Fonts, adr/0144). */
export interface OwnFont {
  id: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  data: Uint8Array;
}

/**
 * The shared fonts with a render's own images and fonts: asset images read by the caller
 * (adr/0142), found by their asset ID, and workspace fonts (adr/0144), used for a template font
 * that is not `builtin` when its family is among them. Without either, the shared provider as it is.
 */
async function withOwn(
  shared: ResourceProvider,
  images: readonly MemoryImage[] | undefined,
  fonts: readonly OwnFont[] | undefined,
  pdfs: readonly MemoryPdf[] | undefined,
): Promise<ResourceProvider> {
  if (!images?.length && !fonts?.length && !pdfs?.length) return shared;
  const own = await createMemoryResources(
    (fonts ?? []).map((font) => ({ ...font, scripts: [] })),
    images ?? [],
    pdfs ?? [],
  );
  const families = new Set((fonts ?? []).map((font) => font.family));
  const hash = `${shared.hash()}+${own.hash()}`;
  return {
    font: (ref, face) =>
      ref.source !== 'builtin' && families.has(ref.family)
        ? own.font(ref, face)
        : shared.font(ref, face),
    fallbackFonts: (script, face, lang) => shared.fallbackFonts(script, face, lang),
    pdfPage: (ref) => own.pdfPage(ref),
    image: (ref) => own.image(ref),
    hash: () => hash,
  };
}

export interface RenderRequest {
  /** Model v2 JSON of a published version. */
  template: unknown;
  data: JsonValue;
  /** The profile the version was published with. */
  profile: string;
  /** The generation time. */
  now: Date;
  /** The document is refused, before any byte is written, past this many pages. */
  maxPages: number;
  /** Called once the document is laid out and accepted, before the first byte. */
  onLaidOut?: (document: LaidOutDocument) => void;
  /** The asset images the template uses, normalized (JPEG or PNG). */
  images?: readonly MemoryImage[] | undefined;
  /** The workspace fonts the template names (adr/0144). */
  fonts?: readonly OwnFont[] | undefined;
  /** The PDF assets section backgrounds name (adr/0146). */
  pdfs?: readonly MemoryPdf[] | undefined;
  /** Post-processing of the file (adr/0148): a password, and PDFs whose pages go before or after. */
  output?: RenderOutput | undefined;
  /** The language to show the template in (adr/0173); else the data's, else its own. */
  language?: string | undefined;
  /** Redaction labels to hide (adr/0216). */
  redact?: readonly string[] | undefined;
}

export interface RenderOutput {
  encryption?: { userPassword?: string; ownerPassword: string; permissions?: PdfPermission[] };
  /** Archival and accessible output (adr/0123, adr/0174), and the title readers show. */
  pdfA?: '2b' | '3b';
  pdfUA?: '1';
  title?: string;
  /** An e-invoice's XML and profile (adr/0175): attached, with PDF/A-3b. */
  invoice?: { xml: Uint8Array; level: InvoiceLevel };
  before?: Uint8Array[];
  after?: Uint8Array[];
}

export type PdfChunkSink = (chunk: Uint8Array) => void | Promise<void>;

/** Writes the PDF to `sink` as it goes. Fails with a `RenderError` before the first byte if it can. */
export async function renderVersion(
  sink: PdfChunkSink,
  {
    template,
    data,
    profile,
    now,
    maxPages,
    onLaidOut,
    images,
    fonts,
    pdfs,
    output,
    language,
    redact,
  }: RenderRequest,
): Promise<WrittenDocument> {
  const options = await renderResources();
  return writeDocument(sink, template, data, {
    ...options,
    // Random keys for each file, so an encrypted file is never byte-identical (adr/0122).
    ...(output?.encryption && { encryption: output.encryption }),
    ...(output?.pdfA && { pdfA: output.pdfA }),
    ...(output?.pdfUA && { pdfUA: output.pdfUA }),
    ...(output?.invoice && {
      invoice: output.invoice.level,
      attachments: [invoiceAttachment(output.invoice.xml, output.invoice.level)],
    }),
    ...(output?.title !== undefined && { metadata: { title: output.title } }),
    ...((output?.before?.length || output?.after?.length) && {
      copied: { before: output.before ?? [], after: output.after ?? [] },
    }),
    resources: await withOwn(options.resources, images, fonts, pdfs),
    profile,
    now,
    ...(language !== undefined && { language }),
    ...(redact !== undefined && { redact }),
    beforeWrite(document, copied) {
      const pages = document.pages.length + copied;
      if (pages > maxPages) {
        throw renderError('render.page_limit', undefined, `${pages} pages; at most ${maxPages}.`);
      }
      onLaidOut?.(document);
    },
  });
}

/** Lays the version out without writing a PDF: the dry run's layout stage (adr/0137). */
export async function layoutVersion({
  template,
  data,
  profile,
  now,
  images,
  fonts,
  pdfs,
  designCheck,
  language,
}: Omit<RenderRequest, 'maxPages' | 'onLaidOut'> & {
  /** Runs the design check too (adr/0161): its results are in `report.design`. */
  designCheck?: DesignCheckOptions;
}): Promise<LaidOutDocument> {
  const { subsetter: _, ...shared } = await renderResources();
  return layoutDocument(template, data, {
    ...shared,
    resources: await withOwn(shared.resources, images, fonts, pdfs),
    profile,
    now,
    ...(designCheck && { designCheck }),
    ...(language !== undefined && { language }),
  });
}

/** Picked, reordered and turned pages of uploaded PDFs as one new file, in memory (adr/0215). */
export async function editFiles(
  files: readonly Uint8Array[],
  options: Omit<EditOptions, 'subsetter'>,
): Promise<{ pages: number; bytes: Uint8Array }> {
  const { subsetter } = await renderResources();
  const chunks: Uint8Array[] = [];
  const { pages } = await editPdfFiles((chunk) => void chunks.push(chunk.slice()), files, {
    ...options,
    subsetter,
  });
  return { pages, bytes: new Uint8Array(await new Blob(chunks).arrayBuffer()) };
}

/** The version filled with data as a Word file (adr/0217); laid out once for sizes and pages. */
export async function docxVersion({
  template,
  data,
  profile,
  now,
  images,
  fonts,
  pdfs,
  language,
  redact,
  title,
}: Omit<RenderRequest, 'maxPages' | 'onLaidOut' | 'output'> & { title?: string }) {
  const { subsetter: _, ...shared } = await renderResources();
  return templateToDocx(template, data, {
    ...shared,
    resources: await withOwn(shared.resources, images, fonts, pdfs),
    profile,
    now,
    ...(language !== undefined && { language }),
    ...(redact !== undefined && { redact }),
    ...(title !== undefined && { title }),
  });
}
