import { describe, expect, test } from 'bun:test';
import { runsFromText } from './languages-panel';

describe('translation text', () => {
  test('reads {{path}} fields between plain text', () => {
    expect(runsFromText('Summe: {{ total }} EUR')).toEqual([
      { r: 'text', text: 'Summe: ' },
      { r: 'field', path: 'total' },
      { r: 'text', text: ' EUR' },
    ]);
    expect(runsFromText('{{a}}{{b}}')).toEqual([
      { r: 'field', path: 'a' },
      { r: 'field', path: 'b' },
    ]);
  });

  test('keeps unfinished or empty braces as text', () => {
    expect(runsFromText('a {{ b')).toEqual([{ r: 'text', text: 'a {{ b' }]);
    expect(runsFromText('{{}} x')).toEqual([{ r: 'text', text: '{{}} x' }]);
  });
});
