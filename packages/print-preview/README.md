# @pageloom/print-preview

Shows a `@pageloom/print` document in the browser, page by page on canvases, drawn from the same display
lists as the PDF (adr/0112).

```ts
import { definePreviewElement } from '@pageloom/print-preview';

definePreviewElement(); // registers <pageloom-preview>
const layout = await printer.layout({ html }); // best in a Web Worker; the result clones across
document.querySelector('pageloom-preview').layout = layout;
```

`zoom="1.5"` scales the pages; the element fires `rendered` after each draw. For your own canvas,
`renderLayoutPage(canvas, layout, index, pixelsPerPoint)`. Serve `harfbuzz.wasm` beside the bundle.
