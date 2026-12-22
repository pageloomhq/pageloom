// The demo workspace's own templates (adr/0236), for what no starter shows: charts and signatures.
import { type Block, build, type TemplateDocument } from '@pageloom/core';
import { f, kit, money, p, STYLES, t } from '@pageloom/templates';

const k = kit(STYLES[0] as (typeof STYLES)[number]);
const eur = money('EUR', 'en-IE');
const text = { type: 'string', minLength: 1 };
const amount = { type: 'number' };

const chart = (kind: string, binding: string, props: Record<string, unknown>): Block =>
  build.block({ t: 'chart', kind, binding, props } as Parameters<typeof build.block>[0]);

const kpi = (label: string, path: string, format: Parameters<typeof f>[1]): Block =>
  build.stack(
    [p(label.toUpperCase(), { style: 'label' }), p([f(path, format)], { style: 'total' })],
    { gap: 2 },
  );

/** Figures, a bar chart, a pie and a table, all from one JSON. */
export const monthlyReport: TemplateDocument = build.template(
  [
    build.section(
      [
        build.heading(1, ['Studio report, ', f('month')], { style: 'title' }),
        build.row(
          [
            kpi('Revenue', 'revenue', { format: eur }),
            kpi('Costs', 'costs', { format: eur }),
            kpi('Profit', 'profit', { format: eur }),
          ],
          { gap: 16, padding: { top: 12, right: 0, bottom: 12, left: 0 } },
        ),
        build.heading(2, 'Revenue and costs by month', { style: 'h2' }),
        chart('bar', 'months', {
          label: 'month',
          values: ['revenue', 'costs'],
          names: ['Revenue', 'Costs'],
          height: 180,
          axisFormat: { type: 'currency', currency: 'EUR', locale: 'en-IE', decimals: 0 },
          alt: 'Bar chart of revenue and costs for each of the last six months',
        }),
        build.heading(2, 'Where the revenue came from', { style: 'h2' }),
        chart('pie', 'services', {
          label: 'name',
          values: ['amount'],
          height: 150,
          alt: 'Pie chart of revenue by service',
        }),
        build.stack(
          [
            build.table(
              [
                build.column('Service', { path: 'name' }),
                build.column('Projects', {
                  path: 'projects',
                  width: 70,
                  align: 'end',
                  format: 'number',
                }),
                build.column('Revenue', { path: 'amount', width: 100, align: 'end', format: eur }),
              ],
              { binding: 'services' },
            ),
          ],
          { padding: { top: 12, right: 0, bottom: 0, left: 0 } },
        ),
      ],
      { footer: k.pageFooter('Studio report') },
    ),
  ],
  {
    styles: k.styles,
    fonts: k.fonts,
    computed: { profit: 'revenue - costs' },
    dataSchema: {
      type: 'object',
      required: ['month', 'revenue', 'costs', 'months', 'services'],
      properties: {
        month: text,
        revenue: amount,
        costs: amount,
        months: {
          type: 'array',
          items: {
            type: 'object',
            required: ['month', 'revenue', 'costs'],
            properties: { month: text, revenue: amount, costs: amount },
          },
        },
        services: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name', 'projects', 'amount'],
            properties: { name: text, projects: { type: 'integer' }, amount },
          },
        },
      },
    },
    sampleData: {
      month: 'November 2026',
      revenue: 48200,
      costs: 31650,
      months: [
        { month: 'Jun', revenue: 36400, costs: 27100 },
        { month: 'Jul', revenue: 33900, costs: 26800 },
        { month: 'Aug', revenue: 29700, costs: 25400 },
        { month: 'Sep', revenue: 41500, costs: 28900 },
        { month: 'Oct', revenue: 44100, costs: 30200 },
        { month: 'Nov', revenue: 48200, costs: 31650 },
      ],
      services: [
        { name: 'Branding', projects: 4, amount: 21800 },
        { name: 'Websites', projects: 2, amount: 17400 },
        { name: 'Print', projects: 7, amount: 9000 },
      ],
    },
  } as Parameters<typeof build.template>[1],
);

const signature = (field: string, label: string): Block =>
  build.block({ t: 'signature', field, label, width: 200, height: 50 } as Parameters<
    typeof build.block
  >[0]);

/** Two people sign it from links (adr/0222). */
export const serviceAgreement: TemplateDocument = build.template(
  [
    build.section(
      [
        build.heading(1, 'Service agreement', { style: 'title' }),
        p([
          'Between ',
          t('Harbour Studio Ltd', { bold: true }),
          ' and ',
          f('client.company', { marks: { bold: true } }),
          ', starting on ',
          f('start', { format: { type: 'date', dateStyle: 'long' } }),
          '.',
        ]),
        build.heading(2, 'Work and fee', { style: 'h2' }),
        p([f('work')]),
        p(['The fee is ', f('fee', { format: eur }), ', paid within 30 days of each invoice.']),
        build.heading(2, 'Ending the agreement', { style: 'h2' }),
        p('Either side may end this agreement with 30 days of written notice.'),
        build.row(
          [
            build.stack([
              p('FOR THE CLIENT', { style: 'label' }),
              signature('sign.client', 'Client signature'),
              p([f('client.name')], { style: 'small' }),
            ]),
            build.stack([
              p('FOR HARBOUR STUDIO', { style: 'label' }),
              signature('sign.studio', 'Studio signature'),
              p('Dana Reyes', { style: 'small' }),
            ]),
          ],
          { gap: 24, padding: { top: 32, right: 0, bottom: 0, left: 0 } },
        ),
      ],
      { footer: k.pageFooter('Service agreement') },
    ),
  ],
  {
    styles: k.styles,
    fonts: k.fonts,
    dataSchema: {
      type: 'object',
      required: ['client', 'start', 'work', 'fee'],
      properties: {
        client: {
          type: 'object',
          required: ['name', 'company'],
          properties: { name: text, company: text },
        },
        start: { type: 'string', format: 'date' },
        work: text,
        fee: { type: 'number', decimals: 2 },
      },
    },
    sampleData: {
      client: { name: 'Priya Raman', company: 'Lakeside Dental' },
      start: '2027-01-11',
      work: 'Harbour Studio designs and builds a new website with a booking form, and looks after it for twelve months.',
      fee: 7300,
    },
  } as Parameters<typeof build.template>[1],
);
