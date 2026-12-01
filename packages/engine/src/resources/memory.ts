// A resource provider over fonts already in memory, for scripts, tests and hosts that supply the
// bytes themselves. It reads no files and fetches nothing.
import type { ResourceProvider } from '../contracts/resources';
import { renderError } from '../render/error';
import type { Script } from '../text/script';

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
  const data = ({ id, data }: MemoryFont) => ({ id, data });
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
      const found = fonts.find(
        (font) =>
          font.family === ref.family && font.weight === face.weight && font.style === face.style,
      );
      if (!found) {
        const wanted = `${ref.family} ${face.weight} ${face.style}`;
        throw renderError('resource.font_missing', ref.id, wanted);
      }
      return data(found);
    },
    async fallbackFonts(script, face, lang) {
      const found = fonts.filter(
        (font) =>
          font.scripts.includes(script) && font.weight === face.weight && font.style === face.style,
      );
      // The closest fonts for the language first; otherwise in the order given.
      if (lang) found.sort((a, b) => closeness(b, lang) - closeness(a, lang));
      return found.map(data);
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
