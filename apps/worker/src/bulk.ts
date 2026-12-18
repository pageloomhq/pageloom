// Bulk outputs (build item 3.3, adr/0136): one PDF per record in a zip, or every record's pages in
// one merged PDF. The output is written to a file as it goes, so memory stays flat for a zip.
import type { JsonValue } from '@pageloom/core';
import {
  type MemoryImage,
  type MemoryPdf,
  MOST_COPIED,
  mergePdfFiles,
  RenderError,
} from '@pageloom/engine';
import { Zip, ZipPassThrough } from 'fflate';
import { type RenderPool, RenderTimeout } from './pool';
import { type OwnFont, type RenderOutput, renderResources, renderVersion } from './render';

export type BulkOutput = 'zip' | 'merged';

/** Records one merged file may have until per-record sections (2.7) render them as one document. */
export const MOST_MERGED_RECORDS = MOST_COPIED.files;

export interface BulkRequest {
  template: unknown;
  profile: string;
  now: Date;
  records: readonly JsonValue[];
  output: BulkOutput;
  /** A record field that names each PDF of a zip; else they are numbered. */
  nameField?: string | undefined;
  /** Pages each record may have. */
  maxPages: number;
  /** Called after each record. */
  onProgress?: (done: number) => void | Promise<void>;
  /** Render threads; without, records render one by one on this thread. */
  pool?: RenderPool | undefined;
  /** Names the template for the pool's threads, such as the version's hash. */
  templateKey?: string;
  /** The template's asset images (adr/0142). */
  images?: readonly MemoryImage[] | undefined;
  /** The workspace fonts the template names (adr/0144). */
  fonts?: readonly OwnFont[] | undefined;
  /** The PDF assets section backgrounds name (adr/0146). */
  pdfs?: readonly MemoryPdf[] | undefined;
  /** Post-processing of each record's file (adr/0148); not with a merged output. */
  post?: RenderOutput | undefined;
  /**
   * Each record's own template, data, images and fonts, for templates made per record such as
   * HTML templates (adr/0145); `key` names the template for the pool. A `RenderError` it throws
   * fails that record.
   */
  recordInput?: ((i: number) => Promise<RecordInput>) | undefined;
}

export interface RecordInput {
  key: string;
  template: unknown;
  data: JsonValue;
  images?: readonly MemoryImage[] | undefined;
  fonts?: readonly OwnFont[] | undefined;
  pdfs?: readonly MemoryPdf[] | undefined;
}

export interface BulkResult {
  pages: number;
  bytes: number;
}

/** A record that could not be rendered: which one, and the engine's errors or the time limit. */
export class RecordError extends Error {
  override name = 'RecordError';
  constructor(
    readonly record: number,
    readonly error: RenderError | RenderTimeout,
  ) {
    super(`record ${record + 1}: ${error.message}`);
  }
}

/** A safe, unique entry name for each record. */
export function entryNames(records: readonly JsonValue[], nameField?: string): string[] {
  const taken = new Set<string>();
  return records.map((record, i) => {
    const value =
      nameField && record && typeof record === 'object' && !Array.isArray(record)
        ? record[nameField]
        : undefined;
    const given =
      typeof value === 'string' || typeof value === 'number'
        ? String(value)
            .replace(/[^A-Za-z0-9._-]/g, '-')
            .replace(/^\.+/, '')
            .slice(0, 100)
        : '';
    const base =
      given.length > 0 ? given : String(i + 1).padStart(String(records.length).length, '0');
    let name = `${base}.pdf`;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base}-${n}.pdf`;
    taken.add(name.toLowerCase());
    return name;
  });
}

async function renderRecord(request: BulkRequest, i: number): Promise<Rendered> {
  try {
    const own = request.recordInput ? await request.recordInput(i) : undefined;
    const input: RecordInput = own ?? {
      key: request.templateKey ?? 'template',
      template: request.template,
      data: request.records[i] as JsonValue,
      images: request.images,
      fonts: request.fonts,
      pdfs: request.pdfs,
    };
    if (request.pool) {
      return await request.pool.render({
        templateKey: input.key,
        template: input.template,
        images: input.images,
        fonts: input.fonts,
        pdfs: input.pdfs,
        output: request.post,
        data: input.data,
        profile: request.profile,
        now: request.now,
        maxPages: request.maxPages,
      });
    }
    const chunks: Uint8Array[] = [];
    const written = await renderVersion((chunk) => void chunks.push(chunk.slice()), {
      template: input.template,
      images: input.images,
      fonts: input.fonts,
      pdfs: input.pdfs,
      output: request.post,
      data: input.data,
      profile: request.profile,
      now: request.now,
      maxPages: request.maxPages,
    });
    return { pdf: new Uint8Array(Buffer.concat(chunks)), pages: written.pages.length };
  } catch (error) {
    if (error instanceof RenderError || error instanceof RenderTimeout) {
      throw new RecordError(i, error);
    }
    throw error;
  }
}

interface Rendered {
  pdf: Uint8Array;
  pages: number;
}

/**
 * Each record's PDF, in order: with a pool, a few records ahead render while the earlier ones are
 * written, so memory holds only that window.
 */
async function* inOrder(request: BulkRequest): AsyncGenerator<Rendered> {
  const ahead = request.pool ? request.pool.size * 2 : 1;
  const started: Promise<Rendered>[] = [];
  let next = 0;
  const fill = (upTo: number) => {
    while (next < request.records.length && next < upTo) {
      const promise = renderRecord(request, next);
      // Awaited in order below; a later failure must not go unhandled meanwhile.
      promise.catch(() => {});
      started.push(promise);
      next += 1;
    }
  };
  for (let i = 0; i < request.records.length; i += 1) {
    fill(i + ahead);
    const rendered = await (started[i] as Promise<Rendered>);
    // Let go of it once written.
    delete started[i];
    yield rendered;
  }
}

/** Renders every record and writes the zip or merged PDF to `path`. */
export async function renderBulk(path: string, request: BulkRequest): Promise<BulkResult> {
  const file = Bun.file(path).writer();
  let bytes = 0;
  const write = (chunk: Uint8Array) => {
    bytes += chunk.length;
    file.write(chunk);
  };
  try {
    const pages =
      request.output === 'zip' ? await writeZip(request, write) : await writeMerged(request, write);
    await file.end();
    return { pages, bytes };
  } catch (error) {
    await file.end();
    throw error;
  }
}

async function writeZip(request: BulkRequest, write: (chunk: Uint8Array) => void) {
  const names = entryNames(request.records, request.nameField);
  let failed: Error | undefined;
  const zip = new Zip((error, chunk) => {
    if (error) failed = error;
    else write(chunk);
  });
  let pages = 0;
  let i = 0;
  for await (const rendered of inOrder(request)) {
    pages += rendered.pages;
    // PDFs are compressed already: stored as they are.
    const entry = new ZipPassThrough(names[i] as string);
    entry.mtime = request.now;
    zip.add(entry);
    entry.push(rendered.pdf, true);
    if (failed) throw failed;
    i += 1;
    await request.onProgress?.(i);
  }
  zip.end();
  if (failed) throw failed;
  return pages;
}

async function writeMerged(request: BulkRequest, write: (chunk: Uint8Array) => void) {
  if (request.records.length > MOST_MERGED_RECORDS) {
    throw new RangeError(`at most ${MOST_MERGED_RECORDS} records in one merged file`);
  }
  const files: Uint8Array[] = [];
  for await (const { pdf } of inOrder(request)) {
    files.push(pdf);
    await request.onProgress?.(files.length);
  }
  const { subsetter } = await renderResources();
  const { pages } = await mergePdfFiles(write, files, { subsetter, now: request.now });
  return pages;
}
