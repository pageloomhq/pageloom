// The fonts of the preview worker. The bundled faces load before the first layout; every other face of
// the catalog (built-in faces served at /fonts and the workspace's fonts) loads on first use.

/** Loaded before the first layout: Latin, Greek and Cyrillic in the built-in body face. */
export const PREVIEW_FONTS = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf'];

/** Built-in faces the studio serves at /fonts/<file>, loaded on first use. */
export const STUDIO_FONTS = [...PREVIEW_FONTS];

/** The family text falls back to while its own font loads. */
export const BODY_FAMILY = 'Noto Sans';

/** Built-in families offered in the font menu. */
export const BUILTIN_FAMILIES = [BODY_FAMILY];
