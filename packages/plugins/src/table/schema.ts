import { Type } from '@sinclair/typebox';

/** A table's own properties. The template schema in `core` checks the columns themselves. */
export const tableSchema = Type.Object({
  binding: Type.Optional(Type.String()),
  columns: Type.Array(Type.Object({})),
  headerRows: Type.Optional(Type.Integer({ minimum: 0, maximum: 3 })),
  repeatHeaderRows: Type.Optional(Type.Boolean()),
  minRowsTop: Type.Optional(Type.Integer({ minimum: 0 })),
  minRowsBottom: Type.Optional(Type.Integer({ minimum: 0 })),
  whenEmpty: Type.Optional(Type.Union([Type.Literal('row'), Type.Literal('hide')])),
});
