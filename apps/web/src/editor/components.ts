// Components in the designer (adr/0163): blocks kept once under a name and shown wherever an instance
// stands. Editing one lays out a view of the template whose only page shows the component's blocks; the
// blocks keep their IDs, so typing and formatting run the usual commands on the component itself, and every
// instance follows. Leaving needs no write-back.
import {
  type Block,
  componentUses,
  createComponent,
  deleteComponent,
  detachComponent,
  insertBlock,
  type Position,
  renameComponent,
  type TemplateDocument,
} from '@pageloom/core';
import { create } from 'zustand';
import type { PageBox } from '../engine/protocol';
import { t } from '../i18n';
import { announce } from './a11y';
import { newId } from './catalog';
import { useEditor } from './store';
import { buildTree } from './tree';

/** The component being edited, if any. */
export const useComponentEdit = create<{ editing: string | null }>(() => ({ editing: null }));

/**
 * What the engine lays out while a component is edited: the first section's page with the component's
 * blocks as its body, without headers, footers or page items. The component itself leaves the list, so its
 * block IDs stand once.
 */
export function componentView(template: TemplateDocument, name: string): TemplateDocument {
  const blocks = template.components?.[name];
  const first = template.sections[0];
  if (!blocks || !first) return template;
  const { [name]: _edited, ...others } = template.components ?? {};
  return {
    ...template,
    components: others,
    sections: [{ id: first.id, page: first.page, body: blocks }],
  };
}

/** The instance a laid-out copy belongs to: engine copies of a component's blocks end `@<instance>`. */
export function instanceOf(id: string): string | null {
  return id.match(/@([^@~]+)/)?.[1] ?? null;
}

const withInstancesCache = new WeakMap<readonly PageBox[], PageBox[]>();

/**
 * A page's boxes with one more for each instance shown on it: the bounds of its copies, after the boxes
 * around it, so a click inside picks the instance.
 */
export function withInstances(boxes: readonly PageBox[]): PageBox[] {
  const cached = withInstancesCache.get(boxes);
  if (cached) return cached;
  const bounds = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  for (const box of boxes) {
    const instance = instanceOf(box.id);
    if (!instance) continue;
    const found = bounds.get(instance);
    const x1 = box.x + box.width;
    const y1 = box.y + box.height;
    if (!found) bounds.set(instance, { x0: box.x, y0: box.y, x1, y1 });
    else {
      found.x0 = Math.min(found.x0, box.x);
      found.y0 = Math.min(found.y0, box.y);
      found.x1 = Math.max(found.x1, x1);
      found.y1 = Math.max(found.y1, y1);
    }
  }
  const out = [
    ...boxes,
    ...[...bounds].map(([id, b]) => ({
      id,
      x: b.x0,
      y: b.y0,
      width: b.x1 - b.x0,
      height: b.y1 - b.y0,
    })),
  ];
  withInstancesCache.set(boxes, out);
  return out;
}

/** A free component name: `base`, else `base 2`, `base 3`… */
export function freeName(
  template: TemplateDocument,
  base = t('ed.components.component', 'Component'),
): string {
  const taken = new Set(Object.keys(template.components ?? {}));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** The selected blocks that may become a component: in the flow, not a canvas item. */
export function selectedForComponent(): string[] {
  const { template, selection, also } = useEditor.getState();
  if (!template || !selection) return [];
  const place = buildTree(template).places.get(selection);
  if (!place || place.canvas) return [];
  return [selection, ...also];
}

/** Makes a component of the selected blocks; the instance that takes their place is selected. */
export function makeComponent(name: string): boolean {
  const { template, run, select } = useEditor.getState();
  const ids = selectedForComponent();
  if (!template || ids.length === 0) return false;
  const instanceId = newId(template);
  const ok = run((t) => createComponent(t, { name, ids, instanceId }));
  if (ok) {
    select(instanceId);
    announce(t('ed.components.madeTheComponent', 'Made the component {name}.', { name }));
  }
  return ok;
}

/** Where an instance goes: after the selected block in the flow, else at the end of the first section. */
function placeFor(template: TemplateDocument, editing: string | null): Position {
  const { selection } = useEditor.getState();
  const place = selection ? buildTree(template).places.get(selection) : undefined;
  if (selection && place && !place.canvas && (place.area === 'body' || place.area === 'component'))
    return { after: selection };
  if (editing) return { parent: { component: editing } };
  return { parent: { section: template.sections[0]?.id as string } };
}

/** Adds an instance of a component. */
export function insertInstance(name: string): boolean {
  const { template, run, select } = useEditor.getState();
  const editing = useComponentEdit.getState().editing;
  if (!template) return false;
  if (editing === name) {
    useEditor.setState({ problem: 'A component cannot show itself.' });
    return false;
  }
  const id = newId(template);
  const block = { id, t: 'component', ref: name } as Block;
  const ok = run((t) => insertBlock(t, { block, at: placeFor(t, editing) }));
  if (ok) select(id);
  return ok;
}

export function renameOne(from: string, to: string): boolean {
  const ok = useEditor.getState().run((t) => renameComponent(t, { from, to }));
  if (ok && useComponentEdit.getState().editing === from)
    useComponentEdit.setState({ editing: to });
  return ok;
}

export function deleteOne(name: string): boolean {
  if (useComponentEdit.getState().editing === name) leaveComponent();
  return useEditor.getState().run((t) => deleteComponent(t, { name }));
}

/** Replaces an instance with its own copy of the blocks, which no longer follow the component. */
export function detachOne(id: string): boolean {
  const { template, run, select } = useEditor.getState();
  if (!template) return false;
  // One ID base, numbered for each copied block.
  const base = newId(template);
  let n = 0;
  const ok = run((t) => detachComponent(t, { id, newId: () => `${base}-${n++}` }));
  if (ok) {
    select(`${base}-0`);
    announce(
      t('ed.components.detachedTheCopyNo', 'Detached: the copy no longer follows the component.'),
    );
  }
  return ok;
}

export function enterComponent(name: string): void {
  const { template, select, setText } = useEditor.getState();
  if (!template?.components?.[name]) return;
  setText(null);
  select(null);
  useComponentEdit.setState({ editing: name });
  announce(
    t(
      'ed.components.editingTheComponentEvery',
      'Editing the component {name}. Every instance changes with it.',
      { name },
    ),
  );
}

export function leaveComponent(): void {
  const { setText, select } = useEditor.getState();
  if (!useComponentEdit.getState().editing) return;
  setText(null);
  select(null);
  useComponentEdit.setState({ editing: null });
  announce(t('ed.components.backToTheDocument', 'Back to the document.'));
}

/** Components by name with how many instances show them. */
export function componentList(template: TemplateDocument): { name: string; uses: number }[] {
  const uses = componentUses(template);
  return Object.keys(template.components ?? {}).map((name) => ({
    name,
    uses: uses.get(name)?.length ?? 0,
  }));
}
