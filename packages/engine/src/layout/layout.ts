// Stacks, rows and text, laid out by Taffy and drawn with the text engine.
import type { PdfGlyph } from '@pageloom/pdf';
import type { Direction } from '../text/bidi';
import { shapeLine } from '../text/line';
import { createParagraph } from '../text/paragraph';
import type { LoadedFont } from '../text/shape';
import { LayoutError } from './error';
import { computeFlex, type FlexNode, type Positioned } from './taffy';

interface Sizing {
  id: string;
  /** Fixed width in points. */
  width?: number;
  /** Share of the free width of a row. */
  grow?: number;
}

export type LayoutNode = Sizing &
  (
    | { type: 'text'; text: string; size: number; direction?: Direction }
    | { type: 'stack' | 'row'; children: LayoutNode[]; gap?: number; padding?: number }
  );

export interface Box {
  id: string;
  /** From the top-left of the page. */
  x: number;
  y: number;
  width: number;
  height: number;
  children: Box[];
}

export interface TextItem {
  fontId: string;
  size: number;
  glyphs: PdfGlyph[];
}

export interface LayoutOptions {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  /** Top-left corner and width of the root. */
  x: number;
  y: number;
  width: number;
}

export interface LayoutResult {
  root: Box;
  /** In tree order, and from left to right on each line. */
  text: TextItem[];
  /** Times Taffy asked for the size of a text. */
  measureCalls: number;
}

function check(id: string, name: string, value: number | undefined): number {
  const result = value ?? 0;
  if (!(Number.isFinite(result) && result >= 0)) {
    throw new LayoutError(`${id}: ${name} must be zero or more`);
  }
  return result;
}

function toFlex(node: LayoutNode, fonts: readonly LoadedFont[]): FlexNode {
  const sized = (name: 'width' | 'grow') =>
    node[name] === undefined ? undefined : check(node.id, name, node[name]);
  const common = { width: sized('width'), grow: sized('grow') };
  if (node.type === 'text') {
    if (!(node.size > 0)) throw new LayoutError(`${node.id}: size must be above zero`);
    const paragraph = createParagraph(node.text, {
      fonts,
      size: node.size,
      direction: node.direction ?? 'ltr',
    });
    return { ...common, direction: 'column', gap: 0, padding: 0, children: [], paragraph };
  }
  return {
    ...common,
    direction: node.type === 'row' ? 'row' : 'column',
    gap: check(node.id, 'gap', node.gap),
    padding: check(node.id, 'padding', node.padding),
    children: node.children.map((child) => toFlex(child, fonts)),
  };
}

export function layoutTree(tree: LayoutNode, { fonts, x, y, width }: LayoutOptions): LayoutResult {
  check(tree.id, 'width', width);
  const flex = toFlex(tree, fonts);
  const computed = computeFlex(flex, width);
  const text: TextItem[] = [];

  const place = (
    node: LayoutNode,
    source: FlexNode,
    at: Positioned,
    left: number,
    top: number,
  ): Box => {
    const box = { id: node.id, x: left + at.x, y: top + at.y, width: at.width, height: at.height };
    if (node.type === 'text') {
      const { paragraph } = source;
      if (!paragraph) throw new LayoutError(`${node.id}: text was not measured`);
      const direction = node.direction ?? 'ltr';
      for (const [index, line] of paragraph.lines(box.width).entries()) {
        const baseline = box.y + index * paragraph.lineHeight + paragraph.baseline;
        const options = { fonts, size: node.size, direction, y: baseline };
        let shaped = shapeLine(line, { ...options, x: box.x });
        // Right-to-left lines end at the right edge of their box.
        if (direction === 'rtl') {
          shaped = shapeLine(line, { ...options, x: box.x + box.width - shaped.width });
        }
        text.push(...shaped.runs.map((run) => ({ size: node.size, ...run })));
      }
      return { ...box, children: [] };
    }
    const children = node.children.map((child, i) =>
      place(child, source.children[i] as FlexNode, at.children[i] as Positioned, box.x, box.y),
    );
    return { ...box, children };
  };

  return {
    root: place(tree, flex, computed.root, x, y),
    text,
    measureCalls: computed.measureCalls,
  };
}
