// What changed between two templates, block by block (build item 5.9b, adr/0184): suggestions show
// it to the reviewer before they accept. Blocks are matched by ID, wherever they sit; a block's own
// settings are compared without the blocks inside it, which are compared on their own.
import type { Block, Run, TemplateDocument } from '../model/types';
import { walkTemplate } from '../model/walk';

export type TemplateChange =
  | {
      kind: 'added' | 'removed' | 'changed' | 'moved';
      blockId: string;
      t: string;
      /** The block's own text before and after, when it has text and the text changed. */
      before?: string;
      after?: string;
    }
  /** A change outside the blocks: styles, fonts, data, page setup and so on. */
  | { kind: 'settings'; area: string };

type Seen = {
  t: string;
  own: string;
  parent: string;
  /** Its place in document order. */
  order: number;
  text: string | undefined;
};

function runsText(runs: readonly Run[]): string {
  let text = '';
  for (const run of runs) {
    if (run.r === 'text') text += run.text;
    else if (run.r === 'field') text += `{{${run.path}}}`;
    else if (run.r === 'break') text += '\n';
    else if (run.r === 'formula') text += '[formula]';
    else if (run.r === 'ruby') text += `${run.base}(${run.text})`;
    else if (run.r === 'pageNumber') text += '{{page}}';
  }
  return text;
}

const isBlock = (value: unknown): value is Block =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Block).id === 'string' &&
  typeof (value as Block).t === 'string';

/** JSON with sorted keys, so key order never counts as a change. */
function stable(value: unknown, top = true): string {
  if (Array.isArray(value)) return `[${value.map((v) => stable(v, false)).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    if (!top && isBlock(value)) return JSON.stringify({ ref: value.id });
    const keys = Object.keys(value).sort();
    return `{${keys
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k], false)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The block's settings, with the blocks inside it as references. */
const ownJson = (block: Block | Record<string, unknown>): string => stable(block);

/** The path of the list a node sits in: `a.b[3]` is in `a.b`. */
function listOf(path: string): string {
  const at = path.lastIndexOf('[');
  return at > 0 && path.endsWith(']') ? path.slice(0, at) : path;
}

function blocksOf(template: TemplateDocument): Map<string, Seen> {
  const seen = new Map<string, Seen>();
  walkTemplate(template, (node, path) => {
    if (node.kind !== 'Block') return;
    const block = node.value;
    if (seen.has(block.id)) return;
    const runs = (block as { runs?: unknown }).runs;
    seen.set(block.id, {
      order: seen.size,
      t: block.t,
      own: ownJson(block),
      parent: listOf(path),
      text: Array.isArray(runs) ? runsText(runs as Run[]) : undefined,
    });
  });
  return seen;
}

/**
 * Blocks that stayed in their list but changed places: those outside the longest run that kept its
 * order, so moving one block up marks that block alone.
 */
function reordered(old: Map<string, Seen>, now: Map<string, Seen>): Set<string> {
  const lists = new Map<string, string[]>();
  for (const [id, block] of now) {
    const was = old.get(id);
    if (!was || was.parent !== block.parent) continue;
    const list = lists.get(block.parent) ?? [];
    list.push(id);
    lists.set(block.parent, list);
  }
  const moved = new Set<string>();
  for (const ids of lists.values()) {
    const places = ids.map((id) => (old.get(id) as Seen).order);
    // Longest increasing run of old places (patience sorting), kept with links back.
    const tails: number[] = [];
    const back: number[] = new Array(places.length).fill(-1);
    for (let i = 0; i < places.length; i++) {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((places[tails[mid] as number] as number) < (places[i] as number)) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0) back[i] = tails[lo - 1] as number;
      tails[lo] = i;
    }
    const kept = new Set<number>();
    for (let i = tails.at(-1) ?? -1; i >= 0; i = back[i] as number) kept.add(i);
    ids.forEach((id, i) => {
      if (!kept.has(i)) moved.add(id);
    });
  }
  return moved;
}

/** The template without its blocks, area by area: a section is its settings. */
function areasOf(template: TemplateDocument): Map<string, string> {
  const areas = new Map<string, string>();
  for (const [key, value] of Object.entries(template)) {
    if (key === 'sections') {
      for (const section of value as { id?: string }[]) {
        const { body: _body, ...rest } = section as Record<string, unknown>;
        areas.set(`section ${section.id ?? ''}`, ownJson(rest));
      }
    } else if (key === 'components') {
      areas.set(
        key,
        Object.keys(value as object)
          .sort()
          .join('\n'),
      );
    } else {
      areas.set(key, stable(value, false));
    }
  }
  return areas;
}

/** The changes that turn `before` into `after`, in `after`'s order, then removed blocks. */
export function compareTemplates(
  before: TemplateDocument,
  after: TemplateDocument,
): TemplateChange[] {
  const changes: TemplateChange[] = [];
  const a = areasOf(before);
  const b = areasOf(after);
  for (const area of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(area) !== b.get(area)) changes.push({ kind: 'settings', area });
  }
  const old = blocksOf(before);
  const now = blocksOf(after);
  const shuffled = reordered(old, now);
  for (const [blockId, block] of now) {
    const was = old.get(blockId);
    if (!was) {
      changes.push({
        kind: 'added',
        blockId,
        t: block.t,
        ...(block.text && { after: block.text }),
      });
    } else if (was.own !== block.own) {
      const texts =
        was.text !== block.text ? { before: was.text ?? '', after: block.text ?? '' } : {};
      changes.push({ kind: 'changed', blockId, t: block.t, ...texts });
    } else if (was.parent !== block.parent || shuffled.has(blockId)) {
      changes.push({ kind: 'moved', blockId, t: block.t });
    }
  }
  for (const [blockId, block] of old) {
    if (!now.has(blockId)) {
      changes.push({
        kind: 'removed',
        blockId,
        t: block.t,
        ...(block.text && { before: block.text }),
      });
    }
  }
  return changes;
}
