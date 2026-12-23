// The page area: pages laid out by the engine worker, drawn visible page first (docs/design/editor.md,
// "Never blocking"), with a light DOM layer for margin guides, design-mode frames and the selection.
// React never draws the page itself: bitmaps from the worker go straight onto each page's canvas.
import type { TemplateDocument } from '@pageloom/core';
import { cn } from '@pageloom/ui';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Layout, StaleLayout } from '../engine/client';
import type { PageInfo } from '../engine/protocol';
import { getEngine } from '../engine/shared';
import { measureStage } from '../rum/rum';
import './editor.css';
import { t } from '../i18n';
import { focusText } from './a11y';
import { BlockBar, HoverFrame, setHover } from './block-bar';
import { DesignMarkers } from './check-panel';
import { componentView, enterComponent, useComponentEdit, withInstances } from './components';
import { ComponentBar } from './components-panel';
import { previewData } from './data-model';
import {
  beginMove,
  cancelDrag,
  contentArea,
  DesignOverlay,
  dragTo,
  endDrag,
  pickable,
  selectedItems,
} from './design-tools';
import { FindHighlights } from './find-bar';
import { CSS_PX_PER_PT, hitBlock, pageMargins } from './geometry';
import { ImageHandles } from './images';
import { oneAtATime } from './one-at-a-time';
import { openObjectAt } from './popups';
import { Ruler, type RulerFrame } from './rulers';
import { enterRunning, leaveRunning, runningBlocks, setRunningPages, useRunning } from './running';
import { RunningFrame, runningZone } from './running-bar';
import { SpellMarks } from './spell-bar';
import { useEditor, useLaidOut } from './store';
import { CellSelection, ColumnHandles } from './table-menu';
import { blockById } from './template-index';
import { buildIndex } from './text-index';
import { TextInput, TextOverlay } from './text-input';
import { buildTree } from './tree';
import {
  type Asked,
  askedNow,
  pageArrived,
  placeAt,
  selectUnit,
  setTextIndex,
  startWriting,
} from './typing';
import { fitWidth, useZoom } from './use-zoom';

const NO_ITEMS: ReadonlySet<string> = new Set();

/** Page gap in CSS pixels. */
const GAP = 24;

/** The pages on screen and their scale, drawn together with the next layout. */
const onScreen = { pages: [0] as number[], scale: 0 };

/** What the latest layout was asked for with. */
let askedFor: { layout: number; asked: Asked } | null = null;
let relayout: (() => void) | null = null;
/** Lays the preview out again: after other layouts took the shared worker's place (sample set checks). */
export const relayoutPreview = () => relayout?.();

/**
 * Lays out the template whenever it changes, one layout at a time: changes made meanwhile are laid out
 * together once it is done. Asking for each would queue them up in the worker, and in a long document
 * the pages would fall further behind with every key.
 */
function useLayout(): { layout: Layout | null; error: string | null } {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Straight from the store, not from an effect: an effect would wait for the next paint, a frame
  // later than the keystroke that changed the template.
  useEffect(() => {
    let gone = false;
    const request = oneAtATime(async (newer) => {
      const { template, dataSet } = useEditor.getState();
      if (!template || gone) return;
      const asked = askedNow();
      try {
        const data = previewData(template, dataSet);
        // While a component is edited, its blocks alone (adr/0163); gone after an undo, the document.
        const editing = useComponentEdit.getState().editing;
        if (editing && !template.components?.[editing])
          useComponentEdit.setState({ editing: null });
        const view =
          editing && template.components?.[editing] ? componentView(template, editing) : template;
        const next = await getEngine().layout(
          view,
          data,
          useRunning.getState().running ? 'running' : true,
          onScreen.scale > 0 ? { pages: onScreen.pages, scale: onScreen.scale } : undefined,
        );
        if (gone) return;
        askedFor = { layout: next.id, asked };
        // For the developer overlay and benchmarks; not sent as a real-user sample.
        performance.mark('pageloom:editor.layout', { detail: { ms: next.ms } });
        setLayout(next);
        useLaidOut.setState({ pages: next.pages });
        setError(null);
      } catch (caught) {
        if (!gone && !newer() && !(caught instanceof StaleLayout))
          setError((caught as Error).message);
      }
    });
    request();
    const stop = useEditor.subscribe((state, previous) => {
      if (state.template !== previous.template || state.dataSet !== previous.dataSet) request();
    });
    relayout = request;
    const stopComponent = useComponentEdit.subscribe((state, previous) => {
      if (state.editing !== previous.editing) request();
    });
    // Page numbers in headers and footers show as chips only while those are edited.
    const stopRunning = useRunning.subscribe((state, previous) => {
      if (Boolean(state.running) !== Boolean(previous.running)) request();
    });
    // Fonts load on first use without holding typing up: once they arrive, the pages are set again.
    getEngine().onFontsLoaded((failed) => {
      useEditor.getState().setFontProblem(failed);
      request();
    });
    return () => {
      gone = true;
      useLaidOut.setState({ pages: [] });
      stop();
      stopRunning();
      stopComponent();
      getEngine().onFontsLoaded(null);
    };
  }, []);
  return { layout, error };
}

/** Pages to draw: the visible ones in order, then one either side (editor.md: visible ±1 keep bitmaps). */
export function drawOrder(visible: readonly number[], count: number): number[] {
  const sorted = [...new Set(visible)].filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
  const order = [...sorted];
  for (const index of sorted) {
    for (const near of [index - 1, index + 1]) {
      if (near >= 0 && near < count && !order.includes(near)) order.push(near);
    }
  }
  return order;
}

function Overlay({
  page,
  index,
  margins,
  scale,
  canvasItems,
}: {
  page: PageInfo;
  index: number;
  margins: { top: number; right: number; bottom: number; left: number };
  scale: number;
  canvasItems: ReadonlySet<string>;
}) {
  const mode = useEditor((state) => state.mode);
  const selection = useEditor((state) => state.selection);
  const also = useEditor((state) => state.also);
  const writing = useEditor((state) => state.text?.focus.block);
  // A picture in the flow shows its own frame with handles instead.
  const selected = withInstances(page.boxes).filter(
    (box) =>
      (box.id === selection || also.includes(box.id)) && (!box.picture || canvasItems.has(box.id)),
  );
  const frames = mode === 'design' ? page.boxes.filter((box) => canvasItems.has(box.id)) : [];
  const px = (points: number) => points * scale;
  return (
    <div className="pointer-events-none absolute inset-0" data-page-overlay={index}>
      <div
        className="absolute border border-dashed border-primary/30"
        data-testid="margin-guide"
        style={{
          left: px(margins.left),
          top: px(margins.top),
          right: px(margins.right),
          bottom: px(margins.bottom),
        }}
      />
      {frames.map((box) => (
        <div
          key={`f-${box.id}-${box.x}-${box.y}`}
          className="absolute outline outline-1 outline-dashed outline-fg-muted/50"
          data-frame={box.id}
          style={{ left: px(box.x), top: px(box.y), width: px(box.width), height: px(box.height) }}
        />
      ))}
      <DesignMarkers page={index} scale={scale} />
      {selected.map((box) => (
        <div
          key={`s-${box.x}-${box.y}`}
          // Around the text being typed in, a faint frame off to the side: one on the text's own edge
          // would hide a caret at the start of a line.
          className={
            box.id === writing
              ? 'absolute rounded-[2px] outline outline-1 outline-primary/30 outline-offset-4'
              : 'absolute rounded-[2px] outline outline-2 outline-offset-2 outline-primary'
          }
          data-selected={box.id}
          style={{ left: px(box.x), top: px(box.y), width: px(box.width), height: px(box.height) }}
        />
      ))}
    </div>
  );
}

/** The page area. It alone follows every layout, so the panels around it are left as they are. */
export function Pages() {
  const { layout, error } = useLayout();
  const template = useEditor((state) => state.template);
  const zoom = useEditor((state) => state.zoom);
  const mode = useEditor((state) => state.mode);
  const unit = useEditor((state) => state.unit);
  const select = useEditor((state) => state.select);
  const hasCaret = useEditor((state) => state.text !== null);
  const scroller = useRef<HTMLElement>(null);
  const canvases = useRef(new Map<number, HTMLCanvasElement>());
  const drawn = useRef(new Map<number, string>());
  const [visible, setVisible] = useState<number[]>([0]);
  const [rulers, setRulers] = useState<{ x: RulerFrame; y: RulerFrame } | null>(null);
  const opened = useRef<number | null>(performance.now());
  const scale = CSS_PX_PER_PT * zoom;
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);
  const running = useRunning((state) => state.running);
  const showRulers = useEditor((state) => state.rulers ?? state.mode === 'design');
  useZoom(scroller, scale);
  setRunningPages(layout?.pages ?? []);
  const inRunning = useMemo(() => (template ? runningBlocks(template) : new Map()), [template]);
  // The body and the headers and footers are edited apart: the other's text takes no caret.
  const textIndex = useMemo(
    () =>
      buildIndex(layout, (block, page) => {
        const area = inRunning.get(block);
        if (!running) return area === undefined;
        return area === running.area && page === running.page;
      }),
    [layout, inRunning, running],
  );
  setTextIndex(textIndex);
  const area = useRef<HTMLTextAreaElement>(null);
  const dragging = useRef(false);
  const designDrag = useRef(false);
  /** An item pressed inside a multi-selection: chosen alone if the press was only a click. */
  const pressed = useRef<string | null>(null);
  // Pointer events carry no click count, so it is kept here: 2 selects a word, 3 the paragraph.
  const clicks = useRef({ count: 0, at: 0, x: 0, y: 0 });

  // Which pages are on screen.
  const pageCount = layout && template ? layout.pages.length : 0;
  useEffect(() => {
    const root = scroller.current;
    if (!root || pageCount === 0) return;
    const shown = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.page);
          if (entry.isIntersecting) shown.add(index);
          else shown.delete(index);
        }
        const next = [...shown].sort((a, b) => a - b);
        setVisible((now) => (now.join(',') === next.join(',') ? now : next));
      },
      { root },
    );
    for (const element of root.querySelectorAll('[data-page]')) observer.observe(element);
    return () => observer.disconnect();
  }, [pageCount]);

  /** A page is on its canvas. */
  const shown = useCallback((layoutId: number) => {
    if (askedFor?.layout === layoutId) pageArrived(askedFor.asked);
    if (opened.current === null) return;
    measureStage('preview.first-page', performance.now() - opened.current);
    opened.current = null;
    document.documentElement.dataset.editorReady = 'true';
  }, []);
  // The next editor opened is not ready because this one was.
  useEffect(() => () => void delete document.documentElement.dataset.editorReady, []);

  // A page drawn together with a new layout goes on screen at once, before React renders that layout.
  useEffect(() => {
    const engine = getEngine();
    engine.onEarlyPage((layoutId, index, { bitmap, ms }) => {
      const target = canvases.current.get(index);
      const ratio = window.devicePixelRatio || 1;
      if (!target || Math.abs(onScreen.scale - scale * ratio) > 1e-6) return false;
      target.width = bitmap.width;
      target.height = bitmap.height;
      target.getContext('bitmaprenderer')?.transferFromImageBitmap(bitmap);
      drawn.current.set(index, `${layoutId}@${scale * ratio}`);
      measureStage('preview.page-render', ms);
      shown(layoutId);
      return true;
    });
    return () => engine.onEarlyPage(null);
  }, [scale, shown]);

  // The pages on screen are drawn together with the next layout, without another round trip.
  const drawScale = scale * (window.devicePixelRatio || 1);
  useLayoutEffect(() => {
    onScreen.pages = visible;
    onScreen.scale = drawScale;
  }, [visible, drawScale]);

  // Carets, frames and marks are only put on the pages drawn: the ones on screen and beside them.
  const near = useMemo(() => new Set(drawOrder(visible, pageCount)), [visible, pageCount]);

  // Draw visible pages first, then their neighbours; let go of the bitmaps of pages further away.
  const visibleKey = visible.join(',');
  useEffect(() => {
    if (!layout) return;
    let cancelled = false;
    const ratio = window.devicePixelRatio || 1;
    const key = `${layout.id}@${scale * ratio}`;
    const order = drawOrder(
      visibleKey ? visibleKey.split(',').map(Number) : [0],
      layout.pages.length,
    );
    void (async () => {
      for (const index of order) {
        if (cancelled) return;
        if (drawn.current.get(index) === key) continue;
        let result: { bitmap: ImageBitmap; ms: number };
        try {
          result = await getEngine().draw(layout.id, index, scale * ratio);
        } catch (caught) {
          if (caught instanceof StaleLayout) return;
          throw caught;
        }
        const target = canvases.current.get(index);
        if (cancelled || !target) {
          result.bitmap.close();
          return;
        }
        target.width = result.bitmap.width;
        target.height = result.bitmap.height;
        target.getContext('bitmaprenderer')?.transferFromImageBitmap(result.bitmap);
        drawn.current.set(index, key);
        measureStage('preview.page-render', result.ms);
        shown(layout.id);
      }
      for (const index of [...drawn.current.keys()]) {
        if (order.includes(index)) continue;
        const target = canvases.current.get(index);
        if (target) {
          target.width = 0;
          target.height = 0;
        }
        drawn.current.delete(index);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [layout, scale, visibleKey, shown]);

  // Rulers follow the page under the middle of the view.
  const measure = useCallback(() => {
    const root = scroller.current;
    if (!root || !layout || !template || !showRulers) return;
    const view = root.getBoundingClientRect();
    const middle = view.top + view.height / 2;
    let chosen: HTMLElement | null = null;
    for (const element of root.querySelectorAll<HTMLElement>('[data-page]')) {
      const rect = element.getBoundingClientRect();
      chosen = element;
      if (rect.bottom >= middle) break;
    }
    if (!chosen) return setRulers((current) => (current === null ? current : null));
    const index = Number(chosen.dataset.page);
    const page = layout.pages[index];
    if (!page) return setRulers((current) => (current === null ? current : null));
    const rect = chosen.getBoundingClientRect();
    const margins = pageMargins(template, layout.pages, index);
    const next = {
      x: { offset: rect.left - view.left, length: page.width, margins },
      y: { offset: rect.top - view.top, length: page.height, margins },
    };
    // Only a real change renders again: this runs after every render.
    setRulers((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, [layout, template, showRulers]);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    later();
    root.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, [measure]);
  // After every render: zoom and new layouts move the pages.
  useLayoutEffect(() => {
    measure();
  });

  // A block picked in the outline or added by a panel is brought into view.
  const selection = useEditor((state) => state.selection);
  const broughtIn = useRef<string | null>(null);
  useEffect(() => {
    const root = scroller.current;
    if (!selection) broughtIn.current = null;
    // Once for each selection: later changes elsewhere must not pull the view back.
    if (!selection || broughtIn.current === selection || !layout || !root) return;
    const index = layout.pages.findIndex((page) => page.boxes.some((box) => box.id === selection));
    const box = layout.pages[index]?.boxes.find((found) => found.id === selection);
    const element = root.querySelector<HTMLElement>(`[data-page="${index}"]`);
    if (!box || !element) return;
    broughtIn.current = selection;
    const view = root.getBoundingClientRect();
    const top = element.getBoundingClientRect().top + box.y * scale;
    const height = box.height * scale;
    if (top + height > view.top && top < view.bottom) return;
    root.scrollBy({
      top: top - view.top - Math.max(GAP * 2, (view.height - height) / 2),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [selection, layout, scale]);

  // A page wider than the room for it opens fitted to that room, not cut off.
  const fitted = useRef(false);
  useEffect(() => {
    const root = scroller.current;
    const page = layout?.pages[0];
    if (fitted.current || !root || !page) return;
    fitted.current = true;
    if (page.width * CSS_PX_PER_PT > root.clientWidth && useEditor.getState().zoom === 1)
      fitWidth(true);
  }, [layout]);

  /** The keyboard goes to the text, whatever button or panel had it. */
  const takeKeys = () => {
    const input = area.current;
    if (!input) return;
    // Hidden until React draws the caret just placed, and a hidden field takes no focus.
    input.style.display = '';
    input.focus({ preventScroll: true });
  };

  const pointIn = (clientX: number, clientY: number) => {
    const element = document
      .elementsFromPoint(clientX, clientY)
      .find((found) => (found as HTMLElement).dataset?.page !== undefined) as
      | HTMLElement
      | undefined;
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      page: Number(element.dataset.page),
      x: (clientX - rect.left) / scale,
      y: (clientY - rect.top) / scale,
    };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    if (!layout || !tree || event.button !== 0) return;
    const page = layout.pages[index];
    if (!page) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / scale;
    const y = (event.clientY - rect.top) / scale;
    const last = clicks.current;
    const again =
      event.timeStamp - last.at < 500 &&
      Math.abs(event.clientX - last.x) < 4 &&
      Math.abs(event.clientY - last.y) < 4;
    const count = again ? last.count + 1 : 1;
    clicks.current = { count, at: event.timeStamp, x: event.clientX, y: event.clientY };
    // Headers and footers are not on the page while a component is edited.
    const zone =
      template && !useComponentEdit.getState().editing
        ? runningZone(template, layout.pages, index, x, y)
        : null;
    if (running) {
      if (count === 2 && (!zone || zone !== running.area || index !== running.page)) {
        // A double click elsewhere: back to the body, or to the header or footer clicked.
        event.preventDefault();
        if (zone) enterRunning(layout.pages, index, zone);
        else leaveRunning();
        return;
      }
      if (placeAt(index, x, y, event.shiftKey && count === 1)) {
        event.preventDefault();
        takeKeys();
        if (count === 2) selectUnit('word');
        else if (count >= 3) selectUnit('block');
        else {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      } else event.preventDefault();
      return;
    }
    if (count === 2 && zone) {
      event.preventDefault();
      enterRunning(layout.pages, index, zone);
      focusText();
      return;
    }
    // Document mode edits text where it is clicked; design mode on a double click.
    const editing = mode === 'document' || count >= 2;
    if (editing && placeAt(index, x, y, event.shiftKey && count === 1)) {
      event.preventDefault();
      takeKeys();
      if (count === 2) {
        if (!openObjectAt(x)) selectUnit('word');
      } else if (count >= 3) selectUnit('block');
      else {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    const items = pickable(tree);
    const hit = hitBlock(
      withInstances(page.boxes),
      x,
      y,
      tree.places,
      mode === 'design' ? items : undefined,
    );
    // Beside or below the text, a click goes to the text nearest to it; on a blank page, writing starts.
    if (
      mode === 'document' &&
      !hit &&
      (placeAt(index, x, y, event.shiftKey && count === 1, true) || startWriting(page.section))
    ) {
      event.preventDefault();
      takeKeys();
      dragging.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    useEditor.getState().setText(null);
    if (mode === 'design' && hit && tree.locked.has(hit)) {
      // A locked item is chosen from the outline, never on the page.
      select(null);
      return;
    }
    // A double click on a component's instance edits the component (adr/0163).
    const hitBlockValue = hit ? blockById(template as TemplateDocument, hit) : undefined;
    if (count === 2 && hitBlockValue?.t === 'component') {
      event.preventDefault();
      enterComponent((hitBlockValue as { ref: string }).ref);
      return;
    }
    // A double click on a formula block opens its editor (4.9).
    if (count === 2 && hit && blockById(template as TemplateDocument, hit)?.t === 'formula') {
      event.preventDefault();
      select(hit);
      useEditor.getState().editFormula(hit);
      return;
    }
    if (mode === 'design' && hit && items.has(hit)) {
      const chosen = selectedItems(tree);
      if (event.shiftKey) {
        // Shift+click adds an item to the selection or takes it out.
        const next = chosen.includes(hit) ? chosen.filter((id) => id !== hit) : [...chosen, hit];
        if (next.length) useEditor.getState().selectMany(next);
        else select(null);
        return;
      }
      if (!chosen.includes(hit)) select(hit);
      pressed.current = chosen.includes(hit) && chosen.length > 1 ? hit : null;
      const margins = pageMargins(template as TemplateDocument, layout.pages, index);
      const ids = selectedItems(tree);
      if (beginMove({ page, index, content: contentArea(page, margins), scale }, ids, x, y)) {
        designDrag.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    select(hit);
  };

  /** Outlines what a click would choose; over text the pointer says so instead. */
  const hoverAt = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    const page = layout?.pages[index];
    if (!page || !tree || running) return setHover(null);
    const rect = event.currentTarget.getBoundingClientRect();
    const hit = hitBlock(
      withInstances(page.boxes),
      (event.clientX - rect.left) / scale,
      (event.clientY - rect.top) / scale,
      tree.places,
      mode === 'design' ? pickable(tree) : undefined,
    );
    const object = hit && !tree.locked.has(hit) && !textIndex.byBlock.has(hit) ? hit : null;
    setHover(object, index);
    if (mode === 'document') event.currentTarget.style.cursor = object ? 'default' : 'text';
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    if (designDrag.current) {
      const rect = event.currentTarget.getBoundingClientRect();
      dragTo(
        (event.clientX - rect.left) / scale,
        (event.clientY - rect.top) / scale,
        event.altKey,
        event.shiftKey,
      );
      return;
    }
    if (!dragging.current) {
      if (event.buttons === 0) hoverAt(event, index);
      return;
    }
    const point = pointIn(event.clientX, event.clientY);
    if (point) placeAt(point.page, point.x, point.y, true, true);
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    if (designDrag.current) {
      designDrag.current = false;
      if (event.type === 'pointercancel') cancelDrag();
      else if (!endDrag() && pressed.current) select(pressed.current);
      pressed.current = null;
    }
  };

  return (
    <div
      className={cn(
        'grid min-h-0 flex-1 bg-canvas',
        showRulers && 'grid-cols-[20px_1fr] grid-rows-[20px_1fr]',
      )}
    >
      {showRulers && (
        <>
          <div className="border-r border-b" />
          <div className="overflow-hidden border-b">
            <Ruler frame={rulers?.x ?? null} unit={unit} scale={scale} />
          </div>
          <div className="overflow-hidden border-r">
            <Ruler vertical frame={rulers?.y ?? null} unit={unit} scale={scale} />
          </div>
        </>
      )}
      <section
        ref={scroller}
        // The chosen block has a frame of its own, so the area around it needs none.
        className={cn(
          'relative min-h-0 overflow-auto outline-ring -outline-offset-2',
          selection && 'outline-none',
        )}
        data-testid="page-area"
        // With no caret the text input takes no Tab stop: the pages themselves take it, so they can
        // be scrolled by keyboard (axe scrollable-region-focusable).
        tabIndex={hasCaret ? -1 : 0}
        aria-label={t('ed.pages.pages', 'Pages')}
        onKeyDown={(event) => {
          // Space scrolls a page area; with a block chosen the jump only looks like a fault.
          if (event.key === ' ' && selection && event.target === event.currentTarget)
            event.preventDefault();
        }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) {
            useEditor.getState().setText(null);
            select(null);
          }
        }}
      >
        {error && (
          <p role="alert" className="m-4 rounded-md border border-danger p-3 text-danger">
            {t(
              'ed.pages.theEngineCouldNot',
              'The engine could not lay out this template: {error}',
              { error },
            )}
          </p>
        )}
        {!layout && !error && (
          <p className="p-6 text-fg-muted">
            {t('ed.pages.layingOutThePages', 'Laying out the pages…')}
          </p>
        )}
        <ComponentBar />
        <TextInput scroller={scroller} scale={scale} area={area} />
        {layout && <BlockBar pages={layout.pages} scale={scale} scroller={scroller} />}
        {layout && template && (
          <div className="flex w-max min-w-full flex-col items-center p-6" style={{ gap: GAP }}>
            {layout.pages.map((page, index) => (
              <div
                // Pages keep their place in the list; a page is the same element across layouts.
                // biome-ignore lint/suspicious/noArrayIndexKey: pages are positions, not items
                key={index}
                data-page={index}
                role="img"
                aria-label={t('ed.pages.pageOf', 'Page {n} of {count}', {
                  n: index + 1,
                  count: layout.pages.length,
                })}
                className="relative shrink-0 bg-white shadow-page"
                onPointerDown={(event) => onPointerDown(event, index)}
                onPointerMove={(event) => onPointerMove(event, index)}
                onPointerLeave={() => setHover(null)}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{
                  width: page.width * scale,
                  height: page.height * scale,
                  cursor: mode === 'document' ? 'text' : 'default',
                }}
              >
                <canvas
                  ref={(element) => {
                    if (element) canvases.current.set(index, element);
                    else canvases.current.delete(index);
                  }}
                  className="absolute inset-0 size-full"
                />
                {near.has(index) && (
                  <>
                    <Overlay
                      page={page}
                      index={index}
                      margins={pageMargins(template, layout.pages, index)}
                      scale={scale}
                      canvasItems={tree?.canvasItems ?? NO_ITEMS}
                    />
                    {running && (
                      <RunningFrame page={page} index={index} running={running} scale={scale} />
                    )}
                    <div className="pointer-events-none absolute inset-0">
                      <HoverFrame page={page} index={index} scale={scale} />
                      <FindHighlights page={index} scale={scale} index={textIndex} />
                      <SpellMarks page={index} scale={scale} index={textIndex} />
                      <TextOverlay page={index} scale={scale} index={textIndex} />
                      <CellSelection page={page} scale={scale} />
                      {mode === 'document' && <ColumnHandles page={page} scale={scale} />}
                      <DesignOverlay
                        frame={{
                          page,
                          index,
                          content: contentArea(page, pageMargins(template, layout.pages, index)),
                          scale,
                        }}
                      />
                      <ImageHandles
                        page={page}
                        scale={scale}
                        canvasItems={tree?.canvasItems ?? NO_ITEMS}
                      />
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
