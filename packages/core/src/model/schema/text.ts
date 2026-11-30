import type { ListStyle, Marks, ParagraphStyle, Run, Style, TabStop } from '../types';
import { color, edgeAlign, format, imageSource, paintRef } from './common';
import {
  boolean,
  count,
  integer,
  length,
  list,
  literal,
  nonEmpty,
  number,
  object,
  oneOfIntegers,
  oneOfStrings,
  positive,
  ref,
  string,
  union,
} from './helpers';

export const runRef = ref<Run>('Run');
export const runs = list(runRef);
export const marksRef = ref<Marks>('Marks');
export const styleRef = ref<Style>('Style');

const markProps = {
  bold: boolean,
  italic: boolean,
  underline: boolean,
  strike: boolean,
  script: oneOfStrings('super', 'sub'),
  font: nonEmpty,
  size: positive,
  color,
  highlight: color,
  letterSpacing: number,
  link: nonEmpty,
  lang: nonEmpty,
  outline: object<NonNullable<Marks['outline']>>()({ width: length, paint: paintRef }, {}),
  shadow: object<NonNullable<Marks['shadow']>>()(
    { dx: number, dy: number, color },
    { blur: length },
  ),
};

export const marks = object<Marks>()({}, markProps);

const breakKind = oneOfStrings('page', 'oddPage', 'evenPage', 'column');

export const flowProps = {
  keepTogether: boolean,
  keepWithNext: boolean,
  breakBefore: breakKind,
  breakAfter: breakKind,
  orphans: count,
  widows: count,
  allowSplit: boolean,
  anchor: oneOfStrings('flow', 'bottomOfPage', 'bottomOfLastPage'),
  breakBeforeIfLessThan: union(length, literal('content')),
};

const tabStop = object<TabStop>()(
  { position: length, kind: oneOfStrings('left', 'center', 'right', 'decimal') },
  { leader: oneOfStrings('none', 'dot', 'dash', 'line') },
);

const listStyle = object<ListStyle>()(
  {
    kind: oneOfStrings('bullet', 'number', 'check'),
    level: integer(0, 5),
  },
  { format: string, start: integer(0), restart: boolean },
);

const paragraphProps = {
  align: oneOfStrings('start', 'center', 'end', 'justify'),
  lineHeight: positive,
  spaceBefore: length,
  spaceAfter: length,
  indent: object<NonNullable<ParagraphStyle['indent']>>()(
    {},
    { start: length, end: length, firstLine: number, hanging: length },
  ),
  tabStops: list(tabStop),
  direction: oneOfStrings('ltr', 'rtl', 'auto'),
  list: listStyle,
};

export const style = object<Style>()(
  {},
  {
    ...markProps,
    ...flowProps,
    ...paragraphProps,
    weight: integer(1, 1000),
    fallback: list(nonEmpty),
  },
);

const formulaMode = oneOfStrings('math', 'chem');
export const numberScope = oneOfStrings('document', 'section', 'record');
export { edgeAlign, formulaMode };

export const run = union(
  object<Extract<Run, { r: 'text' }>>()({ r: literal('text'), text: string }, { marks: marksRef }),
  object<Extract<Run, { r: 'field' }>>()(
    { r: literal('field'), path: nonEmpty },
    { format, marks: marksRef },
  ),
  object<Extract<Run, { r: 'formula' }>>()(
    { r: literal('formula'), mode: formulaMode, latex: string },
    {},
  ),
  object<Extract<Run, { r: 'pageNumber' | 'pageCount' }>>()(
    { r: oneOfStrings('pageNumber', 'pageCount') },
    { format: oneOfStrings('1', 'i', 'I', 'a', 'A'), scope: numberScope },
  ),
  object<Extract<Run, { r: 'runningTitle' }>>()(
    { r: literal('runningTitle'), level: oneOfIntegers(1, 2, 3) },
    {},
  ),
  object<Extract<Run, { r: 'ref' }>>()(
    { r: literal('ref'), target: nonEmpty, show: oneOfStrings('number', 'title', 'page') },
    {},
  ),
  object<Extract<Run, { r: 'now' }>>()({ r: literal('now'), format }, { timeZone: nonEmpty }),
  object<Extract<Run, { r: 'image' }>>()(
    { r: literal('image'), source: imageSource, height: positive },
    {},
  ),
  object<Extract<Run, { r: 'break' }>>()({ r: literal('break') }, {}),
);
