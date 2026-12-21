// New code blocks are set in the bundled JetBrains Mono (adr/0230), so their columns line up. The
// family is listed in the template once; a template with no fonts keeps Noto Sans as its first, the
// default for everything else.
import type { Block, FontRef, TemplateDocument } from '@pageloom/core';
import { BODY_FAMILY, MONO_FAMILY } from '../engine/fonts';
import { fontRefFor } from './format';

/** The template with the mono family listed, and the block set in it if it is a code block without a font. */
export function withCodeFont(
  template: TemplateDocument,
  block: Block,
): { template: TemplateDocument; block: Block } {
  if (block.t !== 'code' || block.font !== undefined) return { template, block };
  const fonts: FontRef[] = [...(template.fonts ?? [])];
  if (fonts.length === 0) fonts.push({ id: 'body', family: BODY_FAMILY, source: 'builtin' });
  const next = { ...template, fonts };
  const mono = fontRefFor(next, MONO_FAMILY, true);
  if (!fonts.some((font) => font.id === mono.id)) fonts.push(mono);
  return { template: next, block: { ...block, font: mono.id } };
}
