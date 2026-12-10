// The outline of the file: the bookmarks a reader shows beside the pages (adr/0080).
import { PdfError } from './error';
import { textString } from './metadata';

export interface PdfOutlineItem {
  title: string;
  /** From 1. An item is inside the nearest one before it of a lower level. */
  level: number;
  /** The ID of the block whose anchor the item leads to, which one page of the file has. */
  destination: string;
}

/** The most items an outline may have. */
export const MOST_OUTLINE_ITEMS = 10_000;

export function checkOutline(items: readonly PdfOutlineItem[] | undefined): void {
  if (!items) return;
  if (items.length > MOST_OUTLINE_ITEMS) throw new PdfError('the outline has too many items');
  for (const { title, level, destination } of items) {
    if (!(Number.isInteger(level) && level >= 1 && level <= 6)) {
      throw new PdfError('an outline level is from 1 to 6');
    }
    if (title.trim() === '' || destination === '') {
      throw new PdfError('an outline item needs a title and a destination');
    }
  }
}

interface Node {
  item: PdfOutlineItem;
  parent: number;
  children: number[];
}

/**
 * The objects of the outline, numbered from `first`: the root, then one for each item in order.
 * `place` gives the destination array an item leads to.
 */
export function outlineObjects(
  items: readonly PdfOutlineItem[],
  first: number,
  place: (destination: string) => string,
): string[] {
  // The nearest item before one with a lower level is its parent: levels may be skipped.
  const nodes: Node[] = [];
  const roots: number[] = [];
  const open: number[] = [];
  for (const [index, item] of items.entries()) {
    while (
      open.length > 0 &&
      (items[open.at(-1) as number] as PdfOutlineItem).level >= item.level
    ) {
      open.pop();
    }
    const parent = open.at(-1) ?? -1;
    nodes.push({ item, parent, children: [] });
    if (parent < 0) roots.push(index);
    else (nodes[parent] as Node).children.push(index);
    open.push(index);
  }
  const ref = (index: number) => `${first + 1 + index} 0 R`;
  // How many items stand under one, all open.
  const below = (index: number): number =>
    (nodes[index] as Node).children.reduce((sum, child) => sum + 1 + below(child), 0);
  const siblings = (node: Node, index: number) => {
    const list = node.parent < 0 ? roots : (nodes[node.parent] as Node).children;
    const at = list.indexOf(index);
    return { before: list[at - 1], after: list[at + 1] };
  };
  const objects = [
    `/Type /Outlines /First ${ref(roots[0] as number)} /Last ${ref(roots.at(-1) as number)} /Count ${items.length}`,
  ];
  for (const [index, node] of nodes.entries()) {
    const { before, after } = siblings(node, index);
    const parts = [
      `/Title ${textString(node.item.title)}`,
      `/Parent ${node.parent < 0 ? `${first} 0 R` : ref(node.parent)}`,
      ...(before === undefined ? [] : [`/Prev ${ref(before)}`]),
      ...(after === undefined ? [] : [`/Next ${ref(after)}`]),
      ...(node.children.length > 0
        ? [
            `/First ${ref(node.children[0] as number)}`,
            `/Last ${ref(node.children.at(-1) as number)}`,
            `/Count ${below(index)}`,
          ]
        : []),
      `/Dest ${place(node.item.destination)}`,
    ];
    objects.push(parts.join(' '));
  }
  return objects;
}
