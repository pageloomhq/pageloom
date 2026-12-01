import { expect, test } from 'bun:test';
import { createMemoryResources, type MemoryFont } from './memory';

const font = (id: string, change: Partial<MemoryFont> = {}): MemoryFont => ({
  id,
  family: id,
  weight: 400,
  style: 'normal',
  scripts: ['Hani'],
  data: new TextEncoder().encode(id),
  ...change,
});

test('offers the fonts of a language first, otherwise in the order given', async () => {
  const resources = await createMemoryResources([
    font('chinese', { langs: ['zh'] }),
    font('traditional', { langs: ['zh-Hant'] }),
    font('japanese', { langs: ['ja'] }),
    font('latin', { scripts: ['Latn'] }),
  ]);
  const offered = async (lang?: string) => {
    const found = await resources.fallbackFonts('Hani', { weight: 400, style: 'normal' }, lang);
    return found.map((file) => file.id);
  };
  expect(await offered()).toEqual(['chinese', 'traditional', 'japanese']);
  expect(await offered('ja-JP')).toEqual(['japanese', 'chinese', 'traditional']);
  expect(await offered('zh-hant-tw')).toEqual(['traditional', 'chinese', 'japanese']);
  expect(await offered('zh-CN')).toEqual(['chinese', 'traditional', 'japanese']);
  expect(await offered('jam')).toEqual(['chinese', 'traditional', 'japanese']);
});
