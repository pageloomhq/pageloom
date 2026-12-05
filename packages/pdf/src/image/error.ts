/** Why an image cannot be used: the engine turns the kind into a catalog code (adr/0046). */
export class ImageError extends Error {
  /** The ID the writer was given for it, which is not part of the message. */
  image?: string;

  constructor(
    readonly kind: 'unsupported' | 'corrupt' | 'too_large',
    message: string,
  ) {
    super(message);
    this.name = 'ImageError';
  }
}
