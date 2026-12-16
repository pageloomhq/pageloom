# @pageloom/print-images

Image formats for `@pageloom/print` beyond PNG and JPEG. Each image is converted to PNG when it is loaded,
then embedded like any other.

| Format | How | Notes |
| --- | --- | --- |
| BMP | own code | uncompressed 1–32 bits, bit fields, alpha |
| GIF | own code | first frame, transparency, interlacing |
| TIFF | utif2 | first page |
| WebP | @jsquash/webp (WebAssembly) | lossy, lossless, alpha; first frame |
| AVIF | @jsquash/avif (WebAssembly) | 8 bits a channel; first frame |

```ts
import { createPrinter } from '@pageloom/print';
import { imageDecodersFromDisk } from '@pageloom/print-images/server';

const pdf = await printer.print({ html, resources: { decoders: await imageDecodersFromDisk() } });
```

Outside Bun and Node, load the two `.wasm` files yourself and pass them:
`imageDecoders({ webp, avif })`. Without them, BMP, GIF and TIFF still work.

Pictures over 30,000 pixels a side or 50 million pixels are refused before they are decoded. A file that
cannot be read is left out with a `resource.image_unsupported` warning (an error when
`limits.strictResources` is set, and always for `resources.images`).
