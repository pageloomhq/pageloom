import type { TemplateStyle } from '../kit/style';

/** Quiet luxury: warm greys, generous space, a deep green accent. */
export const quietLuxury: TemplateStyle = {
  id: 'quiet-luxury',
  name: 'Quiet luxury',
  description: 'Warm greys, generous space and a deep green accent.',
  family: 'Noto Sans',
  color: {
    ink: '#2b2a28',
    muted: '#5e5a55',
    accent: '#2f5d50',
    line: '#e4dfd7',
    shade: '#f7f4ef',
    danger: '#9b2c2c',
  },
  type: {
    body: { size: 10, lineHeight: 1.5 },
    small: { size: 8.5, lineHeight: 1.45 },
    label: { size: 7.5, lineHeight: 1.4, letterSpacing: 1.4 },
    title: { size: 22, lineHeight: 1.2, letterSpacing: 1.5 },
    h2: { size: 12.5, lineHeight: 1.35, letterSpacing: 0.5 },
    strong: { size: 10, lineHeight: 1.5, bold: true },
    total: { size: 13, lineHeight: 1.35, bold: true },
    display: { size: 28, lineHeight: 1.2, letterSpacing: 1 },
  },
  space: { section: 32, gap: 20, pad: 16 },
  rule: 0.5,
  panel: 'shade',
};
