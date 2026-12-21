// Embed sessions (build item 5.13b, adr/0194): a partner's server asks for a short-lived token; the
// token opens one template (and the fonts and assets the editor needs) and nothing else.
import { describe, expect, it } from 'bun:test';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp, startApp } from '../../../test/helpers';

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

/** A request with a bearer token, as the iframe makes it. */
const withToken = (token: string, path: string, init: { method?: string; body?: unknown } = {}) =>
  fetch(`${startApp()}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body !== undefined && { 'content-type': 'application/json' }),
    },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });

async function setUp() {
  const ann = await signUp('Ann');
  const made = await json(
    await ann.call(`${ws(ann)}/api-keys`, {
      body: { name: 'Partner', mode: 'test', scopes: ['read', 'templates'] },
    }),
  );
  const template = await json(await ann.call(`${ws(ann)}/templates`, { body: { name: 'Letter' } }));
  const other = await json(await ann.call(`${ws(ann)}/templates`, { body: { name: 'Other' } }));
  return { ann, key: made.key as string, template, other };
}

describe.skipIf(!hasDatabase)('embed sessions', () => {
  it('opens one template, with the fonts and assets the editor needs, and nothing else', async () => {
    const { ann, key, template, other } = await setUp();
    const created = await withToken(key, `${ws(ann)}/embed-sessions`, {
      body: {
        templateId: template.id,
        origin: 'https://app.partner.example',
        ttlSeconds: 600,
        theme: { accent: '#0f766e', radius: 4, hideBranding: true },
      },
    });
    expect(created.status).toBe(201);
    const session = await json(created);
    expect(session.token).toStartWith('pl_embed_');
    expect(session.url).toEndWith(
      `/embed/${ann.workspaceId}/${template.id}#token=${session.token}`,
    );
    const token = session.token as string;

    // The iframe reads its session.
    const current = await json(await withToken(token, `${ws(ann)}/embed-sessions/current`));
    expect(current).toMatchObject({
      id: session.id,
      templateId: template.id,
      origin: 'https://app.partner.example',
      theme: { accent: '#0f766e', radius: 4, hideBranding: true },
    });
    // Its template: read and save the draft.
    const detail = await json(await withToken(token, `${ws(ann)}/templates/${template.id}`));
    const saved = await withToken(token, `${ws(ann)}/templates/${template.id}/draft`, {
      method: 'PUT',
      body: { template: detail.draft, revision: detail.draftRevision },
    });
    expect(saved.status).toBe(200);
    for (const path of ['/fonts', '/assets', '/design-check']) {
      expect([path, (await withToken(token, `${ws(ann)}${path}`)).status]).toEqual([path, 200]);
    }
    // Past the guard: 200, or 503 when no font library is set up in this test run.
    expect([200, 503]).toContain((await withToken(token, `${ws(ann)}/fonts/library`)).status);
    // Nothing else: other templates, lists, keys, members, other sessions, the caller's workspaces.
    for (const path of [
      `${ws(ann)}/templates/${other.id}`,
      `${ws(ann)}/templates`,
      `${ws(ann)}/api-keys`,
      `${ws(ann)}/members`,
      `${ws(ann)}`,
      `${ws(ann)}/jobs`,
      `${ws(ann)}/audit-events`,
      '/v1/workspaces',
      '/v1/key',
    ]) {
      expect([path, (await withToken(token, path)).status]).toEqual([path, 404]);
    }
    expect((await withToken(token, `${ws(ann)}/templates`, { body: { name: 'New' } })).status).toBe(
      404,
    );
    expect(
      (
        await withToken(token, `${ws(ann)}/embed-sessions`, {
          body: { templateId: template.id, origin: 'https://evil.example' },
        })
      ).status,
    ).toBe(404);
    // Generating is not editing: the token has no generate scope.
    const generate = await withToken(token, `${ws(ann)}/templates/${template.id}/generate`, {
      body: { data: {} },
    });
    expect(generate.status).toBe(403);
    // Another workspace is refused by the tenant check.
    const bob = await signUp('Bob');
    expect((await withToken(token, `${ws(bob)}/fonts`)).status).toBe(403);
    // A browser session has no current embed session.
    expect((await ann.call(`${ws(ann)}/embed-sessions/current`)).status).toBe(404);

    // Ended: the token stops at once.
    const revoked = await ann.call(`${ws(ann)}/embed-sessions/${session.id}`, { method: 'DELETE' });
    expect(revoked.status).toBe(200);
    expect((await json(revoked)).revokedAt).toBeTruthy();
    expect((await withToken(token, `${ws(ann)}/templates/${template.id}`)).status).toBe(401);

    const events = await json(await ann.call(`${ws(ann)}/audit-events?targetType=embed_session`));
    const actions = (events.events ?? events.items ?? []).map((e: { action: string }) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining(['embed_session.created', 'embed_session.revoked']),
    );
  });

  it("shows an embed only its template's own assets, not the workspace library", async () => {
    const { ann, key, template } = await setUp();
    const corpus = new URL('../../../../worker/test-files/assets/', import.meta.url);
    const upload = async (headers: Record<string, string>, name: string) => {
      const form = new FormData();
      form.append('file', new File([await Bun.file(new URL(name, corpus)).arrayBuffer()], name));
      const response = await fetch(`${startApp()}${ws(ann)}/assets`, {
        method: 'POST',
        headers,
        body: form,
      });
      expect(response.status).toBe(201);
      return (await response.json()) as { id: string };
    };
    const member = { cookie: ann.cookie, origin: startApp() };
    const library = await upload(member, 'palette.png');
    const shared = await upload(member, 'plain.jpg');
    const session = await json(
      await withToken(key, `${ws(ann)}/embed-sessions`, {
        body: { templateId: template.id, origin: 'https://app.partner.example' },
      }),
    );
    const token = session.token as string;
    const listed = async () =>
      ((await json(await withToken(token, `${ws(ann)}/assets`))).assets as { id: string }[]).map(
        (a) => a.id,
      );
    expect(await listed()).toEqual([]);
    for (const path of [
      `/assets/${library.id}`,
      `/assets/${library.id}/content`,
      `/assets/${library.id}/content?variant=original`,
    ]) {
      expect([path, (await withToken(token, `${ws(ann)}${path}`)).status]).toEqual([path, 404]);
    }
    // Uploading through the embed: its own file, and a file the workspace already had (same bytes).
    const own = await upload({ authorization: `Bearer ${token}` }, 'progressive.jpg');
    const again = await upload({ authorization: `Bearer ${token}` }, 'plain.jpg');
    expect(again.id).toBe(shared.id);
    expect((await listed()).sort()).toEqual([own.id, shared.id].sort());
    expect((await withToken(token, `${ws(ann)}/assets/${own.id}/content`)).status).toBe(200);
    // Members still see the whole library.
    const all = (await json(await ann.call(`${ws(ann)}/assets`))).assets as { id: string }[];
    expect(all.map((a) => a.id)).toEqual(expect.arrayContaining([library.id, own.id, shared.id]));
  });

  it('refuses origins that are not a bare https origin, and templates of other workspaces', async () => {
    const { ann, template } = await setUp();
    for (const origin of [
      'http://app.partner.example',
      'https://app.partner.example/path',
      'https://user:pw@app.partner.example',
      'https://app.partner.example?x=1',
      'javascript:alert(1)',
    ]) {
      const response = await ann.call(`${ws(ann)}/embed-sessions`, {
        body: { templateId: template.id, origin },
      });
      expect([origin, response.status, (await json(response)).code]).toEqual([
        origin,
        422,
        'EMBED_ORIGIN_INVALID',
      ]);
    }
    const local = await ann.call(`${ws(ann)}/embed-sessions`, {
      body: { templateId: template.id, origin: 'http://localhost:3000' },
    });
    expect(local.status).toBe(201);
    const bob = await signUp('Bob');
    const theirs = await json(await bob.call(`${ws(bob)}/templates`, { body: { name: 'B' } }));
    const foreign = await ann.call(`${ws(ann)}/embed-sessions`, {
      body: { templateId: theirs.id, origin: 'https://app.partner.example' },
    });
    expect(foreign.status).toBe(404);
  });
});
