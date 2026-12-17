import { expect, it } from 'bun:test';
import { startApp } from './helpers';

it('answers /health', async () => {
  const response = await fetch(`${startApp()}/health`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});
