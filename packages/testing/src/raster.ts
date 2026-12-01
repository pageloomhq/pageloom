// Renders PDF pages with mupdf, an independent reader of what our writer produces.
import * as mupdf from 'mupdf';
import { fromPixmap, type Raster } from './image';

/** Pixels per point: 144 dots per inch. */
export const RASTER_SCALE = 2;

export interface RasterPage extends Raster {
  /** Page size in points. */
  size: { width: number; height: number };
}

/** Every page on a white background. */
export function rasterizePdf(pdf: Uint8Array, scale = RASTER_SCALE): RasterPage[] {
  const document = mupdf.Document.openDocument(pdf, 'application/pdf');
  try {
    return Array.from({ length: document.countPages() }, (_, index) => {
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
  } finally {
    document.destroy();
  }
}
