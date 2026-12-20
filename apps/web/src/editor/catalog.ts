// What the Add panel inserts (docs/design/editor.md, "Panels and tools"): the smallest valid block of each
// kind, which the Properties panel then fills in. Kinds that need a later panel say which one.
import type { Block, TemplateDocument } from '@pageloom/core';
import { t } from '../i18n';

export interface BlockKind {
  id: string;
  label: string;
  /** A new block with this ID. */
  create?: (id: string) => Block;
  /** Why it can't be added yet. */
  later?: string;
  /** Added from another panel instead: pictures come from the asset library. */
  picker?: 'assets' | 'components';
  /** Size on a design canvas, in points. */
  size: { w: number; h: number };
}

const text = (value: string) => [{ r: 'text' as const, text: value }];

export const BLOCK_KINDS: BlockKind[] = [
  {
    id: 'paragraph',
    label: t('ed.catalog.text', 'Text'),
    create: (id) => ({ id, t: 'paragraph', runs: text(t('ed.catalog.text', 'Text')) }),
    size: { w: 220, h: 20 },
  },
  {
    id: 'heading',
    label: t('ed.catalog.heading', 'Heading'),
    create: (id) => ({
      id,
      t: 'heading',
      level: 2,
      runs: text(t('ed.catalog.heading', 'Heading')),
    }),
    size: { w: 260, h: 28 },
  },
  {
    id: 'list',
    label: t('ed.catalog.list', 'List'),
    create: (id) => ({
      id,
      t: 'list',
      ordered: false,
      items: [[{ id: `${id}-1`, t: 'paragraph', runs: text(t('ed.catalog.item', 'Item')) }]],
    }),
    size: { w: 220, h: 40 },
  },
  {
    id: 'table',
    label: t('ed.catalog.table', 'Table'),
    create: (id) => ({
      id,
      t: 'table',
      columns: [{ width: 'fill' }, { width: 'fill' }],
      rows: [
        [
          { blocks: [{ id: `${id}-a1`, t: 'paragraph', runs: text('') }] },
          { blocks: [{ id: `${id}-b1`, t: 'paragraph', runs: text('') }] },
        ],
        [
          { blocks: [{ id: `${id}-a2`, t: 'paragraph', runs: text('') }] },
          { blocks: [{ id: `${id}-b2`, t: 'paragraph', runs: text('') }] },
        ],
      ],
    }),
    size: { w: 300, h: 60 },
  },
  {
    id: 'formula',
    label: t('ed.catalog.formula', 'Formula'),
    create: (id) => ({
      id,
      t: 'formula',
      mode: 'math',
      latex: 'a^2 + b^2 = c^2',
      display: 'block',
    }),
    size: { w: 160, h: 30 },
  },
  {
    id: 'qr',
    label: t('ed.catalog.qrCode', 'QR code'),
    create: (id) => ({ id, t: 'qr', value: 'https://example.com' }),
    size: { w: 72, h: 72 },
  },
  {
    id: 'barcode',
    label: t('ed.catalog.barcode', 'Barcode'),
    create: (id) => ({ id, t: 'barcode', value: '012345678905', symbology: 'code128' }),
    size: { w: 160, h: 50 },
  },
  {
    id: 'shape',
    label: t('ed.catalog.shape', 'Shape'),
    create: (id) => ({
      id,
      t: 'shape',
      kind: 'rect',
      stroke: { width: 1, paint: { kind: 'solid', color: '#1f2937' } },
    }),
    size: { w: 100, h: 60 },
  },
  {
    id: 'keyValue',
    label: t('ed.catalog.keyValueList', 'Key-value list'),
    create: (id) => ({
      id,
      t: 'keyValue',
      layout: 'columns',
      items: [
        {
          label: text(t('ed.catalog.label', 'Label')),
          value: text(t('ed.catalog.value', 'Value')),
        },
      ],
    }),
    size: { w: 220, h: 20 },
  },
  {
    id: 'horizontalRule',
    label: t('ed.catalog.line', 'Line'),
    create: (id) => ({ id, t: 'horizontalRule' }),
    size: { w: 220, h: 4 },
  },
  {
    id: 'pageBreak',
    label: t('ed.catalog.pageBreak', 'Page break'),
    create: (id) => ({ id, t: 'pageBreak' }),
    size: { w: 0, h: 0 },
  },
  {
    id: 'toc',
    label: t('ed.catalog.contents', 'Contents'),
    create: (id) => ({ id, t: 'toc', levels: [1, 2, 3] }),
    size: { w: 0, h: 0 },
  },
  {
    id: 'image',
    label: t('ed.catalog.image', 'Image'),
    picker: 'assets',
    size: { w: 0, h: 0 },
  },
  {
    id: 'chart',
    label: t('ed.catalog.chart', 'Chart'),
    create: (id) => ({
      id,
      t: 'chart',
      kind: 'bar',
      binding: 'items',
      props: { label: 'label', values: ['value'] },
    }),
    size: { w: 300, h: 200 },
  },
  {
    id: 'formField',
    label: t('ed.catalog.formField', 'Form field'),
    create: (id) => ({
      id,
      t: 'formField',
      field: 'field',
      label: t('ed.catalog.formField', 'Form field'),
    }),
    size: { w: 200, h: 18 },
  },
  {
    id: 'signature',
    label: t('ed.catalog.signature', 'Signature'),
    create: (id) => ({
      id,
      t: 'signature',
      field: 'signature',
      label: t('ed.catalog.signature', 'Signature'),
    }),
    size: { w: 200, h: 40 },
  },
  {
    id: 'code',
    label: t('ed.catalog.code', 'Code'),
    create: (id) => ({ id, t: 'code', code: '' }),
    size: { w: 300, h: 60 },
  },
  {
    id: 'address',
    label: t('ed.catalog.address', 'Address'),
    later: t('ed.catalog.addressesNeedTheData', 'Addresses need the data panel.'),
    size: { w: 0, h: 0 },
  },
  {
    id: 'component',
    label: t('ed.catalog.component', 'Component'),
    picker: 'components',
    size: { w: 0, h: 0 },
  },
];

/** Kinds that make no sense on a design canvas. */
export const FLOW_ONLY = new Set(['pageBreak', 'toc']);

/** Every ID in a template: section and block IDs share one space. */
export function usedIds(template: TemplateDocument): Set<string> {
  const ids = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) for (const item of value) visit(item);
    else if (value && typeof value === 'object') {
      const object = value as Record<string, unknown>;
      if (typeof object.id === 'string') ids.add(object.id);
      for (const child of Object.values(object))
        if (child && typeof child === 'object') visit(child);
    }
  };
  visit(template.sections);
  if (template.components) visit(template.components);
  return ids;
}

/** A short ID not yet used in the template. `random` is for tests. */
export function newId(template: TemplateDocument, random: () => number = Math.random): string {
  const used = usedIds(template);
  for (;;) {
    const id = `b${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, '0')}`;
    // The children a kind creates take `${id}-…`, so the base must be free as a prefix too.
    if (![...used].some((taken) => taken === id || taken.startsWith(`${id}-`))) return id;
  }
}
