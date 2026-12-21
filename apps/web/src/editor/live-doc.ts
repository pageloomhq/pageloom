// A template draft as a Yjs document (adr/0196), so two editors' changes merge: the template's
// top-level fields and each section's fields are values (the last change wins), and each section's
// body is a list of blocks by ID, so blocks added, removed, moved or changed by different people
// all survive. Two people changing the same block: the last change wins for that block.
import type { Block, Section, TemplateDocument } from '@pageloom/core';
import * as Y from 'yjs';

const ROOT = 'template';
const STATE = 'state';

type Fields = Record<string, unknown>;

function setJson(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key);
    return;
  }
  const text = JSON.stringify(value);
  if (map.get(key) !== text) map.set(key, text);
}

function syncFields(map: Y.Map<unknown>, fields: Fields, skip: readonly string[]): void {
  for (const key of [...map.keys()]) {
    if (!skip.includes(key) && !(key in fields)) map.delete(key);
  }
  for (const [key, value] of Object.entries(fields)) {
    if (!skip.includes(key)) setJson(map, key, value);
  }
}

/** Brings a list of maps with an `id` in line with `items`, keeping the maps that stay put. */
function syncList<T extends { id: string }>(
  list: Y.Array<Y.Map<unknown>>,
  items: readonly T[],
  fill: (map: Y.Map<unknown>, item: T) => void,
): void {
  const wanted = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  for (let index = list.length - 1; index >= 0; index--) {
    const id = list.get(index).get('id') as string;
    if (!wanted.has(id) || seen.has(id)) list.delete(index, 1);
    else seen.add(id);
  }
  items.forEach((item, index) => {
    const here = index < list.length ? list.get(index) : undefined;
    if (here && here.get('id') === item.id) {
      fill(here, item);
      return;
    }
    // Moved here from further on, or new: (re)made at this place.
    for (let later = index + 1; later < list.length; later++) {
      if (list.get(later).get('id') === item.id) {
        list.delete(later, 1);
        break;
      }
    }
    const made = new Y.Map<unknown>();
    list.insert(index, [made]);
    made.set('id', item.id);
    fill(made, item);
  });
}

function fillBlock(map: Y.Map<unknown>, block: Block): void {
  setJson(map, 'json', block);
}

function fillSection(map: Y.Map<unknown>, section: Section): void {
  const { body, ...fields } = section;
  syncFields(map, fields as Fields, ['id', 'body']);
  let list = map.get('body') as Y.Array<Y.Map<unknown>> | undefined;
  if (!list) {
    list = new Y.Array<Y.Map<unknown>>();
    map.set('body', list);
  }
  syncList(list, body as (Block & { id: string })[], fillBlock);
}

/** Changes the document to hold `template`, touching only what differs. */
export function writeTemplate(
  doc: Y.Doc,
  template: TemplateDocument,
  origin: unknown = 'local',
): void {
  const root = doc.getMap<unknown>(ROOT);
  doc.transact(() => {
    const { sections, ...fields } = template;
    syncFields(root, fields as Fields, ['sections']);
    let list = root.get('sections') as Y.Array<Y.Map<unknown>> | undefined;
    if (!list) {
      list = new Y.Array<Y.Map<unknown>>();
      root.set('sections', list);
    }
    syncList(list, sections, fillSection);
  }, origin);
}

function readFields(map: Y.Map<unknown>, skip: readonly string[]): Fields {
  const fields: Fields = {};
  for (const [key, value] of map.entries()) {
    if (!skip.includes(key) && typeof value === 'string') fields[key] = JSON.parse(value);
  }
  return fields;
}

/** The template the document holds, or null before anyone has put one in. */
export function readTemplate(doc: Y.Doc): TemplateDocument | null {
  const root = doc.getMap<unknown>(ROOT);
  const list = root.get('sections') as Y.Array<Y.Map<unknown>> | undefined;
  if (!list) return null;
  const sections = list.toArray().map((map) => {
    const body = ((map.get('body') as Y.Array<Y.Map<unknown>> | undefined)?.toArray() ?? []).map(
      (block) => JSON.parse(block.get('json') as string) as Block,
    );
    return { id: map.get('id') as string, ...readFields(map, ['id', 'body']), body } as Section;
  });
  return { ...(readFields(root, ['sections']) as Omit<TemplateDocument, 'sections'>), sections };
}

export const hasTemplate = (doc: Y.Doc): boolean => doc.getMap(ROOT).has('sections');

/** The saved draft revision the editors share, so whoever saves next starts from it. */
export const revisionOf = (doc: Y.Doc): number =>
  (doc.getMap(STATE).get('revision') as number) ?? 0;

export function setRevision(doc: Y.Doc, revision: number): void {
  if (revisionOf(doc) < revision) doc.getMap(STATE).set('revision', revision);
}

/**
 * Puts the first template in. Two editors who arrive together at the same draft make the very same
 * items (the same client ID, from the content), which Yjs keeps once.
 */
export function seedTemplate(doc: Y.Doc, template: TemplateDocument, revision: number): void {
  const own = doc.clientID;
  const text = JSON.stringify(template);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  doc.clientID = hash >>> 1 || 1;
  try {
    writeTemplate(doc, template, 'seed');
    doc.transact(() => doc.getMap(STATE).set('revision', revision), 'seed');
  } finally {
    doc.clientID = own;
  }
}
