// A resource provider over fonts and images already in memory, for scripts, tests and hosts that supply the
// bytes themselves. It reads no files and fetches nothing.
import { imageInfo, PdfParseError, parsePdf } from '@pageloom/pdf';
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

export interface MemoryImage {
  /** The asset ID that templates and data name. */
  id: string;
  /** A PNG or JPEG file. */
  data: Uint8Array;
}

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

const digest = async (data: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', data.slice()));

export interface MemoryPdf {
  /** The asset ID that templates name in `background.pdf`. */
  id: string;
  /** The whole file. */
  data: Uint8Array;
}

export async function createMemoryResources(
  fonts: readonly MemoryFont[],
  images: readonly MemoryImage[] = [],
  pdfs: readonly MemoryPdf[] = [],
): Promise<ResourceProvider> {
  const files = new Map(images.map(({ id, data }) => [id, data]));
  if (files.size !== images.length) {
    throw renderError('image.not_found', undefined, 'Two images have the same ID.');
  }
  const documents = new Map(pdfs.map(({ id, data }) => [id, data]));
  if (documents.size !== pdfs.length) {
    throw renderError('pdf.not_found', undefined, 'Two PDFs have the same ID.');
  }
  if (new Set(fonts.map((font) => font.id)).size !== fonts.length) {
    throw renderError('resource.font_missing', undefined, 'Two fonts have the same ID.');
  }
  // In the order given, which also decides between fallbacks.
  const entries = await Promise.all(
    fonts.map(async ({ data, ...font }) => ({ ...font, sha256: await digest(data) })),
  );
  const pictures = await Promise.all(
    images.map(async ({ id, data }) => ({ id, sha256: await digest(data) })),
  );
  const pdfDigests = await Promise.all(
    pdfs.map(async ({ id, data }) => ({ id, sha256: await digest(data) })),
  );
  // Without images or PDFs the hash is that of the fonts alone, as before.
  const listed =
    pdfDigests.length > 0
      ? [entries, pictures, pdfDigests]
      : pictures.length > 0
        ? [entries, pictures]
        : entries;
  const hash = await digest(new TextEncoder().encode(JSON.stringify(listed)));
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
    async image(ref) {
      const data = ref.kind === 'asset' ? files.get(ref.assetId) : undefined;
      if (ref.kind !== 'asset' || !data) throw renderError('image.not_found');
      // What the file is, if it can be told; the engine says what is wrong where it cannot.
      let info: { format: 'jpeg' | 'png'; width: number; height: number };
      try {
        info = imageInfo(data);
      } catch {
        info = { format: 'png', width: 0, height: 0 };
      }
      const { format, width, height } = info;
      return { assetId: ref.assetId, format, width, height, data };
    },
    async pdfPage(ref) {
      const data = documents.get(ref.assetId);
      if (!data) throw renderError('pdf.not_found');
      // The size, if the file can be read; the engine says what is wrong where it cannot.
      let size = { width: 0, height: 0 };
      try {
        const { width, height } = parsePdf(data).page(ref.page);
        size = { width, height };
      } catch (error) {
        if (!(error instanceof PdfParseError)) throw error;
      }
      return { assetId: ref.assetId, page: ref.page, ...size, data };
    },
    hash: () => hash,
  };
}
