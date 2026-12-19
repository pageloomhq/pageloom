// The page area: pages laid out by the engine worker, drawn visible page first (docs/design/editor.md,
// "Never blocking"), with a light DOM layer for margin guides, design-mode frames and the selection.
// React never draws the page itself: bitmaps from the worker go straight onto each page's canvas.
import type { JsonValue, TemplateDocument } from '@pageloom/core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Layout, StaleLayout } from '../engine/client';
import type { PageInfo } from '../engine/protocol';
import { getEngine } from '../engine/shared';
import { measureStage } from '../rum/rum';
import { CSS_PX_PER_PT, hitBlock, pageMargins } from './geometry';
import { Ruler, type RulerFrame } from './rulers';
import { useEditor } from './store';
import { buildTree } from './tree';

/** Page gap in CSS pixels. */
const GAP = 24;

/** Lays out the template whenever it changes; the newest layout wins (older ones come back stale). */
export function useLayout(): { layout: Layout | null; error: string | null } {
  const template = useEditor((state) => state.template);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!template) return;
    let cancelled = false;
    const data = (template.sampleData ?? {}) as JsonValue;
    getEngine()
      .layout(template, data)
      .then((next) => {
        if (cancelled) return;
        setLayout(next);
        setError(null);
      })
      .catch((caught: Error) => {
        if (!cancelled && !(caught instanceof StaleLayout)) setError(caught.message);
      });
    return () => {
      cancelled = true;
    };
  }, [template]);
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
  template,
}: {
  page: PageInfo;
  index: number;
  margins: { top: number; right: number; bottom: number; left: number };
  scale: number;
  template: TemplateDocument;
}) {
  const mode = useEditor((state) => state.mode);
  const selection = useEditor((state) => state.selection);
  const tree = useMemo(() => buildTree(template), [template]);
  const selected = page.boxes.filter((box) => box.id === selection);
  const frames = mode === 'design' ? page.boxes.filter((box) => tree.canvasItems.has(box.id)) : [];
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
      {selected.map((box) => (
        <div
          key={`s-${box.x}-${box.y}`}
          className="absolute outline outline-2 outline-primary"
          data-selected={box.id}
          style={{ left: px(box.x), top: px(box.y), width: px(box.width), height: px(box.height) }}
        />
      ))}
    </div>
  );
}

export function Pages({ layout, error }: { layout: Layout | null; error: string | null }) {
  const template = useEditor((state) => state.template);
  const zoom = useEditor((state) => state.zoom);
  const mode = useEditor((state) => state.mode);
  const unit = useEditor((state) => state.unit);
  const select = useEditor((state) => state.select);
  const scroller = useRef<HTMLDivElement>(null);
  const canvases = useRef(new Map<number, HTMLCanvasElement>());
  const drawn = useRef(new Map<number, string>());
  const [visible, setVisible] = useState<number[]>([0]);
  const [rulers, setRulers] = useState<{ x: RulerFrame; y: RulerFrame } | null>(null);
  const opened = useRef<number | null>(performance.now());
  const scale = CSS_PX_PER_PT * zoom;
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);

  // Which pages are on screen.
  useEffect(() => {
    const root = scroller.current;
    if (!root || !layout) return;
    const shown = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.page);
          if (entry.isIntersecting) shown.add(index);
          else shown.delete(index);
        }
        setVisible([...shown].sort((a, b) => a - b));
      },
      { root },
    );
    for (const element of root.querySelectorAll('[data-page]')) observer.observe(element);
    return () => observer.disconnect();
  }, [layout]);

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
        if (opened.current !== null) {
          measureStage('preview.first-page', performance.now() - opened.current);
          opened.current = null;
          document.documentElement.dataset.editorReady = 'true';
        }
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
  }, [layout, scale, visibleKey]);

  // Rulers follow the page under the middle of the view.
  const measure = useCallback(() => {
    const root = scroller.current;
    if (!root || !layout || !template) return;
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
  }, [layout, template]);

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
  useEffect(() => {
    const root = scroller.current;
    if (!selection || !layout || !root) return;
    const index = layout.pages.findIndex((page) => page.boxes.some((box) => box.id === selection));
    const element = root.querySelector<HTMLElement>(`[data-page="${index}"]`);
    if (!element) return;
    const view = root.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    if (rect.bottom < view.top || rect.top > view.bottom)
      element.scrollIntoView({ block: 'nearest' });
  }, [selection, layout]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    if (!layout || !tree) return;
    const page = layout.pages[index];
    if (!page) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / scale;
    const y = (event.clientY - rect.top) / scale;
    select(
      hitBlock(page.boxes, x, y, tree.places, mode === 'design' ? tree.canvasItems : undefined),
    );
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[20px_1fr] grid-rows-[20px_1fr] bg-canvas">
      <div className="border-r border-b bg-surface-muted" />
      <div className="overflow-hidden border-b">
        <Ruler frame={rulers?.x ?? null} unit={unit} scale={scale} />
      </div>
      <div className="overflow-hidden border-r">
        <Ruler vertical frame={rulers?.y ?? null} unit={unit} scale={scale} />
      </div>
      <div
        ref={scroller}
        className="relative min-h-0 overflow-auto"
        data-testid="page-area"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) select(null);
        }}
      >
        {error && (
          <p role="alert" className="m-4 rounded-md border border-danger p-3 text-danger">
            The engine could not lay out this template: {error}
          </p>
        )}
        {!layout && !error && <p className="p-6 text-fg-muted">Laying out the pages…</p>}
        {layout && template && (
          <div className="flex w-max min-w-full flex-col items-center p-6" style={{ gap: GAP }}>
            {layout.pages.map((page, index) => (
              <div
                // Pages keep their place in the list; a page is the same element across layouts.
                // biome-ignore lint/suspicious/noArrayIndexKey: pages are positions, not items
                key={index}
                data-page={index}
                role="img"
                aria-label={`Page ${index + 1} of ${layout.pages.length}`}
                className="relative shrink-0 bg-white shadow-page"
                style={{ width: page.width * scale, height: page.height * scale }}
                onPointerDown={(event) => onPointerDown(event, index)}
              >
                <canvas
                  ref={(element) => {
                    if (element) canvases.current.set(index, element);
                    else canvases.current.delete(index);
                  }}
                  className="absolute inset-0 size-full"
                />
                <Overlay
                  page={page}
                  index={index}
                  margins={pageMargins(template, layout.pages, index)}
                  scale={scale}
                  template={template}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
