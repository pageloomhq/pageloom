import { ERROR_CODES, type ErrorCode, type PageloomError } from '../errors/catalog';

export type CommandErrorCode = Extract<ErrorCode, `command.${string}`>;

/** A command that cannot be applied. The template is left as it was. */
export class CommandError extends Error implements PageloomError {
  override readonly name = 'CommandError';
  readonly stage = 'template';

  constructor(
    readonly code: CommandErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(ERROR_CODES[code]);
  }
}
