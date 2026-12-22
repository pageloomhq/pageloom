// Lookups over a template, worked out once per version of it. The editor asks for blocks by ID many times
// for every keystroke; templates in the store are never changed in place (every command makes a new one),
// so what was found stays right for as long as that version is held.
import { type Block, cellOfBlock, type TemplateDocument, walkTemplate } from '@pageloom/core';

/** Keeps `read`'s answer for each template version, and lets go of it with the version. */
export function perTemplate<T>(read: (template: TemplateDocument) => T) {
  const kept = new WeakMap<TemplateDocument, { value: T }>();
  return (template: TemplateDocument): T => {
    let found = kept.get(template);
    if (!found) {
      found = { value: read(template) };
      kept.set(template, found);
    }
    return found.value;
  };
}

/** Every block by ID, wherever it sits. With a repeated ID the first block is the one meant. */
export const blocksById = perTemplate((template): ReadonlyMap<string, Block> => {
  const blocks = new Map<string, Block>();
  walkTemplate(template, (node) => {
    if (node.kind === 'Block' && !blocks.has(node.value.id)) blocks.set(node.value.id, node.value);
  });
  return blocks;
});

export const blockById = (template: TemplateDocument, id: string): Block | undefined =>
  blocksById(template).get(id);

const cells = perTemplate(() => new Map<string, ReturnType<typeof cellOfBlock>>());

/** The table cell a block is in, as `cellOfBlock` finds it. */
export function cellPlace(template: TemplateDocument, id: string): ReturnType<typeof cellOfBlock> {
  const known = cells(template);
  if (!known.has(id)) known.set(id, cellOfBlock(template, id));
  return known.get(id);
}

/** Keeps the last answer of `read`, given again while it is asked with the same arguments. */
export function lastOf<A extends readonly unknown[], T>(read: (...args: A) => T) {
  let last: { args: A; value: T } | undefined;
  return (...args: A): T => {
    const held = last;
    if (held && args.every((arg, i) => Object.is(arg, held.args[i]))) return held.value;
    const value = read(...args);
    last = { args, value };
    return value;
  };
}
