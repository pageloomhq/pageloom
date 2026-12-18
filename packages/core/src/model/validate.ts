import { checkDataSchema } from '../data/schema';
import { type PageloomError, templateError } from '../errors/catalog';
import { checkLimits } from './limits';
import { checkSchema, type Schema } from './schema/check';
import { templateSchema } from './schema/document';
import type { TemplateDocument } from './types';

export type ValidationResult =
  | { ok: true; template: TemplateDocument }
  | { ok: false; errors: PageloomError[] };

/** Limits, format version, then schema. References are the linter's job. */
export function validateTemplate(input: unknown): ValidationResult {
  let errors = checkLimits(input);
  if (errors.length === 0) {
    const version = (input as { formatVersion?: unknown } | null)?.formatVersion;
    errors =
      version !== undefined && version !== 2
        ? [templateError('template.version', 'formatVersion')]
        : checkSchema(templateSchema as unknown as Schema, input);
  }
  const dataSchema = (input as { dataSchema?: unknown } | null)?.dataSchema;
  // An empty schema is the default and checks nothing (adr/0137).
  if (errors.length === 0 && dataSchema !== undefined) errors = checkDataSchema(dataSchema);
  return errors.length === 0
    ? { ok: true, template: input as TemplateDocument }
    : { ok: false, errors };
}
