import { describe, expect, it } from 'bun:test';
import type { TemplateDocument } from '@pageloom/core';
import * as Y from 'yjs';
import { readTemplate, seedTemplate, writeTemplate } from './live-doc';

const para = (id: string, text: string) => ({ id, t: 'paragraph', runs: [{ text }] });
const template = (body: unknown[], extra: Record<string, unknown> = {}) =>
  ({
    formatVersion: 2,
    sections: [{ id: 's1', page: { size: 'A4' }, body }],
    ...extra,
  }) as unknown as TemplateDocument;

/** Two documents that exchange every update, as the room does. */
function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on(
    'update',
    (u: Uint8Array, origin: unknown) => origin !== 'remote' && Y.applyUpdate(b, u, 'remote'),
  );
  b.on(
    'update',
    (u: Uint8Array, origin: unknown) => origin !== 'remote' && Y.applyUpdate(a, u, 'remote'),
  );
  return { a, b };
}

describe('live document', () => {
  it('reads back what was written', () => {
    const doc = new Y.Doc();
    const t = template([para('p1', 'One'), para('p2', 'Two')], { language: 'en' });
    writeTemplate(doc, t);
    expect(readTemplate(doc)).toEqual(t);
    const next = template([para('p2', 'Two!'), para('p3', 'Three')]);
    writeTemplate(doc, next);
    expect(readTemplate(doc)).toEqual(next);
  });

  it('merges changes to different blocks made at the same time', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const start = template([para('p1', 'One'), para('p2', 'Two')]);
    seedTemplate(a, start, 1);
    seedTemplate(b, start, 1);
    // Same seed, same items: kept once.
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(readTemplate(b)).toEqual(start);
    writeTemplate(a, template([para('p1', 'One, by Ann'), para('p2', 'Two')]));
    writeTemplate(b, template([para('p1', 'One'), para('p2', 'Two'), para('p3', 'Three, by Ben')]));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    const merged = template([
      para('p1', 'One, by Ann'),
      para('p2', 'Two'),
      para('p3', 'Three, by Ben'),
    ]);
    expect(readTemplate(a)).toEqual(merged);
    expect(readTemplate(b)).toEqual(merged);
  });

  it('keeps a block moved by one editor and changed by another in step', () => {
    const { a, b } = pair();
    writeTemplate(a, template([para('p1', 'One'), para('p2', 'Two'), para('p3', 'Three')]));
    writeTemplate(b, template([para('p3', 'Three'), para('p1', 'One'), para('p2', 'Two')]));
    expect(readTemplate(a)).toEqual(readTemplate(b));
    expect((readTemplate(a)?.sections[0]?.body ?? []).map((x) => x.id)).toEqual(['p3', 'p1', 'p2']);
  });
});
