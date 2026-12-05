import type { BuiltInBlock, KeyValueItem, Run } from '@pageloom/core';
import type { ValueReader } from '@pageloom/engine';

export type KeyValueBlock = Extract<BuiltInBlock, { t: 'keyValue' }>;

const run = (text: string): Run => ({ r: 'text', text });

/**
 * The labels and values to show: the block's own, or those of the bound list, each item of which
 * is an object with a `label` and a `value`.
 */
export function itemsOf(
  { binding, items }: KeyValueBlock,
  values: ValueReader,
): readonly KeyValueItem[] {
  if (binding === undefined) return items ?? [];
  return values.list(binding).map((_, i) => ({
    label: [run(values.text(`${binding}.${i}.label`))],
    value: [run(values.text(`${binding}.${i}.value`))],
  }));
}
