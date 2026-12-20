// The studio's messages (adr/0172): finds every `t('key', 'English')` in src and checks the
// catalogues in src/i18n against them. `bun scripts/i18n.ts` lists what each language misses;
// `--missing <locale>` prints those keys with their English as JSON, ready to translate.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '../src');
const CALL =
  /\bt\(\s*'([a-z0-9_.-]+)'\s*,\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\$]|\\.)*`)/gi;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const unquote = (literal: string) =>
  literal.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));

/** Every message in the code: key to English, and keys given two different English texts. */
export function messagesInCode(): { messages: Map<string, string>; clashes: string[] } {
  const messages = new Map<string, string>();
  const clashes: string[] = [];
  for (const file of files(SRC)) {
    for (const [, key, literal] of readFileSync(file, 'utf8').matchAll(CALL)) {
      const english = unquote(literal as string);
      const before = messages.get(key as string);
      if (before !== undefined && before !== english) clashes.push(key as string);
      messages.set(key as string, english);
    }
  }
  return { messages, clashes };
}

/** The `{name}` values a message uses (plural choices' words are not values). */
export function valuesOf(message: string): string[] {
  const names = new Set<string>();
  for (const match of message.matchAll(/\{\s*([a-zA-Z0-9_]+)\s*[,}]/g)) {
    // `one {changes}` is a plural choice's text, not a value.
    if (/(zero|one|two|few|many|other|=\d+)\s*$/.test(message.slice(0, match.index))) continue;
    names.add(match[1] as string);
  }
  return [...names].sort();
}

export function catalogue(locale: string): Record<string, string> {
  return JSON.parse(readFileSync(join(SRC, 'i18n', `${locale}.json`), 'utf8'));
}

if (import.meta.main) {
  const { messages } = messagesInCode();
  const at = process.argv.indexOf('--missing');
  if (at > 0) {
    const have = catalogue(process.argv[at + 1] as string);
    const missing = Object.fromEntries([...messages].filter(([key]) => !(key in have)));
    console.log(JSON.stringify(missing, null, 2));
  } else {
    for (const locale of ['hi', 'pt-BR', 'ar']) {
      const have = catalogue(locale);
      const missing = [...messages.keys()].filter((key) => !(key in have));
      console.log(`${locale}: ${messages.size - missing.length}/${messages.size}`);
    }
  }
}
