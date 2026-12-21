import { describe, expect, it } from 'bun:test';
import { isLocalPath } from './local-path';

describe('isLocalPath', () => {
  it('keeps studio paths', () => {
    expect(isLocalPath('/')).toBe(true);
    expect(isLocalPath('/w/abc/templates?x=1')).toBe(true);
  });
  it('refuses other hosts and odd forms', () => {
    for (const value of [
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/\n/evil',
      'evil',
    ]) {
      expect(isLocalPath(value)).toBe(false);
    }
  });
});
