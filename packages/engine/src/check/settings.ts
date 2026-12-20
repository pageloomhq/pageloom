// The design check's rules and thresholds (docs/specs/design-check.md; adr/0161). A workspace may tune the
// thresholds or turn rules off; what it leaves out takes the defaults of the document's medium.

export const DESIGN_RULES = [
  'contrast',
  'text_size',
  'image_dpi',
  'off_page',
  'edge',
  'overlap',
  'fonts',
  'alt_text',
  'placeholder',
  'shrunk',
] as const;

export type DesignRule = (typeof DESIGN_RULES)[number];

/**
 * What the document is for: `print` asks more of pictures, `screen` more of text size. `document`, the
 * default, is a PDF that may be printed at home or read on a screen.
 */
export type DesignMedium = 'document' | 'print' | 'screen';

export interface DesignSettings {
  /** Default: `print` where the document has a bleed or crop marks, else `document`. */
  medium?: DesignMedium;
  /** Rules that are not run. */
  off?: DesignRule[];
  /** Least contrast ratios: body text, large text (18 pt, or 14 pt bold), and below which it is an error. */
  contrast?: { normal?: number; large?: number; error?: number };
  /** Smallest text size in points. */
  textSize?: { min?: number };
  /** Pixels per inch at the placed size: a warning below `warn`, a strong one below `strong`. */
  imageDpi?: { warn?: number; strong?: number };
  /** Points from the trim edge inside which text is too close to it. */
  edge?: { distance?: number };
  /** Most font families and styles. */
  fonts?: { families?: number; styles?: number };
  /** Least share of its set size that fit-to-box may shrink text to. */
  shrunk?: { min?: number };
}

export interface ResolvedDesignSettings {
  medium: DesignMedium;
  on: ReadonlySet<DesignRule>;
  contrast: { normal: number; large: number; error: number };
  textSize: { min: number };
  imageDpi: { warn: number; strong: number };
  edge: { distance: number };
  fonts: { families: number; styles: number };
  shrunk: { min: number };
}

/** 3 mm in points. */
const EDGE = (3 * 72) / 25.4;

export function designDefaults(medium: DesignMedium): ResolvedDesignSettings {
  return {
    medium,
    on: new Set(DESIGN_RULES),
    contrast: { normal: 4.5, large: 3, error: 2 },
    textSize: { min: medium === 'screen' ? 9 : 6 },
    imageDpi: medium === 'print' ? { warn: 300, strong: 200 } : { warn: 150, strong: 96 },
    edge: { distance: EDGE },
    fonts: { families: 3, styles: 6 },
    shrunk: { min: 0.7 },
  };
}

export function resolveDesignSettings(
  settings: DesignSettings,
  printed: boolean,
): ResolvedDesignSettings {
  const base = designDefaults(settings.medium ?? (printed ? 'print' : 'document'));
  const off = new Set(settings.off ?? []);
  return {
    medium: base.medium,
    on: new Set(DESIGN_RULES.filter((rule) => !off.has(rule))),
    contrast: { ...base.contrast, ...settings.contrast },
    textSize: { ...base.textSize, ...settings.textSize },
    imageDpi: { ...base.imageDpi, ...settings.imageDpi },
    edge: { ...base.edge, ...settings.edge },
    fonts: { ...base.fonts, ...settings.fonts },
    shrunk: { ...base.shrunk, ...settings.shrunk },
  };
}
