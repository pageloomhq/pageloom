// PDF utilities on files people upload (build item 7.x, adr/0215): pick, reorder and rotate pages of
// one or more PDFs into one new file, with an optional password. Each page is drawn as it is, like
// prepended pages (adr/0103), so nothing is laid out again and text stays selectable.
import type { DisplayList, Matrix } from '@pageloom/display-list';
import {
  BackgroundError,
  createPdfWriter,
  PdfParseError,
  type PdfSink,
  parsePdf,
} from '@pageloom/pdf';
import { MOST_COPIED } from '../resources/copied-pages';
import { PDF_PARSE_CODES } from '../resources/pdf-pages';
import type { MergeOptions } from './document';
import { renderError } from './error';

export type Rotation = 0 | 90 | 180 | 270;

export interface EditPage {
  /** Index into the files. */
  file: number;
  /** 1-based page number in that file. */
  page: number;
  /** Clockwise turn of this page. */
  rotate?: Rotation;
}

export interface EditOptions extends MergeOptions {
  /** The pages of the new file, in order; every page of every file when left out. */
  pages?: readonly EditPage[];
}

/** The matrix that turns a `width` x `height` page clockwise, in top-left, y-down space. */
export function rotation(turn: Rotation, width: number, height: number): Matrix | undefined {
  switch (turn) {
    case 90:
      return [0, 1, -1, 0, height, 0];
    case 180:
      return [-1, 0, 0, -1, width, height];
    case 270:
      return [0, -1, 1, 0, 0, width];
    default:
      return undefined;
  }
}

/** Writes the chosen pages of `files` as one new PDF; every file is read before the first byte. */
export async function editPdfFiles(
  sink: PdfSink,
  files: readonly Uint8Array[],
  options: EditOptions,
): Promise<{ pages: number }> {
  if (files.length === 0) throw renderError('pdf.no_page', 'files', 'No file was given.');
  if (files.length > MOST_COPIED.files) {
    throw renderError('pdf.too_large', 'files', `At most ${MOST_COPIED.files} files.`);
  }
  const total = files.reduce((sum, f) => sum + f.length, 0);
  if (total > MOST_COPIED.totalBytes) {
    throw renderError(
      'pdf.too_large',
      'files',
      `At most ${MOST_COPIED.totalBytes} bytes together.`,
    );
  }
  const sizes: { width: number; height: number }[][] = [];
  for (const [index, data] of files.entries()) {
    try {
      const doc = parsePdf(data);
      sizes.push(Array.from({ length: doc.pageCount }, (_, i) => doc.page(i + 1)));
    } catch (error) {
      if (!(error instanceof PdfParseError)) throw error;
      throw renderError(PDF_PARSE_CODES[error.code], `files[${index}]`, error.message);
    }
  }
  const chosen: EditPage[] =
    options.pages?.slice() ??
    sizes.flatMap((pages, file) => pages.map((_, i) => ({ file, page: i + 1 })));
  if (chosen.length === 0) throw renderError('pdf.no_page', 'pages', 'No page was chosen.');
  if (chosen.length > MOST_COPIED.pages) {
    throw renderError('pdf.too_large', 'pages', `At most ${MOST_COPIED.pages} pages.`);
  }
  const used = new Map<string, { id: string; data: Uint8Array; page: number }>();
  const lists: DisplayList[] = [];
  for (const [i, pick] of chosen.entries()) {
    const size = sizes[pick.file]?.[pick.page - 1];
    if (!size) {
      throw renderError(
        'pdf.no_page',
        `pages[${i}]`,
        `File ${pick.file} has no page ${pick.page}.`,
      );
    }
    const id = `edit:${pick.file}#${pick.page}`;
    used.set(id, { id, data: files[pick.file] as Uint8Array, page: pick.page });
    const turn = pick.rotate ?? 0;
    const m = rotation(turn, size.width, size.height);
    const sideways = turn === 90 || turn === 270;
    lists.push({
      pageSize: sideways ? { width: size.height, height: size.width } : size,
      commands: [
        { op: 'beginTag', role: 'Artifact' },
        ...(m ? [{ op: 'save' as const }, { op: 'transform' as const, m }] : []),
        { op: 'pdfPage', id, x: 0, y: 0, width: size.width, height: size.height },
        ...(m ? [{ op: 'restore' as const }] : []),
        { op: 'endTag' },
      ],
      resources: { fonts: [], images: [], pdfPages: [id] },
    });
  }
  const dates = options.now ? { created: options.now, modified: options.now } : {};
  let writer: ReturnType<typeof createPdfWriter>;
  try {
    writer = createPdfWriter(sink, {
      fonts: [],
      pdfPages: [...used.values()],
      subsetter: options.subsetter,
      metadata: { ...options.metadata, ...dates },
      tagged: false,
      ...(options.encryption && { encryption: options.encryption }),
    });
  } catch (error) {
    if (!(error instanceof BackgroundError)) throw error;
    throw renderError(`pdf.${error.kind}`, 'files', error.message);
  }
  for (const list of lists) await writer.addPage(list);
  await writer.finish();
  return { pages: lists.length };
}
