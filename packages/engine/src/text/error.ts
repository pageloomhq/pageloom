/** Text that cannot be drawn. The error catalog replaces this in 0.10. */
export class TextError extends Error {
  override name = 'TextError';
}
