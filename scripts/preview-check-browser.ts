/// <reference lib="dom" />
// Runs in Chromium: shows a print layout with `<pageloom-preview>` and returns each page as PNG.
import { decodeDisplayList } from '../packages/display-list/src/index';
import type { PrintLayout } from '../packages/print/src/index';
import { definePreviewElement } from '../packages/print-preview/src/index';

const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

interface Sent {
  pages: string[];
  fonts: [string, string][];
  images: [string, string][];
}

async function show(sent: Sent, zoom: number): Promise<string[]> {
  definePreviewElement();
  const layout: PrintLayout = {
    pages: sent.pages.map((page) => decodeDisplayList(bytes(page))),
    fonts: sent.fonts.map(([id, data]) => ({ id, data: bytes(data) })),
    images: sent.images.map(([id, data]) => ({ id, data: bytes(data) })),
    copiedFiles: { before: 0, after: 0 },
    warnings: [],
  };
  const element = document.createElement('pageloom-preview') as HTMLElement & {
    layout: PrintLayout;
  };
  element.setAttribute('zoom', String(zoom));
  document.body.replaceChildren(element);
  const rendered = new Promise((resolve) => element.addEventListener('rendered', resolve));
  element.layout = layout;
  await rendered;
  const canvases = element.shadowRoot?.querySelectorAll('canvas') ?? [];
  return [...canvases].map((canvas) => canvas.toDataURL('image/png'));
}

Object.assign(window, { showPageloomPreview: show });
