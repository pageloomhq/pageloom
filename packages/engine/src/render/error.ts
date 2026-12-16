import {
  ERROR_CODES,
  type ErrorCode,
  type PageloomError,
  type ValidationStage,
} from '@pageloom/core';

/** Why a document cannot be rendered, with codes from the catalog. */
export class RenderError extends Error {
  override name = 'RenderError';

  constructor(readonly errors: PageloomError[]) {
    const [first] = errors;
    super(`${first?.code}: ${first?.message}${first?.path ? ` (${first.path})` : ''}`);
  }
}

const STAGES: Partial<Record<string, ValidationStage>> = {
  template: 'template',
  data: 'data',
  resource: 'resources',
  image: 'resources',
  pdf: 'resources',
  expr: 'expressions',
  math: 'template',
};

export function renderError(code: ErrorCode, path?: string, detail?: string): RenderError {
  const message = detail ? `${ERROR_CODES[code]} ${detail}` : ERROR_CODES[code];
  const stage = STAGES[code.split('.')[0] as string] ?? 'render';
  return new RenderError([{ code, message, stage, ...(path !== undefined && { path }) }]);
}
