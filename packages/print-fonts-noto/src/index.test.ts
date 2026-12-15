import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { NOTO_FACES } from './index';
import { notoFontsFromDisk } from './server';

const manifest: {
  file: string;
  family: string;
  weight: number;
  style: string;
  scripts: string[];
  sha256: string;
}[] = await Bun.file(join(import.meta.dir, '../../../assets/fonts/manifest.json')).json();

test('the faces mirror the font manifest', () => {
  expect(NOTO_FACES as unknown).toEqual(
    manifest.map(({ file, family, weight, style, scripts, sha256 }) => ({
      file,
      family,
      weight,
      style,
      scripts,
      sha256,
    })),
  );
});

test('files load from disk and match their hashes', async () => {
  const fonts = notoFontsFromDisk();
  const face = NOTO_FACES.find((f) => f.file === 'NotoSansThai-Regular.ttf');
  if (!face) throw new Error('no Thai face');
  const data = await fonts.load(face);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice()));
  expect(Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')).toBe(face.sha256);
});
