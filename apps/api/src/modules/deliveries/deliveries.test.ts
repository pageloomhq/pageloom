// Delivery (build item 5.3, adr/0169): targets kept without their secrets, a job's file put in a
// stand-in S3 and mailed as a link (mail is mocked), unsubscribe, limits and failures. On a real
// port against PostgreSQL as the app role; jobs run in this process.
import { afterAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { mockMailbox } from '../../common/delivery/mock-mail';
import { composeMail } from './deliveries.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  fonts,
);

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

// A stand-in S3: keeps what is put, refuses a bucket named `denied`, fails `flaky` with a 503.
const objects = new Map<string, { bytes: Uint8Array; type: string | null; auth: string | null }>();
const s3 = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    if (path.startsWith('/denied/')) {
      return new Response(
        '<?xml version="1.0"?><Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>',
        { status: 403 },
      );
    }
    if (path.startsWith('/flaky/')) return new Response('', { status: 503 });
    objects.set(path, {
      bytes: new Uint8Array(await req.arrayBuffer()),
      type: req.headers.get('content-type'),
      auth: req.headers.get('authorization'),
    });
    return new Response('', { status: 200, headers: { etag: '"x"' } });
  },
});
afterAll(() => s3.stop(true));

const bucket = (name: string, prefix = 'out/{date}/') => ({
  kind: 's3',
  endpoint: `http://127.0.0.1:${s3.port}`,
  region: 'eu-test-1',
  bucket: name,
  prefix,
  accessKeyId: 'AKIDTEST',
  secretAccessKey: 'very-secret-key',
  pathStyle: true,
});

async function published(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

async function target(s: Session, name: string, settings: unknown) {
  const r = await s.call(`${ws(s)}/delivery-targets`, { body: { name, settings } });
  expect(r.status).toBe(201);
  return json(r);
}

async function settled(s: Session, jobId: string) {
  const end = Date.now() + 8_000;
  for (;;) {
    const list = await json(await s.call(`${ws(s)}/jobs/${jobId}/deliveries`));
    if (
      (list.length > 0 && list.every((d: { status: string }) => d.status !== 'queued')) ||
      Date.now() > end
    ) {
      return list;
    }
    await Bun.sleep(100);
  }
}

describe('delivery mail', () => {
  it('has a text and an HTML part, escapes the workspace and offers unsubscribing', () => {
    const { text, html } = composeMail({
      workspace: 'Ann <&> Co',
      subject: 's',
      message: 'Hello\n\nThe March invoices.',
      file: 'march.zip',
      fileSize: 2_500_000,
      link: 'https://api.example/v1/public/downloads/abc',
      expiresAt: new Date('2027-01-20T00:00:00Z'),
      unsubscribe: 'https://studio.example/unsubscribe/xyz',
    });
    expect(text).toContain(
      'Download march.zip (2.4 MB): https://api.example/v1/public/downloads/abc',
    );
    expect(text).toContain('The link works until 2027-01-20.');
    expect(text).toContain('To stop these emails: https://studio.example/unsubscribe/xyz');
    expect(html).toContain('Ann &#60;&#38;&#62; Co');
    expect(html).not.toContain('<&>');
    expect(html).toContain('<p>Hello</p><p>The March invoices.</p>');
  });
});

describe.skipIf(!hasDatabase)('delivery targets', () => {
  it('keeps settings without the secret, checks them, and is for owners and admins', async () => {
    const s = await signUp('Dee');
    const made = await target(s, 'Archive', bucket('docs'));
    expect(made).toMatchObject({ kind: 's3', enabled: true, lastError: null });
    expect(made.settings).toMatchObject({ bucket: 'docs', prefix: 'out/{date}/', pathStyle: true });
    expect(JSON.stringify(made)).not.toContain('very-secret-key');
    // A change that leaves the secret out keeps it.
    const { secretAccessKey: _s, ...withoutSecret } = bucket('docs', 'kept/');
    const changed = await json(
      await s.call(`${ws(s)}/delivery-targets/${made.id}`, {
        method: 'PATCH',
        body: { settings: withoutSecret },
      }),
    );
    expect(changed.settings.prefix).toBe('kept/');
    const tested = await json(
      await s.call(`${ws(s)}/delivery-targets/${made.id}/test`, { method: 'POST' }),
    );
    expect(tested).toMatchObject({ ok: true, detail: { key: 'kept/pageloom-test.txt' } });
    const put = objects.get('/docs/kept/pageloom-test.txt');
    expect(put?.auth).toContain('Credential=AKIDTEST/');
    expect(put?.auth).toContain('/eu-test-1/s3/aws4_request');
    for (const [settings, code] of [
      [{ ...bucket('docs'), endpoint: 'ftp://example.com' }, 'TARGET_INVALID'],
      [{ ...bucket('docs'), endpoint: `http://127.0.0.1:${s3.port}/path` }, 'TARGET_INVALID'],
      [{ kind: 'email', to: ['not-an-address'] }, 'VALIDATION_FAILED'],
      [{ kind: 'email', to: [] }, 'VALIDATION_FAILED'],
    ] as const) {
      const r = await s.call(`${ws(s)}/delivery-targets`, { body: { name: 'Bad', settings } });
      expect((await json(r)).code).toBe(code);
    }
    const ed = await signUp('Ed');
    await addMember(s, ed, 'editor');
    const editor = { ...ed, workspaceId: s.workspaceId };
    expect((await editor.call(`${ws(s)}/delivery-targets`)).status).toBe(200);
    expect(
      (
        await editor.call(`${ws(s)}/delivery-targets`, {
          body: { name: 'Mine', settings: { kind: 'email', to: ['a@example.com'] } },
        })
      ).status,
    ).toBe(403);
    const stranger = { ...(await signUp('Sam')), workspaceId: s.workspaceId };
    expect((await stranger.call(`${ws(s)}/delivery-targets`)).status).toBe(404);
  });

  it('puts a finished job in a bucket and mails a link that leads to the file', async () => {
    const s = await signUp('Joe');
    const templateId = await published(s);
    const box = await target(s, 'Bucket', bucket('docs'));
    const to = `pay-${crypto.randomUUID()}@example.com`;
    const list = await target(s, 'Accounts', {
      kind: 'email',
      to: [to],
      subject: '{file}: {template} from {workspace}',
      message: 'Here are this month’s invoices.',
      replyTo: 'joe@example.com',
    });
    expect(
      (
        await s.call(`${ws(s)}/jobs`, {
          body: {
            templateId,
            version: 1,
            output: 'zip',
            records: [{ number: 1 }],
            deliverTo: ['nope'],
          },
        })
      ).status,
    ).toBe(404);
    const started = await json(
      await s.call(`${ws(s)}/jobs`, {
        body: {
          templateId,
          version: 1,
          output: 'zip',
          records: [{ number: 'A-1' }, { number: 'A-2' }],
          fileName: 'march',
          deliverTo: [box.id, list.id],
        },
      }),
    );
    expect(started.deliverTo).toEqual([box.id, list.id]);
    const deliveries = await settled(s, started.id);
    expect(deliveries.map((d: { status: string }) => d.status)).toEqual(['sent', 'sent']);
    const day = new Date().toISOString().slice(0, 10);
    const object = objects.get(`/docs/out/${day}/march.zip`);
    expect(object?.type).toBe('application/zip');
    expect(object?.bytes.byteLength).toBeGreaterThan(100);
    const [mail] = mockMailbox(to);
    expect(mail?.subject).toStartWith('march.zip: Invoice from ');
    expect(mail?.replyTo).toBe('joe@example.com');
    expect(mail?.from).toContain('<documents@pageloom.localhost>');
    expect(mail?.text).toContain('Here are this month’s invoices.');
    const link = /Download march\.zip \([^)]+\): (\S+)/.exec(mail?.text ?? '')?.[1] as string;
    expect(link).toStartWith(`${process.env.BETTER_AUTH_URL}/v1/public/downloads/`);
    const followed = await fetch(link, { redirect: 'manual' });
    expect(followed.status).toBe(302);
    const file = await fetch(new URL(followed.headers.get('location') as string, link));
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(object?.bytes ?? []))).toBe(
      true,
    );
    // A forged or changed token leads nowhere.
    const changed = `${link.slice(0, -1)}${link.endsWith('A') ? 'B' : 'A'}`;
    expect((await fetch(changed, { redirect: 'manual' })).status).toBe(404);
  }, 30_000);

  it('stops mail to an address that unsubscribed, and records refusals and the store’s errors', async () => {
    const s = await signUp('Una');
    const templateId = await published(s);
    const to = `stop-${crypto.randomUUID()}@example.com`;
    const list = await target(s, 'One', { kind: 'email', to: [to] });
    const tested = await json(
      await s.call(`${ws(s)}/delivery-targets/${list.id}/test`, { method: 'POST' }),
    );
    expect(tested).toMatchObject({ ok: true, detail: { recipients: 1 } });
    const [test] = mockMailbox(to);
    const unsubscribe = /To stop these emails: \S+\/unsubscribe\/(\S+)/.exec(test?.text ?? '')?.[1];
    const base = `${process.env.BETTER_AUTH_URL}/v1/public/unsubscribe/${unsubscribe}`;
    expect(await json(await fetch(base))).toMatchObject({ email: to });
    for (let i = 0; i < 2; i += 1) expect((await fetch(base, { method: 'POST' })).status).toBe(200);
    const denied = await target(s, 'Denied', bucket('denied'));
    const started = await json(
      await s.call(`${ws(s)}/jobs`, {
        body: {
          templateId,
          version: 1,
          output: 'merged',
          records: [{ number: 'B-1' }],
          deliverTo: [list.id, denied.id],
        },
      }),
    );
    const deliveries = await settled(s, started.id);
    const by = (kind: string) => deliveries.find((d: { kind: string }) => d.kind === kind);
    expect(by('email')).toMatchObject({ status: 'failed', error: { code: 'NO_RECIPIENTS' } });
    expect(by('s3')).toMatchObject({
      status: 'failed',
      error: { code: 'AccessDenied' },
      attempts: 1,
    });
    expect(mockMailbox(to)).toHaveLength(1);
    const after = await json(await s.call(`${ws(s)}/delivery-targets/${denied.id}`));
    expect(after.lastError).toMatchObject({ code: 'AccessDenied' });
  }, 30_000);
});
