// A small highlighter for code blocks (adr/0182): a scanner over the characters, never a pattern,
// that finds comments, strings, numbers and keywords. It is meant for print, not for an editor:
// tokens it does not know stay plain.

export type TokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'tag';
export interface Token {
  text: string;
  kind: TokenKind;
}

interface Grammar {
  keywords: ReadonlySet<string>;
  lineComments: readonly string[];
  blockComments: readonly (readonly [string, string])[];
  quotes: string;
  /** Keywords match whatever their case (SQL). */
  anyCase?: boolean;
  /** `<name` starts a tag (HTML, XML). */
  tags?: boolean;
}

const words = (text: string) => new Set(text.split(' '));

const JS = words(
  'async await break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield',
);
const TS = new Set([
  ...JS,
  ...words(
    'abstract as declare enum implements interface keyof namespace private protected public readonly type',
  ),
]);

const GRAMMARS: Record<string, Grammar> = {
  js: { keywords: JS, lineComments: ['//'], blockComments: [['/*', '*/']], quotes: `'"\`` },
  ts: { keywords: TS, lineComments: ['//'], blockComments: [['/*', '*/']], quotes: `'"\`` },
  json: { keywords: words('true false null'), lineComments: [], blockComments: [], quotes: '"' },
  python: {
    keywords: words(
      'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield',
    ),
    lineComments: ['#'],
    blockComments: [],
    quotes: `'"`,
  },
  sql: {
    keywords: words(
      'select from where and or not insert into values update set delete create table index view drop alter add join left right inner outer full on as group by order having limit offset union all distinct case when then else end null is in like between exists primary key foreign references default with returning',
    ),
    lineComments: ['--'],
    blockComments: [['/*', '*/']],
    quotes: `'"`,
    anyCase: true,
  },
  shell: {
    keywords: words(
      'if then else elif fi for in do done while until case esac function return export local echo exit',
    ),
    lineComments: ['#'],
    blockComments: [],
    quotes: `'"`,
  },
  html: {
    keywords: new Set(),
    lineComments: [],
    blockComments: [['<!--', '-->']],
    quotes: `'"`,
    tags: true,
  },
  xml: {
    keywords: new Set(),
    lineComments: [],
    blockComments: [['<!--', '-->']],
    quotes: `'"`,
    tags: true,
  },
  css: {
    keywords: words('important media import from to and not only screen print'),
    lineComments: [],
    blockComments: [['/*', '*/']],
    quotes: `'"`,
  },
};

export const CODE_LANGUAGES = Object.keys(GRAMMARS);

const isWord = (char: string) =>
  (char >= 'a' && char <= 'z') ||
  (char >= 'A' && char <= 'Z') ||
  (char >= '0' && char <= '9') ||
  char === '_' ||
  char === '$' ||
  (char > '\u007f' && char !== '\u00a0');
const isDigit = (char: string | undefined) => char !== undefined && char >= '0' && char <= '9';

/** The code as tokens, in order; joined they give the code back. */
export function highlight(code: string, language: string | undefined): Token[] {
  const grammar = language === undefined ? undefined : GRAMMARS[language];
  if (!grammar) return code === '' ? [] : [{ text: code, kind: 'plain' }];
  const tokens: Token[] = [];
  const push = (text: string, kind: TokenKind) => {
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += text;
    else tokens.push({ text, kind });
  };
  let i = 0;
  while (i < code.length) {
    const rest = (prefix: string) => code.startsWith(prefix, i);
    const char = code[i] as string;
    const line = grammar.lineComments.find(rest);
    if (line) {
      const end = code.indexOf('\n', i);
      const stop = end < 0 ? code.length : end;
      push(code.slice(i, stop), 'comment');
      i = stop;
      continue;
    }
    const block = grammar.blockComments.find(([open]) => rest(open));
    if (block) {
      const end = code.indexOf(block[1], i + block[0].length);
      const stop = end < 0 ? code.length : end + block[1].length;
      push(code.slice(i, stop), 'comment');
      i = stop;
      continue;
    }
    if (grammar.quotes.includes(char)) {
      let j = i + 1;
      while (j < code.length && code[j] !== char) {
        // A string ends at its line, except a template string.
        if (code[j] === '\n' && char !== '`') break;
        j += code[j] === '\\' ? 2 : 1;
      }
      const stop = Math.min(code.length, j + 1);
      push(code.slice(i, stop), 'string');
      i = stop;
      continue;
    }
    if (grammar.tags && char === '<' && (code[i + 1] === '/' || isWord(code[i + 1] ?? ' '))) {
      let j = i + 1;
      if (code[j] === '/') j++;
      while (j < code.length && (isWord(code[j] as string) || code[j] === '-' || code[j] === ':'))
        j++;
      push(code.slice(i, j), 'tag');
      i = j;
      continue;
    }
    if (isDigit(char) && !isWord(code[i - 1] ?? ' ')) {
      let j = i + 1;
      while (j < code.length && (isWord(code[j] as string) || code[j] === '.')) j++;
      push(code.slice(i, j), 'number');
      i = j;
      continue;
    }
    if (isWord(char)) {
      let j = i + 1;
      while (j < code.length && isWord(code[j] as string)) j++;
      const word = code.slice(i, j);
      const known = grammar.keywords.has(grammar.anyCase ? word.toLowerCase() : word);
      push(word, known ? 'keyword' : 'plain');
      i = j;
      continue;
    }
    push(char, 'plain');
    i++;
  }
  return tokens;
}
