// The preview worker's fonts (docs/specs/rich-text-editor.md, section 8a): a template's fonts load on
// first use, and typing never waits for them. Until a face has arrived, text is laid out in the nearest
// face already loaded (else the built-in body font), and the editor lays out again once it has.
import type { FontRef } from '@pageloom/core';
import { type FontFace, nearestFace, type ResourceProvider } from '@pageloom/engine';
import type { CatalogFace } from './protocol';

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

type Loaded = { face: CatalogFace; data: Uint8Array; sha256: string };

export interface LazyFonts {
  /** The faces the editor can load: the built-in ones and the workspace's. */
  setCatalog(faces: readonly CatalogFace[]): void;
  /** A provider for one layout: fonts not loaded yet start loading, and stand in with others. */
  provider(base: ResourceProvider): ResourceProvider;
  /** Settles once every font asked for so far has loaded or failed; true if any loaded. */
  settled(): Promise<boolean>;
  /** Faces that could not be loaded, by family. */
  failed(): string[];
}

/**
 * `load` fetches a face's file. `body` is the family used for families the catalog lacks, and while
 * a family's first face is loading.
 */
export function createLazyFonts(
  load: (face: CatalogFace) => Promise<Uint8Array>,
  body: string,
): LazyFonts {
  let catalog: readonly CatalogFace[] = [];
  const loaded = new Map<string, Loaded>();
  const loading = new Map<string, Promise<boolean>>();
  const broken = new Set<string>();

  const start = (face: CatalogFace) => {
    if (loaded.has(face.id) || loading.has(face.id) || broken.has(face.id)) return;
    loading.set(
      face.id,
      load(face)
        .then(async (data) => {
          const sha256 = hex(await crypto.subtle.digest('SHA-256', data.slice()));
          loaded.set(face.id, { face, data, sha256 });
          return true;
        })
        .catch(() => {
          broken.add(face.id);
          return false;
        })
        .finally(() => loading.delete(face.id)),
    );
  };

  const asFile = ({ face, data, sha256 }: Loaded, wanted: FontFace) =>
    face.weight === wanted.weight && face.style === wanted.style
      ? { id: face.id, data, sha256 }
      : { id: face.id, data, sha256, substitute: { weight: face.weight, style: face.style } };

  /** The nearest loaded face of a family, or undefined. */
  const nearestLoaded = (family: string, wanted: FontFace) => {
    const own = [...loaded.values()].filter((entry) => entry.face.family === family);
    const best = nearestFace(
      own.map((entry) => entry.face),
      wanted,
    );
    return best && loaded.get(best.id);
  };

  return {
    setCatalog(faces) {
      catalog = faces;
    },
    provider(base) {
      return {
        ...base,
        async font(ref: FontRef, wanted: FontFace) {
          const own = catalog.filter((face) => face.family === ref.family && !broken.has(face.id));
          const best = nearestFace(own, wanted);
          if (best) {
            const ready = loaded.get(best.id);
            if (ready) return asFile(ready, wanted);
            start(best);
          }
          const near = nearestLoaded(ref.family, wanted) ?? nearestLoaded(body, wanted);
          if (near) return asFile(near, wanted);
          // Nothing of the body font yet: the base provider has the bundled faces.
          return base.font({ ...ref, family: body }, wanted);
        },
        hash: () => `studio:${[...loaded.keys()].sort().join(',')}`,
      };
    },
    async settled() {
      let any = false;
      while (loading.size > 0) {
        const results = await Promise.all([...loading.values()]);
        any ||= results.some(Boolean);
      }
      return any;
    },
    failed: () => [
      ...new Set(catalog.filter((face) => broken.has(face.id)).map((face) => face.family)),
    ],
  };
}
