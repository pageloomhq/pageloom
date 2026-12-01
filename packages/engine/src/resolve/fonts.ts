// Loads every font a document needs before anything is measured, from the text it will set.
import type { TemplateDocument } from '@pageloom/core';
import type { ResourceProvider } from '../contracts/resources';
import type { ResolvedStyle } from '../contracts/text';
import { renderError } from '../render/error';
import { byPreference, extensionsOf, isIgnorable, type Script, scriptOf } from '../text/script';
import type { FontChain } from '../text/service';
import { type FontData, type LoadedFont, loadFont } from '../text/shape';

export interface TextNeed {
  text: string;
  style: ResolvedStyle;
}

export interface DocumentFonts {
  chain: FontChain;
  /** The files of the loaded fonts, for the PDF writer. */
  data: FontData[];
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

/** The scripts whose fonts may have a shared character. */
const usersOf = (code: number): Script[] => {
  const borrowed = BORROWED.get(code);
  return borrowed ? [borrowed] : byPreference(extensionsOf(code) ?? []);
};

const faceKey = ({ font, weight, italic }: ResolvedStyle) => JSON.stringify([font, weight, italic]);

export async function loadFonts(
  template: TemplateDocument,
  provider: ResourceProvider,
  needs: readonly TextNeed[],
): Promise<DocumentFonts> {
  const faces = new Map<string, { style: ResolvedStyle; codes: Set<number> }>();
  for (const { text, style } of needs) {
    const key = faceKey(style);
    const face = faces.get(key) ?? { style, codes: new Set<number>() };
    faces.set(key, face);
    for (const char of text) face.codes.add(char.codePointAt(0) as number);
  }

  const parsed = new Map<string, LoadedFont>();
  const parse = (file: FontData) => {
    let font = parsed.get(file.id);
    if (!font) {
      font = loadFont(file);
      parsed.set(file.id, font);
    }
    return font;
  };
  // Only the fonts that end up in a chain are handed to the PDF writer.
  const used = new Map<string, FontData>();
  const use = (file: FontData) => {
    used.set(file.id, file);
    return parse(file);
  };

  const chains = new Map<string, LoadedFont[]>();
  for (const [key, { style, codes }] of faces) {
    const ref = template.fonts?.find((font) => font.id === style.font);
    if (!ref) throw renderError('resource.font_missing', 'fonts', `No font "${style.font}".`);
    const face = { weight: style.weight, style: style.italic ? 'italic' : 'normal' } as const;
    const primary = await provider.font(ref, face);

    const fallbacks = new Map<Script, FontData[]>();
    const fallback = async (script: Script) => {
      let files = fallbacks.get(script);
      if (!files) {
        files = await provider.fallbackFonts(script, face);
        fallbacks.set(script, files);
      }
      return files;
    };

    // The fonts for the scripts of the letters first.
    const scripts = new Set([...codes].flatMap((code) => scriptOf(code) ?? []));
    const covering = [parse(primary)];
    for (const script of order(scripts)) covering.push(...(await fallback(script)).map(parse));

    // Then, for each shared character none of those has, the first font found among its users. In
    // code order, so that the chain does not depend on the order of the text.
    for (const code of [...codes].sort((a, b) => a - b)) {
      if (scriptOf(code) || isIgnorable(code)) continue;
      if (covering.some((font) => font.covers(code))) continue;
      for (const script of usersOf(code)) {
        const found = (await fallback(script)).map(parse);
        if (!found.some((font) => font.covers(code))) continue;
        scripts.add(script);
        covering.push(...found);
        break;
      }
    }

    const files = [primary];
    for (const script of order(scripts)) files.push(...(await fallback(script)));
    chains.set(key, [...new Set(files.map(use))]);
  }

  return {
    chain(style) {
      const chain = chains.get(faceKey(style));
      if (!chain) {
        throw renderError('resource.font_missing', style.font, 'Its text was not requested.');
      }
      return chain;
    },
    data: [...used.values()],
  };
}
