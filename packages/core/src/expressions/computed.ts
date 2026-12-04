// A template's computed values: each is worked out when first asked for, once (adr/0035).
import type { JsonValue } from '../model/types';
import { ExpressionError } from './error';
import { type Budget, evaluate, MAX_STEPS, type Scope, type Value } from './evaluate';
import { type Expression, parseExpression } from './parse';

/** The most computed values that may wait on one another. */
export const MAX_COMPUTED_DEPTH = 32;

export interface Calculations {
  /** Where expressions of a document start: its data, with the computed values over it. */
  scope: Scope;
  /** The work left for all the expressions of the document. */
  budget: Budget;
  /** Works out an expression in that scope. */
  evaluate(expression: Expression): Value;
}

export function createCalculations(
  computed: Readonly<Record<string, string>> | undefined,
  data: JsonValue,
  budget: Budget = { steps: MAX_STEPS },
): Calculations {
  const done = new Map<string, Value>();
  const waiting = new Set<string>();
  const value = (name: string): Value | undefined => {
    if (!computed || !Object.hasOwn(computed, name)) return undefined;
    const known = done.get(name);
    if (known !== undefined) return known;
    if (waiting.has(name)) {
      throw new ExpressionError('expr.limit', 'Computed values use each other in a cycle.', name);
    }
    if (waiting.size >= MAX_COMPUTED_DEPTH) {
      throw new ExpressionError('expr.limit', 'Computed values go too deep.', name);
    }
    waiting.add(name);
    try {
      const found = evaluate(parseExpression(computed[name] as string), scope, budget);
      done.set(name, found);
      return found;
    } catch (error) {
      // The innermost computed value names itself, unless a path of the data is already given.
      if (!(error instanceof ExpressionError) || error.path !== undefined) throw error;
      const where = `In the computed value "${name}".`;
      const detail = error.detail ? `${error.detail} ${where}` : where;
      throw new ExpressionError(error.code, detail, `computed.${name}`);
    } finally {
      waiting.delete(name);
    }
  };
  const scope: Scope = { data, computed: value };
  return { scope, budget, evaluate: (expression) => evaluate(expression, scope, budget) };
}
