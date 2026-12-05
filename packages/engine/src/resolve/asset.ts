// Which asset an image's source names (adr/0046).
import type { ImageSource } from '@pageloom/core';
import type { ValueReader } from '../contracts/plugin';
import { renderError } from '../render/error';

const PREFIX = 'asset:';

/**
 * The asset a source stands for, reading a bound one from the data, where it is written
 * `asset:<id>`. A plugin calls this both where it asks for the image and where it draws it, so
 * that each copy of a repeated block gets its own. The value is never repeated in an error.
 */
export function assetOf(
  source: ImageSource,
  values: ValueReader,
  path: string,
): { kind: 'asset'; assetId: string } {
  if (source.kind === 'url') {
    throw renderError('render.unsupported', path, 'Images from web addresses.');
  }
  if (source.kind === 'asset') return source;
  const value = values.text(source.path);
  if (!value.startsWith(PREFIX) || value.length === PREFIX.length) {
    const detail = `The data must name an asset, as "${PREFIX}<id>"; other forms are not built yet.`;
    throw renderError('render.unsupported', path, detail);
  }
  return { kind: 'asset', assetId: value.slice(PREFIX.length) };
}
