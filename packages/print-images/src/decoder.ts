/** The shape `@pageloom/print` takes in `resources.decoders` (adr/0108). */
export interface ImageDecoder {
  formats: string[];
  matches(bytes: Uint8Array): boolean;
  decode(bytes: Uint8Array): Uint8Array | Promise<Uint8Array>;
}
