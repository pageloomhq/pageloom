import { describe, expect, test } from 'bun:test';
import type { Run } from '@pageloom/core';
import type { ValueReader } from '../contracts/plugin';
import { plain } from './refs';

describe('plain text of runs', () => {
  test('bookmarks and references never show redacted text (adr/0216)', () => {
    const runs: Run[] = [
      { r: 'text', text: 'Report for ' },
      { r: 'field', path: 'name', marks: { redact: 'pii' } },
      { r: 'text', text: ' and ' },
      { r: 'text', text: 'secret', marks: { redact: 'pii' } },
    ];
    const values = { text: () => 'Asha Rao' } as unknown as ValueReader;
    expect(plain(runs, values)).toBe('Report for [redacted] and [redacted]');
  });
});
