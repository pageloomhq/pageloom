// The template side of the preparation stage, without a database (adr/0143).
import { describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { scanTemplate } from '../src/common/prepare';

describe('scanTemplate', () => {
  it('finds linked images, bound fields and maxDpi caps, and takes maxDpi out', () => {
    const template = build.template(
      [
        build.section([
          build.image({ kind: 'url', url: 'https://cdn.example.com/logo.png' }, { maxDpi: 144 }),
          build.image({ kind: 'binding', path: 'items.photo' }, { maxDpi: 72 }),
          build.image({ kind: 'asset', assetId: 'a1' }, { maxDpi: 300 }),
        ]),
      ],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    );
    const scan = scanTemplate(template);
    expect([...scan.urls]).toEqual(['https://cdn.example.com/logo.png']);
    expect([...scan.boundFields]).toEqual(['photo']);
    // The A4 body is 595.28 - 2 * 56.69 = 481.9 points, 6.69 inches.
    expect(scan.fieldCaps.get('photo')).toBe(482);
    expect(scan.assetCaps.get('url:https://cdn.example.com/logo.png')).toBe(964);
    expect(scan.assetCaps.get('a1')).toBe(2008);
    expect(JSON.stringify(scan.template)).not.toContain('maxDpi');
  });
});
