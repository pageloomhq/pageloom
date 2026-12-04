import type { BuiltInBlock } from '@pageloom/core';

export type StackBlock = Extract<BuiltInBlock, { t: 'stack' | 'row' | 'grid' }>;

export const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 };
