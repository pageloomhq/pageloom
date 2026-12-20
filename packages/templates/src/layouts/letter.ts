import { build } from '@pageloom/core';
import { f, type Kit, type Layout, p } from '../kit';

export const letter: Layout = {
  id: 'letter',
  name: 'Business letter',
  description: 'A letterhead, the recipient and date, the letter text and a signature line.',
  category: 'Letters',
  tags: ['letter', 'correspondence'],
  samples: {},
  template(k: Kit) {
    const { accent, fonts, rule, styles } = k;
    return build.template(
      [
        build.section(
          [
            p([f('recipient.name')], { style: 'body', paragraph: { spaceBefore: 24 } }),
            p([f('recipient.address')], { style: 'body' }),
            p([f('date', { format: { type: 'date', dateStyle: 'long' } })], {
              style: 'body',
              paragraph: { spaceBefore: 18, spaceAfter: 18 },
            }),
            p([f('subject')], { style: 'strong', paragraph: { spaceAfter: 10 } }),
            p(['Dear ', f('recipient.name'), ','], { style: 'body', paragraph: { spaceAfter: 8 } }),
            p([f('body')], { style: 'body', paragraph: { spaceAfter: 10 } }),
            p('Kind regards,', { style: 'body', paragraph: { spaceBefore: 12 } }),
            p([f('sender.name')], { style: 'strong', paragraph: { spaceBefore: 28 } }),
            p([f('sender.role')], { style: 'small' }),
          ],
          {
            header: {
              default: [
                build.row(
                  [
                    p([f('company.name')], { style: 'strong' }),
                    p([f('company.address')], { style: 'small', paragraph: { align: 'end' } }),
                  ],
                  {
                    border: { bottom: rule(accent, 1.5) },
                    padding: { top: 0, right: 0, bottom: 6, left: 0 },
                  },
                ),
              ],
            },
            footer: {
              default: [
                p([f('company.phone'), ' · ', f('company.email'), ' · ', f('company.website')], {
                  style: 'small',
                  paragraph: { align: 'center' },
                }),
              ],
            },
          },
        ),
      ],
      {
        styles,
        fonts,
        dataSchema: {
          type: 'object',
          required: ['date', 'recipient', 'subject', 'body', 'sender', 'company'],
          properties: {
            date: { type: 'string', format: 'date' },
            subject: { type: 'string', maxLength: 200 },
            body: { type: 'string', minLength: 1, maxLength: 10000 },
            recipient: {
              type: 'object',
              required: ['name', 'address'],
              properties: { name: { type: 'string' }, address: { type: 'string' } },
            },
            sender: {
              type: 'object',
              required: ['name', 'role'],
              properties: { name: { type: 'string' }, role: { type: 'string' } },
            },
            company: {
              type: 'object',
              required: ['name', 'address', 'phone', 'email', 'website'],
              properties: {
                name: { type: 'string' },
                address: { type: 'string' },
                phone: { type: 'string' },
                email: { type: 'string', format: 'email' },
                website: { type: 'string' },
              },
            },
          },
        },
        sampleData: {
          date: '2026-12-18',
          subject: 'Renewal of your maintenance contract',
          body: 'Thank you for another year with us. Your maintenance contract ends on 31 January, and we would be glad to renew it on the same terms. The renewal form is enclosed; please return it by 20 January, or call us if anything has changed.',
          recipient: { name: 'Ms Elena Petrova', address: '8 Rue des Lilas, 69003 Lyon, France' },
          sender: { name: 'Tomás García', role: 'Account manager' },
          company: {
            name: 'Brightline Facilities',
            address: '40 Canal Street, Manchester M1 3HE',
            phone: '+44 161 555 0140',
            email: 'care@brightline.example',
            website: 'brightline.example',
          },
        },
      },
    );
  },
};
