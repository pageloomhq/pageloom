import { beforeEach, describe, expect, test } from 'bun:test';
import type { Block, TemplateDocument } from '@pageloom/core';
import {
  assetsIn,
  insertAsset,
  replacePicture,
  START_BOX,
  selectedPicture,
  startSize,
} from './assets';
import { useEditor } from './store';
import { EMPTY_INDEX } from './text-index';
import { setTextIndex } from './typing';

globalThis.requestAnimationFrame ??= () => 0;

const template = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [
        { id: 'p', t: 'paragraph', runs: [{ r: 'text', text: 'Hello' }] },
        { id: 'logo', t: 'image', source: { kind: 'asset', assetId: 'a1' }, alt: 'Logo' },
        { id: 'c', t: 'canvas', height: 'page', children: [] },
      ],
    },
  ],
});

const state = () => useEditor.getState();
const body = () => (state().template as TemplateDocument).sections[0]?.body as Block[];
const photo = { id: 'a2', width: 800, height: 400 };

beforeEach(() => {
  state().load(template(), 1);
  state().setMode('document');
  setTextIndex({ ...EMPTY_INDEX, blocks: ['p'] });
});

describe('asset library', () => {
  test('lists the assets a template uses, wherever they are', () => {
    const t = template();
    const canvas = t.sections[0]?.body[2] as unknown as { children: unknown[] };
    canvas.children.push({
      block: { id: 'x', t: 'image', source: { kind: 'asset', assetId: 'a9' } },
      frame: { x: 0, y: 0, w: 10, h: 10, rotation: 0 },
    });
    expect([...assetsIn(t)].sort()).toEqual(['a1', 'a9']);
    expect(assetsIn(null).size).toBe(0);
  });

  test('a picture starts at its CSS-pixel size, scaled down to fit the start box', () => {
    expect(startSize({ width: 100, height: 50 })).toEqual({ w: 75, h: 37.5 });
    expect(startSize(photo)).toEqual({ w: START_BOX, h: START_BOX / 2 });
    expect(startSize({ width: 10, height: 4000 })).toEqual({ w: 1, h: START_BOX });
  });

  test('inserts at the caret in document mode, selected', () => {
    state().setText({ anchor: { block: 'p', offset: 5 }, focus: { block: 'p', offset: 5 } });
    expect(insertAsset(photo)).toBe(true);
    const added = body()[1] as Extract<Block, { t: 'image' }>;
    expect(added).toMatchObject({ t: 'image', source: { kind: 'asset', assetId: 'a2' } });
    expect(state().selection).toBe(added.id);
    expect(state().text).toBeNull();
  });

  test('in design mode the picture goes on the canvas at its start size', () => {
    state().setMode('design');
    expect(insertAsset(photo)).toBe(true);
    const canvas = body()[2] as Extract<Block, { t: 'canvas' }>;
    expect(canvas.children).toHaveLength(1);
    expect(canvas.children[0]?.frame).toMatchObject({ w: START_BOX, h: START_BOX / 2 });
    expect(state().selection).toBe(canvas.children[0]?.block.id as string);
  });

  test('replaces the selected picture, keeping its description, and undoes', () => {
    state().select('logo');
    expect(selectedPicture(state().template, state().selection)).toBe('logo');
    expect(selectedPicture(state().template, 'p')).toBeNull();
    replacePicture('logo', 'a2');
    expect(body()[1]).toMatchObject({ source: { kind: 'asset', assetId: 'a2' }, alt: 'Logo' });
    state().undo();
    expect(body()[1]).toMatchObject({ source: { kind: 'asset', assetId: 'a1' } });
  });
});
