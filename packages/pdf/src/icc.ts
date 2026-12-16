/**
 * An sRGB ICC profile (version 2.1, display class), made in code so that no profile file is bundled
 * (adr/0123). Primaries are the D50-adapted sRGB ones; the tone curves sample the sRGB transfer
 * function.
 */

/** Samples in each tone curve. */
const CURVE_POINTS = 1024;
/** The profile's date, fixed so that the bytes never change. */
const DATE = [2026, 12, 16, 0, 0, 0];

const s15 = (value: number) => Math.round(value * 65536);

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));

function xyz(x: number, y: number, z: number): number[] {
  return [...ascii('XYZ '), 0, 0, 0, 0, ...[x, y, z].flatMap((v) => int32(s15(v)))];
}

const int32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const int16 = (n: number) => [(n >>> 8) & 255, n & 255];

function curve(): number[] {
  const out = [...ascii('curv'), 0, 0, 0, 0, ...int32(CURVE_POINTS)];
  for (let i = 0; i < CURVE_POINTS; i++) {
    const v = i / (CURVE_POINTS - 1);
    const linear = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    out.push(...int16(Math.round(linear * 65535)));
  }
  return out;
}

/** textDescriptionType: ASCII, with empty Unicode and ScriptCode parts. */
function description(text: string): number[] {
  return [
    ...ascii('desc'),
    0,
    0,
    0,
    0,
    ...int32(text.length + 1),
    ...ascii(text),
    0,
    ...int32(0),
    ...int32(0),
    ...int16(0),
    0,
    ...new Array(67).fill(0),
  ];
}

const textTag = (text: string) => [...ascii('text'), 0, 0, 0, 0, ...ascii(text), 0];

const pad = (bytes: number[]) => {
  while (bytes.length % 4 !== 0) bytes.push(0);
  return bytes;
};

let made: Uint8Array | undefined;

/** The profile's bytes, made once. */
export function srgbProfile(): Uint8Array {
  if (made) return made;
  const trc = curve();
  const tags: [string, number[]][] = [
    ['desc', description('sRGB IEC61966-2.1')],
    ['cprt', textTag('No copyright, use freely')],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(0.436066, 0.222488, 0.013916)],
    ['gXYZ', xyz(0.385147, 0.716873, 0.097076)],
    ['bXYZ', xyz(0.143066, 0.060608, 0.714096)],
    ['rTRC', trc],
    ['gTRC', trc],
    ['bTRC', trc],
  ];
  const tableSize = 4 + tags.length * 12;
  const table: number[] = [...int32(tags.length)];
  const data: number[] = [];
  // The three curves share one copy.
  let trcAt: number | undefined;
  for (const [signature, body] of tags) {
    let at = 128 + tableSize + data.length;
    if (body === trc && trcAt !== undefined) at = trcAt;
    else {
      if (body === trc) trcAt = at;
      data.push(...pad([...body]));
    }
    table.push(...ascii(signature), ...int32(at), ...int32(body.length));
  }
  const size = 128 + tableSize + data.length;
  const header = [
    ...int32(size),
    0,
    0,
    0,
    0, // preferred CMM: none
    0x02,
    0x10,
    0,
    0, // version 2.1
    ...ascii('mntr'),
    ...ascii('RGB '),
    ...ascii('XYZ '),
    ...DATE.flatMap(int16),
    ...ascii('acsp'),
    0,
    0,
    0,
    0, // platform
    0,
    0,
    0,
    0, // flags
    0,
    0,
    0,
    0, // manufacturer
    0,
    0,
    0,
    0, // model
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0, // attributes
    0,
    0,
    0,
    0, // perceptual intent
    ...[0.9642, 1, 0.8249].flatMap((v) => int32(s15(v))), // D50
    0,
    0,
    0,
    0, // creator
  ];
  while (header.length < 128) header.push(0);
  made = Uint8Array.from([...header, ...table, ...data]);
  return made;
}
