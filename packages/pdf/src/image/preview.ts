// A browser turns a picture as its EXIF data says, also when asked not to, and the PDF does not.
// A preview therefore decodes the file without that data (adr/0046).
import { isPng, long } from './info';

const EXIF = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];

function without(data: Uint8Array, cut: readonly (readonly [number, number])[]): Uint8Array {
  if (cut.length === 0) return data;
  const out = new Uint8Array(data.length - cut.reduce((sum, [from, to]) => sum + to - from, 0));
  let [read, written] = [0, 0];
  for (const [from, to] of [...cut, [data.length, data.length] as const]) {
    out.set(data.subarray(read, from), written);
    written += from - read;
    read = to;
  }
  return out;
}

/** The file as a preview is to decode it: the same picture, with nothing that would turn it. */
export function forPreview(data: Uint8Array): Uint8Array {
  const cut: [number, number][] = [];
  if (isPng(data)) {
    for (let at = 8; at + 12 <= data.length; ) {
      const end = at + 12 + long(data, at);
      const name = String.fromCharCode(...data.subarray(at + 4, at + 8));
      if (name === 'eXIf' && end <= data.length) cut.push([at, end]);
      at = end;
    }
    return without(data, cut);
  }
  // The segments of a JPEG before its picture.
  for (let at = 2; at + 4 <= data.length && data[at] === 0xff && data[at + 1] !== 0xda; ) {
    const marker = data[at + 1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const end = at + 2 + (((data[at + 2] as number) << 8) | (data[at + 3] as number));
    const exif = marker === 0xe1 && EXIF.every((byte, i) => data[at + 4 + i] === byte);
    if (exif && end <= data.length) cut.push([at, end]);
    at = end;
  }
  return without(data, cut);
}
