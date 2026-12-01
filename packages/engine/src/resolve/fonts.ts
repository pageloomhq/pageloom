// Loads every font a document needs before anything is measured, from the text it will set.
import type { TemplateDocument } from '@pageloom/core';
import type { ResourceProvider } from '../contracts/resources';
import type { ResolvedStyle } from '../contracts/text';
import { renderError } from '../render/error';
import { type Script, scriptOf } from '../text/script';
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

// A fixed order, so that the chain does not depend on which text comes first.
const SCRIPTS: readonly Script[] = ['Latn', 'Deva', 'Arab'];

const faceKey = ({ font, weight, italic }: ResolvedStyle) => JSON.stringify([font, weight, italic]);

export async function loadFonts(
  template: TemplateDocument,
  provider: ResourceProvider,
  needs: readonly TextNeed[],
): Promise<DocumentFonts> {
  const faces = new Map<string, { style: ResolvedStyle; scripts: Set<Script> }>();
  for (const { text, style } of needs) {
    const key = faceKey(style);
    const face = faces.get(key) ?? { style, scripts: new Set<Script>() };
    faces.set(key, face);
    for (const char of text) {
      const script = scriptOf(char.codePointAt(0) as number);
      if (script) face.scripts.add(script);
    }
  }

  const loaded = new Map<string, LoadedFont>();
  const files: FontData[] = [];
  const load = (file: FontData) => {
    let font = loaded.get(file.id);
    if (!font) {
      font = loadFont(file);
      loaded.set(file.id, font);
      files.push(file);
    }
    return font;
  };

  const chains = new Map<string, LoadedFont[]>();
  for (const [key, { style, scripts }] of faces) {
    const ref = template.fonts?.find((font) => font.id === style.font);
    if (!ref) throw renderError('resource.font_missing', 'fonts', `No font "${style.font}".`);
    const face = { weight: style.weight, style: style.italic ? 'italic' : 'normal' } as const;
    const chain = [load(await provider.font(ref, face))];
    for (const script of SCRIPTS.filter((script) => scripts.has(script))) {
      for (const file of await provider.fallbackFonts(script, face)) {
        const font = load(file);
        if (!chain.includes(font)) chain.push(font);
      }
    }
    chains.set(key, chain);
  }

  return {
    chain(style) {
      const chain = chains.get(faceKey(style));
      if (!chain) {
        throw renderError('resource.font_missing', style.font, 'Its text was not requested.');
      }
      return chain;
    },
    data: files,
  };
}
