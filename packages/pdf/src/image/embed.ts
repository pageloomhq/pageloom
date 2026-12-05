// The objects that hold an image: a JPEG as it is, and a PNG as its samples, with a soft mask
// where some of it is see-through (adr/0046).
import { zlibSync } from 'fflate';
import type { ObjectBody } from '../object';
import { imageInfo } from './info';
import { decodePng } from './png';

/**
 * Each row behind the byte that says it holds differences from the row above, which compresses far
 * better than the samples themselves.
 */
function predicted(samples: Uint8Array, rowLength: number): Uint8Array {
  const rows = samples.length / rowLength;
  const out = new Uint8Array(rows * (rowLength + 1));
  for (let r = 0; r < rows; r++) {
    const to = r * (rowLength + 1);
    out[to] = 2;
    for (let i = 0; i < rowLength; i++) {
      const above = r > 0 ? (samples[(r - 1) * rowLength + i] as number) : 0;
      out[to + 1 + i] = ((samples[r * rowLength + i] as number) - above) & 0xff;
    }
  }
  return out;
}

const dictionary = (width: number, height: number, channels: 1 | 3) => {
  const space = channels === 1 ? '/DeviceGray' : '/DeviceRGB';
  const size = `/Width ${width} /Height ${height}`;
  return `/Type /XObject /Subtype /Image ${size} /ColorSpace ${space} /BitsPerComponent 8`;
};

function flate(width: number, height: number, channels: 1 | 3, samples: Uint8Array): ObjectBody {
  const parms = `/Predictor 12 /Colors ${channels} /BitsPerComponent 8 /Columns ${width}`;
  return {
    dict: `${dictionary(width, height, channels)} /DecodeParms << ${parms} >>`,
    // Compressed at once, so that the images of a page are not all held as samples together.
    stream: zlibSync(predicted(samples, width * channels), { level: 6 }),
    filter: 'FlateDecode',
  };
}

/** The objects of an image: the image first, then its mask if it has one. */
export function imageObjects(data: Uint8Array, reference: (index: number) => string): ObjectBody[] {
  const { format, width, height, channels } = imageInfo(data);
  if (format === 'jpeg') {
    return [{ dict: dictionary(width, height, channels), stream: data, filter: 'DCTDecode' }];
  }
  const { color, alpha } = decodePng(data);
  const image = flate(width, height, channels, color);
  if (!alpha) return [image];
  return [
    { ...image, dict: `${image.dict} /SMask ${reference(1)}` },
    flate(width, height, 1, alpha),
  ];
}
