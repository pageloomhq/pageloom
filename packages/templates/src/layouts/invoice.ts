import { build } from '@pageloom/core';
import { f, type Kit, type Layout, money, p, t } from '../kit';

const eur = money('EUR', 'en-IE');

export const invoice: Layout = {
  id: 'invoice',
  name: 'Invoice',
  description: 'Items with quantities and prices, tax and a total due, with payment details.',
  category: 'Finance',
  tags: ['invoice', 'billing', 'tax'],
  samples: {},
  template(k: Kit) {
    const { accent, fonts, labelled, pageFooter, styles } = k;
    return build.template(
      [
        build.section(
          [
            build.row(
              [
                build.stack([
                  p([f('seller.name')], { style: 'strong' }),
                  p([f('seller.address')], { style: 'small' }),
                  p(['VAT ', f('seller.vatId')], { style: 'small' }),
                ]),
                build.stack([p('Invoice', { style: 'title', paragraph: { align: 'end' } })]),
              ],
              { gap: 24 },
            ),
            build.row(
              [
                labelled('Billed to', [f('customer.name')], [f('customer.address')]),
                labelled('Invoice number', [f('number')]),
                labelled('Issued', [f('date', { format: { type: 'date', dateStyle: 'medium' } })]),
                labelled('Due', [f('dueDate', { format: { type: 'date', dateStyle: 'medium' } })]),
              ],
              {
                gap: 16,
                widths: ['fill', 100, 90, 90],
                padding: { top: 24, right: 0, bottom: 16, left: 0 },
              },
            ),
            build.table(
              [
                build.column('Description', { path: 'description' }),
                build.column('Qty', { path: 'qty', width: 50, align: 'end', format: 'number' }),
                build.column('Unit price', { path: 'price', width: 80, align: 'end', format: eur }),
                build.column('Amount', { path: 'amount', width: 90, align: 'end', format: eur }),
              ],
              { binding: 'items' },
            ),
            build.row(
              [
                build.stack([]),
                build.keyValue(
                  [
                    ['Subtotal', [f('subtotal', { format: eur })]],
                    [
                      ['Tax (', f('taxRate', { format: 'percent' }), ')'],
                      [f('tax', { format: eur })],
                    ],
                    [
                      [t('Total due', { bold: true })],
                      [f('total', { format: eur, marks: { bold: true, color: accent } })],
                    ],
                  ],
                  { labelWidth: 90, style: 'body' },
                ),
              ],
              { widths: ['fill', 200], padding: { top: 12, right: 0, bottom: 0, left: 0 } },
            ),
            build.stack(
              [
                p('PAYMENT', { style: 'label' }),
                p(['Bank transfer to IBAN ', f('seller.iban'), ', reference ', f('number'), '.'], {
                  style: 'body',
                }),
                p([f('notes')], { style: 'small' }),
              ],
              { gap: 4, ...k.panel(), keepTogether: true },
            ),
          ],
          { footer: pageFooter('Invoice') },
        ),
      ],
      {
        styles,
        fonts,
        computed: {
          subtotal: 'sum(items, amount)',
          tax: 'round(subtotal * taxRate, 2)',
          total: 'subtotal + tax',
        },
        dataSchema: {
          type: 'object',
          required: ['number', 'date', 'dueDate', 'seller', 'customer', 'items', 'taxRate'],
          properties: {
            number: { type: 'string', minLength: 1, maxLength: 40 },
            date: { type: 'string', format: 'date' },
            dueDate: { type: 'string', format: 'date' },
            taxRate: { type: 'number', minimum: 0, maximum: 1 },
            notes: { type: 'string', maxLength: 500 },
            seller: {
              type: 'object',
              required: ['name', 'address', 'vatId', 'iban'],
              properties: {
                name: { type: 'string', minLength: 1 },
                address: { type: 'string' },
                vatId: { type: 'string' },
                iban: { type: 'string' },
              },
            },
            customer: {
              type: 'object',
              required: ['name', 'address'],
              properties: { name: { type: 'string', minLength: 1 }, address: { type: 'string' } },
            },
            items: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['description', 'qty', 'price', 'amount'],
                properties: {
                  description: { type: 'string', minLength: 1 },
                  qty: { type: 'number', minimum: 0 },
                  price: { type: 'number', decimals: 2 },
                  amount: { type: 'number', decimals: 2 },
                },
              },
            },
          },
        },
        sampleData: {
          number: 'INV-2041',
          date: '2026-12-01',
          dueDate: '2026-12-31',
          taxRate: 0.23,
          notes: 'Thank you for your business. Payment is due within 30 days.',
          seller: {
            name: 'Harbour Studio Ltd',
            address: '12 Harbour Street, Dublin D02 X285, Ireland',
            vatId: 'IE6388047V',
            iban: 'IE29 AIBK 9311 5212 3456 78',
          },
          customer: {
            name: 'Northwind Traders GmbH',
            address: 'Hauptstraße 5, 10115 Berlin, Germany',
          },
          items: [
            { description: 'Brand workshop (half day)', qty: 1, price: 950, amount: 950 },
            { description: 'Logo design, three concepts', qty: 1, price: 1800, amount: 1800 },
            { description: 'Business cards, 500 printed', qty: 2, price: 64.5, amount: 129 },
          ],
        },
      },
    );
  },
};
