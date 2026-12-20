import { describe, expect, test } from 'bun:test';
import type { Block } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { render } from '../testing';

const field = (extra: object, id = 'f') =>
  ({ id, t: 'formField', field: 'name', ...extra }) as never as Block;
const fieldsOf = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.displayLists.flatMap((list) =>
    list.commands.flatMap((c) => (c.op === 'field' ? [c] : [])),
  ) as Extract<DisplayCommand, { op: 'field' }>[];
};

describe('form field (adr/0176)', () => {
  test('makes a text field as wide as it is given, with its starting value laid out', async () => {
    const [made] = await fieldsOf([field({ label: 'Name', required: true })], { name: 'Ann' });
    expect(made?.rect).toMatchObject({ x: 10, y: 10, width: 200 });
    expect(made?.field).toMatchObject({
      name: 'name',
      kind: 'text',
      label: 'Name',
      value: 'Ann',
      required: true,
    });
    const lines = made?.field.lines ?? [];
    expect(lines.map((run) => run.text).join('')).toBe('Ann');
    // In page space, inside the box.
    expect(lines[0]?.x[0]).toBeGreaterThanOrEqual(12);
  });

  test('starts empty without data, and names a field after its path without dots', async () => {
    const [made] = await fieldsOf([field({ field: 'customer.name' })]);
    expect(made?.field.name).toBe('customer_name');
    expect(made?.field.value).toBeUndefined();
    expect(made?.field.label).toBe('customer.name');
  });

  test('ticks a check box from the data, and keeps its square', async () => {
    const [made] = await fieldsOf([field({ kind: 'checkbox', field: 'agree' })], { agree: true });
    expect(made?.field).toMatchObject({ kind: 'checkbox', checked: true });
    expect(made?.rect.width).toBe(made?.rect.height);
  });

  test('wraps a multiline value and keeps a choice field to its choices', async () => {
    const long = 'word '.repeat(40).trim();
    const [notes, size] = await fieldsOf(
      [
        field({ kind: 'multiline', field: 'notes' }, 'a'),
        field({ kind: 'choice', field: 'size', options: ['S', 'M'], width: 60 }, 'b'),
      ],
      { notes: long, size: 'M' },
    );
    const ys = new Set(notes?.field.lines?.map((run) => run.y[0]));
    expect(ys.size).toBeGreaterThan(1);
    expect(size?.field).toMatchObject({ kind: 'choice', options: ['S', 'M'], value: 'M' });
    expect(size?.rect.width).toBe(60);
  });

  test('makes an empty signature field', async () => {
    const block = { id: 's', t: 'signature', field: 'sign' } as never as Block;
    const [made] = await fieldsOf([block], { sign: 'ignored' });
    expect(made?.field).toMatchObject({ kind: 'signature', name: 'sign' });
    expect(made?.field.value).toBeUndefined();
  });

  test('refuses a kind it does not know and a choice field without choices', async () => {
    await expect(render([field({ kind: 'radio' })])).rejects.toThrow('render.form_field');
    await expect(render([field({ kind: 'choice' })])).rejects.toThrow('render.form_field');
    await expect(render([field({ options: ['a'] })])).rejects.toThrow('render.form_field');
  });
});
