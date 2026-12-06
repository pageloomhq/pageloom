// Item 0.8 spike: stacks and rows of real text, built the same way in Bun and in a browser.

import type { Color, DisplayCommand, DisplayList } from '../packages/display-list/src/index';
import {
  type Box,
  type Direction,
  initLayout,
  type LayoutNode,
  layoutTree,
} from '../packages/engine/src/internal';
import { a4, loadFonts, rect, type SpikeResources, writePdf } from './spike-scripts-doc';

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 56;

const text = (
  id: string,
  value: string,
  size = 11,
  rest: { width?: number; grow?: number; direction?: Direction } = {},
): LayoutNode => ({ id, type: 'text', text: value, size, ...rest });

const card = (id: string, children: LayoutNode[], width?: number): LayoutNode => ({
  id,
  type: 'stack',
  padding: 8,
  gap: 6,
  ...(width === undefined ? { grow: 1 } : { width }),
  children,
});

const TREE: LayoutNode = {
  id: 'page',
  type: 'stack',
  gap: 14,
  children: [
    text('title', 'Pageloom layout spike', 20),
    text(
      'intro',
      'This paragraph is measured by the text engine and placed by Taffy. It wraps to the width ' +
        'of the page, and everything below it moves down by as many lines as it needs.',
    ),
    {
      id: 'columns',
      type: 'row',
      gap: 12,
      children: [
        card('fixed', [text('label', 'Fixed 120 pt'), text('hindi', 'कुल राशि कर सहित है।')], 120),
        card('english', [
          text('english-title', 'Shares the free width'),
          text(
            'english-body',
            'Columns in a row stretch to the height of the tallest one, which here is decided ' +
              'by whichever text needs the most lines.',
          ),
        ]),
        card('arabic', [
          text(
            'arabic-body',
            'السلام عليكم، كيف حالك؟ هذه فقرة عربية طويلة تلتف على عدة أسطر داخل عمودها.',
            11,
            { direction: 'rtl' },
          ),
        ]),
      ],
    },
    {
      id: 'totals',
      type: 'row',
      gap: 12,
      children: [
        text('totals-label', 'Total, including tax', 11, { grow: 1 }),
        text('totals-value', '₹1,250.00'),
      ],
    },
    text(
      'mixed',
      'Mixed scripts wrap too: नमस्ते दुनिया, यह एक लंबा वाक्य है। Then English again, with ' +
        'numbers such as 2026 and 1,250, and a last few words to force a second line.',
    ),
  ],
};

// Boxes are shaded by depth, so the layout can be checked by eye.
const SHADES: Color[] = [
  [0.96, 0.96, 0.96],
  [0.88, 0.92, 0.98],
  [0.8, 0.86, 0.96],
  [0.98, 0.94, 0.84],
];

function shade(box: Box, depth: number): DisplayCommand[] {
  const color = SHADES[Math.min(depth, SHADES.length - 1)] as Color;
  return [
    rect(box.x, box.y, box.width, box.height, color),
    ...box.children.flatMap((child) => shade(child, depth + 1)),
  ];
}

export interface LayoutSpikeResources extends SpikeResources {
  /** The content of `taffy_wasm_bg.wasm` from taffy-layout. */
  taffy: Uint8Array;
}

export function layoutPage(resources: LayoutSpikeResources): DisplayList {
  initLayout(resources.taffy);
  const { root, text: runs } = layoutTree(TREE, {
    fonts: loadFonts(resources.fonts),
    x: MARGIN,
    y: MARGIN,
    width: PAGE.width - 2 * MARGIN,
  });
  const color = { kind: 'solid' as const, color: [0.1, 0.1, 0.1] as Color };
  return a4([
    ...shade(root, 0),
    ...runs.map((run): DisplayCommand => ({ op: 'text', run: { ...run, color } })),
  ]);
}

export const buildLayoutPdf = (resources: LayoutSpikeResources): Promise<Uint8Array> =>
  writePdf(layoutPage(resources), resources);
