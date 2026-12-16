import { describe, expect, test } from 'bun:test';
import type { DisplayList } from '@pageloom/display-list';
import { concat, latin1, readPdf } from './test-pdf';
import { createPdfWriter } from './writer';

async function write(page: DisplayList, tagged = false): Promise<string> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter: new Uint8Array(),
    tagged,
  });
  await writer.addPage(page);
  await writer.finish();
  // The file, with its streams decoded after it.
  const bytes = concat(chunks);
  const streams = [...readPdf(bytes).objects.values()].flatMap(({ stream }) =>
    stream ? [latin1(stream)] : [],
  );
  return [latin1(bytes), ...streams].join('\n');
}

const page = (print?: DisplayList['print']): DisplayList => ({
  pageSize: { width: 200, height: 100 },
  ...(print && { print }),
  commands: [
    {
      op: 'path',
      path: { segments: [['M', -9, -9], ['L', 209, -9], ['L', 209, 50], ['L', -9, 50], ['Z']] },
      fill: { kind: 'solid', color: [0.2, 0.4, 0.6] },
    },
  ],
  resources: { fonts: [], images: [] },
});

describe('bleed and crop marks', () => {
  test('without them, every box is the page', async () => {
    const pdf = await write(page());
    expect(pdf).toContain(
      '/MediaBox [0 0 200 100] /CropBox [0 0 200 100] /BleedBox [0 0 200 100] /TrimBox [0 0 200 100]',
    );
    expect(pdf).not.toContain('/Separation');
  });

  test('bleed grows the sheet around the page, which keeps its coordinates', async () => {
    const pdf = await write(page({ bleed: 9, marks: 'none' }));
    expect(pdf).toContain(
      '/MediaBox [-9 -9 209 109] /CropBox [-9 -9 209 109] /BleedBox [-9 -9 209 109] /TrimBox [0 0 200 100]',
    );
    expect(pdf).not.toContain('/Separation');
  });

  test('crop marks stand outside the bleed, in the registration colour, as artifacts', async () => {
    const pdf = await write(page({ bleed: 9, marks: 'crop' }), true);
    expect(pdf).toContain('/MediaBox [-27 -27 227 127]');
    expect(pdf).toContain('/BleedBox [-9 -9 209 109] /TrimBox [0 0 200 100]');
    expect(pdf).toContain('/ColorSpace << /CSAll [/Separation /All /DeviceGray');
    expect(pdf).toContain('/Artifact BMC');
    // Bottom-left corner: level with the edge, from 12 to 24 points out.
    expect(pdf).toContain('-12 0 m -24 0 l');
    expect(pdf).toContain('0 -12 m 0 -24 l');
    expect(pdf).toContain('212 100 m 224 100 l');
  });
});
