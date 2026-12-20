// Pictures for the studio's preview (milestone E4): an asset's file is fetched from the workspace on
// first use and kept; anything the studio cannot fetch (a link, or an asset that is gone) shows as a
// grey stand-in of the same kind, so one missing picture never stops the pages.
import type { ImageSource } from '@pageloom/core';
import { createMemoryResources, type PreparedImage, type ResourceProvider } from '@pageloom/engine';

/** A plain light grey PNG, built once: 160 by 120 pixels (120 by 90 pt). */
async function placeholderPng(): Promise<Uint8Array> {
  const width = 160;
  const height = 120;
  const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (name: string, body: ArrayLike<number>) => [
    ...word(body.length),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...Array.from(body),
    // The engine reads PNGs without checking their CRCs.
    ...word(0),
  ];
  // Grey, one byte a pixel; each row starts with filter type 0.
  const raw = new Uint8Array(height * (width + 1));
  for (let row = 0; row < height; row++)
    raw.fill(0xe5, row * (width + 1) + 1, (row + 1) * (width + 1));
  const packed = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(width), ...word(height), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', new Uint8Array(await new Response(packed).arrayBuffer())),
    ...chunk('IEND', []),
  ]);
}

/** A file as the engine wants it, read by the engine's own reader. */
async function prepared(assetId: string, data: Uint8Array): Promise<PreparedImage> {
  const own = await createMemoryResources([], [{ id: assetId, data }]);
  return own.image({ kind: 'asset', assetId });
}

export interface LazyImages {
  /** The workspace's assets URL, such as `/v1/workspaces/w1/assets`; null for none. True if it changed. */
  setBase(url: string | null): boolean;
  provider(base: ResourceProvider): ResourceProvider;
}

export function createLazyImages(fetchBytes: (url: string) => Promise<Uint8Array>): LazyImages {
  let assets: string | null = null;
  let generation = 0;
  const files = new Map<string, Promise<PreparedImage>>();
  let grey: Promise<Uint8Array> | undefined;
  const standIn = (assetId: string) => {
    grey ??= placeholderPng();
    return grey.then((data) => prepared(assetId, data));
  };
  const load = (source: ImageSource): Promise<PreparedImage> => {
    const key =
      source.kind === 'asset' ? source.assetId : `${source.kind}:${JSON.stringify(source)}`;
    const known = files.get(key);
    if (known) return known;
    // A kept-linked picture comes through the api, which fetches it safely (and as PDFs get it).
    const url =
      source.kind === 'asset'
        ? `${assets}/${encodeURIComponent(source.assetId)}/content`
        : source.kind === 'url'
          ? `${assets}/linked?url=${encodeURIComponent(source.url)}`
          : null;
    const loading =
      url && assets
        ? fetchBytes(url)
            .then((data) => prepared(key, data))
            .catch(() => standIn(key))
        : standIn(key);
    files.set(key, loading);
    return loading;
  };
  return {
    setBase(url) {
      if (url === assets) return false;
      assets = url;
      files.clear();
      generation += 1;
      return true;
    },
    provider(base) {
      // Layouts cached with the pictures of another workspace are not reused.
      return { ...base, image: load, hash: () => `${base.hash()}|images:${generation}` };
    },
  };
}
