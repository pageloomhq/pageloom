import {
  type DataSchemaNode,
  type JsonValue,
  type PageloomError,
  validateData,
} from '@pageloom/core';
import { RenderError } from '@pageloom/engine';
import { checkUrl, safeFetch } from '@pageloom/net';
import { checkSigner, invoiceLevelOf, type PdfSignature, signPdf } from '@pageloom/pdf';
import type { RenderOutput } from '@pageloom/worker/render';
import { docxVersion, layoutVersion, renderVersion } from '@pageloom/worker/render';
import { type Stamp, withStamp, withTestMark } from '@pageloom/worker/test-mark';
import { logger, type Static, withTenant } from 'temenos';
import { isTest, pinned } from '../../common/api-key';
import { HtmlProblems, prepareOne, type ReadyRender, warningsHeader } from '../../common/html';
import { pagesMade, refunds, refused, renderSeconds } from '../../common/metrics';
import { assertActive } from '../../common/suspension';
import { env } from '../../config/env';
import { archiveDays, archiveService } from '../archive/archive.service';
import { assetsService } from '../assets/assets.service';
import { creditsService, refundSoon } from '../credits/credits.service';
import { templatesService } from '../templates/templates.service';
import {
  type DocxBody,
  type GenerateBody,
  GenerateError,
  type PdfPost,
  type ValidateBody,
  type Validation,
} from './generate.schema';

/** The data stage: every problem of `data` against the version's data schema. */
export function dataErrors(template: unknown, data: unknown): PageloomError[] {
  const schema = (template as { dataSchema?: DataSchemaNode }).dataSchema;
  return validateData(schema, data).errors;
}

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

/**
 * What a direct generation is charged under: its Idempotency-Key and the request it came with, so
 * a retry is not charged again and a key cannot be reused for another request (adr/0150). Both are
 * hashed: the source holds only hex, never LIKE wildcards.
 */
export function generateSource(
  idempotencyKey: string | undefined,
  request: unknown = null,
): { source: string; keyPrefix?: string } {
  if (!idempotencyKey) return { source: `generate:${Bun.randomUUIDv7()}` };
  const keyPrefix = `generate:key:${sha256(idempotencyKey)}:`;
  return { source: `${keyPrefix}${sha256(JSON.stringify(request)).slice(0, 32)}`, keyPrefix };
}

/** Test keys make Word files this short: a Word file carries no test mark (adr/0217). */
export const DOCX_TEST_PAGES = 3;

/** `safeFileName` for a Word file. */
export function docxFileName(name: string | undefined): string {
  return `${safeFileName(name?.replace(/\.docx$/i, '')).slice(0, -4)}.docx`;
}

/** A file name safe for Content-Disposition. */
export function safeFileName(name: string | undefined): string {
  const base = (name ?? 'document').replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
  const named = base.length > 0 ? base : 'document';
  return named.toLowerCase().endsWith('.pdf') ? named : `${named}.pdf`;
}

/** The problems of an HTML document as engine-style errors. */
export const htmlErrors = (error: HtmlProblems): PageloomError[] =>
  error.problems.map((problem) => ({ ...problem, stage: 'render' }) as PageloomError);

/** `prepareOne` with an HTML problem as the API's 422. */
export async function ready(template: unknown, data: unknown): Promise<ReadyRender> {
  try {
    return await prepareOne(template, data);
  } catch (error) {
    if (!(error instanceof HtmlProblems)) throw error;
    refused.inc({ code: 'RENDER_FAILED' });
    throw GenerateError.RENDER_FAILED(error.message, { details: { errors: htmlErrors(error) } });
  }
}

/** A render failure from before the first byte, as the API's 422 with every engine error. */
function failed(error: unknown): never {
  if (error instanceof RenderError) {
    refused.inc({ code: 'RENDER_FAILED' });
    throw GenerateError.RENDER_FAILED(error.errors[0]?.message, {
      details: { errors: error.errors },
    });
  }
  throw error;
}

/**
 * Post-processing (adr/0148): the PDF assets to copy before and after, the password, and the
 * watermark. A prepend or append that is not a PDF of this workspace is a 422 before any charge.
 */
export async function postProcessing(
  pdf: Static<typeof PdfPost> | undefined,
  fileName?: string,
): Promise<{ output?: RenderOutput; stamp?: Stamp; signature?: Signing }> {
  if (!pdf) return {};
  const read = async (ids: string[] | undefined, where: string) => {
    const files: Uint8Array[] = [];
    for (const [i, id] of (ids ?? []).entries()) {
      let file: Awaited<ReturnType<typeof assetsService.bytesOf>>;
      try {
        file = await assetsService.bytesOf(id);
      } catch {
        throw GenerateError.OUTPUT_INVALID(`${where}[${i}]: no such asset.`);
      }
      if (file.kind !== 'pdf') throw GenerateError.OUTPUT_INVALID(`${where}[${i}]: not a PDF.`);
      files.push(file.data);
    }
    return files;
  };
  // An e-invoice is PDF/A-3b, with the profile its XML names (adr/0175).
  let invoice: RenderOutput['invoice'];
  if (pdf.invoice) {
    const head = pdf.invoice.xml.slice(0, 8192);
    if (!head.includes('CrossIndustryInvoice')) {
      throw GenerateError.OUTPUT_INVALID('pdf.invoice.xml: needs the CII XML of the invoice.');
    }
    const named = invoiceLevelOf(head);
    const level = pdf.invoice.profile ?? named;
    if (level === undefined) {
      throw GenerateError.OUTPUT_INVALID('pdf.invoice.profile: the XML names no profile.');
    }
    if (named !== undefined && named !== level) {
      throw GenerateError.OUTPUT_INVALID(`pdf.invoice.profile: the XML says ${named}.`);
    }
    if (pdf.pdfA === '2b') {
      throw GenerateError.OUTPUT_INVALID('pdf.pdfA: an e-invoice is a PDF/A-3b file.');
    }
    invoice = { xml: new TextEncoder().encode(pdf.invoice.xml), level };
  }
  const pdfA = pdf.pdfA ?? (invoice ? '3b' : undefined);
  // What PDF/A cannot hold is refused before any charge (adr/0123).
  if (pdfA !== undefined) {
    if (pdf.password)
      throw GenerateError.OUTPUT_INVALID('pdf.password: a PDF/A file cannot be encrypted.');
    if ((pdf.prepend?.length ?? 0) + (pdf.append?.length ?? 0) > 0) {
      throw GenerateError.OUTPUT_INVALID('pdf.prepend, pdf.append: not with pdf.pdfA.');
    }
  }
  const signature = pdf.signature ? await signing(pdf.signature) : undefined;
  if (signature && pdf.password) {
    throw GenerateError.OUTPUT_INVALID('pdf.signature: not with pdf.password.');
  }
  const before = await read(pdf.prepend, 'pdf.prepend');
  const after = await read(pdf.append, 'pdf.append');
  // An accessible file needs a title: the file's name unless one is given (adr/0174).
  const title =
    pdf.title ?? (pdf.pdfUA ? fileName?.replace(/\.pdf$/i, '') || undefined : undefined);
  const output: RenderOutput = {
    ...(before.length > 0 && { before }),
    ...(after.length > 0 && { after }),
    ...(pdfA !== undefined && { pdfA }),
    ...(invoice && { invoice }),
    ...(pdf.pdfUA !== undefined && { pdfUA: pdf.pdfUA }),
    ...(title !== undefined && { title }),
    ...(pdf.password && {
      encryption: {
        ...(pdf.password.user !== undefined && { userPassword: pdf.password.user }),
        ownerPassword: pdf.password.owner,
        ...(pdf.password.permissions && { permissions: pdf.password.permissions }),
      },
    }),
  };
  return {
    ...(Object.keys(output).length > 0 && { output }),
    ...(pdf.watermark && { stamp: pdf.watermark }),
    ...(signature && { signature }),
  };
}

/** A checked signer, ready to sign the finished file (adr/0177). */
export type Signing = Omit<PdfSignature, 'signedAt'>;

const TIMESTAMP_BYTES = 64 * 1024;
const encode = (text: string) => new TextEncoder().encode(text);

/** The signer is read and tried, and the timestamp URL checked, before anything is charged. */
async function signing(
  options: NonNullable<Static<typeof PdfPost>['signature']>,
): Promise<Signing> {
  const certificate = encode(options.certificate);
  const key = encode(options.privateKey);
  try {
    await checkSigner(certificate, key);
  } catch (error) {
    // The message names what is wrong with the key, never the key itself.
    const message = error instanceof Error ? error.message : 'the signer could not be used';
    throw GenerateError.OUTPUT_INVALID(`pdf.signature: ${message}.`);
  }
  const url = options.timestampUrl;
  if (url !== undefined) {
    try {
      const { url: parsed } = await checkUrl(url, { allowPrivate: env.ASSET_ALLOW_PRIVATE });
      if (parsed.protocol !== 'https:' && !env.ASSET_ALLOW_PRIVATE) throw new Error('https only');
    } catch {
      throw GenerateError.OUTPUT_INVALID(
        'pdf.signature.timestampUrl: needs a public https address.',
      );
    }
  }
  return {
    certificate,
    key,
    ...(options.reason !== undefined && { reason: options.reason }),
    ...(options.location !== undefined && { location: options.location }),
    ...(options.field !== undefined && { field: options.field }),
    ...(url !== undefined && { timestamp: (request) => askTimestamp(url, request) }),
  };
}

/** One RFC 3161 request through the SSRF-safe fetcher. */
async function askTimestamp(url: string, request: Uint8Array): Promise<Uint8Array> {
  let response: Awaited<ReturnType<typeof safeFetch>>;
  try {
    response = await safeFetch(url, {
      method: 'POST',
      body: request,
      headers: {
        'content-type': 'application/timestamp-query',
        accept: 'application/timestamp-reply',
        'user-agent': 'pageloom-fetcher/1.0',
      },
      maxBytes: TIMESTAMP_BYTES,
      timeoutMs: 10_000,
      allowPrivate: env.ASSET_ALLOW_PRIVATE,
    });
  } catch {
    throw new TimestampFailure('the authority could not be reached');
  }
  if (response.status !== 200)
    throw new TimestampFailure(`the authority answered ${response.status}`);
  return response.body;
}

class TimestampFailure extends Error {}

/** Signs the finished file; a failure is the API's error, after which the caller refunds. */
async function signFile(bytes: Uint8Array, signature: Signing, now: Date): Promise<Uint8Array> {
  try {
    return await signPdf(bytes, { ...signature, signedAt: now });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'signing failed';
    if (error instanceof TimestampFailure || message.startsWith('signature.timestamp')) {
      throw GenerateError.TIMESTAMP_FAILED(`pdf.signature.timestampUrl: ${message}.`);
    }
    throw GenerateError.OUTPUT_INVALID(`pdf.signature: ${message}.`);
  }
}

export interface StreamInput {
  workspaceId: string;
  prepared: ReadyRender;
  profile: string;
  test: boolean;
  fileName: string | undefined;
  templateId?: string | undefined;
  version?: number | undefined;
  idempotencyKey: string | undefined;
  /** What the key is bound to: the route and its body. */
  request: unknown;
  pdf?: Static<typeof PdfPost> | undefined;
  /** The language to show the template in (adr/0173). */
  language?: string | undefined;
  /** Redaction labels to hide (adr/0216). */
  redact?: readonly string[] | undefined;
  /** Where the PDF came from, for the archive (adr/0187). */
  source?: 'generate' | 'form' | 'html';
}

async function streamPdf({
  workspaceId,
  prepared,
  profile,
  test,
  fileName,
  templateId,
  version,
  idempotencyKey,
  request,
  pdf,
  language,
  redact,
  source = 'generate',
}: StreamInput): Promise<Response> {
  await assertActive(workspaceId);
  const post = await postProcessing(pdf, fileName);
  // A workspace with an archive keeps every live PDF: it is held whole and archived before it is
  // sent, so a PDF that was sent is always in the archive (adr/0187). Test PDFs are not kept.
  const days = test ? null : await withTenant(workspaceId, archiveDays);
  const whole = Boolean(post.signature) || days !== null;
  const stamped = post.stamp ? withStamp(prepared.template, post.stamp) : prepared.template;
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const laidOut = Promise.withResolvers<number>();
  // A client that goes away does not stop the render: the PDF is finished and charged, so a cut
  // connection is never a free document; a retry with the same Idempotency-Key replays it free
  // (adr/0150). Only an engine failure gives the credits back.
  let gone = false;
  // A signed file is kept whole until it is signed: the signature covers every byte (adr/0177).
  const kept: Uint8Array[] = [];
  const now = new Date();
  const started = performance.now();
  const written = renderVersion(
    async (chunk) => {
      if (whole) {
        kept.push(chunk.slice());
        return;
      }
      if (gone) return;
      try {
        await writer.ready;
        // The writer reuses its buffer.
        await writer.write(chunk.slice());
      } catch {
        gone = true;
      }
    },
    {
      // A test key's PDF is free and marked on every page (adr/0141).
      template: test ? withTestMark(stamped) : stamped,
      data: prepared.data as JsonValue,
      output: post.output,
      profile,
      now,
      maxPages: env.GENERATE_MAX_PAGES,
      images: prepared.images,
      fonts: prepared.fonts,
      pdfs: prepared.pdfs,
      onLaidOut: (document) => laidOut.resolve(document.pages.length),
      language,
      redact,
    },
  );
  written.catch((error) => {
    laidOut.reject(error);
    // After the first byte the client sees a cut-off download.
    writer.abort(error).catch(() => {});
  });
  const pages = await laidOut.promise.catch(failed);
  let held: Awaited<ReturnType<typeof creditsService.hold>>;
  const about = {
    ...(templateId !== undefined && { templateId }),
    ...(version !== undefined && { version }),
  };
  try {
    const { source, keyPrefix } = generateSource(idempotencyKey, request);
    held = test
      ? { source, charged: false }
      : await creditsService.hold({ source, pages, ...about }, { keyPrefix });
  } catch (error) {
    writer.abort(error).catch(() => {});
    written.catch(() => {});
    throw error;
  }
  const charge = { source: held.source, pages, ...about, test };
  // Figures for /metrics (adr/0213): the render's time and pages when it finishes, a refund when not.
  written.then(
    () => {
      renderSeconds.observe((performance.now() - started) / 1000, { kind: source });
      pagesMade.inc({ kind: source, mode: test ? 'test' : 'live' }, pages);
    },
    () => {
      if (held.charged) refunds.inc({ kind: source });
    },
  );
  const headers = {
    'content-type': 'application/pdf',
    'content-disposition': `attachment; filename="${safeFileName(fileName)}"`,
    'x-pageloom-pages': String(pages),
    ...(version !== undefined && { 'x-pageloom-version': String(version) }),
    ...(prepared.warnings.length > 0 && {
      'x-pageloom-warnings': warningsHeader(prepared.warnings),
    }),
  };
  if (whole) {
    let signed: Uint8Array;
    try {
      await written;
      signed = Bun.concatArrayBuffers(kept, Infinity, true);
      if (post.signature) signed = await signFile(signed, post.signature, now);
      if (days !== null) {
        const file = signed;
        await withTenant(workspaceId, () =>
          archiveService.keep({
            file,
            contentType: 'application/pdf',
            fileName: safeFileName(fileName),
            pages,
            days,
            source,
            sourceId: held.source,
            templateId,
            version,
            reference: pdf?.archiveReference,
            now,
          }),
        ).catch((error) => {
          logger.error('generate: archiving failed', { error: messageOf(error) });
          throw GenerateError.ARCHIVE_FAILED();
        });
      }
    } catch (error) {
      writer.abort(error).catch(() => {});
      // Not made: the credits go back, and an engine error is the usual 422.
      if (held.charged) await withTenant(workspaceId, () => refundSoon(held.source));
      if (error instanceof RenderError) return failed(error);
      throw error;
    }
    // The credits were taken by the hold; usage is the record of it, and its failure does not keep
    // a made and paid-for PDF from its caller.
    await withTenant(workspaceId, () => creditsService.record(charge, { debit: false })).catch(
      (error) => logger.error('generate: recording usage failed', { error: messageOf(error) }),
    );
    return new Response(signed, { headers });
  }
  written
    .then(
      () =>
        Promise.all([
          gone ? undefined : writer.close().catch(() => {}),
          withTenant(workspaceId, () => creditsService.record(charge, { debit: false })),
        ]),
      // Not finished (an engine error): the credits go back.
      () => (held.charged ? withTenant(workspaceId, () => refundSoon(held.source)) : undefined),
    )
    .catch((error) =>
      logger.error('generate: recording the outcome failed', { error: messageOf(error) }),
    );
  return new Response(readable, { headers });
}

// The payload stays in memory and is never logged (docs/design/backend.md, "Privacy").
export const generateService = {
  /**
   * One PDF now: the version is resolved and laid out, then streamed. A document that cannot be
   * rendered, or has too many pages, is a 422 before any byte is sent.
   */
  async generate(
    workspaceId: string,
    templateId: string,
    body: Static<typeof GenerateBody>,
    options: { idempotencyKey?: string | undefined } = {},
  ): Promise<Response> {
    const version = await templatesService.resolve(templateId, pinned(body));
    // A test key's PDF is free and marked on every page (adr/0141).
    const test = isTest();
    // Refused data is never rendered or billed.
    const invalid = dataErrors(version.template, body.data ?? null);
    if (invalid.length > 0) {
      refused.inc({ code: 'DATA_INVALID' });
      throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
    }
    // Images become bytes, and an HTML template a v2 one, before anything is rendered or charged.
    const prepared = await ready(version.template, body.data ?? null);
    return streamPdf({
      workspaceId,
      prepared,
      profile: version.profile,
      test,
      fileName: body.fileName,
      templateId,
      version: version.number,
      idempotencyKey: options.idempotencyKey,
      request: { route: 'generate', templateId, version: version.number, body },
      pdf: body.pdf,
      language: body.language,
      redact: body.redact,
    });
  },

  /**
   * Streams a prepared render as a PDF: laid out first, charged after layout when the pages are
   * known and before any byte leaves (adr/0138), refunded if it does not finish.
   */
  async stream(input: StreamInput): Promise<Response> {
    return streamPdf(input);
  },

  /**
   * The version filled with data as a Word file (adr/0217). Made whole before it is charged, one
   * credit per page of the PDF the same data makes; a test key makes files of up to 3 pages.
   */
  async docx(
    workspaceId: string,
    templateId: string,
    body: Static<typeof DocxBody>,
    options: { idempotencyKey?: string | undefined } = {},
  ): Promise<Response> {
    await assertActive(workspaceId);
    const version = await templatesService.resolve(templateId, pinned(body));
    const test = isTest();
    const invalid = dataErrors(version.template, body.data ?? null);
    if (invalid.length > 0) {
      refused.inc({ code: 'DATA_INVALID' });
      throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
    }
    const prepared = await ready(version.template, body.data ?? null);
    const started = performance.now();
    const made = await docxVersion({
      template: prepared.template,
      data: prepared.data as JsonValue,
      profile: version.profile,
      now: new Date(),
      images: prepared.images,
      fonts: prepared.fonts,
      pdfs: prepared.pdfs,
      language: body.language,
      redact: body.redact,
      ...(body.fileName !== undefined && { title: body.fileName.replace(/\.docx$/i, '') }),
    }).catch(failed);
    const { pages } = made;
    if (pages > env.GENERATE_MAX_PAGES) {
      failed(
        new RenderError([
          { code: 'render.page_limit', message: `${pages} pages.`, stage: 'render' },
        ]),
      );
    }
    if (test && pages > DOCX_TEST_PAGES) {
      refused.inc({ code: 'OUTPUT_INVALID' });
      throw GenerateError.OUTPUT_INVALID(
        `A test key makes Word files of at most ${DOCX_TEST_PAGES} pages; use a live key.`,
      );
    }
    const { source, keyPrefix } = generateSource(options.idempotencyKey, {
      route: 'docx',
      templateId,
      version: version.number,
      body,
    });
    const about = { templateId, version: version.number };
    const held = test
      ? { source, charged: false }
      : await creditsService.hold({ source, pages, ...about }, { keyPrefix });
    await creditsService.record({ source: held.source, pages, ...about, test }, { debit: false });
    renderSeconds.observe((performance.now() - started) / 1000, { kind: 'docx' });
    pagesMade.inc({ kind: 'docx', mode: test ? 'test' : 'live' }, pages);
    const warnings = [...prepared.warnings, ...made.warnings];
    return new Response(made.bytes, {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-disposition': `attachment; filename="${docxFileName(body.fileName)}"`,
        'x-pageloom-pages': String(pages),
        'x-pageloom-version': String(version.number),
        ...(warnings.length > 0 && { 'x-pageloom-warnings': warningsHeader(warnings) }),
      },
    });
  },

  /** The free dry run: the data stage, then with `layout` the layout stage; never a PDF, never billed. */
  async validate(
    templateId: string,
    body: Static<typeof ValidateBody>,
  ): Promise<Static<typeof Validation>> {
    const version = await templatesService.resolve(templateId, pinned(body));
    const data = (body.data ?? null) as JsonValue;
    const errors = dataErrors(version.template, data);
    if (errors.length > 0 || !body.layout) {
      return { ok: errors.length === 0, version: version.number, errors, warnings: [] };
    }
    let prepared: ReadyRender;
    try {
      prepared = await prepareOne(version.template, data);
    } catch (error) {
      if (!(error instanceof HtmlProblems)) throw error;
      return { ok: false, version: version.number, errors: htmlErrors(error), warnings: [] };
    }
    try {
      const laidOut = await layoutVersion({
        template: prepared.template,
        images: prepared.images,
        fonts: prepared.fonts,
        pdfs: prepared.pdfs,
        data: prepared.data as JsonValue,
        profile: version.profile,
        now: new Date(),
        language: body.language,
      });
      return {
        ok: true,
        version: version.number,
        errors: [],
        warnings: [
          ...prepared.warnings.map((warning) => ({ ...warning, stage: 'template' })),
          ...laidOut.warnings,
        ],
        pages: laidOut.pages.length,
      };
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      return { ok: false, version: version.number, errors: error.errors, warnings: [] };
    }
  },
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
