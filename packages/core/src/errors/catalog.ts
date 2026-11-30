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
  'template.key_length': 'A property name is too long.',
  'template.sample_data_size': 'The sample data is too large.',
  'lint.duplicate_id': 'An ID is used more than once.',
  'lint.unknown_style': 'The named style does not exist.',
  'lint.unknown_font': 'The font is not listed in the template.',
  'lint.unknown_component': 'The component does not exist.',
  'lint.unknown_target': 'No block has the referenced ID.',
  'lint.unsafe_link': 'A link must be #blockId, https, http, mailto or tel.',
  'lint.component_cycle': 'Components include each other in a cycle.',
  'lint.expanded_depth': 'Blocks are nested too deeply once components are expanded.',
  'lint.expanded_blocks': 'There are too many blocks once components are expanded.',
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
