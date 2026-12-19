import { beforeEach, describe, expect, test } from 'bun:test';
import {
  type Block,
  newTable,
  type Run,
  type TemplateDocument,
  validateTemplate,
} from '@pageloom/core';
import { htmlToTemplate } from '@pageloom/html';
import fc from 'fast-check';
import {
  cleanConverted,
  copiedText,
  fragmentHtml,
  looksLikeMarkdown,
  markdownBlocks,
  markdownRuns,
  PAGELOOM_TYPE,
  pasteBlocks,
  pasteGrid,
  readFragment,
  renumber,
  selectionFragment,
  tsvGrid,
} from './clipboard';
import { useEditor } from './store';
import { type TableBlock, tableOf } from './tables';
import { EMPTY_INDEX } from './text-index';
import { setTextIndex } from './typing';

globalThis.requestAnimationFrame ??= () => 0;

const para = (id: string, text: string, extra: object = {}): Block =>
  ({ id, t: 'paragraph', runs: text ? [{ r: 'text', text }] : [], ...extra }) as Block;

const template = (body: Block[]): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body,
    },
  ],
});

const state = () => useEditor.getState();
const body = () => state().template?.sections[0]?.body ?? [];
const texts = () =>
  body().map((block) =>
    'runs' in block
      ? (block.runs as Run[]).map((run) => (run.r === 'text' ? run.text : '')).join('')
      : block.t,
  );
const caret = (block: string, offset: number) =>
  state().setText({ anchor: { block, offset }, focus: { block, offset } });

beforeEach(() => {
  state().load(template([para('a', 'Hello world'), para('b', 'Second')]), 1);
  setTextIndex({ ...EMPTY_INDEX, blocks: ['a', 'b'] });
});

describe('copy', () => {
  test('the selection as blocks, HTML and back', () => {
    state().setText({ anchor: { block: 'a', offset: 6 }, focus: { block: 'b', offset: 3 } });
    const fragment = selectionFragment();
    expect(fragment?.blocks.map((block) => (block as { runs: Run[] }).runs)).toEqual([
      [{ r: 'text', text: 'world' }],
      [{ r: 'text', text: 'Sec' }],
    ]);
    const html = fragmentHtml(fragment as never);
    expect(html).toContain('<p>world</p><p>Sec</p>');
    const back = readFragment({ getData: (type) => (type === 'text/html' ? html : '') });
    expect(back).toEqual(fragment);
    expect(
      readFragment({ getData: (type) => (type === PAGELOOM_TYPE ? JSON.stringify(fragment) : '') }),
    ).toEqual(fragment);
  });

  test('a cell selection copies as tab-separated text and as a table', () => {
    const t = newTable('t', 2, 2);
    t.rows?.forEach((row, r) => {
      row.forEach((cell, c) => {
        const [head] = cell?.blocks ?? [];
        if (head?.t === 'paragraph') head.runs = [{ r: 'text', text: `${r}${c}` }];
      });
    });
    state().load(template([t]), 1);
    setTextIndex({ ...EMPTY_INDEX, blocks: ['t-0', 't-1', 't-2', 't-3'] });
    state().setText({ anchor: { block: 't-1', offset: 0 }, focus: { block: 't-3', offset: 2 } });
    expect(copiedText()).toBe('01\n11');
    const table = selectionFragment()?.blocks[0] as TableBlock;
    expect(table.columns).toHaveLength(1);
    expect(table.rows).toHaveLength(2);
  });
});

describe('paste', () => {
  test('one paragraph runs on at the caret, keeping its emphasis', () => {
    caret('a', 5);
    pasteBlocks([
      { id: 'x', t: 'paragraph', runs: [{ r: 'text', text: ' big', marks: { bold: true } }] },
    ]);
    expect(texts()).toEqual(['Hello big world', 'Second']);
    expect(state().text?.focus).toEqual({ block: 'a', offset: 9 });
    state().undo();
    expect(texts()).toEqual(['Hello world', 'Second']);
  });

  test('part of a heading pasted into text runs on as text', () => {
    caret('b', 6);
    pasteBlocks([{ id: 'h', t: 'heading', level: 1, runs: [{ r: 'text', text: '!' }] }]);
    expect(texts()).toEqual(['Hello world', 'Second!']);
    expect(body()[1]).toMatchObject({ t: 'paragraph' });
  });

  test('several blocks split the paragraph; the rest follows the last', () => {
    caret('a', 6);
    pasteBlocks([
      para('x', 'one'),
      { id: 'y', t: 'heading', level: 2, runs: [{ r: 'text', text: 'Two' }] },
      para('z', 'three '),
    ]);
    expect(texts()).toEqual(['Hello one', 'Two', 'three world', 'Second']);
    expect(body()[1]).toMatchObject({ t: 'heading', style: 'Heading 2' });
    expect(state().template?.styles?.['Heading 2']).toBeDefined();
    expect(state().text?.focus).toMatchObject({ offset: 6 });
  });

  test('blocks pasted into an empty paragraph take its place', () => {
    state().load(template([para('a', '')]), 1);
    caret('a', 0);
    pasteBlocks([
      { id: 'h', t: 'heading', level: 1, runs: [{ r: 'text', text: 'Title' }] },
      para('p', 'Body'),
    ]);
    expect(texts()).toEqual(['Title', 'Body']);
    state().load(template([para('a', '')]), 1);
    caret('a', 0);
    pasteBlocks(markdownBlocks('> said'));
    expect(texts()).toEqual(['said']);
    expect(body()[0]).toMatchObject({ style: 'Quote' });
    expect(state().template?.styles?.Quote).toBeDefined();
  });

  test('a grid fills the table from the caret, adding rows; outside a table it makes one', () => {
    state().load(template([newTable('t', 2, 2), para('p', '')]), 1);
    caret('t-2', 0);
    pasteGrid([
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]);
    const table = tableOf(state().template as TemplateDocument, 't') as TableBlock;
    expect(table.rows).toHaveLength(3);
    const cell = (r: number, c: number) =>
      (table.rows?.[r]?.[c]?.blocks[0] as { runs: { text?: string }[] } | undefined)?.runs[0]?.text;
    expect([cell(1, 0), cell(1, 1), cell(2, 0)]).toEqual(['a', 'b', 'd']);
    caret('p', 0);
    pasteGrid([['x', 'y']]);
    const added = body().find((block) => block.t === 'table' && block.id !== 't') as TableBlock;
    expect(added.columns).toHaveLength(2);
    expect(added.rows?.[0]?.[1]?.blocks[0]).toMatchObject({ runs: [{ text: 'y' }] });
    expect(state().text?.focus).toEqual({ block: 'p', offset: 0 });
    state().undo();
    expect(body().filter((block) => block.t === 'table')).toHaveLength(1);
  });

  test('new IDs for pasted blocks, inside tables too', () => {
    const [table] = renumber([newTable('t', 1, 2)], 'n');
    expect(table?.id).toBe('n-2');
    expect((table as TableBlock).rows?.[0]?.map((cell) => cell?.blocks[0]?.id)).toEqual([
      'n-0',
      'n-1',
    ]);
  });
});

describe('formats', () => {
  test('HTML from other programs keeps structure and emphasis, not fonts or spacing', () => {
    const html =
      '<h2 style="color:#333">Title</h2><p>see <a href="https://x.org">x</a> <span style="font-size:15pt;color:#000000"><b>bold</b></span></p><ul><li>one</li></ul>';
    const blocks = cleanConverted(htmlToTemplate(html).template.sections[0]?.body ?? []);
    expect(blocks.map((block) => block.t)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(blocks[0]).not.toHaveProperty('style');
    const runs = (blocks[1] as { runs: Run[] }).runs;
    expect(runs.find((run) => run.r === 'text' && run.text === 'x')).toMatchObject({
      marks: { link: 'https://x.org', underline: true, color: '#1155cc' },
    });
    const bold = runs.find((run) => run.r === 'text' && run.text === 'bold');
    expect(bold && 'marks' in bold ? bold.marks : null).toEqual({ bold: true });
    expect(blocks[2]).toMatchObject({ paragraph: { list: { kind: 'bullet', level: 0 } } });
  });

  test('tab-separated text is a grid', () => {
    expect(tsvGrid('a\tb\nc\n')).toEqual([
      ['a', 'b'],
      ['c', ''],
    ]);
    expect(tsvGrid('no tabs')).toBeNull();
  });

  test('Markdown: headings, nested lists, checklists, quotes and emphasis', () => {
    const md =
      '# Title\n- one\n  - two\n1. first\n- [x] done\n> quoted\nplain **bold** and [link](https://x.org)';
    expect(looksLikeMarkdown(md)).toBe(true);
    expect(looksLikeMarkdown('Just a sentence.\nAnother one.')).toBe(false);
    const blocks = markdownBlocks(md);
    expect(
      blocks.map((block) => [
        block.t,
        (block as { paragraph?: { list?: unknown } }).paragraph?.list ??
          (block as { style?: string }).style ??
          null,
      ]),
    ).toEqual([
      ['heading', null],
      ['paragraph', { kind: 'bullet', level: 0 }],
      ['paragraph', { kind: 'bullet', level: 1 }],
      ['paragraph', { kind: 'number', level: 0 }],
      ['paragraph', { kind: 'check', level: 0 }],
      ['paragraph', 'Quote'],
      ['paragraph', null],
    ]);
    expect(markdownRuns('a **b** _c_')).toEqual([
      { r: 'text', text: 'a ' },
      { r: 'text', text: 'b', marks: { bold: true } },
      { r: 'text', text: ' ' },
      { r: 'text', text: 'c', marks: { italic: true } },
    ]);
  });

  test('fuzzed HTML and Markdown paste into any caret place and leave a valid template', () => {
    const tag = fc.constantFrom(
      'p',
      'h1',
      'h3',
      'b',
      'i',
      'u',
      's',
      'sup',
      'li',
      'ul',
      'ol',
      'td',
      'tr',
      'table',
      'span',
      'a',
      'br',
      'div',
      'blockquote',
      'font',
    );
    const attr = fc.constantFrom(
      '',
      ' style="font-family:Arial;color:#c00;font-size:30pt"',
      ' href="https://x.org"',
      ' colspan="2"',
      ' style="text-align:center"',
      ' class="MsoNormal"',
    );
    const piece = fc.oneof(
      fc.tuple(tag, attr, fc.string({ maxLength: 8 })).map(([t, a, text]) => `<${t}${a}>${text}`),
      tag.map((t) => `</${t}>`),
      fc.string({ maxLength: 8 }),
    );
    fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 24 }),
        fc.nat(11),
        fc.boolean(),
        (pieces, offset, markdown) => {
          state().load(template([para('a', 'Hello world'), para('b', '')]), 1);
          caret(offset % 2 ? 'a' : 'b', offset % 2 ? offset : 0);
          const source = pieces.join('');
          let blocks: Block[];
          try {
            blocks = markdown
              ? markdownBlocks(source.replace(/<[^>]*>/g, '\n- '))
              : cleanConverted(htmlToTemplate(source).template.sections[0]?.body ?? []);
          } catch {
            return; // HTML the converter refuses is pasted as plain text.
          }
          if (blocks.length > 0) pasteBlocks(blocks);
          const result = validateTemplate(state().template);
          if (!result.ok) throw new Error(JSON.stringify(result.errors.slice(0, 2)));
          const ids = JSON.stringify(state().template).match(/"id":"[^"]+"/g) ?? [];
          expect(new Set(ids).size).toBe(ids.length);
        },
      ),
      { numRuns: 300 },
    );
  });
});
