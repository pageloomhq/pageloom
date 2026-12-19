// Themes (build item 4.1): light, dark and high contrast, or follow the system. The choice is kept in
// localStorage and set as `data-theme` on <html>; tokens.css does the rest.
export const THEMES = ['system', 'light', 'dark', 'contrast'] as const;
export type ThemeChoice = (typeof THEMES)[number];
export type Theme = Exclude<ThemeChoice, 'system'>;

export const THEME_STORAGE_KEY = 'pageloom.theme';

export interface SystemPreferences {
  dark: boolean;
  moreContrast: boolean;
}

/** The theme to show for a choice: `system` follows the operating system's contrast, then dark mode. */
export function resolveTheme(choice: ThemeChoice, system: SystemPreferences): Theme {
  if (choice !== 'system') return choice;
  if (system.moreContrast) return 'contrast';
  return system.dark ? 'dark' : 'light';
}

/** A stored value, or `system` for anything else (an old or hand-edited value). */
export function parseThemeChoice(value: string | null | undefined): ThemeChoice {
  return THEMES.includes(value as ThemeChoice) ? (value as ThemeChoice) : 'system';
}
