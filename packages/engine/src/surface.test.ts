// The names the engine exports. A change here is a change to what hosts and plugins can use: make it on
// purpose, and say so in the commit. Anything not meant to last goes in `internal.ts` (adr/0056).
import { expect, test } from 'bun:test';
import * as engine from './index';

test('the exported values are the ones listed', () => {
  expect(Object.keys(engine).sort()).toMatchSnapshot();
});
