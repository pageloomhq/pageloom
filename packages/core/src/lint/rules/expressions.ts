import { MAX_COMPUTED_DEPTH } from '../../expressions/computed';
import { ExpressionError } from '../../expressions/error';
import { type Expression, parseExpression } from '../../expressions/parse';
import { outerNames } from '../../expressions/uses';
import { childPath } from '../../model/limits';
import { type LintIssue, lintError, type Rule } from '../issue';

/** Every expression can be read, and computed values neither go round nor too deep. */
export const expressions: Rule = ({ template, expressions }) => {
  const issues: LintIssue[] = [];
  const read = (source: string, path: string): Expression | undefined => {
    try {
      return parseExpression(source);
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      issues.push(lintError('lint.expression', path, { reason: error.message }));
      return undefined;
    }
  };
  for (const { name, path } of expressions) read(name, path);

  const computed = Object.entries(template.computed ?? {});
  const uses = new Map(
    computed.map(([name, source]) => {
      const found = read(source, childPath('computed', name));
      return [name, found ? outerNames(found) : []];
    }),
  );

  // How many computed values wait on one another from each, without recursion: a template may
  // hold any number of them.
  const depths = new Map<string, number>();
  const open = new Set<string>();
  for (const [start] of computed) {
    const stack = [start];
    while (stack.length > 0) {
      const name = stack.at(-1) as string;
      if (depths.has(name)) {
        stack.pop();
        continue;
      }
      const needed = (uses.get(name) as string[]).filter((other) => uses.has(other));
      if (!open.has(name)) {
        open.add(name);
        const round = needed.find((other) => open.has(other) && !depths.has(other));
        if (round !== undefined) {
          issues.push(lintError('lint.computed_cycle', childPath('computed', name), { name }));
        }
        stack.push(...needed.filter((other) => !open.has(other)));
        continue;
      }
      const depth = 1 + needed.reduce((most, other) => Math.max(most, depths.get(other) ?? 0), 0);
      depths.set(name, depth);
      // Once, where the chain first passes the limit.
      if (depth === MAX_COMPUTED_DEPTH + 1) {
        issues.push(lintError('lint.computed_depth', childPath('computed', name), { name }));
      }
      stack.pop();
    }
  }
  return issues;
};
