import { afterAll, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareRasters, TILE } from './compare';
import { approveCase, checkCase, orphanedCases } from './golden';
import { decodePng, downsample, encodePng, type Raster } from './image';
import { rasterizePdf } from './raster';

const dir = mkdtempSync(join(tmpdir(), 'pageloom-golden-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function image(width = 40, height = 20, marks: [number, number][] = []): Raster {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const [x, y] of marks) data.set([0, 0, 0], (y * width + x) * 4);
  return { width, height, data };
}

let cases = 0;
const paths = () => {
  cases++;
  return { root: join(dir, `root-${cases}`), output: join(dir, `out-${cases}`) };
};

describe('images', () => {
  test('survive being written as PNG', () => {
    const original = image(7, 5, [[2, 3]]);
    original.data.set([200, 100, 50], 4);
    expect(decodePng(encodePng(original))).toEqual(original);
  });
});

describe('downsample', () => {
  test('averages squares of pixels and drops what is left over', () => {
    const small = downsample(image(5, 3, [[0, 0]]), 2);
    expect(small).toMatchObject({ width: 2, height: 1 });
    expect([...small.data]).toEqual([191, 191, 191, 255, 255, 255, 255, 255]);
    expect(() => downsample(image(), 0)).toThrow('factor');
  });
});

describe('compareRasters', () => {
  test('finds no difference between equal images', () => {
    expect(compareRasters(image(), image())).toMatchObject({ differing: 0, worstTile: 0 });
  });

  test('counts a difference that straddles tiles as one', () => {
    const around: [number, number][] = [
      [15, 15],
      [16, 15],
      [15, 16],
      [16, 16],
    ];
    expect(compareRasters(image(40, 40), image(40, 40, around)).worstTile).toBe(4);
  });

  test('counts changed pixels and the most in one tile', () => {
    const changed = image(40, 20, [
      [1, 1],
      [2, 1],
      [30, 18],
    ]);
    expect(compareRasters(image(), changed)).toMatchObject({ differing: 3, worstTile: 2 });
  });

  test('treats a different size as entirely different', () => {
    const result = compareRasters(image(40, 20), image(40, 21));
    expect(result).toEqual({ differing: 840, worstTile: TILE * TILE, worstColour: 255 });
  });

  test('finds a slightly wrong colour that the pixel threshold lets through', () => {
    const shade = image();
    for (let at = 0; at < shade.data.length; at += 4) shade.data.set([250, 250, 250], at);
    const result = compareRasters(image(), shade, { threshold: 0.3 });
    expect(result).toMatchObject({ differing: 0, worstColour: 5 });
  });
});

describe('golden cases', () => {
  test('reports a page that has no snapshot', () => {
    const where = paths();
    const result = checkCase('new', [image()], where);
    expect(result.passed).toBe(false);
    expect(result.pages[0]?.status).toBe('missing');
    expect(existsSync(result.pages[0]?.actual ?? '')).toBe(true);
  });

  test('fails a case that rendered no pages', () => {
    expect(() => checkCase('a', [], paths())).toThrow('no pages');
  });

  test('passes after approval and removes old failure images', () => {
    const where = paths();
    checkCase('a', [image()], where);
    approveCase('a', [image()], where.root);
    expect(checkCase('a', [image()], where).passed).toBe(true);
    expect(existsSync(join(where.output, 'a'))).toBe(false);
  });

  test('reports one changed pixel with a diff image', () => {
    const where = paths();
    approveCase('a', [image()], where.root);
    const [page] = checkCase('a', [image(40, 20, [[5, 5]])], where).pages;
    expect(page).toMatchObject({ status: 'changed', differing: 1 });
    expect(decodePng(readFileSync(page?.diff ?? '')).width).toBe(40);
  });

  test('reports pages that were added or have gone', () => {
    const where = paths();
    approveCase('a', [image(), image()], where.root);
    expect(checkCase('a', [image()], where).pages[1]).toEqual({ page: 2, status: 'extra' });
    const added = checkCase('a', [image(), image(), image()], where);
    expect(added.pages[2]?.status).toBe('missing');
  });

  test('finds approved snapshots that no case checks', () => {
    const where = paths();
    approveCase('kept', [image()], where.root);
    approveCase('removed', [image()], where.root);
    mkdirSync(join(where.root, 'data-only'), { recursive: true });
    expect(orphanedCases(where.root, ['kept'])).toEqual(['removed']);
    expect(orphanedCases(join(where.root, 'none'), [])).toEqual([]);
  });

  test('approves only the named case and drops its old pages', () => {
    const where = paths();
    approveCase('a', [image(), image()], where.root);
    approveCase('b', [image()], where.root);
    approveCase('a', [image()], where.root);
    expect(readdirSync(join(where.root, 'a/snapshots'))).toEqual(['page-1.png']);
    expect(readdirSync(where.root).sort()).toEqual(['a', 'b']);
  });

  test('fails on a snapshot that is not an image', () => {
    const where = paths();
    const [path] = approveCase('a', [image()], where.root);
    writeFileSync(path ?? '', 'not a png');
    expect(() => checkCase('a', [image()], where)).toThrow();
  });

  test('rejects names that leave the folder, and empty approvals', () => {
    const where = paths();
    for (const name of ['', '..', '.hidden', 'a/b', 'a\\b']) {
      expect(() => approveCase(name, [image()], where.root)).toThrow('invalid');
      expect(() => checkCase(name, [image()], where)).toThrow('invalid');
    }
    expect(() => approveCase('a', [], where.root)).toThrow('no pages');
  });
});

describe('rasterizePdf', () => {
  // A 20 by 10 point page with a black square in its top-left corner.
  function squarePdf(): Uint8Array {
    const content = '0 g 0 5 5 5 re f';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 20 10] /Contents 4 0 R >>',
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ];
    let file = '%PDF-1.7\n';
    const offsets = objects.map((body, i) => {
      const offset = file.length;
      file += `${i + 1} 0 obj\n${body}\nendobj\n`;
      return `${String(offset).padStart(10, '0')} 00000 n \n`;
    });
    const xref = file.length;
    file += `xref\n0 5\n0000000000 65535 f \n${offsets.join('')}`;
    file += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new TextEncoder().encode(file);
  }
  const pdf = squarePdf();

  test('draws pages from the top-left on white', () => {
    const [page] = rasterizePdf(pdf);
    expect(page).toMatchObject({ width: 40, height: 20, size: { width: 20, height: 10 } });
    const pixel = (x: number, y: number) => [
      ...(page?.data.slice((y * 40 + x) * 4).slice(0, 4) ?? []),
    ];
    expect(pixel(2, 2)).toEqual([0, 0, 0, 255]);
    expect(pixel(30, 15)).toEqual([255, 255, 255, 255]);
  });

  test('rejects a damaged file that mupdf could repair', () => {
    const text = new TextDecoder().decode(pdf);
    const damaged = [
      text.replace(/startxref\n\d+/, 'startxref\n7'),
      text.slice(0, text.indexOf('xref\n')),
      // The same width, so every offset stays right.
      text.replace('/Length 16', '/Length 3 '),
    ];
    for (const file of damaged) {
      expect(file).not.toBe(text);
      expect(() => rasterizePdf(new TextEncoder().encode(file))).toThrow('mupdf rejects');
    }
    expect(rasterizePdf(pdf)).toHaveLength(1);
  });

  test('gives the same pixels every time', () => {
    expect(rasterizePdf(pdf)).toEqual(rasterizePdf(pdf));
  });
});
