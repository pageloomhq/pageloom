import {
  type DataSchemaNode,
  type JsonValue,
  type PageloomError,
  validateData,
} from '@pageloom/core';
import { RenderError } from '@pageloom/engine';
import { layoutVersion, renderVersion } from '@pageloom/worker/render';
import type { Static } from 'temenos';
import { env } from '../../config/env';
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
  async generate(templateId: string, body: Static<typeof GenerateBody>): Promise<Response> {
    const version = await templatesService.resolve(templateId, body);
    // Refused data is never rendered or billed.
    const invalid = dataErrors(version.template, body.data ?? null);
    if (invalid.length > 0)
      throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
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
        template: version.template,
        data: (body.data ?? null) as JsonValue,
        profile: version.profile,
        now: new Date(),
        maxPages: env.GENERATE_MAX_PAGES,
        onLaidOut: (document) => laidOut.resolve(document.pages.length),
      },
    );
    written.then(
      () => writer.close(),
      (error) => {
        laidOut.reject(error);
        // After the first byte the client sees a cut-off download.
        writer.abort(error).catch(() => {});
      },
    );
    const pages = await laidOut.promise.catch(failed);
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
    const version = await templatesService.resolve(templateId, body);
    const data = (body.data ?? null) as JsonValue;
    const errors = dataErrors(version.template, data);
    if (errors.length > 0 || !body.layout) {
      return { ok: errors.length === 0, version: version.number, errors, warnings: [] };
    }
    try {
      const laidOut = await layoutVersion({
        template: version.template,
        data,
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
