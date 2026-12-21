import type {
  DropCap,
  ListStyle,
  Marks,
  ParagraphFormat,
  ParagraphStyle,
  Run,
  Style,
  TabStop,
} from '../types';
import { color, edgeAlign, format, imageSource, paintRef } from './common';
import {
  boolean,
  count,
  integer,
  label,
  list,
  literal,
  nonEmpty,
  object,
  oneOfIntegers,
  oneOfStrings,
  positive,
  positivePt,
  pt,
  ref,
  signedPt,
  string,
  union,
  withDefault,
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
  size: positivePt,
  color,
  highlight: color,
  letterSpacing: signedPt,
  link: nonEmpty,
  lang: nonEmpty,
  hyphenate: boolean,
  outline: object<NonNullable<Marks['outline']>>()({ width: pt, paint: paintRef }, {}),
  shadow: object<NonNullable<Marks['shadow']>>()(
    { dx: signedPt, dy: signedPt, color },
    { blur: pt },
  ),
};

// Redaction marks runs only: a named style would hide text that bookmarks and references show.
export const marks = object<Marks>()({}, { ...markProps, redact: label });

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
  breakBeforeIfLessThan: union(pt, literal('content')),
};

const tabStop = object<TabStop>()(
  { position: pt, kind: oneOfStrings('left', 'center', 'right', 'decimal') },
  { leader: oneOfStrings('none', 'dot', 'dash', 'line') },
);

const listStyle = object<ListStyle>()(
  {
    kind: oneOfStrings('bullet', 'number', 'check'),
    level: integer(0, 5),
  },
  { format: string, start: integer(0), restart: boolean },
);

const dropCap = object<DropCap>()({ lines: integer(2, 6) }, { gap: pt });

const paragraphProps = {
  align: oneOfStrings('start', 'center', 'end', 'justify'),
  lineHeight: positive,
  spaceBefore: pt,
  spaceAfter: pt,
  indent: withDefault(
    object<NonNullable<ParagraphStyle['indent']>>()(
      {},
      { start: pt, end: pt, firstLine: signedPt, hanging: pt },
    ),
    {},
  ),
  tabStops: list(tabStop),
  hyphenate: boolean,
  direction: oneOfStrings('ltr', 'rtl', 'auto'),
  list: listStyle,
  dropCap,
};

export const paragraphFormat = object<ParagraphFormat>()({}, paragraphProps);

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
  object<Extract<Run, { r: 'text' }>>()(
    { r: literal('text'), text: string },
    { marks: withDefault(marksRef, {}) },
  ),
  object<Extract<Run, { r: 'field' }>>()(
    { r: literal('field'), path: nonEmpty },
    { format, marks: withDefault(marksRef, {}) },
  ),
  object<Extract<Run, { r: 'formula' }>>()(
    { r: literal('formula'), mode: formulaMode, latex: string },
    { binding: nonEmpty },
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
  object<Extract<Run, { r: 'footnote' }>>()({ r: literal('footnote'), runs }, {}),
  object<Extract<Run, { r: 'now' }>>()({ r: literal('now'), format }, { timeZone: nonEmpty }),
  object<Extract<Run, { r: 'image' }>>()(
    { r: literal('image'), source: imageSource, height: positivePt },
    {},
  ),
  object<Extract<Run, { r: 'ruby' }>>()(
    { r: literal('ruby'), base: nonEmpty, text: nonEmpty },
    { marks: withDefault(marksRef, {}) },
  ),
  object<Extract<Run, { r: 'break' }>>()({ r: literal('break') }, {}),
);
