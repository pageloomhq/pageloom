import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import nspell from 'nspell';
import { arabicCorrect, arabicSplits, arabicSuggest, plainArabic } from './spell-arabic';

const folder = join(import.meta.dir, '../../dictionaries');
const read = (language: string) =>
  nspell(
    readFileSync(join(folder, `${language}.aff`), 'utf8'),
    gunzipSync(readFileSync(join(folder, `${language}.dic.gz`))).toString('utf8'),
  );

describe('Arabic spelling (adr/0229)', () => {
  test('prefixes come off, longest first, and لل is ل with the article', () => {
    expect(arabicSplits('والكتاب').map((s) => `${s.prefix}|${s.stem}`)).toEqual([
      'وال|كتاب',
      'و|الكتاب',
      '|والكتاب',
    ]);
    expect(arabicSplits('للطالب').map((s) => s.stem)).toContain('الطالب');
    expect(plainArabic('كِتَابٌ')).toBe('كتاب');
  });

  test('common words pass and misspelt ones do not', () => {
    const spell = read('ar');
    const correct = (word: string) => arabicCorrect(word, (w) => spell.correct(w));
    const sentence =
      'ذهب الطالب إلى المدرسة صباحا وقرأ الكتاب في المكتبة مع أصدقائه ثم عاد إلى البيت بالقلم للطالب مدرستي';
    expect(sentence.split(' ').filter((word) => !correct(word))).toEqual([]);
    for (const wrong of ['كتابب', 'المدرسسة', 'والكتاپ']) expect(correct(wrong)).toBe(false);
    expect(arabicSuggest('والكتابب', (w) => spell.suggest(w))).toContain('والكتاب');
  });

  test('the Hindi dictionary reads a plain sentence', () => {
    const spell = read('hi');
    const sentence = 'भारत एक विशाल देश है जहाँ अनेक भाषाएँ बोली जाती हैं';
    expect(sentence.split(' ').filter((word) => !spell.correct(word))).toEqual([]);
    expect(spell.correct('किताबब')).toBe(false);
  });
});
