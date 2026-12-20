import { describe, expect, test } from 'bun:test';
import { srgbProfile } from './icc';
import { latin1 } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

const base: PdfResources = { fonts: [], subsetter: new Uint8Array(0) };

async function write(extra: Partial<PdfResources>): Promise<string> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(new Uint8Array(chunk)), {
    ...base,
    ...extra,
  });
  await writer.addPage({
    pageSize: { width: 100, height: 100 },
    commands: [],
    resources: { fonts: [], images: [] },
  } as never);
  await writer.finish();
  return latin1(Buffer.concat(chunks));
}

describe('PDF/A', () => {
  test('2b names an sRGB output intent and the part and conformance in the XMP', async () => {
    const pdf = await write({ pdfA: '2b', metadata: { title: 'Kept' } });
    expect(pdf).toMatch(
      /\/OutputIntents \[<< \/Type \/OutputIntent \/S \/GTS_PDFA1 \/OutputConditionIdentifier <735247422049454336313936362D322E31> .*\/DestOutputProfile \d+ 0 R >>\]/,
    );
    expect(pdf).toContain('<pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>');
    expect(pdf).toContain('/N 3');
  });

  test('without it, the file has neither', async () => {
    const pdf = await write({});
    expect(pdf).not.toContain('OutputIntents');
    expect(pdf).not.toContain('pdfaid');
  });

  test('what PDF/A cannot hold is refused before anything is written', () => {
    const make = (extra: Partial<PdfResources>) => () =>
      createPdfWriter(() => {}, { ...base, ...extra });
    expect(make({ pdfA: '2b', encryption: { ownerPassword: 'o' } })).toThrow('cannot be encrypted');
    expect(
      make({
        pdfA: '2b',
        attachments: [{ name: 'a.txt', data: new Uint8Array(1), mime: 'text/plain' }],
      }),
    ).toThrow('use 3b');
    expect(make({ pdfA: '1a' as never })).toThrow('unknown PDF/A level');
  });
});

describe('PDF/UA', () => {
  test('names part 1 in the XMP, and describes its schema where the file is PDF/A as well', async () => {
    const metadata = { title: 'Kept', language: 'en' };
    const alone = await write({ pdfUA: '1', metadata });
    expect(alone).toContain('<pdfuaid:part>1</pdfuaid:part>');
    expect(alone).toContain('/DisplayDocTitle true');
    expect(alone).not.toContain('pdfaExtension');
    const both = await write({ pdfUA: '1', pdfA: '2b', metadata });
    expect(both).toContain('<pdfaSchema:prefix>pdfuaid</pdfaSchema:prefix>');
    expect(await write({ pdfA: '2b', metadata })).not.toContain('pdfuaid');
  });

  test('needs a tagged file with a title and a language', () => {
    const make = (extra: Partial<PdfResources>) => () =>
      createPdfWriter(() => {}, { ...base, ...extra });
    const metadata = { title: 'T', language: 'en' };
    expect(make({ pdfUA: '1', metadata: { language: 'en' } })).toThrow('needs a title');
    expect(make({ pdfUA: '1', metadata: { title: 'T' } })).toThrow('needs a language');
    expect(make({ pdfUA: '1', metadata, tagged: false })).toThrow('must be tagged');
    expect(make({ pdfUA: '2' as never, metadata })).toThrow('unknown PDF/UA part');
  });
});

describe('the sRGB profile', () => {
  test('is a version 2.1 RGB display profile whose size matches its header', () => {
    const icc = srgbProfile();
    const view = new DataView(icc.buffer, icc.byteOffset);
    expect(view.getUint32(0)).toBe(icc.length);
    expect(latin1(icc.subarray(12, 24))).toBe('mntrRGB XYZ ');
    expect(latin1(icc.subarray(36, 40))).toBe('acsp');
    expect(icc[8]).toBe(2);
    expect(view.getUint32(128)).toBe(9);
    expect(srgbProfile()).toBe(icc);
  });
});
