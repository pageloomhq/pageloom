// The names the engine exports. A change here is a change to what hosts can use: make it on purpose,
// and in 1.11b the list shrinks to the public API of docs/design/engine.md (adr/0056).
import { expect, test } from 'bun:test';
import * as engine from './index';

test('the exported values are the ones listed', () => {
  expect(Object.keys(engine).sort()).toMatchSnapshot();
});
