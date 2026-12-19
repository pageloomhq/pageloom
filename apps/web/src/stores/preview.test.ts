import { beforeEach, describe, expect, test } from 'bun:test';
import { usePreview } from './preview';

describe('preview store', () => {
  beforeEach(() => usePreview.setState({ zoom: 1, page: 0, pageCount: 0 }));

  test('zooms in steps and stops at the ends', () => {
    const { zoomIn, zoomOut } = usePreview.getState();
    zoomIn();
    expect(usePreview.getState().zoom).toBe(1.25);
    for (let i = 0; i < 10; i += 1) zoomIn();
    expect(usePreview.getState().zoom).toBe(2);
    for (let i = 0; i < 10; i += 1) zoomOut();
    expect(usePreview.getState().zoom).toBe(0.5);
  });

  test('keeps the page within the document', () => {
    const { setPageCount, goTo } = usePreview.getState();
    setPageCount(10);
    goTo(12);
    expect(usePreview.getState().page).toBe(9);
    setPageCount(3);
    expect(usePreview.getState().page).toBe(2);
    goTo(-1);
    expect(usePreview.getState().page).toBe(0);
  });
});
