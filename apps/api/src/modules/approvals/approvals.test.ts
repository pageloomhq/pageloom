// Approvals (build item 5.10a, adr/0185): a template with a rule publishes only with an approved
// request for the draft as it is; the person who asked cannot approve; named approvers only; a
// rejection closes the request; saving the draft makes it stale; owners and admins set the rule.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';

const fonts = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const draft = (text: string): TemplateDocument =>
  build.template([build.section([build.paragraph(text, { id: 'p' })])], { fonts });
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

describe.skipIf(!hasDatabase)('approvals', () => {
  it('gates publishing behind approved review of the draft as it is', async () => {
    const ann = await signUp('Ann');
    const ed = await signUp('Ed');
    const bea = await signUp('Bea');
    const vic = await signUp('Vic');
    await addMember(ann, ed, 'editor');
    await addMember(ann, bea, 'editor');
    await addMember(ann, vic, 'viewer');
    const made = await ann.call(`${ws(ann)}/templates`, {
      body: { name: 'Policy', template: draft('First') },
    });
    const id = (await json(made)).id;
    const tpl = `${ws(ann)}/templates/${id}`;
    const publish = (s: Session) => s.call(`${tpl}/publish`, { method: 'POST' });

    // No rule: requests are refused, publishing works.
    expect((await ed.call(`${tpl}/publish-requests`, { body: {} })).status).toBe(400);

    // Only owners and admins set the rule; approvers must be members.
    expect(
      (await ed.call(`${tpl}/approvals`, { method: 'PUT', body: { required: 1, approvers: [] } }))
        .status,
    ).toBe(403);
    expect(
      (
        await ann.call(`${tpl}/approvals`, {
          method: 'PUT',
          body: { required: 1, approvers: ['nobody'] },
        })
      ).status,
    ).toBe(400);
    // A viewer cannot be an approver.
    const viewerRule = await ann.call(`${tpl}/approvals`, {
      method: 'PUT',
      body: { required: 1, approvers: [vic.userId] },
    });
    expect(viewerRule.status).toBe(400);
    expect((await json(viewerRule)).code).toBe('APPROVER_CANNOT_EDIT');
    const rule = await ann.call(`${tpl}/approvals`, {
      method: 'PUT',
      body: { required: 1, approvers: [bea.userId] },
    });
    expect(await json(rule)).toEqual({ required: 1, approvers: [bea.userId] });

    // Publishing now needs an approved request.
    const refused = await publish(ann);
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe('APPROVAL_REQUIRED');

    expect((await vic.call(`${tpl}/publish-requests`, { body: {} })).status).toBe(403);
    const asked = await ed.call(`${tpl}/publish-requests`, { body: { note: 'Ready' } });
    expect(asked.status).toBe(201);
    const request = await json(asked);
    expect(request).toMatchObject({ status: 'open', revision: 1, required: 1, stale: false });
    expect((await ed.call(`${tpl}/publish-requests`, { body: {} })).status).toBe(409);

    const review = (s: Session, decision: string) =>
      s.call(`${ws(ann)}/publish-requests/${request.id}/reviews`, { body: { decision } });
    // Ann may write content but is not a named approver; Ed asked; Vic is a viewer.
    expect((await review(ann, 'approve')).status).toBe(403);
    expect((await review(ed, 'approve')).status).toBe(403);
    expect((await review(vic, 'approve')).status).toBe(403);
    const approved = await json(await review(bea, 'approve'));
    expect(approved.status).toBe('approved');
    expect(approved.reviews).toHaveLength(1);
    expect(approved.reviews[0]).toMatchObject({ reviewerName: 'Bea', decision: 'approve' });

    const published = await publish(ed);
    expect(published.status).toBe(201);
    const list = await json(await ed.call(`${tpl}/publish-requests`));
    expect(list[0]).toMatchObject({ status: 'published', version: 1 });

    // Saving the draft needs a new request; a rejection closes it.
    const saved = await ed.call(`${tpl}/draft`, {
      method: 'PUT',
      body: { template: draft('Second'), revision: 1 },
    });
    expect(saved.status).toBe(200);
    expect((await publish(ed)).status).toBe(409);
    const second = await json(await ed.call(`${tpl}/publish-requests`, { body: {} }));
    const rejected = await json(
      await bea.call(`${ws(ann)}/publish-requests/${second.id}/reviews`, {
        body: { decision: 'reject', comment: 'Wrong wording' },
      }),
    );
    expect(rejected.status).toBe('rejected');
    expect((await publish(ed)).status).toBe(409);

    // A request goes stale when the draft changes; its author may withdraw it.
    const third = await json(await ed.call(`${tpl}/publish-requests`, { body: {} }));
    await ed.call(`${tpl}/draft`, {
      method: 'PUT',
      body: { template: draft('Third'), revision: 2 },
    });
    const stale = await bea.call(`${ws(ann)}/publish-requests/${third.id}/reviews`, {
      body: { decision: 'approve' },
    });
    expect((await json(stale)).code).toBe('REQUEST_STALE');
    expect(
      (await bea.call(`${ws(ann)}/publish-requests/${third.id}`, { method: 'DELETE' })).status,
    ).toBe(403);
    expect(
      (await json(await ed.call(`${ws(ann)}/publish-requests/${third.id}`, { method: 'DELETE' })))
        .status,
    ).toBe('withdrawn');

    // Turning the rule off lets publishing go ahead without review.
    await ann.call(`${tpl}/approvals`, { method: 'PUT', body: { required: 0, approvers: [] } });
    expect((await publish(ed)).status).toBe(201);
  });
});
