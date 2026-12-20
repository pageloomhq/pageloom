import { describe, expect, test } from 'bun:test';
import { fullTemplate, invoice } from '../model/testing/fixtures';
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { removeBlock } from './blocks';
import type { CommandError } from './error';
import { getAt, survey } from './locate';
import {
  enableHeaderVariant,
  removeHeaderVariant,
  setHeaderDistance,
  setLineNumbers,
  setLinkToPrevious,
  setPageNumbering,
  updatePageSetup,
} from './sections';

const base = Object.freeze(structuredClone(invoice)) as TemplateDocument;
const sectionId = base.sections[0]?.id as string;

const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as CommandError).code;
  }
  return 'none';
};

describe('updatePageSetup', () => {
  test('changes size, orientation and margins and leaves the input as it was', () => {
    const before = JSON.stringify(base);
    const margins = { top: 36, right: 36, bottom: 36, left: 36 };
    const next = updatePageSetup(base, {
      section: sectionId,
      set: { size: 'Letter', orientation: 'landscape', margins },
    });
    expect(next.sections[0]?.page).toMatchObject({
      size: 'Letter',
      orientation: 'landscape',
      margins,
    });
    expect(validateTemplate(next).ok).toBe(true);
    expect(JSON.stringify(base)).toBe(before);
    // Everything else is shared, not copied.
    expect(next.sections[0]?.body).toBe(base.sections[0]?.body as never);
  });

  test('unset removes a property so its default applies', () => {
    const landscape = updatePageSetup(base, {
      section: sectionId,
      set: { orientation: 'landscape' },
    });
    const back = updatePageSetup(landscape, { section: sectionId, unset: ['orientation'] });
    expect(back.sections[0]?.page).not.toHaveProperty('orientation');
  });

  test('refuses an unknown section and invalid values', () => {
    expect(code(() => updatePageSetup(base, { section: 'nope', set: { size: 'A5' } }))).toBe(
      'command.unknown_target',
    );
    expect(
      code(() => updatePageSetup(base, { section: sectionId, set: { size: 'Huge' as never } })),
    ).toBe('command.invalid_value');
    expect(
      code(() =>
        updatePageSetup(base, {
          section: sectionId,
          set: { margins: { top: -5, right: 0, bottom: 0, left: 0 } },
        }),
      ),
    ).toBe('command.invalid_value');
  });
});

describe('removeBlock', () => {
  test('removes a block and everything in it', () => {
    const full = structuredClone(fullTemplate) as TemplateDocument;
    const found = survey(full);
    for (const [id] of found.blocks) {
      let next: TemplateDocument;
      try {
        next = removeBlock(full, { id });
      } catch (error) {
        // Only a container that needs the block refuses.
        expect((error as CommandError).code).toBe('command.invalid_position');
        continue;
      }
      expect(survey(next).blocks.has(id)).toBe(false);
      expect(validateTemplate(next).ok).toBe(true);
    }
  });

  test('removes a canvas item with its block', () => {
    const full = structuredClone(fullTemplate) as TemplateDocument;
    const found = survey(full);
    const onCanvas = [...found.blocks].find(([, location]) => location.trail.at(-1) === 'block');
    expect(onCanvas).toBeDefined();
    const [id, location] = onCanvas as [string, { trail: readonly (string | number)[] }];
    const list = location.trail.slice(0, -2);
    const before = (getAt(full, list) as unknown[]).length;
    const next = removeBlock(full, { id });
    expect((getAt(next, list) as unknown[]).length).toBe(before - 1);
  });

  test('refuses an unknown block', () => {
    expect(code(() => removeBlock(base, { id: 'nope' }))).toBe('command.unknown_target');
  });
});

const para = (id: string, text: string): Block => ({
  id,
  t: 'paragraph',
  runs: [{ r: 'text', text }],
});
const twoSections = (): TemplateDocument => ({
  ...structuredClone(base),
  sections: [
    { ...(structuredClone(base.sections[0]) as TemplateDocument['sections'][number]) },
    {
      id: 'second',
      page: { size: 'A4', margins: { top: 72, right: 72, bottom: 72, left: 72 } },
      body: [],
    },
  ],
});

describe('header and footer variants', () => {
  test('adds, replaces and removes variants, and leaves the input as it was', () => {
    const before = JSON.stringify(base);
    let next = enableHeaderVariant(base, {
      section: sectionId,
      area: 'header',
      variant: 'default',
      blocks: [para('hd', 'Head')],
    });
    next = enableHeaderVariant(next, {
      section: sectionId,
      area: 'header',
      variant: 'first',
      blocks: null,
    });
    expect(next.sections[0]?.header).toMatchObject({ default: [para('hd', 'Head')], first: null });
    // Replacing a variant may reuse the IDs of what it replaces.
    next = enableHeaderVariant(next, {
      section: sectionId,
      area: 'header',
      variant: 'default',
      blocks: [para('hd', 'Head 2')],
    });
    expect(validateTemplate(next).ok).toBe(true);
    next = removeHeaderVariant(next, { section: sectionId, area: 'header', variant: 'first' });
    expect(Object.keys(next.sections[0]?.header ?? {})).toEqual(['default']);
    next = removeHeaderVariant(next, { section: sectionId, area: 'header', variant: 'default' });
    expect(next.sections[0]?.header).toBeUndefined();
    expect(JSON.stringify(base)).toBe(before);
  });

  test('refuses taken IDs, a default of nothing and unknown sections', () => {
    const taken = survey(base).blocks.keys().next().value as string;
    const args = { section: sectionId, area: 'footer', variant: 'even' } as const;
    expect(code(() => enableHeaderVariant(base, { ...args, blocks: [para(taken, 'x')] }))).toBe(
      'command.duplicate_id',
    );
    expect(
      code(() => enableHeaderVariant(base, { ...args, variant: 'default', blocks: null })),
    ).toBe('command.invalid_value');
    expect(code(() => enableHeaderVariant(base, { ...args, section: 'nope', blocks: null }))).toBe(
      'command.unknown_target',
    );
  });

  test('sets the distance from the edge', () => {
    const next = setHeaderDistance(base, { section: sectionId, area: 'footer', distance: 20 });
    expect(next.sections[0]?.page.footerDistance).toBe(20);
    expect(
      code(() => setHeaderDistance(base, { section: sectionId, area: 'header', distance: -1 })),
    ).toBe('command.invalid_value');
  });

  test('links and unlinks a later section; linking drops its own variants', () => {
    let next = setLinkToPrevious(twoSections(), { section: 'second', link: false });
    expect(next.sections[1]?.linkToPrevious).toBe(false);
    next = enableHeaderVariant(next, {
      section: 'second',
      area: 'footer',
      variant: 'default',
      blocks: [para('f2', 'Own')],
    });
    next = setLinkToPrevious(next, { section: 'second', link: false });
    expect(next.sections[1]?.footer?.default).toHaveLength(1);
    next = setLinkToPrevious(next, { section: 'second', link: true });
    expect(next.sections[1]).not.toHaveProperty('linkToPrevious');
    expect(next.sections[1]).not.toHaveProperty('footer');
    expect(code(() => setLinkToPrevious(base, { section: sectionId, link: false }))).toBe(
      'command.invalid_value',
    );
  });
});

describe('setPageNumbering', () => {
  test('starts a section at a number, or continues the count', () => {
    let next = setPageNumbering(base, { section: sectionId, numbering: 'section', firstNumber: 5 });
    expect(next.sections[0]).toMatchObject({ numbering: 'section', firstNumber: 5 });
    next = setPageNumbering(next, { section: sectionId });
    expect(next.sections[0]).not.toHaveProperty('numbering');
    expect(next.sections[0]).not.toHaveProperty('firstNumber');
    expect(code(() => setPageNumbering(base, { section: sectionId, firstNumber: 1.5 }))).toBe(
      'command.invalid_value',
    );
  });
});

describe('setLineNumbers', () => {
  test('numbers the lines of a section, and takes the numbers off', () => {
    let next = setLineNumbers(base, { section: sectionId, lineNumbers: { every: 5 } });
    expect(next.sections[0]?.lineNumbers).toEqual({ every: 5 });
    next = setLineNumbers(next, { section: sectionId });
    expect(next.sections[0]).not.toHaveProperty('lineNumbers');
    expect(
      code(() => setLineNumbers(base, { section: sectionId, lineNumbers: { every: 0 } })),
    ).toBe('command.invalid_value');
  });
});
