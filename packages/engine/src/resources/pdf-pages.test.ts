import { describe, expect, test } from 'bun:test';
import type { PdfPageData, ResourceProvider } from '../contracts/resources';
import { RenderError } from '../render/error';
import { createDocumentPdfPages, MOST_BACKGROUNDS } from './pdf-pages';

/** A file the parser accepts: no pages at all would be refused, so it holds one empty page. */
const file = (extra = ''): Uint8Array =>
  new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 10 10] >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n${extra}trailer\n<< /Root 1 0 R >>\n`,
  );

const provider = (files: Record<string, Uint8Array>, asked: string[] = []): ResourceProvider =>
  ({
    async pdfPage({ assetId, page }: { assetId: string; page: number }) {
      asked.push(assetId);
      return {
        assetId,
        page,
        width: 0,
        height: 0,
        data: files[assetId] as Uint8Array,
      } as PdfPageData;
    },
  }) as unknown as ResourceProvider;

const codeOf = async (run: () => unknown): Promise<string> => {
  try {
    await run();
  } catch (error) {
    return ((error as RenderError).errors[0] as { code: string }).code;
  }
  return 'none';
};

describe('the PDF pages of a document', () => {
  test('a document shows at most so many distinct pages', () => {
    const pages = createDocumentPdfPages({ distinct: 3, totalBytes: 1000 });
    for (let page = 1; page <= 3; page++) pages.request({ assetId: 'a', page }, 'p');
    pages.request({ assetId: 'a', page: 2 }, 'p');
    expect(() => pages.request({ assetId: 'a', page: 4 }, 'p')).toThrow(RenderError);
  });

  test('the limits a document has are 100 distinct pages and 100 MB of files', () => {
    expect(MOST_BACKGROUNDS).toEqual({ distinct: 100, totalBytes: 100_000_000 });
    const pages = createDocumentPdfPages();
    for (let page = 1; page <= 100; page++) pages.request({ assetId: 'a', page }, 'p');
    expect(() => pages.request({ assetId: 'a', page: 101 }, 'p')).toThrow(RenderError);
  });

  test('a file is asked for once, however many of its pages are shown', async () => {
    const asked: string[] = [];
    const pages = createDocumentPdfPages();
    pages.request({ assetId: 'a', page: 1 }, 'p1');
    pages.request({ assetId: 'b', page: 1 }, 'p2');
    pages.request({ assetId: 'a', page: 1 }, 'p3');
    await pages.load(provider({ a: file(), b: file() }, asked));
    expect(asked).toEqual(['a', 'b']);
    const [first, second] = pages.files();
    expect(first?.data).toBe(pages.page({ assetId: 'a', page: 1 }).data);
    expect(second?.id).toBe('b#1');
  });

  test('the files of a document are limited together, each counted once', async () => {
    const data = file();
    const limit = { distinct: 10, totalBytes: data.length * 2 };
    const ok = createDocumentPdfPages(limit);
    ok.request({ assetId: 'a', page: 1 }, 'p');
    ok.request({ assetId: 'b', page: 1 }, 'p');
    await ok.load(provider({ a: data, b: data }));
    const over = createDocumentPdfPages(limit);
    for (const id of ['a', 'b', 'c']) over.request({ assetId: id, page: 1 }, 'p');
    expect(await codeOf(() => over.load(provider({ a: data, b: data, c: data })))).toBe(
      'pdf.too_large',
    );
  });
});
