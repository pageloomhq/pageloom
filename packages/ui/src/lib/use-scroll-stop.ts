import { type RefObject, useLayoutEffect, useState } from 'react';

/**
 * A Tab stop for a box that scrolls sideways, only while its content is wider than it, so keyboard
 * users can scroll it (WCAG 2.1.1, axe `scrollable-region-focusable`) and other boxes add no stop.
 */
export function useScrollStop(ref: RefObject<HTMLElement | null>): 0 | undefined {
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setOverflows(element.scrollWidth > element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ref]);
  return overflows ? 0 : undefined;
}
