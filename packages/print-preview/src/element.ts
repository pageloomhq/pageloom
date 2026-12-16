/// <reference lib="dom" />
// The `<pageloom-preview>` element (adr/0112): every page of a `PrintLayout` on a canvas, as the PDF shows
// it. The layout comes from `printer.layout()`, best run in a Web Worker; it is plain data and clones there
// and back. Browser only: the module defines nothing until `definePreviewElement` is called.
import { forPreview } from '@pageloom/pdf';
import type { PrintLayout } from '@pageloom/print';
import { drawLayoutPage, pageSize } from './draw';

/** CSS pixels per point: 96 / 72. */
export const CSS_PIXELS_PER_POINT = 4 / 3;

const decoded = new WeakMap<PrintLayout, Promise<Map<string, ImageBitmap>>>();

/** The layout's images as bitmaps, turned and coloured as in the PDF; decoded once per layout. */
export function decodeLayoutImages(layout: PrintLayout): Promise<Map<string, ImageBitmap>> {
  let found = decoded.get(layout);
  if (!found) {
    found = Promise.all(
      layout.images.map(async ({ id, data }): Promise<[string, ImageBitmap]> => {
        const blob = new Blob([forPreview(data).slice()]);
        return [id, await createImageBitmap(blob, { colorSpaceConversion: 'none' })];
      }),
    ).then((entries) => new Map(entries));
    decoded.set(layout, found);
  }
  return found;
}

/** Sizes `canvas` for page `index` at `scale` pixels per point and draws it. */
export async function renderLayoutPage(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  layout: PrintLayout,
  index: number,
  scale: number,
): Promise<void> {
  const { width, height } = pageSize(layout, index);
  const images = await decodeLayoutImages(layout);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!context) throw new Error('No 2D canvas context.');
  drawLayoutPage(context as CanvasRenderingContext2D, layout, index, {
    scale,
    createPath: (data) => new Path2D(data),
    images,
  });
}

const STYLE = `
:host { display: block; background: #e8eaee; padding: 16px; overflow: auto; }
.page { display: block; margin: 0 auto 16px; background: white; box-shadow: 0 1px 4px rgb(0 0 0 / 0.25); }
.page:last-child { margin-bottom: 0; }
`;

/**
 * Defines `<pageloom-preview>` (or `name`). Set its `layout` property to show a print; the `zoom`
 * attribute scales it (1 is the page's real size on screen). The `rendered` event fires after each draw.
 */
export function definePreviewElement(name = 'pageloom-preview'): CustomElementConstructor {
  const existing = customElements.get(name);
  if (existing) return existing;

  class PageloomPreview extends HTMLElement {
    static observedAttributes = ['zoom'];
    #layout: PrintLayout | undefined;
    #drawing = 0;
    readonly #root = this.attachShadow({ mode: 'open' });

    get layout(): PrintLayout | undefined {
      return this.#layout;
    }

    set layout(layout: PrintLayout | undefined) {
      this.#layout = layout;
      void this.#draw();
    }

    get zoom(): number {
      const zoom = Number(this.getAttribute('zoom') ?? '1');
      return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    }

    attributeChangedCallback() {
      void this.#draw();
    }

    connectedCallback() {
      void this.#draw();
    }

    async #draw() {
      const layout = this.#layout;
      const drawing = ++this.#drawing;
      const style = document.createElement('style');
      style.textContent = STYLE;
      if (!layout || !this.isConnected) {
        this.#root.replaceChildren(style);
        return;
      }
      const cssScale = CSS_PIXELS_PER_POINT * this.zoom;
      const scale = cssScale * (globalThis.devicePixelRatio || 1);
      const canvases: HTMLCanvasElement[] = [];
      for (const [index] of layout.pages.entries()) {
        const canvas = document.createElement('canvas');
        canvas.className = 'page';
        canvas.setAttribute('part', 'page');
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Page ${index + 1} of ${layout.pages.length}`);
        const { width, height } = pageSize(layout, index);
        canvas.style.width = `${width * cssScale}px`;
        canvas.style.height = `${height * cssScale}px`;
        await renderLayoutPage(canvas, layout, index, scale);
        // A newer layout or zoom started meanwhile: it draws instead.
        if (drawing !== this.#drawing) return;
        canvases.push(canvas);
      }
      this.#root.replaceChildren(style, ...canvases);
      this.dispatchEvent(new CustomEvent('rendered', { detail: { pages: canvases.length } }));
    }
  }

  customElements.define(name, PageloomPreview);
  return PageloomPreview;
}
