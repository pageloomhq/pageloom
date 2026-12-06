import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { DisplayCommand, DisplayList } from '@pageloom/display-list';
import { concat, latin1, type PdfObject, readPdf } from '../test-pdf';
import { createPdfWriter, type PdfResources } from '../writer';
import { JPEG, png } from './fixtures';

const subsetter = await Bun.file(
  join(Bun.resolveSync('harfbuzzjs', import.meta.dir), '../harfbuzz-subset.wasm'),
).bytes();

// Two pixels: red and opaque, then green and see-through.
const SEE_THROUGH = png({ width: 2, height: 1, type: 6, raw: [0, 255, 0, 0, 255, 0, 255, 0, 0] });
const PLAIN = png({ width: 2, height: 1, raw: [0, 1, 2, 3, 4, 5, 6] });

const resources: PdfResources = {
  fonts: [],
  subsetter,
  images: [
    { id: 'photo', data: JPEG },
    { id: 'logo', data: SEE_THROUGH },
    { id: 'again', data: SEE_THROUGH.slice() },
    { id: 'unused', data: PLAIN },
    { id: 'broken', data: PLAIN.subarray(0, 40) },
  ],
};

const show = (assetId: string): DisplayCommand => ({
  op: 'image',
  assetId,
  x: 10,
  y: 20,
  width: 40,
  height: 30,
});
const sheet = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 100, height: 100 },
  commands,
  resources: { fonts: [], images: [] },
});

async function write(...pages: DisplayList[]) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), resources);
  for (const page of pages) await writer.addPage(page);
  await writer.finish();
  const bytes = concat(chunks);
  return { bytes, objects: [...readPdf(bytes).objects.values()] };
}

const images = (objects: PdfObject[]) =>
  objects.filter((object) => object.dict.includes('/Subtype /Image'));

describe('images in a PDF', () => {
  test('are each held once, however many pages and IDs show them', async () => {
    const pages = Array.from({ length: 50 }, (_, i) =>
      sheet(show(i % 2 === 0 ? 'logo' : 'again'), show('logo')),
    );
    const { objects } = await write(...pages);
    // The logo and its mask.
    expect(images(objects)).toHaveLength(2);
    const [dict] = objects.filter((object) => object.dict.includes('/XObject <<'));
    const [, first, second] = /\/XObject << \/Im1 (\d+) 0 R \/Im2 (\d+) 0 R >>/.exec(
      dict?.dict ?? '',
    ) ?? ['', '', ''];
    expect(first).toBe(second);
  });

  test('keep a JPEG as it is, and a PNG as its colours with a soft mask', async () => {
    const { objects } = await write(sheet(show('photo'), show('logo')));
    const [photo, logo, mask] = images(objects);
    expect(photo?.dict).toContain('/Width 128 /Height 64 /ColorSpace /DeviceRGB');
    expect(photo?.stream).toEqual(JPEG);
    expect(logo?.dict).toMatch(/\/SMask \d+ 0 R/);
    // Each row starts with the byte for "differences from above".
    expect([...(logo?.stream ?? [])]).toEqual([2, 255, 0, 0, 0, 255, 0]);
    expect(mask?.dict).toContain('/DeviceGray');
    expect([...(mask?.stream ?? [])]).toEqual([2, 255, 0]);
  });

  test('stretches the unit square of an image to its place', async () => {
    const { objects } = await write(sheet(show('logo')));
    const contents = objects.map((object) => latin1(object.stream ?? new Uint8Array()));
    // 40 by 30 points, 20 from the top of a page of 100, and in no element, so an artifact.
    expect(contents).toContainEqual('/Artifact BMC\nq\n40 0 0 30 10 50 cm\n/Im1 Do\nQ\nEMC\n');
  });

  test('clips and sets opacity as asked', async () => {
    const path = {
      segments: [['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['Z']],
      rule: 'evenodd',
    } as never;
    const { objects } = await write(
      sheet({ op: 'save' }, { op: 'clip', path }, { op: 'opacity', value: 0.5 }, show('logo'), {
        op: 'restore',
      }),
      sheet({ op: 'opacity', value: 0.5 }, { op: 'opacity', value: 0 }),
    );
    const text = objects.map((object) => latin1(object.stream ?? new Uint8Array())).join('');
    expect(text).toContain('0 100 m\n10 100 l\n10 90 l\nh\nW* n\n/A0_5 gs\n');
    const [dict] = objects.filter((object) => object.dict.includes('/ExtGState'));
    expect(dict?.dict).toContain(
      '/ExtGState << /A0 << /ca 0 /CA 0 >> /A0_5 << /ca 0.5 /CA 0.5 >> >>',
    );
  });

  test('names each opacity once, as it is written', async () => {
    const { objects } = await write(
      sheet({ op: 'opacity', value: 0.3 }, { op: 'opacity', value: 0.1 + 0.2 }),
    );
    const [dict] = objects.filter((object) => object.dict.includes('/ExtGState'));
    expect(dict?.dict.match(/\/A0_3 /g)).toHaveLength(1);
  });

  test('fills and then strokes a shape that is see-through, and only then', async () => {
    const shape: DisplayCommand = {
      op: 'path',
      path: { segments: [['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['Z']] },
      fill: { kind: 'solid', color: [1, 0, 0] },
      stroke: { width: 2, paint: { kind: 'solid', color: [0, 0, 1] } },
    };
    const { objects } = await write(
      sheet({ op: 'save' }, { op: 'opacity', value: 0.5 }, shape, { op: 'restore' }, shape),
    );
    const text = objects.map((object) => latin1(object.stream ?? new Uint8Array())).join('');
    expect(text.match(/\nf\n/g)).toHaveLength(1);
    expect(text.match(/\nS\n/g)).toHaveLength(1);
    // After the restore the shape is opaque again, and drawn in one.
    expect(text.match(/\nB\n/g)).toHaveLength(1);
  });

  test('refuses a second call while a page is being written', async () => {
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), resources);
    const first = writer.addPage(sheet(show('logo')));
    await expect(writer.addPage(sheet(show('photo')))).rejects.toThrow('in progress');
    await expect(writer.finish()).rejects.toThrow('in progress');
    await first;
    await writer.finish();
    expect(images([...readPdf(concat(chunks)).objects.values()])).toHaveLength(2);
  });

  test("never hands the sink the caller's own bytes", async () => {
    const data = Buffer.from(JPEG);
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
      ...resources,
      images: [{ id: 'photo', data }],
    });
    await writer.addPage(sheet(show('photo')));
    await writer.finish();
    expect(chunks.some((chunk) => chunk.buffer === data.buffer)).toBe(false);
  });

  test('are the same file for the same pages', async () => {
    const pages = [sheet(show('photo'), show('logo'))];
    expect((await write(...pages)).bytes).toEqual((await write(...pages)).bytes);
  });

  test('reject a page before any of it is written', async () => {
    for (const [id, said] of [
      ['missing', 'unknown image'],
      ['broken', 'cut short'],
    ] as const) {
      const chunks: Uint8Array[] = [];
      const writer = createPdfWriter((chunk) => void chunks.push(chunk), resources);
      await expect(writer.addPage(sheet(show('logo'), show(id)))).rejects.toThrow(said);
      expect(chunks).toHaveLength(0);
      // And the writer can still be used.
      await writer.addPage(sheet(show('logo')));
      await writer.finish();
      expect(images([...readPdf(concat(chunks)).objects.values()])).toHaveLength(2);
    }
  });
});
