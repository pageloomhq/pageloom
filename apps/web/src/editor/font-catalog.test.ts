import { describe, expect, it } from 'bun:test';
import { faceName, libraryFaces, styleKey, styleSummary } from './font-catalog';

describe('font catalog', () => {
  it('names faces as people do and as the API does', () => {
    expect(faceName({ weight: 400, style: 'normal' })).toBe('Regular');
    expect(faceName({ weight: 400, style: 'italic' })).toBe('Italic');
    expect(faceName({ weight: 700, style: 'italic' })).toBe('Bold italic');
    expect(faceName({ weight: 350, style: 'normal' })).toBe('350');
    expect(styleKey({ weight: 700, style: 'italic' })).toBe('700italic');
    expect(styleKey({ weight: 400, style: 'normal' })).toBe('400');
  });

  it('reads library styles back into the same keys', () => {
    const faces = libraryFaces(['400', '400italic', '700']);
    expect(faces.map(styleKey)).toEqual(['400', '400italic', '700']);
    expect(styleSummary(faces)).toBe('Bold, italic');
  });
});
