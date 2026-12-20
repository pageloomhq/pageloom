// Suggestions (build item 5.9b, adr/0184): viewers suggest; content writers accept or reject;
// accepting saves the draft only while the draft is still the base revision; the author withdraws;
// strangers and API keys are refused; the audit log never holds the draft.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp, startApp } from '../../../test/helpers';

const fonts = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const draft = (terms: string): TemplateDocument =>
  build.template([build.section([build.paragraph(terms, { id: 'terms' })])], { fonts });
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function template(s: Session): Promise<string> {
  const response = await s.call(`${ws(s)}/templates`, {
    body: { name: 'Terms', template: draft('Pay within 30 days.') },
  });
  expect(response.status).toBe(201);
  return (await json(response)).id;
}

describe.skipIf(!hasDatabase)('suggestions', () => {
  it('lets a viewer suggest and an editor accept, reject or see it go stale', async () => {
    const ann = await signUp('Ann');
    const vic = await signUp('Vic');
    await addMember(ann, vic, 'viewer');
    const id = await template(ann);
    const base = `${ws(ann)}/templates/${id}/suggestions`;
    const suggest = (terms: string, baseRevision = 1) =>
      vic.call(base, { body: { template: draft(terms), baseRevision, summary: 'Shorter terms' } });

    // Nothing changed, a wrong base and a bad template are refused.
    expect((await suggest('Pay within 30 days.')).status).toBe(400);
    expect((await suggest('Pay within 14 days.', 7)).status).toBe(409);
    expect(
      (await vic.call(base, { body: { template: { nope: 1 }, baseRevision: 1, summary: 'x' } }))
        .status,
    ).toBe(422);

    const made = await suggest('Pay within 14 days.');
    expect(made.status).toBe(201);
    const first = await json(made);
    expect(first).toMatchObject({ status: 'open', stale: false, authorName: 'Vic' });

    // The detail shows what it changes.
    const detail = await json(await ann.call(`${ws(ann)}/suggestions/${first.id}`));
    expect(detail.changes).toEqual([
      {
        kind: 'changed',
        blockId: 'terms',
        t: 'paragraph',
        before: 'Pay within 30 days.',
        after: 'Pay within 14 days.',
      },
    ]);

    // A viewer may not decide; the editor accepts and the draft becomes the suggestion.
    expect(
      (await vic.call(`${ws(ann)}/suggestions/${first.id}/accept`, { method: 'POST' })).status,
    ).toBe(403);
    const accepted = await ann.call(`${ws(ann)}/suggestions/${first.id}/accept`, {
      method: 'POST',
    });
    expect(accepted.status).toBe(200);
    expect((await json(accepted)).status).toBe('accepted');
    const now = await json(await ann.call(`${ws(ann)}/templates/${id}`));
    expect(now.draftRevision ?? now.revision).toBe(2);
    expect(JSON.stringify(now.draft)).toContain('14 days');
    expect(
      (await ann.call(`${ws(ann)}/suggestions/${first.id}/accept`, { method: 'POST' })).status,
    ).toBe(409);

    // A suggestion made from revision 2 goes stale when the draft is saved again.
    const second = await json(await suggest('Pay within 7 days.', 2));
    const save = await ann.call(`${ws(ann)}/templates/${id}/draft`, {
      method: 'PUT',
      body: { template: draft('Pay on receipt.'), revision: 2 },
    });
    expect(save.status).toBe(200);
    const list = await json(await vic.call(base));
    expect(list.find((s: { id: string }) => s.id === second.id).stale).toBe(true);
    const stale = await ann.call(`${ws(ann)}/suggestions/${second.id}/accept`, { method: 'POST' });
    expect(stale.status).toBe(409);
    expect((await json(stale)).code).toBe('SUGGESTION_STALE');

    // Only the author withdraws; an editor rejects.
    expect(
      (await ann.call(`${ws(ann)}/suggestions/${second.id}`, { method: 'DELETE' })).status,
    ).toBe(403);
    expect(
      (await json(await vic.call(`${ws(ann)}/suggestions/${second.id}`, { method: 'DELETE' })))
        .status,
    ).toBe('withdrawn');
    const third = await json(await suggest('Pay in 10 days.', 3));
    const rejected = await ann.call(`${ws(ann)}/suggestions/${third.id}/reject`, {
      method: 'POST',
    });
    expect((await json(rejected)).status).toBe('rejected');

    const events = JSON.stringify(await json(await ann.call(`${ws(ann)}/audit-events`)));
    for (const action of [
      'suggestion.created',
      'suggestion.accepted',
      'suggestion.withdrawn',
      'suggestion.rejected',
    ]) {
      expect(events).toContain(action);
    }
    expect(events).not.toContain('14 days');
  });

  it('is closed to strangers and API keys', async () => {
    const ann = await signUp('Ann');
    const eve = await signUp('Eve');
    const id = await template(ann);
    const base = `${ws(ann)}/templates/${id}/suggestions`;
    expect((await eve.call(base)).status).toBe(404);
    expect(
      (await eve.call(base, { body: { template: draft('x'), baseRevision: 1, summary: 'x' } }))
        .status,
    ).toBe(404);
    const { key } = await json(
      await ann.call(`${ws(ann)}/api-keys`, { body: { name: 'Server', mode: 'test' } }),
    );
    const read = await fetch(`${startApp()}${base}`, {
      headers: { authorization: `Bearer ${key}` },
    });
    expect(read.status).toBe(403);
  });
});
