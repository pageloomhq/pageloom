// Item 0.6 spike: writes a page with shaped text and a rectangle.
// bun run scripts/spike-pdf.ts [out.pdf]
import { join, resolve } from 'node:path';
import type { DisplayCommand } from '../packages/display-list/src/index';
import { loadFont, shapeLine } from '../packages/engine/src/internal';
import { createPdfWriter } from '../packages/pdf/src/index';
import { a4, rect } from './spike-scripts-doc';

const root = join(import.meta.dir, '..');
const out = resolve(process.argv[2] ?? join(root, 'out/spike.pdf'));
const data = await Bun.file(join(root, 'assets/fonts/NotoSans-Regular.ttf')).bytes();
const subsetter = await Bun.file(
  Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
).bytes();

const font = loadFont({ id: 'sans', data });

await Bun.write(out, '');
const file = Bun.file(out).writer();
const writer = createPdfWriter(
  async (chunk) => {
    file.write(chunk);
    await file.flush();
  },
  { fonts: [{ id: 'sans', data }], subsetter },
);

const line = (text: string, size: number, y: number): DisplayCommand[] =>
  shapeLine(text, {
    fonts: [font],
    size,
    x: 72,
    y,
    color: { kind: 'solid', color: [0.1, 0.1, 0.1] },
  }).runs.map((run) => ({ op: 'text', run }));

await writer.addPage(
  a4([
    rect(72, 72, 451.28, 6, [0.15, 0.35, 0.75]),
    ...line('Pageloom PDF writer spike', 24, 120),
    ...line('Kerning: AVATAR To Wa. Ligatures: office, affluent.', 12, 150),
    ...line('Accents: é ñ ő (combining: é q̂). Symbols: € ₹ — “quotes”.', 12, 170),
  ]),
);
await writer.finish();
await file.end();
console.log(`wrote ${out}`);
