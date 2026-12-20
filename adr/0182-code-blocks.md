# 0182. Code blocks with a small highlighter of our own

- Status: accepted
- Date: 2026-12-20

## Context

5.8 ends with code blocks: API docs, technical reports and invoices for developer services print code.
Highlighting libraries (Shiki, Prism, highlight.js) are large, use regular expressions over the code,
and would be new dependencies. No monospaced font is bundled (Noto Sans only).

## Decision

- A `code` block (model, additive): `code` or `binding` (not both), `language` (js, ts, json, python,
  sql, shell, html, xml, css), `lineNumbers`, `font` (a template font ID).
- `plugins/src/code/highlight.ts` scans characters (no patterns): line and block comments, strings
  (ending at their line except template strings), numbers, keywords (SQL in any case) and HTML/XML
  tag names. Unknown text stays plain; joined tokens always give the code back.
- The code is set as runs in the paragraph text engine at 90% of the style's size, each token in a
  fixed colour, comments in italic; tabs become four spaces and a line's indent becomes no-break
  spaces so the engine keeps it. Line numbers are grey runs before each line.
- A shaded box with 6 pt padding; it divides between lines like a paragraph, each part keeping its
  shading. Tagged `P`, the shading is an artifact.
- Studio: Code in the Add panel and a Properties section (code, language, line numbers).

## Consequences

- Columns line up only with a monospaced font: the template must add one (for example Noto Sans Mono
  or JetBrains Mono from Google Fonts) and name it in `font`. Bundling Noto Sans Mono is open.
- Not yet: HTML `<pre><code>` import as a code block, more languages, dark themes.
