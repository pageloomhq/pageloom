// What the pointer and the selected block show on the page: a light outline on the block a click would
// choose, and a small bar beside the chosen one to move, copy or delete it where it stands.
import { insertBlock, moveBlock } from '@pageloom/core';
import { Button } from '@pageloom/ui';
import { ArrowDown, ArrowUp, CopyPlus, Trash2 } from 'lucide-react';
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { announce, describeBlock } from './a11y';
import { newId } from './catalog';
import { renumber } from './clipboard';
import { useDesignPreview } from './design-tools';
import { removeSelected } from './right-panel';
import { useRunning } from './running';
import { useEditor } from './store';
import { blockById } from './template-index';
import { buildTree, siblings } from './tree';

/** The block under the pointer, if a click would choose it rather than place the caret. */
export const useHover = create<{ id: string | null; page: number }>(() => ({ id: null, page: 0 }));

export const setHover = (id: string | null, page = 0) => {
  const now = useHover.getState();
  if (now.id !== id || (id !== null && now.page !== page)) useHover.setState({ id, page });
};

export function HoverFrame({
  page,
  index,
  scale,
}: {
  page: PageInfo;
  index: number;
  scale: number;
}) {
  const id = useHover((state) => (state.page === index ? state.id : null));
  const selected = useEditor((state) => id !== null && state.selection === id);
  if (!id || selected) return null;
  return page.boxes
    .filter((box) => box.id === id)
    .map((box) => (
      <div
        key={`${box.x}-${box.y}`}
        data-hovered={id}
        className="absolute animate-fade rounded-[2px] outline outline-1 outline-offset-2 outline-primary/50"
        style={{
          left: box.x * scale,
          top: box.y * scale,
          width: box.width * scale,
          height: box.height * scale,
        }}
      />
    ));
}

function step(id: string, by: 1 | -1) {
  const { template, run } = useEditor.getState();
  if (!template) return;
  const list = siblings(template, id) ?? [];
  const other = list[list.findIndex((block) => block.id === id) + by];
  if (!other) return;
  const to = by === 1 ? { after: other.id } : { before: other.id };
  if (run((now) => moveBlock(now, { id, to })))
    announce(
      by === 1 ? t('ed.blockBar.movedDown', 'Moved down') : t('ed.blockBar.movedUp', 'Moved up'),
    );
}

/** How far a copy on a canvas stands from the original, in points. */
const COPY_OFFSET = 12;

export function duplicateBlock(id: string) {
  const { template, run, select } = useEditor.getState();
  const block = template && blockById(template, id);
  if (!template || !block) return;
  const [copy] = renumber([block], newId(template));
  if (!copy) return;
  const place = buildTree(template).places.get(id);
  const canvas = place?.canvas ? blockById(template, place.canvas) : undefined;
  const frame = (canvas as { children?: { frame: { x: number; y: number } }[] } | undefined)
    ?.children?.[place?.index ?? -1]?.frame;
  const done = run((now) =>
    insertBlock(now, {
      block: copy,
      at: { after: id },
      ...(frame && {
        frame: { ...frame, x: frame.x + COPY_OFFSET, y: frame.y + COPY_OFFSET } as never,
      }),
    }),
  );
  if (!done) return;
  select(copy.id);
  announce(t('ed.blockBar.copied', 'Copy added'));
}

const TOOL = 'size-7 rounded-full';
/** The bar's height and its distance from the block, in CSS pixels. */
const HEIGHT = 36;
const GAP = 8;

export function BlockBar({
  pages,
  scale,
  scroller,
}: {
  pages: readonly PageInfo[];
  scale: number;
  scroller: RefObject<HTMLElement | null>;
}) {
  const id = useEditor((state) =>
    state.text === null && state.also.length === 0 ? state.selection : null,
  );
  const template = useEditor((state) => (id ? state.template : null));
  const dragging = useDesignPreview((state) => state.preview !== null);
  const running = useRunning((state) => state.running !== null);
  const bar = useRef<HTMLDivElement>(null);
  const index = id ? pages.findIndex((page) => page.boxes.some((box) => box.id === id)) : -1;
  const box = pages[index]?.boxes.find((found) => found.id === id);
  const place = id && template ? buildTree(template).places.get(id) : undefined;
  const shown =
    id !== null && template && box && place && !dragging && !running && place.area === 'body';

  // Placed straight after each render, so it moves with its block without a second one.
  useLayoutEffect(() => {
    const root = scroller.current;
    const element = bar.current;
    const page = root?.querySelector<HTMLElement>(`[data-page="${index}"]`);
    if (!root || !element || !page || !box) return;
    const origin = root.getBoundingClientRect();
    const sheet = page.getBoundingClientRect();
    const left = sheet.left - origin.left + root.scrollLeft;
    const top = sheet.top - origin.top + root.scrollTop;
    // Its far edge on the block's; above the block, or below where the page area starts.
    const x = left + (box.x + box.width) * scale - element.offsetWidth;
    const above = top + box.y * scale - HEIGHT - GAP;
    const y = above >= 0 ? above : top + (box.y + box.height) * scale + GAP;
    element.style.translate = `${Math.round(Math.max(left, x))}px ${Math.round(y)}px`;
  });

  if (!shown) return null;
  const list = place.canvas ? null : siblings(template, id);
  const at = list?.findIndex((block) => block.id === id) ?? -1;
  return (
    <div
      ref={bar}
      role="toolbar"
      data-block-bar
      aria-label={t('ed.blockBar.bar', '{block}: actions', { block: describeBlock(template, id) })}
      className="absolute top-0 left-0 z-10 flex h-9 animate-fade items-center gap-0.5 rounded-full border bg-surface px-1 shadow-md"
      // The page keeps its selection and its keys while a button here is pressed.
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.preventDefault()}
    >
      {list && list.length > 1 && (
        <>
          <Button
            variant="ghost"
            size="icon"
            className={TOOL}
            disabled={at <= 0}
            aria-label={t('ed.blockBar.moveUp', 'Move up')}
            title={t('ed.blockBar.moveUp', 'Move up')}
            onClick={() => step(id, -1)}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={TOOL}
            disabled={at >= list.length - 1}
            aria-label={t('ed.blockBar.moveDown', 'Move down')}
            title={t('ed.blockBar.moveDown', 'Move down')}
            onClick={() => step(id, 1)}
          >
            <ArrowDown />
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        size="icon"
        className={TOOL}
        aria-label={t('ed.blockBar.duplicate', 'Duplicate')}
        title={t('ed.blockBar.duplicate', 'Duplicate')}
        onClick={() => duplicateBlock(id)}
      >
        <CopyPlus />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={`${TOOL} hover:text-danger`}
        aria-label={t('ed.blockBar.delete', 'Delete')}
        title={t('ed.blockBar.delete', 'Delete')}
        onClick={removeSelected}
      >
        <Trash2 />
      </Button>
    </div>
  );
}
