import { describe, expect, test } from 'bun:test';
import { build } from '@pageloom/core';
import type { PageInfo } from '../engine/protocol';
import { hitBlock, pageMargins } from './geometry';

const page = (section: number): PageInfo => ({
  width: 600,
  height: 800,
  section,
  boxes: [],
  texts: [],
});

describe('page geometry', () => {
  test('first-page margins and mirrored pages', () => {
    const template = build.template([
      build.section([], {
        page: {
          size: 'A4',
          margins: { top: 10, right: 20, bottom: 30, left: 40 },
          firstPageMargins: { top: 100 },
          mirrored: true,
        },
      }),
    ]);
    const pages = [page(0), page(0), page(0)];
    expect(pageMargins(template, pages, 0)).toEqual({ top: 100, right: 20, bottom: 30, left: 40 });
    expect(pageMargins(template, pages, 1)).toEqual({ top: 10, right: 40, bottom: 30, left: 20 });
    expect(pageMargins(template, pages, 2)).toEqual({ top: 10, right: 20, bottom: 30, left: 40 });
  });

  test('hit testing picks the innermost block, or the preferred canvas item', () => {
    const boxes = [
      { id: 'cv', x: 0, y: 0, width: 500, height: 500 },
      { id: 'item', x: 10, y: 10, width: 100, height: 100 },
      { id: 'item:line', x: 10, y: 10, width: 100, height: 10 },
      { id: 'inner', x: 20, y: 20, width: 10, height: 10 },
    ];
    const blocks = new Set(['cv', 'item', 'inner']);
    expect(hitBlock(boxes, 25, 25, blocks)).toBe('inner');
    expect(hitBlock(boxes, 25, 25, blocks, new Set(['item']))).toBe('item');
    expect(hitBlock(boxes, 400, 400, blocks)).toBe('cv');
    expect(hitBlock(boxes, 900, 900, blocks)).toBeNull();
    // Overlapping canvas items: the one painted last is on top.
    const over = [...boxes, { id: 'top', x: 50, y: 50, width: 100, height: 100 }];
    const items = new Set(['item', 'top']);
    expect(hitBlock(over, 60, 60, new Set([...blocks, 'top']), items)).toBe('top');
  });
});
