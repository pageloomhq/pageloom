import { Type } from '@sinclair/typebox';

/** A stack's own properties. The template schema in `core` checks the blocks and strokes. */
export const stackSchema = Type.Object({
  children: Type.Array(Type.Object({})),
  gap: Type.Optional(Type.Number({ minimum: 0 })),
  align: Type.Optional(Type.String()),
  padding: Type.Optional(Type.Object({})),
  background: Type.Optional(Type.Object({})),
  border: Type.Optional(Type.Object({})),
  cornerRadius: Type.Optional(Type.Number({ minimum: 0 })),
  opacity: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
});
