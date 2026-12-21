// PDF utilities (build item 7.x, adr/0215): pick, reorder, rotate and merge the pages of PDF assets
// into one new file, with an optional password. The file is made whole before anything is charged,
// so a file that cannot be made is never billed.
import { RenderError } from '@pageloom/engine';
import { editFiles } from '@pageloom/worker/render';
import type { Static } from 'temenos';
import { isTest } from '../../common/api-key';
import { pagesMade, refused, renderSeconds } from '../../common/metrics';
import { assertActive } from '../../common/suspension';
import { assetsService } from '../assets/assets.service';
import { creditsService } from '../credits/credits.service';
import { GenerateError } from '../generate/generate.schema';
import { generateSource, safeFileName } from '../generate/generate.service';
import type { PdfEditBody } from './pdf-tools.schema';

/**
 * A test key's file is free, but copied pages cannot carry the test mark, so it is kept short:
 * enough to try the call, not enough to use it for real work.
 */
export const TEST_PAGES = 3;

async function readFiles(ids: string[]): Promise<Uint8Array[]> {
  const files: Uint8Array[] = [];
  for (const [i, id] of ids.entries()) {
    let file: Awaited<ReturnType<typeof assetsService.bytesOf>>;
    try {
      file = await assetsService.bytesOf(id);
    } catch {
      throw GenerateError.OUTPUT_INVALID(`files[${i}]: no such asset.`);
    }
    if (file.kind !== 'pdf') throw GenerateError.OUTPUT_INVALID(`files[${i}]: not a PDF.`);
    files.push(file.data);
  }
  return files;
}

export const pdfToolsService = {
  async edit(
    workspaceId: string,
    body: Static<typeof PdfEditBody>,
    options: { idempotencyKey?: string | undefined },
  ): Promise<Response> {
    await assertActive(workspaceId);
    const test = isTest();
    const files = await readFiles(body.files);
    const now = new Date();
    const started = performance.now();
    let made: Awaited<ReturnType<typeof editFiles>>;
    try {
      made = await editFiles(files, {
        ...(body.pages && { pages: body.pages }),
        ...(body.title !== undefined && { metadata: { title: body.title } }),
        ...(body.password && {
          encryption: {
            ...(body.password.user !== undefined && { userPassword: body.password.user }),
            ownerPassword: body.password.owner,
            ...(body.password.permissions && { permissions: body.password.permissions }),
          },
        }),
        now,
      });
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      refused.inc({ code: 'RENDER_FAILED' });
      throw GenerateError.RENDER_FAILED(error.errors[0]?.message, {
        details: { errors: error.errors },
      });
    }
    const pages = made.pages;
    if (test && pages > TEST_PAGES) {
      refused.inc({ code: 'OUTPUT_INVALID' });
      throw GenerateError.OUTPUT_INVALID(
        `pages: a test key makes files of at most ${TEST_PAGES} pages; use a live key.`,
      );
    }
    const { source, keyPrefix } = generateSource(options.idempotencyKey, {
      route: 'pdf/edit',
      body,
    });
    const held = test
      ? { source, charged: false }
      : await creditsService.hold({ source, pages }, { keyPrefix });
    await creditsService.record({ source: held.source, pages, test }, { debit: false });
    renderSeconds.observe((performance.now() - started) / 1000, { kind: 'pdf-edit' });
    pagesMade.inc({ kind: 'pdf-edit', mode: test ? 'test' : 'live' }, pages);
    return new Response(made.bytes, {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${safeFileName(body.fileName)}"`,
        'x-pageloom-pages': String(pages),
      },
    });
  },
};
