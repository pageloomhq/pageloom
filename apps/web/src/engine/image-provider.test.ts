import { describe, expect, test } from 'bun:test';
import { createMemoryResources } from '@pageloom/engine';
import { createLazyImages } from './image-provider';

/** A 4 by 2 pixel grey PNG. */
async function png(width: number, height: number): Promise<Uint8Array> {
  const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (name: string, body: ArrayLike<number>) => [
    ...word(body.length),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...Array.from(body),
    ...word(0),
  ];
  const packed = new Blob([new Uint8Array(height * (width + 1))])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(width), ...word(height), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', new Uint8Array(await new Response(packed).arrayBuffer())),
    ...chunk('IEND', []),
  ]);
}

describe('pictures in the preview', () => {
  test('an asset loads once from the workspace; a missing one shows a grey stand-in', async () => {
    const asked: string[] = [];
    const file = await png(4, 2);
    const images = createLazyImages(async (url) => {
      asked.push(url);
      if (url.includes('gone')) throw new Error('404');
      return file;
    });
    const base = await createMemoryResources([], []);
    expect(images.setBase('/v1/workspaces/w/assets')).toBe(true);
    expect(images.setBase('/v1/workspaces/w/assets')).toBe(false);
    const provider = images.provider(base);
    const first = await provider.image({ kind: 'asset', assetId: 'a1' });
    await provider.image({ kind: 'asset', assetId: 'a1' });
    expect(first).toMatchObject({ assetId: 'a1', format: 'png', width: 4, height: 2 });
    expect(asked).toEqual(['/v1/workspaces/w/assets/a1/content']);
    const gone = await provider.image({ kind: 'asset', assetId: 'gone' });
    expect(gone).toMatchObject({ format: 'png', width: 160, height: 120 });
    // A kept-linked picture loads through the api; one it refuses shows the stand-in.
    const link = await provider.image({ kind: 'url', url: 'https://example.com/a.png' });
    expect(link).toMatchObject({ width: 4, height: 2 });
    expect(asked).toContain(
      `/v1/workspaces/w/assets/linked?url=${encodeURIComponent('https://example.com/a.png')}`,
    );
    const page = await provider.image({ kind: 'url', url: 'https://example.com/gone' });
    expect(page).toMatchObject({ width: 160, height: 120 });
    // Another workspace: files load again, and layouts cached before are not reused.
    const before = provider.hash();
    images.setBase('/v1/workspaces/v/assets');
    expect(images.provider(base).hash()).not.toBe(before);
  });
});
