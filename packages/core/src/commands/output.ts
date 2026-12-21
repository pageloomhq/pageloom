// What every PDF of a template is (adr/0228): its title and whether it is an accessible PDF/UA-1
// file. A request can still ask for its own title or for PDF/UA; the template gives the default.
import type { TemplateDocument } from '../model/types';
import { CommandError } from './error';

const MOST_TITLE = 500;

export type PdfOutputArgs = {
  /** The title a PDF reader shows; `null` removes it. */
  title?: string | null;
  /** `true`: every PDF is PDF/UA-1, which needs a title; `false` turns it off. */
  pdfUA?: boolean;
};

export function setPdfOutput(template: TemplateDocument, args: PdfOutputArgs): TemplateDocument {
  const next = { ...template };
  if (args.title !== undefined) {
    const title = args.title?.trim() ?? '';
    if (title.length > MOST_TITLE) throw new CommandError('command.invalid_value', { title });
    if (title === '') delete next.title;
    else next.title = title;
  }
  if (args.pdfUA === true) next.pdfUA = '1';
  if (args.pdfUA === false) delete next.pdfUA;
  // An accessible file is refused without a title, so the switch keeps one.
  if (next.pdfUA !== undefined && next.title === undefined)
    throw new CommandError('command.invalid_value', { title: null });
  return next;
}
