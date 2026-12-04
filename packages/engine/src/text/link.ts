// The addresses links may have, and how they are written (adr/0033). Nothing is ever fetched.
import { renderError } from '../render/error';

// Anything else, such as `javascript:` or `file:`, could run or read. The linter has the same list
// and stops a template first; this one guards callers that use the text service without it.
const SCHEMES = ['https:', 'http:', 'mailto:', 'tel:'];
// As long as the addresses browsers and mail programs can be relied on to take.
const LONGEST = 2048;
// Printable characters that an address may not hold as they are (RFC 3986).
const ENCODED = new Set(' "<>\\^`{|}');

const refuse = (reason: string) => renderError('render.link', undefined, reason);

/** An address up to its query or fragment. */
function beforeQuery(url: string): string {
  const ends = [url.indexOf('?'), url.indexOf('#')].filter((at) => at >= 0);
  return url.slice(0, Math.min(url.length, ...ends));
}

/**
 * An address as ASCII, with other characters percent-encoded as UTF-8. Messages never repeat the
 * address, which may carry a token.
 */
export function linkAddress(url: string): string {
  const lower = url.slice(0, 8).toLowerCase();
  const scheme = SCHEMES.find((name) => lower.startsWith(name));
  if (!scheme) throw refuse('Only https, http, mailto and tel addresses are allowed.');
  if (url.length === scheme.length) throw refuse('There is nothing after the scheme.');
  if (url.length > LONGEST) throw refuse('It is too long.');
  // Browsers read a backslash there as a slash, and encoded it can name another host.
  if (scheme.startsWith('http') && beforeQuery(url).includes('\\')) {
    throw refuse('It has a backslash before its query.');
  }
  let out = '';
  for (const char of url) {
    const code = char.codePointAt(0) as number;
    if (code < 0x20 || (code >= 0x7f && code < 0xa0)) throw refuse('It holds a control character.');
    if (code >= 0xd800 && code <= 0xdfff) throw refuse('It holds half of a character.');
    if (code < 0x7f && !ENCODED.has(char)) {
      out += char;
      continue;
    }
    for (const byte of new TextEncoder().encode(char)) {
      out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  if (out.length > LONGEST) throw refuse('It is too long.');
  return out;
}
