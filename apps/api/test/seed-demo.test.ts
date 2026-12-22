// The demo workspace (adr/0236): the seed runs against the real api, invite-only as in the beta, and
// a second run changes nothing.
import { afterEach, describe, expect, it } from 'bun:test';
import { seedDemo } from '../scripts/seed-demo';
import { signUpRule } from '../src/modules/invites/invites.service';
import { hasDatabase } from './env';
import { cookiesOf, json, PASSWORD, request, startApp } from './helpers';

afterEach(() => {
  signUpRule.mode = 'open';
});

describe.skipIf(!hasDatabase)('the demo seed', () => {
  it('fills a workspace once, with work in progress for each role', async () => {
    const options = {
      url: startApp(),
      databaseUrl: process.env.DATABASE_URL as string,
      name: `demo${Date.now()}`,
      password: PASSWORD,
    };
    signUpRule.mode = 'invite';
    const demo = await seedDemo(options);
    expect(demo.made).toBe(true);
    expect(await seedDemo(options)).toEqual({ ...demo, made: false });

    const signedIn = await request('/api/auth/sign-in/email', {
      body: { email: demo.emails[0], password: PASSWORD },
    });
    const cookie = cookiesOf(signedIn);
    const ws = `/v1/workspaces/${demo.workspaceId}`;
    const read = async (path: string) => json(await request(`${ws}${path}`, { cookie }));

    expect((await read('')).name).toBe('Harbour Studio');
    expect((await read('/members')).map((m: { role: string }) => m.role).sort()).toEqual([
      'editor',
      'owner',
      'viewer',
    ]);
    const templates = await read('/templates');
    expect(templates).toHaveLength(8);
    const named = (name: string) => templates.find((t: { name: string }) => t.name === name);
    const invoice = named('Client invoice');
    expect(invoice.environments.production).toBe(2);
    expect(await read(`/templates/${invoice.id}/comments`)).toHaveLength(2);
    const [suggestion] = await read(`/templates/${invoice.id}/suggestions`);
    expect(suggestion).toMatchObject({ status: 'open', stale: false });
    expect((await read(`/suggestions/${suggestion.id}`)).changes.length).toBeGreaterThan(0);
    const [waiting] = await read(`/templates/${named('Project quote').id}/publish-requests`);
    expect(waiting).toMatchObject({ status: 'open', required: 1 });
    expect((await read('/schedules'))[0].enabled).toBe(false);
    expect(await read('/signing-requests')).toHaveLength(1);

    let job = (await read('/jobs'))[0];
    for (let i = 0; i < 80 && !['succeeded', 'failed'].includes(job.status); i += 1) {
      await Bun.sleep(50);
      job = await read(`/jobs/${job.id}`);
    }
    expect(job).toMatchObject({ status: 'succeeded', records: 5 });
    expect((await read('/credits')).balance).toBeGreaterThan(5_000);
  }, 30_000);
});
