import { Badge, Button } from '@pageloom/ui';
import { createLazyRoute } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type Layout, StaleLayout } from '../engine/client';
import { sampleData, sampleTemplate } from '../engine/sample';
import { getEngine } from '../engine/shared';
import { measureStage } from '../rum/rum';
import { usePreview } from '../stores/preview';

/** CSS pixels per point at 100 %. */
const CSS_PX_PER_PT = 4 / 3;

function EnginePreview() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawMs, setDrawMs] = useState<number | null>(null);
  const zoom = usePreview((state) => state.zoom);
  const page = usePreview((state) => state.page);
  const pageCount = usePreview((state) => state.pageCount);
  const { zoomIn, zoomOut, goTo, setPageCount } = usePreview.getState();
  const firstPage = useRef<number | null>(performance.now());

  useEffect(() => {
    let cancelled = false;
    getEngine()
      .layout(sampleTemplate, sampleData)
      .then((laidOut) => {
        if (cancelled) return;
        setLayout(laidOut);
        setPageCount(laidOut.pages.length);
      })
      .catch((caught: Error) => {
        if (!(caught instanceof StaleLayout)) setError(caught.message);
      });
    return () => {
      cancelled = true;
    };
  }, [setPageCount]);

  useEffect(() => {
    const info = layout?.pages[page];
    if (!layout || !info) return;
    let cancelled = false;
    const ratio = window.devicePixelRatio || 1;
    const scale = CSS_PX_PER_PT * zoom * ratio;
    getEngine()
      .draw(layout.id, page, scale)
      .then(({ bitmap, ms }) => {
        if (cancelled || !canvas.current) return bitmap.close();
        const target = canvas.current;
        target.width = bitmap.width;
        target.height = bitmap.height;
        target.style.width = `${info.width * CSS_PX_PER_PT * zoom}px`;
        target.style.height = `${info.height * CSS_PX_PER_PT * zoom}px`;
        target.getContext('bitmaprenderer')?.transferFromImageBitmap(bitmap);
        setDrawMs(ms);
        measureStage('preview.page-render', ms);
        if (firstPage.current !== null) {
          measureStage('preview.first-page', performance.now() - firstPage.current);
          firstPage.current = null;
          document.documentElement.dataset.previewReady = 'true';
        }
      })
      .catch((caught: Error) => {
        if (!(caught instanceof StaleLayout)) setError(caught.message);
      });
    return () => {
      cancelled = true;
    };
  }, [layout, page, zoom]);

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center gap-2 border-b bg-surface px-3 py-1.5"
        role="toolbar"
        aria-label="Preview"
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous page"
          onClick={() => goTo(page - 1)}
          disabled={page === 0}
        >
          <ChevronLeft />
        </Button>
        <span className="text-sm tabular-nums" aria-live="polite">
          Page {pageCount ? page + 1 : 0} of {pageCount}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next page"
          onClick={() => goTo(page + 1)}
          disabled={page >= pageCount - 1}
        >
          <ChevronRight />
        </Button>
        <span className="mx-2 h-5 w-px bg-border" />
        <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={zoomOut}>
          <ZoomOut />
        </Button>
        <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)} %</span>
        <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={zoomIn}>
          <ZoomIn />
        </Button>
        <span className="ml-auto flex gap-1">
          {layout && <Badge variant="outline">Layout {Math.round(layout.ms)} ms</Badge>}
          {drawMs !== null && <Badge variant="outline">Page {Math.round(drawMs)} ms</Badge>}
        </span>
      </div>
      <div className="flex-1 overflow-auto bg-canvas p-6">
        {error ? (
          <p role="alert" className="text-danger">
            The engine could not lay out the sample: {error}
          </p>
        ) : (
          <canvas
            ref={canvas}
            role="img"
            aria-label={`Page ${page + 1} of the sample report`}
            className="mx-auto block bg-white shadow-page"
          />
        )}
      </div>
    </div>
  );
}

export const Route = createLazyRoute('/preview')({ component: EnginePreview });
