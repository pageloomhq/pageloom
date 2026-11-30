// Stable, namespaced error codes (docs/design/contracts.md, section 7).
// Messages may change; codes never.

export type ValidationStage = 'template' | 'data' | 'expressions' | 'resources' | 'render';

export const ERROR_CODES = {
  'template.not_json': 'The template is not plain JSON data.',
  'template.version': 'The format version is not supported.',
  'template.schema': 'The template does not match the schema.',
  'template.depth': 'The template is nested too deeply.',
  'template.blocks': 'The template has too many blocks.',
  'template.string_length': 'A string is too long.',
  'template.sample_data_size': 'The sample data is too large.',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface PageloomError {
  code: ErrorCode;
  message: string;
  path?: string;
  stage: ValidationStage;
  details?: Record<string, unknown>;
}

export function templateError(code: ErrorCode, path: string, message?: string): PageloomError {
  return { code, message: message ?? ERROR_CODES[code], path, stage: 'template' };
}
