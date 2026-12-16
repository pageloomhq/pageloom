/** Test helper: a self-signed certificate and its PKCS #8 key, made with WebCrypto. */
import { derNull, oid, sequence, setOf, tlv, unsignedInteger } from './der';

const text = (value: string) => new TextEncoder().encode(value);

export interface TestSigner {
  certificate: Uint8Array;
  key: Uint8Array;
  cryptoKey: CryptoKey;
}

export async function testSigner(type: 'rsa' | 'ec', name = 'Test Signer'): Promise<TestSigner> {
  const algorithm =
    type === 'rsa'
      ? {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: 2048,
          publicExponent: Uint8Array.of(1, 0, 1),
          hash: 'SHA-256',
        }
      : { name: 'ECDSA', namedCurve: 'P-256' };
  const pair = (await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const sigAlg =
    type === 'rsa'
      ? sequence(oid('1.2.840.113549.1.1.11'), derNull())
      : sequence(oid('1.2.840.10045.4.3.2'));
  const dn = sequence(setOf(sequence(oid('2.5.4.3'), tlv(0x0c, text(name)))));
  const tbs = sequence(
    unsignedInteger(Uint8Array.of(0x01, 0x23, 0x45)),
    sigAlg,
    dn,
    sequence(tlv(0x17, text('260101000000Z')), tlv(0x17, text('360101000000Z'))),
    dn,
    spki,
  );
  const params =
    type === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' };
  let signature: Uint8Array = new Uint8Array(
    await crypto.subtle.sign(params, pair.privateKey, tbs as Uint8Array<ArrayBuffer>),
  );
  if (type === 'ec') {
    signature = sequence(
      unsignedInteger(signature.subarray(0, 32)),
      unsignedInteger(signature.subarray(32)),
    );
  }
  const bits = tlv(0x03, Uint8Array.of(0), signature);
  return { certificate: sequence(tbs, sigAlg, bits), key: pkcs8, cryptoKey: pair.privateKey };
}
