import { describe, expect, test } from 'bun:test';
import { constants, createPrivateKey, privateEncrypt } from 'node:crypto';
import { sha256 } from '../hash';
import { parsePdf } from '../parse';
import { dictOf } from '../parse/value';
import { concat, latin1 } from '../test-pdf';
import { createPdfWriter } from '../writer';
import { children, content, readOid, readTlv, TAG } from './der';
import { checkSigner, signPdf } from './sign';
import { testSigner } from './test-cert';

/** A page with the empty signature field `sign` and a text field `name` (adr/0176). */
async function withFields(): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(new Uint8Array(chunk)), {
    fonts: [],
    subsetter: new Uint8Array(0),
  });
  const rect = { x: 10, y: 10, width: 60, height: 20 };
  await writer.addPage({
    pageSize: { width: 100, height: 100 },
    commands: [
      { op: 'field', rect, field: { name: 'sign', kind: 'signature' } },
      { op: 'field', rect: { ...rect, y: 40 }, field: { name: 'name', kind: 'text' } },
    ],
    resources: { fonts: [], images: [] },
  } as never);
  await writer.finish();
  return concat(chunks);
}

async function document(pages = 1): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(new Uint8Array(chunk)), {
    fonts: [],
    subsetter: new Uint8Array(0),
  });
  for (let i = 0; i < pages; i++) {
    await writer.addPage({
      pageSize: { width: 100, height: 100 },
      commands: [],
      resources: { fonts: [], images: [] },
    } as never);
  }
  await writer.finish();
  return concat(chunks);
}

function signedParts(pdf: Uint8Array): { range: number[]; covered: Uint8Array; cms: Uint8Array } {
  const text = latin1(pdf);
  const start = text.lastIndexOf('/ByteRange [') + '/ByteRange ['.length;
  const range = text.slice(start, text.indexOf(']', start)).trim().split(' ').map(Number);
  const [a, b, c, d] = range as [number, number, number, number];
  const covered = concat([pdf.subarray(a, a + b), pdf.subarray(c, c + d)]);
  const hex = text.slice(a + b + 1, c - 1);
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return { range, covered, cms: bytes };
}

/** The messageDigest attribute of the only signer. */
function messageDigest(cms: Uint8Array): Uint8Array {
  const what = 'test';
  const info = readTlv(cms, 0, what);
  const signed = children(children(info, what)[1] as never, what)[0] as never;
  const fields = children(signed, what);
  expect(fields[3]?.tag).toBe(0xa0); // the certificates
  const signerInfo = children(fields[4] as never, what)[0] as never;
  const attrs = children(signerInfo, what)[3] as never;
  for (const attr of children(attrs, what)) {
    const [type, values] = children(attr, what);
    if (readOid(type as never, what) === '1.2.840.113549.1.9.4') {
      return content(children(values as never, what)[0] as never);
    }
  }
  throw new Error('no messageDigest');
}

describe('signPdf', () => {
  for (const type of ['rsa', 'ec'] as const) {
    test(`${type}: the byte range covers all but the contents, and the digest matches`, async () => {
      const original = await document(2);
      const signer = await testSigner(type);
      const pdf = await signPdf(original, {
        certificate: signer.certificate,
        key: signer.key,
        reason: 'Approved',
        signedAt: new Date('2026-12-16T10:00:00Z'),
      });
      expect(pdf.subarray(0, original.length)).toEqual(original);
      const { range, covered, cms } = signedParts(pdf);
      expect(range[0]).toBe(0);
      expect((range[2] as number) + (range[3] as number)).toBe(pdf.length);
      expect(readTlv(cms, 0, 'cms').tag).toBe(TAG.sequence);
      expect(messageDigest(cms)).toEqual(await sha256(covered));
    });
  }

  test('adds an invisible signature field on page 1 that the parser reads back', async () => {
    const signer = await testSigner('ec');
    const pdf = await signPdf(await document(), {
      certificate: signer.certificate,
      key: signer.key,
    });
    const doc = parsePdf(pdf);
    const form = dictOf(doc.follow(doc.catalog().map.get('AcroForm')));
    expect(form?.map.get('SigFlags')).toBe(3);
    const fields = form?.map.get('Fields') as never[];
    expect(fields).toHaveLength(1);
    const field = dictOf(doc.follow(fields[0]));
    expect(field?.map.get('FT')).toEqual({ kind: 'name', value: 'Sig' });
    expect(doc.page(1).dict.map.get('Annots')).toEqual(fields);
    const sig = dictOf(doc.follow(field?.map.get('V')));
    expect(sig?.map.get('SubFilter')).toEqual({ kind: 'name', value: 'ETSI.CAdES.detached' });
    expect(doc.pageCount).toBe(1);
  });

  test('signs in an empty signature field by its name, and refuses any other (adr/0177)', async () => {
    const signer = await testSigner('ec');
    const original = await withFields();
    const pdf = await signPdf(original, { ...signer, field: 'sign' });
    const doc = parsePdf(pdf);
    const fields = dictOf(doc.follow(doc.catalog().map.get('AcroForm')))?.map.get('Fields');
    expect(fields).toHaveLength(2);
    const field = dictOf(doc.follow((fields as never[])[0]));
    expect(field?.map.get('Rect')).not.toEqual([0, 0, 0, 0]);
    const sig = dictOf(doc.follow(field?.map.get('V')));
    expect(sig?.map.get('Type')).toEqual({ kind: 'name', value: 'Sig' });
    expect(doc.page(1).dict.map.get('Annots')).toHaveLength(2);
    const { covered } = signedParts(pdf);
    expect(covered.length).toBeGreaterThan(original.length);
    for (const [name, message] of [
      ['name', 'not a signature field'],
      ['nobody', 'no field nobody'],
    ] as const) {
      await expect(signPdf(original, { ...signer, field: name })).rejects.toThrow(message);
    }
    await expect(signPdf(pdf, { ...signer, field: 'sign' })).rejects.toThrow('signed already');
  });

  test('checkSigner refuses a key for another certificate before anything is signed', async () => {
    const a = await testSigner('rsa');
    await checkSigner(a.certificate, a.key);
    await expect(checkSigner(a.certificate, (await testSigner('rsa')).key)).rejects.toThrow(
      'does not verify',
    );
  });

  test('RSA keys sign the same bytes twice', async () => {
    const original = await document();
    const signer = await testSigner('rsa');
    const options = { certificate: signer.certificate, key: signer.key };
    expect(await signPdf(original, options)).toEqual(await signPdf(original, options));
  });

  test('a signer callback (as an HSM signs a digest) gives the same file as the key', async () => {
    const original = await document();
    const signer = await testSigner('rsa');
    const key = createPrivateKey({ key: Buffer.from(signer.key), format: 'der', type: 'pkcs8' });
    // PKCS #1 v1.5 over a SHA-256 digest: the DigestInfo prefix, then the digest.
    const prefix = Buffer.from('3031300d060960864801650304020105000420', 'hex');
    const digests: Uint8Array[] = [];
    const viaSigner = await signPdf(original, {
      certificate: signer.certificate,
      key: (digest) => {
        digests.push(digest);
        return new Uint8Array(
          privateEncrypt(
            { key, padding: constants.RSA_PKCS1_PADDING },
            Buffer.concat([prefix, digest]),
          ),
        );
      },
    });
    expect(digests[0]).toHaveLength(32);
    expect(viaSigner).toEqual(
      await signPdf(original, { certificate: signer.certificate, key: signer.key }),
    );
  });

  test('a signer that returns a wrong signature is refused', async () => {
    const signer = await testSigner('ec');
    await expect(
      signPdf(await document(), { certificate: signer.certificate, key: () => new Uint8Array(64) }),
    ).rejects.toThrow('does not verify');
  });

  test('a PEM certificate and a PEM key are read', async () => {
    const signer = await testSigner('rsa');
    const pem = (label: string, der: Uint8Array) =>
      new TextEncoder().encode(
        `-----BEGIN ${label}-----\n${Buffer.from(der)
          .toString('base64')
          .replace(/(.{64})/g, '$1\n')}\n-----END ${label}-----\n`,
      );
    const pdf = await signPdf(await document(), {
      certificate: pem('CERTIFICATE', signer.certificate),
      key: pem('PRIVATE KEY', signer.key),
    });
    expect(latin1(pdf)).toContain('/ETSI.CAdES.detached');
  });

  test('a key that does not match the certificate is refused', async () => {
    const a = await testSigner('ec');
    const b = await testSigner('ec');
    await expect(
      signPdf(await document(), { certificate: a.certificate, key: b.key }),
    ).rejects.toThrow('does not verify');
    await expect(
      signPdf(await document(), { certificate: a.certificate, key: (await testSigner('rsa')).key }),
    ).rejects.toThrow('does not match');
  });

  test('a timestamp token for other data is refused', async () => {
    const signer = await testSigner('ec');
    await expect(
      signPdf(await document(), {
        certificate: signer.certificate,
        key: signer.key,
        timestamp: async () => Uint8Array.of(0x30, 3, 0x30, 1, 0x02),
      }),
    ).rejects.toThrow('signature.timestamp');
  });

  test('control characters in the reason are refused', async () => {
    const signer = await testSigner('ec');
    await expect(
      signPdf(await document(), {
        certificate: signer.certificate,
        key: signer.key,
        reason: 'a\u0000',
      }),
    ).rejects.toThrow('control character');
  });
});
