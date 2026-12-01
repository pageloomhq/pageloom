/** Input the writer cannot turn into a valid PDF. Catalogued codes arrive with item 0.10. */
export class PdfError extends Error {
  override name = 'PdfError';
}
