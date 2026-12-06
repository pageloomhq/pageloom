import { Type } from '@sinclair/typebox';

/** A barcode's own properties. */
export const barcodeSchema = Type.Object({
  value: Type.Union([Type.String(), Type.Object({ binding: Type.String({ minLength: 1 }) })]),
  symbology: Type.Optional(Type.String({ minLength: 1 })),
  alt: Type.Optional(Type.String()),
});
