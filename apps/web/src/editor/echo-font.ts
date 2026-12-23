// The look of text typed but not yet on the engine's page: the font, weight, slant and colour it will have
// there. In another font the letter would change, and the caret after it jump, when the page arrives.
import type { TemplateDocument } from '@pageloom/core';
import type { CSSProperties } from 'react';
import { BODY_FAMILY, MONO_FAMILY } from '../engine/fonts';
import type { CatalogFace } from '../engine/protocol';
import { embedded } from '../lib/api';
import type { Pos } from './store';
import { blockById } from './template-index';
import { typingMarks } from './typing';

/** The CSS name of a family: its own, so that a font of the same name on the computer is not used. */
const cssName = (family: string) => `pl ${family}`;

const listed = new Set<string>();
/** Lists faces for the page's own text. The browser loads each when text first uses it. */
export function listFaces(faces: readonly Omit<CatalogFace, 'id'>[]) {
  if (typeof FontFace === 'undefined') return;
  for (const { family, weight, style, url } of faces) {
    if (listed.has(url)) continue;
    listed.add(url);
    document.fonts.add(
      new FontFace(cssName(family), `url(${JSON.stringify(url)})`, {
        weight: String(weight),
        style,
      }),
    );
  }
}

/** The workspace's faces; embedded, a url() cannot send the token they need, so they are left out. */
export const listWorkspaceFaces = (faces: readonly CatalogFace[]) => {
  if (!embedded()) listFaces(faces);
};

const files = (family: string, name: string) =>
  (
    [
      ['Regular', 400, 'normal'],
      ['Italic', 400, 'italic'],
      ['Bold', 700, 'normal'],
      ['BoldItalic', 700, 'italic'],
    ] as const
  ).map(([file, weight, style]) => ({ family, weight, style, url: `/fonts/${name}-${file}.ttf` }));

let builtins = false;

export function echoLook(template: TemplateDocument, at: Pos, scale: number): CSSProperties {
  if (!builtins) {
    builtins = true;
    listFaces([...files(BODY_FAMILY, 'NotoSans'), ...files(MONO_FAMILY, 'JetBrainsMono')]);
  }
  const name = blockById(template, at.block)?.style;
  const look = { ...(name ? template.styles?.[name] : undefined), ...typingMarks(template, at) };
  const fonts = template.fonts ?? [];
  const family = (look.font ? fonts.find((font) => font.id === look.font) : fonts[0])?.family;
  return {
    fontFamily: [cssName(family ?? BODY_FAMILY), cssName(BODY_FAMILY), 'sans-serif']
      .map((each) => (each === 'sans-serif' ? each : JSON.stringify(each)))
      .join(', '),
    fontWeight: look.bold ? 700 : 400,
    fontStyle: look.italic ? 'italic' : 'normal',
    ...(look.letterSpacing && { letterSpacing: look.letterSpacing * scale }),
    ...(typeof look.color === 'string' && look.color.startsWith('#') && { color: look.color }),
  };
}
