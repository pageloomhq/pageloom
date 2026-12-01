// Speed measurements. No budget is enforced yet: cases against it arrive in build item 1.13.
// Budget from docs/design/engine.md: a typical one-page invoice well under 100 ms in a warm
// worker.
//
// Layout (0.8, adr/0010-taffy-layout.md): a stack of rows, each row four texts of equal share.

import { type LayoutNode, layoutTree } from '../src/layout/layout';
import { computeFlex, type FlexNode, initLayout } from '../src/layout/taffy';
import type { Paragraph } from '../src/text/paragraph';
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
  metrics: () => ({ lineHeight: 15, baseline: 11 }),
  lines: () => ['x'],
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
const small = knownTree(8);
const readings: number[] = [];
for (let i = 1; i <= 6000; i++) {
  computeFlex(small, options.width);
  if (i % 1000 === 0) readings.push(memory());
}
console.log(`resident MB after each 1,000 layouts of 41 nodes: ${readings.join(', ')}`);
console.log('bench: no speed budget checked');
