// The template's data settings (build item 4.7, docs/design/data.md): its data schema, sample data and
// named calculations. Each is checked as the API checks it; `null` removes it.
import { checkDataSchema, type DataSchemaNode } from '../data/schema';
import { parseExpression } from '../expressions/parse';
import { LIMITS } from '../model/limits';
import type { JsonObject, SampleSet, TemplateDocument } from '../model/types';
import { CommandError } from './error';

export type TemplateDataArgs = {
  dataSchema?: DataSchemaNode | null;
  sampleData?: JsonObject | null;
  computed?: Record<string, string> | null;
  /** Named sample sets (adr/0157); an empty list or `null` removes them. */
  sampleSets?: SampleSet[] | null;
};

const SET_ID = /^[A-Za-z0-9_-]{1,64}$/;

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
  if (args.sampleSets !== undefined) {
    const sets = args.sampleSets;
    if (sets === null || sets.length === 0) delete next.sampleSets;
    else {
      if (sets.length > LIMITS.sampleSets)
        throw new CommandError('command.invalid_value', { sampleSets: 'too many' });
      const ids = new Set<string>();
      for (const set of sets) {
        if (!SET_ID.test(set.id) || ids.has(set.id))
          throw new CommandError('command.invalid_value', { sampleSet: set.id });
        if (!set.name.trim())
          throw new CommandError('command.invalid_value', { sampleSet: set.id, name: '' });
        if (!set.data || typeof set.data !== 'object' || Array.isArray(set.data))
          throw new CommandError('command.invalid_value', {
            sampleSet: set.id,
            data: 'not an object',
          });
        ids.add(set.id);
      }
      if (new TextEncoder().encode(JSON.stringify(sets)).length > LIMITS.sampleSetsBytes)
        throw new CommandError('command.invalid_value', { sampleSets: 'too large' });
      next.sampleSets = sets;
    }
  }
  return next;
}
