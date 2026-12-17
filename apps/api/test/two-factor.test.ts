// Two-factor authentication (build item 3.1): enrolment, sign-in with a code or a backup code, and
// workspaces that require it.
import { describe, expect, it } from 'bun:test';
import { hasDatabase } from './env';
import { addMember, cookiesOf, PASSWORD, request, type Session, signUp } from './helpers';
import { secretOf, totp } from './totp';

/** Turns on two-factor authentication for the session's user; returns the secret and backup codes. */
async function enrol(session: Session): Promise<{ secret: string; backupCodes: string[] }> {
  const enabled = await session.call('/api/auth/two-factor/enable', {
    body: { password: PASSWORD },
  });
  expect(enabled.status).toBe(200);
  const { totpURI, backupCodes } = (await enabled.json()) as {
    totpURI: string;
    backupCodes: string[];
  };
  const secret = secretOf(totpURI);
  const verified = await session.call('/api/auth/two-factor/verify-totp', {
    body: { code: await totp(secret) },
  });
  expect(verified.status).toBe(200);
  session.cookie = cookiesOf(verified, session.cookie);
  return { secret, backupCodes };
}

async function signIn(email: string): Promise<Response> {
  return request('/api/auth/sign-in/email', { body: { email, password: PASSWORD } });
}

describe.skipIf(!hasDatabase)('two-factor authentication', () => {
  it('asks for a code at sign-in once enrolled, and accepts a correct one', async () => {
    const ann = await signUp('Ann');
    const { secret } = await enrol(ann);

    const first = await signIn(ann.email);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    const pending = cookiesOf(first);
    // Not signed in yet.
    expect((await request('/v1/workspaces', { cookie: pending })).status).toBe(401);

    const wrong = await request('/api/auth/two-factor/verify-totp', {
      body: { code: '000000' },
      cookie: pending,
    });
    expect(wrong.status).toBeGreaterThanOrEqual(400);

    const right = await request('/api/auth/two-factor/verify-totp', {
      body: { code: await totp(secret) },
      cookie: pending,
    });
    expect(right.status).toBe(200);
    const signedIn = cookiesOf(right, pending);
    expect((await request('/v1/workspaces', { cookie: signedIn })).status).toBe(200);
  });

  it('accepts a backup code once', async () => {
    const ann = await signUp('Ann');
    const { backupCodes } = await enrol(ann);
    const code = backupCodes[0] as string;

    const first = cookiesOf(await signIn(ann.email));
    const used = await request('/api/auth/two-factor/verify-backup-code', {
      body: { code },
      cookie: first,
    });
    expect(used.status).toBe(200);

    const second = cookiesOf(await signIn(ann.email));
    const again = await request('/api/auth/two-factor/verify-backup-code', {
      body: { code },
      cookie: second,
    });
    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  describe('a workspace that requires it', () => {
    it('cannot be turned on by someone who has no two-factor themselves', async () => {
      const ann = await signUp('Ann');
      const response = await ann.call(`/v1/workspaces/${ann.workspaceId}/settings`, {
        method: 'PATCH',
        body: { requireTwoFactor: true },
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'TWO_FACTOR_NOT_ENABLED' });
    });

    it('refuses members without two-factor until they enrol', async () => {
      const owner = await signUp('Olive');
      const member = await signUp('Max');
      await addMember(owner, member, 'admin');
      await enrol(owner);
      const turnedOn = await owner.call(`/v1/workspaces/${owner.workspaceId}/settings`, {
        method: 'PATCH',
        body: { requireTwoFactor: true },
      });
      expect(turnedOn.status).toBe(200);

      const refused = await member.call(`/v1/workspaces/${owner.workspaceId}`);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ code: 'TWO_FACTOR_REQUIRED' });
      // Better Auth's own workspace routes are refused too.
      const invite = await member.call('/api/auth/organization/invite-member', {
        body: { email: 'someone@example.com', role: 'viewer', organizationId: owner.workspaceId },
      });
      expect(invite.status).toBe(403);
      // Their own workspace does not require it.
      expect((await member.call(`/v1/workspaces/${member.workspaceId}`)).status).toBe(200);

      await enrol(member);
      expect((await member.call(`/v1/workspaces/${owner.workspaceId}`)).status).toBe(200);
    });
  });
});
