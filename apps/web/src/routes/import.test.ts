import { describe, expect, test } from 'bun:test';
import { ApiError } from '../lib/api';
import { importProblems, nameOfFile } from './import';

describe('import screen', () => {
  test('a file names the template, without its extension', () => {
    expect(nameOfFile('invoice.html')).toBe('invoice');
    expect(nameOfFile('my.form.pdf')).toBe('my.form');
    expect(nameOfFile('Invoice-draft.pageloom.zip')).toBe('Invoice-draft');
    expect(nameOfFile('.html')).toBe('Imported');
  });

  test('a failed import lists every problem the api gave', () => {
    const listed = new ApiError(422, 'IMPORT_FAILED', 'first', {
      errors: [
        { code: 'import.invalid', message: 'first', path: 'source' },
        { code: 'html.parse', message: 'second' },
      ],
    });
    expect(importProblems(listed).map((p) => p.message)).toEqual(['first', 'second']);
    expect(importProblems(new ApiError(403, 'FORBIDDEN', 'Editors only'))).toEqual([
      { code: 'FORBIDDEN', message: 'Editors only' },
    ]);
    expect(importProblems(new Error('x'))[0]?.message).toBe('The import failed.');
  });
});
