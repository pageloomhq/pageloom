// The description of a figure is checked when its block is, so that a bad one is an error with the
// block's place, not a failure of the file's writer later (adr/0051).
import type { ValidationIssue } from '@pageloom/engine';
import { issue } from './issues';

// The longest description the writer takes.
const LONGEST = 4096;

export function altIssues(alt: string | undefined, path: string): ValidationIssue[] {
  if (alt === undefined) return [];
  const bad = (detail: string) => [issue('render.unsupported', `${path}.alt`, detail)];
  if (alt.length > LONGEST) return bad(`A description has at most ${LONGEST} characters.`);
  for (const char of alt) {
    const code = char.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) return bad('It holds half of a character.');
    // Tabs and newlines may stand in a description, and no other control character.
    if ((code < 0x20 && code !== 9 && code !== 10) || code === 0x7f) {
      return bad('It holds a control character.');
    }
  }
  return [];
}
