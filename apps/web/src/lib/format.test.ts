import { describe, expect, test } from 'bun:test';
import { folderTree, parseTags, timeAgo } from './format';

describe('format', () => {
  test('lists every folder with its parents, once', () => {
    expect(folderTree(['Finance/Invoices', 'Finance', '', 'HR/Letters/2026'])).toEqual([
      'Finance',
      'Finance/Invoices',
      'HR',
      'HR/Letters',
      'HR/Letters/2026',
    ]);
  });

  test('reads tags from text', () => {
    expect(parseTags(' Billing, eu,,billing ')).toEqual(['billing', 'eu']);
  });

  test('says how long ago', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(timeAgo('2026-12-19T10:00:00Z', now)).toContain('2');
    expect(timeAgo('2026-12-19T11:59:59Z', now)).not.toContain('hour');
  });
});
