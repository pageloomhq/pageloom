import { describe, expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { decodeStream } from './filters';
import { Budget, DEFAULT_LIMITS } from './limits';
import type { PdfStream, PdfValue } from './value';

const name = (value: string): PdfValue => ({ kind: 'name', value });
function stream(raw: Uint8Array, entries: Record<string, PdfValue>): PdfStream {
  return { kind: 'stream', dict: { kind: 'dict', map: new Map(Object.entries(entries)) }, raw };
}
const run = (s: PdfStream, limits = {}): Uint8Array =>
  decodeStream(s, (v) => v ?? null, new Budget({ ...DEFAULT_LIMITS, ...limits }));
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('decodeStream', () => {
  test('flate, and no filter', () => {
    const data = text('hello hello hello');
    expect(run(stream(zlibSync(data), { Filter: name('FlateDecode') }))).toEqual(data);
    expect(run(stream(data, {}))).toEqual(data);
  });

  test('ASCIIHex, ASCII85 and run length, as a chain', () => {
    expect(run(stream(text('48 65 6C 6C 6F>'), { Filter: name('AHx') }))).toEqual(text('Hello'));
    expect(run(stream(text('87cURD]i,"Ebo80~>'), { Filter: name('ASCII85Decode') }))).toEqual(
      text('Hello World!'),
    );
    expect(run(stream(Uint8Array.of(2, 65, 66, 67, 254, 68, 128), { Filter: name('RL') }))).toEqual(
      text('ABCDDD'),
    );
    const hex = Array.from(zlibSync(text('chain')), (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
    const both = stream(text(`${hex}>`), { Filter: [name('ASCIIHexDecode'), name('FlateDecode')] });
    expect(run(both)).toEqual(text('chain'));
  });

  test('PNG predictors, as in cross-reference streams', () => {
    // Two rows of three bytes: "up" on the second.
    const rows = Uint8Array.of(0, 1, 2, 3, 2, 1, 1, 1);
    const parms: PdfValue = {
      kind: 'dict',
      map: new Map<string, PdfValue>([
        ['Predictor', 12],
        ['Columns', 3],
      ]),
    };
    const out = run(stream(zlibSync(rows), { Filter: name('FlateDecode'), DecodeParms: parms }));
    expect(Array.from(out)).toEqual([1, 2, 3, 2, 3, 4]);
  });

  test('refuses what it cannot read', () => {
    expect(() => run(stream(text('x'), { Filter: name('LZWDecode') }))).toThrow('not supported');
    expect(() => run(stream(text('x'), { Filter: name('DCTDecode') }))).toThrow('not supported');
    expect(() => run(stream(text('not flate'), { Filter: name('FlateDecode') }))).toThrow(
      'damaged',
    );
  });

  test('a bomb stops at the limit', () => {
    const bomb = zlibSync(new Uint8Array(30 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(40_000);
    expect(() => run(stream(bomb, { Filter: name('FlateDecode') }))).toThrow('too much data');
    const small = zlibSync(new Uint8Array(1 << 20));
    expect(run(stream(small, { Filter: name('FlateDecode') })).length).toBe(1 << 20);
    expect(() =>
      run(stream(small, { Filter: name('FlateDecode') }), { maxStreamBytes: 1000 }),
    ).toThrow('too much data');
  });
});
