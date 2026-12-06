import { expect, test } from 'bun:test';
import pkg from '../package.json';
import { isVersion } from './requires';
import { engineVersion } from './version';

test('the engine version is major.minor.patch and the package says the same', () => {
  expect(isVersion(engineVersion)).toBe(true);
  expect(pkg.version).toBe(engineVersion);
});
