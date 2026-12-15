// The watermark: text across the middle of each page, turned and faint, behind the content in every
// section's underlay (spec, section 3; adr/0102). It is placed and sized here; the engine draws it.
import type { Block, PageItem, TemplateDocument } from '@pageloom/core';
import { presetSize } from '@pageloom/engine';
import type { PrintWarning } from './errors';
import type { ResolvedOptions } from './options';

const STYLE = 'print-watermark';
const COLOR = '#808080';
/** The widths of a bold Latin capital and of a lower-case letter, in ems: enough room for most text. */
const CAPITAL = 0.72;
const LETTER = 0.58;
const LARGEST = 144;
const SMALLEST = 12;

const round = (n: number) => Math.round(n * 100) / 100;

/** The paper of a section, in points, turned as the section asks. */
function paperOf(page: TemplateDocument['sections'][number]['page']) {
  const given = page?.size ?? 'A4';
  const size = typeof given === 'object' ? given : (presetSize(given) ?? presetSize('A4'));
  const { width = 595.28, height = 841.89 } = size ?? {};
  const landscape = page?.orientation === 'landscape';
  return landscape === width < height ? { width: height, height: width } : { width, height };
}

/** The template with the watermark over the pages it asks for. */
export function withWatermark(
  template: TemplateDocument,
  resolved: ResolvedOptions,
  warnings: PrintWarning[],
): TemplateDocument {
  const watermark = resolved.watermark;
  if (!watermark) return template;
  if (watermark.text === undefined) {
    warnings.push({
      code: 'print.not_supported',
      message: 'watermark.image is not supported yet and is left out.',
    });
    return template;
  }
  const text = watermark.text.trim();
  if (text === '') return template;
  const ems = Array.from(text).reduce(
    (sum, char) => sum + (char === char.toUpperCase() ? CAPITAL : LETTER),
    0,
  );
  const sections = template.sections.map((section, i) => {
    if (watermark.pages === 'first' && i > 0) return section;
    const { width, height } = paperOf(section.page);
    // As long as most of the diagonal, so that a turned line stays on the page.
    const across = Math.hypot(width, height) * 0.7;
    const size = Math.max(SMALLEST, Math.min(LARGEST, (across * 0.9) / Math.max(ems, 1)));
    const tall = size * 1.4;
    const paragraph = {
      id: `print-watermark-${i}`,
      t: 'paragraph',
      style: STYLE,
      runs: [{ r: 'text', text, marks: { size: round(size) } }],
      paragraph: { align: 'center' },
    } as Block;
    const block = {
      id: `print-watermark-box-${i}`,
      t: 'stack',
      children: [paragraph],
      opacity: watermark.opacity,
    } as Block;
    const item: PageItem = {
      frame: {
        x: round((width - across) / 2),
        y: round((height - tall) / 2),
        w: round(across),
        h: round(tall),
        rotation: watermark.angle,
      },
      block,
      ...(watermark.pages === 'first' && { pages: 'first' as const }),
    };
    return { ...section, underlay: [...(section.underlay ?? []), item] };
  });
  return {
    ...template,
    styles: { ...template.styles, [STYLE]: { size: 12, color: COLOR, bold: true, lineHeight: 1 } },
    sections,
  } as TemplateDocument;
}
