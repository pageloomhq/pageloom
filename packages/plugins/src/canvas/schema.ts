import { Type } from '@sinclair/typebox';

/** A canvas's own properties. The template schema in `core` checks the frames and blocks. */
export const canvasSchema = Type.Object({
  height: Type.Union([Type.Number({ minimum: 0 }), Type.Literal('page')]),
  children: Type.Array(Type.Object({})),
});
