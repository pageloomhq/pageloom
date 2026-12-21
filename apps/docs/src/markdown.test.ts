import { describe, expect, test } from 'bun:test';
import { renderMarkdown, slug } from './markdown';

describe('renderMarkdown', () => {
  test('headings get ids, the first h1 is the title', () => {
    const r = renderMarkdown('# Hello `world`\n\n## Step 1: keys\n\n## Step 1: keys');
    expect(r.title).toBe('Hello world');
    expect(r.headings.map((h) => h.id)).toEqual(['hello-world', 'step-1-keys', 'step-1-keys-1']);
    expect(r.html).toContain('<h1 id="hello-world">Hello <code>world</code></h1>');
  });

  test('raw HTML is escaped, never passed through', () => {
    const r = renderMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1))');
    expect(r.html).not.toContain('<script>');
    expect(r.html).toContain('&lt;script&gt;');
    expect(r.html).toContain('<a href="#">x</a>');
  });

  test('code fences keep their text and language', () => {
    const r = renderMarkdown('```ts\nconst a = 1 < 2;\n\n// **not bold**\n```');
    expect(r.html).toBe(
      '<pre><code class="language-ts">const a = 1 &lt; 2;\n\n// **not bold**</code></pre>',
    );
  });

  test('inline marks and links', () => {
    const r = renderMarkdown(
      'A **bold** and _italic_ [link](https://example.com) with snake_case.',
      {
        link: (h) => h,
      },
    );
    expect(r.html).toBe(
      '<p>A <strong>bold</strong> and <em>italic</em> <a href="https://example.com" rel="noopener">link</a> with snake_case.</p>',
    );
    expect(r.links).toEqual(['https://example.com']);
  });

  test('link rewriting', () => {
    const r = renderMarkdown('[api](openapi.json)', { link: (h) => `/x/${h}` });
    expect(r.html).toContain('href="/x/openapi.json"');
  });

  test('tables with alignment and escaped pipes', () => {
    const r = renderMarkdown('| Code | Status |\n|---|---:|\n| `A\\|B` | 422 |');
    expect(r.html).toContain('<th style="text-align:right">Status</th>');
    expect(r.html).toContain('<td><code>A|B</code></td>');
  });

  test('nested lists and multi-line items', () => {
    const r = renderMarkdown('- one\n  more\n- two\n  - inner\n\n1. first\n2. second');
    expect(r.html).toBe(
      '<ul><li>one more</li><li>two<ul><li>inner</li></ul></li></ul>\n<ol><li>first</li><li>second</li></ol>',
    );
  });

  test('list items with code blocks inside', () => {
    const r = renderMarkdown('1. Run:\n\n   ```bash\n   bun install\n   ```\n2. Done');
    expect(r.html).toContain(
      '<li>Run:<pre><code class="language-bash">bun install</code></pre></li>',
    );
    expect(r.html).toContain('<li>Done</li>');
  });

  test('block quotes and rules', () => {
    const r = renderMarkdown('> **Note** be careful\n\n---');
    expect(r.html).toBe('<blockquote><p><strong>Note</strong> be careful</p></blockquote>\n<hr>');
  });

  test('slug keeps letters in other scripts', () => {
    expect(slug('Português e हिन्दी')).toBe('português-e-हिन्दी');
  });
});
