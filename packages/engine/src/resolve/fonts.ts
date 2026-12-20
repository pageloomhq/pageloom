// Loads every font a document needs before anything is measured, from the text it will set.
import type { FontRef, PageloomError, TemplateDocument } from '@pageloom/core';
import { type Embedding, embeddingPermission, PdfError } from '@pageloom/pdf';
import type { FontFace, ResourceProvider } from '../contracts/resources';
import type { ResolvedStyle } from '../contracts/text';
import { renderError } from '../render/error';
import { isNewline } from '../text/break';
import type { FontCache } from '../text/font-cache';
import type { Coverage } from '../text/itemize';
import {
  byPreference,
  extensionsOf,
  isIgnorable,
  type Script,
  scriptOf,
  symbolScripts,
} from '../text/script';
import type { FontChain } from '../text/service';
import { type FontData, type LoadedFont, loadFont } from '../text/shape';
import { nextTurn } from '../text/turn';
import { createWarnings, type Warnings } from './warnings';

export interface TextNeed {
  text: string;
  style: ResolvedStyle;
}

/** A loaded font in its place in a chain. */
type ChainFont = LoadedFont & Pick<Coverage, 'serves'>;

export interface DocumentFonts {
  chain: FontChain;
  /** The files of the loaded fonts, for the PDF writer. */
  data: FontData[];
  /** A loaded font of the document by its ID, as the design check reads its glyphs' outlines. */
  font(id: string): LoadedFont | undefined;
  /** Fonts and faces used in place of those asked for, and the conditions fonts set. */
  warnings: PageloomError[];
}

// A fixed order, so that the chain does not depend on which text comes first: Latin, whose fonts
// have most shared characters, then the others by code.
const order = (scripts: Iterable<Script>) =>
  [...scripts].sort((a, b) => Number(b === 'Latn') - Number(a === 'Latn') || (a < b ? -1 : 1));

// Marks and signs of one script that Unicode gives neither a script nor a list of users.
const BORROWED: ReadonlyMap<number, Script> = new Map([
  [0x605, 'Arab'],
  [0x6dd, 'Arab'],
  [0x8e2, 'Arab'],
  [0x953, 'Deva'],
  [0x954, 'Deva'],
]);

/** The scripts whose fonts may have a shared character, ending with those for symbols and emoji. */
const usersOf = (code: number): Script[] => {
  const borrowed = BORROWED.get(code);
  if (borrowed) return [borrowed];
  return [...byPreference(extensionsOf(code) ?? []), ...symbolScripts(code)];
};

/** A reference to a built-in family, with an ID that no font of the template has. */
function builtin(template: TemplateDocument, family: string): FontRef {
  let id = `fallback:${family}`;
  while (template.fonts?.some((font) => font.id === id)) id += '_';
  return { id, family, source: 'builtin' };
}

// A provider's error carries its catalog code itself, or as the engine's errors do.
function missing(error: unknown): boolean {
  const { code, errors } = (error ?? {}) as { code?: unknown; errors?: { code?: unknown }[] };
  return (code ?? errors?.[0]?.code) === 'resource.font_missing';
}

/**
 * The style's font and its fallback families, in the order given. A family the template does not
 * list is a built-in one. A missing one is left out with a warning, unless none is left.
 */
async function styleFonts(
  template: TemplateDocument,
  provider: ResourceProvider,
  ref: FontRef,
  fallback: readonly string[],
  face: FontFace,
  warnings: Warnings,
): Promise<FontData[]> {
  const refs = [
    ref,
    ...fallback.map(
      (family) =>
        template.fonts?.find((font) => font.family === family) ?? builtin(template, family),
    ),
  ];
  const found: FontData[] = [];
  const absent: { ref: FontRef; error: unknown }[] = [];
  for (const wanted of refs) {
    try {
      found.push(await provider.font(wanted, face));
    } catch (error) {
      if (!missing(error)) throw error;
      absent.push({ ref: wanted, error });
    }
  }
  const [first] = absent;
  if (found.length === 0 && first) throw first.error;
  for (const { ref } of absent) {
    warnings.add('resource.font_missing', ref.id, `"${ref.family}" is left out.`);
  }
  return found;
}

/** Says which font of a chain is not the face that was asked for. */
function warnOfFace({ id, substitute }: FontData, wanted: FontFace, warnings: Warnings): void {
  if (!substitute) return;
  const name = ({ weight, style }: FontFace) => `${weight} ${style}`;
  const detail = `"${id}" is ${name(substitute)} where ${name(wanted)} is asked for.`;
  warnings.add('resource.face_substituted', id, detail);
}

/**
 * Rejects a font that may not be embedded, before anything is laid out with it, and warns of the
 * conditions a font sets.
 */
function checkEmbedding({ id, data }: FontData, warnings: Warnings): void {
  let permission: Embedding;
  try {
    permission = embeddingPermission(data);
  } catch (error) {
    if (!(error instanceof PdfError)) throw error;
    throw renderError('resource.font_invalid', id, error.message);
  }
  const { allowed, previewOnly, subset } = permission;
  if (!allowed) throw renderError('resource.font_forbidden', id);
  if (previewOnly) warnings.add('resource.font_preview_only', id, `"${id}".`);
  if (!subset) warnings.add('resource.font_whole', id, `"${id}".`);
}

// Everything that decides which fonts a text is set in.
const faceKey = ({ font, weight, italic, lang, fallback }: ResolvedStyle) =>
  JSON.stringify([font, weight, italic, lang, fallback]);

export async function loadFonts(
  template: TemplateDocument,
  provider: ResourceProvider,
  needs: readonly TextNeed[],
  cache?: FontCache,
): Promise<DocumentFonts> {
  const faces = new Map<string, { style: ResolvedStyle; codes: Set<number> }>();
  for (const { text, style } of needs) {
    const key = faceKey(style);
    const face = faces.get(key) ?? { style, codes: new Set<number>() };
    faces.set(key, face);
    for (const char of text) face.codes.add(char.codePointAt(0) as number);
  }

  // Each font is parsed once for the document, and by a cache once for as long as it keeps it.
  const parsed = new Map<string, LoadedFont>();
  const parse = async (file: FontData) => {
    let font = parsed.get(file.id);
    if (!font) {
      font = cache ? await cache.font(file) : loadFont(file);
      parsed.set(file.id, font);
    }
    return font;
  };
  // One after another, so that fonts enter a cache in the same order every time.
  const parseAll = async (files: readonly FontData[]) => {
    const fonts: LoadedFont[] = [];
    for (const file of files) fonts.push(await parse(file));
    return fonts;
  };

  const warnings = createWarnings();
  const used = new Map<string, FontData>();
  const use = async (file: FontData) => {
    const font = await parse(file);
    checkEmbedding(file, warnings);
    used.set(file.id, file);
    return font;
  };

  const chains = new Map<string, ChainFont[]>();
  for (const [key, { style, codes }] of faces) {
    const ref = template.fonts?.find((font) => font.id === style.font);
    if (!ref) throw renderError('resource.font_missing', 'fonts', `No font "${style.font}".`);
    const face = { weight: style.weight, style: style.italic ? 'italic' : 'normal' } as const;
    const wanted = style.fallback ?? [];
    const asked = await styleFonts(template, provider, ref, wanted, face, warnings);
    for (const file of asked) warnOfFace(file, face, warnings);

    const fallbacks = new Map<Script, FontData[]>();
    const fallback = async (script: Script) => {
      let files = fallbacks.get(script);
      if (!files) {
        files = await provider.fallbackFonts(script, face, style.lang);
        fallbacks.set(script, files);
      }
      return files;
    };

    // The fonts for the scripts of the letters first.
    const scripts = new Set([...codes].flatMap((code) => scriptOf(code) ?? []));
    const covering = await parseAll(asked);
    for (const script of order(scripts)) {
      covering.push(...(await parseAll(await fallback(script))));
    }

    // Then, for each shared character none of those has, the first font found among its users. In
    // code order, so that the chain does not depend on the order of the text.
    for (const code of [...codes].sort((a, b) => a - b)) {
      if (scriptOf(code) || isIgnorable(code) || isNewline(code)) continue;
      if (covering.some((font) => font.covers(code))) continue;
      for (const script of usersOf(code)) {
        const found = await parseAll(await fallback(script));
        if (!found.some((font) => font.covers(code))) continue;
        scripts.add(script);
        covering.push(...found);
        break;
      }
    }

    // Each font once, at its first place, with the scripts it was added as a fallback for.
    const chain = new Map<string, ChainFont>();
    for (const file of asked) chain.set(file.id, await use(file));
    for (const script of order(scripts)) {
      for (const [place, file] of (await fallback(script)).entries()) {
        warnOfFace(file, face, warnings);
        const present = chain.get(file.id);
        if (!present) {
          chain.set(file.id, { ...(await use(file)), serves: new Map([[script, place]]) });
        } else if (present.serves) {
          const serves = new Map([...present.serves, [script, place]]);
          chain.set(file.id, { ...present, serves });
        }
      }
    }
    chains.set(key, [...chain.values()]);
  }

  // Without a cache every font was parsed for this document, and earlier ones can be freed.
  if (!cache && parsed.size > 0) await nextTurn();

  return {
    chain(style) {
      const chain = chains.get(faceKey(style));
      if (!chain) {
        throw renderError('resource.font_missing', style.font, 'Its text was not requested.');
      }
      return chain;
    },
    data: [...used.values()],
    font: (id) => (used.has(id) ? parsed.get(id) : undefined),
    warnings: warnings.list(),
  };
}
