import { build } from '@pageloom/core';
import { f, type Kit, type Layout, money, p, t } from '../kit';

const usd = money('USD', 'en-US');

export const quote: Layout = {
  id: 'quote',
  name: 'Quote',
  description:
    'A priced proposal with optional items, how long the offer stands and a place to sign.',
  category: 'Sales',
  tags: ['quote', 'estimate', 'proposal'],
  samples: {},
  template(k: Kit) {
    const { accent, fonts, labelled, pageFooter, styles } = k;
    return build.template(
      [
        build.section(
          [
            p('Quote', { style: 'title' }),
            p([f('seller.name'), ' · ', f('seller.email')], { style: 'small' }),
            build.row(
              [
                labelled('Prepared for', [f('client.name')], [f('client.company')]),
                labelled('Quote', [f('number')]),
                labelled('Valid until', [
                  f('validUntil', { format: { type: 'date', dateStyle: 'medium' } }),
                ]),
              ],
              {
                gap: 16,
                widths: ['fill', 100, 110],
                padding: { top: 20, right: 0, bottom: 8, left: 0 },
              },
            ),
            p([f('summary')], { style: 'body', paragraph: { spaceAfter: 12 } }),
            build.table(
              [
                build.column('Item', { path: 'name' }),
                build.column('Details', { path: 'details' }),
                build.column('Price', { path: 'price', width: 90, align: 'end', format: usd }),
              ],
              {
                binding: 'items',
                rowStyleWhen: [{ when: 'optional', style: { color: k.muted, italic: true } }],
              },
            ),
            p('Items in grey are optional and not included in the total.', {
              style: 'small',
              paragraph: { spaceBefore: 4 },
            }),
            build.row(
              [
                build.stack([]),
                build.keyValue(
                  [
                    [
                      [t('Total', { bold: true })],
                      [f('total', { format: usd, marks: { bold: true, color: accent } })],
                    ],
                  ],
                  { labelWidth: 90, style: 'body' },
                ),
              ],
              { widths: ['fill', 200] },
            ),
            build.row(
              [
                labelled('Accepted by', '________________________'),
                labelled('Date', '______________'),
              ],
              {
                gap: 24,
                widths: ['fill', 160],
                padding: { top: 36, right: 0, bottom: 0, left: 0 },
                keepTogether: true,
              },
            ),
          ],
          { footer: pageFooter('Quote') },
        ),
      ],
      {
        styles,
        fonts,
        computed: { total: 'sum(items, optional ? 0 : price)' },
        dataSchema: {
          type: 'object',
          required: ['number', 'validUntil', 'seller', 'client', 'summary', 'items'],
          properties: {
            number: { type: 'string', minLength: 1 },
            validUntil: { type: 'string', format: 'date' },
            summary: { type: 'string', maxLength: 1000 },
            seller: {
              type: 'object',
              required: ['name', 'email'],
              properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' } },
            },
            client: {
              type: 'object',
              required: ['name', 'company'],
              properties: { name: { type: 'string' }, company: { type: 'string' } },
            },
            items: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['name', 'details', 'price', 'optional'],
                properties: {
                  name: { type: 'string', minLength: 1 },
                  details: { type: 'string' },
                  price: { type: 'number', minimum: 0, decimals: 2 },
                  optional: { type: 'boolean' },
                },
              },
            },
          },
        },
        sampleData: {
          number: 'Q-118',
          validUntil: '2027-01-31',
          summary:
            'Thank you for the chance to quote. This covers the new website described in our call on 3 December.',
          seller: { name: 'Fieldnote Web Co.', email: 'hello@fieldnote.example' },
          client: { name: 'Priya Raman', company: 'Lakeside Dental' },
          items: [
            {
              name: 'Design',
              details: 'Five page templates, two rounds of changes',
              price: 3200,
              optional: false,
            },
            {
              name: 'Build',
              details: 'Responsive site with a booking form',
              price: 4100,
              optional: false,
            },
            { name: 'Copywriting', details: 'Up to 2,000 words', price: 900, optional: true },
          ],
        },
      },
    );
  },
};
