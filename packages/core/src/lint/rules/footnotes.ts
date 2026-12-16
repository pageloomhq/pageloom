import { lintError, type Rule } from '../issue';

/** Footnotes stand in the body of a section, and never inside another footnote (adr/0128). */
export const footnotes: Rule = ({ misplacedFootnotes }) =>
  misplacedFootnotes.map((path) => lintError('lint.footnote_place', path));
