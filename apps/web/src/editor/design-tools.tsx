// Design mode on the page (build item 4.5): drag selected canvas items (Alt: no snapping), resize the
// selected one by its handles (Shift on a corner keeps the proportions), nudge with the arrow keys,
// and align or distribute from the Arrange section. Changes are one undo step each.

import type { TemplateDocument } from '@pageloom/core';
import {
  groupCanvasItems,
  type LayerMove,
  reorderCanvasItem,
  setCanvasItem,
  ungroupCanvasItems,
} from '@pageloom/core';
import { Button, Checkbox, Label, NativeSelect } from '@pageloom/ui';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  BringToFront,
  Group,
  SendToBack,
  Ungroup,
} from 'lucide-react';
import { useId, useMemo } from 'react';
import { create } from 'zustand';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { announce } from './a11y';
import { newId } from './catalog';
import {
  type AlignTo,
  alignChanges,
  type Change,
  changeFrames,
  distributeChanges,
  type Guide,
  HANDLES,
  type Handle,
  NUDGE,
  NUDGE_FAR,
  type Rect,
  resizeRect,
  SNAP_PX,
  snapMove,
} from './design';
import { pageMargins } from './geometry';
import { useEditor } from './store';
import { buildTree, type Tree } from './tree';
import { blockOf } from './typing';

interface Preview {
  page: number;
  rects: Map<string, Rect>;
  guides: Guide[];
}

/** What a drag shows before it is let go: the items' new places and the snap guides. */
export const useDesignPreview = create<{ preview: Preview | null }>(() => ({ preview: null }));

/** Canvas items picked and moved on the page: not inside a group, not locked. */
export function pickable(tree: Tree): Set<string> {
  return new Set(
    [...tree.canvasItems].filter((id) => !tree.grouped.has(id) && !tree.locked.has(id)),
  );
}

/** The selected block and the others selected with it, among the pickable canvas items. */
export function selectedItems(tree: Tree): string[] {
  const { selection, also } = useEditor.getState();
  const items = pickable(tree);
  return [selection, ...also].filter((id): id is string => !!id && items.has(id));
}

const rectOf = (page: PageInfo, id: string): Rect | undefined => {
  const box = page.boxes.find((found) => found.id === id);
  return box && { x: box.x, y: box.y, w: box.width, h: box.height };
};

export interface PageFrame {
  page: PageInfo;
  index: number;
  /** The page's content area, inside the margins. */
  content: Rect;
  scale: number;
}

/** A page's area inside its margins. */
export function contentArea(
  page: PageInfo,
  margins: { top: number; right: number; bottom: number; left: number },
): Rect {
  return {
    x: margins.left,
    y: margins.top,
    w: page.width - margins.left - margins.right,
    h: page.height - margins.top - margins.bottom,
  };
}

interface Session {
  kind: 'move' | 'resize';
  frame: PageFrame;
  start: { x: number; y: number };
  rects: Map<string, Rect>;
  others: Rect[];
  handle?: Handle;
  moved: boolean;
  result: Map<string, Change>;
}

let session: Session | null = null;

/** Starts dragging the selected items on a page from a point (in points). */
export function beginMove(frame: PageFrame, ids: readonly string[], x: number, y: number) {
  const rects = new Map<string, Rect>();
  for (const id of ids) {
    const rect = rectOf(frame.page, id);
    if (rect) rects.set(id, rect);
  }
  if (rects.size === 0) return false;
  const tree = currentTree();
  const items = tree ? pickable(tree) : new Set<string>();
  const others = frame.page.boxes
    .filter((box) => (items.has(box.id) || tree?.locked.has(box.id)) && !rects.has(box.id))
    .map((box) => ({ x: box.x, y: box.y, w: box.width, h: box.height }));
  session = {
    kind: 'move',
    frame,
    start: { x, y },
    rects,
    others,
    moved: false,
    result: new Map(),
  };
  return true;
}

function beginResize(frame: PageFrame, id: string, handle: Handle, x: number, y: number) {
  const rect = rectOf(frame.page, id);
  if (!rect) return;
  session = {
    kind: 'resize',
    frame,
    start: { x, y },
    rects: new Map([[id, rect]]),
    others: [],
    handle,
    moved: false,
    result: new Map(),
  };
}

/** Follows the pointer; `free` (Alt) turns snapping off, `keepRatio` (Shift) keeps proportions. */
export function dragTo(x: number, y: number, free: boolean, keepRatio: boolean) {
  const s = session;
  if (!s) return;
  const { frame } = s;
  let dx = x - s.start.x;
  let dy = y - s.start.y;
  // A press that barely moves is a click, not a drag.
  if (!s.moved && Math.hypot(dx, dy) * frame.scale < 3) return;
  s.moved = true;
  const rects = new Map<string, Rect>();
  let guides: Guide[] = [];
  s.result = new Map();
  if (s.kind === 'move') {
    const all = [...s.rects.values()];
    const left = Math.min(...all.map((r) => r.x));
    const top = Math.min(...all.map((r) => r.y));
    const right = Math.max(...all.map((r) => r.x + r.w));
    const bottom = Math.max(...all.map((r) => r.y + r.h));
    if (!free) {
      const snap = snapMove(
        { x: left + dx, y: top + dy, w: right - left, h: bottom - top },
        s.others,
        { w: frame.page.width, h: frame.page.height },
        frame.content,
        SNAP_PX / frame.scale,
      );
      dx += snap.dx;
      dy += snap.dy;
      guides = snap.guides;
    }
    for (const [id, r] of s.rects) {
      rects.set(id, { ...r, x: r.x + dx, y: r.y + dy });
      s.result.set(id, { dx, dy });
    }
  } else {
    const [[id, r]] = [...s.rects] as [[string, Rect]];
    const next = resizeRect(r, s.handle as Handle, dx, dy, keepRatio);
    rects.set(id, next);
    s.result.set(id, { dx: next.x - r.x, dy: next.y - r.y, dw: next.w - r.w, dh: next.h - r.h });
  }
  useDesignPreview.setState({ preview: { page: frame.index, rects, guides } });
}

/** Lets go: the change is applied as one undo step. True if the press was a drag. */
export function endDrag(): boolean {
  const s = session;
  session = null;
  useDesignPreview.setState({ preview: null });
  if (!s?.moved) return false;
  applyChanges(
    s.result,
    s.kind === 'move' ? t('ed.designTools.moved', 'Moved') : t('ed.designTools.resized', 'Resized'),
  );
  return true;
}

export function cancelDrag() {
  session = null;
  useDesignPreview.setState({ preview: null });
}

export const dragging = () => session !== null;

let treeCache: { template: unknown; tree: Tree } | null = null;
function currentTree(): Tree | null {
  const template = useEditor.getState().template;
  if (!template) return null;
  if (treeCache?.template !== template) treeCache = { template, tree: buildTree(template) };
  return treeCache.tree;
}

function applyChanges(changes: ReadonlyMap<string, Change>, said: string, group?: string) {
  const tree = currentTree();
  if (!tree || changes.size === 0) return false;
  const done = useEditor.getState().run((t) => changeFrames(t, tree, changes), group);
  if (done) announce(said);
  return done;
}

/** Arrow keys move the selected canvas items in design mode: 1 point, 10 with Shift. */
export function nudgeKey(event: KeyboardEvent): boolean {
  const state = useEditor.getState();
  if (state.mode !== 'design' || state.text) return false;
  const step = event.shiftKey ? NUDGE_FAR : NUDGE;
  const move: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  const delta = move[event.key];
  const tree = currentTree();
  if (!delta || !tree) return false;
  const ids = selectedItems(tree);
  if (ids.length === 0) return false;
  event.preventDefault();
  const [dx, dy] = delta;
  // Repeated presses are one undo step.
  applyChanges(
    new Map(ids.map((id) => [id, { dx, dy }])),
    t('ed.designTools.moved', 'Moved'),
    'nudge',
  );
  return true;
}

const CURSORS: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

const handleStyle = (handle: Handle) => ({
  left: handle.includes('w') ? -5 : handle.includes('e') ? 'calc(100% - 5px)' : 'calc(50% - 5px)',
  top: handle.includes('n') ? -5 : handle.includes('s') ? 'calc(100% - 5px)' : 'calc(50% - 5px)',
  cursor: CURSORS[handle],
});

/** Per page: selected items' outlines with handles, the drag preview and the snap guides. */
export function DesignOverlay({ frame }: { frame: PageFrame }) {
  const mode = useEditor((state) => state.mode);
  const template = useEditor((state) => state.template);
  const selection = useEditor((state) => state.selection);
  const also = useEditor((state) => state.also);
  const preview = useDesignPreview((state) => state.preview);
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);
  if (mode !== 'design' || !tree) return null;
  const px = (points: number) => points * frame.scale;
  const items = pickable(tree);
  const ids = [selection, ...also].filter((id): id is string => !!id && items.has(id));
  const shown = preview?.page === frame.index ? preview : null;
  const single = ids.length === 1 ? ids[0] : undefined;
  const singleRect = single && (shown?.rects.get(single) ?? rectOf(frame.page, single));
  return (
    <div
      className="pointer-events-none absolute inset-0"
      data-testid={`design-overlay-${frame.index}`}
    >
      {shown &&
        [...shown.rects].map(([id, r]) => (
          <div
            key={`g-${id}`}
            className="absolute outline outline-1 outline-primary"
            data-ghost={id}
            style={{ left: px(r.x), top: px(r.y), width: px(r.w), height: px(r.h) }}
          />
        ))}
      {shown?.guides.map((guide) =>
        guide.axis === 'x' ? (
          <div
            key={`x-${guide.at}`}
            data-testid="snap-guide"
            className="absolute w-px bg-danger"
            style={{ left: px(guide.at), top: px(guide.from), height: px(guide.to - guide.from) }}
          />
        ) : (
          <div
            key={`y-${guide.at}`}
            data-testid="snap-guide"
            className="absolute h-px bg-danger"
            style={{ top: px(guide.at), left: px(guide.from), width: px(guide.to - guide.from) }}
          />
        ),
      )}
      {single && singleRect && (
        <div
          className="absolute"
          style={{
            left: px(singleRect.x),
            top: px(singleRect.y),
            width: px(singleRect.w),
            height: px(singleRect.h),
          }}
        >
          {HANDLES.map((handle) => (
            <div
              key={handle}
              aria-hidden
              data-testid={`resize-${handle}`}
              className="pointer-events-auto absolute size-2.5 rounded-[2px] border border-primary bg-surface"
              style={handleStyle(handle)}
              onPointerDown={(event) => {
                event.stopPropagation();
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                const at = pointOf(event, frame);
                beginResize(frame, single, handle, at.x, at.y);
              }}
              onPointerMove={(event) => {
                if (!dragging()) return;
                const at = pointOf(event, frame);
                dragTo(at.x, at.y, event.altKey, event.shiftKey);
              }}
              onPointerUp={() => endDrag()}
              onPointerCancel={cancelDrag}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** A pointer's place on the page, in points. */
function pointOf(event: React.PointerEvent, frame: PageFrame) {
  const page = (event.currentTarget as HTMLElement).closest('[data-page]') as HTMLElement;
  const rect = page.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / frame.scale,
    y: (event.clientY - rect.top) / frame.scale,
  };
}

const ALIGN: { how: AlignTo; label: string; Icon: typeof AlignStartVertical }[] = [
  { how: 'left', label: t('ed.designTools.alignLeft', 'Align left'), Icon: AlignStartVertical },
  {
    how: 'center',
    label: t('ed.designTools.alignCentre', 'Align centre'),
    Icon: AlignCenterVertical,
  },
  { how: 'right', label: t('ed.designTools.alignRight', 'Align right'), Icon: AlignEndVertical },
  { how: 'top', label: t('ed.designTools.alignTop', 'Align top'), Icon: AlignStartHorizontal },
  {
    how: 'middle',
    label: t('ed.designTools.alignMiddle', 'Align middle'),
    Icon: AlignCenterHorizontal,
  },
  {
    how: 'bottom',
    label: t('ed.designTools.alignBottom', 'Align bottom'),
    Icon: AlignEndHorizontal,
  },
];

/**
 * Align and distribute the selected canvas items. One item aligns to the page's content area;
 * several align to their bounds; three or more can be spaced evenly.
 */
export function ArrangeSection({ pages }: { pages: PageInfo[] }) {
  const template = useEditor((state) => state.template);
  useEditor((state) => state.selection);
  useEditor((state) => state.also);
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);
  if (!tree || !template) return null;
  const ids = selectedItems(tree);
  if (ids.length === 0) return null;
  // Items are arranged on the page where the selected one is.
  const index = pages.findIndex((page) => page.boxes.some((box) => box.id === ids[0]));
  const page = pages[index];
  if (!page) return null;
  const rects = new Map<string, Rect>();
  for (const id of ids) {
    const rect = rectOf(page, id);
    if (rect) rects.set(id, rect);
  }
  const area = contentArea(page, pageMargins(template, pages, index));
  return (
    <section
      className="grid gap-2 border-t pt-3"
      aria-label={t('ed.designTools.arrange', 'Arrange')}
    >
      <h3 className="font-medium">
        Arrange
        {ids.length > 1 && (
          <span className="font-normal text-fg-muted">
            {' '}
            {t('ed.designTools.items', '({count} items)', { count: ids.length })}
          </span>
        )}
      </h3>
      <fieldset className="flex flex-wrap gap-1" aria-label={t('ed.designTools.align', 'Align')}>
        {ALIGN.map(({ how, label, Icon }) => (
          <Button
            key={how}
            variant="outline"
            size="icon"
            aria-label={ids.length > 1 ? label : `${label} to the margins`}
            title={ids.length > 1 ? label : `${label} to the margins`}
            onClick={() =>
              applyChanges(alignChanges(rects, how, area), t('ed.designTools.aligned', 'Aligned'))
            }
          >
            <Icon aria-hidden />
          </Button>
        ))}
      </fieldset>
      {ids.length > 2 && (
        <fieldset className="flex gap-1" aria-label={t('ed.designTools.distribute', 'Distribute')}>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              applyChanges(
                distributeChanges(rects, 'x'),
                t('ed.designTools.spacedEvenly', 'Spaced evenly'),
              )
            }
          >
            <AlignHorizontalDistributeCenter aria-hidden />{' '}
            {t('ed.designTools.spaceAcross', 'Space across')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              applyChanges(
                distributeChanges(rects, 'y'),
                t('ed.designTools.spacedEvenly', 'Spaced evenly'),
              )
            }
          >
            <AlignVerticalDistributeCenter aria-hidden />{' '}
            {t('ed.designTools.spaceDown', 'Space down')}
          </Button>
        </fieldset>
      )}
      {ids.length === 1 && (
        <fieldset className="flex flex-wrap gap-1" aria-label={t('ed.designTools.layer', 'Layer')}>
          {LAYERS.map(({ to, label }) => (
            <Button
              key={to}
              variant="outline"
              size="sm"
              onClick={() => {
                const id = ids[0] as string;
                if (useEditor.getState().run((t) => reorderCanvasItem(t, { id, to })))
                  announce(label);
              }}
            >
              {to === 'front' && <BringToFront aria-hidden />}
              {to === 'back' && <SendToBack aria-hidden />}
              {label}
            </Button>
          ))}
        </fieldset>
      )}
      {ids.length > 1 && (
        <Button variant="outline" size="sm" className="w-fit" onClick={() => group(ids)}>
          <Group aria-hidden /> {t('ed.designTools.group', 'Group')}
        </Button>
      )}
      {ids.length === 1 && isGroup(template, tree, ids[0] as string) && (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => ungroup(ids[0] as string)}
        >
          <Ungroup aria-hidden /> {t('ed.designTools.ungroup', 'Ungroup')}
        </Button>
      )}
    </section>
  );
}

const LAYERS: { to: LayerMove; label: string }[] = [
  { to: 'front', label: t('ed.designTools.bringToFront', 'Bring to front') },
  { to: 'forward', label: t('ed.designTools.bringForward', 'Bring forward') },
  { to: 'backward', label: t('ed.designTools.sendBackward', 'Send backward') },
  { to: 'back', label: t('ed.designTools.sendToBack', 'Send to back') },
];

/** A canvas of fixed height standing on a canvas: a group (adr/0156). */
function isGroup(template: TemplateDocument, tree: Tree, id: string): boolean {
  const block = blockOf(template, id);
  return tree.canvasItems.has(id) && block?.t === 'canvas' && typeof block.height === 'number';
}

function group(ids: string[]) {
  const { run, select } = useEditor.getState();
  let made = '';
  const done = run((t) => {
    made = newId(t);
    return groupCanvasItems(t, { ids, groupId: made });
  });
  if (done) {
    select(made);
    announce(t('ed.designTools.groupedItems', 'Grouped {count} items', { count: ids.length }));
  }
}

function ungroup(id: string) {
  const { run, template, selectMany } = useEditor.getState();
  const block = template && blockOf(template, id);
  const inside =
    block?.t === 'canvas'
      ? (block.children as { block: { id: string } }[]).map((i) => i.block.id)
      : [];
  if (run((t) => ungroupCanvasItems(t, { id }))) {
    selectMany(inside);
    announce(t('ed.designTools.ungrouped', 'Ungrouped'));
  }
}

/** A canvas item's own settings: locked on the page, and pushing items below when it grows. */
export function ItemSettings({ id }: { id: string }) {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const lockId = useId();
  const pushId = useId();
  const wrapId = useId();
  const flowId = useId();
  const verticalId = useId();
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);
  const place = tree?.places.get(id);
  if (!template || place?.canvas === undefined || place.index === undefined) return null;
  const canvas = blockOf(template, place.canvas) as
    | {
        children?: {
          locked?: boolean;
          pushDown?: boolean;
          textWrap?: object;
          flowInto?: string;
          writingMode?: string;
          block: { id: string; t: string };
        }[];
      }
    | undefined;
  const item = canvas?.children?.[place.index];
  if (!item) return null;
  const flows =
    place.area !== 'underlay' &&
    place.area !== 'overlay' &&
    (item.block.t === 'paragraph' || item.block.t === 'heading');
  // The frames this one may continue in: the command's own checks decide (adr/0225).
  const targets = flows
    ? (canvas?.children ?? []).flatMap((other, index) => {
        if (other.block.id === id) return [];
        if (other.block.id !== item.flowInto) {
          try {
            setCanvasItem(template, { id, flowInto: other.block.id });
          } catch {
            return [];
          }
        }
        return [{ value: other.block.id, number: index + 1 }];
      })
    : [];
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Checkbox
          id={lockId}
          checked={item.locked === true}
          onCheckedChange={(on) => {
            if (run((t) => setCanvasItem(t, { id, locked: on === true })))
              announce(
                on === true
                  ? t('ed.designTools.locked', 'Locked')
                  : t('ed.designTools.unlocked', 'Unlocked'),
              );
          }}
        />
        <Label htmlFor={lockId}>
          {t('ed.designTools.lockNotPickedOr', 'Lock (not picked or moved on the page)')}
        </Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id={pushId}
          checked={item.pushDown === true}
          onCheckedChange={(on) => run((t) => setCanvasItem(t, { id, pushDown: on === true }))}
        />
        <Label htmlFor={pushId}>
          {t('ed.designTools.pushItemsBelowWhen', 'Push items below when it grows')}
        </Label>
      </div>
      {place.area !== 'underlay' && place.area !== 'overlay' && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={wrapId}
            checked={item.textWrap !== undefined}
            onCheckedChange={(on) => run((t) => setCanvasItem(t, { id, textWrap: on === true }))}
          />
          <Label htmlFor={wrapId}>
            {t('ed.designTools.wrapTextAround', 'Wrap text in other frames around it')}
          </Label>
        </div>
      )}
      {flows && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={verticalId}
            checked={item.writingMode === 'vertical-rl'}
            onCheckedChange={(on) => run((t) => setCanvasItem(t, { id, vertical: on === true }))}
          />
          <Label htmlFor={verticalId}>
            {t('ed.designTools.verticalText', 'Vertical text (columns from the right)')}
          </Label>
        </div>
      )}
      {flows && item.writingMode === undefined && (
        <div className="grid gap-1">
          <Label htmlFor={flowId}>
            {t('ed.designTools.continueTextIn', 'Text that does not fit continues in')}
          </Label>
          <NativeSelect
            id={flowId}
            value={item.flowInto ?? ''}
            onChange={(event) => {
              const into = event.target.value;
              run((t) => setCanvasItem(t, { id, flowInto: into === '' ? null : into }));
            }}
          >
            <option value="">{t('ed.designTools.noLinkedFrame', 'No other frame')}</option>
            {targets.map(({ value, number }) => (
              <option key={value} value={value}>
                {t('ed.designTools.frameNumber', 'Frame {number} (empty paragraph)', { number })}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
    </div>
  );
}
