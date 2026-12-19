// One engine worker for the whole studio, started while the browser is idle after the first screen, so
// HarfBuzz and the fonts are ready before an editor asks for its first page (docs/design/editor.md,
// "Loading").
import { createEngineClient, type EngineClient } from './client';

let engine: EngineClient | undefined;

export function getEngine(): EngineClient {
  if (!engine) {
    engine = createEngineClient();
    // For the browser benchmark, which opens an editor once the engine is warm.
    void engine.ready.then(() => {
      document.documentElement.dataset.engineReady = 'true';
    });
  }
  return engine;
}

/** Starts the worker when the main thread has nothing else to do. */
export function warmEngine(): void {
  const start = () => void getEngine();
  if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 2000 });
  else setTimeout(start, 200);
}
