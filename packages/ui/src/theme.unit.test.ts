import { describe, expect, test } from 'bun:test';
import { parseThemeChoice, resolveTheme } from './theme';

describe('themes', () => {
  test('an explicit choice wins over the system', () => {
    expect(resolveTheme('dark', { dark: false, moreContrast: true })).toBe('dark');
    expect(resolveTheme('contrast', { dark: true, moreContrast: false })).toBe('contrast');
  });

  test('system follows contrast first, then dark mode', () => {
    expect(resolveTheme('system', { dark: true, moreContrast: true })).toBe('contrast');
    expect(resolveTheme('system', { dark: true, moreContrast: false })).toBe('dark');
    expect(resolveTheme('system', { dark: false, moreContrast: false })).toBe('light');
  });

  test('unknown stored values fall back to system', () => {
    expect(parseThemeChoice('dark')).toBe('dark');
    expect(parseThemeChoice('sepia')).toBe('system');
    expect(parseThemeChoice(null)).toBe('system');
  });
});
