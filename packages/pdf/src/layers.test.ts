import { describe, expect, test } from 'bun:test';
import { inflateSync } from 'node:zlib';
import type { DisplayCommand, DisplayList } from '@pageloom/display-list';
import { latin1 } from './parse/document';
import { concat } from './test-pdf';
import { createPdfWriter } from './writer';

const square: DisplayCommand = {
  op: 'path',
  path: { segments: [['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['Z']] },
  fill: { kind: 'solid', color: [0, 0, 0] },
};
const sheet = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 100, height: 100 },
  commands,
  resources: { fonts: [], images: [] },
});

async function write(pages: DisplayList[], pdfA?: '2b') {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter: new Uint8Array(),
    ...(pdfA && { pdfA }),
  });
  for (const page of pages) await writer.addPage(page);
  await writer.finish();
  const text = latin1(concat(chunks));
  // The page's content, inflated, after the file.
  const start = text.indexOf('stream\n') + 7;
  const end = text.indexOf('\nendstream');
  const bytes = concat(chunks).subarray(start, end);
  return `${text}\n${latin1(new Uint8Array(inflateSync(bytes)))}`;
}

describe('print-only and screen-only layers (adr/0180)', () => {
  test('mark their content as optional, on or off by printing and viewing', async () => {
    const text = await write([
      sheet(
        { op: 'beginLayer', layer: 'print' },
        square,
        { op: 'endLayer' },
        { op: 'beginLayer', layer: 'screen' },
        square,
        { op: 'endLayer' },
      ),
    ]);
    expect(text).toContain('/OC /OCprint BDC');
    expect(text).toContain('/OC /OCscreen BDC');
    expect(text).toMatch(/\/Properties << \/OCprint \d+ 0 R \/OCscreen \d+ 0 R >>/);
    expect(text).toContain('/Usage << /Print << /PrintState /ON >> /View << /ViewState /OFF >> >>');
    expect(text).toMatch(/\/OCProperties << \/OCGs \[\d+ 0 R \d+ 0 R\] \/D << .*\/OFF \[\d+ 0 R\]/);
    expect(text).toContain('/Event /Print');
  });

  test('a file without layers has no optional content', async () => {
    expect(await write([sheet(square)])).not.toContain('/OCProperties');
  });

  test('are refused when nested, unended or in PDF/A', async () => {
    const begin: DisplayCommand = { op: 'beginLayer', layer: 'print' };
    await expect(
      write([sheet(begin, begin, { op: 'endLayer' }, { op: 'endLayer' })]),
    ).rejects.toThrow('not nested');
    await expect(write([sheet(begin, square)])).rejects.toThrow('without its end');
    await expect(write([sheet({ op: 'endLayer' })])).rejects.toThrow('without its start');
    await expect(write([sheet(begin, square, { op: 'endLayer' })], '2b')).rejects.toThrow('PDF/A');
  });
});
