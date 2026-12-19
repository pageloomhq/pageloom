// A picture from an asset of the template or one the data names (adr/0046).
import type { BuiltInBlock } from '@pageloom/core';
import type { Rect } from '@pageloom/display-list';
import { assetOf, type BlockPlugin, type MeasureContext, renderError } from '@pageloom/engine';
import { altIssues } from '../shared/alt';
import { unsupported } from '../shared/issues';
import { inFlow, inFrame, PIXEL, rounded } from './place';
import { imageSchema } from './schema';

export type ImageBlock = Extract<BuiltInBlock, { t: 'image' }>;

export interface ImageContent {
  assetId: string;
  /** The whole picture, from the box's top left, and the part of the box that may show it. */
  picture: Rect;
  shown: Rect;
  radius: number;
  opacity: number;
}

// The narrowest a column is asked to leave a picture, in points.
const NARROWEST = 36;
// What the PDF writes as a size of nought is not drawn, and nothing is placed past what it holds.
const SMALLEST = 0.001;
const FARTHEST = 1_000_000;

const sourceOf = ({ source, id }: ImageBlock, { values }: Pick<MeasureContext, 'values'>) =>
  assetOf(source, values, id);

/** The size of the picture in points at its own size. */
function naturalSize(block: ImageBlock, ctx: MeasureContext) {
  const { width, height } = ctx.resources.image(sourceOf(block, ctx));
  return { width: width * PIXEL, height: height * PIXEL };
}

/** The size the picture asks for in the flow: its own, or the block's `width` (adr/0153). */
function flowSize(block: ImageBlock, ctx: MeasureContext) {
  const natural = naturalSize(block, ctx);
  if (block.width === undefined || !(natural.width > 0)) return natural;
  return { width: block.width, height: (natural.height * block.width) / natural.width };
}

export const image: BlockPlugin<ImageBlock, ImageContent> = {
  apiVersion: 1,
  type: 'image',
  // Version 2 adds `width` (adr/0153); a version 1 block has none and lays out as before.
  version: 2,
  migrate: (block) => block as ImageBlock,
  schema: imageSchema,
  defaults: { source: { kind: 'asset', assetId: '' } },
  // Resampling and adjusting happen before the engine, which is not built (item I3).
  validate: (block, { path }) => [
    ...unsupported(block, ['maxDpi', 'adjust'], path),
    ...altIssues(block.alt, path),
  ],
  dataPaths: ({ source }) => (source.kind === 'binding' ? [source.path] : []),
  resources: (block, _, values) => [{ kind: 'image', source: sourceOf(block, { values }) }],
  measure(block, ctx) {
    const { width } = flowSize(block, ctx);
    return { min: Math.min(width, NARROWEST), max: width };
  },
  layout(block, ctx, width) {
    const { id, fit = 'contain', align = { x: 'center', y: 'center' } } = block;
    const { frameHeight, pageRoom, style } = ctx;
    const { assetId } = ctx.resources.image(sourceOf(block, ctx));
    const natural = naturalSize(block, ctx);
    const { spaceBefore = 0, spaceAfter = 0 } = style;
    let picture: Rect;
    let shown: Rect;
    let height: number;
    if (frameHeight === undefined) {
      const room = (pageRoom ?? Number.POSITIVE_INFINITY) - spaceBefore - spaceAfter;
      if (!(room >= 1)) {
        const detail = 'The spacing of its style leaves the picture no room on a page.';
        throw renderError('render.block_too_tall', id, detail);
      }
      const placed = inFlow(flowSize(block, ctx), width, room, align);
      picture = { ...placed, y: spaceBefore };
      shown = picture;
      height = spaceBefore + placed.height + spaceAfter;
    } else {
      picture = inFrame(natural, { width, height: frameHeight }, fit, align);
      // What of it falls inside the frame.
      const left = Math.max(0, picture.x);
      const top = Math.max(0, picture.y);
      shown = {
        x: left,
        y: top,
        width: Math.min(width, picture.x + picture.width) - left,
        height: Math.min(frameHeight, picture.y + picture.height) - top,
      };
      height = frameHeight;
    }
    const { x, y, width: wide, height: high } = picture;
    if ([x, y, wide, high].some((value) => Math.abs(value) > FARTHEST)) {
      const detail = 'The picture would be far larger than any page: change its fit or frame.';
      throw renderError('render.unsupported', id, detail);
    }
    return {
      id,
      type: 'image',
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height,
      content: {
        assetId,
        picture,
        shown,
        radius: block.cornerRadius ?? 0,
        opacity: block.opacity ?? 1,
      },
      children: [],
      breaks: [],
      keep: { allowSplit: false },
      source: { blockId: id, path: id },
    };
  },
  draw({ content }, { origin, emit }) {
    if (!content) return;
    const { assetId, picture, shown, radius, opacity } = content;
    const sides = [shown.width, shown.height, picture.width, picture.height];
    if (!sides.every((side) => side >= SMALLEST)) return;
    const at = ({ x, y, width, height }: Rect) => ({
      x: origin.x + x,
      y: origin.y + y,
      width,
      height,
    });
    // A picture larger than what shows of it is cut off there.
    const cut = shown.width < picture.width - 1e-9 || shown.height < picture.height - 1e-9;
    const clipped = cut || radius > 0;
    const apart = clipped || opacity < 1;
    if (apart) emit({ op: 'save' });
    if (clipped) emit({ op: 'clip', path: { segments: rounded(at(shown), radius) } });
    if (opacity < 1) emit({ op: 'opacity', value: opacity });
    emit({ op: 'image', assetId, ...at(picture) });
    if (apart) emit({ op: 'restore' });
  },
  // A picture with no description is decoration: a reader skips it, and the linter warns.
  tags: ({ alt }) => (alt?.trim() ? 'Figure' : 'Artifact'),
  alt: ({ alt }) => alt?.trim() || undefined,
};
