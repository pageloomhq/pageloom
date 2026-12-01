// Item 0.6 spike: writes a page with shaped text and a rectangle.
// bun run scripts/spike-pdf.ts [out.pdf]
import { join, resolve } from 'node:path';
import { Face, Font, Blob as HbBlob, Buffer as HbBuffer, shape } from 'harfbuzzjs';
import { createPdfWriter, type PdfGlyph } from '../packages/pdf/src/index';

const root = join(import.meta.dir, '..');
const out = resolve(process.argv[2] ?? join(root, 'out/spike.pdf'));
const data = await Bun.file(join(root, 'assets/fonts/NotoSans-Regular.ttf')).bytes();
const subsetter = await Bun.file(
  Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
).bytes();

const face = new Face(new HbBlob(data));
const font = new Font(face);

/** One left-to-right line, starting at x on the baseline y. */
function shapeLine(text: string, size: number, x: number, y: number): PdfGlyph[] {
  const buffer = new HbBuffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  shape(font, buffer);
  const glyphs = buffer.getGlyphInfosAndPositions();
  const scale = size / face.upem;
  let pen = x;
  return glyphs.map((glyph, i) => {
    // The first glyph of a cluster carries all its characters.
    const next = glyphs.slice(i + 1).find((other) => other.cluster !== glyph.cluster);
    const first = glyphs[i - 1]?.cluster !== glyph.cluster;
    const placed: PdfGlyph = {
      id: glyph.codepoint,
      x: pen + (glyph.xOffset ?? 0) * scale,
      y: y - (glyph.yOffset ?? 0) * scale,
    };
    if (first) placed.text = text.slice(glyph.cluster, next?.cluster ?? text.length);
    pen += (glyph.xAdvance ?? 0) * scale;
    return placed;
  });
}

await Bun.write(out, '');
const file = Bun.file(out).writer();
const writer = createPdfWriter(
  async (chunk) => {
    file.write(chunk);
    await file.flush();
  },
  { fonts: [{ id: 'sans', data }], subsetter },
);

const line = (text: string, size: number, y: number) => ({
  type: 'text' as const,
  fontId: 'sans',
  size,
  fill: [0.1, 0.1, 0.1] as [number, number, number],
  glyphs: shapeLine(text, size, 72, y),
});

await writer.addPage({
  width: 595.28,
  height: 841.89,
  items: [
    { type: 'rect', x: 72, y: 72, width: 451.28, height: 6, fill: [0.15, 0.35, 0.75] },
    line('Pageloom PDF writer spike', 24, 120),
    line('Kerning: AVATAR To Wa. Ligatures: office, affluent.', 12, 150),
    line('Accents: é ñ ő (combining: é q̂). Symbols: € ₹ — “quotes”.', 12, 170),
  ],
});
await writer.finish();
await file.end();
console.log(`wrote ${out}`);
