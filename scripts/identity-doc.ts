// What must be byte-identical in Bun and in a browser: the display lists and PDF of the slice, and
// the PDFs of the earlier spikes.
import type { JsonValue } from '../packages/core/src/index';
import { encodeDisplayList } from '../packages/display-list/src/index';
import { renderDocument, sliceOptions } from './slice-doc';
import { buildLayoutPdf, type LayoutSpikeResources } from './spike-layout-doc';
import { buildScriptsPdf, sha256Hex } from './spike-scripts-doc';

export interface Slice {
  template: unknown;
  data: JsonValue;
}

/** SHA-256 of every output, by name. */
export async function digests(
  resources: LayoutSpikeResources,
  { template, data }: Slice,
): Promise<Record<string, string>> {
  const slice = await renderDocument(await sliceOptions(resources), template, data);
  const outputs: [string, Uint8Array][] = [
    ...slice.displayLists.map((list, i): [string, Uint8Array] => [
      `slice page ${i + 1}`,
      encodeDisplayList(list),
    ]),
    ['slice PDF', slice.pdf],
    ['scripts PDF', await buildScriptsPdf(resources)],
    ['layout PDF', await buildLayoutPdf(resources)],
  ];
  return Object.fromEntries(
    await Promise.all(outputs.map(async ([name, bytes]) => [name, await sha256Hex(bytes)])),
  );
}

/** The names whose digests differ, or that only one side has. */
export function differences(first: Record<string, string>, second: Record<string, string>) {
  const names = [...new Set([...Object.keys(first), ...Object.keys(second)])];
  return names.filter((name) => first[name] === undefined || first[name] !== second[name]);
}
