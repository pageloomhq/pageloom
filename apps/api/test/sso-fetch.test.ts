// Single sign-on requests go through the SSRF-safe fetcher (adr/0198).
import { afterAll, describe, expect, it } from 'bun:test';
import { isSsoPath, withSsoFetch } from '../src/common/sso-fetch';

const seen: { method: string; body: string; type: string | null }[] = [];
const idp = Bun.serve({
  port: 0,
  async fetch(request) {
    seen.push({
      method: request.method,
      body: await request.text(),
      type: request.headers.get('content-type'),
    });
    return Response.json({ issuer: 'local' });
  },
});
const local = `http://127.0.0.1:${idp.port}`;
afterAll(() => idp.stop(true));

describe('single sign-on fetches', () => {
  it('covers the routes where the plugin reaches identity providers', () => {
    expect(isSsoPath('/api/auth/sso/register')).toBe(true);
    expect(isSsoPath('/api/auth/sso/callback/acme')).toBe(true);
    expect(isSsoPath('/api/auth/sign-in/sso')).toBe(true);
    expect(isSsoPath('/api/auth/sign-in/email')).toBe(false);
    expect(isSsoPath('/v1/workspaces/x/sso')).toBe(false);
  });

  it('refuses a host that resolves to a private address', async () => {
    const answer = withSsoFetch({ trusted: new Set(), resolve: async () => ['10.0.0.7'] }, () =>
      fetch('https://idp.example/.well-known/openid-configuration'),
    );
    await expect(answer).rejects.toMatchObject({ code: 'ADDRESS_REFUSED' });
  });

  it('refuses plain http and private hosts that the operator did not list', async () => {
    const answer = withSsoFetch({ trusted: new Set() }, () => fetch(`${local}/discovery`));
    await expect(answer).rejects.toMatchObject({ code: 'SCHEME_REFUSED' });
    expect(seen).toHaveLength(0);
  });

  it('reaches an identity provider listed in SSO_TRUSTED_ORIGINS, with form bodies intact', async () => {
    const answer = await withSsoFetch({ trusted: new Set([local]) }, () =>
      fetch(`${local}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: 'abc' }),
      }),
    );
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ issuer: 'local' });
    expect(seen.at(-1)).toEqual({
      method: 'POST',
      body: 'grant_type=authorization_code&code=abc',
      type: 'application/x-www-form-urlencoded',
    });
  });

  it('leaves fetch alone outside single sign-on', async () => {
    withSsoFetch({ trusted: new Set() }, () => undefined);
    const answer = await fetch(`${local}/elsewhere`);
    expect(answer.status).toBe(200);
  });
});
