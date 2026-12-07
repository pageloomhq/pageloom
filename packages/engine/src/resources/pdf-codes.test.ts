import { expect, test } from 'bun:test';
import { ERROR_CODES } from '@pageloom/core';
import type { PdfParseCode } from '@pageloom/pdf';

test('every code the PDF parser throws is in the catalog', () => {
  const codes: Record<PdfParseCode, true> = {
    'pdf.not_pdf': true,
    'pdf.damaged': true,
    'pdf.encrypted': true,
    'pdf.unsupported': true,
    'pdf.limit': true,
    'pdf.no_page': true,
  };
  expect(Object.keys(codes).filter((code) => !(code in ERROR_CODES))).toEqual([]);
});
