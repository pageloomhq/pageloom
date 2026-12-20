import { t } from '../i18n';

/** A style's name as the menu shows it: the built-in styles in the studio's language, own styles as named. */
export function styleName(style: string): string {
  const level = /^Heading ([1-6])$/.exec(style)?.[1];
  if (level) return t('ed.format.headingN', 'Heading {level}', { level });
  const names: Record<string, string> = {
    Normal: t('ed.format.normal', 'Normal'),
    Title: t('ed.format.title', 'Title'),
    Subtitle: t('ed.format.subtitle', 'Subtitle'),
    Quote: t('ed.format.quote', 'Quote'),
  };
  return names[style] ?? style;
}
