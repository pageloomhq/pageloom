// What a font allows to be done with it when it is embedded: the `fsType` flags of its OS/2 table.
import { PdfError } from '../error';

export interface Embedding {
  /** The font may be put in a document, with its outlines. */
  allowed: boolean;
  /** Only so that the document can be viewed and printed, not edited. */
  previewOnly: boolean;
  /** Unused glyphs may be left out; otherwise the whole file is embedded. */
  subset: boolean;
}

const RESTRICTED = 0x2;
const PREVIEW_AND_PRINT = 0x4;
const EDITABLE = 0x8;
const NO_SUBSETTING = 0x100;
const BITMAPS_ONLY = 0x200;

/** `fsType` is two bytes at this place in the table. */
const FS_TYPE = 8;

// The signatures of a single font: TrueType (1.0 and "true") and CFF ("OTTO"). A collection or a
// web font keeps its tables elsewhere.
const SINGLE_FONT = [0x00010000, 0x74727565, 0x4f54544f];

export function permissionOf(flags: number): Embedding {
  // Old fonts may set several of the three: the one that allows most counts.
  const editable = (flags & EDITABLE) !== 0;
  const previewOnly = !editable && (flags & PREVIEW_AND_PRINT) !== 0;
  const restricted = !editable && !previewOnly && (flags & RESTRICTED) !== 0;
  return {
    // Outlines are embedded, which a font allowing only its bitmaps forbids.
    allowed: !restricted && (flags & BITMAPS_ONLY) === 0,
    previewOnly,
    subset: (flags & NO_SUBSETTING) === 0,
  };
}

/**
 * Reads only the table directory and `OS/2`. A font without that table restricts nothing. Throws
 * `PdfError` for anything that is not a single, whole font file.
 */
export function embeddingPermission(data: Uint8Array): Embedding {
  try {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (!SINGLE_FONT.includes(view.getUint32(0))) {
      throw new PdfError('only single font files are supported');
    }
    const count = view.getUint16(4);
    for (let i = 0; i < count; i++) {
      const record = 12 + i * 16;
      // "OS/2"
      if (view.getUint32(record) !== 0x4f532f32) continue;
      const offset = view.getUint32(record + 8);
      const length = view.getUint32(record + 12);
      if (offset + length > data.length || length < FS_TYPE + 2) {
        throw new RangeError('table outside the file');
      }
      return permissionOf(view.getUint16(offset + FS_TYPE));
    }
    return permissionOf(0);
  } catch (error) {
    if (error instanceof RangeError) throw new PdfError('font file is damaged or truncated');
    throw error;
  }
}
