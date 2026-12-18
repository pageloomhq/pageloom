import {
  type DataSchemaNode,
  type JsonValue,
  type PageloomError,
  validateData,
} from '@pageloom/core';
import { RenderError } from '@pageloom/engine';
import { layoutVersion, renderVersion } from '@pageloom/worker/render';
import { withTestMark } from '@pageloom/worker/test-mark';
import { type Static, withTenant } from 'temenos';
import { isTest, pinned } from '../../common/api-key';
import { prepareRender } from '../../common/prepare';
import { env } from '../../config/env';
import { creditsService } from '../credits/credits.service';
import { templatesService } from '../templates/templates.service';
import {
  type GenerateBody,
  GenerateError,
  type ValidateBody,
  type Validation,
} from './generate.schema';

/** The data stage: every problem of `data` against the version's data schema. */
export function dataErrors(template: unknown, data: unknown): PageloomError[] {
  const schema = (template as { dataSchema?: DataSchemaNode }).dataSchema;
  return validateData(schema, data).errors;
}

/** What a direct generation is charged under: its Idempotency-Key, so a retry is not charged again. */
export function generateSource(idempotencyKey: string | undefined): string {
  if (!idempotencyKey) return `generate:${Bun.randomUUIDv7()}`;
  const plain = /^[A-Za-z0-9._:-]{1,100}$/.test(idempotencyKey);
  return `generate:key:${plain ? idempotencyKey : new Bun.CryptoHasher('sha256').update(idempotencyKey).digest('hex')}`;
}

/** A file name safe for Content-Disposition. */
export function safeFileName(name: string | undefined): string {
  const base = (name ?? 'document').replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
  const named = base.length > 0 ? base : 'document';
  return named.toLowerCase().endsWith('.pdf') ? named : `${named}.pdf`;
}

/** A render failure from before the first byte, as the API's 422 with every engine error. */
function failed(error: unknown): never {
  if (error instanceof RenderError) {
    throw GenerateError.RENDER_FAILED(error.errors[0]?.message, {
      details: { errors: error.errors },
    });
  }
  throw error;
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
    if (invalid.length > 0)
      throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
    // Images become bytes before anything is rendered or charged (adr/0143).
    const prepared = await prepareRender(version.template, [body.data ?? null]);
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const laidOut = Promise.withResolvers<number>();
    const written = renderVersion(
      async (chunk) => {
        await writer.ready;
        // The writer reuses its buffer.
        await writer.write(chunk.slice());
      },
      {
        template: test ? withTestMark(prepared.template) : prepared.template,
        data: prepared.records[0] as JsonValue,
        profile: version.profile,
        now: new Date(),
        maxPages: env.GENERATE_MAX_PAGES,
        images: prepared.images,
        fonts: prepared.fonts,
        onLaidOut: (document) => laidOut.resolve(document.pages.length),
      },
    );
    written.catch((error) => {
      laidOut.reject(error);
      // After the first byte the client sees a cut-off download.
      writer.abort(error).catch(() => {});
    });
    const pages = await laidOut.promise.catch(failed);
    // Charged after layout, when the pages are known, and before any byte leaves (adr/0138).
    let held: Awaited<ReturnType<typeof creditsService.hold>>;
    try {
      const source = generateSource(options.idempotencyKey);
      held = test
        ? { source, charged: false }
        : await creditsService.hold({ source, pages, templateId, version: version.number });
    } catch (error) {
      writer.abort(error).catch(() => {});
      written.catch(() => {});
      throw error;
    }
    const charge = { source: held.source, pages, templateId, version: version.number, test };
    written
      .then(
        () =>
          Promise.all([
            writer.close(),
            withTenant(workspaceId, () => creditsService.record(charge, { debit: false })),
          ]),
        // Not finished (an engine error, or the client went away): the credits go back.
        () =>
          held.charged
            ? withTenant(workspaceId, () => creditsService.refund(held.source))
            : undefined,
      )
      .catch((error) => console.error('generate: recording the outcome failed', error));
    return new Response(readable, {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${safeFileName(body.fileName)}"`,
        'x-pageloom-pages': String(pages),
        'x-pageloom-version': String(version.number),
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
    const prepared = await prepareRender(version.template, [data]);
    try {
      const laidOut = await layoutVersion({
        template: prepared.template,
        images: prepared.images,
        fonts: prepared.fonts,
        data: prepared.records[0] as JsonValue,
        profile: version.profile,
        now: new Date(),
      });
      return {
        ok: true,
        version: version.number,
        errors: [],
        warnings: laidOut.warnings,
        pages: laidOut.pages.length,
      };
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      return { ok: false, version: version.number, errors: error.errors, warnings: [] };
    }
  },
};
