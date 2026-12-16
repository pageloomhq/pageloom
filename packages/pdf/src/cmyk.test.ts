// CMYK colours and output (adr/0130).
import { describe, expect, test } from 'bun:test';
import type { DisplayCommand, DisplayList, Paint } from '@pageloom/display-list';
import { JPEG, png } from './image/fixtures';
import { concat, latin1, readPdf } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

// A 4 by 4 CMYK JPEG as Adobe software writes it, with inverted inks (made with Pillow).
const CMYK_JPEG = Uint8Array.from(
  atob(
    '/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwADAgIDAgIDAwMDBAMDBAUIBQUEBAUKBwcGCAwKDAwLCgsLDQ4SEA0OEQ4LCxAWEBETFBUVFQwPFxgWFBgSFBUU/8AAFAgABAAEBEMRAE0RAFkRAEsRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EQwBNAFkASwAAPwD9U6+za/Kqv0dr/9k=',
  ),
  (c) => c.charCodeAt(0),
);
const PLAIN = png({ width: 2, height: 1, raw: [0, 255, 0, 0, 0, 0, 255] });

const square = (fill?: Paint): DisplayCommand => ({
  op: 'path',
  path: { segments: [['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['Z']] },
  ...(fill && { fill }),
  stroke: { paint: { kind: 'solid', color: [1, 0, 0] }, width: 1 },
});
const show = (assetId: string): DisplayCommand => ({
  op: 'image',
  assetId,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
});
const sheet = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 100, height: 100 },
  commands,
  resources: { fonts: [], images: [] },
});

async function write(page: DisplayList, options: Partial<PdfResources> = {}) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter: new Uint8Array(),
    tagged: false,
    images: [
      { id: 'cmyk', data: CMYK_JPEG },
      { id: 'rgb', data: JPEG },
      { id: 'png', data: PLAIN },
    ],
    ...options,
  });
  await writer.addPage(page);
  await writer.finish();
  const objects = [...readPdf(concat(chunks)).objects.values()];
  return {
    dicts: objects.map((o) => o.dict).join('\n'),
    streams: objects.flatMap((o) => (o.stream ? [o.stream] : [])),
    text: objects.map((o) => (o.stream ? latin1(o.stream) : '')).join('\n'),
  };
}

describe('CMYK', () => {
  test('a CMYK colour is written with k and K; RGB stays rg and RG', async () => {
    const { text } = await write(sheet(square({ kind: 'solid', color: [0, 0.2, 1, 0.1] })));
    expect(text).toContain('0 0.2 1 0.1 k');
    expect(text).toContain('1 0 0 RG');
  });

  test('a gradient with a CMYK stop is a CMYK shading', async () => {
    const { dicts } = await write(
      sheet(
        square({
          kind: 'linear',
          from: { x: 0, y: 0 },
          to: { x: 10, y: 0 },
          stops: [
            { at: 0, color: [1, 1, 1] },
            { at: 1, color: [0, 0, 0, 1] },
          ],
        }),
      ),
    );
    expect(dicts).toContain('/ColorSpace /DeviceCMYK');
    expect(dicts).toContain('/C0 [0 0 0 0] /C1 [0 0 0 1]');
  });

  test('CMYK output turns every colour and PNG into inks', async () => {
    const { text, dicts, streams } = await write(
      sheet(square({ kind: 'solid', color: [0.5, 0.5, 0.5] }), show('png')),
      { color: 'cmyk' },
    );
    expect(text).toContain('0 0 0 0.5 k');
    expect(text).toContain('0 1 1 0 K');
    expect(text).not.toMatch(/ rg\n| RG\n/);
    expect(dicts).toContain('/ColorSpace /DeviceCMYK');
    // Red, then blue: four inks a pixel behind the row's predictor byte.
    expect([...(streams.find((s) => s.length === 9) ?? [])]).toEqual([
      2, 0, 255, 255, 0, 255, 255, 0, 0,
    ]);
  });

  test('a CMYK JPEG is embedded as it is, its inverted inks undone by /Decode', async () => {
    const { dicts } = await write(sheet(show('cmyk')));
    expect(dicts).toContain(
      '/ColorSpace /DeviceCMYK /BitsPerComponent 8 /Decode [1 0 1 0 1 0 1 0]',
    );
  });

  test('an RGB JPEG in CMYK output is decoded and stored as inks', async () => {
    const { dicts } = await write(sheet(show('rgb')), { color: 'cmyk' });
    expect(dicts).toContain('/ColorSpace /DeviceCMYK /BitsPerComponent 8 /DecodeParms');
    expect(dicts).not.toContain('/DCTDecode');
  });

  test('CMYK with PDF/A is refused', async () => {
    await expect(write(sheet(), { color: 'cmyk', pdfA: '2b' })).rejects.toThrow('sRGB');
    await expect(
      write(sheet(square({ kind: 'solid', color: [0, 0, 0, 1] })), { pdfA: '2b' }),
    ).rejects.toThrow('CMYK colours');
    await expect(write(sheet(show('cmyk')), { pdfA: '2b' })).rejects.toThrow('CMYK pictures');
  });
});
