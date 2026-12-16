// @pageloom/print-images: decoders for image formats the core does not read, converted to PNG when an
// image is loaded (spec, section 5; adr/0108). Pass them as `resources.decoders`; `./server` loads the
// WebAssembly files from disk on Bun and Node.
export { bmpDecoder, gifDecoder } from './classic';
export type { ImageDecoder } from './decoder';
export { encodePng, ImageDecodeError, LONGEST_SIDE, MOST_PIXELS, type Pixels } from './png';
export {
  avifDecoder,
  type DecoderWasm,
  imageDecoders,
  tiffDecoder,
  type WasmSource,
  webpDecoder,
} from './wasm';
