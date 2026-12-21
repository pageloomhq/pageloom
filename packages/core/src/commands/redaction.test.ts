import { describe, expect, test } from 'bun:test';
import * as build from '../builder';
import { validateTemplate } from '../model/validate';
import { redactionLabels, redactTemplate } from './redaction';

const template = build.template(
  [
    build.section([
      build.paragraph([
        { r: 'text', text: 'Name: ' },
        { r: 'field', path: 'name', marks: { redact: 'pii', bold: true } },
        { r: 'text', text: ' Salary: ' },
        { r: 'field', path: 'salary', marks: { redact: 'pay' } },
      ]),
    ]),
  ],
  { styles: { quiet: { italic: true } } },
);

describe('redaction', () => {
  test('the mark is part of the model', () => {
    expect(validateTemplate(template).ok).toBe(true);
    const bad = (change: (t: Record<string, any>) => void) => {
      const copy = structuredClone(template) as Record<string, any>;
      change(copy);
      return validateTemplate(copy).ok;
    };
    expect(
      bad((t) => {
        t.sections[0].body[0].runs[1].marks.redact = 'x'.repeat(41);
      }),
    ).toBe(false);
    expect(
      bad((t) => {
        t.sections[0].body[0].runs[1].marks.redact = 'PII';
      }),
    ).toBe(false);
    // Only runs: a named style cannot hide text.
    expect(
      bad((t) => {
        t.styles.quiet.redact = 'pii';
      }),
    ).toBe(false);
  });

  test('lists the labels', () => {
    expect(redactionLabels(template)).toEqual(['pay', 'pii']);
  });

  test('keeps only the labels asked for', () => {
    const pii = redactTemplate(template, ['pii']);
    expect(redactionLabels(pii)).toEqual(['pii']);
    expect(JSON.stringify(pii)).toContain('"bold":true');
    expect(redactionLabels(redactTemplate(template, ['*']))).toEqual(['pay', 'pii']);
    expect(redactionLabels(redactTemplate(template, undefined))).toEqual([]);
    // Nothing to take away: the same object.
    expect(redactTemplate(template, ['pay', 'pii'])).toBe(template);
    // The input is never changed.
    expect(redactionLabels(template)).toEqual(['pay', 'pii']);
  });
});
