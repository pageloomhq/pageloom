// Beta invites (adr/0234): staff invite addresses, and with SIGN_UP=invite an account is only made
// with an open invite's link and the address it was sent to.
import { afterEach, describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { json, PASSWORD, request, type Session, signUp, uniqueEmail } from '../../../test/helpers';
import { mockMailbox } from '../../common/delivery/mock-mail';
import { inviteStatus, signUpRule } from './invites.service';

afterEach(() => {
  signUpRule.mode = 'open';
});

async function run(query: (sql: SQL) => Promise<unknown>) {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await query(sql);
  await sql.close();
}

async function staff(): Promise<Session> {
  const root = await signUp('Root');
  await run((sql) => sql`update "user" set role = 'admin' where id = ${root.userId}`);
  return root;
}

const invite = async (root: Session, emails: string[], note?: string) =>
  json(await root.call('/v1/admin/invites', { body: { emails, ...(note && { note }) } }));
const tokenOf = (link: string) => new URL(link).searchParams.get('invite') as string;
const join = (email: string, token?: string) =>
  request('/api/auth/sign-up/email', {
    body: { name: 'Bea', email, password: PASSWORD },
    ...(token && { headers: { 'x-pageloom-invite': token } }),
  });

describe('inviteStatus', () => {
  const now = new Date('2026-12-22T00:00:00Z');
  const row = { acceptedAt: null, revokedAt: null, expiresAt: new Date('2026-12-23T00:00:00Z') };
  it('reads the state from the dates', () => {
    expect(inviteStatus(row, now)).toBe('pending');
    expect(inviteStatus({ ...row, expiresAt: now }, now)).toBe('expired');
    expect(inviteStatus({ ...row, revokedAt: now }, now)).toBe('revoked');
    expect(inviteStatus({ ...row, revokedAt: now, acceptedAt: now }, now)).toBe('accepted');
  });
});

describe.skipIf(!hasDatabase)('beta invites', () => {
  it('are for platform admins only', async () => {
    const ann = await signUp('Ann');
    expect((await ann.call('/v1/admin/invites')).status).toBe(403);
    const made = await ann.call('/v1/admin/invites', { body: { emails: ['x@example.com'] } });
    expect(made.status).toBe(403);
  });

  it('mails a link that makes one account, for its own address', async () => {
    const root = await staff();
    const email = uniqueEmail('Bea');
    const made = await invite(root, [email.toUpperCase(), email], 'met at a meetup');
    expect(made.skipped).toEqual([]);
    expect(made.sent).toHaveLength(1);
    const [{ link, mailed, invite: row }] = made.sent;
    expect(mailed).toBe(true);
    expect(row).toMatchObject({ email, note: 'met at a meetup', status: 'pending' });
    const token = tokenOf(link);
    expect(mockMailbox(email)[0]?.text).toContain(link);

    signUpRule.mode = 'invite';
    expect(await json(await request('/v1/public/sign-up'))).toEqual({ mode: 'invite' });
    expect((await json(await request(`/v1/public/sign-up/invites/${token}`))).email).toBe(email);

    const without = await join(email);
    expect(without.status).toBe(403);
    expect((await json(without)).code).toBe('INVITE_REQUIRED');
    expect((await join(uniqueEmail('Other'), token)).status).toBe(403);
    expect((await join(email, 'pb_wrong')).status).toBe(403);
    expect((await join(email, token)).status).toBe(200);

    // Used: the link opens nothing more, and the list says so.
    expect((await request(`/v1/public/sign-up/invites/${token}`)).status).toBe(404);
    const list = await json(await root.call('/v1/admin/invites'));
    const used = list.find((i: { id: string }) => i.id === row.id);
    expect(used.status).toBe('accepted');
    expect(JSON.stringify(list)).not.toContain(token);
    expect((await root.call(`/v1/admin/invites/${row.id}/resend`, { body: {} })).status).toBe(409);
    expect((await root.call(`/v1/admin/invites/${row.id}`, { method: 'DELETE' })).status).toBe(409);
    expect((await invite(root, [email])).skipped).toEqual([{ email, reason: 'has_account' }]);
  });

  it('stop working once replaced, revoked or expired, and can be opened again', async () => {
    const root = await staff();
    const email = uniqueEmail('Cy');
    const { sent } = await invite(root, [email]);
    const { id } = sent[0].invite;
    const first = tokenOf(sent[0].link);
    expect((await invite(root, [email])).skipped).toEqual([{ email, reason: 'already_invited' }]);

    const again = await json(await root.call(`/v1/admin/invites/${id}/resend`, { body: {} }));
    const second = tokenOf(again.link);
    signUpRule.mode = 'invite';
    expect((await join(email, first)).status).toBe(403);

    const revoked = await json(await root.call(`/v1/admin/invites/${id}`, { method: 'DELETE' }));
    expect(revoked.status).toBe('revoked');
    expect((await join(email, second)).status).toBe(403);

    const reopened = await invite(root, [email]);
    expect(reopened.sent[0].invite.id).toBe(id);
    const third = tokenOf(reopened.sent[0].link);
    await run((sql) => sql`update beta_invite set expires_at = now() where id = ${id}`);
    expect((await join(email, third)).status).toBe(403);
    const missing = await root.call(`/v1/admin/invites/${Bun.randomUUIDv7()}`, {
      method: 'DELETE',
    });
    expect(missing.status).toBe(404);
  });

  it('leave sign-up alone while it is open', async () => {
    expect(await json(await request('/v1/public/sign-up'))).toEqual({ mode: 'open' });
    expect((await join(uniqueEmail('Dee'))).status).toBe(200);
  });
});
