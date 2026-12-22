// Sign-in limits count the address temenos worked out, never one the client typed (adr/0238).
import { describe, expect, it } from 'bun:test';
import { auth } from '../src/auth/auth';
import { hasDatabase } from './env';
import { PASSWORD, signUp } from './helpers';

describe.skipIf(!hasDatabase)('auth client address', () => {
  it('ignores a typed X-Forwarded-For, for the session too', async () => {
    const ann = await signUp('Ann');
    const response = await fetch(`${process.env.BETTER_AUTH_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: process.env.BETTER_AUTH_URL as string,
        'x-forwarded-for': '203.0.113.9',
      },
      body: JSON.stringify({ email: ann.email, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    const context = await auth.$context;
    const sessions = await context.internalAdapter.listSessions(ann.userId);
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    for (const session of sessions) expect(session.ipAddress).not.toBe('203.0.113.9');
  });
});
