import type {
  BlockBase,
  BlockContent,
  CanvasItem,
  Caption,
  Column,
  Frame,
  ImageWrap,
  KeyValueItem,
  PageItem,
  PluginBlock,
  RowHeight,
  StyleRule,
  TableCell,
  TableProps,
} from '../types';
import {
  align,
  blockRef,
  blocks,
  border,
  box,
  edgeAlign,
  effect,
  format,
  id,
  imageAdjust,
  imageSource,
  jsonObject,
  paintRef,
  strokeRef,
  value,
  verticalAlign,
  width,
} from './common';
import {
  boolean,
  count,
  integer,
  list,
  literal,
  nil,
  nonEmpty,
  number,
  object,
  oneOfIntegers,
  oneOfStrings,
  patterned,
  positive,
  pt,
  ratio,
  signedPt,
  string,
  union,
  withDefault,
} from './helpers';
import { PATTERNS } from './patterns';
import { flowProps, formulaMode, paragraphFormat, runs, styleRef } from './text';

const styleRule = object<StyleRule>()({ when: nonEmpty, style: styleRef }, {});

const caption = object<Caption>()(
  {
    kind: oneOfStrings('figure', 'table', 'equation'),
    position: oneOfStrings('above', 'below'),
    runs,
    numbered: boolean,
  },
  {},
);

const baseOptional = {
  name: string,
  style: nonEmpty,
  styleWhen: withDefault(list(styleRule), []),
  caption,
  bookmark: union(boolean, string),
  layer: oneOfStrings('print', 'screen'),
  effects: withDefault(list(effect), []),
  meta: withDefault(jsonObject, {}),
  ...flowProps,
};

const column = object<Column>()(
  {},
  {
    width: withDefault(width, 'fill'),
    min: pt,
    header: runs,
    path: nonEmpty,
    cell: runs,
    footer: runs,
    format,
    align,
  },
);

const tableCell = object<TableCell>()(
  { blocks },
  {
    colspan: withDefault(count, 1),
    rowspan: withDefault(count, 1),
    align,
    valign: verticalAlign,
    background: paintRef,
    borders: withDefault(border, {}),
  },
);

const rowHeight = object<RowHeight>()(
  { mode: oneOfStrings('auto', 'min', 'exact') },
  { value: pt },
);

const frame = object<Frame>()(
  { x: signedPt, y: signedPt, w: pt, h: pt },
  { rotation: withDefault(number, 0) },
);

export const canvasItem = object<CanvasItem>()(
  { frame, block: blockRef },
  {
    pushDown: withDefault(boolean, false),
    locked: withDefault(boolean, false),
    textWrap: object<{ gap?: number }>()({}, { gap: pt }),
    flowInto: id,
    writingMode: oneOfStrings('vertical-rl'),
  },
);

export const pageItem = object<PageItem>()(
  { frame, block: blockRef },
  {
    pushDown: withDefault(boolean, false),
    locked: withDefault(boolean, false),
    pages: withDefault(oneOfStrings('all', 'first', 'rest', 'odd', 'even', 'last'), 'all'),
  },
);

type Content<T extends BlockContent['t']> = BlockBase & Extract<BlockContent, { t: T }>;

export const block = union(
  object<Content<'paragraph' | 'heading'>>()(
    { id, t: oneOfStrings('paragraph', 'heading'), runs },
    {
      ...baseOptional,
      level: oneOfIntegers(1, 2, 3, 4, 5, 6),
      paragraph: withDefault(paragraphFormat, {}),
    },
  ),
  object<Content<'list'>>()(
    { id, t: literal('list'), ordered: boolean, items: list(blocks) },
    { ...baseOptional, binding: nonEmpty },
  ),
  object<BlockBase & { t: 'table' } & TableProps>()(
    { id, t: literal('table'), columns: list(column) },
    {
      ...baseOptional,
      binding: nonEmpty,
      rows: list(list(union(tableCell, nil))),
      headerRows: withDefault(integer(0, 3), 1),
      repeatHeaderRows: withDefault(boolean, true),
      headerColumn: withDefault(boolean, false),
      footer: withDefault(oneOfStrings('lastPage', 'everyPage', 'none'), 'lastPage'),
      rowHeights: withDefault(list(rowHeight), []),
      carryForward: nonEmpty,
      continuationRows: withDefault(
        object<NonNullable<TableProps['continuationRows']>>()({}, { top: runs, bottom: runs }),
        {},
      ),
      allowRowSplit: withDefault(boolean, true),
      minRowsTop: withDefault(count, 2),
      minRowsBottom: withDefault(count, 2),
      whenEmpty: withDefault(oneOfStrings('row', 'hide'), 'row'),
      columnsFrom: object<NonNullable<TableProps['columnsFrom']>>()(
        { binding: nonEmpty, header: runs, cell: runs },
        { insertAfter: nonEmpty, max: count },
      ),
      groups: object<NonNullable<TableProps['groups']>>()(
        { by: nonEmpty },
        {
          header: runs,
          subtotal: object<NonNullable<NonNullable<TableProps['groups']>['subtotal']>>()(
            { columns: list(nonEmpty) },
            { label: runs },
          ),
        },
      ),
      rowStyleWhen: withDefault(list(styleRule), []),
    },
  ),
  object<Content<'stack' | 'row' | 'grid'>>()(
    { id, t: oneOfStrings('stack', 'row', 'grid'), children: blocks },
    {
      ...baseOptional,
      gap: withDefault(pt, 0),
      align,
      padding: box,
      background: paintRef,
      border: withDefault(border, {}),
      cornerRadius: pt,
      opacity: ratio,
      columns: count,
      widths: list(width),
    },
  ),
  object<Content<'columns'>>()(
    { id, t: literal('columns'), count, children: blocks },
    { ...baseOptional, widths: list(pt), gap: withDefault(pt, 0) },
  ),
  object<Content<'canvas'>>()(
    {
      id,
      t: literal('canvas'),
      height: union(pt, literal('page')),
      children: list(canvasItem),
    },
    baseOptional,
  ),
  object<Content<'image'>>()(
    { id, t: literal('image'), source: imageSource },
    {
      ...baseOptional,
      fit: withDefault(oneOfStrings('contain', 'cover', 'stretch', 'none'), 'contain'),
      alt: string,
      width: positive,
      align: withDefault(
        object<{ x: 'start' | 'center' | 'end'; y: 'start' | 'center' | 'end' }>()(
          { x: edgeAlign, y: edgeAlign },
          {},
        ),
        { x: 'center', y: 'center' },
      ),
      opacity: withDefault(ratio, 1),
      cornerRadius: withDefault(pt, 0),
      maxDpi: positive,
      adjust: withDefault(imageAdjust, {}),
      wrap: object<ImageWrap>()({ side: oneOfStrings('left', 'right') }, { gap: pt }),
    },
  ),
  object<Content<'formula'>>()(
    {
      id,
      t: literal('formula'),
      mode: formulaMode,
      latex: string,
      display: literal('block'),
    },
    { ...baseOptional, numbered: boolean, binding: nonEmpty },
  ),
  object<Content<'qr' | 'barcode'>>()(
    { id, t: oneOfStrings('qr', 'barcode'), value },
    { ...baseOptional, symbology: nonEmpty, alt: string },
  ),
  object<Content<'shape'>>()(
    { id, t: literal('shape'), kind: oneOfStrings('line', 'rect', 'ellipse', 'path') },
    {
      ...baseOptional,
      d: string,
      stroke: strokeRef,
      fill: paintRef,
      cornerRadius: pt,
      opacity: ratio,
    },
  ),
  object<Content<'signature' | 'formField'>>()(
    { id, t: oneOfStrings('signature', 'formField'), field: nonEmpty },
    {
      ...baseOptional,
      kind: nonEmpty,
      // Fillable fields (adr/0176).
      label: nonEmpty,
      options: list(string),
      width: positive,
      height: positive,
      required: boolean,
      readOnly: boolean,
      maxLength: integer(1, 100_000),
      fontSize: number,
    },
  ),
  object<Content<'code'>>()(
    { id, t: literal('code') },
    {
      ...baseOptional,
      code: string,
      binding: nonEmpty,
      language: oneOfStrings('js', 'ts', 'json', 'python', 'sql', 'shell', 'html', 'xml', 'css'),
      lineNumbers: boolean,
      font: nonEmpty,
    },
  ),
  object<Content<'chart'>>()(
    {
      id,
      t: literal('chart'),
      kind: oneOfStrings('bar', 'line', 'pie', 'progress', 'sparkline', 'rating', 'kpi'),
      binding: nonEmpty,
    },
    { ...baseOptional, props: jsonObject },
  ),
  object<Content<'keyValue'>>()(
    { id, t: literal('keyValue'), layout: oneOfStrings('columns', 'inline') },
    {
      ...baseOptional,
      labelWidth: pt,
      binding: nonEmpty,
      items: list(object<KeyValueItem>()({ label: runs, value: runs }, {})),
    },
  ),
  object<Content<'address'>>()(
    { id, t: literal('address'), binding: nonEmpty },
    { ...baseOptional, country: nonEmpty, lines: union(literal('auto'), count) },
  ),
  object<Content<'repeat'>>()(
    { id, t: literal('repeat'), binding: nonEmpty, children: blocks },
    { ...baseOptional, where: nonEmpty, sortBy: nonEmpty, groupBy: nonEmpty },
  ),
  object<Content<'if'>>()(
    { id, t: literal('if'), when: nonEmpty, children: blocks },
    { ...baseOptional, else: withDefault(blocks, []) },
  ),
  object<Content<'component'>>()({ id, t: literal('component'), ref: nonEmpty }, baseOptional),
  object<Content<'toc'>>()({ id, t: literal('toc'), levels: list(integer(1, 6)) }, baseOptional),
  object<Content<'pageBreak'>>()(
    { id, t: literal('pageBreak') },
    { ...baseOptional, ifLessThan: pt },
  ),
  object<Content<'horizontalRule' | 'sectionBreak'>>()(
    { id, t: oneOfStrings('horizontalRule', 'sectionBreak') },
    baseOptional,
  ),
  object<PluginBlock>()(
    { id, t: patterned<PluginBlock['t']>(PATTERNS.pluginType) },
    { ...baseOptional, props: jsonObject },
  ),
);
