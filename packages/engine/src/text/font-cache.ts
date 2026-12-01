// Parsed fonts kept between documents, so that a worker parses each file once and keeps what
// HarfBuzz works out about it. Whoever runs the engine creates the cache and decides its size.
import { type FontData, type LoadedFont, loadFont } from './shape';
import { nextTurn } from './turn';

export interface FontCache {
  /** The parsed font of a file, under the file's ID. */
  font(file: FontData): Promise<LoadedFont>;
  /** Bytes of the font files held. */
  readonly bytes: number;
}

const hex = (digest: ArrayBuffer) =>
  Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');

// A SHA-256 as the provider is to give it. Anything else is worked out anew.
const isDigest = (value: string | undefined): value is string =>
  value?.length === 64 && Array.from(value).every((char) => '0123456789abcdef'.includes(char));

/**
 * Holds up to `limit` bytes of font files and drops the least recently used. A font is known by
 * its length and the SHA-256 of its file: the one its provider gives, which is trusted, or else
 * one worked out the first time its bytes are seen, so those must not be changed afterwards.
 */
export function createFontCache({ limit }: { limit: number }): FontCache {
  if (!(limit >= 0)) throw new RangeError(`the cache limit must not be negative: ${limit}`);
  // Oldest first.
  const fonts = new Map<string, { font: LoadedFont; size: number }>();
  // The promise is kept, so that bytes asked for twice at once are hashed once.
  const digests = new WeakMap<Uint8Array, Promise<string>>();
  let bytes = 0;

  const keyOf = async ({ data, sha256 }: FontData) => {
    if (isDigest(sha256)) return `${data.length}:${sha256}`;
    let digest = digests.get(data);
    if (!digest) {
      // A copy, as the browser's hashing refuses bytes shared between threads.
      digest = crypto.subtle.digest('SHA-256', new Uint8Array(data)).then(hex);
      digests.set(data, digest);
      digest.catch(() => digests.delete(data));
    }
    return `${data.length}:${await digest}`;
  };

  return {
    get bytes() {
      return bytes;
    },
    async font(file) {
      const key = await keyOf(file);
      let entry = fonts.get(key);
      let parsed = false;
      if (entry) {
        // Taken out, to go back in as the newest.
        fonts.delete(key);
      } else {
        // Parsing throws for a file that is not a font, which is then not kept.
        entry = { font: loadFont(file), size: file.data.length };
        // One that could never fit is not worth making room for.
        if (entry.size <= limit) bytes += entry.size;
        parsed = true;
      }
      if (entry.size <= limit) fonts.set(key, entry);
      for (const [oldest, { size }] of fonts) {
        if (bytes <= limit) break;
        fonts.delete(oldest);
        bytes -= size;
      }
      const { font } = entry;
      // After the cache is in order, as other calls run meanwhile.
      if (parsed) await nextTurn();
      return font.id === file.id ? font : { ...font, id: file.id };
    },
  };
}
