// Whole pages of other PDFs written before and after the document's own, as they are (adr/0103). They are
// read here, before anything is written; the writer copies them as it copies backgrounds (adr/0054).
import type { DisplayList } from '@pageloom/display-list';
import { PdfParseError, parsePdf } from '@pageloom/pdf';
import { renderError } from '../render/error';
import { PDF_PARSE_CODES } from './pdf-pages';

/** At most this many files, pages and bytes are copied for one document, before and after together. */
export const MOST_COPIED = { files: 100, pages: 2_000, totalBytes: 100_000_000 };

export interface CopiedFiles {
  before?: readonly Uint8Array[];
  after?: readonly Uint8Array[];
}

export interface CopiedPages {
  before: DisplayList[];
  after: DisplayList[];
  /** For the writer, each page by the ID its command gives, and where it was given. */
  files: { id: string; data: Uint8Array; page: number; path: string }[];
}

/**
 * Reads the files and makes a display list for each of their pages: the page at its own size, drawn 1:1
 * as an artifact. `taken` holds the IDs backgrounds already use, which the copies must not.
 */
export function copiedPages(
  given: CopiedFiles,
  taken: ReadonlySet<string>,
  most = MOST_COPIED,
): CopiedPages {
  const out: CopiedPages = { before: [], after: [], files: [] };
  // An asset ID may be any text, so the prefix grows until none of them starts like it.
  let prefix = 'copied:';
  while ([...taken].some((id) => id.startsWith(prefix))) prefix = `:${prefix}`;
  let files = 0;
  let pages = 0;
  let bytes = 0;
  for (const where of ['before', 'after'] as const) {
    for (const [index, data] of (given[where] ?? []).entries()) {
      const path = `copied.${where}[${index}]`;
      files += 1;
      bytes += data.length;
      if (files > most.files) {
        throw renderError('pdf.too_large', path, `At most ${most.files} files are copied.`);
      }
      if (bytes > most.totalBytes) {
        const detail = `The copied files have at most ${most.totalBytes} bytes together.`;
        throw renderError('pdf.too_large', path, detail);
      }
      try {
        const doc = parsePdf(data);
        pages += doc.pageCount;
        if (pages > most.pages) {
          throw renderError('pdf.too_large', path, `At most ${most.pages} pages are copied.`);
        }
        for (let page = 1; page <= doc.pageCount; page++) {
          const id = `${prefix}${where}:${index}#${page}`;
          const { width, height } = doc.page(page);
          out.files.push({ id, data, page, path });
          out[where].push({
            pageSize: { width, height },
            commands: [
              { op: 'beginTag', role: 'Artifact' },
              { op: 'pdfPage', id, x: 0, y: 0, width, height },
              { op: 'endTag' },
            ],
            resources: { fonts: [], images: [], pdfPages: [id] },
          });
        }
      } catch (error) {
        if (!(error instanceof PdfParseError)) throw error;
        throw renderError(PDF_PARSE_CODES[error.code], path, error.message);
      }
    }
  }
  return out;
}
