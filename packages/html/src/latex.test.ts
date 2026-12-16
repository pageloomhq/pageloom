import { expect, test } from 'bun:test';
import { splitLatex } from './latex';

const f = (latex: string, display = false) => ({ kind: 'formula' as const, latex, display });
const t = (text: string) => ({ kind: 'text' as const, text });

test('inline and display delimiters', () => {
  expect(splitLatex('a $x^2$ b')).toEqual([t('a '), f('x^2'), t(' b')]);
  expect(splitLatex('a \\(x\\) b')).toEqual([t('a '), f('x'), t(' b')]);
  expect(splitLatex('$$\\frac{1}{2}$$')).toEqual([f('\\frac{1}{2}', true)]);
  expect(splitLatex('\\[ y \\]')).toEqual([f('y', true)]);
});

test('prices stay text; an escaped dollar is a dollar', () => {
  expect(splitLatex('It costs $5 and $10 today')).toEqual([t('It costs $5 and $10 today')]);
  expect(splitLatex('$ x$ and $x $')).toEqual([t('$ x$ and $x $')]);
  expect(splitLatex('\\$5 for $a$')).toEqual([t('$5 for '), f('a')]);
  expect(splitLatex('$x$5')).toEqual([t('$x$5')]);
});

test('an escaped dollar inside a formula does not close it; unclosed delimiters stay text', () => {
  expect(splitLatex('$a\\$b$')).toEqual([f('a\\$b')]);
  expect(splitLatex('\\(x')).toEqual([t('\\(x')]);
  expect(splitLatex('$$x')).toEqual([t('$$x')]);
});

test('text without delimiters is one piece', () => {
  expect(splitLatex('plain')).toEqual([t('plain')]);
  expect(splitLatex('')).toEqual([]);
});
