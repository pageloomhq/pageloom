import type { Samples } from '../kit';

export const packingSlipSamples: Samples = {
  long: {
    order: 'SO-58214',
    date: '2026-12-17',
    shipTo: { name: 'Kenji Watanabe', address: '2-14-3 Nishi-Shinjuku, Tokyo 160-0023, Japan' },
    shipFrom: { name: 'Northwind Outdoor', address: 'Unit 4, Riverside Park, Leeds LS10 1AB, UK' },
    items: Array.from({ length: 45 }, (_, i) => ({
      sku: `KIT-${String(i + 1).padStart(3, '0')}`,
      name: `Trail kit part ${i + 1}`,
      ordered: (i % 4) + 1,
      packed: i % 9 === 0 ? 0 : (i % 4) + 1,
    })),
  },
};
