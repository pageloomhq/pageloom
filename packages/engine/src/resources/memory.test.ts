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

test('gives the nearest face of each family and says when it is another', async () => {
  const resources = await createMemoryResources([
    font('a-regular', { family: 'A' }),
    font('a-bold', { family: 'A', weight: 700 }),
    font('b-regular', { family: 'B' }),
  ]);
  const wanted = { weight: 700, style: 'normal' as const };
  const found = await resources.fallbackFonts('Hani', wanted);
  expect(found.map((file) => [file.id, file.substitute])).toEqual([
    ['a-bold', undefined],
    ['b-regular', { weight: 400, style: 'normal' }],
  ]);
  const ref = { id: 'f', family: 'B', source: 'builtin' as const };
  expect((await resources.font(ref, wanted)).substitute?.weight).toBe(400);
  await expect(resources.font({ ...ref, family: 'C' }, wanted)).rejects.toThrow('font_missing');
});

test('gives the hash of each file', async () => {
  const data = new TextEncoder().encode('abc');
  const resources = await createMemoryResources([font('f', { family: 'F', data })]);
  const ref = { id: 'x', family: 'F', source: 'builtin' as const };
  const { sha256 } = await resources.font(ref, { weight: 400, style: 'normal' });
  expect(sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('keeps every file of a face, split by language or script', async () => {
  const resources = await createMemoryResources([
    font('jp', { family: 'CJK', langs: ['ja'] }),
    font('tc', { family: 'CJK', langs: ['zh-Hant'] }),
    font('latin', { family: 'Split', scripts: ['Latn'] }),
    font('hindi', { family: 'Split', scripts: ['Deva'] }),
    font('latin-bold', { family: 'Split', weight: 700, scripts: [] }),
  ]);
  const regular = { weight: 400, style: 'normal' as const };
  const ids = async (script: string, wanted = regular, lang?: string) =>
    (await resources.fallbackFonts(script, wanted, lang)).map((file) => file.id);
  expect(await ids('Hani', regular, 'zh-Hant')).toEqual(['tc', 'jp']);
  expect(await ids('Deva')).toEqual(['hindi']);
  // The bold lists no script, but is the face asked for.
  expect(await ids('Latn', { weight: 700, style: 'normal' })).toEqual(['latin-bold']);
});
