// The TypeScript SDK (build item 3.13, adr/0149) against the real api: a new developer's path from
// a test key to a PDF, a job and a typed error.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { Pageloom, PageloomError } from '@pageloom/sdk';
import { hasDatabase } from './env';
import { json, signUp, startApp } from './helpers';

const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);

describe.skipIf(!hasDatabase)('sdk', () => {
  it('creates, publishes, deploys, validates and generates with a test key', async () => {
    const ann = await signUp('Ann');
    const made = await ann.call(`/v1/workspaces/${ann.workspaceId}/api-keys`, {
      body: { name: 'SDK', mode: 'test', scopes: ['read', 'generate', 'templates', 'release'] },
    });
    expect(made.status).toBe(201);
    const { key } = await json(made);
    const pageloom = new Pageloom({
      apiKey: key,
      workspaceId: ann.workspaceId,
      baseUrl: startApp(),
    });

    const template = await pageloom.templates.create({ name: 'Invoice', template: invoice });
    const version = await pageloom.templates.publish(template.id);
    expect(version.number).toBe(1);
    const deployed = await pageloom.templates.deploy(template.id, 'production', 1);
    expect(deployed.environment).toBe('production');
    expect((await pageloom.templates.list()).map((t) => t.id)).toContain(template.id);

    const check = await pageloom.templates.validate(template.id, {
      environment: 'production',
      data: { number: 'A-1' },
      layout: true,
    });
    expect([check.ok, check.pages]).toEqual([true, 1]);

    const pdf = await pageloom.templates.generate(template.id, {
      environment: 'production',
      data: { number: 'A-1' },
      fileName: 'invoice-a1.pdf',
    });
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe('%PDF-');
    expect(pdf.fileName).toBe('invoice-a1.pdf');

    // A bundle of version 1 comes back as a new template of the same workspace.
    const bundle = await pageloom.templates.export(template.id, { version: 1 });
    expect([bundle[0], bundle[1]]).toEqual([0x50, 0x4b]);
    const copy = await pageloom.templates.importBundle('Invoice copy', bundle);
    expect([copy.name, copy.report.warnings]).toEqual(['Invoice copy', []]);

    // The guide's first PDF (docs/api/README.md, section 3), as written there.
    const guide = await pageloom.templates.create({
      name: 'Invoice',
      template: {
        kind: 'html',
        html: '<h1>Invoice {{number}}</h1><p>Total: {{total}}</p>',
        css: 'h1 { color: #1d4ed8 }',
      },
    });
    await pageloom.templates.publish(guide.id);
    await pageloom.templates.deploy(guide.id, 'production', 1);
    const first = await pageloom.templates.generate(guide.id, {
      environment: 'production',
      data: { number: 'A-001', total: '€ 120.00' },
      fileName: 'invoice-A-001.pdf',
    });
    expect(first.fileName).toBe('invoice-A-001.pdf');

    const html = await pageloom.html.render({
      document: { html: '<h1>{{title}}</h1>', css: 'h1 { font-size: 28pt }', page: { size: 'A4' } },
      data: { title: 'Hello' },
    });
    expect(new TextDecoder().decode(html.bytes.slice(0, 5))).toBe('%PDF-');

    const job = await pageloom.jobs.create({
      templateId: template.id,
      environment: 'production',
      output: 'zip',
      records: [{ number: '1' }, { number: '2' }],
      nameField: 'number',
    });
    const done = await pageloom.jobs.wait(job.id, { intervalMs: 100, timeoutMs: 60_000 });
    expect(done.status).toBe('succeeded');
    const zip = await pageloom.jobs.download(done);
    expect([zip[0], zip[1]]).toEqual([0x50, 0x4b]);

    const credits = await pageloom.credits.get();
    expect(typeof credits.balance).toBe('number');
  }, 90_000);

  it('throws typed errors with the problems listed', async () => {
    const bob = await signUp('Bob');
    const { key } = await json(
      await bob.call(`/v1/workspaces/${bob.workspaceId}/api-keys`, {
        body: { name: 'SDK', mode: 'test' },
      }),
    );
    const pageloom = new Pageloom({
      apiKey: key,
      workspaceId: bob.workspaceId,
      baseUrl: startApp(),
    });
    const missing = await pageloom.templates.get('nope').catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(PageloomError);
    expect((missing as PageloomError).status).toBe(404);
    expect((missing as PageloomError).requestId).toBeTruthy();

    const wrong = new Pageloom({
      apiKey: 'sk_test_wrong',
      workspaceId: bob.workspaceId,
      baseUrl: startApp(),
    });
    const refused = await wrong.credits.get().catch((e: unknown) => e);
    expect((refused as PageloomError).status).toBe(401);
  });
});
