// Comments (build item 5.9a, adr/0183): any member comments, viewers too; API keys never; only the
// author edits or deletes; a thread is resolved by its author or an editor; replies take the
// thread's anchor; strangers get 404; the audit log never holds the text.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp, startApp } from '../../../test/helpers';

const draft: TemplateDocument = build.template(
  [build.section([build.paragraph('Pay within 30 days.', { id: 'terms' })])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
);
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function template(s: Session): Promise<string> {
  const response = await s.call(`${ws(s)}/templates`, { body: { name: 'Terms', template: draft } });
  expect(response.status).toBe(201);
  return (await json(response)).id;
}

describe.skipIf(!hasDatabase)('comments', () => {
  it('threads, replies, edits, deletes and resolves with the right people', async () => {
    const ann = await signUp('Ann');
    const vic = await signUp('Vic');
    const ed = await signUp('Ed');
    await addMember(ann, vic, 'viewer');
    await addMember(ann, ed, 'editor');
    const id = await template(ann);
    const base = `${ws(ann)}/templates/${id}/comments`;

    // A viewer starts a thread on a range of the terms.
    const started = await vic.call(base, {
      body: { body: 'Is 30 days right?', blockId: 'terms', start: 9, end: 16, quote: '30 days' },
    });
    expect(started.status).toBe(201);
    const thread = await json(started);
    expect(thread).toMatchObject({ threadId: null, blockId: 'terms', start: 9, end: 16 });
    expect(thread.authorName).toBe('Vic');

    // A reply takes the thread's anchor, whatever it sends.
    const reply = await json(
      await ann.call(base, { body: { body: 'Make it 14.', threadId: thread.id, blockId: 'x' } }),
    );
    expect(reply).toMatchObject({ threadId: thread.id, blockId: 'terms', start: 9, quote: null });

    // Bad anchors and replies to replies are refused.
    expect((await ann.call(base, { body: { body: 'x', start: 1 } })).status).toBe(400);
    expect(
      (await ann.call(base, { body: { body: 'x', blockId: 'b', start: 5, end: 2 } })).status,
    ).toBe(400);
    expect((await ann.call(base, { body: { body: 'x', threadId: reply.id } })).status).toBe(400);
    expect((await ann.call(base, { body: { body: '' } })).status).toBe(400);

    // Only the author edits or deletes.
    const edit = (s: Session, c: string, body: string) =>
      s.call(`${ws(ann)}/comments/${c}`, { method: 'PATCH', body: { body } });
    expect((await edit(ann, thread.id, 'Hijack')).status).toBe(403);
    const edited = await json(await edit(vic, thread.id, 'Is 30 days right for us?'));
    expect(edited.editedAt).not.toBeNull();
    expect((await ann.call(`${ws(ann)}/comments/${thread.id}`, { method: 'DELETE' })).status).toBe(
      403,
    );

    // The thread's author or an editor resolves; a viewer who did not start it may not.
    const resolve = (s: Session, c: string, resolved: boolean) =>
      s.call(`${ws(ann)}/comments/${c}/resolve`, { body: { resolved } });
    const other = await json(await ed.call(base, { body: { body: 'Whole template note' } }));
    expect((await resolve(vic, other.id, true)).status).toBe(403);
    expect((await resolve(vic, reply.id, true)).status).toBe(400);
    const done = await json(await resolve(vic, thread.id, true));
    expect(done.resolvedBy).toBe(vic.userId);
    expect((await json(await resolve(ed, thread.id, false))).resolvedAt).toBeNull();
    expect((await resolve(ed, other.id, true)).status).toBe(200);

    // Deleting keeps the row, empties it, and leaves the reply in place.
    const gone = await json(
      await vic.call(`${ws(ann)}/comments/${thread.id}`, { method: 'DELETE' }),
    );
    expect(gone).toMatchObject({ body: '' });
    expect((await edit(vic, thread.id, 'back')).status).toBe(404);
    const list = await json(await vic.call(base));
    expect(list.map((c: { id: string }) => c.id)).toEqual([thread.id, reply.id, other.id]);
    expect(list[0].body).toBe('');

    // The audit log says who did what, never the text.
    const events = await json(await ann.call(`${ws(ann)}/audit-events`));
    const actions = events.events.map((e: { action: string }) => e.action);
    for (const action of [
      'comment.created',
      'comment.replied',
      'comment.edited',
      'comment.resolved',
      'comment.reopened',
      'comment.deleted',
    ]) {
      expect(actions).toContain(action);
    }
    expect(JSON.stringify(events)).not.toContain('30 days');
  });

  it('is closed to strangers, other workspaces and API keys', async () => {
    const ann = await signUp('Ann');
    const eve = await signUp('Eve');
    const id = await template(ann);
    const base = `${ws(ann)}/templates/${id}/comments`;
    const mine = await json(await ann.call(base, { body: { body: 'Note' } }));

    expect((await eve.call(base)).status).toBe(404);
    expect((await eve.call(base, { body: { body: 'Hi' } })).status).toBe(404);
    // Eve's own workspace cannot reach Ann's template or comment.
    expect((await eve.call(`${ws(eve)}/templates/${id}/comments`)).status).toBe(404);
    expect(
      (await eve.call(`${ws(eve)}/comments/${mine.id}`, { method: 'PATCH', body: { body: 'x' } }))
        .status,
    ).toBe(404);

    const made = await ann.call(`${ws(ann)}/api-keys`, { body: { name: 'Server', mode: 'test' } });
    expect(made.status).toBe(201);
    const { key } = await json(made);
    const read = await fetch(`${startApp()}${base}`, {
      headers: { authorization: `Bearer ${key}` },
    });
    expect(read.status).toBe(403);
    expect((await json(read)).code).toBe('MISSING_SCOPE');
  });
});
