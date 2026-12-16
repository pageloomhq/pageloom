// Data templates (spec, section 10; adr/0106): `{{path}}`, `{{{path}}}`, `{{#each}}` and `{{#if}}` over
// `data`, in the body, header and footer HTML, before the HTML is read. Expressions are Pageloom's own
// (jsep and the safe evaluator); helpers are the built-in formatters and the caller's own functions. No
// JavaScript from the template or the data ever runs.
import {
  type Budget,
  Decimal,
  ExpressionError,
  evaluate,
  type JsonValue,
  MAX_STEPS,
  parseExpression,
  type Scope,
  type Value,
} from '@pageloom/core';
import { formatValue, RenderError } from '@pageloom/engine';
import { PrintError, type PrintWarning } from './errors';

/** Blocks inside blocks, at most. */
const MOST_DEPTH = 64;
/** Nesting of the data, at most. */
const MOST_DATA_DEPTH = 64;

type Node =
  | { kind: 'text'; text: string }
  | { kind: 'out'; source: string; raw: boolean }
  | { kind: 'each' | 'if'; source: string; body: Node[]; otherwise: Node[] };

export type Helper = (...args: unknown[]) => string;

/** Helpers named in the spec that this release does not have yet. */
const NOT_YET = new Set(['amountInWords']);
/** Helpers that write an element of their own, a QR code or barcode block (adr/0107). */
const CODES = new Set(['qr', 'barcode']);

export interface TemplateContext {
  data: JsonValue;
  helpers: Readonly<Record<string, Helper>>;
  /** Where the HTML came from, such as `html` or `footer.html`, for messages. */
  where: string;
  /**
   * For headers and footers: tags written back as they are, such as `{{page}}` and `{{date:YYYY}}`,
   * for the placeholders that follow.
   */
  keep?: (content: string) => boolean;
  /** For headers and footers: a tag the data has no value for is written back, for the variables. */
  leaveMissing?: boolean;
  /** The most characters the result may have. */
  maxLength: number;
  warnings: PrintWarning[];
  /** Work shared by every template of a print. */
  budget?: Budget;
}

const syntaxError = (where: string, detail: string) =>
  new PrintError('html.parse_error', `Data template: ${detail}`, where);

/** The data as JSON, checked once: plain objects, lists, text, finite numbers, booleans and null. */
export function checkData(value: unknown, path = 'data', depth = 0): JsonValue {
  if (depth > MOST_DATA_DEPTH) {
    throw new PrintError('print.invalid_options', 'Nested too deeply.', path);
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    throw new PrintError('print.invalid_options', 'Must be a finite number.', path);
  }
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) checkData(item, `${path}[${i}]`, depth + 1);
    return value as JsonValue;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [key, item] of Object.entries(value)) checkData(item, `${path}.${key}`, depth + 1);
    return value as JsonValue;
  }
  throw new PrintError(
    'print.invalid_options',
    'Must be JSON: an object, list, text, number, boolean or null.',
    path,
  );
}

/** Splits the source into text and tags, and nests the blocks. */
function parse(source: string, where: string): Node[] {
  const root: Node[] = [];
  const stack: { node: Node & { kind: 'each' | 'if' }; inElse: boolean }[] = [];
  const into = () => {
    const top = stack[stack.length - 1];
    if (!top) return root;
    return top.inElse ? top.node.otherwise : top.node.body;
  };
  let text = '';
  const flush = () => {
    if (text !== '') into().push({ kind: 'text', text });
    text = '';
  };
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf('{{', at);
    if (open < 0) {
      text += source.slice(at);
      break;
    }
    // `\{{` is written as it is, without the backslash.
    if (open > 0 && source[open - 1] === '\\') {
      text += `${source.slice(at, open - 1)}{{`;
      at = open + 2;
      continue;
    }
    text += source.slice(at, open);
    const raw = source.startsWith('{{{', open);
    const closing = raw ? '}}}' : '}}';
    const close = source.indexOf(closing, open + closing.length);
    if (close < 0)
      throw syntaxError(where, `"${closing}" is missing after "${source.slice(open, open + 30)}".`);
    const content = source.slice(open + closing.length, close).trim();
    at = close + closing.length;
    if (raw) {
      flush();
      into().push({ kind: 'out', source: content, raw: true });
      continue;
    }
    if (content.startsWith('!')) continue;
    if (content.startsWith('#')) {
      const space = content.indexOf(' ');
      const name = space < 0 ? content.slice(1) : content.slice(1, space);
      if (name !== 'each' && name !== 'if')
        throw syntaxError(where, `{{#${name}}} is not a block.`);
      const expression = space < 0 ? '' : content.slice(space + 1).trim();
      if (expression === '') throw syntaxError(where, `{{#${name}}} needs an expression.`);
      if (stack.length >= MOST_DEPTH) throw syntaxError(where, 'Blocks are nested too deeply.');
      flush();
      const node = { kind: name, source: expression, body: [], otherwise: [] } as Node & {
        kind: 'each' | 'if';
      };
      into().push(node);
      stack.push({ node, inElse: false });
      continue;
    }
    if (content === 'else') {
      const top = stack[stack.length - 1];
      if (!top || top.inElse)
        throw syntaxError(where, '{{else}} is outside an {{#if}} or {{#each}}.');
      flush();
      top.inElse = true;
      continue;
    }
    if (content.startsWith('/')) {
      flush();
      const top = stack.pop();
      const name = content.slice(1).trim();
      if (!top || top.node.kind !== name)
        throw syntaxError(where, `{{/${name}}} closes no {{#${name}}}.`);
      continue;
    }
    flush();
    into().push({ kind: 'out', source: content, raw: false });
  }
  flush();
  const open = stack[stack.length - 1];
  if (open) throw syntaxError(where, `{{#${open.node.kind} ${open.node.source}}} is not closed.`);
  return root;
}

const isNameStart = (char: string) =>
  (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || char === '_' || char === '$';
const isNamePart = (char: string) => isNameStart(char) || (char >= '0' && char <= '9');

/**
 * Handlebars' spelling in the evaluator's: `@index` is `$index`, `../x` is `$parent.x`, `this.x` is
 * `x`. Text in quotes is left alone.
 */
function translated(source: string): string {
  let out = '';
  let quote = '';
  for (let i = 0; i < source.length; i++) {
    const char = source[i] as string;
    if (quote !== '') {
      out += char;
      if (char === '\\') {
        out += source[i + 1] ?? '';
        i++;
      } else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      out += char;
      continue;
    }
    const before = source[i - 1] ?? ' ';
    const boundary = !isNamePart(before) && before !== '.';
    if (char === '@' && boundary) {
      out += '$';
      continue;
    }
    if (boundary && source.startsWith('../', i)) {
      out += '$parent.';
      i += 2;
      continue;
    }
    if (boundary && source.startsWith('this.', i)) {
      i += 4;
      continue;
    }
    out += char;
  }
  return out;
}

/** The top-level parts of a helper call, split at spaces outside quotes and brackets. */
function parts(source: string): string[] {
  const found: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (let i = 0; i < source.length; i++) {
    const char = source[i] as string;
    if (quote !== '') {
      current += char;
      if (char === '\\') {
        current += source[i + 1] ?? '';
        i++;
      } else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth--;
    if (depth === 0 && (char === ' ' || char === '\t' || char === '\n')) {
      if (current !== '') found.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current !== '') found.push(current);
  return found;
}

/** A value as JavaScript, for the caller's helpers. */
function plainValue(value: Value): unknown {
  if (value instanceof Decimal) return Number(value.toString());
  return value;
}

const escapeHtml = (text: string) => {
  let out = '';
  for (const char of text) {
    if (char === '&') out += '&amp;';
    else if (char === '<') out += '&lt;';
    else if (char === '>') out += '&gt;';
    else if (char === '"') out += '&quot;';
    else if (char === "'") out += '&#39;';
    else out += char;
  }
  return out;
};

/** Whether a value counts as true for `{{#if}}`: not false, nothing, empty text, an empty list or 0. */
function truthy(value: Value): boolean {
  if (value === null || value === false || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (value instanceof Decimal) return value.toString() !== '0';
  return true;
}

/** Applies the data to the template HTML. */
export function applyTemplate(source: string, context: TemplateContext): string {
  const { where, helpers, warnings, keep } = context;
  const budget = context.budget ?? { steps: MAX_STEPS };
  const nodes = parse(source, where);
  let length = 0;
  let out = '';
  const write = (text: string) => {
    length += text.length;
    if (length > context.maxLength) {
      throw new PrintError(
        'html.too_large',
        `With its data, the HTML is over the limit of ${context.maxLength} characters.`,
        where,
      );
    }
    out += text;
  };
  const spend = () => {
    budget.steps -= 1;
    if (budget.steps < 0) {
      throw new PrintError(
        'print.invalid_options',
        'The data template takes too much work.',
        where,
      );
    }
  };

  /** Whether the last output tag wrote an element of its own, which is not escaped again. */
  let markup = false;

  /** Works out an expression; undefined where the data has no value for it. */
  const worked = (written: string, scope: Scope): Value | undefined => {
    const expression = translated(written);
    if (expression === 'this') return fromJson(scope.data);
    try {
      return evaluate(parseExpression(expression), scope, budget);
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      if (error.code === 'data.required') return undefined;
      if (error.code === 'expr.syntax')
        throw syntaxError(where, `{{${written}}}: ${error.message}`);
      throw new PrintError('print.invalid_options', `{{${written}}}: ${error.message}`, 'data');
    }
  };

  const missing = (written: string) => {
    warnings.push({
      code: 'template.missing_value',
      message: `{{${written}}} has no value in the data; it is left empty.`,
    });
  };

  /** What an output tag shows, as text before escaping. */
  const shown = (written: string, scope: Scope): string | undefined => {
    const [name, ...args] = parts(written);
    if (
      name !== undefined &&
      args.length > 0 &&
      (Object.hasOwn(helpers, name) || BUILT_IN.has(name) || NOT_YET.has(name) || CODES.has(name))
    ) {
      if (NOT_YET.has(name) && !Object.hasOwn(helpers, name)) {
        warnings.push({
          code: 'print.not_supported',
          message: `The helper ${name} is not supported yet; {{${written}}} is left empty.`,
        });
        return '';
      }
      const values: Value[] = [];
      for (const arg of args) {
        const value = worked(arg, scope);
        if (value === undefined) return undefined;
        values.push(value);
      }
      const own = Object.hasOwn(helpers, name) ? helpers[name] : undefined;
      if (own) {
        const result = own(...values.map(plainValue));
        if (typeof result !== 'string') {
          throw new PrintError(
            'print.invalid_options',
            'A helper must return text.',
            `helpers.${name}`,
          );
        }
        return result;
      }
      if (CODES.has(name)) {
        markup = true;
        return codeElement(name, values, written);
      }
      return builtIn(name, values, written);
    }
    const value = worked(written, scope);
    if (value === undefined) return undefined;
    return asText(value, written);
  };

  /** `{{qr value}}` and `{{barcode value "ean13"}}`, as the element the HTML reader turns into a block. */
  const codeElement = (name: string, values: Value[], written: string): string => {
    const [value = null, symbology] = values;
    const text = escapeHtml(asText(value, written));
    if (name === 'qr') return `<pageloom-qr value="${text}"></pageloom-qr>`;
    const kind = typeof symbology === 'string' ? ` symbology="${escapeHtml(symbology)}"` : '';
    return `<pageloom-barcode value="${text}"${kind}></pageloom-barcode>`;
  };

  const builtIn = (name: string, values: Value[], written: string): string => {
    const [value = null, first, second] = values;
    const text = (option: Value | undefined) => (typeof option === 'string' ? option : undefined);
    const count = (option: Value | undefined) =>
      option instanceof Decimal ? Number(option.toString()) : undefined;
    const format = (options: Parameters<typeof formatValue>[1]) => {
      try {
        return formatValue(value, options, written);
      } catch (error) {
        if (!(error instanceof RenderError)) throw error;
        const detail = error.errors[0]?.message ?? error.message;
        throw new PrintError('print.invalid_options', `{{${written}}}: ${detail}`, 'data');
      }
    };
    const locale = (option: Value | undefined) => {
      const found = text(option);
      return found === undefined ? {} : { locale: found };
    };
    if (name === 'upper' || name === 'lower') {
      const plain = asText(value, written);
      return name === 'upper' ? plain.toUpperCase() : plain.toLowerCase();
    }
    if (name === 'formatNumber') {
      const decimals = count(first);
      return format({
        type: 'number',
        ...(decimals !== undefined && { decimals }),
        ...locale(second),
      });
    }
    if (name === 'formatCurrency') {
      const currency = text(first);
      if (currency === undefined) {
        throw syntaxError(
          where,
          `{{${written}}}: formatCurrency needs a currency code, such as "EUR".`,
        );
      }
      return format({ type: 'currency', currency, ...locale(second) });
    }
    // formatDate
    const style = text(first);
    const dateStyle =
      style === 'short' || style === 'medium' || style === 'long' || style === 'full'
        ? style
        : undefined;
    return format({ type: 'date', ...(dateStyle && { dateStyle }), ...locale(second) });
  };

  const asText = (value: Value, written: string): string => {
    if (value === null) return '';
    if (value instanceof Decimal) return value.toString();
    if (typeof value === 'string') return value;
    if (typeof value === 'boolean') return String(value);
    throw new PrintError(
      'print.invalid_options',
      `{{${written}}} is a list or an object, not text: use {{#each}} or a part of it.`,
      'data',
    );
  };

  const run = (list: readonly Node[], scope: Scope) => {
    for (const node of list) {
      spend();
      if (node.kind === 'text') {
        write(node.text);
        continue;
      }
      if (node.kind === 'out') {
        if (!node.raw && keep?.(node.source)) {
          write(`{{${node.source}}}`);
          continue;
        }
        markup = false;
        const text = shown(node.source, scope);
        if (text === undefined) {
          if (context.leaveMissing && !node.raw) write(`{{${node.source}}}`);
          else missing(node.source);
          continue;
        }
        write(node.raw || markup ? text : escapeHtml(text));
        continue;
      }
      const value = worked(node.source, scope);
      if (node.kind === 'if') {
        run(value !== undefined && truthy(value) ? node.body : node.otherwise, scope);
        continue;
      }
      if (value === undefined) missing(node.source);
      const items = value === undefined || value === null ? [] : value;
      if (!Array.isArray(items)) {
        throw new PrintError(
          'print.invalid_options',
          `{{#each ${node.source}}} needs a list.`,
          'data',
        );
      }
      if (items.length === 0) run(node.otherwise, scope);
      for (const [index, item] of items.entries()) {
        run(node.body, {
          data: item,
          parent: scope,
          item: { index, count: items.length },
          path: `${scope.path ?? ''}${node.source}[${index}]`,
        });
      }
    }
  };
  run(nodes, { data: context.data, path: '' });
  return out;
}

const BUILT_IN = new Set(['formatDate', 'formatNumber', 'formatCurrency', 'upper', 'lower']);

const fromJson = (value: JsonValue): Value =>
  typeof value === 'number' ? Decimal.fromNumber(value) : value;
