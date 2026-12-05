// The images of a document: asked for while blocks are checked, then loaded, checked by their own
// bytes and limited before anything is laid out (adr/0046).
import type { ImageSource } from '@pageloom/core';
import { ImageError, imageInfo } from '@pageloom/pdf';
import type { PreparedImage, ResourceProvider } from '../contracts/resources';
import { RenderError, renderError } from '../render/error';

/**
 * What a document may hold; the sides and pixels of one image are the reader's own (`imageInfo`).
 * The totals count each file once, however many IDs name it.
 */
export const MOST_IMAGES = {
  distinct: 500,
  pixels: 100_000_000,
  fileBytes: 20_000_000,
  totalBytes: 100_000_000,
};

const hashOf = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice())).join(' ');

export interface DocumentImages {
  /** Notes an image that a block shows. */
  request(source: ImageSource, blockId: string): void;
  /** Loads what was asked for, in the order first asked. */
  load(resources: ResourceProvider): Promise<void>;
  /** One that was requested, after `load`. */
  image(source: ImageSource): PreparedImage;
  /** The files, for whatever writes the document, each with the first block that asked for it. */
  files(): { id: string; data: Uint8Array; blockId: string }[];
}

export function createDocumentImages(most = MOST_IMAGES): DocumentImages {
  // The first block to ask for each, by asset ID.
  const asked = new Map<string, string>();
  const loaded = new Map<string, PreparedImage>();

  /** The image of a provider as its bytes say it is, which is not taken on trust. */
  const checked = (assetId: string, { data }: PreparedImage, path: string): PreparedImage => {
    if (data.length > most.fileBytes) {
      throw renderError('image.too_large', path, 'Its file is too large.');
    }
    try {
      const { format, width, height } = imageInfo(data);
      return { assetId, format, width, height, data };
    } catch (error) {
      if (!(error instanceof ImageError)) throw error;
      throw renderError(`image.${error.kind}`, path, error.message);
    }
  };

  return {
    request(source, blockId) {
      if (source.kind !== 'asset') {
        throw renderError('render.unsupported', blockId, 'An image that is not an asset.');
      }
      if (asked.has(source.assetId)) return;
      if (asked.size === most.distinct) {
        const detail = `A document shows at most ${most.distinct} different images.`;
        throw renderError('image.too_large', blockId, detail);
      }
      asked.set(source.assetId, blockId);
    },
    async load(resources) {
      let pixels = 0;
      let bytes = 0;
      // The bytes already held, by their hash: files alike are held once.
      const held = new Map<string, Uint8Array>();
      for (const [assetId, path] of asked) {
        let found: PreparedImage;
        try {
          found = await resources.image({ kind: 'asset', assetId });
        } catch (error) {
          // The provider does not know which block asked.
          if (!(error instanceof RenderError)) throw error;
          throw new RenderError(error.errors.map((one) => ({ path, ...one })));
        }
        const image = checked(assetId, found, path);
        const hash = await hashOf(image.data);
        const same = held.get(hash);
        if (same) {
          loaded.set(assetId, { ...image, data: same });
          continue;
        }
        pixels += image.width * image.height;
        if (pixels > most.pixels) {
          const detail = `The images of a document have at most ${most.pixels} pixels together.`;
          throw renderError('image.too_large', path, detail);
        }
        bytes += image.data.length;
        if (bytes > most.totalBytes) {
          const detail = `The image files of a document have at most ${most.totalBytes} bytes together.`;
          throw renderError('image.too_large', path, detail);
        }
        held.set(hash, image.data);
        loaded.set(assetId, image);
      }
    },
    image(source) {
      const found = source.kind === 'asset' ? loaded.get(source.assetId) : undefined;
      if (!found) throw renderError('image.not_found');
      return found;
    },
    files: () =>
      [...loaded].map(([id, { data }]) => ({ id, data, blockId: asked.get(id) as string })),
  };
}
