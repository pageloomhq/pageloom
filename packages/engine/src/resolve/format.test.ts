import { describe, expect, test } from 'bun:test';
import type { Format } from '@pageloom/core';
import { formatTime } from './format';

const at = new Date('2026-01-05T20:30:45Z');
const set = (format: Format, timeZone?: string) => formatTime(at, format, timeZone, 'p');
// Which space comes before "PM" depends on the runtime's data.
const plain = (value: string) => value.replace(/\s/g, ' ');

describe('formatTime', () => {
  test('uses English, UTC and a medium date unless told otherwise', () => {
    expect(set('date')).toBe('Jan 5, 2026');
    expect(plain(set('time'))).toBe('8:30 PM');
    expect(plain(set('dateTime'))).toBe('Jan 5, 2026, 8:30 PM');
  });

  test('follows the locale, the length of date and the time zone', () => {
    expect(set({ type: 'date', locale: 'de-DE', dateStyle: 'long' })).toBe('5. Januar 2026');
    // Past midnight in India.
    expect(set('date', 'Asia/Kolkata')).toBe('Jan 6, 2026');
    expect(plain(set('time', 'Asia/Kolkata'))).toBe('2:00 AM');
  });

  test('prints times without seconds or a zone, whatever the date length', () => {
    const full = plain(set({ type: 'dateTime', dateStyle: 'full' }));
    expect(full).toBe('Monday, January 5, 2026 at 8:30 PM');
  });

  test('takes nothing from the host in place of what it cannot use', () => {
    const bad: [Format, string?][] = [
      [{ type: 'date', locale: 'zz' }],
      [{ type: 'date', locale: 'not a locale' }],
      ['date', 'Mars/Olympus'],
    ];
    for (const [format, zone] of bad) expect(() => set(format, zone)).toThrow('template.format');
  });

  test('refuses formats and settings that do not make a time', () => {
    const bad: Format[] = [
      'number',
      'text',
      { type: 'currency', currency: 'INR' },
      { type: 'date', decimals: 2 },
      { type: 'date', separator: '/' },
      { type: 'time', dateStyle: 'long' },
    ];
    for (const format of bad) expect(() => set(format)).toThrow('template.format');
  });
});
