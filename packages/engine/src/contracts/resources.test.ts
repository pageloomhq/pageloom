// A provider held in memory, to show the interface can be implemented without fetching.
import { expect, test } from 'bun:test';
import { ERROR_CODES, type ErrorCode } from '@pageloom/core';
import type { ResourceProvider } from './resources';

const missing = (code: ErrorCode) => Promise.reject(new Error(`${code}: ${ERROR_CODES[code]}`));

const provider: ResourceProvider = {
  font: (ref, face) =>
    ref.id === 'f1' && face.weight === 400
      ? Promise.resolve({ id: `${ref.id}-${face.weight}`, data: new Uint8Array() })
      : missing('resource.font_missing'),
  fallbackFonts: () => Promise.resolve([]),
  image: () => missing('image.not_found'),
  pdfPage: () => missing('image.not_found'),
  hash: () => 'fixed',
};

test('a provider chooses a face and rejects what it does not have', async () => {
  const ref = { id: 'f1', family: 'Inter', source: 'builtin' as const };
  expect((await provider.font(ref, { weight: 400, style: 'normal' })).id).toBe('f1-400');
  expect(provider.font(ref, { weight: 700, style: 'normal' })).rejects.toThrow(
    'resource.font_missing',
  );
});
