// Bun and Node: the decoders with their WebAssembly read from the installed packages, once (adr/0108).
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { ImageDecoder } from './decoder';
import { imageDecoders } from './wasm';

let loaded: Promise<ImageDecoder[]> | undefined;

/** Every decoder of this package, WebP and AVIF included. */
export function imageDecodersFromDisk(): Promise<ImageDecoder[]> {
  loaded ??= (async () => {
    const require = createRequire(import.meta.url);
    const read = async (path: string) => new Uint8Array(await readFile(require.resolve(path)));
    const [webp, avif] = await Promise.all([
      read('@jsquash/webp/codec/dec/webp_dec.wasm'),
      read('@jsquash/avif/codec/dec/avif_dec.wasm'),
    ]);
    return imageDecoders({ webp, avif });
  })();
  loaded.catch(() => {
    loaded = undefined;
  });
  return loaded;
}
