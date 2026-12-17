import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import { unzipSync } from 'fflate';
import { entryNames, RecordError, renderBulk } from './bulk';

const template = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);

const records = [{ number: 'A-1' }, { number: 'A-2' }, { number: 'A-1' }];

async function inTemp<T>(run: (path: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'bulk-'));
  try {
    return await run(join(dir, 'out'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const request = { template, profile: '2', now: new Date('2026-12-17T00:00:00Z'), maxPages: 5 };

describe('entryNames', () => {
  it('names entries by a field, safely and uniquely, or numbers them', () => {
    expect(entryNames(records, 'number')).toEqual(['A-1.pdf', 'A-2.pdf', 'A-1-2.pdf']);
    expect(entryNames([{ n: '../x' }, {}], 'n')).toEqual(['-x.pdf', '2.pdf']);
    expect(entryNames(Array.from({ length: 10 }, () => ({})))[0]).toBe('01.pdf');
  });
});

describe('renderBulk', () => {
  it('writes one PDF per record into a zip', async () => {
    await inTemp(async (path) => {
      const progress: number[] = [];
      const result = await renderBulk(path, {
        ...request,
        records,
        output: 'zip',
        nameField: 'number',
        onProgress: (done) => void progress.push(done),
      });
      expect(result.pages).toBe(3);
      expect(progress).toEqual([1, 2, 3]);
      const bytes = await Bun.file(path).bytes();
      expect(result.bytes).toBe(bytes.length);
      const entries = unzipSync(bytes);
      expect(Object.keys(entries)).toEqual(['A-1.pdf', 'A-2.pdf', 'A-1-2.pdf']);
      for (const pdf of Object.values(entries)) {
        expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-');
      }
    });
  });

  it('merges every record into one PDF', async () => {
    await inTemp(async (path) => {
      const result = await renderBulk(path, { ...request, records, output: 'merged' });
      expect(result.pages).toBe(3);
      const bytes = await Bun.file(path).bytes();
      expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');
    });
  });

  it('names the record that cannot be rendered', async () => {
    await inTemp(async (path) => {
      const error = await renderBulk(path, {
        ...request,
        maxPages: 0,
        records,
        output: 'zip',
      }).catch((e) => e);
      expect(error).toBeInstanceOf(RecordError);
      expect(error.record).toBe(0);
      expect(error.error.errors[0].code).toBe('render.page_limit');
    });
  });
});
