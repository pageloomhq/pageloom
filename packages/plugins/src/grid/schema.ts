import { Type } from '@sinclair/typebox';

/** A grid's own properties. The template schema in `core` checks the blocks, widths and strokes. */
export const gridSchema = Type.Object({
  children: Type.Array(Type.Object({})),
  gap: Type.Optional(Type.Number({ minimum: 0 })),
  align: Type.Optional(Type.String()),
  columns: Type.Optional(Type.Integer({ minimum: 1 })),
  widths: Type.Optional(Type.Array(Type.Union([Type.Number(), Type.String()]))),
  padding: Type.Optional(Type.Object({})),
  background: Type.Optional(Type.Object({})),
  border: Type.Optional(Type.Object({})),
  cornerRadius: Type.Optional(Type.Number({ minimum: 0 })),
  opacity: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
});
