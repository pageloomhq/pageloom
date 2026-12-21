// Redaction on generation (adr/0216): `redact` hides the text marked with its labels.
import { describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { hasDatabase } from './env';
import { json, signUp } from './helpers';

const template = build.template(
  [
    build.section([
      build.paragraph([
        build.text('Name: '),
        build.field('name', { marks: { redact: 'pii', link: 'https://secret.example' } }),
      ]),
    ]),
  ],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
);
const latin1 = (bytes: ArrayBuffer) => new TextDecoder('latin1').decode(bytes);

describe.skipIf(!hasDatabase)('redaction', () => {
  it('hides marked text when asked, and refuses labels it cannot name', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    const created = await json(
      await ann.call(`${ws}/templates`, { body: { name: 'T', template } }),
    );
    await ann.call(`${ws}/templates/${created.id}/publish`, { method: 'POST' });
    const generate = (extra: object) =>
      ann.call(`${ws}/templates/${created.id}/generate`, {
        body: { version: 1, data: { name: 'Asha Rao' }, ...extra },
      });

    // What is drawn is checked with the plugins (packages/plugins/src/redaction.test.ts); here
    // the option reaches the engine.
    const shown = await generate({});
    expect(shown.status).toBe(200);
    const hidden = await generate({ redact: ['pii'] });
    expect(hidden.status).toBe(200);
    const [a, b] = [latin1(await shown.arrayBuffer()), latin1(await hidden.arrayBuffer())];
    expect(b).toStartWith('%PDF-');
    expect(b.length).toBeLessThan(a.length);
    // A label the template does not use changes nothing.
    const other = await generate({ redact: ['pay'] });
    expect(latin1(await other.arrayBuffer()).length).toBe(a.length);

    const bad = await generate({ redact: ['PII!'] });
    expect(bad.status).toBe(400);
  });
});
