import { describe, expect, it } from 'bun:test';
import type { TemplateDocument } from '@pageloom/core';
import { checkable, dictionaryFor, wordsOf } from './spell';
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
    expect(dictionaryFor('hi')).toBe('hi');
    expect(dictionaryFor('ar-EG')).toBe('ar');
    expect(dictionaryFor('ja')).toBeNull();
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

describe('checkable', () => {
  it('acronyms and numbers are left alone; uncased scripts are checked', () => {
    expect(checkable('NASA')).toBe(false);
    expect(checkable('a1')).toBe(false);
    expect(checkable('Hello')).toBe(true);
    expect(checkable('भारत')).toBe(true);
    expect(checkable('الكتاب')).toBe(true);
  });
});
