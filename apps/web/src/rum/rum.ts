// Real-user monitoring (build item 4.1, adr/0152): web vitals and the studio's own stage marks, batched
// and sent to the api. A sample holds a metric name, a number, a rating and the route pattern; never a
// filled-in path, a user, a workspace or document content.
import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals';
import { create } from 'zustand';
import { type Device, deviceClass, type Rating, rate, type Stage } from './budgets';

export type MetricName = 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB' | Stage;

export interface Sample {
  name: MetricName;
  value: number;
  rating?: Rating;
  route: string;
}

interface RumState {
  /** The most recent samples, newest last, for the developer overlay. */
  recent: (Sample & { seq: number })[];
  overlay: boolean;
  toggleOverlay(): void;
}

export const useRum = create<RumState>()((set) => ({
  recent: [],
  overlay: false,
  toggleOverlay: () => set((state) => ({ overlay: !state.overlay })),
}));

let route = '/';
let queue: Sample[] = [];
let device: Device = 'desktop';
let seq = 0;

/** The route pattern samples are filed under, such as `/templates/$templateId`. */
export function setRumRoute(pattern: string): void {
  route = pattern;
}

function record(sample: Omit<Sample, 'route'>): void {
  const full: Sample = { ...sample, route, value: Math.round(sample.value * 1000) / 1000 };
  queue.push(full);
  seq += 1;
  useRum.setState((state) => ({ recent: [...state.recent.slice(-49), { ...full, seq }] }));
  if (queue.length >= 30) flush();
}

/** Records how long a studio stage took, with a performance mark for the browser's tools. */
export function measureStage(stage: Stage, ms: number): void {
  performance.mark(`pageloom:${stage}`, { detail: { ms } });
  record({ name: stage, value: ms, rating: rate(stage, ms) });
}

/** Sends what is queued; `keepalive` lets it finish while the page closes. Failures are dropped. */
export function flush(): void {
  if (queue.length === 0) return;
  const samples = queue.slice(0, 30);
  queue = queue.slice(30);
  void fetch('/v1/rum', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ release: __RELEASE__, device, samples }),
    keepalive: true,
  }).catch(() => {});
  if (queue.length > 0) flush();
}

/** Starts the web vitals, the flush timer and the overlay shortcut (Ctrl+Shift+D or ?debug). */
export function startRum(): void {
  device = deviceClass(window.innerWidth);
  for (const on of [onLCP, onINP, onCLS, onFCP, onTTFB]) {
    on(({ name, value, rating }) => record({ name, value, rating }));
  }
  setInterval(flush, 15_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  if (new URLSearchParams(location.search).has('debug')) useRum.getState().toggleOverlay();
  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      useRum.getState().toggleOverlay();
    }
  });
}
