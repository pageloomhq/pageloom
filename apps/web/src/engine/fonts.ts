// The fonts of the preview worker. The bundled faces load before the first layout; every other face of
// the catalog (built-in faces served at /fonts and the workspace's fonts) loads on first use.

/** Loaded before the first layout: Latin, Greek and Cyrillic in the built-in body face. */
export const PREVIEW_FONTS = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf'];

/**
 * Built-in faces the studio serves at /fonts/<file>: every bundled face, each loaded only when text in
 * its script (or a formula, for the math font) first needs it. Mirrors assets/fonts/manifest.json.
 */
export const STUDIO_FONTS = [
  ...PREVIEW_FONTS,
  'NotoSans-Italic.ttf',
  'NotoSans-BoldItalic.ttf',
  'NotoSansArabic-Regular.ttf',
  'NotoSansArabic-Bold.ttf',
  'NotoSansArmenian-Regular.ttf',
  'NotoSansBengali-Regular.ttf',
  'NotoSansDevanagari-Regular.ttf',
  'NotoSansDevanagari-Bold.ttf',
  'NotoSansEthiopic-Regular.ttf',
  'NotoSansGeorgian-Regular.ttf',
  'NotoSansGujarati-Regular.ttf',
  'NotoSansGurmukhi-Regular.ttf',
  'NotoSansHebrew-Regular.ttf',
  'NotoSansKannada-Regular.ttf',
  'NotoSansKhmer-Regular.ttf',
  'NotoSansLao-Regular.ttf',
  'NotoSansMalayalam-Regular.ttf',
  'NotoSansMath-Regular.ttf',
  'JetBrainsMono-Regular.ttf',
  'JetBrainsMono-Italic.ttf',
  'JetBrainsMono-Bold.ttf',
  'JetBrainsMono-BoldItalic.ttf',
  'NotoSansMyanmar-Regular.ttf',
  'NotoSansOriya-Regular.ttf',
  'NotoSansSinhala-Regular.ttf',
  'NotoSansSymbols-Regular.ttf',
  'NotoSansSymbols2-Regular.ttf',
  'NotoSansTamil-Regular.ttf',
  'NotoSansTelugu-Regular.ttf',
  'NotoSansThai-Regular.ttf',
  'TwemojiMozilla-Regular.ttf',
];

/** The family text falls back to while its own font loads. */
export const BODY_FAMILY = 'Noto Sans';

/** The bundled monospaced family, which new code blocks are set in (adr/0230). */
export const MONO_FAMILY = 'JetBrains Mono';

/** Built-in families offered in the font menu. */
export const BUILTIN_FAMILIES = [BODY_FAMILY, MONO_FAMILY];
