// Cleaning on a limited thread (adr/0143).
import { describe, expect, it } from 'bun:test';
import { AssetError } from './clean';
import { createCleaner } from './cleaner';

const read = async (name: string) =>
  new Uint8Array(
    await Bun.file(new URL(`../../test-files/assets/${name}`, import.meta.url)).arrayBuffer(),
  );

describe('createCleaner', () => {
  it('cleans on its thread and passes refusals back with their codes', async () => {
    const cleaner = createCleaner();
    const clean = await cleaner.clean(await read('rotated-gps.jpg'));
    expect(clean).toMatchObject({ format: 'jpeg', width: 20, height: 40 });
    const refused = await cleaner.clean(await read('page.html')).catch((error) => error);
    expect(refused).toBeInstanceOf(AssetError);
    expect(refused.code).toBe('not_an_image');
  });

  it('stops an image that takes too long and keeps working after', async () => {
    const cleaner = createCleaner({ timeoutMs: 1 });
    const late = await cleaner.clean(await read('progressive.jpg')).catch((error) => error);
    expect(late.code).toBe('image_timeout');
    const patient = createCleaner({ timeoutMs: 10_000 });
    expect((await patient.clean(await read('plain.jpg'))).format).toBe('jpeg');
  });
});
