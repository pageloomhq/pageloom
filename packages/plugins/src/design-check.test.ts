// The design check against real blocks (docs/specs/design-check.md; adr/0161): each rule just above and
// just below its threshold, on solid, gradient and picture backgrounds, in left-to-right and Arabic text.
import { describe, expect, test } from 'bun:test';
import { type Block, build, type JsonValue } from '@pageloom/core';
import {
  createMemoryResources,
  type DesignCheckOptions,
  type DesignIssue,
  layoutDocument,
} from '@pageloom/engine';
import { builtinPlugins } from './registry';

const assets = `${import.meta.dir}/../../../assets/fonts`;
const FILES = [
  ['latin', 'Noto Sans', 'NotoSans-Regular.ttf', 'Latn', 400],
  ['latin-bold', 'Noto Sans', 'NotoSans-Bold.ttf', 'Latn', 700],
  ['arabic', 'Noto Sans Arabic', 'NotoSansArabic-Regular.ttf', 'Arab', 400],
  ['devanagari', 'Noto Sans Devanagari', 'NotoSansDevanagari-Regular.ttf', 'Deva', 400],
  ['hebrew', 'Noto Sans Hebrew', 'NotoSansHebrew-Regular.ttf', 'Hebr', 400],
] as const;

/** A PNG of one grey level. */
async function png(width: number, height: number, grey = 0): Promise<Uint8Array> {
  const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (name: string, body: ArrayLike<number>) => [
    ...word(body.length),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...Array.from(body),
    ...word(0),
  ];
  const rows = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++) rows.fill(grey, y * (width + 1) + 1, (y + 1) * (width + 1));
  const packed = new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(width), ...word(height), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', new Uint8Array(await new Response(packed).arrayBuffer())),
    ...chunk('IEND', []),
  ]);
}

const resources = await createMemoryResources(
  await Promise.all(
    FILES.map(async ([id, family, file, script, weight]) => ({
      id,
      family,
      weight,
      style: 'normal' as const,
      scripts: [script],
      data: await Bun.file(`${assets}/${file}`).bytes(),
    })),
  ),
  [
    { id: 'photo', data: await png(160, 80, 20) },
    { id: 'dark', data: await png(100, 100, 20) },
  ],
);

const FONTS = [
  { id: 'body', family: 'Noto Sans', source: 'builtin' as const },
  { id: 'arabic', family: 'Noto Sans Arabic', source: 'builtin' as const },
  { id: 'deva', family: 'Noto Sans Devanagari', source: 'builtin' as const },
  { id: 'hebrew', family: 'Noto Sans Hebrew', source: 'builtin' as const },
];

/** A page 300 by 300 pt with the margins given, the design check on. */
async function check(
  body: Block[],
  {
    data = {},
    margin = 20,
    options = {},
  }: { data?: JsonValue; margin?: number; options?: DesignCheckOptions } = {},
): Promise<DesignIssue[]> {
  const page = {
    size: { width: 300, height: 300 },
    margins: { top: margin, right: margin, bottom: margin, left: margin },
  };
  const template = build.template([build.section(body, { page })], { fonts: FONTS });
  const done = await layoutDocument(template, data, {
    plugins: builtinPlugins,
    resources,
    designCheck: options,
  });
  return done.report.design ?? [];
}

const rules = (issues: DesignIssue[], rule: DesignIssue['rule']) =>
  issues.filter((issue) => issue.rule === rule);

const says = (text: string, marks: Record<string, unknown> = {}, id = 'p') =>
  build.paragraph([build.text(text, marks as never)], { id });

const stack = (children: Block[], background: unknown, id = 's') =>
  ({
    id,
    t: 'stack',
    children,
    background,
    padding: { top: 8, right: 8, bottom: 8, left: 8 },
  }) as never as Block;

const canvas = (items: { block: Block; frame: { x: number; y: number; w: number; h: number } }[]) =>
  ({ id: 'c', t: 'canvas', height: 'page', children: items }) as never as Block;

const image = (assetId: string, extra: object = {}, id = 'i') =>
  ({
    id,
    t: 'image',
    source: { kind: 'asset', assetId },
    alt: 'A photo',
    ...extra,
  }) as never as Block;

describe('contrast', () => {
  test('body text needs 4.5:1: #767676 on white passes and #777777 does not', async () => {
    expect(rules(await check([says('Grey text', { color: '#767676' })]), 'contrast')).toEqual([]);
    const [found] = rules(await check([says('Grey text', { color: '#777777' })]), 'contrast');
    expect(found).toMatchObject({
      code: 'design.contrast',
      severity: 'warning',
      blockId: 'p',
      page: 0,
      measured: 4.5,
      threshold: 4.5,
    });
    expect(found?.fix).toMatch(/^Darken the text to #[0-9A-F]{6}, or set it at 18 pt/);
    expect(found?.rect?.width).toBeGreaterThan(0);
  });

  test('below 2:1 it is an error', async () => {
    const [found] = rules(await check([says('Pale', { color: '#BBBBBB' })]), 'contrast');
    expect(found?.severity).toBe('error');
    const [near] = rules(await check([says('Pale', { color: '#959595' })]), 'contrast');
    expect(near?.severity).toBe('warning');
  });

  test('the fix it gives has enough contrast', async () => {
    const [found] = rules(await check([says('Grey text', { color: '#999999' })]), 'contrast');
    const colour = found?.fix.match(/#([0-9A-F]{6})/)?.[1] as string;
    const fixed = await check([says('Grey text', { color: `#${colour}` })]);
    expect(rules(fixed, 'contrast')).toEqual([]);
  });

  test('large text needs 3:1: 18 pt, or 14 pt bold', async () => {
    const grey = { color: '#949494' };
    expect(rules(await check([says('Big', { ...grey, size: 18 })]), 'contrast')).toEqual([]);
    expect(rules(await check([says('Big', { ...grey, size: 17.5 })]), 'contrast')).toHaveLength(1);
    expect(
      rules(await check([says('Big', { ...grey, size: 18, color: '#969696' })]), 'contrast'),
    ).toHaveLength(1);
    expect(
      rules(await check([says('Bold', { ...grey, size: 14, bold: true })]), 'contrast'),
    ).toEqual([]);
    expect(rules(await check([says('Bold', { ...grey, size: 14 })]), 'contrast')).toHaveLength(1);
  });

  test('reads a solid background, lighter text on a dark one', async () => {
    const dark = { kind: 'solid', color: '#333333' };
    expect(
      rules(await check([stack([says('Light', { color: '#FFFFFF' })], dark)]), 'contrast'),
    ).toEqual([]);
    const [found] = rules(
      await check([stack([says('Dim', { color: '#777777' })], dark)]),
      'contrast',
    );
    expect(found?.blockId).toBe('p');
    expect(found?.fix).toMatch(/^Lighten the text to #/);
  });

  test('samples a gradient background where the text stands', async () => {
    const fade = {
      kind: 'linear',
      angle: 90,
      stops: [
        { at: 0, color: '#FFFFFF' },
        { at: 1, color: '#000000' },
      ],
    };
    const text = says('Black text over a fade to black', { color: '#000000' });
    expect(rules(await check([stack([text], fade)]), 'contrast')).toHaveLength(1);
    const pale = {
      ...fade,
      stops: [
        { at: 0, color: '#FFFFFF' },
        { at: 1, color: '#EEEEEE' },
      ],
    };
    expect(rules(await check([stack([text], pale)]), 'contrast')).toEqual([]);
  });

  test('samples a picture behind the text when its pixels are given', async () => {
    const dark = {
      data: new Uint8Array(100 * 100 * 4).fill(20).map((v, i) => (i % 4 === 3 ? 255 : v)),
    };
    const pixels = (id: string) =>
      id === 'dark' ? { width: 100, height: 100, ...dark } : undefined;
    const over = (color: string) =>
      canvas([
        { block: image('dark'), frame: { x: 0, y: 0, w: 200, h: 200 } },
        { block: says('On the picture', { color }, 't'), frame: { x: 10, y: 10, w: 180, h: 40 } },
      ]);
    expect(rules(await check([over('#FFFFFF')], { options: { pixels } }), 'contrast')).toEqual([]);
    const [found] = rules(await check([over('#000000')], { options: { pixels } }), 'contrast');
    expect(found).toMatchObject({ blockId: 't', severity: 'error' });
    // Without the pixels, text on a picture is not judged.
    expect(rules(await check([over('#000000')]), 'contrast')).toEqual([]);
  });

  test('checks right-to-left text', async () => {
    const arabic = { font: 'arabic', color: '#888888' };
    const [found] = rules(await check([says('مرحبا بالعالم', arabic)]), 'contrast');
    expect(found?.blockId).toBe('p');
    expect(rules(await check([says('مرحبا بالعالم', { font: 'arabic' })]), 'contrast')).toEqual([]);
    const hebrew = { font: 'hebrew', color: '#888888' };
    expect(rules(await check([says('שלום עולם', hebrew)]), 'contrast')).toHaveLength(1);
  });
});

describe('text size', () => {
  test('6 pt in a document, 9 pt on screen', async () => {
    expect(rules(await check([says('Small', { size: 6 })]), 'text_size')).toEqual([]);
    const [found] = rules(await check([says('Small', { size: 5.9 })]), 'text_size');
    expect(found).toMatchObject({ severity: 'warning', measured: 5.9, threshold: 6 });
    const screen = { options: { medium: 'screen' as const } };
    expect(rules(await check([says('Small', { size: 8.9 })], screen), 'text_size')).toHaveLength(1);
    expect(rules(await check([says('Small', { size: 9 })], screen), 'text_size')).toEqual([]);
  });
});

describe('picture resolution', () => {
  // 160 pixels wide: 72 pt is 160 per inch, 80 pt is 144.
  const placed = (w: number) => [
    canvas([{ block: image('photo'), frame: { x: 0, y: 0, w, h: w / 2 } }]),
  ];

  test('under 150 per inch is a warning, under 96 a strong one', async () => {
    expect(rules(await check(placed(76)), 'image_dpi')).toEqual([]);
    const [found] = rules(await check(placed(80)), 'image_dpi');
    expect(found).toMatchObject({ blockId: 'i', measured: 144, threshold: 150 });
    expect(found?.strong).toBeUndefined();
    const [strong] = rules(await check(placed(130)), 'image_dpi');
    expect(strong).toMatchObject({ measured: 89, strong: true });
  });

  test('print asks for 300 per inch', async () => {
    const print = { options: { medium: 'print' as const } };
    const [found] = rules(await check(placed(40), print), 'image_dpi');
    expect(found).toMatchObject({ threshold: 300, measured: 288 });
    expect(rules(await check(placed(38), print), 'image_dpi')).toEqual([]);
  });
});

describe('page edges', () => {
  const at = (x: number, y = 100) => [
    canvas([{ block: says('Edge'), frame: { x, y, w: 100, h: 30 } }]),
  ];

  test('text inside 3 mm of the edge is a warning, further in is not', async () => {
    expect(rules(await check(at(20), { margin: 0 }), 'edge')).toEqual([]);
    const [found] = rules(await check(at(2), { margin: 0 }), 'edge');
    expect(found).toMatchObject({ blockId: 'p', severity: 'warning', threshold: 3 });
    expect(found?.measured).toBeLessThan(3);
  });

  test('text past the edge is an error', async () => {
    const [found] = rules(await check(at(285), { margin: 0 }), 'off_page');
    expect(found).toMatchObject({ blockId: 'p', severity: 'error', code: 'design.off_page' });
    expect(rules(await check(at(285), { margin: 0 }), 'edge')).toEqual([]);
  });
});

describe('overlap', () => {
  test('two text items whose text overlaps', async () => {
    const items = (y: number) => [
      canvas([
        { block: says('First box of text', {}, 'a'), frame: { x: 0, y: 0, w: 150, h: 30 } },
        { block: says('Second box of text', {}, 'b'), frame: { x: 20, y, w: 150, h: 30 } },
      ]),
    ];
    const [found] = rules(await check(items(5)), 'overlap');
    expect(found).toMatchObject({ blockId: 'b', severity: 'warning' });
    expect(found?.message).toContain('"a"');
    expect(rules(await check(items(40)), 'overlap')).toEqual([]);
  });
});

describe('fonts', () => {
  const families = (fonts: string[]) => fonts.map((font, i) => says('Hello', { font }, `p${i}`));

  test('more than 3 families is a warning', async () => {
    expect(rules(await check(families(['body', 'arabic', 'deva'])), 'fonts')).toEqual([]);
    const [found] = rules(await check(families(['body', 'arabic', 'deva', 'hebrew'])), 'fonts');
    expect(found).toMatchObject({ measured: 4, threshold: 3 });
    expect(found?.blockId).toBeUndefined();
    expect(found?.message).toContain('Noto Sans Hebrew');
  });

  test('more than 6 styles is a warning', async () => {
    const styled = [
      says('a', {}, 'a'),
      says('b', { bold: true }, 'b'),
      says('c', { italic: true }, 'c'),
      says('d', { bold: true, italic: true }, 'd'),
      says('e', { font: 'arabic' }, 'e'),
      says('f', { font: 'arabic', bold: true }, 'f'),
    ];
    expect(rules(await check(styled), 'fonts')).toEqual([]);
    const seven = [...styled, says('g', { font: 'arabic', italic: true }, 'g')];
    expect(rules(await check(seven), 'fonts')).toMatchObject([{ measured: 7, threshold: 6 }]);
  });
});

describe('alternative text', () => {
  test('a picture without it, unless marked decorative', async () => {
    const shown = (extra: object) => [image('photo', extra)];
    const { alt: _, ...bare } = image('photo') as never as Record<string, unknown>;
    expect(rules(await check([bare as never as Block]), 'alt_text')).toMatchObject([
      { blockId: 'i', page: 0 },
    ]);
    expect(rules(await check(shown({ alt: '  ' })), 'alt_text')).toHaveLength(1);
    expect(rules(await check(shown({ alt: '' })), 'alt_text')).toEqual([]);
    expect(rules(await check(shown({})), 'alt_text')).toEqual([]);
  });
});

describe('placeholders', () => {
  test('a field with no sample data', async () => {
    const body = [
      build.paragraph([build.text('Dear '), build.field('customer.name')], { id: 'p' }),
    ];
    const [found] = rules(await check(body, { data: { customer: { name: '' } } }), 'placeholder');
    expect(found).toMatchObject({ blockId: 'p', page: 0 });
    expect(found?.message).toContain('"customer.name"');
    const empty = await check(body, { data: { customer: { name: null } } });
    expect(rules(empty, 'placeholder')).toHaveLength(1);
    expect(
      rules(await check(body, { data: { customer: { name: 'Ada' } } }), 'placeholder'),
    ).toEqual([]);
  });

  test('an empty text box', async () => {
    const box = (text: string) => [
      canvas([{ block: says(text, {}, 't'), frame: { x: 0, y: 0, w: 100, h: 30 } }]),
    ];
    expect(rules(await check(box('')), 'placeholder')).toMatchObject([{ blockId: 't' }]);
    expect(rules(await check(box('Text')), 'placeholder')).toEqual([]);
  });
});

describe('settings', () => {
  test('rules can be turned off and thresholds tuned', async () => {
    const body = [says('Grey text', { color: '#777777', size: 5 })];
    expect(rules(await check(body), 'text_size')).toHaveLength(1);
    const off = await check(body, { options: { off: ['contrast', 'text_size'] } });
    expect(off.filter((issue) => issue.rule === 'contrast' || issue.rule === 'text_size')).toEqual(
      [],
    );
    const tuned = await check(body, { options: { contrast: { normal: 4 }, textSize: { min: 4 } } });
    expect(rules(tuned, 'contrast')).toEqual([]);
    expect(rules(tuned, 'text_size')).toEqual([]);
  });

  test('the report has no design results unless they are asked for, and they are the same each time', async () => {
    const template = build.template([build.section([says('Grey', { color: '#999999' })])], {
      fonts: FONTS,
    });
    const plain = await layoutDocument(template, {}, { plugins: builtinPlugins, resources });
    expect(plain.report.design).toBeUndefined();
    const once = await check([says('Grey', { color: '#999999' })]);
    const again = await check([says('Grey', { color: '#999999' })]);
    expect(once).toEqual(again);
  });
});
