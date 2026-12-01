/** A tree that cannot be laid out. The error catalog replaces this in 0.10. */
export class LayoutError extends Error {
  override name = 'LayoutError';
}
