import { beforeEach, describe, expect, test } from 'bun:test';
import type { Block, TemplateDocument } from '@pageloom/core';
import type { PageInfo } from '../engine/protocol';
import type { Running } from './running';
import {
  copyFromDefault,
  effectiveSet,
  enterRunning,
  leaveRunning,
  ownerOf,
  removeVariant,
  runningBlocks,
  runningLabel,
  setLinked,
  toggleVariant,
  useRunning,
  variantOfPage,
} from './running';
import { useEditor } from './store';

globalThis.requestAnimationFrame ??= () => 0;

const para = (id: string, text: string): Block => ({
  id,
  t: 'paragraph',
  runs: [{ r: 'text', text }],
});
const setup = { size: 'A4', margins: { top: 72, right: 72, bottom: 72, left: 72 } } as const;

const template = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's1',
      page: setup,
      header: { default: [para('h1', 'Head')], first: null },
      body: [para('a', 'One')],
    },
    { id: 's2', page: setup, header: { even: [para('h2e', 'Even')] }, body: [para('b', 'Two')] },
    { id: 's3', page: setup, linkToPrevious: false, body: [para('c', 'Three')] },
  ],
});

/** Pages of a layout: the section of each. */
const pages = (...sections: number[]): PageInfo[] =>
  sections.map((section) => ({ width: 595, height: 842, section, boxes: [], texts: [] }));

const state = () => useEditor.getState();
const sectionOf = (id: string) => state().template?.sections.find((s) => s.id === id);

beforeEach(() => {
  state().load(template(), 1);
  useRunning.setState({ running: null });
});

describe('which variant a page shows', () => {
  test('follows the engine: last, then first, then even, else default; links fill in', () => {
    const t = template();
    expect(effectiveSet(t, 1, 'header')).toEqual({
      default: [para('h1', 'Head')],
      first: null,
      even: [para('h2e', 'Even')],
    });
    expect(effectiveSet(t, 2, 'header')).toEqual({});
    // Section 1 on pages 1-2, section 2 on pages 3-5, section 3 on page 6.
    const layout = pages(0, 0, 1, 1, 1, 2);
    expect([0, 1, 2, 3, 4, 5].map((p) => variantOfPage(t, layout, p, 'header'))).toEqual([
      'first',
      'default',
      'first',
      'even',
      'default',
      'default',
    ]);
    expect(ownerOf(t, 1, 'header', 'even')).toBe(1);
    expect(ownerOf(t, 1, 'header', 'default')).toBe(0);
    expect(ownerOf(t, 2, 'header', 'default')).toBe(2);
    expect(ownerOf(t, 1, 'footer', 'default')).toBe(0);
  });

  test('labels name the area and the pages', () => {
    expect(runningLabel({ area: 'header', variant: 'default' })).toBe('Header');
    expect(runningLabel({ area: 'footer', variant: 'even' })).toBe('Footer · even pages');
    expect([...runningBlocks(template()).keys()]).toEqual(['h1', 'h2e']);
  });
});

describe('editing', () => {
  test('a page without one gets an empty default in one undo step, with the caret in it', () => {
    enterRunning(pages(0, 0, 1, 2), 3, 'footer');
    const running = useRunning.getState().running;
    expect(running).toMatchObject({ area: 'footer', variant: 'default', owner: 's3', page: 3 });
    const footer = sectionOf('s3')?.footer?.default;
    expect(footer).toHaveLength(1);
    expect(state().text?.focus).toEqual({ block: footer?.[0]?.id as string, offset: 0 });
    state().undo();
    expect(sectionOf('s3')?.footer).toBeUndefined();
    leaveRunning();
    expect(useRunning.getState().running).toBeNull();
    expect(state().text).toBeNull();
  });

  test('a first page that shows nothing gets a first-page header to edit', () => {
    enterRunning(pages(0, 0), 0, 'header');
    expect(useRunning.getState().running).toMatchObject({ variant: 'first', owner: 's1' });
    expect(sectionOf('s1')?.header?.first).toHaveLength(1);
  });

  test('variants turn on and off; copy from default; remove', () => {
    enterRunning(pages(0, 0), 1, 'header');
    toggleVariant('last', true);
    expect(sectionOf('s1')?.header?.last).toHaveLength(1);
    useRunning.setState({
      running: { ...(useRunning.getState().running as Running), variant: 'last' },
    });
    copyFromDefault();
    const last = sectionOf('s1')?.header?.last?.[0] as Block & { runs: unknown };
    expect(last.runs).toEqual([{ r: 'text', text: 'Head' }]);
    expect(last.id).not.toBe('h1');
    toggleVariant('last', false);
    expect(sectionOf('s1')?.header).not.toHaveProperty('last');
    expect(useRunning.getState().running?.variant).toBe('default');
    removeVariant();
    expect(sectionOf('s1')?.header).toEqual({ first: null });
    expect(useRunning.getState().running).toBeNull();
  });

  test('unlinking keeps what the section shows as its own copies; linking drops them', () => {
    enterRunning(pages(0, 1), 1, 'header');
    expect(useRunning.getState().running).toMatchObject({ section: 's2', owner: 's1' });
    setLinked(false);
    const own = sectionOf('s2');
    expect(own?.linkToPrevious).toBe(false);
    expect(Object.keys(own?.header ?? {}).sort()).toEqual(['default', 'even', 'first']);
    expect(own?.header?.default?.[0]?.id).not.toBe('h1');
    expect(useRunning.getState().running?.owner).toBe('s2');
    setLinked(true);
    expect(sectionOf('s2')).not.toHaveProperty('header');
    expect(useRunning.getState().running?.owner).toBe('s1');
  });
});
