// The PDF pages that sections show under their content: asked for with the sections, then loaded and
// read by their own bytes before anything is laid out (adr/0054).
import type { PdfPageRef } from '@pageloom/core';
import { type PdfParseCode, PdfParseError, parsePdf } from '@pageloom/pdf';
import type { PdfPageData, ResourceProvider } from '../contracts/resources';
import { RenderError, renderError } from '../render/error';

/** What the backgrounds of a document may be: the file's own limits are the parser's (adr/0053). */
export const MOST_BACKGROUNDS = { distinct: 100, totalBytes: 100_000_000 };

export const PDF_PARSE_CODES: Record<
  PdfParseCode,
  'pdf.corrupt' | 'pdf.unsupported' | 'pdf.too_large' | 'pdf.no_page'
> = {
  'pdf.not_pdf': 'pdf.corrupt',
  'pdf.damaged': 'pdf.corrupt',
  'pdf.encrypted': 'pdf.unsupported',
  'pdf.unsupported': 'pdf.unsupported',
  'pdf.limit': 'pdf.too_large',
  'pdf.no_page': 'pdf.no_page',
};

/** The ID a page goes by in display lists. */
export const backgroundId = ({ assetId, page }: PdfPageRef): string => `${assetId}#${page}`;

export interface DocumentPdfPages {
  /** Notes a page that a section shows. */
  request(ref: PdfPageRef, path: string): void;
  load(resources: ResourceProvider): Promise<void>;
  /** A page that was requested, after `load`, as the file says it is shown. */
  page(ref: PdfPageRef): PdfPageData;
  /** For the writer, in the order first asked. */
  files(): { id: string; data: Uint8Array; page: number; path: string }[];
}

export function createDocumentPdfPages(most = MOST_BACKGROUNDS): DocumentPdfPages {
  const asked = new Map<string, { ref: PdfPageRef; path: string }>();
  const loaded = new Map<string, PdfPageData>();
  return {
    request(ref, path) {
      const id = backgroundId(ref);
      if (asked.has(id)) return;
      if (asked.size === most.distinct) {
        const detail = `A document shows at most ${most.distinct} different background pages.`;
        throw renderError('pdf.too_large', path, detail);
      }
      asked.set(id, { ref, path });
    },
    async load(resources) {
      let bytes = 0;
      // Each file is asked for, counted and read once, for all the pages that are taken from it. The same
      // bytes go to the writer for each of them, which then reads the file once too.
      const files = new Map<string, { data: Uint8Array; doc: ReturnType<typeof parsePdf> }>();
      for (const [id, { ref, path }] of asked) {
        let file = files.get(ref.assetId);
        if (!file) {
          let found: PdfPageData;
          try {
            found = await resources.pdfPage(ref);
          } catch (error) {
            // The provider does not know which section asked.
            if (!(error instanceof RenderError)) throw error;
            throw new RenderError(error.errors.map((one) => ({ path, ...one })));
          }
          bytes += found.data.length;
          if (bytes > most.totalBytes) {
            const detail = `The background files of a document have at most ${most.totalBytes} bytes together.`;
            throw renderError('pdf.too_large', path, detail);
          }
          try {
            file = { data: found.data, doc: parsePdf(found.data) };
          } catch (error) {
            if (!(error instanceof PdfParseError)) throw error;
            throw renderError(PDF_PARSE_CODES[error.code], path, error.message);
          }
          files.set(ref.assetId, file);
        }
        try {
          const { width, height } = file.doc.page(ref.page);
          loaded.set(id, { assetId: ref.assetId, page: ref.page, width, height, data: file.data });
        } catch (error) {
          if (!(error instanceof PdfParseError)) throw error;
          throw renderError(PDF_PARSE_CODES[error.code], path, error.message);
        }
      }
    },
    page(ref) {
      const found = loaded.get(backgroundId(ref));
      if (!found) throw renderError('pdf.not_found');
      return found;
    },
    files: () =>
      [...loaded].map(([id, { data, page }]) => ({
        id,
        data,
        page,
        path: (asked.get(id) as { path: string }).path,
      })),
  };
}
