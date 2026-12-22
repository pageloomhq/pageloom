// Workspace invitations by mail (adr/0237): the invitation's link and the address's confirmation are
// mailed, an unconfirmed address cannot join, and cancelling obeys the workspace's two-factor rule.
import { describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { mockMailbox } from '../src/common/delivery/mock-mail';
import { hasDatabase } from './env';
import { json, signUp } from './helpers';

const linkIn = (email: string, subject: string) =>
  mockMailbox(email)
    .find((mail) => mail.subject.startsWith(subject))
    ?.text.match(/https?:\/\/\S+/)?.[0] as string;

describe.skipIf(!hasDatabase)('teammates', () => {
  it('join from the mailed link, once their address is confirmed', async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    const invited = await ann.call('/api/auth/organization/invite-member', {
      body: { email: bob.email, role: 'editor', organizationId: ann.workspaceId },
    });
    const { id } = await json(invited);
    expect(linkIn(bob.email, 'Join ')).toEndWith(`/join/${id}`);

    const look = () => bob.call(`/api/auth/organization/get-invitation?id=${id}`);
    const accept = () =>
      bob.call('/api/auth/organization/accept-invitation', { body: { invitationId: id } });
    const early = await look();
    expect(early.status).toBe(403);
    // The studio's join page reads this code.
    expect((await json(early)).code).toBe('EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION');
    expect((await accept()).status).toBe(403);

    const asked = await bob.call('/api/auth/send-verification-email', {
      body: { email: bob.email, callbackURL: `/join/${id}` },
    });
    expect(asked.status).toBe(200);
    const confirmed = await fetch(linkIn(bob.email, 'Confirm your email'), { redirect: 'manual' });
    expect(confirmed.headers.get('location')).toBe(`/join/${id}`);
    expect((await json(await look())).role).toBe('editor');
    expect((await accept()).status).toBe(200);
  });

  it('cannot be uninvited without two-factor where the workspace requires it', async () => {
    const ann = await signUp('Ann');
    const { id } = await json(
      await ann.call('/api/auth/organization/invite-member', {
        body: { email: 'x@example.com', role: 'viewer', organizationId: ann.workspaceId },
      }),
    );
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      await tx`update workspace_settings set require_two_factor = true`;
    });
    await sql.close();
    const cancelled = await ann.call('/api/auth/organization/cancel-invitation', {
      body: { invitationId: id },
    });
    expect(cancelled.status).toBe(403);
    expect((await json(cancelled)).code).toBe('TWO_FACTOR_REQUIRED');
  });
});
