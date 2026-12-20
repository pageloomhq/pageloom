import type { Samples } from '../kit';

const company = {
  name: 'Brightline Facilities',
  address: '40 Canal Street, Manchester M1 3HE',
  phone: '+44 161 555 0140',
  email: 'care@brightline.example',
  website: 'brightline.example',
};

export const letterSamples: Samples = {
  // A body long enough to run onto a second page.
  long: {
    date: '2026-12-18',
    subject: 'Our new service plan',
    body: Array.from(
      { length: 14 },
      () =>
        'From February our service plan covers weekend call-outs, a yearly safety check and a named engineer for your site. Prices stay the same for the first year, and you can change or end the plan at any time with a month’s notice.',
    ).join(' '),
    recipient: { name: 'Ms Elena Petrova', address: '8 Rue des Lilas, 69003 Lyon, France' },
    sender: { name: 'Tomás García', role: 'Account manager' },
    company,
  },
  rtl: {
    date: '2026-12-18',
    subject: 'تجديد عقد الصيانة',
    body: 'نشكركم على عام آخر معنا. ينتهي عقد الصيانة في ٣١ يناير، ويسعدنا تجديده بالشروط نفسها.',
    recipient: { name: 'السيدة ليلى حداد', address: 'شارع الحمراء، بيروت' },
    sender: { name: 'Tomás García', role: 'Account manager' },
    company,
  },
};
