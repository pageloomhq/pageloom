// Item 1.2 D3: where text layout spends its time, and how much of the shaping repeats earlier
// shaping, which is the most a shaping cache could save. No budget is enforced (item 1.13).
//   bun run bench:text [--save]
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { JsonValue } from '../packages/core/src/index';
import type { ResolvedStyle } from '../packages/engine/src/contracts';
import { createFontCache, layoutDocument, type PdfOptions } from '../packages/engine/src/index';
import { createTextService } from '../packages/engine/src/text/service';
import { createPdfWriter } from '../packages/pdf/src/index';
import { readSlice } from './identity-check';
import { sliceOptions } from './slice-doc';
import { readResources } from './spike-scripts';
import { loadFonts } from './spike-scripts-doc';

// The times for HarfBuzz leave out what `shapeGlyphs` does with its glyphs, which a cache would also
// save: counted once by hand (2026-12-02), all of it took about 1.4 times as long.

// ---- Watching HarfBuzz from outside: from a buffer's reset to the reading of its glyphs. ----

const engine = join(import.meta.dir, '../packages/engine/src');
const harfbuzz = await import(Bun.resolveSync('harfbuzzjs', engine));
const proto = harfbuzz.Buffer.prototype;

const shaping = { ms: 0, calls: 0, again: 0, ever: 0 };
const inDocument = new Set<string>();
const inProcess = new Set<string>();
let started = 0;
let key: unknown[] = [];

const wrap = (name: string, around: (call: () => unknown, args: unknown[]) => unknown) => {
  const own = proto[name];
  proto[name] = function (this: unknown, ...args: unknown[]) {
    return around(() => own.apply(this, args), args);
  };
};
wrap('reset', (call) => {
  started = performance.now();
  key = [];
  return call();
});
// What decides the glyphs, but for the font and features, which these scenarios do not vary
// within one script.
for (const name of ['addText', 'setDirection', 'setScript', 'setLanguage']) {
  wrap(name, (call, args) => {
    key.push(...args.map(String));
    return call();
  });
}
wrap('getGlyphInfosAndPositions', (call) => {
  const glyphs = call();
  const ms = performance.now() - started;
  const id = key.join('\u0000');
  shaping.ms += ms;
  shaping.calls++;
  if (inDocument.has(id)) shaping.again += ms;
  if (inProcess.has(id)) shaping.ever += ms;
  inDocument.add(id);
  inProcess.add(id);
  return glyphs;
});

// ---- Content. Seeded, so every run measures the same documents; each iteration differs. ----

const random = (seed: number) => {
  let state = (seed % 2147483646) + 1;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
};

const ENGLISH = (
  'the invoice shows every amount due for services rendered during this period including ' +
  'transportation installation documentation responsibilities internationalisation and ' +
  'extraordinarily complicated administrative arrangements which remain payable on receipt'
).split(' ');
const ARABIC = 'يولد جميع الناس أحرارا متساوين في الكرامة والحقوق وقد وهبوا عقلا وضميرا'.split(' ');
const HINDI = 'सभी मनुष्य स्वतंत्र पैदा होते हैं और अधिकारों में बराबर हैं'.split(' ');
const PRODUCTS = [
  'Steel rods, 12 mm',
  'Wood screws, box of 200',
  'Copper pipe, 3 m',
  'Cement, 50 kg bag',
  'Wall paint, 20 litres',
  'सीमेंट की बोरी, 50 किलो',
  'पेंट का डिब्बा',
  'أنابيب نحاسية',
  'مسامير فولاذية',
  'Safety gloves, pair',
];

const words = (pool: string[], count: number, pick: (below: number) => number) =>
  Array.from({ length: count }, () => pool[pick(pool.length)]).join(' ');

const paragraphs = (
  texts: string[],
  style: Record<string, unknown> = {},
  paragraph: Record<string, unknown> = {},
) => ({
  formatVersion: 2,
  styles: { body: { size: 11, lineHeight: 1.4, ...style } },
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 'main',
      page: { size: 'A4', margins: { top: 56, right: 56, bottom: 56, left: 56 } },
      body: texts.map((text, i) => ({
        id: `p${i}`,
        t: 'paragraph',
        style: 'body',
        paragraph,
        runs: [{ r: 'text', text, marks: { lang: 'en-US' } }],
      })),
    },
  ],
});

const slice = await readSlice();
const rows = (count: number, seed: number) => {
  const pick = random(seed);
  return Array.from({ length: count }, (_, i) => ({
    item: `${PRODUCTS[pick(PRODUCTS.length)]}`,
    quantity: 1 + pick(20),
    amount: `${100 + pick(9000)}.${10 + pick(90)}`,
    line: i,
  }));
};

type Input = { template: unknown; data: JsonValue };

const prose =
  (style?: Record<string, unknown>, paragraph?: Record<string, unknown>) =>
  (seed: number): Input => {
    const pick = random(seed);
    const texts = Array.from({ length: 12 }, () => words(ENGLISH, 45, pick));
    return { template: paragraphs(texts, style, paragraph), data: {} };
  };

const justifiedSlice = structuredClone(slice.template) as {
  styles: Record<string, Record<string, unknown>>;
};
Object.assign(justifiedSlice.styles.body ?? {}, { align: 'justify' });

const DOCUMENTS: [name: string, iterations: number, input: (seed: number) => Input][] = [
  ['page', 30, (seed) => ({ template: slice.template, data: { lines: rows(15, seed) } })],
  [
    'page, justified',
    30,
    (seed) => ({ template: justifiedSlice, data: { lines: rows(15, seed) } }),
  ],
  [
    'table, 500 rows',
    7,
    (seed) => ({ template: slice.template, data: { lines: rows(500, seed) } }),
  ],
  ['prose', 20, prose()],
  ['prose, justified', 20, prose({}, { align: 'justify' })],
  ['prose, justified and hyphenated', 20, prose({}, { align: 'justify', hyphenate: true })],
  [
    'Arabic, Hindi, English',
    20,
    (seed) => {
      const pick = random(seed);
      const texts = Array.from({ length: 12 }, () =>
        [words(ARABIC, 20, pick), words(HINDI, 10, pick), words(ENGLISH, 10, pick)].join(' '),
      );
      return { template: paragraphs(texts, { direction: 'auto' }), data: {} };
    },
  ],
  [
    'one paragraph, 5,000 words',
    7,
    // Split over pages is item 2.2, so the lines are set very small to fit on one.
    (seed) => ({
      template: paragraphs([words(ENGLISH, 5000, random(seed))], { size: 3, lineHeight: 1 }),
      data: {},
    }),
  ],
];

// ---- Measuring. ----

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

interface Sample {
  total: number;
  layout: number;
  shape: number;
  again: number;
  ever: number;
  calls: number;
}

async function sample(task: () => Promise<number> | number): Promise<Sample> {
  inDocument.clear();
  Object.assign(shaping, { ms: 0, calls: 0, again: 0, ever: 0 });
  const start = performance.now();
  const layoutEnd = await task();
  const total = performance.now() - start;
  const { ms, again, ever, calls } = shaping;
  return { total, layout: layoutEnd - start, shape: ms, again, ever, calls };
}

function row(name: string, first: number, samples: Sample[]) {
  const of = (value: (s: Sample) => number) => median(samples.map(value));
  return {
    scenario: name,
    firstMs: +first.toFixed(1),
    totalMs: +of((s) => s.total).toFixed(2),
    layoutMs: +of((s) => s.layout).toFixed(2),
    harfbuzzMs: +of((s) => s.shape).toFixed(2),
    'harfbuzz % of layout': Math.round(of((s) => (100 * s.shape) / s.layout)),
    calls: of((s) => s.calls),
    // The most a cache kept for one document, or for the whole process, could take off.
    'repeats in document, % of total': +of((s) => (100 * s.again) / s.total).toFixed(1),
    'repeats ever, % of total': +of((s) => (100 * s.ever) / s.total).toFixed(1),
  };
}

const resources = await readResources();
const options: PdfOptions = {
  ...(await sliceOptions(resources)),
  fontCache: createFontCache({ limit: 32_000_000 }),
};

const results: ReturnType<typeof row>[] = [];

for (const [name, iterations, input] of DOCUMENTS) {
  const render = (seed: number) => {
    const { template, data } = input(seed);
    return sample(async () => {
      const document = await layoutDocument(template, data, options);
      const laidOut = performance.now();
      const writer = createPdfWriter(() => {}, {
        fonts: document.fonts,
        subsetter: options.subsetter,
      });
      for (const list of document.displayLists) await writer.addPage(list);
      await writer.finish();
      return laidOut;
    });
  };
  const first = (await render(1)).total;
  await render(2);
  const samples: Sample[] = [];
  for (let i = 0; i < iterations; i++) samples.push(await render(100 + i));
  results.push(row(name, first, samples));
}

// Shrinking (adr/0026), which no template can ask for yet.
const chain = loadFonts(resources.fonts);
const service = createTextService(() => chain);
const style: ResolvedStyle = {
  font: 'body',
  weight: 400,
  italic: false,
  size: 40,
  color: { kind: 'solid', color: [0, 0, 0] },
  lineHeight: 1.2,
  letterSpacing: 0,
  align: 'start',
  direction: 'ltr',
};
for (const [name, box] of [
  ['box of 120 words, no shrinking', { height: 150 }],
  ['box of 120 words, 40 pt shrunk to fit', { height: 150, minSize: 4 }],
] as const) {
  const set = (seed: number) => {
    const text = words(ENGLISH, 120, random(seed));
    return sample(() => {
      service.layout({ runs: [{ text, style }], style }, 450, box);
      return performance.now();
    });
  };
  const first = (await set(1)).total;
  await set(2);
  const samples: Sample[] = [];
  for (let i = 0; i < 30; i++) samples.push(await set(100 + i));
  results.push(row(name, first, samples));
}

if (shaping.calls === 0) throw new Error('HarfBuzz was not seen: the numbers mean nothing');

const environment = { bun: Bun.version, cpu: cpus()[0]?.model, cores: cpus().length };
console.log(JSON.stringify(environment));
console.table(results);
console.log('bench: no speed budget checked');
if (process.argv.includes('--save')) {
  const file = join(import.meta.dir, '../bench/text-baseline.json');
  await Bun.write(file, `${JSON.stringify({ environment, results }, null, 2)}\n`);
}
