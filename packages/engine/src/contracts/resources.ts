// Fonts, images and PDF pages come only through this interface: the engine never fetches
// (docs/design/contracts.md, section 6).
import type { FontRef, ImageSource, PdfPageRef, Style } from '@pageloom/core';
import type { MathFont } from '../math/font';
import type { FontData } from '../text/shape';

/** Which face of a font family is wanted. */
export interface FontFace {
  /** From 1 to 1000, such as 400 or 700. */
  weight: number;
  style: 'normal' | 'italic';
}

/** An image the platform has already cleaned and normalized. */
export interface PreparedImage {
  assetId: string;
  format: 'jpeg' | 'png' | 'svg';
  /** In pixels; for SVG, the size of its view box. */
  width: number;
  height: number;
  data: Uint8Array;
}

/** A page of an uploaded PDF, used as a background. */
export interface PdfPageData {
  assetId: string;
  /** From 1. */
  page: number;
  /** In points. */
  width: number;
  height: number;
  /** The whole file the page belongs to. */
  data: Uint8Array;
}

/** What a plugin needs loaded before it measures. */
export type ResourceRequest =
  | { kind: 'image'; source: ImageSource }
  | { kind: 'pdfPage'; ref: PdfPageRef }
  /**
   * Text the plugin will set. A plugin asks for every string, including text from data and
   * formatted values, so that fonts for all its characters are loaded.
   */
  | { kind: 'text'; text: string; style?: string | Style }
  /**
   * A value the plugin will encode, such as that of a QR code. Nothing is loaded: the engine counts
   * them before anything is encoded, as encoding takes long (adr/0045).
   */
  | { kind: 'symbol'; value: string }
  /**
   * A formula the plugin will set: the engine loads the math font, the first fallback for the
   * script `Zmth` with an OpenType MATH table (adr/0117).
   */
  | { kind: 'math' };

/** The resources already loaded. A resource that was not requested throws a catalog error. */
export interface PreparedResources {
  image(source: ImageSource): PreparedImage;
  pdfPage(ref: PdfPageRef): PdfPageData;
  /** The math font, where a `math` request was made. */
  math(): MathFont;
}

/**
 * Methods reject with an error carrying a catalog code, such as `resource.font_missing` or
 * `image.not_found`.
 */
export interface ResourceProvider {
  /**
   * The face asked for, or else the nearest of the family, marked with `substitute`. Rejects with
   * `resource.font_missing` only for a family it lacks. Parsed once and cached by content hash.
   */
  font(ref: FontRef, face: FontFace): Promise<FontData>;
  fallbackFonts(script: string, face: FontFace, lang?: string): Promise<FontData[]>;
  image(ref: ImageSource): Promise<PreparedImage>;
  pdfPage(ref: PdfPageRef): Promise<PdfPageData>;
  /** Identifies the exact set of resources, for determinism and repro bundles. */
  hash(): string;
}
