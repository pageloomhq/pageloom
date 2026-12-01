// An independent reader opens a document whose font went in whole.
import { expect, test } from 'bun:test';
import { build } from '../packages/core/src/index';
import { withFlags } from '../packages/pdf/src/test-font';
import { rasterizePdf } from '../packages/testing/src/raster';
import { faces } from './fonts';
import { renderDocument, renderOptions } from './slice-doc';
import { fontPath, wasmPath } from './spike-scripts';

const file = 'NotoSans-Regular.ttf';
const data = await Bun.file(fontPath(file)).bytes();
const subsetter = await Bun.file(wasmPath('harfbuzz-subset.wasm')).bytes();
const template = build.template([build.section([build.paragraph('Whole font', { id: 'p' })])], {
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
});

const render = async (flags: number) => {
  const options = await renderOptions(faces([{ file, data: withFlags(data, flags) }]), subsetter);
  return renderDocument(options, template, {});
};

test('a whole font draws the same pages as a subset of it', async () => {
  const [subset, whole] = [await render(0), await render(0x100)];
  expect(whole.warnings.map((warning) => warning.code)).toEqual(['resource.font_whole']);
  expect(whole.pdf.length).toBeGreaterThan(subset.pdf.length * 3);
  expect(rasterizePdf(whole.pdf)).toEqual(rasterizePdf(subset.pdf));
});
