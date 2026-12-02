// Speed measurements. No budget is enforced yet: cases against it arrive in build item 1.13.
// Budget from docs/design/engine.md: a typical one-page invoice well under 100 ms in a warm
// worker.
//
// Layout (0.8, adr/0010-taffy-layout.md): a stack of rows, each row four texts of equal share.

import { type LayoutNode, layoutTree } from '../src/layout/layout';
import { computeFlex, type FlexNode, initLayout } from '../src/layout/taffy';
import { createMemoryResources } from '../src/resources/memory';
import { createFontCache } from '../src/text/font-cache';
import { shapeLine } from '../src/text/line';
import { createParagraph, type Paragraph } from '../src/text/paragraph';
import { loadFont } from '../src/text/shape';

const assets = `${import.meta.dir}/../../../assets/fonts`;
const font = async (id: string, file: string) =>
  loadFont({ id, data: await Bun.file(`${assets}/${file}`).bytes() });
const fonts = [
  await font('latin', 'NotoSans-Regular.ttf'),
  await font('devanagari', 'NotoSansDevanagari-Regular.ttf'),
  await font('arabic', 'NotoSansArabic-Regular.ttf'),
];
const entry = Bun.resolveSync('taffy-layout/wasm', import.meta.dir);
initLayout(await Bun.file(entry.replace(/[^/\\]+$/, 'taffy_wasm_bg.wasm')).bytes());

const WORDS = 'invoice total amount due for services rendered in the period shown above'.split(' ');
const COLUMNS = [0, 1, 2, 3];
const options = { fonts, x: 0, y: 0, width: 500 };

const textTree = (rows: number, words: number): LayoutNode => ({
  id: 'root',
  type: 'stack',
  children: Array.from({ length: rows }, (_, row) => ({
    id: `r${row}`,
    type: 'row' as const,
    gap: 8,
    children: COLUMNS.map((column) => ({
      id: `r${row}c${column}`,
      type: 'text' as const,
      size: 10,
      grow: 1,
      text: Array.from({ length: words }, (_, i) => WORDS[(row + column + i) % WORDS.length]).join(
        ' ',
      ),
    })),
  })),
});

// The same shape with sizes known in advance, which leaves out the text engine.
const known: Paragraph = {
  minWidth: 40,
  maxWidth: 90,
  height: () => 15,
  lines: () => ['x'],
  spans: () => [],
  place: () => [],
  leaders: () => [],
};
const flex = (
  direction: FlexNode['direction'],
  children: FlexNode[],
  rest: Partial<FlexNode> = {},
): FlexNode => ({
  direction,
  gap: 0,
  padding: 0,
  width: undefined,
  grow: undefined,
  children,
  ...rest,
});
const knownTree = (rows: number) =>
  flex(
    'column',
    Array.from({ length: rows }, () =>
      flex(
        'row',
        COLUMNS.map(() => flex('column', [], { grow: 1, paragraph: known })),
        { gap: 8 },
      ),
    ),
  );

/** Milliseconds for the second run. */
function time<T>(task: () => T): { ms: number; result: T } {
  task();
  const start = performance.now();
  const result = task();
  return { ms: performance.now() - start, result };
}

console.log('rows x words | measure calls | total ms | Taffy with known sizes ms');
for (const [rows, words] of [
  [25, 3],
  [100, 3],
  [500, 3],
  [100, 12],
] as const) {
  const tree = textTree(rows, words);
  const sized = knownTree(rows);
  const full = time(() => layoutTree(tree, options));
  const bare = time(() => computeFlex(sized, options.width));
  console.log(
    `${rows} x ${words} | ${full.result.measureCalls} | ${full.ms.toFixed(0)} | ` +
      bare.ms.toFixed(0),
  );
}

const memory = () => Math.round(process.memoryUsage().rss / 1e6);
const smallTree = knownTree(8);
const readings: number[] = [];
for (let i = 1; i <= 6000; i++) {
  computeFlex(smallTree, options.width);
  if (i % 1000 === 0) readings.push(memory());
}
console.log(`resident MB after each 1,000 layouts of 41 nodes: ${readings.join(', ')}`);
// Fonts (1.1, adr/0018-font-cache.md): loading a style's fonts and setting a line in them, as a
// new document does, without a cache and with one that holds them already.
const faces = [
  ['latin', 'NotoSans-Regular.ttf', 'The quick brown fox jumps over the lazy dog 1,250.00'],
  ['devanagari', 'NotoSansDevanagari-Regular.ttf', 'सभी मनुष्य स्वतंत्र पैदा होते हैं'],
  ['arabic', 'NotoSansArabic-Regular.ttf', 'يولد جميع الناس أحرارا'],
] as const;
const resources = await createMemoryResources(
  await Promise.all(
    faces.map(async ([id, file]) => ({
      id,
      family: id,
      weight: 400,
      style: 'normal' as const,
      scripts: [],
      data: await Bun.file(`${assets}/${file}`).bytes(),
    })),
  ),
);
const fontCache = createFontCache({ limit: 32_000_000 });
async function setLines(cache?: typeof fontCache, fresh = false) {
  for (const [family, , text] of faces) {
    const ref = { id: family, family, source: 'builtin' as const };
    const own = await resources.font(ref, { weight: 400, style: 'normal' });
    // As from a host that fetches the bytes each time and gives no hash.
    const file = fresh ? { id: own.id, data: own.data.slice() } : own;
    const font = cache ? await cache.font(file) : loadFont(file);
    shapeLine(text, { fonts: [font], size: 10, x: 0, y: 0 });
  }
}
const perDocument = async (cache?: typeof fontCache, fresh = false) => {
  const documents = 200;
  await setLines(cache, fresh);
  const start = performance.now();
  for (let i = 0; i < documents; i++) await setLines(cache, fresh);
  return ((performance.now() - start) / documents).toFixed(2);
};
console.log('three fonts, one line each | ms per document');
console.log(`no cache | ${await perDocument()}`);
console.log(`cached, hash given | ${await perDocument(fontCache)}`);
console.log(`cached, new bytes without hash | ${await perDocument(fontCache, true)}`);

// Distinct files through a small cache, with hashes given and nothing forcing a collection:
// memory must not grow with the number of fonts seen.
const base = await Bun.file(`${assets}/NotoSans-Regular.ttf`).bytes();
const small = createFontCache({ limit: 4 * base.length });
const resident: number[] = [];
for (let i = 1; i <= 1200; i++) {
  // Four more bytes after the last table make each file another one.
  const data = new Uint8Array(base.length + 4);
  data.set(base);
  new DataView(data.buffer).setUint32(base.length, i);
  const sha256 = i.toString(16).padStart(64, '0');
  const font = await small.font({ id: `copy-${i}`, data, sha256 });
  shapeLine('abc', { fonts: [font], size: 10, x: 0, y: 0 });
  if (i % 200 === 0) resident.push(memory());
}
console.log(`resident MB after each 200 fonts through the cache: ${resident.join(', ')}`);
// Aligned tabs (1.2): a contents list, and one long field that a decimal stop moves.
const tabbed = (text: string, kind: 'left' | 'right' | 'decimal') => () =>
  createParagraph(text, {
    fonts,
    size: 10,
    tabs: { stops: [{ position: 400, kind, leader: 'dot' }], origin: 0 },
  }).spans(500).length;
console.log('2,000 lines or words after a tab | ms');
for (const kind of ['left', 'right', 'decimal'] as const) {
  const entries = time(tabbed('Chapter\t12.5\n'.repeat(2000), kind)).ms.toFixed(0);
  const long = time(tabbed(`Total\t1.5 ${'word '.repeat(2000)}`, kind)).ms.toFixed(0);
  const mixed = time(tabbed(`Total\t1.5 اثنان ${'word '.repeat(2000)}`, kind)).ms.toFixed(0);
  console.log(`${kind} | lines ${entries} | one field ${long} | with Arabic ${mixed}`);
}
console.log('bench: no speed budget checked');
