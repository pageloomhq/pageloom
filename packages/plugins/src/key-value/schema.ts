import { Type } from '@sinclair/typebox';

/** A key-value list's own properties. The template schema in `core` checks the runs. */
export const keyValueSchema = Type.Object({
  layout: Type.Union([Type.Literal('columns'), Type.Literal('inline')]),
  labelWidth: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
  binding: Type.Optional(Type.String()),
  items: Type.Optional(Type.Array(Type.Object({}))),
});
