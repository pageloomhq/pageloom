import { describe, expect, it } from 'bun:test';
import type { TemplateDocument } from '@pageloom/core';
import { dictionaryFor, wordsOf } from './spell';
import { setTextIndex } from './typing';

const template = {
  formatVersion: 2,
  sections: [
    {
      id: 's',
      page: { size: 'A4' },
      body: [
        { id: 'p', t: 'paragraph', runs: [{ r: 'text', text: 'Teh NASA invoice 42 x, café' }] },
      ],
    },
  ],
} as unknown as TemplateDocument;

describe('spell check', () => {
  it('picks the dictionary from the template language', () => {
    expect(dictionaryFor(undefined)).toBe('en');
    expect(dictionaryFor('en-GB')).toBe('en-GB');
    expect(dictionaryFor('pt-BR')).toBe('pt');
    expect(dictionaryFor('hi')).toBeNull();
    expect(dictionaryFor('ar')).toBeNull();
  });

  it('checks words, not numbers, acronyms or single letters', () => {
    setTextIndex({ lines: [], blocks: ['p'] } as never);
    expect(wordsOf(template, ['p'], 'en').map((w) => [w.word, w.from])).toEqual([
      ['Teh', 0],
      ['invoice', 9],
      ['café', 23],
    ]);
  });
});
