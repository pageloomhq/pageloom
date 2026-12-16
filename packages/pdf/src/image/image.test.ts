import { describe, expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { ImageError } from './error';
import { chunk, JPEG, type PngSpec, png } from './fixtures';
import { imageInfo } from './info';
import { decodePng } from './png';

const SAMPLES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** The rows of a PNG for samples given pixel by pixel, each row behind the filter asked for. */
function rowsOf(
  samples: number[],
  { width, height, depth = 8, type = 2, interlace = 0 }: Omit<PngSpec, 'raw'>,
  filters: number[],
): number[] {
  const count = SAMPLES[type] as number;
  const step = Math.max(1, (count * depth) >> 3);
  const raw: number[] = [];
  let used = 0;
  for (const [x0, y0, dx, dy] of interlace ? ADAM7 : [[0, 0, 1, 1] as const]) {
    const columns = Math.ceil((width - x0) / dx);
    const rows = Math.ceil((height - y0) / dy);
    if (columns <= 0 || rows <= 0) continue;
    let above: number[] = [];
    for (let r = 0; r < rows; r++) {
      const row = new Array<number>(Math.ceil((columns * count * depth) / 8)).fill(0);
      for (let c = 0; c < columns; c++) {
        for (let s = 0; s < count; s++) {
          const value = samples[((y0 + r * dy) * width + x0 + c * dx) * count + s] as number;
          const bit = (c * count + s) * depth;
          if (depth === 16) {
            row[bit >> 3] = value >> 8;
            row[(bit >> 3) + 1] = value & 255;
          } else {
            row[bit >> 3] = (row[bit >> 3] as number) | (value << (8 - depth - (bit & 7)));
          }
        }
      }
      const filter = filters[used++ % filters.length] as number;
      const filtered = row.map((byte, i) => {
        const left = i >= step ? (row[i - step] as number) : 0;
        const up = above[i] ?? 0;
        const corner = i >= step ? (above[i - step] ?? 0) : 0;
        const guess = left + up - corner;
        const [a, b, c] = [left, up, corner].map((v) => Math.abs(guess - v)) as [
          number,
          number,
          number,
        ];
        const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
        const predicted = [0, left, up, (left + up) >> 1, paeth][filter] as number;
        return (byte - predicted) & 255;
      });
      raw.push(filter, ...filtered);
      above = row;
    }
  }
  return raw;
}

// Colour type and depth, every pair a PNG may have but those of a palette.
const KINDS = [
  [0, 1],
  [0, 2],
  [0, 4],
  [0, 8],
  [0, 16],
  [2, 8],
  [2, 16],
  [4, 8],
  [4, 16],
  [6, 8],
  [6, 16],
] as const;

/** Whole numbers below `end`, the same on every run. */
function seeded(seed: number) {
  let state = seed;
  return (end: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * end);
  };
}

describe('decodePng', () => {
  test('reads every colour type and depth, filtered and interlaced', () => {
    const next = seeded(46);
    for (let run = 0; run < 400; run++) {
      const [type, depth] = KINDS[run % KINDS.length] as (typeof KINDS)[number];
      const kind = {
        type,
        depth,
        width: 1 + next(11),
        height: 1 + next(11),
        interlace: next(2),
      };
      const { width, height } = kind;
      const filters = Array.from({ length: 1 + next(6) }, () => next(5));
      const count = SAMPLES[type] as number;
      const most = 2 ** depth - 1;
      const samples = Array.from({ length: width * height * count }, () => next(most + 1));
      const found = decodePng(png({ ...kind, raw: rowsOf(samples, kind, filters) }));
      const scaled = (v: number) => (depth === 16 ? v >> 8 : Math.round((v * 255) / most));
      const channels = type === 0 || type === 4 ? 1 : 3;
      const color: number[] = [];
      const alpha: number[] = [];
      for (let i = 0; i < width * height; i++) {
        const pixel = samples.slice(i * count, (i + 1) * count);
        color.push(...pixel.slice(0, channels).map(scaled));
        alpha.push(count > channels ? scaled(pixel[channels] as number) : 255);
      }
      expect(found.channels).toBe(channels);
      expect([...found.color]).toEqual(color);
      const opaque = alpha.every((value) => value === 255);
      expect(found.alpha && [...found.alpha]).toEqual(opaque ? undefined : alpha);
    }
  });

  test('reads a palette, with transparency of its own', () => {
    const spec = { width: 3, height: 1, type: 3, depth: 2 };
    const palette = [255, 0, 0, 0, 255, 0, 0, 0, 255];
    // Indexes 0, 1 and 2 in two bits each.
    const found = decodePng(
      png({ ...spec, palette, transparency: [0, 128], raw: [0, 0b00011000] }),
    );
    expect([...found.color]).toEqual(palette);
    expect([...(found.alpha ?? [])]).toEqual([0, 128, 255]);
  });

  test('makes see-through what a colour key names, and only that', () => {
    const raw = [0, 10, 20, 30, 10, 20, 31];
    const found = decodePng(png({ width: 2, height: 1, transparency: [0, 10, 0, 20, 0, 30], raw }));
    expect([...(found.alpha ?? [])]).toEqual([0, 255]);
    const grey = png({ width: 2, height: 1, type: 0, transparency: [0, 7], raw: [0, 7, 8] });
    expect([...(decodePng(grey).alpha ?? [])]).toEqual([0, 255]);
  });

  test('reads a file cut into the smallest parts in good time', () => {
    const [width, height] = [512, 512];
    const raw = new Uint8Array(height * (1 + width));
    // Stored blocks, which the compressed stream holds back until each is whole.
    const packed = zlibSync(raw, { level: 0 });
    const parts = Array.from(packed, (byte) => chunk('IDAT', [byte]));
    const head = png({ width, height, type: 0, raw: [0] }).subarray(0, 33);
    const cut = Uint8Array.from([...head, ...parts.flat(), ...chunk('IEND', [])]);
    const started = performance.now();
    expect(decodePng(cut).color).toHaveLength(width * height);
    expect(performance.now() - started).toBeLessThan(2000);
  }, 20_000);

  test('refuses see-through colours of the wrong size, and reads only their bits', () => {
    const grey = { width: 2, height: 1, type: 0, raw: [0, 7, 8] };
    for (const transparency of [[], [0], [0, 1, 2]]) {
      expect(() => decodePng(png({ ...grey, transparency }))).toThrow('wrong size');
    }
    const palette = { width: 1, height: 1, type: 3, palette: [1, 2, 3], raw: [0, 0] };
    expect(() => decodePng(png({ ...palette, transparency: [0, 0] }))).toThrow('more transparency');
    // The upper byte means nothing at 8 bits.
    const found = decodePng(png({ ...grey, transparency: [1, 7] }));
    expect([...(found.alpha ?? [])]).toEqual([0, 255]);
  });

  test('refuses what is damaged, and never unpacks more than the size asks', () => {
    const good = { width: 2, height: 1, raw: [0, 1, 2, 3, 4, 5, 6] };
    const cases: [Uint8Array, string][] = [
      [png({ ...good, raw: [0, 1, 2] }), 'less than'],
      [png({ ...good, raw: new Uint8Array(5_000_000) }), 'more than'],
      [png({ ...good, raw: [5, 1, 2, 3, 4, 5, 6] }), 'filter'],
      [png({ ...good, depth: 3 }), 'do not go together'],
      [png({ ...good, type: 3, raw: [0, 0, 0] }), 'palette'],
      [png({ ...good, type: 3, palette: [1, 2, 3], raw: [0, 0, 9] }), 'does not have'],
      [png(good).subarray(0, 40), 'cut short'],
      [png({ ...good, interlace: 2 }), 'unknown kind'],
      [
        Uint8Array.from([
          ...png(good).subarray(0, 33),
          ...chunk('IDAT', [1, 2, 3]),
          ...chunk('IEND', []),
        ]),
        'unpacked',
      ],
    ];
    for (const [file, said] of cases) expect(() => decodePng(file)).toThrow(said);
  });

  test('refuses too many pixels before it reads any', () => {
    for (const [width, height] of [
      [16_385, 1],
      [8000, 8000],
    ] as const) {
      const file = png({ width, height, raw: [0] });
      expect(() => imageInfo(file)).toThrow('too large');
      expect(() => decodePng(file)).toThrow('too large');
    }
  });

  test('gives only its own errors for any bytes', () => {
    const file = png({ width: 4, height: 3, raw: new Uint8Array(39) });
    const next = seeded(47);
    for (let run = 0; run < 2000; run++) {
      const damaged = file.slice();
      damaged[next(file.length)] = next(256);
      try {
        decodePng(damaged);
      } catch (error) {
        expect(error).toBeInstanceOf(ImageError);
      }
    }
  });
});

describe('imageInfo', () => {
  const table = (id = 0) => [0xff, 0xdb, 0, 67, id, ...new Array(64).fill(1)];
  // A frame header for the marker, depth and number of components given.
  const frame = (marker: number, depth: number, components: number, sampling = 0x11, uses = 0) => [
    ...[0xff, marker, 0, 8 + 3 * components, depth, 0, 8, 0, 16, components],
    ...Array.from({ length: components }, (_, i) => [i + 1, sampling, uses]).flat(),
  ];
  const START = [0xff, 0xd8];
  const SCAN = [0xff, 0xda, 0, 2, 0xff, 0xd9];
  const file = (...parts: number[][]) => Uint8Array.from(parts.flat());
  const jpeg = (marker: number, depth: number, components: number) =>
    file(START, table(), frame(marker, depth, components), SCAN);

  test('reads the size and channels of a JPEG', () => {
    expect(imageInfo(JPEG)).toEqual({ format: 'jpeg', width: 128, height: 64, channels: 3 });
    expect(imageInfo(jpeg(0xc2, 8, 1))).toMatchObject({ channels: 1 });
  });

  test('refuses the JPEGs a PDF cannot hold as they are', () => {
    expect(() => imageInfo(jpeg(0xc0, 8, 2))).toThrow('other colour channels');
    expect(() => imageInfo(jpeg(0xc3, 8, 3))).toThrow('unusual');
    expect(() => imageInfo(jpeg(0xc9, 8, 3))).toThrow('unusual');
    expect(() => imageInfo(jpeg(0xc0, 12, 3))).toThrow('more than 8 bits');
    expect(() => imageInfo(JPEG.subarray(0, JPEG.length - 40))).toThrow('damaged');
    expect(() => imageInfo(JPEG.subarray(0, 100))).toThrow('damaged');
    expect(() => imageInfo(new TextEncoder().encode('<svg/>'))).toThrow('neither');
  });

  test('refuses a JPEG whose parts do not make a picture', () => {
    const good = frame(0xc0, 8, 3);
    for (const broken of [
      file(START, table(), good, good, SCAN),
      file(START, START, table(), good, SCAN),
      file(START, table(), good, [0xff, 0xd9], SCAN),
      file(START, good, SCAN),
      file(START, table(1), good, SCAN),
      file(START, table(), frame(0xc0, 8, 3, 0x01), SCAN),
      file(START, table(), frame(0xc0, 8, 3, 0x51), SCAN),
      file(START, [0xff, 0xdb, 0, 4, 0, 1], good, SCAN),
      file(
        START,
        table(),
        [...good.slice(0, 3), (good[3] as number) + 1, ...good.slice(4), 0],
        SCAN,
      ),
    ]) {
      expect(() => imageInfo(broken)).toThrow('damaged');
    }
  });

  test('gives only its own errors for any bytes', () => {
    const next = seeded(48);
    for (let run = 0; run < 2000; run++) {
      const bytes = Array.from({ length: next(60) }, () => next(256));
      const file = Uint8Array.from(run % 2 === 0 ? [0xff, 0xd8, 0xff, ...bytes] : bytes);
      try {
        imageInfo(file);
      } catch (error) {
        expect(error).toBeInstanceOf(ImageError);
      }
    }
  });
});
