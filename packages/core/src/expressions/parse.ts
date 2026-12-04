// Reads an expression with jsep into our own tree, taking only what is allowed (adr/0034). Nothing
// of jsep's tree reaches the evaluator. Only this file may import jsep, whose settings it changes.
import jsep from 'jsep';
import { Decimal } from './decimal';
import { ExpressionError } from './error';
import { checkWritten } from './written';

// jsep keeps its operators for the whole program; these read as `||`, `&&` and `!` do.
jsep.addBinaryOp('or', 1);
jsep.addBinaryOp('and', 2);
jsep.addUnaryOp('not');

export const MAX_LENGTH = 1000;
const MAX_DEPTH = 32;
const MAX_NODES = 500;

const BINARY = {
  or: 'or',
  '||': 'or',
  and: 'and',
  '&&': 'and',
  '==': '==',
  '!=': '!=',
  '<': '<',
  '<=': '<=',
  '>': '>',
  '>=': '>=',
  '+': '+',
  '-': '-',
  '*': '*',
  '/': '/',
  '%': '%',
} as const;
export type BinaryOperator = (typeof BINARY)[keyof typeof BINARY];

/** Functions, with the fewest and most arguments each takes. */
const FUNCTIONS = {
  sum: [1, 2],
  count: [1, 2],
  min: [1, 2],
  max: [1, 2],
  avg: [1, 2],
  round: [1, 2],
  floor: [1, 1],
  ceil: [1, 1],
  abs: [1, 1],
} as const;
export type FunctionName = keyof typeof FUNCTIONS;

const SPECIAL = new Set(['$root', '$parent', '$index', '$first', '$last', '$count']);

export type Expression =
  | { kind: 'literal'; value: Decimal | string | boolean | null }
  | { kind: 'name'; name: string }
  | { kind: 'member'; object: Expression; key: Expression }
  | { kind: 'not' | 'negate'; argument: Expression }
  | { kind: 'binary'; operator: BinaryOperator; left: Expression; right: Expression }
  | { kind: 'choose'; test: Expression; yes: Expression; no: Expression }
  | { kind: 'call'; name: FunctionName; arguments: Expression[] };

const syntax = (detail?: string) => new ExpressionError('expr.syntax', detail);

function literal(value: unknown, raw: string): Expression {
  if (typeof value === 'number') {
    const exact = Decimal.parse(raw);
    if (!exact) throw syntax('A number is not written as one.');
    return { kind: 'literal', value: exact };
  }
  if (typeof value === 'string' || typeof value === 'boolean' || value === null) {
    return { kind: 'literal', value };
  }
  throw syntax();
}

/** Reads an expression, refusing anything the evaluator does not do. */
export function parseExpression(source: string): Expression {
  if (source.length > MAX_LENGTH) throw new ExpressionError('expr.limit', 'It is too long.');
  checkWritten(source);
  let tree: jsep.Expression;
  try {
    tree = jsep(source);
  } catch (error) {
    // Its messages may quote the expression, which is the template's, never the data.
    throw syntax(error instanceof Error ? `${error.message}.` : undefined);
  }
  let nodes = 0;
  const convert = (node: jsep.Expression, depth: number): Expression => {
    if (depth > MAX_DEPTH || ++nodes > MAX_NODES) {
      throw new ExpressionError('expr.limit', 'It has too many parts.');
    }
    const next = (child: unknown) => convert(child as jsep.Expression, depth + 1);
    switch (node.type) {
      case 'Literal':
        return literal(node.value, node.raw as string);
      case 'Identifier': {
        const name = node.name as string;
        if (name.startsWith('$') && !SPECIAL.has(name)) throw syntax('The $ name is not known.');
        return { kind: 'name', name };
      }
      case 'MemberExpression': {
        if (node.optional) throw syntax();
        const property = node.property as jsep.Expression;
        // After a dot comes a name; in brackets comes any expression.
        const key: Expression =
          !node.computed && property.type === 'Identifier'
            ? { kind: 'literal', value: property.name as string }
            : next(property);
        return { kind: 'member', object: next(node.object), key };
      }
      case 'UnaryExpression': {
        const operator = node.operator as string;
        if (operator === '-') return { kind: 'negate', argument: next(node.argument) };
        if (operator === '!' || operator === 'not') {
          return { kind: 'not', argument: next(node.argument) };
        }
        throw syntax('The operator is not supported.');
      }
      case 'BinaryExpression': {
        const written = node.operator as string;
        if (!Object.hasOwn(BINARY, written)) throw syntax('The operator is not supported.');
        const operator = BINARY[written as keyof typeof BINARY];
        return { kind: 'binary', operator, left: next(node.left), right: next(node.right) };
      }
      case 'ConditionalExpression':
        return {
          kind: 'choose',
          test: next(node.test),
          yes: next(node.consequent),
          no: next(node.alternate),
        };
      case 'CallExpression': {
        const callee = node.callee as jsep.Expression;
        const name = callee.type === 'Identifier' ? (callee.name as string) : '';
        if (!Object.hasOwn(FUNCTIONS, name)) throw syntax('The function is not known.');
        const [fewest, most] = FUNCTIONS[name as FunctionName];
        const given = node.arguments as jsep.Expression[];
        if (given.length < fewest || given.length > most) {
          throw syntax(`The function ${name} takes another number of arguments.`);
        }
        return { kind: 'call', name: name as FunctionName, arguments: given.map(next) };
      }
      default:
        // Lists, `this`, and several expressions side by side.
        throw syntax();
    }
  };
  return convert(tree, 1);
}
