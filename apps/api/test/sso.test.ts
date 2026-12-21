// Single sign-on (5.11, adr/0195): owners and admins of a Business workspace register an OIDC
// identity provider, verify its domain, and people of that domain sign in through it and join as
// viewers. Settings with secrets are sealed in the database; every change is audited.
import { afterAll, describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from './env';
import { addMember, cookiesOf, json, request, type Session, signUp } from './helpers';

const idpPort = Number(process.env.PAGELOOM_TEST_IDP_PORT);
const issuer = `http://127.0.0.1:${idpPort}`;
const clientId = 'pageloom-test';
const clientSecret = 'idp-client-secret-do-not-store-plainly';

const keys = (await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
)) as CryptoKeyPair;
const jwk = {
  ...(await crypto.subtle.exportKey('jwk', keys.publicKey)),
  kid: 'k1',
  alg: 'RS256',
  use: 'sig',
};
const b64 = (data: string | Uint8Array) => Buffer.from(data).toString('base64url');

async function idToken(claims: Record<string, unknown>): Promise<string> {
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1' }));
  const body = b64(JSON.stringify(claims));
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keys.privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${b64(new Uint8Array(signature))}`;
}

/** Who the stand-in IdP says signs in next, by authorization code. */
const codes = new Map<string, { email: string; nonce?: string | undefined }>();
let nextEmail = '';

const idp = Bun.serve({
  port: idpPort,
  hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/.well-known/openid-configuration')
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        userinfo_endpoint: `${issuer}/userinfo`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      });
    if (url.pathname === '/jwks') return Response.json({ keys: [jwk] });
    if (url.pathname === '/authorize') {
      const code = crypto.randomUUID();
      codes.set(code, { email: nextEmail, nonce: url.searchParams.get('nonce') ?? undefined });
      const back = new URL(url.searchParams.get('redirect_uri') as string);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state') as string);
      return Response.redirect(back.href, 302);
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(await req.text());
      const who = codes.get(form.get('code') ?? '');
      if (!who) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const now = Math.floor(Date.now() / 1000);
      return Response.json({
        access_token: `at-${who.email}`,
        token_type: 'Bearer',
        expires_in: 300,
        id_token: await idToken({
          iss: issuer,
          aud: clientId,
          sub: `sub-${who.email}`,
          email: who.email,
          email_verified: true,
          name: 'Sam Sso',
          iat: now,
          exp: now + 300,
          ...(who.nonce && { nonce: who.nonce }),
        }),
      });
    }
    if (url.pathname === '/userinfo') {
      const email = (req.headers.get('authorization') ?? '').replace('Bearer at-', '');
      return Response.json({ sub: `sub-${email}`, email, email_verified: true, name: 'Sam Sso' });
    }
    return new Response('not found', { status: 404 });
  },
});
afterAll(() => idp.stop(true));

const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
const providersMade: string[] = [];
afterAll(async () => {
  // A provider left behind by a failed run would be unreadable to an app with another key.
  for (const id of providersMade) await sql`delete from sso_provider where provider_id = ${id}`;
  await sql.close();
});

async function setPlan(workspaceId: string, plan: string) {
  await sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
    await tx`update workspace_settings set plan = ${plan}`;
  });
}

async function auditActions(workspaceId: string): Promise<string[]> {
  return sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
    const rows = await tx`select action from audit_event order by created_at`;
    return rows.map((row: { action: string }) => row.action);
  });
}

const register = (s: Session, domain: string, providerId: string, workspaceId?: string) =>
  s.call('/api/auth/sso/register', {
    body: {
      providerId,
      issuer,
      domain,
      ...(workspaceId !== undefined && { organizationId: workspaceId }),
      oidcConfig: { clientId, clientSecret, scopes: ['openid', 'email', 'profile'] },
    },
  });

/** Signs `email` in through SSO as a browser would; answers the session cookie. */
async function ssoSignIn(email: string): Promise<{ status: number; cookie: string }> {
  nextEmail = email;
  const started = await request('/api/auth/sign-in/sso', { body: { email, callbackURL: '/' } });
  if (started.status !== 200) return { status: started.status, cookie: '' };
  let cookie = cookiesOf(started);
  const { url } = (await started.json()) as { url: string };
  const atIdp = await fetch(url, { redirect: 'manual' });
  const callback = atIdp.headers.get('location') as string;
  const back = await fetch(callback, { redirect: 'manual', headers: { cookie } });
  cookie = cookiesOf(back, cookie);
  return { status: back.status, cookie };
}

describe.skipIf(!hasDatabase)('single sign-on', () => {
  it('lets a Business workspace owner set up OIDC; people of the domain join as viewers', async () => {
    const owner = await signUp('Olive');
    const editor = await signUp('Eddie');
    await addMember(owner, editor, 'editor');
    const domain = `acme-${crypto.randomUUID().slice(0, 8)}.test`;
    const providerId = `acme-${crypto.randomUUID().slice(0, 8)}`;
    providersMade.push(providerId);

    // A provider belongs to a workspace, and the plan must include SSO.
    expect((await register(owner, domain, providerId)).status).toBe(422);
    const free = await register(owner, domain, providerId, owner.workspaceId);
    expect(free.status).toBe(403);
    expect((await json(free)).code).toBe('PLAN_REQUIRED');
    await setPlan(owner.workspaceId, 'business');
    // Editors cannot.
    expect((await register(editor, domain, providerId, owner.workspaceId)).status).toBe(403);
    const made = await register(owner, domain, providerId, owner.workspaceId);
    expect(made.status).toBe(200);
    const provider = await json(made);
    expect(provider.domainVerified).toBe(false);
    expect(JSON.stringify(provider)).not.toContain(clientSecret);

    // The client secret is sealed in the database.
    const [row] = await sql`select oidc_config from sso_provider where provider_id = ${providerId}`;
    expect(String(row.oidc_config)).not.toContain(clientSecret);
    expect(String(row.oidc_config)).not.toContain(clientId);

    // Nobody signs in until the domain is verified.
    const email = `sam-${crypto.randomUUID().slice(0, 6)}@${domain}`;
    expect((await ssoSignIn(email)).status).not.toBe(302);
    const token = await owner.call('/api/auth/sso/request-domain-verification', {
      body: { providerId },
    });
    expect(token.status).toBe(201);
    // The DNS record is checked by the plugin; this stands in for it.
    await sql`update sso_provider set domain_verified = true where provider_id = ${providerId}`;

    const signedIn = await ssoSignIn(email);
    expect(signedIn.status).toBe(302);
    const mine = await json(await request('/v1/workspaces', { cookie: signedIn.cookie }));
    expect(mine.find((w: { id: string }) => w.id === owner.workspaceId)?.role).toBe('viewer');

    // Another domain's address is not sent to this provider.
    expect((await ssoSignIn(`sam@other-${domain}`)).status).not.toBe(302);

    const deleted = await owner.call('/api/auth/sso/delete-provider', { body: { providerId } });
    expect(deleted.status).toBe(200);
    expect(await auditActions(owner.workspaceId)).toEqual(
      expect.arrayContaining(['sso.provider_registered', 'member.joined', 'sso.provider_deleted']),
    );
  });
});
