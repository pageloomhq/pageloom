import { Type } from '@sinclair/typebox';

/** A shape's own properties. The template schema in `core` checks the stroke and fill. */
export const shapeSchema = Type.Object({
  kind: Type.String(),
  d: Type.Optional(Type.String()),
  stroke: Type.Optional(Type.Object({})),
  fill: Type.Optional(Type.Object({})),
});
