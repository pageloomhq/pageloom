import { build } from '@pageloom/core';
import { f, type Kit, type Layout, p } from '../kit';

export const packingSlip: Layout = {
  id: 'packing-slip',
  name: 'Packing slip',
  description:
    'What is in the parcel, where it goes and a barcode of the order number for the warehouse.',
  category: 'Shipping',
  tags: ['packing slip', 'shipping', 'barcode'],
  samples: {},
  template(k: Kit) {
    const { fonts, labelled, pageFooter, styles } = k;
    return build.template(
      [
        build.section(
          [
            build.row(
              [
                p('Packing slip', { style: 'title' }),
                build.block({
                  t: 'barcode',
                  value: { binding: 'order' },
                  symbology: 'code128',
                  alt: 'Order number',
                }),
              ],
              { widths: ['fill', 170] },
            ),
            build.row(
              [
                labelled('Ship to', [f('shipTo.name')], [f('shipTo.address')]),
                labelled('From', [f('shipFrom.name')], [f('shipFrom.address')]),
                labelled(
                  'Order',
                  [f('order')],
                  [f('date', { format: { type: 'date', dateStyle: 'medium' } })],
                ),
              ],
              {
                gap: 16,
                widths: ['fill', 'fill', 100],
                padding: { top: 20, right: 0, bottom: 16, left: 0 },
              },
            ),
            build.table(
              [
                build.column('SKU', { path: 'sku', width: 80 }),
                build.column('Item', { path: 'name' }),
                build.column('Ordered', {
                  path: 'ordered',
                  width: 60,
                  align: 'end',
                  format: 'integer',
                }),
                build.column('Packed', {
                  path: 'packed',
                  width: 60,
                  align: 'end',
                  format: 'integer',
                }),
              ],
              {
                binding: 'items',
                rowStyleWhen: [
                  { when: 'packed < ordered', style: { color: k.danger, bold: true } },
                ],
              },
            ),
            p(
              [
                'Items packed: ',
                f('packedCount', { format: 'integer' }),
                ' of ',
                f('orderedCount', { format: 'integer' }),
              ],
              {
                style: 'strong',
                paragraph: { spaceBefore: 8 },
              },
            ),
            p('Rows in red were packed short and will follow in a second parcel.', {
              style: 'small',
            }),
          ],
          { footer: pageFooter('Packing slip') },
        ),
      ],
      {
        styles,
        fonts,
        computed: { packedCount: 'sum(items, packed)', orderedCount: 'sum(items, ordered)' },
        dataSchema: {
          type: 'object',
          required: ['order', 'date', 'shipTo', 'shipFrom', 'items'],
          properties: {
            order: { type: 'string', minLength: 1, maxLength: 40 },
            date: { type: 'string', format: 'date' },
            shipTo: {
              type: 'object',
              required: ['name', 'address'],
              properties: { name: { type: 'string' }, address: { type: 'string' } },
            },
            shipFrom: {
              type: 'object',
              required: ['name', 'address'],
              properties: { name: { type: 'string' }, address: { type: 'string' } },
            },
            items: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['sku', 'name', 'ordered', 'packed'],
                properties: {
                  sku: { type: 'string' },
                  name: { type: 'string', minLength: 1 },
                  ordered: { type: 'integer', minimum: 1 },
                  packed: { type: 'integer', minimum: 0 },
                },
              },
            },
          },
        },
        sampleData: {
          order: 'SO-58213',
          date: '2026-12-17',
          shipTo: {
            name: 'Kenji Watanabe',
            address: '2-14-3 Nishi-Shinjuku, Tokyo 160-0023, Japan',
          },
          shipFrom: {
            name: 'Northwind Outdoor',
            address: 'Unit 4, Riverside Park, Leeds LS10 1AB, UK',
          },
          items: [
            { sku: 'TN-2P', name: 'Two-person tent', ordered: 1, packed: 1 },
            { sku: 'SB-03', name: 'Sleeping bag, 3 season', ordered: 2, packed: 2 },
            { sku: 'ST-GAS', name: 'Camping stove', ordered: 1, packed: 0 },
          ],
        },
      },
    );
  },
};
