import { formatProblem } from '../../model/format-settings';
import { lintError, type Rule } from '../issue';

/** A format that cannot work is found before any data has a value for it. */
export const formats: Rule = ({ formats }) =>
  formats.flatMap(({ format, path }) => {
    const reason = formatProblem(format);
    return reason === undefined ? [] : [lintError('lint.format', path, { reason })];
  });
