import type { Found } from '../index-template';
import { lintError, type Rule } from '../issue';

function duplicates(found: Found[]) {
  const first = new Map<string, string>();
  return found.flatMap(({ name, path }) => {
    const original = first.get(name);
    if (original === undefined) {
      first.set(name, path);
      return [];
    }
    return [lintError('lint.duplicate_id', path, { id: name, first: original })];
  });
}

/** Section and block IDs are unique together; font IDs are unique among fonts. */
export const uniqueIds: Rule = ({ ids, template }) => [
  ...duplicates(ids),
  ...duplicates(
    (template.fonts ?? []).map((font, i) => ({ name: font.id, path: `fonts[${i}].id` })),
  ),
];
