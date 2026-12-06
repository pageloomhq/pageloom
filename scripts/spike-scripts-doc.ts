// Item 0.7 spike: the mixed-script page, built the same way in Bun and in a browser.

import type { Color, DisplayCommand, DisplayList } from '../packages/display-list/src/index';
import { type Direction, loadFont, shapeLine } from '../packages/engine/src/internal';
import { createPdfWriter } from '../packages/pdf/src/index';

/** The fallback chain, most preferred first. */
export const FONT_FILES = [
  'NotoSans-Regular.ttf',
  'NotoSansDevanagari-Regular.ttf',
  'NotoSansArabic-Regular.ttf',
];

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 72;

const LINES: { text: string; size: number; y: number; direction?: Direction }[] = [
  { text: 'Pageloom shaping spike', size: 20, y: 100 },
  { text: 'Hello world, नमस्ते दुनिया, مرحبا بالعالم, 2026.', size: 14, y: 140 },
  { text: 'हिन्दी: किताब, क्षत्रिय, श्रीमान, विद्यार्थी, ज्ञान।', size: 14, y: 180 },
  { text: 'कुल राशि ₹1,250 (कर सहित) है।', size: 14, y: 205 },
  { text: 'العربية: السلام عليكم، كيف حالك؟', size: 14, y: 245, direction: 'rtl' },
  { text: 'المبلغ الإجمالي ١٢٥٠ ريال (شامل الضريبة).', size: 14, y: 270, direction: 'rtl' },
  { text: 'رقم الفاتورة INV-2026-001 بتاريخ 1/12/2026.', size: 14, y: 295, direction: 'rtl' },
  { text: 'مُحَمَّدٌ — لا إلى الأبد', size: 14, y: 320, direction: 'rtl' },
];

export interface SpikeResources {
  /** Contents of `FONT_FILES`, in the same order. */
  fonts: Uint8Array[];
  /** The content of `harfbuzzjs/dist/harfbuzz-subset.wasm`. */
  subsetter: Uint8Array;
}

export const loadFonts = (fonts: Uint8Array[]) =>
  FONT_FILES.map((id, i) => loadFont({ id, data: fonts[i] ?? new Uint8Array() }));

/** A filled rectangle. */
export const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  color: Color,
): DisplayCommand => ({
  op: 'path',
  path: {
    segments: [
      ['M', x, y],
      ['L', x + width, y],
      ['L', x + width, y + height],
      ['L', x, y + height],
      ['Z'],
    ],
  },
  fill: { kind: 'solid', color },
});

export const a4 = (commands: DisplayCommand[]): DisplayList => ({
  pageSize: PAGE,
  commands,
  resources: {
    fonts: [...new Set(commands.flatMap((c) => (c.op === 'text' ? [c.run.fontId] : [])))],
    images: [],
  },
});

export function scriptsPage(fonts: Uint8Array[]): DisplayList {
  const chain = loadFonts(fonts);

  const commands: DisplayCommand[] = [];
  for (const { text, size, y, direction = 'ltr' } of LINES) {
    const color = { kind: 'solid' as const, color: [0.1, 0.1, 0.1] as Color };
    const options = { fonts: chain, size, y, direction, color };
    let line = shapeLine(text, { ...options, x: MARGIN });
    // Right-to-left lines end at the right margin.
    if (direction === 'rtl') {
      line = shapeLine(text, { ...options, x: PAGE.width - MARGIN - line.width });
    }
    for (const run of line.runs) commands.push({ op: 'text', run });
  }

  return a4(commands);
}

export const buildScriptsPdf = (resources: SpikeResources): Promise<Uint8Array> =>
  writePdf(scriptsPage(resources.fonts), resources);

/** A one-page PDF in memory, with `FONT_FILES` as its font IDs. */
export async function writePdf(
  page: DisplayList,
  { fonts, subsetter }: SpikeResources,
): Promise<Uint8Array> {
  const data = FONT_FILES.map((id, i) => ({ id, data: fonts[i] ?? new Uint8Array() }));
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter(
    (chunk) => {
      chunks.push(chunk.slice());
    },
    { fonts: data, subsetter },
  );
  await writer.addPage(page);
  await writer.finish();

  const file = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    file.set(chunk, offset);
    offset += chunk.length;
  }
  return file;
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data.slice());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
