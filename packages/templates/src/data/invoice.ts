import type { Samples } from '../kit';

const services = [
  'Brand workshop',
  'Logo concepts',
  'Colour palette',
  'Type pairing',
  'Business cards',
  'Letterhead',
  'Email signature',
  'Social templates',
];

export const invoiceSamples: Samples = {
  // Forty lines: the table runs onto a second page and repeats its header.
  long: {
    number: 'INV-2042',
    date: '2026-12-01',
    dueDate: '2026-12-31',
    taxRate: 0.23,
    notes: 'Thank you for your business.',
    seller: {
      name: 'Harbour Studio Ltd',
      address: '12 Harbour Street, Dublin D02 X285, Ireland',
      vatId: 'IE6388047V',
      iban: 'IE29 AIBK 9311 5212 3456 78',
    },
    customer: { name: 'Northwind Traders GmbH', address: 'Hauptstraße 5, 10115 Berlin, Germany' },
    items: Array.from({ length: 40 }, (_, i) => ({
      description: `${services[i % services.length]}, round ${Math.floor(i / services.length) + 1}`,
      qty: (i % 3) + 1,
      price: 120 + (i % 5) * 15,
      amount: ((i % 3) + 1) * (120 + (i % 5) * 15),
    })),
  },
  rtl: {
    number: 'INV-2043',
    date: '2026-12-05',
    dueDate: '2027-01-04',
    taxRate: 0.15,
    notes: 'شكرًا لتعاملكم معنا.',
    seller: {
      name: 'Harbour Studio Ltd',
      address: '12 Harbour Street, Dublin D02 X285, Ireland',
      vatId: 'IE6388047V',
      iban: 'IE29 AIBK 9311 5212 3456 78',
    },
    customer: { name: 'شركة النخيل للتجارة', address: 'شارع الملك فهد، الرياض ١٢٢١١' },
    items: [
      { description: 'ورشة هوية العلامة', qty: 1, price: 950, amount: 950 },
      { description: 'تصميم الشعار', qty: 1, price: 1800, amount: 1800 },
    ],
  },
};
