import { afterAll, expect, test } from 'bun:test';
import type { AddressInfo } from 'node:net';
import { createPrintHandler, createPrintServer, withinCeilings } from './http';
import { printHtml } from './server';

const handler = createPrintHandler({ workers: 1, token: 'secret', maxBodyBytes: 4096 });
afterAll(() => handler.close());

const call = (path: string, init: RequestInit = {}, token: string | null = 'secret') =>
  handler(
    new Request(`http://localhost${path}`, {
      ...init,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
    }),
  );

const printing = (body: string, type = 'application/json', accept?: string) =>
  call('/v1/print', {
    method: 'POST',
    body,
    headers: { 'content-type': type, ...(accept ? { accept } : {}) },
  });

test('POST /v1/print returns the same PDF as printHtml', async () => {
  const options = { html: '<p>Hello สวัสดี</p>' };
  const response = await printing(JSON.stringify(options));
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('application/pdf');
  const expected = await printHtml(options);
  expect(response.headers.get('x-pageloom-hash')).toBe(expected.hash);
  expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...expected.pdf]);
}, 60_000);

test('text/html bodies and JSON results', async () => {
  const response = await printing('<p>Hi</p>', 'text/html', 'application/json');
  const body = (await response.json()) as { pdf: string; pages: number; hash: string };
  expect(body.pages).toBe(1);
  expect(atob(body.pdf).startsWith('%PDF-')).toBe(true);
  expect(body.hash).toBe((await printHtml({ html: '<p>Hi</p>' })).hash);
}, 60_000);

test('errors carry stable codes and statuses', async () => {
  const codeOf = async (response: Response) => [
    response.status,
    ((await response.json()) as { error: { code: string } }).error.code,
  ];
  expect(await codeOf(await printing(JSON.stringify({ html: 1 })))).toEqual([
    400,
    'print.invalid_options',
  ]);
  expect(await codeOf(await printing('{'))).toEqual([400, 'request.invalid']);
  expect(await codeOf(await printing('[]'))).toEqual([400, 'request.invalid']);
  expect(await codeOf(await printing('x', 'text/plain'))).toEqual([400, 'request.invalid']);
  expect(await codeOf(await printing('x'.repeat(5000), 'text/html'))).toEqual([
    413,
    'request.too_large',
  ]);
  expect(await codeOf(await call('/v1/print', {}, null))).toEqual([401, 'auth.unauthorized']);
  expect(await codeOf(await call('/v1/print', {}, 'secreT'))).toEqual([401, 'auth.unauthorized']);
  expect(await codeOf(await call('/v1/print'))).toEqual([405, 'route.method_not_allowed']);
  expect(await codeOf(await call('/nope'))).toEqual([404, 'route.not_found']);
}, 60_000);

test('health needs no token; metrics and OpenAPI do', async () => {
  expect((await call('/health', {}, null)).status).toBe(200);
  expect((await call('/metrics', {}, null)).status).toBe(401);
  const metrics = await (await call('/metrics')).text();
  expect(metrics).toContain('pageloom_print_requests_total{status="200"}');
  expect(metrics).toContain('pageloom_print_pages_total');
  const openapi = (await (await call('/openapi.json')).json()) as { paths: object };
  expect(Object.keys(openapi.paths)).toContain('/v1/print');
});

test('createPrintServer serves over node:http and refuses oversized bodies', async () => {
  const server = createPrintServer({ workers: 1, maxBodyBytes: 2048 });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/v1/print`, {
      method: 'POST',
      headers: { 'content-type': 'text/html' },
      body: '<p>Served</p>',
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-pageloom-pages')).toBe('1');
    expect(new TextDecoder().decode((await ok.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    const big = await fetch(`http://127.0.0.1:${port}/v1/print`, {
      method: 'POST',
      headers: { 'content-type': 'text/html' },
      body: 'x'.repeat(3000),
    });
    expect(big.status).toBe(413);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}, 60_000);

test('request limits are lowered to the server ceilings', () => {
  const ceilings = { maxPages: 10, maxHtmlBytes: 1000, timeoutMs: 500 };
  expect(withinCeilings({ html: '' }, ceilings).limits).toEqual(ceilings);
  expect(
    withinCeilings(
      {
        html: '',
        limits: { maxPages: 5, maxHtmlBytes: 1e9, timeoutMs: 3_600_000, strictResources: true },
      },
      ceilings,
    ).limits,
  ).toEqual({ maxPages: 5, maxHtmlBytes: 1000, timeoutMs: 500, strictResources: true });
  // A bad value is left for the option checks to refuse.
  expect(
    withinCeilings({ html: '', limits: { maxPages: 'x' as never } }, ceilings).limits as object,
  ).toEqual({
    maxPages: 'x',
    maxHtmlBytes: 1000,
    timeoutMs: 500,
  });
});

test('an HTML body over the server ceiling is refused, whatever the request asks for', async () => {
  const strict = createPrintHandler({ workers: 1, limits: { maxHtmlBytes: 100 } });
  try {
    const response = await strict(
      new Request('http://localhost/v1/print', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ html: `<p>${'x'.repeat(200)}</p>`, limits: { maxHtmlBytes: 1e9 } }),
      }),
    );
    expect(response.status).toBe(413);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'html.too_large',
    );
  } finally {
    await strict.close();
  }
}, 60_000);

test('deeply nested HTML is too large, not a server error', async () => {
  const response = await printing('<div>'.repeat(100), 'text/html');
  expect(response.status).toBe(413);
  expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
    'html.too_large',
  );
}, 60_000);

test('an empty token is refused', () => {
  expect(() => createPrintHandler({ token: '' })).toThrow('token');
});

test('createPrintServer answers from the headers before reading a body', async () => {
  const server = createPrintServer({ workers: 1, token: 'secret', maxBodyBytes: 2048 });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    // No token: refused before the body, which is far over the limit and never read.
    const denied = await fetch(`http://127.0.0.1:${port}/v1/print`, {
      method: 'POST',
      headers: { 'content-type': 'text/html' },
      body: 'x'.repeat(1_000_000),
    });
    expect(denied.status).toBe(401);
    // A chunked body with no length is cut off once it passes the limit.
    const chunks = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 10; i++) controller.enqueue(new Uint8Array(1000).fill(120));
        controller.close();
      },
    });
    const big = await fetch(`http://127.0.0.1:${port}/v1/print`, {
      method: 'POST',
      headers: { 'content-type': 'text/html', authorization: 'Bearer secret' },
      body: chunks,
      duplex: 'half',
    } as RequestInit);
    expect(big.status).toBe(413);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}, 60_000);
