import { describe, expect, test } from 'bun:test';
import * as build from '../builder';
import type { Run } from '../model/types';
import { validateTemplate } from '../model/validate';
import { setRuby } from './inline';

const doc = build.template([
  build.section([
    build.paragraph(
      [
        { r: 'text', text: 'Visit ' },
        { r: 'text', text: '東京', marks: { bold: true } },
        { r: 'text', text: ' soon' },
      ],
      { id: 'p' },
    ),
  ]),
]);
const runsOf = (t: typeof doc) => (t.sections[0]!.body[0] as { runs: Run[] }).runs;
const target = { block: 'p' };

describe('ruby (adr/0226)', () => {
  test('puts ruby over plain text, changes it and takes it off again', () => {
    const on = setRuby(doc, { target, from: 6, to: 8, text: 'とうきょう' });
    expect(validateTemplate(on).ok).toBe(true);
    expect(runsOf(on)[1]).toEqual({
      r: 'ruby',
      base: '東京',
      text: 'とうきょう',
      marks: { bold: true },
    });
    // The ruby run counts as one character.
    const changed = setRuby(on, { target, from: 6, to: 7, text: 'Tokyo' });
    expect((runsOf(changed)[1] as { text: string }).text).toBe('Tokyo');
    const off = setRuby(changed, { target, from: 6, to: 7, text: null });
    expect(runsOf(off)).toEqual(runsOf(doc));
  });

  test('refuses an empty annotation, an empty range and a range holding more than text', () => {
    expect(() => setRuby(doc, { target, from: 6, to: 8, text: '' })).toThrow();
    expect(() => setRuby(doc, { target, from: 6, to: 6, text: 'x' })).toThrow();
    expect(() => setRuby(doc, { target, from: 0, to: 3, text: null })).toThrow();
    const on = setRuby(doc, { target, from: 6, to: 8, text: 'x' });
    expect(() => setRuby(on, { target, from: 5, to: 7, text: 'y' })).toThrow();
  });
});
