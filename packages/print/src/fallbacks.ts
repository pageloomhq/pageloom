// Fallback fonts by script for a printer, such as @pageloom/print-fonts-noto (spec, section 7). A file is
// loaded the first time a print needs its script or family, then kept for later prints.

import { type FontFace, nearestFace, type ResourceProvider } from '@pageloom/engine';

/** One font file of a fallback set. */
export interface FallbackFace {
  /** Unique in the set. */
  file: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  /** ISO 15924 scripts the font is a fallback for; `Zsym` is symbols. */
  scripts: readonly string[];
}

/** A set of fallback fonts; `@pageloom/print-fonts-noto` makes one. */
export interface FontFallbacks {
  /** Names the set, so the resources hash changes when it does. */
  id: string;
  faces: readonly FallbackFace[];
  load(face: FallbackFace): Promise<Uint8Array>;
}

type FontData = Awaited<ReturnType<ResourceProvider['font']>>;

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Loads a set's files once each, for every print of a printer. */
export function fallbackLoader(fallbacks: FontFallbacks) {
  const loaded = new Map<string, Promise<{ data: Uint8Array; sha256: string }>>();
  return (face: FallbackFace) => {
    let file = loaded.get(face.file);
    if (!file) {
      file = fallbacks.load(face).then(async (data) => {
        if (!(data instanceof Uint8Array))
          throw new TypeError(`${face.file} did not load as bytes`);
        return { data, sha256: hex(await crypto.subtle.digest('SHA-256', data.slice())) };
      });
      // A failed load is tried again by the next print.
      file.catch(() => loaded.delete(face.file));
      loaded.set(face.file, file);
    }
    return file;
  };
}

/**
 * The print's resources with the fallback set behind them: scripts the print's own fonts do not cover,
 * and families it does not have, come from the set.
 */
export function withFallbacks(
  base: ResourceProvider,
  fallbacks: FontFallbacks,
  load: ReturnType<typeof fallbackLoader>,
): ResourceProvider {
  const data = async (face: FallbackFace, wanted: FontFace): Promise<FontData> => {
    const file = await load(face);
    const found = { id: `fallback:${face.file}`, ...file };
    return face.weight === wanted.weight && face.style === wanted.style
      ? found
      : { ...found, substitute: { weight: face.weight, style: face.style } };
  };
  const nearestOf = (family: string, wanted: FontFace) =>
    nearestFace(
      fallbacks.faces.filter((face) => face.family === family),
      wanted,
    );
  return {
    ...base,
    async font(ref, face) {
      try {
        return await base.font(ref, face);
      } catch (error) {
        const found = nearestOf(ref.family, face);
        if (!found) throw error;
        return data(found, face);
      }
    },
    async fallbackFonts(script, face, lang) {
      const own = await base.fallbackFonts(script, face, lang);
      if (own.length > 0) return own;
      const families = [
        ...new Set(fallbacks.faces.filter((f) => f.scripts.includes(script)).map((f) => f.family)),
      ];
      const faces = families
        .map((family) => nearestOf(family, face))
        .filter((found): found is FallbackFace => found !== undefined);
      return Promise.all(faces.map((found) => data(found, face)));
    },
    hash: () => `${base.hash()}+${fallbacks.id}`,
  };
}
