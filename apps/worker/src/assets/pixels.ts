// RGBA pixels: turning by EXIF orientation, shrinking (never enlarging) and checking for transparency.
export interface Rgba {
  width: number;
  height: number;
  /** Four bytes a pixel, rows from the top. */
  data: Uint8Array;
}

/** EXIF orientation 1 to 8 applied, so the picture is upright; 1 or unknown returns it as is. */
export function orient(image: Rgba, orientation: number): Rgba {
  if (orientation < 2 || orientation > 8) return image;
  const { width: w, height: h, data } = image;
  const swap = orientation >= 5;
  const width = swap ? h : w;
  const height = swap ? w : h;
  const out = new Uint8Array(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let tx: number;
      let ty: number;
      switch (orientation) {
        case 2:
          [tx, ty] = [w - 1 - x, y];
          break;
        case 3:
          [tx, ty] = [w - 1 - x, h - 1 - y];
          break;
        case 4:
          [tx, ty] = [x, h - 1 - y];
          break;
        case 5:
          [tx, ty] = [y, x];
          break;
        case 6:
          [tx, ty] = [h - 1 - y, x];
          break;
        case 7:
          [tx, ty] = [h - 1 - y, w - 1 - x];
          break;
        default:
          [tx, ty] = [y, w - 1 - x];
          break;
      }
      const from = (y * w + x) * 4;
      const to = (ty * width + tx) * 4;
      out[to] = data[from] as number;
      out[to + 1] = data[from + 1] as number;
      out[to + 2] = data[from + 2] as number;
      out[to + 3] = data[from + 3] as number;
    }
  }
  return { width, height, data: out };
}

/** True when any pixel is not fully opaque. */
export function hasAlpha({ data }: Rgba): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
  return false;
}

/**
 * The picture shrunk to fit `width` by `height` (an area average of the pixels each new pixel
 * covers), in proportion; a picture that already fits is returned as is.
 */
export function shrink(image: Rgba, most: { width: number; height: number }): Rgba {
  const scale = Math.min(most.width / image.width, most.height / image.height);
  if (scale >= 1) return image;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const out = new Uint8Array(width * height * 4);
  const fx = image.width / width;
  const fy = image.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * fy);
    const y1 = Math.max(y0 + 1, Math.min(image.height, Math.floor((y + 1) * fy)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * fx);
      const x1 = Math.max(x0 + 1, Math.min(image.width, Math.floor((x + 1) * fx)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * image.width + sx) * 4;
          const alpha = image.data[i + 3] as number;
          // Weighted by alpha, so transparent pixels do not darken the edges.
          r += (image.data[i] as number) * alpha;
          g += (image.data[i + 1] as number) * alpha;
          b += (image.data[i + 2] as number) * alpha;
          a += alpha;
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = (y * width + x) * 4;
      out[o] = a ? Math.round(r / a) : 0;
      out[o + 1] = a ? Math.round(g / a) : 0;
      out[o + 2] = a ? Math.round(b / a) : 0;
      out[o + 3] = Math.round(a / n);
    }
  }
  return { width, height, data: out };
}
