// A provider held in memory, to show the interface can be implemented without fetching.
import { expect, test } from 'bun:test';
import { ERROR_CODES, type ErrorCode } from '@pageloom/core';
import type { ResourceProvider } from './resources';

const missing = (code: ErrorCode) =>
  Promise.reject(Object.assign(new Error(`${code}: ${ERROR_CODES[code]}`), { code }));

const provider: ResourceProvider = {
  font: (ref, face) =>
    ref.id === 'f1'
      ? Promise.resolve({
          id: `${ref.id}-400`,
          data: new Uint8Array(),
          ...(face.weight !== 400 && { substitute: { weight: 400, style: 'normal' as const } }),
        })
      : missing('resource.font_missing'),
  fallbackFonts: () => Promise.resolve([]),
  image: () => missing('image.not_found'),
  pdfPage: () => missing('image.not_found'),
  hash: () => 'fixed',
};

test('a provider gives the nearest face and rejects a family it does not have', async () => {
  const ref = { id: 'f1', family: 'Inter', source: 'builtin' as const };
  expect((await provider.font(ref, { weight: 400, style: 'normal' })).substitute).toBeUndefined();
  const bold = await provider.font(ref, { weight: 700, style: 'normal' });
  expect(bold.substitute?.weight).toBe(400);
  await expect(
    provider.font({ ...ref, id: 'f2' }, { weight: 400, style: 'normal' }),
  ).rejects.toThrow('resource.font_missing');
});
