import { build } from '@pageloom/core';
import { f, type Kit, type Layout, p } from '../kit';

const frame = (k: Kit, inset: number, width: number) => ({
  frame: { x: inset, y: inset, w: 841.89 - 2 * inset, h: 595.28 - 2 * inset },
  block: build.block({ t: 'shape', kind: 'rect', stroke: k.rule(k.accent, width) }),
});

const centre = (spaceBefore = 0) => ({ align: 'center' as const, spaceBefore });

export const certificate: Layout = {
  id: 'certificate',
  name: 'Certificate',
  description:
    'A landscape certificate of completion with a border, the name large and two signatures.',
  category: 'Certificates',
  tags: ['certificate', 'award', 'course'],
  samples: {},
  template(k: Kit) {
    const { accent, fonts, muted, rule, styles } = k;
    return build.template(
      [
        build.section(
          [
            build.stack(
              [
                p('CERTIFICATE OF COMPLETION', { style: 'label', paragraph: centre(24) }),
                p('This certifies that', { style: 'body', paragraph: centre(28) }),
                p([f('name')], { style: 'name', paragraph: centre(10) }),
                p(['has completed ', f('course'), ' with ', f('hours'), ' hours of study.'], {
                  style: 'body',
                  paragraph: centre(14),
                }),
                p(['Awarded on ', f('date', { format: { type: 'date', dateStyle: 'long' } })], {
                  style: 'small',
                  paragraph: centre(6),
                }),
                build.row(
                  [
                    build.stack(
                      [
                        p([f('signers.first.name')], { style: 'strong', paragraph: centre() }),
                        p([f('signers.first.role')], { style: 'small', paragraph: centre() }),
                      ],
                      {
                        border: { top: rule(muted) },
                        padding: { top: 4, right: 0, bottom: 0, left: 0 },
                      },
                    ),
                    build.stack([]),
                    build.stack(
                      [
                        p([f('signers.second.name')], { style: 'strong', paragraph: centre() }),
                        p([f('signers.second.role')], { style: 'small', paragraph: centre() }),
                      ],
                      {
                        border: { top: rule(muted) },
                        padding: { top: 4, right: 0, bottom: 0, left: 0 },
                      },
                    ),
                  ],
                  {
                    widths: [180, 'fill', 180],
                    padding: { top: 56, right: 40, bottom: 0, left: 40 },
                  },
                ),
                p(['Certificate ', f('id')], { style: 'small', paragraph: centre(28) }),
              ],
              { padding: { top: 84, right: 24, bottom: 24, left: 24 } },
            ),
          ],
          {
            page: {
              size: 'A4',
              orientation: 'landscape',
              margins: { top: 36, right: 36, bottom: 36, left: 36 },
            },
            // A double frame around the page: a heavy line with a thin one inside it.
            underlay: [frame(k, 18, 3), frame(k, 26, 0.75)],
          },
        ),
      ],
      {
        styles: {
          ...styles,
          name: styles.display as NonNullable<typeof styles.display>,
        },
        fonts,
        dataSchema: {
          type: 'object',
          required: ['id', 'name', 'course', 'hours', 'date', 'signers'],
          properties: {
            id: { type: 'string', minLength: 1 },
            name: { type: 'string', minLength: 1, maxLength: 60 },
            course: { type: 'string', minLength: 1, maxLength: 120 },
            hours: { type: 'number', minimum: 0 },
            date: { type: 'string', format: 'date' },
            signers: {
              type: 'object',
              required: ['first', 'second'],
              properties: {
                first: {
                  type: 'object',
                  required: ['name', 'role'],
                  properties: { name: { type: 'string' }, role: { type: 'string' } },
                },
                second: {
                  type: 'object',
                  required: ['name', 'role'],
                  properties: { name: { type: 'string' }, role: { type: 'string' } },
                },
              },
            },
          },
        },
        sampleData: {
          id: 'C-2026-0457',
          name: 'Amara Okafor',
          course: 'Introduction to Data Analysis',
          hours: 24,
          date: '2026-12-12',
          signers: {
            first: { name: 'Dr Lena Hoffmann', role: 'Course lead' },
            second: { name: 'Rahul Mehta', role: 'Programme director' },
          },
        },
      },
    );
  },
};
