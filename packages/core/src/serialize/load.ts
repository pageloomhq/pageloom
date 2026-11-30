import { templateError } from '../errors/catalog';
import { type ValidationResult, validateTemplate } from '../model/validate';
import { canonicalTemplate } from './canonical';

export type SaveResult = { ok: true; json: string } | Extract<ValidationResult, { ok: false }>;

/** Parses, validates and returns the canonical template. */
export function loadTemplate(json: string): ValidationResult {
  let input: unknown;
  try {
    input = JSON.parse(json);
  } catch {
    return { ok: false, errors: [templateError('template.not_json', '')] };
  }
  const result = validateTemplate(input);
  return result.ok ? { ok: true, template: canonicalTemplate(result.template) } : result;
}

/** Validates and writes the canonical template, pretty-printed for Git. */
export function saveTemplate(template: unknown): SaveResult {
  const result = validateTemplate(template);
  if (!result.ok) return result;
  return { ok: true, json: `${JSON.stringify(canonicalTemplate(result.template), null, 2)}\n` };
}
