import { afterAll, describe, expect, it } from 'bun:test';
import { isPublicAddress } from './address';
import { checkUrl, SafeFetchError, safeFetch } from './safe-fetch';

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '198.18.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::127.0.0.1',
    '64:ff9b::a00:1',
    '2002:7f00:1::',
    '2001:db8::1',
    'ff02::1',
    'fe80::1%eth0',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'allows %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof SafeFetchError ? error.code : String(error);
  }
  return 'ok';
};

describe('checkUrl', () => {
  const resolve = (answers: Record<string, string[]>) => async (host: string) =>
    answers[host] ?? [];

  it('refuses other schemes, user info, odd ports and private hosts', async () => {
    expect(await code(checkUrl('http://example.com/'))).toBe('SCHEME_REFUSED');
    expect(await code(checkUrl('file:///etc/passwd'))).toBe('SCHEME_REFUSED');
    expect(await code(checkUrl('https://a:b@example.com/'))).toBe('URL_INVALID');
    expect(await code(checkUrl('https://example.com:22/'))).toBe('PORT_REFUSED');
    expect(await code(checkUrl('https://127.0.0.1/'))).toBe('ADDRESS_REFUSED');
    expect(await code(checkUrl('https://[::1]/'))).toBe('ADDRESS_REFUSED');
    expect(await code(checkUrl('not a url'))).toBe('URL_INVALID');
  });

  it('refuses a host when any of its addresses is private', async () => {
    const dns = resolve({ 'mixed.test': ['8.8.8.8', '10.0.0.5'], 'ok.test': ['8.8.8.8'] });
    expect(await code(checkUrl('https://mixed.test/', { resolve: dns }))).toBe('ADDRESS_REFUSED');
    expect(await code(checkUrl('https://nowhere.test/', { resolve: dns }))).toBe('HOST_UNRESOLVED');
    expect((await checkUrl('https://ok.test/', { resolve: dns })).address).toBe('8.8.8.8');
  });
});

describe('safeFetch', () => {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/redirect') return Response.redirect('http://127.0.0.1/', 302);
      if (path === '/hop') return new Response(null, { status: 301, headers: { location: '/' } });
      if (path === '/same') return new Response(null, { status: 304 });
      if (path === '/loop')
        return new Response(null, { status: 302, headers: { location: '/loop' } });
      if (path === '/big') return new Response('x'.repeat(5000));
      if (path === '/slow') return Bun.sleep(500).then(() => new Response('late'));
      return new Response(`${request.method} ${request.headers.get('host')}`);
    },
  });
  afterAll(() => server.stop(true));
  const base = `http://localhost:${server.port}`;
  const local = { allowPrivate: true, resolve: async () => ['127.0.0.1'] };

  it('goes to the checked address with the original Host', async () => {
    const answer = await safeFetch(`${base}/`, { ...local, method: 'POST', body: 'x' });
    expect(answer.status).toBe(200);
    expect(answer.address).toBe('127.0.0.1');
    expect(new TextDecoder().decode(answer.body)).toBe(`POST localhost:${server.port}`);
  });

  it('refuses redirects, large answers and slow servers', async () => {
    expect(await code(safeFetch(`${base}/redirect`, local))).toBe('REDIRECT_REFUSED');
    expect(await code(safeFetch(`${base}/big`, { ...local, maxBytes: 100 }))).toBe('TOO_LARGE');
    expect(await code(safeFetch(`${base}/slow`, { ...local, timeoutMs: 100 }))).toBe('TIMEOUT');
  });

  it('follows as many redirects as allowed, checking each target again', async () => {
    const answer = await safeFetch(`${base}/hop`, { ...local, redirects: 3 });
    expect(new TextDecoder().decode(answer.body)).toBe(`GET localhost:${server.port}`);
    expect((await safeFetch(`${base}/same`, local)).status).toBe(304);
    expect(await code(safeFetch(`${base}/loop`, { ...local, redirects: 3 }))).toBe(
      'REDIRECT_REFUSED',
    );
  });

  it('refuses the same local server without allowPrivate', async () => {
    expect(await code(safeFetch(`${base}/`))).toBe('SCHEME_REFUSED');
  });
});

describe('safeFetch over TLS', () => {
  // A certificate for `pinned.test`, made for this test.
  const dir = `${import.meta.dir}/../.tls-test`;
  Bun.spawnSync(['mkdir', '-p', dir]);
  Bun.spawnSync(
    [
      'openssl',
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      `${dir}/key.pem`,
      '-out',
      `${dir}/cert.pem`,
      '-subj',
      '/CN=pinned.test',
      '-addext',
      'subjectAltName=DNS:pinned.test',
    ],
    { stderr: 'ignore' },
  );
  const cert = Bun.file(`${dir}/cert.pem`);
  const key = Bun.file(`${dir}/key.pem`);
  const server = Bun.serve({
    port: 0,
    tls: { cert, key },
    fetch: (request) => new Response(`host ${request.headers.get('host')}`),
  });
  afterAll(() => {
    server.stop(true);
    Bun.spawnSync(['rm', '-rf', dir]);
  });

  it('connects to the checked address and verifies the certificate for the host name', async () => {
    const ca = await cert.text();
    const options = { allowPrivate: true, ca, resolve: async () => ['127.0.0.1'] };
    const answer = await safeFetch(`https://pinned.test:${server.port}/`, options);
    expect(new TextDecoder().decode(answer.body)).toBe(`host pinned.test:${server.port}`);
    // A certificate that does not name the host is refused.
    expect(await code(safeFetch(`https://other.test:${server.port}/`, options))).toBe('NETWORK');
  });
});
