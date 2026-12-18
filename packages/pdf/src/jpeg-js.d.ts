// The decoder of jpeg-js, which has no types of its own (adr/0130).
declare module 'jpeg-js/lib/decoder.js' {
  interface Options {
    useTArray: true;
    formatAsRGBA: false;
    colorTransform?: boolean;
    maxResolutionInMP?: number;
    maxMemoryUsageInMB?: number;
  }
  const decode: (
    data: Uint8Array,
    options: Options,
  ) => { width: number; height: number; data: Uint8Array };
  export default decode;
}
// The encoder of jpeg-js: RGBA pixels to a baseline JPEG (adr/0142: the asset pipeline encodes JPEG).
declare module 'jpeg-js/lib/encoder.js' {
  const encode: (
    image: { data: Uint8Array; width: number; height: number },
    quality: number,
  ) => { data: Uint8Array; width: number; height: number };
  export default encode;
}
