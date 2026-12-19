// The preview's view state (zoom and page) in a Zustand store with Immer, the pattern every editor store
// follows: components subscribe to the slice they draw, so a zoom change never re-renders the page list.
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

export const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

interface PreviewState {
  zoom: number;
  page: number;
  pageCount: number;
  zoomIn(): void;
  zoomOut(): void;
  setPageCount(count: number): void;
  goTo(page: number): void;
}

export const usePreview = create<PreviewState>()(
  immer((set) => ({
    zoom: 1,
    page: 0,
    pageCount: 0,
    zoomIn: () =>
      set((state) => {
        state.zoom = ZOOMS.find((zoom) => zoom > state.zoom) ?? state.zoom;
      }),
    zoomOut: () =>
      set((state) => {
        state.zoom = ZOOMS.findLast((zoom) => zoom < state.zoom) ?? state.zoom;
      }),
    setPageCount: (count) =>
      set((state) => {
        state.pageCount = count;
        state.page = Math.min(state.page, Math.max(0, count - 1));
      }),
    goTo: (page) =>
      set((state) => {
        state.page = Math.max(0, Math.min(page, state.pageCount - 1));
      }),
  })),
);
