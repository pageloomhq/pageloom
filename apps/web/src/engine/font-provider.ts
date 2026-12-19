// The preview worker's fonts (docs/specs/rich-text-editor.md, section 8a): a template's fonts load on
// first use, and typing never waits for them. Until a face has arrived, text is laid out in the nearest
// face already loaded (else the built-in body font), and the editor lays out again once it has.
import type { FontRef } from '@pageloom/core';
import { type FontFace, nearestFace, type ResourceProvider } from '@pageloom/engine';
import type { CatalogFace } from './protocol';

/** The script of math fonts (adr/0117). */
const MATH = 'Zmth';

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
  /** How many faces have loaded so far: a layout that failed can tell whether one arrived since. */
  loadedCount(): number;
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
        async fallbackFonts(script, wanted, lang) {
          const serving = catalog.filter(
            (face) => face.scripts?.includes(script) && !broken.has(face.id),
          );
          const files = [];
          for (const family of new Set(serving.map((face) => face.family))) {
            const best = nearestFace(
              serving.filter((face) => face.family === family),
              wanted,
            );
            if (!best) continue;
            if (!loaded.has(best.id)) {
              start(best);
              // Formulas cannot be set at all without a math font: wait for it.
              if (script === MATH) await loading.get(best.id);
            }
            const ready = loaded.get(best.id);
            if (ready) files.push(asFile(ready, wanted));
          }
          const own = await base.fallbackFonts(script, wanted, lang);
          const ids = new Set(own.map((file) => file.id));
          return [...own, ...files.filter((file) => !ids.has(file.id))];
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
    loadedCount: () => loaded.size,
    failed: () => [
      ...new Set(catalog.filter((face) => broken.has(face.id)).map((face) => face.family)),
    ],
  };
}
