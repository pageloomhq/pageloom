// Feedback from the studio (adr/0235): any member sends it, only platform staff read it.
import { describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { addMember, json, signUp } from '../../../test/helpers';

const note = {
  kind: 'problem',
  message: '  The ruler jumps when I zoom.  ',
  route: '/w/$workspaceId/templates/$templateId/edit',
  release: 'abc123',
};

describe.skipIf(!hasDatabase)('feedback', () => {
  it('goes from a member to staff, who mark it done', async () => {
    const ann = await signUp('Ann');
    const vic = await signUp('Vic');
    const root = await signUp('Root');
    await addMember(ann, vic, 'viewer');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    await sql`update "user" set role = 'admin' where id = ${root.userId}`;
    await sql.close();
    const path = `/v1/workspaces/${ann.workspaceId}/feedback`;

    // Viewers too; not people outside the workspace, and not an empty message.
    const sent = await vic.call(path, { body: note, headers: { 'user-agent': 'Test/1' } });
    expect(sent.status).toBeLessThan(300);
    const { id } = await json(sent);
    expect((await root.call(path, { body: note })).status).toBe(404);
    expect((await ann.call(path, { body: { ...note, message: '  ' } })).status).toBe(400);

    expect((await ann.call('/v1/admin/feedback')).status).toBe(403);
    const find = async (status: string) =>
      (await json(await root.call(`/v1/admin/feedback?status=${status}`))).find(
        (entry: { id: string }) => entry.id === id,
      );
    expect(await find('open')).toMatchObject({
      kind: 'problem',
      message: 'The ruler jumps when I zoom.',
      route: note.route,
      release: 'abc123',
      browser: 'Test/1',
      workspaceId: ann.workspaceId,
      userEmail: vic.email,
    });
    const change = { method: 'PATCH', body: { status: 'done' } };
    expect((await vic.call(`/v1/admin/feedback/${id}`, change)).status).toBe(403);
    expect((await json(await root.call(`/v1/admin/feedback/${id}`, change))).status).toBe('done');
    expect(await find('open')).toBeUndefined();
    expect(await find('done')).toBeDefined();
    const missing = await root.call(`/v1/admin/feedback/${Bun.randomUUIDv7()}`, change);
    expect(missing.status).toBe(404);
  });

  it('has a daily limit per person', async () => {
    const ann = await signUp('Ann');
    const path = `/v1/workspaces/${ann.workspaceId}/feedback`;
    const answers = await Promise.all(
      Array.from({ length: 31 }, () => ann.call(path, { body: note })),
    );
    expect(answers.filter((r) => r.status === 429)).toHaveLength(1);
  });
});
