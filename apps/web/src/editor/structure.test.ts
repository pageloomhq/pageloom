import { beforeEach, describe, expect, test } from 'bun:test';
import type { Block, Run, TemplateDocument } from '@pageloom/core';
import { fieldPaths, matchCommands, normalizeLink } from './popups';
import { useEditor } from './store';
import { EMPTY_INDEX } from './text-index';
import { afterTyping, enter, erase, setTextIndex, tab, typeText } from './typing';

globalThis.requestAnimationFrame ??= () => 0;

const template = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sampleData: {
    customer: { name: 'Ada', address: { city: 'Leeds' } },
    items: [{ a: 1 }],
    total: 3,
  },
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [{ id: 'a', t: 'paragraph', runs: [] }],
    },
  ],
});

type TextBlock = Block & { runs: Run[]; paragraph?: { list?: { kind: string; level: number } } };
const body = () => useEditor.getState().template?.sections[0]?.body as TextBlock[];
const caret = (block: string, offset: number) =>
  useEditor.getState().setText({ anchor: { block, offset }, focus: { block, offset } });
const type = (text: string) => {
  for (const char of text) {
    typeText(char);
    afterTyping(char);
  }
};

beforeEach(() => {
  useEditor.getState().load(template(), 1);
  setTextIndex({ ...EMPTY_INDEX, blocks: ['a'] });
  caret('a', 0);
});

describe('Markdown shortcuts', () => {
  test('a dash and a space start a bulleted list; undo gives the characters back', () => {
    type('- ');
    expect(body()[0]).toMatchObject({
      runs: [],
      paragraph: { list: { kind: 'bullet', level: 0 } },
    });
    useEditor.getState().undo();
    expect(body()[0]?.runs).toEqual([{ r: 'text', text: '- ' }]);
  });

  test('headings, numbers and quotes', () => {
    type('## Title');
    expect(body()[0]).toMatchObject({
      t: 'heading',
      level: 2,
      runs: [{ r: 'text', text: 'Title' }],
    });
    useEditor.getState().load(template(), 1);
    caret('a', 0);
    type('1. One');
    expect(body()[0]?.paragraph?.list?.kind).toBe('number');
    useEditor.getState().load(template(), 1);
    caret('a', 0);
    type('> Said');
    expect(body()[0]).toMatchObject({ style: 'Quote' });
  });

  test('**bold** and _italic_ close at the caret', () => {
    type('a **big** and _small_ x');
    expect(body()[0]?.runs).toEqual([
      { r: 'text', text: 'a ' },
      { r: 'text', text: 'big', marks: { bold: true } },
      { r: 'text', text: ' and ' },
      { r: 'text', text: 'small', marks: { italic: true } },
      { r: 'text', text: ' x' },
    ]);
  });

  test('the / menu and the field picker open from typed characters', () => {
    type('/');
    expect(useEditor.getState().popup).toEqual({ kind: 'slash', block: 'a', from: 0 });
    caret('a', 0);
    expect(useEditor.getState().popup).toBeNull();
    type('Hi {{');
    expect(useEditor.getState().popup).toEqual({ kind: 'field', block: 'a', from: 3 });
  });
});

describe('list items', () => {
  test('Tab and Shift+Tab change the level; Enter and Backspace step out', () => {
    type('- one');
    expect(tab(false)).toBe(true);
    expect(body()[0]?.paragraph?.list?.level).toBe(1);
    enter();
    expect(body()[1]?.paragraph?.list).toEqual({ kind: 'bullet', level: 1 });
    setTextIndex({ ...EMPTY_INDEX, blocks: body().map((b) => b.id) });
    // Enter in the empty item: one level out, then out of the list.
    enter();
    expect(body()[1]?.paragraph?.list?.level).toBe(0);
    enter();
    expect(body()[1]?.paragraph).toBeUndefined();
    expect(body()).toHaveLength(2);
    // Backspace at the start of an item takes its level first.
    caret(body()[0]?.id as string, 0);
    erase(-1);
    expect(body()[0]?.paragraph?.list?.level).toBe(0);
    expect(tab(true)).toBe(true);
    expect(body()[0]?.paragraph).toBeUndefined();
    // Outside a list, Shift+Tab does nothing and Tab types a tab.
    expect(tab(true)).toBe(false);
  });

  test('Backspace at the start of a heading makes it normal text', () => {
    type('# Head');
    caret('a', 0);
    erase(-1);
    expect(body()[0]).toMatchObject({ t: 'paragraph', runs: [{ r: 'text', text: 'Head' }] });
  });
});

describe('menus and links', () => {
  test('the / menu filters by name and keyword', () => {
    expect(matchCommands('').length).toBeGreaterThan(10);
    expect(matchCommands('h2').map((c) => c.label)).toEqual(['Heading 2']);
    expect(matchCommands('bul').map((c) => c.label)).toEqual(['Bulleted list']);
    expect(matchCommands('math').map((c) => c.label)).toEqual(['Formula']);
  });

  test('fields come from the schema and sample data, arrays left out', () => {
    expect(fieldPaths(template())).toEqual(['customer.address.city', 'customer.name', 'total']);
  });

  test('links: web, mail and in-document only', () => {
    expect(normalizeLink('example.com/a')).toBe('https://example.com/a');
    expect(normalizeLink('http://x.test')).toBe('http://x.test/');
    expect(normalizeLink('ada@example.com')).toBe('mailto:ada@example.com');
    expect(normalizeLink('#intro')).toBe('#intro');
    expect(normalizeLink('javascript:alert(1)')).toBeNull();
    expect(normalizeLink('  ')).toBeNull();
  });
});
