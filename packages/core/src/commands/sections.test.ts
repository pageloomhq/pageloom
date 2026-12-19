import { describe, expect, test } from 'bun:test';
import { fullTemplate, invoice } from '../model/testing/fixtures';
import type { TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { removeBlock } from './blocks';
import type { CommandError } from './error';
import { getAt, survey } from './locate';
import { updatePageSetup } from './sections';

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
