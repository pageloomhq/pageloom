import { Type } from '@sinclair/typebox';

/** A formula on its own line: LaTeX, or the inside of `\ce{…}` for chemistry. */
export const formulaSchema = Type.Object({
  mode: Type.Union([Type.Literal('math'), Type.Literal('chem')]),
  latex: Type.String(),
  display: Type.Literal('block'),
  numbered: Type.Optional(Type.Boolean()),
  /** The data path the LaTeX comes from (adr/0147). */
  binding: Type.Optional(Type.String({ minLength: 1 })),
});
