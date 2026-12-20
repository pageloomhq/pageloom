import { expect, test } from 'bun:test';
import type { DesignIssue } from '@pageloom/engine';
import { ordered } from './design-check';

const issue = (
  rule: DesignIssue['rule'],
  severity: DesignIssue['severity'],
  page: number,
  strong = false,
) =>
  ({
    code: `design.${rule}`,
    rule,
    severity,
    page,
    measured: 0,
    threshold: 0,
    message: '',
    fix: '',
    ...(strong && { strong: true }),
  }) as DesignIssue;

test('errors first, then strong warnings, then the rest, each by page', () => {
  const list = [
    issue('edge', 'warning', 0),
    issue('image_dpi', 'warning', 2, true),
    issue('contrast', 'error', 1),
    issue('text_size', 'warning', 1),
    issue('off_page', 'error', 0),
  ];
  expect(ordered(list).map((found) => found.rule)).toEqual([
    'off_page',
    'contrast',
    'image_dpi',
    'edge',
    'text_size',
  ]);
});
