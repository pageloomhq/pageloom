import { Type } from '@sinclair/typebox';
import { paragraphSchema } from '../paragraph/schema';

export const headingSchema = Type.Composite([
  paragraphSchema,
  Type.Object({ level: Type.Optional(Type.Integer({ minimum: 1, maximum: 6 })) }),
]);
