// Checks on the values a command brings in. The rest of the template is already valid.
import { checkLimits } from '../model/limits';
import { checkSchema, type Schema } from '../model/schema/check';
import { templateSchema } from '../model/schema/document';
import { CommandError } from './error';

const { $defs } = templateSchema as unknown as Schema;

export function checkValue(definition: 'Block' | 'Run' | 'Marks', value: unknown): void {
  // Limits first: they are safe on any input, the schema check is not.
  let errors = checkLimits(value);
  if (errors.length === 0) {
    errors = checkSchema({ $ref: `#/$defs/${definition}`, ...($defs && { $defs }) }, value);
  }
  if (errors.length > 0) throw new CommandError('command.invalid_value', { errors });
}
