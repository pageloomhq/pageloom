import { Type } from '@sinclair/typebox';

/** `ifLessThan`, in points: the break is made only if less room than that is left on the page. */
export const pageBreakSchema = Type.Object({
  ifLessThan: Type.Optional(Type.Number({ minimum: 0 })),
});
