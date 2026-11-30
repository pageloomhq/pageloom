import { lintError, type Rule } from '../issue';

/** Besides `#blockId`. Anything else, such as `javascript:` or `file:`, could run or read. */
const ALLOWED = ['https:', 'http:', 'mailto:', 'tel:'];

export const links: Rule = ({ links }) =>
  links
    .filter(({ name }) => !ALLOWED.some((scheme) => name.toLowerCase().startsWith(scheme)))
    .map(({ path }) => lintError('lint.unsafe_link', path));
