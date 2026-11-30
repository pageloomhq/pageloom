import { ERROR_CODES, type ErrorCode, type PageloomError } from '../errors/catalog';
import type { TemplateIndex } from './index-template';

/** Errors block publishing; warnings are shown. */
export type LintSeverity = 'error' | 'warning';

export type LintIssue = PageloomError & { severity: LintSeverity; path: string };

export type Rule = (index: TemplateIndex) => LintIssue[];

export function lintError(
  code: Extract<ErrorCode, `lint.${string}`>,
  path: string,
  details?: Record<string, unknown>,
): LintIssue {
  const issue: LintIssue = {
    code,
    message: ERROR_CODES[code],
    path,
    stage: 'template',
    severity: 'error',
  };
  return details ? { ...issue, details } : issue;
}
