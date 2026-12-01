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

/** Levels of nesting, counting the root. Deep trees make Taffy slow, then crash it for good. */
export const MAX_DEPTH = 32;
/** The largest length in points: the page size limit of PDF 1.7. */
export const MAX_LENGTH = 14400;
// Measure calls allowed for a tree: nested rows and stacks can make Taffy ask very many times.
const BASE_CALLS = 1000;
const CALLS_PER_TEXT = 500;

let ready = false;

/** `wasm` is the content of `taffy_wasm_bg.wasm` from taffy-layout. */
export function initLayout(wasm: Uint8Array): void {
  initSync({ module: wasm.slice() });
  ready = true;
}

export interface Computed {
  root: Positioned;
  measureCalls: number;
}

/** `callLimit` replaces the limit on measure calls, for tests. */
export function computeFlex(root: FlexNode, width: number, callLimit?: number): Computed {
  if (!ready) throw new LayoutError('initLayout has not been called');
  // A text takes its height from the width it is given only inside a container.
  if (root.paragraph) {
    const holder: FlexNode = {
      direction: 'column',
      gap: 0,
      padding: 0,
      width: undefined,
      grow: undefined,
      children: [root],
    };
    const { root: placed, measureCalls } = computeFlex(holder, width, callLimit);
    return { root: placed.children[0] as Positioned, measureCalls };
  }
  const tree = new TaffyTree();
  let result: Computed;
  try {
    result = compute(tree, root, width, callLimit);
  } catch (error) {
    try {
      tree.free();
    } catch {
      // After a WebAssembly trap the tree cannot be freed; the first error is the useful one.
    }
    throw error;
  }
  tree.free();
  return result;
}

function compute(
  tree: TaffyTree,
  root: FlexNode,
  width: number,
  callLimit: number | undefined,
): Computed {
  // Taffy rounds to whole units by default, which would move text by up to half a point.
  tree.disableRounding();
  const paragraphs = new Map<bigint, Paragraph>();
  const ids = new Map<FlexNode, bigint>();

  const add = (node: FlexNode, depth: number, parent?: FlexNode): bigint => {
    if (depth > MAX_DEPTH) throw new LayoutError(`nested more than ${MAX_DEPTH} levels deep`);
    const children = node.children.map((child) => add(child, depth + 1, node));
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
      if (node.grow !== undefined && node.grow > 0 && parent?.direction === 'row') {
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
  const rootId = add(root, 1);
  const maxCalls = callLimit ?? BASE_CALLS + CALLS_PER_TEXT * paragraphs.size;

  let measureCalls = 0;
  // The binding turns an exception in the callback into a zero size, so it is kept for later.
  let failure: { error: unknown } | undefined;
  tree.computeLayoutWithMeasure(
    rootId,
    { width, height: 'max-content' },
    (known, available, id, _context, style) => {
      style.free();
      measureCalls++;
      // The callback cannot stop Taffy, so the remaining calls cost as little as possible.
      if (failure) return { width: 0, height: 0 };
      try {
        if (measureCalls > maxCalls) {
          throw new LayoutError(`too complex: more than ${maxCalls} text measurements`);
        }
        const paragraph = paragraphs.get(id);
        if (!paragraph) return { width: 0, height: 0 };
        const { minWidth, maxWidth } = paragraph;
        const space = available.width;
        const fitted =
          known.width ??
          (space === 'min-content'
            ? minWidth
            : space === 'max-content'
              ? maxWidth
              : Math.max(minWidth, Math.min(maxWidth, space)));
        const height =
          known.height ?? paragraph.lines(fitted).length * paragraph.metrics(fitted).lineHeight;
        for (const value of [fitted, height]) {
          if (!(Number.isFinite(value) && value >= 0)) {
            throw new LayoutError(`invalid text measurement: ${value}`);
          }
        }
        return { width: fitted, height };
      } catch (error) {
        failure = { error };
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
}
