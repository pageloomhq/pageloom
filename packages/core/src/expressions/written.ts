// What jsep lets pass without a word: stray separators, empty parentheses, values side by side and
// escapes it does not know. The text is checked before it is read (adr/0034).
import { ExpressionError } from './error';

// Characters that end a name; any other, but white space, may be part of one, as jsep reads them.
const MARKS = new Set('()[],;.?:+-*/%<>=!&|~^"\'');
const SPACE = new Set(' \t\n\r');
const ESCAPES = new Set('nrtbfv"\'\\');
const WORDS = new Set(['and', 'or', 'not']);

type Token = 'start' | 'value' | 'close' | 'open' | 'comma' | 'operator' | 'dot';

const syntax = (detail: string) => new ExpressionError('expr.syntax', detail);
const isDigit = (char = '') => char >= '0' && char <= '9';

export function checkWritten(source: string): void {
  // Whether each parenthesis or bracket still open holds the arguments of a call.
  const open: boolean[] = [];
  let last: Token = 'start';
  let at = 0;
  const ended = () => last === 'value' || last === 'close';
  const value = () => {
    if (ended()) throw syntax('Two values stand side by side.');
    last = 'value';
  };
  const finished = () => {
    if (last === 'open' || last === 'comma' || last === 'operator') {
      throw syntax('Something is missing.');
    }
  };
  while (at < source.length) {
    const char = source[at] as string;
    if (SPACE.has(char)) {
      at++;
    } else if (char === '"' || char === "'") {
      for (at++; at < source.length && source[at] !== char; at++) {
        if (source[at] !== '\\') continue;
        if (!ESCAPES.has(source[++at] ?? '')) throw syntax('The escape is not known.');
      }
      at++;
      value();
    } else if (isDigit(char) || (char === '.' && isDigit(source[at + 1]) && !ended())) {
      while (isDigit(source[at]) || source[at] === '.') at++;
      if (source[at] === 'e' || source[at] === 'E') {
        at++;
        if (source[at] === '+' || source[at] === '-') at++;
        while (isDigit(source[at])) at++;
      }
      value();
    } else if (!MARKS.has(char)) {
      const from = at;
      while (at < source.length && !MARKS.has(source[at] as string)) {
        if (SPACE.has(source[at] as string)) break;
        at++;
      }
      // After a dot any word is a name, even `not`.
      if (last !== 'dot' && WORDS.has(source.slice(from, at))) last = 'operator';
      else value();
    } else {
      if (char === ';') throw syntax('A semicolon has no place in it.');
      if (char === '(' || char === '[') {
        open.push(char === '(' && ended());
        last = 'open';
      } else if (char === ')' || char === ']') {
        finished();
        open.pop();
        last = 'close';
      } else if (char === ',') {
        finished();
        if (!open.at(-1)) throw syntax('A comma only separates the arguments of a function.');
        last = 'comma';
      } else {
        last = char === '.' ? 'dot' : 'operator';
      }
      at++;
    }
  }
  finished();
}
