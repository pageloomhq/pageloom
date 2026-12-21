import { Type } from '@sinclair/typebox';
import type { DataSchemaNode } from '../../data/schema';
import type {
  FontRef,
  FootnoteSettings,
  HeaderFooterSet,
  LineNumbers,
  PagePreset,
  PageSetup,
  SampleSet,
  Section,
  TemplateDocument,
} from '../types';
import { block, pageItem } from './block';
import {
  blocks,
  box,
  color,
  id,
  imageSource,
  jsonObject,
  paint,
  partialBox,
  pdfPageRef,
  stroke,
} from './common';
import {
  boolean,
  count,
  integer,
  list,
  literal,
  nil,
  nonEmpty,
  object,
  oneOfStrings,
  positivePt,
  pt,
  record,
  string,
  union,
  withDefault,
} from './helpers';
import { marks, numberScope, run, runs, style, styleRef } from './text';

export const SCHEMA_ID = 'urn:pageloom:schema:template:2';

const isoSizes = (series: 'A' | 'B') =>
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `${series}${n}`);

export const PAGE_PRESETS = [
  ...isoSizes('A'),
  ...isoSizes('B'),
  'C4',
  'C5',
  'C6',
  'DL',
  'Letter',
  'Legal',
  'Tabloid',
  'Ledger',
  'Executive',
  'Statement',
  'JIS-B4',
  'JIS-B5',
  'Receipt58',
  'Receipt80',
] as PagePreset[];

const pageSetup = object<PageSetup>()(
  {
    size: union(
      oneOfStrings(...PAGE_PRESETS),
      object<{ width: number; height: number }>()({ width: positivePt, height: positivePt }, {}),
    ),
    margins: box,
  },
  {
    orientation: withDefault(oneOfStrings('portrait', 'landscape'), 'portrait'),
    continuous: boolean,
    firstPageMargins: withDefault(partialBox, {}),
    mirrored: boolean,
    gutter: object<NonNullable<PageSetup['gutter']>>()(
      { size: pt, edge: oneOfStrings('left', 'top') },
      {},
    ),
    headerDistance: pt,
    footerDistance: pt,
    background: withDefault(
      object<NonNullable<PageSetup['background']>>()(
        {},
        {
          color,
          image: imageSource,
          pdf: pdfPageRef,
          perPage: oneOfStrings('all', 'first', 'rest'),
        },
      ),
      {},
    ),
    bleed: pt,
    cropMarks: boolean,
  },
);

const headerFooterSet = object<HeaderFooterSet>()(
  {},
  {
    default: blocks,
    first: union(blocks, nil),
    even: union(blocks, nil),
    last: union(blocks, nil),
  },
);

const section = object<Section>()(
  { id, page: pageSetup, body: blocks },
  {
    header: headerFooterSet,
    footer: headerFooterSet,
    underlay: withDefault(list(pageItem), []),
    overlay: withDefault(list(pageItem), []),
    orderBinding: nonEmpty,
    linkToPrevious: withDefault(boolean, true),
    fitToPages: count,
    when: nonEmpty,
    forEach: nonEmpty,
    numbering: withDefault(numberScope, 'document'),
    firstNumber: withDefault(integer(1, 1_000_000), 1),
    footnotes: object<FootnoteSettings>()(
      {},
      {
        numbering: oneOfStrings('document', 'section', 'page'),
        format: oneOfStrings('1', 'a', 'i', '*'),
      },
    ),
    lineNumbers: object<LineNumbers>()(
      {},
      {
        every: integer(1, 100),
        restart: oneOfStrings('page', 'section', 'document'),
        distance: pt,
      },
    ),
    meta: withDefault(jsonObject, {}),
  },
);

const fontRef = object<FontRef>()(
  { id, family: nonEmpty, source: oneOfStrings('builtin', 'google', 'upload', 'workspace') },
  {
    assetId: nonEmpty,
    weights: list(integer(1, 1000)),
    styles: list(oneOfStrings('normal', 'italic')),
  },
);

const sampleSet = object<SampleSet>()({ id, name: string, data: jsonObject }, {});

const document = object<TemplateDocument>()(
  { formatVersion: literal(2), sections: list(section) },
  {
    styles: withDefault(record(styleRef), {}),
    components: withDefault(record(blocks), {}),
    fonts: withDefault(list(fontRef), []),
    computed: withDefault(record(string), {}),
    dataSchema: withDefault(Type.Unsafe<DataSchemaNode>({ type: 'object' }), {}),
    sampleData: withDefault(jsonObject, {}),
    sampleSets: withDefault(list(sampleSet), []),
    language: nonEmpty,
    translations: withDefault(record(record(runs)), {}),
    languageFrom: nonEmpty,
    title: nonEmpty,
    pdfUA: literal('1'),
    meta: withDefault(jsonObject, {}),
  },
);

/** The published JSON Schema (draft 2020-12). */
export const templateSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: SCHEMA_ID,
  title: 'Pageloom template (model v2)',
  ...document,
  $defs: { Block: block, Marks: marks, Paint: paint, Run: run, Stroke: stroke, Style: style },
};
