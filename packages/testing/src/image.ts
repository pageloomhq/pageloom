// Pixel images and their PNG form, through mupdf.
import * as mupdf from 'mupdf';

export interface Raster {
  width: number;
  height: number;
  /** Four bytes a pixel (RGBA), row by row from the top. */
  data: Uint8Array;
}

/** Copies a mupdf pixmap with one, three or four components into RGBA. */
export function fromPixmap(pixmap: mupdf.Pixmap): Raster {
  const width = pixmap.getWidth();
  const height = pixmap.getHeight();
  const components = pixmap.getNumberOfComponents();
  const stride = pixmap.getStride();
  const pixels = pixmap.getPixels();
  const alpha = pixmap.getAlpha() ? 1 : 0;
  const colours = components - alpha;
  if (colours !== 1 && colours !== 3) throw new Error(`unsupported pixel format: ${components}`);
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const from = row * stride + column * components;
      const to = (row * width + column) * 4;
      for (let c = 0; c < 3; c++) data[to + c] = pixels[from + (colours === 3 ? c : 0)] ?? 0;
      data[to + 3] = alpha ? (pixels[from + colours] ?? 0) : 255;
    }
  }
  return { width, height, data };
}

/** Averages squares of `factor` pixels into one. Pixels left over at the edges are dropped. */
export function downsample({ width, height, data }: Raster, factor: number): Raster {
  if (!Number.isInteger(factor) || factor < 1) throw new Error(`invalid factor: ${factor}`);
  const small = { width: Math.floor(width / factor), height: Math.floor(height / factor) };
  const result = new Uint8Array(small.width * small.height * 4);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let row = y * factor; row < (y + 1) * factor; row++) {
          for (let column = x * factor; column < (x + 1) * factor; column++) {
            sum += data[(row * width + column) * 4 + c] ?? 0;
          }
        }
        result[(y * small.width + x) * 4 + c] = Math.round(sum / (factor * factor));
      }
    }
  }
  return { ...small, data: result };
}

export function decodePng(png: Uint8Array): Raster {
  const image = new mupdf.Image(png);
  try {
    const pixmap = image.toPixmap();
    try {
      return fromPixmap(pixmap);
    } finally {
      pixmap.destroy();
    }
  } finally {
    image.destroy();
  }
}

/** Writes an opaque image; the alpha channel is left out. */
export function encodePng({ width, height, data }: Raster): Uint8Array {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false);
  try {
    const pixels = pixmap.getPixels();
    const stride = pixmap.getStride();
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const from = (row * width + column) * 4;
        const to = row * stride + column * 3;
        for (let c = 0; c < 3; c++) pixels[to + c] = data[from + c] ?? 0;
      }
    }
    // Copied out, because the result may be a view of memory that is freed below.
    return pixmap.asPNG().slice();
  } finally {
    pixmap.destroy();
  }
}
