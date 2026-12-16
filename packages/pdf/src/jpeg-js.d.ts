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
