import { describe, expect, test } from 'bun:test';
import type { Block } from '@pageloom/core';
import { render, runsOf } from '../testing';
import { highlight } from './highlight';

const block = (props: object, id = 'c') => ({ id, t: 'code', ...props }) as never as Block;

describe('highlight (adr/0182)', () => {
  test('gives the code back, with comments, strings, numbers and keywords marked', () => {
    const source = 'const a = "x // y"; // note\nreturn 42 /* b */';
    const tokens = highlight(source, 'js');
    expect(tokens.map((t) => t.text).join('')).toBe(source);
    const kinds = Object.fromEntries(
      tokens.filter((t) => t.kind !== 'plain').map((t) => [t.text, t.kind]),
    );
    expect(kinds).toMatchObject({
      const: 'keyword',
      '"x // y"': 'string',
      '// note': 'comment',
      return: 'keyword',
      '42': 'number',
      '/* b */': 'comment',
    });
  });

  test('knows SQL keywords in any case, HTML tags, and leaves unknown languages plain', () => {
    expect(highlight('SELECT a FROM t', 'sql')[0]).toEqual({ text: 'SELECT', kind: 'keyword' });
    expect(highlight('<p class="a">', 'html').map((t) => t.kind)).toEqual([
      'tag',
      'plain',
      'string',
      'plain',
    ]);
    expect(highlight('x = 1', undefined)).toEqual([{ text: 'x = 1', kind: 'plain' }]);
    // An unended string or comment runs to its end without looping.
    expect(highlight('"abc', 'js')).toEqual([{ text: '"abc', kind: 'string' }]);
    expect(highlight('/* abc', 'css')).toEqual([{ text: '/* abc', kind: 'comment' }]);
  });
});

describe('code block (adr/0182)', () => {
  test('keeps each line, numbered when asked, on shading', async () => {
    const result = await render([
      block({ code: 'if (a) {\n\treturn 1;\n}', language: 'js', lineNumbers: true }),
    ]);
    const lines = new Map<number, string>();
    for (const run of runsOf(result)) {
      const y = run.y[0] as number;
      lines.set(y, (lines.get(y) ?? '') + run.text);
    }
    expect([...lines.values()].map((l) => l.replace(/\s+/g, ' ').trim())).toEqual([
      '1 if (a) {',
      '2 return 1;',
      '3 }',
    ]);
    const shade = result.displayLists[0]?.commands.find((c) => c.op === 'path');
    expect(shade?.op === 'path' && shade.fill).toBeTruthy();
  });

  test('reads its code from the data, and divides between pages', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
    const result = await render([block({ binding: 'source' })], { source: long }, 300);
    expect(result.displayLists.length).toBeGreaterThan(1);
    const shades = result.displayLists.map((l) => l.commands.filter((c) => c.op === 'path').length);
    expect(shades.every((n) => n === 1)).toBe(true);
  });

  test('refuses code and a data path at once', async () => {
    await expect(render([block({ code: 'a', binding: 'b' })])).rejects.toThrow('not both');
  });
});

test('an indent of no-break spaces does not hide a keyword', () => {
  expect(highlight('\u00a0\u00a0return 1', 'js')[1]).toEqual({ text: 'return', kind: 'keyword' });
});
