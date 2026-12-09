import { Type } from '@sinclair/typebox';

/** The block's own properties. The template schema in `core` checks the blocks inside it. */
export const columnsSchema = Type.Object({
  count: Type.Integer({ minimum: 1 }),
  children: Type.Array(Type.Object({})),
  widths: Type.Optional(Type.Array(Type.Number({ minimum: 0 }))),
  gap: Type.Optional(Type.Number({ minimum: 0 })),
});
