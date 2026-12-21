import { describe, expect, test } from 'bun:test';
import type { DisplayList } from '@pageloom/display-list';
import { createPdfWriter, parsePdf } from '@pageloom/pdf';
import { editPdfFiles, rotation } from './edit-pdf';
import type { RenderError } from './error';

const subsetter = await Bun.file(
  Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
).bytes();

/** A file of our own writer, a black bar near the top left of each page. */
async function file(sizes: { width: number; height: number }[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter,
    tagged: false,
  });
  for (const pageSize of sizes) {
    const bar: DisplayList = {
      pageSize,
      commands: [
        {
          op: 'path',
          path: { segments: [['M', 20, 20], ['L', 200, 20], ['L', 200, 40], ['L', 20, 40], ['Z']] },
          fill: { kind: 'solid', color: [0, 0, 0] },
        },
      ],
      resources: { fonts: [], images: [] },
    };
    await writer.addPage(bar);
  }
  await writer.finish();
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const a4 = { width: 595.28, height: 841.89 };
const a5 = { width: 419.53, height: 595.28 };
const one = await file([a4, a5, a4]);
const two = await file([a5]);

async function edit(
  ...args: Parameters<typeof editPdfFiles> extends [unknown, ...infer R] ? R : never
) {
  const chunks: Uint8Array[] = [];
  const result = await editPdfFiles((c) => void chunks.push(c.slice()), ...args);
  return { ...result, bytes: new Uint8Array(await new Blob(chunks).arrayBuffer()) };
}

const sizesOf = (bytes: Uint8Array) => {
  const doc = parsePdf(bytes);
  return Array.from({ length: doc.pageCount }, (_, i) => {
    const { width, height } = doc.page(i + 1);
    return [Math.round(width), Math.round(height)];
  });
};

describe('editPdfFiles', () => {
  test('merges every page of every file when no pages are chosen', async () => {
    const out = await edit([one, two], { subsetter });
    expect(out.pages).toBe(4);
    expect(sizesOf(out.bytes)).toEqual([
      [595, 842],
      [420, 595],
      [595, 842],
      [420, 595],
    ]);
  });

  test('picks, repeats, reorders and turns pages; sideways pages swap their size', async () => {
    const out = await edit([one, two], {
      subsetter,
      pages: [
        { file: 1, page: 1 },
        { file: 0, page: 3, rotate: 90 },
        { file: 0, page: 3, rotate: 180 },
        { file: 0, page: 2, rotate: 270 },
      ],
    });
    expect(sizesOf(out.bytes)).toEqual([
      [420, 595],
      [842, 595],
      [595, 842],
      [595, 420],
    ]);
  });

  test('the same input gives the same bytes', async () => {
    const now = new Date('2027-01-01T00:00:00Z');
    const pages = [{ file: 0, page: 2, rotate: 90 as const }];
    const a = await edit([one], { subsetter, now, pages });
    const b = await edit([one], { subsetter, now, pages });
    expect(a.bytes).toEqual(b.bytes);
  });

  test('encrypts with a password', async () => {
    const out = await edit([two], {
      subsetter,
      encryption: { ownerPassword: 'owner', userPassword: 'user', seed: new Uint8Array(32) },
    });
    expect(new TextDecoder('latin1').decode(out.bytes)).toContain('/Encrypt');
  });

  test('refuses a page the file does not have, and files that are not PDFs', async () => {
    const code = async (run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (error) {
        return `${(error as RenderError).errors[0]?.code} ${(error as RenderError).errors[0]?.path}`;
      }
      return 'none';
    };
    expect(await code(() => edit([one], { subsetter, pages: [{ file: 0, page: 4 }] }))).toBe(
      'pdf.no_page pages[0]',
    );
    expect(await code(() => edit([one], { subsetter, pages: [{ file: 1, page: 1 }] }))).toBe(
      'pdf.no_page pages[0]',
    );
    expect(await code(() => edit([new TextEncoder().encode('hello')], { subsetter }))).toStartWith(
      'pdf.',
    );
    expect(await code(() => edit([], { subsetter }))).toBe('pdf.no_page files');
  });

  test('rotation matrices map the top-left corner where a turned page puts it', () => {
    const apply = (m: number[], x: number, y: number) => [
      (m[0] as number) * x + (m[2] as number) * y + (m[4] as number),
      (m[1] as number) * x + (m[3] as number) * y + (m[5] as number),
    ];
    // 100 wide, 200 tall: turned clockwise, the top-left goes to the top-right of a 200 x 100 page.
    expect(apply(rotation(90, 100, 200) as number[], 0, 0)).toEqual([200, 0]);
    expect(apply(rotation(180, 100, 200) as number[], 0, 0)).toEqual([100, 200]);
    expect(apply(rotation(270, 100, 200) as number[], 0, 0)).toEqual([0, 100]);
    expect(rotation(0, 100, 200)).toBeUndefined();
  });
});
