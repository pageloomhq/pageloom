// The objects that hold an image: a JPEG as it is, and a PNG as its samples, with a soft mask
// where some of it is see-through (adr/0046).
import { zlibSync } from 'fflate';
import type { ObjectBody } from '../object';
import { ImageError } from './error';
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

const SPACES = { 1: '/DeviceGray', 3: '/DeviceRGB', 4: '/DeviceCMYK' } as const;

const dictionary = (width: number, height: number, channels: 1 | 3 | 4) => {
  const space = SPACES[channels];
  const size = `/Width ${width} /Height ${height}`;
  return `/Type /XObject /Subtype /Image ${size} /ColorSpace ${space} /BitsPerComponent 8`;
};

function flate(
  width: number,
  height: number,
  channels: 1 | 3 | 4,
  samples: Uint8Array,
): ObjectBody {
  const parms = `/Predictor 12 /Colors ${channels} /BitsPerComponent 8 /Columns ${width}`;
  return {
    dict: `${dictionary(width, height, channels)} /DecodeParms << ${parms} >>`,
    // Compressed at once, so that the images of a page are not all held as samples together.
    stream: zlibSync(predicted(samples, width * channels), { level: 6 }),
    filter: 'FlateDecode',
  };
}

/** RGB samples as inks, with all the grey in black, as `toCmyk` does for one colour (adr/0130). */
export function cmykSamples(rgb: Uint8Array): Uint8Array {
  const out = new Uint8Array((rgb.length / 3) * 4);
  for (let i = 0, o = 0; i < rgb.length; i += 3, o += 4) {
    const [r, g, b] = [rgb[i] as number, rgb[i + 1] as number, rgb[i + 2] as number];
    const most = Math.max(r, g, b);
    out[o + 3] = 255 - most;
    if (most === 0) continue;
    // (1 − part − k) / (1 − k), with k = 1 − most / 255.
    out[o] = Math.round(((most - r) * 255) / most);
    out[o + 1] = Math.round(((most - g) * 255) / most);
    out[o + 2] = Math.round(((most - b) * 255) / most);
  }
  return out;
}

/**
 * The objects of an image: the image first, then its mask if it has one. With `cmyk`, colour
 * samples are written as inks; grey stays grey, which prints on the black plate only.
 */
export function imageObjects(
  data: Uint8Array,
  reference: (index: number) => string,
  space: 'rgb' | 'cmyk' = 'rgb',
  /** RGB samples of a JPEG, which CMYK output needs (jpeg-js, loaded only then). */
  decodeJpeg?: (data: Uint8Array) => Uint8Array,
): ObjectBody[] {
  const { format, width, height, channels, inverted } = imageInfo(data);
  if (format === 'jpeg') {
    if (channels === 3 && space === 'cmyk') {
      if (!decodeJpeg) throw new ImageError('unsupported', 'an RGB JPEG in CMYK output');
      return [flate(width, height, 4, cmykSamples(decodeJpeg(data)))];
    }
    // Adobe's CMYK JPEGs store their inks inverted.
    const decode = inverted ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
    return [
      {
        dict: `${dictionary(width, height, channels)}${decode}`,
        stream: data,
        filter: 'DCTDecode',
      },
    ];
  }
  const { color, alpha } = decodePng(data);
  const inks = space === 'cmyk' && channels === 3;
  const image = inks
    ? flate(width, height, 4, cmykSamples(color))
    : flate(width, height, channels as 1 | 3, color);
  if (!alpha) return [image];
  return [
    { ...image, dict: `${image.dict} /SMask ${reference(1)}` },
    flate(width, height, 1, alpha),
  ];
}
