import type { Block, Run, TemplateDocument } from '../types';

const margins = { top: 56.69, right: 56.69, bottom: 56.69, left: 56.69 };

/** The example in docs/design/model.md. */
export const invoice: TemplateDocument = {
  formatVersion: 2,
  sections: [
    {
      id: 's1',
      page: { size: 'A4', orientation: 'portrait', margins },
      body: [
        {
          id: 'b1',
          t: 'heading',
          level: 1,
          runs: [
            { r: 'text', text: 'Invoice ' },
            { r: 'field', path: 'invoice.number' },
          ],
        },
        {
          id: 'b2',
          t: 'table',
          binding: 'items',
          headerRows: 1,
          columns: [
            { header: [{ r: 'text', text: 'Item' }], path: 'description' },
            {
              header: [{ r: 'text', text: 'Amount' }],
              path: 'amount',
              format: 'currency',
              align: 'end',
            },
          ],
        },
      ],
    },
  ],
  styles: { Body: { font: 'f1', size: 10 } },
  fonts: [{ id: 'f1', family: 'Inter', source: 'google' }],
};

/** A template with one section holding the given blocks, valid or not. */
export function withBlocks(body: unknown[]) {
  return { formatVersion: 2, sections: [{ id: 's1', page: { size: 'A4', margins }, body }] };
}

const runs: Run[] = [
  { r: 'text', text: 'a', marks: { bold: true, color: '#112233', link: '#p1' } },
  { r: 'field', path: 'total', format: { type: 'currency', currency: 'EUR', decimals: 2 } },
  { r: 'formula', mode: 'math', latex: 'x^2' },
  { r: 'pageNumber', format: 'i', scope: 'section' },
  { r: 'pageCount' },
  { r: 'runningTitle', level: 1 },
  { r: 'ref', target: 'p1', show: 'page' },
  { r: 'now', format: 'date', timeZone: 'UTC' },
  { r: 'image', source: { kind: 'asset', assetId: 'ast_1' }, height: 12 },
  { r: 'break' },
];

const text: Block = { id: 'c1', t: 'paragraph', runs: [] };
const black = { kind: 'solid', color: '#000000' } as const;

const everyBlock: Block[] = [
  {
    id: 'p1',
    t: 'paragraph',
    runs,
    style: 'Body',
    name: 'Intro',
    keepWithNext: true,
    breakBeforeIfLessThan: 'content',
    bookmark: 'Intro',
    styleWhen: [{ when: 'total > 0', style: { color: '#000000' } }],
    caption: { kind: 'figure', position: 'below', runs: [], numbered: true },
    effects: [{ kind: 'blur', radius: 1 }],
  },
  { id: 'p2', t: 'list', ordered: true, items: [[text]] },
  {
    id: 'p3',
    t: 'table',
    columns: [{ width: '40%' }, { width: 'fill', min: 20 }],
    rows: [[{ blocks: [{ ...text, id: 'c2' }], colspan: 2 }, null]],
    footer: 'none',
    rowHeights: [{ mode: 'min', value: 12 }],
  },
  {
    id: 'p4',
    t: 'row',
    gap: 4,
    widths: [100, 'auto'],
    border: { top: { width: 1, paint: black } },
    background: {
      kind: 'linear',
      angle: 90,
      stops: [
        { at: 0, color: '#ffffff' },
        { at: 1, color: '#000000' },
      ],
    },
    children: [],
  },
  { id: 'p5', t: 'columns', count: 2, children: [] },
  {
    id: 'p6',
    t: 'canvas',
    height: 'page',
    children: [{ frame: { x: 0, y: 0, w: 10, h: 10 }, block: { ...text, id: 'c3' } }],
  },
  {
    id: 'p7',
    t: 'image',
    source: { kind: 'binding', path: 'logo' },
    fit: 'cover',
    alt: 'Company logo',
  },
  { id: 'p8', t: 'formula', mode: 'chem', latex: 'H2O', display: 'block' },
  { id: 'p9', t: 'qr', value: { binding: 'url' } },
  { id: 'p10', t: 'shape', kind: 'rect', fill: black },
  { id: 'p11', t: 'signature', field: 'buyer', name: 'Buyer signature' },
  { id: 'p12', t: 'chart', kind: 'bar', binding: 'sales' },
  { id: 'p13', t: 'keyValue', layout: 'inline', items: [{ label: [], value: [] }] },
  { id: 'p14', t: 'address', binding: 'customer.address', lines: 'auto' },
  { id: 'p15', t: 'repeat', binding: 'orders', children: [] },
  { id: 'p16', t: 'if', when: 'paid', children: [], else: [] },
  { id: 'p17', t: 'component', ref: 'terms' },
  { id: 'p18', t: 'toc', levels: [1, 2] },
  { id: 'p19', t: 'pageBreak', ifLessThan: 113 },
  { id: 'p20', t: 'horizontalRule' },
  { id: 'p21', t: 'x-acme/rating', props: { stars: 4 } },
];

export const fullTemplate: TemplateDocument = {
  formatVersion: 2,
  sections: [
    {
      id: 's1',
      page: {
        size: { width: 200, height: 300 },
        margins,
        background: { color: '#ffffff', pdf: { assetId: 'ast_2', page: 1 } },
      },
      header: { default: [], first: null },
      overlay: [],
      body: everyBlock,
      numbering: 'section',
    },
  ],
  styles: { Body: { font: 'f1', size: 10, align: 'justify', fallback: ['Noto Sans'] } },
  components: { terms: [{ ...text, id: 'c4' }] },
  fonts: [{ id: 'f1', family: 'Inter', source: 'google', assetId: 'ast_inter', weights: [400] }],
  computed: { total: 'sum(items, price)' },
  dataSchema: {},
  sampleData: { total: 1, t: 'not a block' },
};
