import { expect, test } from 'bun:test';
import { generate, generateLineBreak, LINE_OUTPUT, OUTPUT } from './generate-unicode';

test('the committed Unicode tables are what the generator writes', async () => {
  expect(await Bun.file(OUTPUT).text()).toBe(await generate());
  expect(await Bun.file(LINE_OUTPUT).text()).toBe(await generateLineBreak());
}, 60_000);
