// The template's data settings (build item 4.7, docs/design/data.md): its data schema, sample data and
// named calculations. Each is checked as the API checks it; `null` removes it.
import { checkDataSchema, type DataSchemaNode } from '../data/schema';
import { parseExpression } from '../expressions/parse';
import { LIMITS } from '../model/limits';
import type { JsonObject, TemplateDocument } from '../model/types';
import { CommandError } from './error';

export type TemplateDataArgs = {
  dataSchema?: DataSchemaNode | null;
  sampleData?: JsonObject | null;
  computed?: Record<string, string> | null;
};

/** A calculation's name: a plain name expressions can refer to. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Why a calculation cannot be kept, or null if it can. */
export function calculationProblem(name: string, expression: string): string | null {
  if (!NAME.test(name)) return 'A name has letters, digits and _ only, and starts with a letter.';
  if (!expression.trim()) return 'Write what it works out, such as subtotal + tax.';
  try {
    parseExpression(expression);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

export function setTemplateData(
  template: TemplateDocument,
  args: TemplateDataArgs,
): TemplateDocument {
  const next = { ...template } as TemplateDocument & Record<string, unknown>;
  if (args.dataSchema !== undefined) {
    if (args.dataSchema === null) delete next.dataSchema;
    else {
      const [problem] = checkDataSchema(args.dataSchema);
      if (problem)
        throw new CommandError('command.invalid_value', {
          path: problem.path,
          problem: problem.message,
        });
      next.dataSchema = args.dataSchema;
    }
  }
  if (args.sampleData !== undefined) {
    const data = args.sampleData;
    if (data === null) delete next.sampleData;
    else {
      if (typeof data !== 'object' || Array.isArray(data))
        throw new CommandError('command.invalid_value', { sampleData: 'not an object' });
      if (new TextEncoder().encode(JSON.stringify(data)).length > LIMITS.sampleDataBytes)
        throw new CommandError('command.invalid_value', { sampleData: 'too large' });
      next.sampleData = data;
    }
  }
  if (args.computed !== undefined) {
    const computed = args.computed;
    if (computed === null || Object.keys(computed).length === 0) delete next.computed;
    else {
      for (const [name, expression] of Object.entries(computed)) {
        const problem = calculationProblem(name, expression);
        if (problem) throw new CommandError('command.invalid_value', { computed: name, problem });
      }
      next.computed = computed;
    }
  }
  return next;
}
