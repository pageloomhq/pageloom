import type { TemplateStyle } from '../kit/style';

/** The default look: calm blue accent, shaded panels. */
export const classic: TemplateStyle = {
  id: '',
  name: 'Classic',
  description: 'Calm and familiar: blue accent, shaded panels.',
  family: 'Noto Sans',
  color: {
    ink: '#1f2933',
    muted: '#52606d',
    accent: '#1d4ed8',
    line: '#d9e2ec',
    shade: '#f0f4f8',
    danger: '#b42318',
  },
  type: {
    body: { size: 10, lineHeight: 1.4 },
    small: { size: 8.5, lineHeight: 1.35 },
    label: { size: 8, lineHeight: 1.3, bold: true, letterSpacing: 0.6 },
    title: { size: 24, lineHeight: 1.15, bold: true },
    h2: { size: 13, lineHeight: 1.3, bold: true },
    strong: { size: 10, lineHeight: 1.4, bold: true },
    total: { size: 13, lineHeight: 1.3, bold: true },
    display: { size: 30, lineHeight: 1.15, bold: true },
  },
  space: { section: 24, gap: 16, pad: 12 },
  rule: 0.75,
  panel: 'shade',
};
