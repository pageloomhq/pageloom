// A resource provider over fonts already in memory, for scripts, tests and hosts that supply the
// bytes themselves. It reads no files and fetches nothing.
import type { FontFace, ResourceProvider } from '../contracts/resources';
import { renderError } from '../render/error';
import type { Script } from '../text/script';
import { nearestFace } from './face';

export interface MemoryFont {
  /** Unique; glyph runs refer to the font by it. */
  id: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  /** Scripts the font is a fallback for; `Zsym` is symbols and `Zsye` emoji. */
  scripts: readonly Script[];
  /** Languages the font is drawn for, such as `ja`: preferred for text in them. */
  langs?: readonly string[];
  data: Uint8Array;
}

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

const digest = async (data: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', data.slice()));

export async function createMemoryResources(
  fonts: readonly MemoryFont[],
): Promise<ResourceProvider> {
  if (new Set(fonts.map((font) => font.id)).size !== fonts.length) {
    throw renderError('resource.font_missing', undefined, 'Two fonts have the same ID.');
  }
  // In the order given, which also decides between fallbacks.
  const entries = await Promise.all(
    fonts.map(async ({ data, ...font }) => ({ ...font, sha256: await digest(data) })),
  );
  const hash = await digest(new TextEncoder().encode(JSON.stringify(entries)));
  const digests = new Map(entries.map(({ id, sha256 }) => [id, sha256]));
  /** The file, saying which face it is if that is not the one wanted. */
  const data = ({ id, data, weight, style }: MemoryFont, wanted: FontFace) => {
    const file = { id, data, sha256: digests.get(id) as string };
    return weight === wanted.weight && style === wanted.style
      ? file
      : { ...file, substitute: { weight, style } };
  };
  /** The files of a family's nearest face: one, or several split by script or language. */
  const nearestOf = (family: string, wanted: FontFace): MemoryFont[] => {
    const own = fonts.filter((font) => font.family === family);
    const face = nearestFace(own, wanted);
    return own.filter((font) => font.weight === face?.weight && font.style === face.style);
  };
  // How much of a tag the font speaks: `zh` and, more closely, `zh-Hant` match `zh-Hant-TW`.
  // Tags are not case-sensitive.
  const closeness = (font: MemoryFont, lang: string) => {
    const wanted = lang.toLowerCase();
    return Math.max(
      0,
      ...(font.langs ?? []).map((own) => {
        const tag = own.toLowerCase();
        return wanted === tag || wanted.startsWith(`${tag}-`) ? tag.length : 0;
      }),
    );
  };

  return {
    async font(ref, face) {
      const [found] = nearestOf(ref.family, face);
      if (!found) throw renderError('resource.font_missing', ref.id, ref.family);
      return data(found, face);
    },
    async fallbackFonts(script, face, lang) {
      const serves = (font: MemoryFont) => font.scripts.includes(script);
      // Of each family that serves the script, the files of its nearest face, in the order given.
      const families = [...new Set(fonts.filter(serves).map((font) => font.family))];
      const found = families.flatMap((family) => {
        const files = nearestOf(family, face);
        // A face whose files do not list the script is taken whole.
        const own = files.filter(serves);
        return own.length > 0 ? own : files;
      });
      // The closest fonts for the language first; otherwise in the order given.
      if (lang) found.sort((a, b) => closeness(b, lang) - closeness(a, lang));
      return found.map((font) => data(font, face));
    },
    async image() {
      throw renderError('image.not_found');
    },
    async pdfPage() {
      throw renderError('image.not_found');
    },
    hash: () => hash,
  };
}
