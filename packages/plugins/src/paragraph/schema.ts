import { Type } from '@sinclair/typebox';

/** A paragraph's own properties. The template schema in `core` checks the runs themselves. */
export const paragraphSchema = Type.Object({
  runs: Type.Array(Type.Unknown()),
  paragraph: Type.Optional(Type.Object({})),
});
