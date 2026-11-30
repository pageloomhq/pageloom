import { describe, expect, test } from 'bun:test';
import { cap, designFile, doneIds, MAX, nextItem, parsePlan, section, unavailable } from './lib';

const doc = [
  '# Title',
  '## Setup',
  'intro',
  '```bash',
  '# a shell comment',
  '```',
  '### Detail',
  'more',
  '## Next',
  'other',
].join('\n');

describe('section', () => {
  test('lists headings only, skipping code blocks', () => {
    expect(section(doc)).toBe('# Title\n## Setup\n### Detail\n## Next');
  });

  test('returns a section with its subsections, past comments in code blocks', () => {
    const out = section(doc, 'setup');
    expect(out).toStartWith('## Setup');
    expect(out).toContain('# a shell comment');
    expect(out).toContain('more');
    expect(out).not.toContain('## Next');
  });

  test('does not close a code block on a fence with an info string', () => {
    const nested = ['# A', '```', '```bash', '# comment', '```', '## B'].join('\n');
    expect(section(nested)).toBe('# A\n## B');
  });

  test('lists headings when the heading is unknown', () => {
    expect(section(doc, 'shell')).toStartWith('Heading not found. Headings:\n# Title');
  });
});

describe('designFile', () => {
  const files = ['model.md', 'pagination.md'];

  test('accepts a listed file with or without .md', () => {
    expect(designFile('model', files)).toBe('model.md');
    expect(designFile('model.md', files)).toBe('model.md');
  });

  test.each(['../STATUS', '../../CLAUDE', '/etc/passwd', 'missing'])('rejects %s', (name) => {
    expect(designFile(name, files)).toBeUndefined();
  });
});

describe('plan', () => {
  const plan = [
    '| ID | Deliverable | Check |',
    '|---|---|---|',
    '| 0.1 | Monorepo | CI green |',
    '| 0.12 | Tooling | Connects |',
    '| 1.4 | Resolver | Tests |',
    '| P.1 | Plugin | Works |',
  ].join('\n');

  test('reads rows in order', () => {
    expect(parsePlan(plan).map((item) => item.id)).toEqual(['0.1', '0.12', '1.4', 'P.1']);
    expect(parsePlan(plan)[0]).toEqual({ id: '0.1', what: 'Monorepo', check: 'CI green' });
  });

  test('counts only an item ID at the end of a commit subject', () => {
    const log = [
      'build: scaffold (0.1)',
      'feat: tooling (0.12) (#3)',
      'feat: plugin (P.1)',
      'build: pin Bun 1.4.4',
      'docs: prepare 1.4 notes',
      'Merge pull request #1 from x/feat/0.2-y',
    ].join('\n');
    expect([...doneIds(log)]).toEqual(['0.1', '0.12', 'P.1']);
  });

  test('picks the first item not done', () => {
    expect(nextItem(parsePlan(plan), new Set(['0.1']))?.id).toBe('0.12');
  });

  test('says which item a tool waits for', () => {
    expect(unavailable('render', new Set())).toBe('render is available after item 0.6.');
    expect(unavailable('render', new Set(['0.6']))).toBeUndefined();
  });
});

test('caps long answers within the limit', () => {
  expect(cap('short')).toBe('short');
  const out = cap('x'.repeat(MAX * 2));
  expect(out.length).toBeLessThanOrEqual(MAX);
  expect(out).toContain('truncated');
});
