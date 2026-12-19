// The preview's sample: a 10-page report, the document of the "first page of a 10-page template" budget.
import { build, type JsonValue, type TemplateDocument } from '@pageloom/core';

export const sampleTemplate: TemplateDocument = build.template(
  [
    build.section([
      build.heading(1, [build.text('Quarterly report')]),
      build.paragraph([build.text('Prepared for '), build.field('customer')]),
      build.block({
        t: 'repeat',
        binding: 'rows',
        children: [build.paragraph([build.field('text')])],
      } as never),
    ]),
  ],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);

export const sampleData: JsonValue = {
  customer: 'Acme Ltd',
  rows: Array.from({ length: 430 }, (_, i) => ({
    text: `Line ${i + 1}: the quick brown fox jumps over the lazy dog, again and again and again.`,
  })),
};
