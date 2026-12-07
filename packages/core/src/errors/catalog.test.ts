import { expect, test } from 'bun:test';
import { ERROR_CODES } from './catalog';

test('holds the codes the contracts name', () => {
  const named = [
    'data.required',
    'data.pattern',
    'expr.syntax',
    'resource.font_missing',
    'image.not_found',
    'render.page_limit',
    'html.unsupported',
    'pdf.not_pdf',
    'pdf.damaged',
    'pdf.encrypted',
    'pdf.limit',
  ];
  expect(named.filter((code) => !(code in ERROR_CODES))).toEqual([]);
});

test('namespaces every code and gives it a message', () => {
  for (const [code, message] of Object.entries(ERROR_CODES)) {
    expect(code).toMatch(/^[a-z]+\.[a-z_0-9]+$/);
    expect(message.length).toBeGreaterThan(0);
  }
});
