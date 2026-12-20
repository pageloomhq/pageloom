import type { TemplateStyle } from '../kit/style';

/** Swiss: black and red, a strict type scale, lines instead of boxes. */
export const swiss: TemplateStyle = {
  id: 'swiss',
  name: 'Swiss',
  description: 'Black and red, a strict type scale, lines instead of boxes.',
  family: 'Noto Sans',
  color: {
    ink: '#111111',
    muted: '#4d4d4d',
    accent: '#c8102e',
    line: '#111111',
    shade: '#f2f2f2',
    danger: '#c8102e',
  },
  type: {
    body: { size: 9.5, lineHeight: 1.35 },
    small: { size: 8, lineHeight: 1.3 },
    label: { size: 7.5, lineHeight: 1.3, bold: true, letterSpacing: 1 },
    title: { size: 28, lineHeight: 1.05, bold: true, letterSpacing: -0.5 },
    h2: { size: 12, lineHeight: 1.25, bold: true },
    strong: { size: 9.5, lineHeight: 1.35, bold: true },
    total: { size: 14, lineHeight: 1.2, bold: true },
    display: { size: 34, lineHeight: 1.05, bold: true, letterSpacing: -0.5 },
  },
  space: { section: 28, gap: 18, pad: 10 },
  rule: 1,
  panel: 'line',
};
