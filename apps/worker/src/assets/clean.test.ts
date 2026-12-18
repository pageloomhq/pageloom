// The cleaning pipeline against the image corpus (images design, section 10; adr/0142).
import { describe, expect, it } from 'bun:test';
import { decodePng, imageInfo } from '@pageloom/pdf';
import { AssetError, cleanImage } from './clean';
import { orientation } from './jpeg';

const corpus = new URL('../../test-files/assets/', import.meta.url);
const printFiles = new URL('../../../../packages/print-images/test-files/', import.meta.url);
const read = async (name: string, base = corpus) =>
  new Uint8Array(await Bun.file(new URL(name, base)).arrayBuffer());
const latin = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

async function refused(name: string): Promise<string> {
  try {
    await cleanImage(await read(name));
  } catch (error) {
    expect(error).toBeInstanceOf(AssetError);
    return (error as AssetError).code;
  }
  throw new Error(`${name} was accepted`);
}

describe('cleanImage', () => {
  it('turns an EXIF-rotated photo upright and drops its GPS and camera data', async () => {
    const file = await read('rotated-gps.jpg');
    expect(orientation(file)).toBe(6);
    expect(latin(file)).toContain('TestCam');
    const clean = await cleanImage(file);
    expect(clean).toMatchObject({ format: 'jpeg', width: 20, height: 40, hasAlpha: false });
    expect(orientation(clean.data)).toBe(1);
    expect(latin(clean.data)).not.toContain('Exif');
    expect(latin(clean.data)).not.toContain('TestCam');
  });

  it('keeps an upright JPEG byte for byte but for its metadata', async () => {
    const file = await read('plain.jpg');
    expect(latin(file)).toContain('secret comment');
    const clean = await cleanImage(file);
    expect(clean).toMatchObject({ format: 'jpeg', width: 30, height: 20 });
    expect(latin(clean.data)).not.toContain('secret comment');
    // Same scan data: the end of the file is unchanged.
    expect(clean.data.subarray(-200)).toEqual(file.subarray(-200));
    const progressive = await cleanImage(await read('progressive.jpg'));
    expect(progressive).toMatchObject({ format: 'jpeg', width: 64, height: 48 });
  });

  it('makes CMYK JPEGs sRGB', async () => {
    const clean = await cleanImage(await read('cmyk.jpg'));
    expect(clean.format).toBe('jpeg');
    expect(imageInfo(clean.data).channels).toBe(3);
  });

  it('normalizes PNGs to 8 bits, no interlacing, no text, keeping transparency', async () => {
    for (const name of ['grey16.png', 'palette.png', 'interlaced.png', 'text.png']) {
      const clean = await cleanImage(await read(name));
      expect(clean.format).toBe('png');
      expect(clean.hasAlpha).toBe(false);
      expect(decodePng(clean.data).width).toBe(clean.width);
      expect(latin(clean.data)).not.toContain('tEXt');
    }
    const clean = await cleanImage(await read('transparent.png'));
    expect(clean).toMatchObject({ format: 'png', hasAlpha: true, width: 20, height: 20 });
    expect(decodePng(clean.data).alpha?.[0]).toBe(100);
  });

  it('converts other formats: lossy and opaque to JPEG, else PNG', async () => {
    const cases: [string, 'jpeg' | 'png'][] = [
      ['lossy.webp', 'jpeg'],
      ['lossless.webp', 'png'],
      // This AVIF has transparency, so it stays lossless.
      ['plain.avif', 'png'],
      ['lzw.tif', 'png'],
      ['rgb24.bmp', 'png'],
      ['alpha-v4.bmp', 'png'],
      ['plain.gif', 'png'],
    ];
    for (const [name, format] of cases) {
      const clean = await cleanImage(await read(name, printFiles));
      expect([name, clean.format]).toEqual([name, format]);
    }
  });

  it('makes a WebP thumbnail of at most 256 pixels', async () => {
    const clean = await cleanImage(await read('large.gif', printFiles));
    expect(latin(clean.thumbnail.subarray(8, 12))).toBe('WEBP');
    expect(clean.thumbnail.length).toBeLessThan(clean.data.length + 10_000);
  });

  it('refuses bombs, damaged files, web pages and unsupported types with their codes', async () => {
    expect(await refused('bomb.png')).toBe('image_too_large');
    expect(await refused('truncated.jpg')).toBe('image_corrupt');
    expect(await refused('page.html')).toBe('not_an_image');
    expect(await refused('drawing.svg')).toBe('image_unsupported');
  });
});
