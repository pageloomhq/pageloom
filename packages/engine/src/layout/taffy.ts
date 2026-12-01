// The only module that talks to Taffy. It turns a tree of flex nodes into positions.
import { Display, FlexDirection, initSync, type Layout, Style, TaffyTree } from 'taffy-layout/wasm';
import type { Paragraph } from '../text/paragraph';
import { LayoutError } from './error';

export interface FlexNode {
  direction: 'row' | 'column';
  gap: number;
  padding: number;
  width: number | undefined;
  /** Share of the free width of a row. */
  grow: number | undefined;
  children: FlexNode[];
  /** Set on leaves that hold text. */
  paragraph?: Paragraph;
}

export interface Positioned {
  /** Relative to the parent's top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
  children: Positioned[];
}

let ready = false;

/** `wasm` is the content of `taffy_wasm_bg.wasm` from taffy-layout. */
export function initLayout(wasm: Uint8Array): void {
  initSync({ module: wasm.slice() });
  ready = true;
}

export function computeFlex(
  root: FlexNode,
  width: number,
): { root: Positioned; measureCalls: number } {
  if (!ready) throw new LayoutError('initLayout has not been called');
  const tree = new TaffyTree();
  try {
    // Taffy rounds to whole units by default, which would move text by up to half a point.
    tree.disableRounding();
    const paragraphs = new Map<bigint, Paragraph>();
    const ids = new Map<FlexNode, bigint>();

    const add = (node: FlexNode, parent?: FlexNode): bigint => {
      const children = node.children.map((child) => add(child, node));
      const style = new Style();
      try {
        style.display = Display.Flex;
        style.flexDirection = node.direction === 'row' ? FlexDirection.Row : FlexDirection.Column;
        style.gap = { width: node.gap, height: node.gap };
        const { padding } = node;
        style.padding = { left: padding, right: padding, top: padding, bottom: padding };
        const fixed = parent ? node.width : width;
        if (fixed !== undefined) {
          style.size = { width: fixed, height: 'auto' };
          style.flexShrink = 0;
        }
        if (node.grow !== undefined && parent?.direction === 'row') {
          style.flexGrow = node.grow;
          style.flexBasis = 0;
        }
        const id = node.paragraph ? tree.newLeaf(style) : tree.newWithChildren(style, children);
        if (node.paragraph) paragraphs.set(id, node.paragraph);
        ids.set(node, id);
        return id;
      } finally {
        style.free();
      }
    };
    const rootId = add(root);

    let measureCalls = 0;
    // The binding turns an exception in the callback into a zero size, so it is kept for later.
    let failure: { error: unknown } | undefined;
    tree.computeLayoutWithMeasure(
      rootId,
      { width, height: 'max-content' },
      (known, available, id, _context, style) => {
        style.free();
        measureCalls++;
        try {
          const paragraph = paragraphs.get(id);
          if (!paragraph) return { width: 0, height: 0 };
          const { minWidth, maxWidth, lineHeight } = paragraph;
          const space = available.width;
          const fitted =
            known.width ??
            (space === 'min-content'
              ? minWidth
              : space === 'max-content'
                ? maxWidth
                : Math.max(minWidth, Math.min(maxWidth, space)));
          const height = known.height ?? paragraph.lines(fitted).length * lineHeight;
          return { width: fitted, height };
        } catch (error) {
          failure ??= { error };
          return { width: 0, height: 0 };
        }
      },
    );
    if (failure) throw failure.error;

    const read = (node: FlexNode): Positioned => {
      const layout: Layout = tree.getLayout(ids.get(node) as bigint);
      try {
        const { x, y, width, height } = layout;
        return { x, y, width, height, children: node.children.map(read) };
      } finally {
        layout.free();
      }
    };
    return { root: read(root), measureCalls };
  } finally {
    tree.free();
  }
}
