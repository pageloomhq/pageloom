// Zooming the pages: a pinch on the trackpad or Ctrl+scroll zooms at the pointer, and any other zoom
// keeps the middle of the view where it is, so the page never slides away under the person.
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { CSS_PX_PER_PT } from './geometry';
import { useEditor, useLaidOut } from './store';

/** How much one pixel of wheel travel zooms. A pinch sends small steps, a mouse wheel about 100. */
const SPEED = 0.01;
const MOST = 15;

/** The zoom after a turn of the wheel. */
export const wheelZoom = (zoom: number, delta: number) => zoom * Math.exp(-delta * SPEED);

/** The travel one wheel event counts for: a notch of a mouse wheel is a step, not a leap. */
export const wheelTravel = (delta: number, lines: boolean) =>
  Math.max(-MOST, Math.min(MOST, lines ? delta * 16 : delta));

/** The zoom at which a page of `width` points fits `room` CSS pixels, in whole percents. */
export const fitZoom = (width: number, room: number) =>
  Math.floor((room / (width * CSS_PX_PER_PT)) * 100) / 100;

/** Room kept beside the page, in CSS pixels. */
const BESIDE = 48;

/** Sets the zoom so the first page's width fills the page area; `shrinkOnly` never goes over 100 %. */
export function fitWidth(shrinkOnly = false) {
  const root = document.querySelector<HTMLElement>('[data-testid="page-area"]');
  const page = useLaidOut.getState().pages[0];
  if (!root || !page) return;
  const zoom = fitZoom(page.width, root.clientWidth - BESIDE);
  useEditor.getState().setZoom(shrinkOnly ? Math.min(1, zoom) : zoom);
}

type Anchor = { page: number; fx: number; fy: number; x: number; y: number };

export function useZoom(scroller: RefObject<HTMLElement | null>, scale: number) {
  const anchor = useRef<Anchor | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let turned = 0;
    let frame = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      // Otherwise the browser zooms the whole studio.
      event.preventDefault();
      pointer.current = { x: event.clientX, y: event.clientY };
      turned += wheelTravel(event.deltaY, event.deltaMode === 1);
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const { zoom, setZoom } = useEditor.getState();
        setZoom(wheelZoom(zoom, turned));
        turned = 0;
        pointer.current = null;
      });
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    // Called before React renders the new zoom: the place on the page to keep still.
    const stop = useEditor.subscribe((state, before) => {
      if (state.zoom === before.zoom) return;
      const view = root.getBoundingClientRect();
      const at = pointer.current ?? {
        x: view.left + view.width / 2,
        y: view.top + view.height / 2,
      };
      for (const element of root.querySelectorAll<HTMLElement>('[data-page]')) {
        const rect = element.getBoundingClientRect();
        anchor.current = {
          page: Number(element.dataset.page),
          fx: (at.x - rect.left) / rect.width,
          fy: (at.y - rect.top) / rect.height,
          ...at,
        };
        if (rect.bottom >= at.y) break;
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('wheel', onWheel);
      stop();
    };
  }, [scroller]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the new scale is on the pages
  useLayoutEffect(() => {
    const root = scroller.current;
    const kept = anchor.current;
    anchor.current = null;
    if (!root || !kept) return;
    const rect = root
      .querySelector<HTMLElement>(`[data-page="${kept.page}"]`)
      ?.getBoundingClientRect();
    if (!rect) return;
    root.scrollLeft += rect.left + kept.fx * rect.width - kept.x;
    root.scrollTop += rect.top + kept.fy * rect.height - kept.y;
  }, [scale, scroller]);
}
