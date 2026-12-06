import { lintWarning, type Rule } from '../issue';

/** An image without a description is skipped by screen readers, and a warning says so. */
export const imageAlt: Rule = ({ unnamedImages }) =>
  unnamedImages.map((path) => lintWarning('lint.image_alt', path));
