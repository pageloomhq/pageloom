import { describe, expect, test } from 'bun:test';
import { lintTemplate } from '../lint/linter';
import type { TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import { setPdfOutput } from './output';

const doc = (): TemplateDocument => ({
  formatVersion: 2,
  language: 'en',
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [{ id: 'p', t: 'paragraph', runs: [{ r: 'text', text: 'Hello' }] }],
    },
  ],
});

describe('setPdfOutput (adr/0228)', () => {
  test('turns PDF/UA on with a title, and off again', () => {
    const on = setPdfOutput(doc(), { title: '  Receipt ', pdfUA: true });
    expect(on.title).toBe('Receipt');
    expect(on.pdfUA).toBe('1');
    expect(validateTemplate(on).ok).toBe(true);
    const off = setPdfOutput(on, { pdfUA: false });
    expect(off.pdfUA).toBeUndefined();
    expect(off.title).toBe('Receipt');
    expect(setPdfOutput(off, { title: '' }).title).toBeUndefined();
  });

  test('an accessible file keeps its title', () => {
    expect(() => setPdfOutput(doc(), { pdfUA: true })).toThrow(CommandError);
    const on = setPdfOutput(doc(), { title: 'Receipt', pdfUA: true });
    expect(() => setPdfOutput(on, { title: null })).toThrow(CommandError);
  });

  test('the schema refuses other values, and lint asks for a language', () => {
    expect(validateTemplate({ ...doc(), pdfUA: '2' }).ok).toBe(false);
    const { language: _, ...unnamed } = setPdfOutput(doc(), { title: 'R', pdfUA: true });
    expect(lintTemplate(unnamed).map((issue) => issue.code)).toContain('lint.accessible_pdf');
    expect(lintTemplate({ ...unnamed, languageFrom: 'lang' }).map((i) => i.code)).not.toContain(
      'lint.accessible_pdf',
    );
  });
});
