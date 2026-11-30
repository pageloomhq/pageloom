// Pure logic behind the dev MCP tools, kept apart from the server so it can be tested.

/** Most characters in one tool answer. */
export const MAX = 6000;

export function cap(s: string): string {
  if (s.length <= MAX) return s;
  const note = `\n… truncated (answers are limited to ${MAX} characters)`;
  return s.slice(0, MAX - note.length) + note;
}

interface Heading {
  line: number;
  level: number;
}

// `#` lines inside fenced code blocks are comments, not headings.
function findHeadings(lines: string[]): Heading[] {
  const found: Heading[] = [];
  let fence: string | undefined;
  lines.forEach((text, line) => {
    const [, marker, info = ''] = /^\s*(`{3,}|~{3,})(.*)$/.exec(text) ?? [];
    if (marker) {
      if (!fence) fence = marker;
      // A closing fence has nothing after it.
      else if (marker.startsWith(fence) && !info.trim()) fence = undefined;
      return;
    }
    const hashes = fence ? undefined : /^(#+) /.exec(text)?.[1];
    if (hashes) found.push({ line, level: hashes.length });
  });
  return found;
}

/** The first section whose heading contains `heading`, or the heading list without one. */
export function section(markdown: string, heading?: string): string {
  const lines = markdown.split('\n');
  const headings = findHeadings(lines);
  const list = headings.map((h) => lines[h.line]).join('\n');
  if (!heading) return list;
  const wanted = heading.toLowerCase();
  const start = headings.find((h) => lines[h.line]?.toLowerCase().includes(wanted));
  if (!start) return `Heading not found. Headings:\n${list}`;
  const end = headings.find((h) => h.line > start.line && h.level <= start.level);
  return lines.slice(start.line, end?.line).join('\n');
}

/** Only a name from `available` is accepted, so a request cannot leave the design folder. */
export function designFile(name: string, available: string[]): string | undefined {
  const file = `${name.replace(/\.md$/, '')}.md`;
  return available.includes(file) ? file : undefined;
}

export interface PlanItem {
  id: string;
  what: string;
  check: string;
}

export function parsePlan(markdown: string): PlanItem[] {
  const rows = markdown.matchAll(/^\| (\d+\.\d+|[PX]\.\d+) \|([^|\n]+)\|([^|\n]*)/gm);
  return [...rows].map(([, id = '', what = '', check = '']) => ({
    id,
    what: what.trim(),
    check: check.trim(),
  }));
}

/**
 * Item IDs marked done: those a commit subject ends with, as in `feat: x (0.12)`.
 * A pull request number after the ID, added by squash merges, is allowed.
 */
export function doneIds(subjects: string): Set<string> {
  const ids = subjects.matchAll(/\((\d+\.\d+|[PX]\.\d+)\)(?: \(#\d+\))?$/gm);
  return new Set([...ids].map((match) => match[1] ?? ''));
}

export function nextItem(items: PlanItem[], done: Set<string>): PlanItem | undefined {
  return items.find((item) => !done.has(item.id));
}

// The build item that makes each script-backed tool work (docs/dev-acceleration.md).
const NEEDS = {
  render: '0.6',
  golden: '0.9',
  pagination_trace: '2.2',
  bench: '1.13',
} as const;

export function unavailable(tool: keyof typeof NEEDS, done: Set<string>): string | undefined {
  const item = NEEDS[tool];
  return done.has(item) ? undefined : `${tool} is available after item ${item}.`;
}
