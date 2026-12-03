// Renders PDF pages with mupdf, an independent reader of what our writer produces.
import * as mupdf from 'mupdf';
import { fromPixmap, type Raster } from './image';

/** Pixels per point: 144 dots per inch. */
export const RASTER_SCALE = 2;

export interface RasterPage extends Raster {
  /** Page size in points. */
  size: { width: number; height: number };
}

/**
 * Every page on a white background. mupdf repairs damaged files and carries on, so anything it
 * reports, or any repair, is an error here.
 */
export function rasterizePdf(pdf: Uint8Array, scale = RASTER_SCALE): RasterPage[] {
  const reports: string[] = [];
  const report = (message: string) => void reports.push(message);
  const rejected = (cause?: unknown) =>
    new Error(`mupdf rejects the PDF: ${reports.join('; ')}`, { cause });
  mupdf.setLog({ error: report, warning: report });
  try {
    let result: ReturnType<typeof rasterize>;
    try {
      result = rasterize(pdf, scale);
    } catch (error) {
      throw reports.length > 0 ? rejected(error) : error;
    }
    if (result.repaired) reports.unshift('the file had to be repaired');
    if (reports.length > 0) throw rejected();
    return result.pages;
  } finally {
    mupdf.setLog(null);
  }
}

export interface PageLink {
  page: number;
  uri: string;
  rect: number[];
  /** The page a link within the document leads to. */
  to?: number;
}

/** The links of every page as a reader sees them, in points from the page's top left. */
export function pageLinks(pdf: Uint8Array): PageLink[] {
  const document = mupdf.Document.openDocument(pdf, 'application/pdf');
  try {
    return Array.from({ length: document.countPages() }, (_, index) => {
      const page = document.loadPage(index);
      try {
        return page.getLinks().map(
          (link): PageLink => ({
            page: index,
            uri: link.getURI(),
            rect: [...link.getBounds()],
            ...(!link.isExternal() && { to: document.resolveLink(link) }),
          }),
        );
      } finally {
        page.destroy();
      }
    }).flat();
  } finally {
    document.destroy();
  }
}

function rasterize(pdf: Uint8Array, scale: number): { pages: RasterPage[]; repaired: boolean } {
  const document = mupdf.Document.openDocument(pdf, 'application/pdf');
  try {
    const pages = Array.from({ length: document.countPages() }, (_, index) => {
      const page = document.loadPage(index);
      try {
        const [left, top, right, bottom] = page.getBounds();
        const matrix = mupdf.Matrix.scale(scale, scale);
        const pixmap = page.toPixmap(matrix, mupdf.ColorSpace.DeviceRGB, false);
        try {
          const size = { width: right - left, height: bottom - top };
          return { ...fromPixmap(pixmap), size };
        } finally {
          pixmap.destroy();
        }
      } finally {
        page.destroy();
      }
    });
    return { pages, repaired: document.asPDF()?.wasRepaired() ?? false };
  } finally {
    document.destroy();
  }
}
