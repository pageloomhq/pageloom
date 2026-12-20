import { build } from '@pageloom/core';
import { f, type Kit, type Layout, money, p, t } from '../kit';

const inr = money('INR', 'en-IN');
const centre = { align: 'center' as const };

export const receipt: Layout = {
  id: 'receipt',
  name: 'Till receipt',
  description:
    'A narrow 80 mm receipt for a till printer, with items, tax and a QR code to the order.',
  category: 'Finance',
  tags: ['receipt', 'point of sale', 'qr'],
  samples: {},
  template(k: Kit) {
    const { fonts, styles } = k;
    return build.template(
      [
        build.section(
          [
            p([f('shop.name')], { style: 'strong', paragraph: centre }),
            p([f('shop.address')], { style: 'small', paragraph: centre }),
            p(['GSTIN ', f('shop.gstin')], { style: 'small', paragraph: centre }),
            p(
              [
                'Bill ',
                f('number'),
                ' · ',
                f('time', { format: { type: 'dateTime', dateStyle: 'medium' } }),
              ],
              { style: 'small', paragraph: { align: 'center', spaceBefore: 6 } },
            ),
            build.table(
              [
                build.column('Item', { path: 'name' }),
                build.column('Qty', { path: 'qty', width: 28, align: 'end', format: 'integer' }),
                build.column('Amount', { path: 'amount', width: 64, align: 'end', format: inr }),
              ],
              { binding: 'items', style: 'small' },
            ),
            build.block({ t: 'horizontalRule' }),
            build.keyValue(
              [
                ['Subtotal', [f('subtotal', { format: inr })]],
                [['GST ', f('gstRate', { format: 'percent' })], [f('gst', { format: inr })]],
                [
                  [t('Total', { bold: true })],
                  [f('total', { format: inr, marks: { bold: true } })],
                ],
                ['Paid by', [f('paidBy')]],
              ],
              { labelWidth: 80, style: 'small' },
            ),
            build.block({ t: 'qr', value: { binding: 'orderUrl' }, alt: 'Link to this order' }),
            p('Thank you! Please visit again.', { style: 'small', paragraph: centre }),
          ],
          {
            page: {
              size: 'Receipt80',
              margins: { top: 12, right: 10, bottom: 12, left: 10 },
              continuous: true,
            },
          },
        ),
      ],
      {
        styles: { ...styles, small: { ...styles.small, color: k.ink } },
        fonts,
        computed: {
          subtotal: 'sum(items, amount)',
          gst: 'round(subtotal * gstRate, 2)',
          total: 'subtotal + gst',
        },
        dataSchema: {
          type: 'object',
          required: ['number', 'time', 'shop', 'items', 'gstRate', 'paidBy', 'orderUrl'],
          properties: {
            number: { type: 'string', minLength: 1 },
            time: { type: 'string', format: 'date-time' },
            gstRate: { type: 'number', minimum: 0, maximum: 1 },
            paidBy: { type: 'string', enum: ['Cash', 'Card', 'UPI'] },
            orderUrl: { type: 'string', maxLength: 300 },
            shop: {
              type: 'object',
              required: ['name', 'address', 'gstin'],
              properties: {
                name: { type: 'string' },
                address: { type: 'string' },
                gstin: { type: 'string' },
              },
            },
            items: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['name', 'qty', 'amount'],
                properties: {
                  name: { type: 'string', minLength: 1 },
                  qty: { type: 'integer', minimum: 1 },
                  amount: { type: 'number', decimals: 2 },
                },
              },
            },
          },
        },
        sampleData: {
          number: 'B-30412',
          time: '2026-12-18T19:42:00Z',
          gstRate: 0.05,
          paidBy: 'UPI',
          orderUrl: 'https://example.com/orders/B-30412',
          shop: {
            name: 'Chai Point Café',
            address: '14 MG Road, Bengaluru 560001',
            gstin: '29ABCDE1234F1Z5',
          },
          items: [
            { name: 'Masala chai', qty: 2, amount: 120 },
            { name: 'Paneer sandwich', qty: 1, amount: 180 },
            { name: 'Banana cake', qty: 1, amount: 95 },
          ],
        },
      },
    );
  },
};
