// Templates as code (adr/0165): every layout with every style, layouts that name only style tokens.
import { describe, expect, it } from 'bun:test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LAYOUTS, STYLES, starterById, starters } from './index';

describe('starters as code', () => {
  it('make every layout in every style, with unique IDs', () => {
    const list = starters();
    expect(list).toHaveLength(LAYOUTS.length * STYLES.length);
    const ids = list.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(starterById('invoice')?.style).toBe('Classic');
    expect(starterById('invoice-swiss')?.layout).toBe('invoice');
  });

  it('give each template its extra sample sets', () => {
    const sets = starterById('invoice-quiet-luxury')?.template.sampleSets?.map((s) => s.id);
    expect(sets).toEqual(['long', 'rtl']);
  });

  it('write no raw colours in layouts', async () => {
    const dir = join(import.meta.dir, 'layouts');
    for (const file of await readdir(dir)) {
      const text = await readFile(join(dir, file), 'utf8');
      expect({ file, colours: text.match(/#[0-9a-f]{3,8}\b/gi) ?? [] }).toEqual({
        file,
        colours: [],
      });
    }
  });
});
