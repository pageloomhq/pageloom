/** Test helper: a self-signed certificate (DER) and its PKCS #8 key, made with WebCrypto. */

function tlv(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const body = Buffer.concat(parts);
  const n = body.length;
  const head = n < 0x80 ? [tag, n] : n < 0x100 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255];
  return new Uint8Array(Buffer.concat([Uint8Array.from(head), body]));
}
const seq = (...parts: Uint8Array[]) => tlv(0x30, ...parts);
const hex = (value: string) => new Uint8Array(Buffer.from(value, 'hex'));
const integer = (bytes: Uint8Array) =>
  tlv(0x02, (bytes[0] as number) & 0x80 ? Uint8Array.of(0) : new Uint8Array(0), bytes);

export async function testSigner(
  type: 'rsa' | 'ec',
): Promise<{ certificate: Uint8Array; key: Uint8Array }> {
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
  const key = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  // sha256WithRSAEncryption with NULL, or ecdsa-with-SHA256.
  const sigAlg =
    type === 'rsa' ? hex('300d06092a864886f70d01010b0500') : hex('300a06082a8648ce3d040302');
  const name = seq(tlv(0x31, seq(hex('0603550403'), tlv(0x0c, Buffer.from('Test Signer')))));
  const validity = seq(
    tlv(0x17, Buffer.from('260101000000Z')),
    tlv(0x17, Buffer.from('360101000000Z')),
  );
  const tbs = seq(integer(Uint8Array.of(1)), sigAlg, name, validity, name, spki);
  const params =
    type === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' };
  let signature: Uint8Array = new Uint8Array(
    await crypto.subtle.sign(params, pair.privateKey, tbs as Uint8Array<ArrayBuffer>),
  );
  if (type === 'ec')
    signature = seq(integer(signature.subarray(0, 32)), integer(signature.subarray(32)));
  return { certificate: seq(tbs, sigAlg, tlv(0x03, Uint8Array.of(0), signature)), key };
}
