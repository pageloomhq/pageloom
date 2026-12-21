// E-signature requests (adr/0222): signers in turn get their links by mail as they are asked, sign by
// typing or drawing, and the signed document ends with a signing record; the document is charged
// once; declining closes the request; tokens are stored hashed and other workspaces see nothing.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp, startApp } from '../../../test/helpers';
import { mockMailbox } from '../../common/delivery/mock-mail';
import { signatureFields } from './signing.service';

const contract: TemplateDocument = {
  ...build.template(
    [
      build.section([
        build.heading(1, [build.text('Contract with '), build.field('client')]),
        { id: 'buyer', t: 'signature', field: 'sign.buyer' } as never,
        { id: 'seller', t: 'signature', field: 'sign.seller' } as never,
      ]),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
  ),
  dataSchema: {
    type: 'object',
    required: ['client'],
    properties: { client: { type: 'string', minLength: 1 } },
  },
} as TemplateDocument;

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

function anyone(path: string, body?: unknown) {
  return fetch(`${startApp()}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

async function deployed(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Contract', template: contract } }),
  );
  await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' });
  await s.call(`${ws(s)}/templates/${created.id}/environments/production`, {
    method: 'PUT',
    body: { version: 1 },
  });
  return created.id;
}

const balance = async (s: Session) => (await json(await s.call(`${ws(s)}/credits`))).balance;
const tokenIn = (text: string | undefined) => /\/s\/(ps_[A-Za-z0-9_-]+)/.exec(text ?? '')?.[1];

describe('signature fields', () => {
  it('finds the signature blocks wherever they stand', () => {
    expect([...signatureFields(contract)]).toEqual(['sign.buyer', 'sign.seller']);
  });
});

describe.skipIf(!hasDatabase)('e-signature', () => {
  it('asks signers in turn, keeps their signatures and ends with a signing record', async () => {
    const ann = await signUp('Ann');
    const templateId = await deployed(ann);
    const buyer = `buyer-${Bun.randomUUIDv7()}@example.com`;
    const seller = `seller-${Bun.randomUUIDv7()}@example.com`;
    const url = `${ws(ann)}/templates/${templateId}/signing-requests`;

    // Signers must match the signature blocks; refused before anything is charged.
    const before = await balance(ann);
    const wrong = await ann.call(url, {
      body: {
        name: 'Lease',
        data: { client: 'Ada' },
        signers: [{ name: 'Bo', email: buyer, fields: ['sign.nobody'] }],
      },
    });
    expect(wrong.status).toBe(422);
    expect((await json(wrong)).code).toBe('SIGNERS_INVALID');
    const invalid = await ann.call(url, {
      body: {
        name: 'Lease',
        data: { client: '' },
        signers: [{ name: 'Bo', email: buyer, fields: ['sign.buyer'] }],
      },
    });
    expect((await json(invalid)).code).toBe('DATA_INVALID');
    expect(await balance(ann)).toBe(before);

    const made = await ann.call(url, {
      body: {
        name: 'Lease',
        data: { client: 'Ada' },
        signers: [
          { name: 'Bo Buyer', email: buyer, fields: ['sign.buyer'] },
          { name: 'Sam Seller', email: seller, fields: ['sign.seller'] },
        ],
      },
    });
    expect(made.status).toBe(201);
    const request = await json(made);
    expect(request).toMatchObject({
      status: 'pending',
      order: 'sequential',
      mode: 'live',
      pages: 1,
    });
    expect(request.signers.map((s: { status: string }) => s.status)).toEqual(['asked', 'waiting']);
    expect(request.links).toHaveLength(1);
    // Charged once, for the page.
    expect(await balance(ann)).toBe(before - 1);

    // The first signer's mail carries their link; the second has none yet.
    const first = tokenIn(mockMailbox(buyer)[0]?.text);
    expect(first).toBe(request.links[0].token);
    expect(mockMailbox(seller)).toHaveLength(0);

    const page = await json(await anyone(`/v1/public/signing/${first}`));
    expect(page).toMatchObject({
      name: 'Lease',
      signer: { name: 'Bo Buyer', fields: ['sign.buyer'], status: 'asked' },
      status: 'pending',
      test: false,
    });
    expect(JSON.stringify(page)).not.toContain(seller);
    const preview = await anyone(`/v1/public/signing/${first}/pdf`);
    expect(preview.headers.get('content-type')).toBe('application/pdf');

    // No consent, or neither a typed name nor strokes: refused.
    expect((await anyone(`/v1/public/signing/${first}/sign`, { typed: 'Bo' })).status).toBe(400);
    expect((await anyone(`/v1/public/signing/${first}/sign`, { consent: true })).status).toBe(400);
    const signed = await anyone(`/v1/public/signing/${first}/sign`, {
      typed: 'Bo Buyer',
      consent: true,
    });
    expect(signed.status).toBe(200);
    expect((await json(signed)).signer.status).toBe('signed');
    // Signing twice is refused.
    expect(
      (await anyone(`/v1/public/signing/${first}/sign`, { typed: 'Bo', consent: true })).status,
    ).toBe(409);

    // Now the seller is asked, and draws.
    const second = tokenIn(mockMailbox(seller)[0]?.text);
    expect(second).toBeDefined();
    const drawn = await anyone(`/v1/public/signing/${second}/sign`, {
      strokes: [[0.1, 0.5, 0.5, 0.2, 0.9, 0.6]],
      consent: true,
    });
    expect((await json(drawn)).status).toBe('completed');

    const done = await json(await ann.call(`${ws(ann)}/signing-requests/${request.id}`));
    expect(done.status).toBe('completed');
    expect(done.signers.map((s: { status: string }) => s.status)).toEqual(['signed', 'signed']);
    const pdf = await ann.call(`${ws(ann)}/signing-requests/${request.id}/pdf`);
    expect(pdf.headers.get('x-pageloom-pages')).toBe('1');
    const text = new TextDecoder('latin1').decode(new Uint8Array(await pdf.arrayBuffer()));
    expect(text.startsWith('%PDF-')).toBe(true);
    // The record page follows the document's own page; showing it is not charged.
    expect(text.match(/\/Type\s*\/Page\b/g)?.length).toBe(2);
    expect(await balance(ann)).toBe(before - 1);

    // Another workspace sees nothing.
    const eve = await signUp('Eve');
    expect((await eve.call(`/v1/workspaces/${ann.workspaceId}/signing-requests`)).status).toBe(404);
  });

  it('asks everyone at once in parallel, and a decline closes the request', async () => {
    const ann = await signUp('Ann');
    const templateId = await deployed(ann);
    const made = await json(
      await ann.call(`${ws(ann)}/templates/${templateId}/signing-requests`, {
        body: {
          name: 'Offer',
          data: { client: 'Ada' },
          order: 'parallel',
          notify: false,
          signers: [
            { name: 'Bo', email: 'bo@example.com', fields: ['sign.buyer'] },
            { name: 'Sam', email: 'sam@example.com', fields: ['sign.seller'] },
          ],
        },
      }),
    );
    expect(made.links).toHaveLength(2);
    const [bo, sam] = made.links.map((l: { token: string }) => l.token);
    const declined = await anyone(`/v1/public/signing/${bo}/decline`, { reason: 'Wrong date' });
    expect((await json(declined)).status).toBe('declined');
    expect(
      (await anyone(`/v1/public/signing/${sam}/sign`, { typed: 'Sam', consent: true })).status,
    ).toBe(409);
    // A closed request's document is no longer shown to signers.
    expect((await anyone(`/v1/public/signing/${sam}/pdf`)).status).toBe(404);
    expect((await anyone('/v1/public/signing/ps_unknown-token-value')).status).toBe(404);
  });
});
