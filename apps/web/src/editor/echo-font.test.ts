import { describe, expect, test } from 'bun:test';
import type { TemplateDocument } from '@pageloom/core';
import { echoLook } from './echo-font';

const template = {
  formatVersion: 2,
  fonts: [
    { id: 'body', family: 'Noto Sans', source: 'builtin' },
    { id: 'mono', family: 'JetBrains Mono', source: 'builtin' },
  ],
  styles: { h2: { bold: true, color: '#123456', letterSpacing: 0.5 } },
  sections: [
    {
      id: 's1',
      page: { size: 'A4', margins: { top: 50, right: 50, bottom: 50, left: 50 } },
      body: [
        {
          id: 'h',
          t: 'heading',
          level: 2,
          style: 'h2',
          runs: [
            { r: 'text', text: 'ab' },
            { r: 'text', text: 'cd', marks: { font: 'mono', italic: true, bold: false } },
          ],
        },
      ],
    },
  ],
} as unknown as TemplateDocument;

describe('the look of typed text before its page', () => {
  test('is that of the block style', () => {
    const look = echoLook(template, { block: 'h', offset: 1 }, 2);
    expect(look).toMatchObject({ fontWeight: 700, fontStyle: 'normal', color: '#123456' });
    expect(look.letterSpacing).toBe(1);
    expect(look.fontFamily).toStartWith('"pl Noto Sans"');
  });

  test('and of the marks at the caret over it', () => {
    const look = echoLook(template, { block: 'h', offset: 4 }, 2);
    expect(look).toMatchObject({ fontWeight: 400, fontStyle: 'italic' });
    expect(look.fontFamily).toStartWith('"pl JetBrains Mono"');
  });
});
