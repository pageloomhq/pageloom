import { Type } from '@sinclair/typebox';

/** A QR code's own properties. */
export const qrSchema = Type.Object({
  value: Type.Union([Type.String(), Type.Object({ binding: Type.String({ minLength: 1 }) })]),
  alt: Type.Optional(Type.String()),
});
