import { describe, expect, test } from 'bun:test';
import type { FontRef } from '@pageloom/core';
import type { ResourceProvider } from '@pageloom/engine';
import { styleSummary } from '../editor/font-catalog';
import { createLazyFonts } from './font-provider';

const base = {
  font: async (ref: FontRef) => ({ id: `base:${ref.family}`, data: new Uint8Array([0]) }),
} as unknown as ResourceProvider;

const face = (id: string, family: string, weight = 400, style: 'normal' | 'italic' = 'normal') => ({
  id,
  family,
  weight,
  style,
  url: `/f/${id}`,
});

describe('fonts loaded on first use', () => {
  test('a face not loaded yet stands in with the body font, then loads', async () => {
    const asked: string[] = [];
    const fonts = createLazyFonts(async (wanted) => {
      asked.push(wanted.id);
      if (wanted.id === 'broken') throw new Error('404');
      return new Uint8Array([1, 2, 3]);
    }, 'Noto Sans');
    fonts.setCatalog([face('lora', 'Lora'), face('lora-b', 'Lora', 700), face('broken', 'Gone')]);
    const provider = fonts.provider(base);
    const ref = { id: 'l', family: 'Lora', source: 'workspace' } as const;

    const first = await provider.font(ref, { weight: 700, style: 'normal' });
    expect(first.id).toBe('base:Noto Sans');
    expect(asked).toEqual(['lora-b']);
    expect(await fonts.settled()).toBe(true);

    const second = await provider.font(ref, { weight: 700, style: 'normal' });
    expect(second).toMatchObject({ id: 'lora-b', data: new Uint8Array([1, 2, 3]) });
    expect(second.substitute).toBeUndefined();
    // Italic asked, bold loaded: the nearest loaded face, marked as standing in.
    const italic = await provider.font(ref, { weight: 700, style: 'italic' });
    expect(italic).toMatchObject({ id: 'lora-b', substitute: { weight: 700, style: 'normal' } });

    await provider.font(
      { id: 'g', family: 'Gone', source: 'workspace' },
      { weight: 400, style: 'normal' },
    );
    expect(await fonts.settled()).toBe(false);
    expect(fonts.failed()).toEqual(['Gone']);
    // A family the catalog lacks never loads anything.
    await provider.font(
      { id: 'u', family: 'Unknown', source: 'workspace' },
      { weight: 400, style: 'normal' },
    );
    expect(asked).toEqual(['lora-b', 'broken']);
  });

  test('style summaries', () => {
    expect(styleSummary([{ weight: 400, style: 'normal' }])).toBe('Regular only');
    expect(styleSummary([{ weight: 700, style: 'normal' }])).toBe('Bold');
    expect(
      styleSummary([
        { weight: 700, style: 'normal' },
        { weight: 400, style: 'italic' },
      ]),
    ).toBe('Bold, italic');
  });
});

test('the studio serves every bundled face', async () => {
  const { NOTO_FACES } = await import('@pageloom/print-fonts-noto');
  const { STUDIO_FONTS } = await import('./fonts');
  expect([...STUDIO_FONTS].sort()).toEqual(NOTO_FACES.map((face) => face.file).sort());
});

test('a math font is waited for; other scripts load in the background', async () => {
  const fonts = createLazyFonts(async () => new Uint8Array([7]), 'Noto Sans');
  fonts.setCatalog([
    { ...face('math', 'Noto Sans Math'), scripts: ['Zmth'] },
    { ...face('arab', 'Noto Sans Arabic'), scripts: ['Arab'] },
  ]);
  const provider = fonts.provider({
    ...base,
    fallbackFonts: async () => [],
  } as unknown as ResourceProvider);
  const normal = { weight: 400, style: 'normal' } as const;
  expect((await provider.fallbackFonts('Zmth', normal)).map((f) => f.id)).toEqual(['math']);
  expect(await provider.fallbackFonts('Arab', normal)).toEqual([]);
  const before = fonts.loadedCount();
  await fonts.settled();
  // A second layout that waits after the first one sees nothing loading, but the count moved on.
  expect(await fonts.settled()).toBe(false);
  expect(fonts.loadedCount()).toBeGreaterThan(before);
  expect((await provider.fallbackFonts('Arab', normal)).map((f) => f.id)).toEqual(['arab']);
});
