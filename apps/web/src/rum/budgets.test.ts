import { describe, expect, test } from 'bun:test';
import { deviceClass, rate } from './budgets';

describe('budgets', () => {
  test('rates a stage against its budget', () => {
    expect(rate('preview.page-render', 50)).toBe('good');
    expect(rate('preview.page-render', 99)).toBe('needs-improvement');
    expect(rate('preview.page-render', 101)).toBe('poor');
    expect(rate('studio.usable', 1500)).toBe('good');
  });

  test('sends only a coarse device class', () => {
    expect(deviceClass(390)).toBe('phone');
    expect(deviceClass(800)).toBe('tablet');
    expect(deviceClass(1440)).toBe('desktop');
  });
});
