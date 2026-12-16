import { PdfError } from '../error';
import { sha256 } from '../hash';
import {
  children,
  content,
  context,
  derNull,
  octetString,
  oid,
  pemBlocks,
  readOid,
  readTlv,
  sequence,
  setOf,
  smallInteger,
  TAG,
  type Tlv,
  tlv,
  unsignedInteger,
  whole,
} from './der';

/** Signs the SHA-256 digest of the signed attributes, for keys kept in an HSM or a cloud KMS. */
export type PdfSignerFn = (digest: Uint8Array) => Promise<Uint8Array> | Uint8Array;

const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  timestampToken: '1.2.840.113549.1.9.16.2.14',
  sha256: '2.16.840.1.101.3.4.2.1',
  rsa: '1.2.840.113549.1.1.1',
  ec: '1.2.840.10045.2.1',
  ecdsaSha256: '1.2.840.10045.4.3.2',
} as const;

const CURVES: Record<string, { name: string; size: number }> = {
  '1.2.840.10045.3.1.7': { name: 'P-256', size: 32 },
  '1.3.132.0.34': { name: 'P-384', size: 48 },
  '1.3.132.0.35': { name: 'P-521', size: 66 },
};

export interface Certificate {
  readonly der: Uint8Array;
  /** The issuer Name and the serialNumber INTEGER, as encoded. */
  readonly issuer: Uint8Array;
  readonly serial: Uint8Array;
  readonly spki: Uint8Array;
  readonly key: { type: 'rsa' } | { type: 'ec'; curve: string; size: number; oid: string };
}

const certError = (message: string): PdfError => new PdfError(`signature.certificate: ${message}`);
const keyError = (message: string): PdfError => new PdfError(`signature.key: ${message}`);

/** The certificates of a DER certificate or a PEM chain, the signer's first. */
export function readCertificates(input: Uint8Array): Certificate[] {
  return named(certError, () => {
    const blocks = pemBlocks(input).filter((b) => b.label === '' || b.label === 'CERTIFICATE');
    if (blocks.length === 0) throw certError('no certificate found (DER or PEM expected)');
    return blocks.map((b) => readCertificate(b.der));
  });
}

/** Errors from reading an input name it, as `signature.key: ...`. */
function named<T>(error: (message: string) => PdfError, read: () => T): T {
  try {
    return read();
  } catch (e) {
    if (e instanceof PdfError && !e.message.startsWith('signature.')) throw error(e.message);
    throw e;
  }
}

function readCertificate(der: Uint8Array): Certificate {
  const what = 'certificate';
  const cert = readTlv(der, 0, what);
  if (cert.tag !== TAG.sequence || cert.end !== der.length) throw certError('not a certificate');
  const [tbs] = children(cert, what);
  if (!tbs || tbs.tag !== TAG.sequence) throw certError('not a certificate');
  const fields = children(tbs, what);
  const at = fields[0]?.tag === context(0) ? 1 : 0;
  const serial = fields[at];
  const issuer = fields[at + 2];
  const spki = fields[at + 5];
  if (serial?.tag !== TAG.integer || issuer?.tag !== TAG.sequence || spki?.tag !== TAG.sequence) {
    throw certError('not a certificate');
  }
  const [algorithm] = children(spki, what);
  if (!algorithm) throw certError('not a certificate');
  const [type, params] = children(algorithm, what);
  if (!type) throw certError('not a certificate');
  const typeOid = readOid(type, what);
  let key: Certificate['key'];
  if (typeOid === OID.rsa) key = { type: 'rsa' };
  else if (typeOid === OID.ec && params?.tag === TAG.oid) {
    const curveOid = readOid(params, what);
    const curve = CURVES[curveOid];
    if (!curve) throw certError('only the curves P-256, P-384 and P-521 are supported');
    key = { type: 'ec', curve: curve.name, size: curve.size, oid: curveOid };
  } else throw certError('only RSA and ECDSA keys are supported');
  return { der, issuer: whole(issuer), serial: whole(serial), spki: whole(spki), key };
}

const algorithmOf = (cert: Certificate): Parameters<typeof crypto.subtle.importKey>[2] =>
  cert.key.type === 'rsa'
    ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
    : { name: 'ECDSA', namedCurve: cert.key.curve };

const signParams = (cert: Certificate): Parameters<typeof crypto.subtle.sign>[0] =>
  cert.key.type === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' };

const buffer = (bytes: Uint8Array): Uint8Array<ArrayBuffer> =>
  bytes.slice() as Uint8Array<ArrayBuffer>;

/** Imports a PKCS #8, PKCS #1 (RSA) or SEC 1 (EC) private key, DER or PEM. */
export async function importPrivateKey(input: Uint8Array, cert: Certificate): Promise<CryptoKey> {
  const [block] = named(keyError, () => pemBlocks(input));
  if (!block) throw keyError('no private key found (DER or PEM expected)');
  if (block.label === 'ENCRYPTED PRIVATE KEY') {
    throw keyError('encrypted private keys are not supported; decrypt it first');
  }
  let pkcs8 = block.der;
  if (block.label === 'RSA PRIVATE KEY') {
    pkcs8 = sequence(smallInteger(0), sequence(oid(OID.rsa), derNull()), octetString(block.der));
  } else if (block.label === 'EC PRIVATE KEY') {
    if (cert.key.type !== 'ec') throw keyError('the key does not match the certificate');
    const curve = oid(cert.key.oid);
    pkcs8 = sequence(smallInteger(0), sequence(oid(OID.ec), curve), octetString(block.der));
  } else if (block.label !== '' && block.label !== 'PRIVATE KEY') {
    throw keyError(`a PEM block ${block.label} is not a private key`);
  }
  try {
    return await crypto.subtle.importKey('pkcs8', buffer(pkcs8), algorithmOf(cert), false, [
      'sign',
    ]);
  } catch {
    throw keyError('the key could not be read, or does not match the certificate');
  }
}

/** An ECDSA signature as DER, from WebCrypto's r || s or from DER already. */
function ecdsaDer(signature: Uint8Array, size: number): Uint8Array {
  if (signature.length === size * 2) {
    return sequence(
      unsignedInteger(signature.subarray(0, size)),
      unsignedInteger(signature.subarray(size)),
    );
  }
  return signature;
}

/** The r || s form WebCrypto verifies, from DER. */
function ecdsaRaw(der: Uint8Array, size: number): Uint8Array {
  const what = 'ECDSA signature';
  const outer = readTlv(der, 0, what);
  const parts = outer.tag === TAG.sequence && outer.end === der.length ? children(outer, what) : [];
  if (parts.length !== 2 || parts.some((p) => p.tag !== TAG.integer)) {
    throw keyError('the signer returned a signature that is neither DER nor r || s');
  }
  const out = new Uint8Array(size * 2);
  parts.forEach((part: Tlv, i) => {
    let value = content(part);
    while (value.length > size && value[0] === 0) value = value.subarray(1);
    if (value.length > size) throw keyError('the signer returned a signature of the wrong size');
    out.set(value, (i + 1) * size - value.length);
  });
  return out;
}

const algorithmId = (dotted: string, withNull: boolean): Uint8Array =>
  withNull ? sequence(oid(dotted), derNull()) : sequence(oid(dotted));

const attribute = (dotted: string, value: Uint8Array): Uint8Array =>
  sequence(oid(dotted), setOf(value));

export interface CmsSigner {
  readonly certificates: readonly Certificate[];
  readonly key: CryptoKey | PdfSignerFn;
  /** Returns a TimeStampToken (a ContentInfo) for the given signature value: PAdES B-T. */
  readonly timestamp?: (signature: Uint8Array) => Promise<Uint8Array>;
}

/** A detached CMS SignedData over `digest`, the SHA-256 of the signed bytes (PAdES B-B or B-T). */
export async function signedData(digest: Uint8Array, signer: CmsSigner): Promise<Uint8Array> {
  const [cert] = signer.certificates;
  if (!cert) throw certError('no certificate found');
  const essCertId = sequence(
    octetString(await sha256(cert.der)),
    sequence(sequence(tlv(context(4), cert.issuer)), cert.serial),
  );
  const attributes = [
    attribute(OID.contentType, oid(OID.data)),
    attribute(OID.messageDigest, octetString(digest)),
    attribute(OID.signingCertificateV2, sequence(sequence(essCertId))),
  ];
  // Signed as a SET OF; stored with the tag [0].
  const signedAttrs = setOf(...attributes);
  let signature: Uint8Array;
  if (typeof signer.key === 'function') {
    signature = await signer.key(await sha256(signedAttrs));
    if (!(signature instanceof Uint8Array) || signature.length === 0) {
      throw keyError('the signer did not return the signature bytes');
    }
  } else {
    signature = new Uint8Array(
      await crypto.subtle.sign(signParams(cert), signer.key, buffer(signedAttrs)),
    );
  }
  if (cert.key.type === 'ec') signature = ecdsaDer(signature, cert.key.size);
  await verify(cert, signature, signedAttrs);
  const unsigned: Uint8Array[] = [];
  if (signer.timestamp) {
    const token = await signer.timestamp(signature);
    unsigned.push(tlv(context(1), attribute(OID.timestampToken, token)));
  }
  const signerInfo = sequence(
    smallInteger(1),
    sequence(cert.issuer, cert.serial),
    algorithmId(OID.sha256, false),
    tlv(context(0), content(readTlv(signedAttrs, 0, 'attributes'))),
    cert.key.type === 'rsa' ? algorithmId(OID.rsa, true) : algorithmId(OID.ecdsaSha256, false),
    octetString(signature),
    ...unsigned,
  );
  const body = sequence(
    smallInteger(1),
    setOf(algorithmId(OID.sha256, false)),
    sequence(oid(OID.data)),
    tlv(context(0), ...signer.certificates.map((c) => c.der)),
    setOf(signerInfo),
  );
  return sequence(oid(OID.signedData), tlv(context(0), body));
}

/** Checks the signature with the certificate, so a wrong key or signer fails here, not in a viewer. */
async function verify(cert: Certificate, signature: Uint8Array, data: Uint8Array): Promise<void> {
  const publicKey = await crypto.subtle.importKey(
    'spki',
    buffer(cert.spki),
    algorithmOf(cert),
    false,
    ['verify'],
  );
  const value = cert.key.type === 'ec' ? ecdsaRaw(signature, cert.key.size) : signature;
  const ok = await crypto.subtle.verify(signParams(cert), publicKey, buffer(value), buffer(data));
  if (!ok)
    throw keyError('the signature does not verify with the certificate: wrong key or signer');
}
