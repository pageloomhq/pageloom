// Raw HTML to PDF for the API (build item 3.9, N5; adr/0145): the same reader, preparation, limits
// and billing as an HTML template, without saving anything.
import type { JsonValue, PageloomError } from '@pageloom/core';
import { LATEST_PROFILE, RenderError } from '@pageloom/engine';
import { layoutVersion } from '@pageloom/worker/render';
import type { Static } from 'temenos';
import { isTest } from '../../common/api-key';
import { checkHtmlDocument, HtmlProblems, prepareOne } from '../../common/html';
import { refused } from '../../common/metrics';
import { GenerateError } from '../generate/generate.schema';
import { dataErrors, generateService, htmlErrors, ready } from '../generate/generate.service';
import type { HtmlRenderBody, HtmlValidateBody, HtmlValidation } from './html.schema';

/** The document checked, as a 422 with every problem when it cannot be used. */
function checked(input: Record<string, unknown>) {
  try {
    return checkHtmlDocument({ ...input, kind: 'html' });
  } catch (error) {
    if (!(error instanceof HtmlProblems)) throw error;
    throw GenerateError.RENDER_FAILED(error.message, { details: { errors: htmlErrors(error) } });
  }
}

export const htmlService = {
  async render(
    workspaceId: string,
    body: Static<typeof HtmlRenderBody>,
    options: { idempotencyKey?: string | undefined },
  ): Promise<Response> {
    const doc = checked(body.document);
    const data = body.data ?? null;
    const invalid = dataErrors(doc, data);
    if (invalid.length > 0) {
      refused.inc({ code: 'DATA_INVALID' });
      throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
    }
    const prepared = await ready(doc, data);
    return generateService.stream({
      workspaceId,
      prepared,
      profile: LATEST_PROFILE.name,
      test: isTest(),
      fileName: body.fileName,
      idempotencyKey: options.idempotencyKey,
      request: { route: 'html/render', body },
      source: 'html',
      pdf: body.pdf,
    });
  },

  async validate(body: Static<typeof HtmlValidateBody>): Promise<Static<typeof HtmlValidation>> {
    let doc: ReturnType<typeof checkHtmlDocument>;
    try {
      doc = checkHtmlDocument({ ...body.document, kind: 'html' });
    } catch (error) {
      if (!(error instanceof HtmlProblems)) throw error;
      return { ok: false, errors: htmlErrors(error), warnings: [] };
    }
    const data = body.data ?? null;
    const errors: PageloomError[] = dataErrors(doc, data);
    if (errors.length > 0) return { ok: false, errors, warnings: [] };
    let prepared: Awaited<ReturnType<typeof prepareOne>>;
    try {
      prepared = await prepareOne(doc, data);
    } catch (error) {
      if (!(error instanceof HtmlProblems)) throw error;
      return { ok: false, errors: htmlErrors(error), warnings: [] };
    }
    const warnings = prepared.warnings.map((warning) => ({ ...warning, stage: 'template' }));
    if (!body.layout) return { ok: true, errors: [], warnings };
    try {
      const laidOut = await layoutVersion({
        template: prepared.template,
        images: prepared.images,
        fonts: prepared.fonts,
        pdfs: prepared.pdfs,
        data: prepared.data as JsonValue,
        profile: LATEST_PROFILE.name,
        now: new Date(),
      });
      return {
        ok: true,
        errors: [],
        warnings: [...warnings, ...laidOut.warnings],
        pages: laidOut.pages.length,
      };
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      return { ok: false, errors: error.errors, warnings };
    }
  },
};
