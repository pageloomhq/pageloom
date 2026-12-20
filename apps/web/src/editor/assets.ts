// The asset library's model (build item 4.10, images milestone I4): which pictures a template uses,
// how big a picture starts on a design canvas, and putting or swapping a library picture in.
import { type Block, type ImageSource, type TemplateDocument, updateBlock } from '@pageloom/core';
import type { AssetInfo } from '../lib/api';
import { newId } from './catalog';
import { placeBlock } from './left-panel';
import { useEditor } from './store';
import { insertBlockAtCaret } from './tables';
import { blockOf } from './typing';

/** Widest and tallest a picture starts on a design canvas, in points. */
export const START_BOX = 240;

/** The asset IDs a template names, anywhere in it (as the api's `assetIdsOf`). */
export function assetsIn(template: TemplateDocument | null): Set<string> {
  const ids = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === 'object') {
      const node = value as Record<string, unknown>;
      if (node.kind === 'asset' && typeof node.assetId === 'string') ids.add(node.assetId);
      for (const item of Object.values(node)) walk(item);
    }
  };
  walk(template);
  return ids;
}

/**
 * A picture's first size on a design canvas: its pixels at 96 per inch (CSS pixels, 0.75 pt each),
 * scaled down to fit `START_BOX` with its proportions kept; never smaller than 1 pt.
 */
export function startSize(asset: Pick<AssetInfo, 'width' | 'height'>): { w: number; h: number } {
  const w = Math.max(1, asset.width) * 0.75;
  const h = Math.max(1, asset.height) * 0.75;
  const scale = Math.min(1, START_BOX / w, START_BOX / h);
  const round = (value: number) => Math.max(1, Math.round(value * scale * 100) / 100);
  return { w: round(w), h: round(h) };
}

/** A new picture block. */
export function pictureBlock(id: string, source: ImageSource): Block {
  return { id, t: 'image', source, alt: '' };
}

/**
 * Puts a picture in: at the caret when the text has one (document mode), else where the Add panel
 * puts blocks (on the canvas in design mode, `size` big). Selects it; false if there was nowhere.
 */
export function insertPictureSource(source: ImageSource, size: { w: number; h: number }): boolean {
  const { template, text, mode } = useEditor.getState();
  if (!template) return false;
  if (text && mode === 'document') {
    const added = insertBlockAtCaret((id) => pictureBlock(id, source));
    if (!added) return false;
    useEditor.getState().setText(null);
    useEditor.getState().select(added);
    return true;
  }
  return placeBlock(pictureBlock(newId(template), source), size);
}

/** Puts a library picture in (see `insertPictureSource`), at its start size on a canvas. */
export function insertAsset(asset: Pick<AssetInfo, 'id' | 'width' | 'height'>): boolean {
  return insertPictureSource({ kind: 'asset', assetId: asset.id }, startSize(asset));
}

/** The selected block, when it is a picture. */
export function selectedPicture(
  template: TemplateDocument | null,
  selection: string | null,
): string | null {
  if (!template || !selection) return null;
  return blockOf(template, selection)?.t === 'image' ? selection : null;
}

/** Shows another asset in a picture, keeping its size, description and caption. */
export function replacePicture(blockId: string, assetId: string): boolean {
  return useEditor
    .getState()
    .run((t) => updateBlock(t, { id: blockId, set: { source: { kind: 'asset', assetId } } }));
}
