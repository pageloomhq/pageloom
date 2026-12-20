import type { Samples } from '../kit';

export const quoteSamples: Samples = {
  long: {
    number: 'Q-119',
    validUntil: '2027-01-31',
    summary: 'This covers the full redesign, in phases, as discussed.',
    seller: { name: 'Fieldnote Web Co.', email: 'hello@fieldnote.example' },
    client: { name: 'Priya Raman', company: 'Lakeside Dental' },
    items: Array.from({ length: 30 }, (_, i) => ({
      name: `Phase ${i + 1}`,
      details: 'Design, build and review of one part of the site',
      price: 400 + (i % 4) * 100,
      optional: i % 5 === 4,
    })),
  },
};
