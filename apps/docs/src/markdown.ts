// A small Markdown renderer for the docs and marketing sites (ADR 0194).
// Supports the subset our pages use: ATX headings, paragraphs, fenced code, pipe tables,
// nested lists, block quotes, rules, code spans, links, bold and italic.
// Raw HTML in the source is escaped, never passed through.

export interface Heading {
  level: number;
  text: string;
  id: string;
}

export interface Rendered {
  html: string;
  title: string;
  headings: Heading[];
  /** Every link target, in order, for the link checker. */
  links: string[];
}

export interface RenderOptions {
  /** Rewrites a link target (such as a repo-relative .md path) before it is written. */
  link?: (href: string) => string;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[`*_]/g, '')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

const SAFE_LINK = /^(https?:|mailto:|#|\/|[^:]*$)/;

function inline(text: string, links: string[], opts: RenderOptions): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i) {
        out += `<code>${escapeHtml(text.slice(i + 1, end))}</code>`;
        i = end + 1;
        continue;
      }
    }
    if (c === '[') {
      const close = findClose(text, i);
      if (close > 0 && text[close + 1] === '(') {
        const end = matchParen(text, close + 1);
        if (end > 0) {
          const label = text.slice(i + 1, close);
          const raw = text.slice(close + 2, end).trim();
          const href = opts.link ? opts.link(raw) : raw;
          links.push(href);
          const safe = SAFE_LINK.test(href) ? href : '#';
          const external = /^https?:/.test(safe);
          out += `<a href="${escapeHtml(safe)}"${external ? ' rel="noopener"' : ''}>${inline(label, links, opts)}</a>`;
          i = end + 1;
          continue;
        }
      }
    }
    if (c === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2);
      if (end > i + 2) {
        out += `<strong>${inline(text.slice(i + 2, end), links, opts)}</strong>`;
        i = end + 2;
        continue;
      }
    }
    if ((c === '*' || c === '_') && isWordStart(text, i)) {
      const end = findEmphasisEnd(text, i + 1, c);
      if (end > i + 1) {
        out += `<em>${inline(text.slice(i + 1, end), links, opts)}</em>`;
        i = end + 1;
        continue;
      }
    }
    out += escapeHtml(c as string);
    i += 1;
  }
  return out;
}

function matchParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

function findClose(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '[') depth++;
    else if (text[i] === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function isWordStart(text: string, i: number): boolean {
  const before = text[i - 1];
  const after = text[i + 1];
  return (before === undefined || /[\s(["']/.test(before)) && after !== undefined && after !== ' ';
}

function findEmphasisEnd(text: string, from: number, mark: string): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > 0) i = end;
      continue;
    }
    if (text[i] === mark && text[i - 1] !== ' ') {
      const next = text[i + 1];
      if (next === undefined || /[\s.,;:!?)\]'"-]/.test(next)) return i;
    }
  }
  return -1;
}

function plain(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .replace(/(^|\s)_|_(\s|$)/g, '$1$2');
}

const LIST_ITEM = /^(\s*)([-*]|\d+[.)])\s+(.*)$/;

interface ListItem {
  indent: number;
  ordered: boolean;
  text: string[];
  children: string[];
}

export function renderMarkdown(source: string, opts: RenderOptions = {}): Rendered {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const headings: Heading[] = [];
  const links: string[] = [];
  const used = new Map<string, number>();
  let title = '';
  const out: string[] = [];

  const uniqueId = (text: string): string => {
    const base = slug(text);
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };

  const renderBlocks = (block: string[], nested: boolean): string => {
    const parts: string[] = [];
    let i = 0;
    while (i < block.length) {
      const line = block[i] as string;
      if (line.trim() === '') {
        i++;
        continue;
      }
      const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line);
      if (fence) {
        const marker = fence[1] as string;
        const lang = fence[2] ?? '';
        const body: string[] = [];
        i++;
        while (i < block.length && !(block[i] as string).trim().startsWith(marker)) {
          body.push(block[i] as string);
          i++;
        }
        i++;
        const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        parts.push(`<pre><code${cls}>${escapeHtml(body.join('\n'))}</code></pre>`);
        continue;
      }
      const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (heading && !nested) {
        const level = (heading[1] as string).length;
        const text = heading[2] as string;
        const id = uniqueId(plain(text));
        if (level === 1 && !title) title = plain(text);
        headings.push({ level, text: plain(text), id });
        parts.push(
          `<h${level} id="${id}">${inline(text, links, opts)}${level > 1 ? ` <a class="anchor" href="#${id}" aria-label="Link to this section">#</a>` : ''}</h${level}>`,
        );
        i++;
        continue;
      }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        parts.push('<hr>');
        i++;
        continue;
      }
      if (line.trimStart().startsWith('>')) {
        const quote: string[] = [];
        while (i < block.length && (block[i] as string).trimStart().startsWith('>')) {
          quote.push((block[i] as string).trimStart().replace(/^>\s?/, ''));
          i++;
        }
        parts.push(`<blockquote>${renderBlocks(quote, true)}</blockquote>`);
        continue;
      }
      if (line.includes('|') && /^\s*\|?\s*:?-{3,}/.test(block[i + 1] ?? '')) {
        const cells = (row: string) =>
          row
            .trim()
            .replace(/^\||\|$/g, '')
            .split(/(?<!\\)\|/)
            .map((c) => c.trim().replaceAll('\\|', '|'));
        const head = cells(line);
        const aligns = cells(block[i + 1] as string).map((c) =>
          c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : '',
        );
        i += 2;
        const rows: string[][] = [];
        while (i < block.length && (block[i] as string).includes('|')) {
          rows.push(cells(block[i] as string));
          i++;
        }
        const cell = (tag: string, text: string, col: number) => {
          const a = aligns[col] ? ` style="text-align:${aligns[col]}"` : '';
          return `<${tag}${a}>${inline(text, links, opts)}</${tag}>`;
        };
        parts.push(
          `<div class="table"><table><thead><tr>${head.map((h, c) => cell('th', h, c)).join('')}</tr></thead><tbody>${rows
            .map((r) => `<tr>${head.map((_, c) => cell('td', r[c] ?? '', c)).join('')}</tr>`)
            .join('')}</tbody></table></div>`,
        );
        continue;
      }
      if (LIST_ITEM.test(line)) {
        const items: ListItem[] = [];
        const base = (LIST_ITEM.exec(line)?.[1] ?? '').length;
        while (i < block.length) {
          const l = block[i] as string;
          const m = LIST_ITEM.exec(l);
          if (m && (m[1] as string).length <= base + 1) {
            if (items.length > 0 && /\d/.test(m[2] as string) !== items[0]?.ordered) break;
            items.push({
              indent: (m[1] as string).length,
              ordered: /\d/.test(m[2] as string),
              text: [m[3] as string],
              children: [],
            });
            i++;
            continue;
          }
          const last = items[items.length - 1];
          if (!last) break;
          if (l.trim() === '') {
            const next = block[i + 1];
            if (next !== undefined && (/^\s{2,}\S/.test(next) || LIST_ITEM.test(next))) {
              if (/^\s{2,}\S/.test(next) && !LIST_ITEM.test(next)) last.children.push('');
              i++;
              continue;
            }
            break;
          }
          if (/^\s{2,}\S/.test(l)) {
            const stripped = l.replace(/^\s{2,4}/, '');
            if (last.children.length > 0 || LIST_ITEM.test(l)) last.children.push(stripped);
            else last.text.push(l.trim());
            i++;
            continue;
          }
          if (last.children.length === 0 && !LIST_ITEM.test(l)) {
            last.text.push(l.trim());
            i++;
            continue;
          }
          break;
        }
        const tag = items[0]?.ordered ? 'ol' : 'ul';
        parts.push(
          `<${tag}>${items
            .map(
              (it) =>
                `<li>${inline(it.text.join(' '), links, opts)}${it.children.length ? renderBlocks(it.children, true) : ''}</li>`,
            )
            .join('')}</${tag}>`,
        );
        continue;
      }
      const para: string[] = [];
      while (i < block.length) {
        const l = block[i] as string;
        if (
          l.trim() === '' ||
          /^\s*(```|~~~|#{1,6}\s|>)/.test(l) ||
          (para.length > 0 && LIST_ITEM.test(l))
        )
          break;
        para.push(l.trim());
        i++;
      }
      parts.push(`<p>${inline(para.join(' '), links, opts)}</p>`);
    }
    return parts.join('\n');
  };

  out.push(renderBlocks(lines, false));
  return { html: out.join('\n'), title, headings, links };
}
