import { Type } from '@sinclair/typebox';

/** An image's own properties. The template schema in `core` checks the source and the rest. */
export const imageSchema = Type.Object({
  source: Type.Object({}),
  fit: Type.Optional(Type.String()),
  alt: Type.Optional(Type.String()),
  width: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
  align: Type.Optional(Type.Object({})),
  opacity: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  cornerRadius: Type.Optional(Type.Number({ minimum: 0 })),
});
