// Where the margins of a laid-out page are, for guides and rulers (docs/design/pagination.md: first-page
// margins on a section's first page, left and right swapped on even pages when mirrored).
import type { Box, TemplateDocument } from '@pageloom/core';
import type { PageBox, PageInfo } from '../engine/protocol';

/** CSS pixels per point at 100 %. */
export const CSS_PX_PER_PT = 4 / 3;

export function pageMargins(template: TemplateDocument, pages: PageInfo[], index: number): Box {
  const page = pages[index] as PageInfo;
  const setup = template.sections[page.section]?.page;
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!setup) return none;
  const first = index === 0 || pages[index - 1]?.section !== page.section;
  let margins: Box = { ...setup.margins, ...(first ? setup.firstPageMargins : undefined) };
  // Page numbers count from 1, so an odd index is an even page.
  if (setup.mirrored && index % 2 === 1) {
    margins = { ...margins, left: margins.right, right: margins.left };
  }
  return margins;
}

/**
 * The block under a point of a page, in points. Design mode picks the item standing on a canvas; document
 * mode the innermost block. Boxes come outermost first.
 */
export function hitBlock(
  boxes: PageBox[],
  x: number,
  y: number,
  blocks: ReadonlySet<string> | ReadonlyMap<string, unknown>,
  prefer?: ReadonlySet<string>,
): string | null {
  let found: string | null = null;
  let preferred: string | null = null;
  for (const box of boxes) {
    const inside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
    if (!inside || !blocks.has(box.id)) continue;
    // Boxes come in paint order: of overlapping canvas items, the one on top wins.
    if (prefer?.has(box.id)) preferred = box.id;
    found = box.id;
  }
  return preferred ?? found;
}
