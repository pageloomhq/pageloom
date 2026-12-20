// A small XML scanner for the parts of an .xlsx file (adr/0168): elements, attributes, text,
// CDATA and the five named entities plus numeric ones. No DTDs (refused), no namespaces resolved
// (prefixes are kept in names), no regular expressions.

export interface XmlEvent {
  kind: 'open' | 'close' | 'text';
  /** Element name without its prefix (`x:c` is `c`). */
  name: string;
  attrs: Record<string, string>;
  /** Text, with entities decoded. */
  text: string;
  /** `<x/>`: an open event followed by no close event. */
  selfClosing: boolean;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (ch !== '&') {
      out += ch;
      continue;
    }
    const end = text.indexOf(';', i);
    if (end < 0 || end - i > 10) {
      out += ch;
      continue;
    }
    const name = text.slice(i + 1, end);
    let decoded: string | undefined;
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const code = Number.parseInt(name.slice(2), 16);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff)
        decoded = String.fromCodePoint(code);
    } else if (name.startsWith('#')) {
      const code = Number.parseInt(name.slice(1), 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff)
        decoded = String.fromCodePoint(code);
    } else {
      decoded = NAMED[name];
    }
    if (decoded === undefined) {
      out += ch;
      continue;
    }
    out += decoded;
    i = end;
  }
  return out;
}

const localName = (name: string) => {
  const colon = name.indexOf(':');
  return colon < 0 ? name : name.slice(colon + 1);
};

const isSpace = (ch: string | undefined) => ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t';

function readAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  while (i < tag.length) {
    while (isSpace(tag[i])) i += 1;
    const start = i;
    while (i < tag.length && tag[i] !== '=' && !isSpace(tag[i])) i += 1;
    const name = tag.slice(start, i);
    while (isSpace(tag[i])) i += 1;
    if (tag[i] !== '=') {
      i += 1;
      continue;
    }
    i += 1;
    while (isSpace(tag[i])) i += 1;
    const quote = tag[i];
    if (quote !== '"' && quote !== "'") break;
    const end = tag.indexOf(quote, i + 1);
    if (end < 0) break;
    if (name) attrs[localName(name)] = decodeEntities(tag.slice(i + 1, end));
    i = end + 1;
  }
  return attrs;
}

/** The `>` that ends the tag opened at `lt`, skipping quoted attribute values. */
function tagEnd(xml: string, lt: number): number {
  let quote = '';
  for (let i = lt + 1; i < xml.length; i += 1) {
    const ch = xml[i] as string;
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

/** Calls `on` for each element and text of `xml`, in order. */
export function scanXml(xml: string, on: (event: XmlEvent) => void): void {
  let i = 0;
  const none: Record<string, string> = {};
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    const textEnd = lt < 0 ? xml.length : lt;
    if (textEnd > i) {
      on({
        kind: 'text',
        name: '',
        attrs: none,
        text: decodeEntities(xml.slice(i, textEnd)),
        selfClosing: false,
      });
    }
    if (lt < 0) return;
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt);
      if (end < 0) throw new SyntaxError('unclosed CDATA');
      on({ kind: 'text', name: '', attrs: none, text: xml.slice(lt + 9, end), selfClosing: false });
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt);
      if (end < 0) throw new SyntaxError('unclosed comment');
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<!', lt)) throw new SyntaxError('DTDs are not read');
    const gt = tagEnd(xml, lt);
    if (gt < 0) throw new SyntaxError('unclosed tag');
    if (xml[lt + 1] === '?') {
      i = gt + 1;
      continue;
    }
    if (xml[lt + 1] === '/') {
      on({
        kind: 'close',
        name: localName(xml.slice(lt + 2, gt).trim()),
        attrs: none,
        text: '',
        selfClosing: false,
      });
      i = gt + 1;
      continue;
    }
    const selfClosing = xml[gt - 1] === '/';
    const inner = xml.slice(lt + 1, selfClosing ? gt - 1 : gt);
    let nameEnd = 0;
    while (nameEnd < inner.length && !isSpace(inner[nameEnd])) nameEnd += 1;
    on({
      kind: 'open',
      name: localName(inner.slice(0, nameEnd)),
      attrs: readAttrs(inner.slice(nameEnd)),
      text: '',
      selfClosing,
    });
    i = gt + 1;
  }
}
