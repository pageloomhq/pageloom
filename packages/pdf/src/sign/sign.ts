import { PdfError } from '../error';
import { sha256 } from '../hash';
import { checkedDate, pdfDate, textString } from '../metadata';
import { parsePdf } from '../parse';
import { latin1 } from '../parse/document';
import { serializeValue } from '../parse/serialize';
import {
  dictOf,
  isName,
  isRef,
  type PdfDict,
  type PdfRef,
  type PdfString,
  type PdfValue,
} from '../parse/value';
import { formatName, hexByte } from '../syntax';
import {
  type CmsSigner,
  importPrivateKey,
  type PdfSignerFn,
  readCertificates,
  signedData,
} from './cms';
import { children, content, octetString, oid, readOid, readTlv, sequence, TAG, whole } from './der';

export interface PdfSignature {
  /** The signer's certificate, DER or PEM; a PEM may carry the chain after it. */
  certificate: Uint8Array;
  /** A private key (PKCS #8, PKCS #1 or SEC 1; DER or PEM), or a signer for an HSM or KMS. */
  key: Uint8Array | PdfSignerFn;
  reason?: string;
  location?: string;
  /** The signing time the signature claims (`/M`); never read from the clock. */
  signedAt?: Date;
  /**
   * Sends an RFC 3161 TimeStampReq to a timestamp authority and returns its TimeStampResp, for
   * PAdES B-T. The caller does the request, so this package opens no connection.
   */
  timestamp?: (request: Uint8Array) => Promise<Uint8Array>;
  /**
   * The name of an empty signature field in the file to sign in (a `signature` block, adr/0177);
   * without it an invisible field is added on page 1.
   */
  field?: string;
}

/** Room left for the signature, beyond the certificates; a timestamp token needs more. */
const ROOM = 4096;
const TIMESTAMP_ROOM = 12_288;
const LONGEST_TEXT = 1024;

/**
 * Signs a PDF this package wrote (or any unencrypted PDF) with an incremental update: an invisible
 * signature field on page 1 and a detached CAdES signature, as PAdES baseline B-B (B-T with
 * `timestamp`). The file's own bytes are kept as they are.
 */
export async function signPdf(bytes: Uint8Array, signature: PdfSignature): Promise<Uint8Array> {
  const certificates = readCertificates(signature.certificate);
  const signer = certificates[0] as (typeof certificates)[number];
  const key =
    typeof signature.key === 'function'
      ? signature.key
      : await importPrivateKey(signature.key, signer);
  const reason = signature.reason === undefined ? undefined : text(signature.reason, 'reason');
  const location =
    signature.location === undefined ? undefined : text(signature.location, 'location');
  const signedAt =
    signature.signedAt === undefined ? undefined : checkedDate(signature.signedAt, 'signing');

  const doc = parsePdf(bytes);
  const root = doc.trailerValue('Root');
  const size = doc.trailerValue('Size');
  if (!isRef(root) || typeof size !== 'number')
    throw new PdfError('the file has no trailer to update');
  const catalog = doc.catalog();
  const sigNum = Math.max(size, 1);

  const form = dictOf(doc.follow(catalog.map.get('AcroForm')));
  const fields = doc.follow(form?.map.get('Fields'));
  const fieldList = Array.isArray(fields) ? fields : [];
  const named =
    signature.field === undefined ? undefined : emptyField(doc, fieldList, signature.field);
  const page = named ? undefined : doc.page(1);
  const field: PdfRef = named?.ref ?? { kind: 'ref', num: sigNum + 1, gen: 0 };
  const formMap = new Map(form?.map ?? []);
  if (!named) formMap.set('Fields', [...fieldList, field]);
  formMap.set('SigFlags', 3);
  formMap.delete('NeedAppearances');
  const catalogMap = new Map(catalog.map);
  catalogMap.set('AcroForm', { kind: 'dict', map: formMap });

  const room =
    certificates.reduce((sum, c) => sum + c.der.length, 0) +
    ROOM +
    (signature.timestamp ? TIMESTAMP_ROOM : 0);
  const placeholder = `[0 ${'0'.repeat(10)} ${'0'.repeat(10)} ${'0'.repeat(10)}]`;
  const sigDict =
    '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached' +
    `${signedAt ? ` /M ${textString(pdfDate(signedAt))}` : ''}` +
    `${reason ? ` /Reason ${textString(reason)}` : ''}` +
    `${location ? ` /Location ${textString(location)}` : ''}` +
    ` /ByteRange ${placeholder} /Contents <`;
  let widget: string;
  if (named) {
    const map = new Map(named.dict.map);
    map.set('V', { kind: 'ref', num: sigNum, gen: 0 });
    widget = serializeValue({ kind: 'dict', map });
  } else {
    const at = (page as NonNullable<typeof page>).ref;
    widget =
      `<< /Type /Annot /Subtype /Widget /FT /Sig /T ${textString(`Signature${fieldList.length + 1}`)}` +
      ` /V ${sigNum} 0 R /F 132 /Rect [0 0 0 0] /P ${at.num} ${at.gen} R >>`;
  }

  // The update, as text: every byte of it is ASCII.
  const head = bytes[bytes.length - 1] === 0x0a ? '' : '\n';
  let update = head;
  const offsets = new Map<number, { offset: number; gen: number }>();
  const object = (ref: { num: number; gen: number }, body: string) => {
    offsets.set(ref.num, { offset: bytes.length + update.length, gen: ref.gen });
    update += `${ref.num} ${ref.gen} obj\n${body}\nendobj\n`;
  };
  object(root, serializeValue({ kind: 'dict', map: catalogMap }));
  if (page) {
    const annots = doc.follow(page.dict.map.get('Annots'));
    const pageMap = new Map(page.dict.map);
    pageMap.set('Annots', [...(Array.isArray(annots) ? annots : []), field]);
    object(page.ref, serializeValue({ kind: 'dict', map: pageMap }));
  }
  offsets.set(sigNum, { offset: bytes.length + update.length, gen: 0 });
  update += `${sigNum} 0 obj\n`;
  const rangeAt = bytes.length + update.length + sigDict.indexOf(placeholder);
  update += sigDict;
  // Where `<` and `>` of the contents lie.
  const contentsAt = bytes.length + update.length - 1;
  const contentsEnd = contentsAt + room * 2 + 1;
  update += `${'0'.repeat(room * 2)}> >>\nendobj\n`;
  object(field, widget);

  const xrefAt = bytes.length + update.length;
  const highest = Math.max(sigNum, field.num);
  update += `xref\n${xrefSections(offsets)}`;
  const info = doc.trailerValue('Info');
  const id = doc.trailerValue('ID');
  update +=
    `trailer\n<< /Size ${Math.max(size, highest + 1)} /Root ${root.num} ${root.gen} R` +
    `${isRef(info) ? ` /Info ${info.num} ${info.gen} R` : ''}` +
    `${Array.isArray(id) ? ` /ID ${serializeValue(id)}` : ''} /Prev ${lastXref(bytes)} >>\n` +
    `startxref\n${xrefAt}\n%%EOF\n`;

  const out = new Uint8Array(bytes.length + update.length);
  out.set(bytes);
  for (let i = 0; i < update.length; i++) out[bytes.length + i] = update.charCodeAt(i);

  const byteRange = [0, contentsAt, contentsEnd + 1, out.length - contentsEnd - 1];
  const rangeText = `[${byteRange.join(' ')}]`.padEnd(placeholder.length, ' ');
  for (let i = 0; i < rangeText.length; i++) out[rangeAt + i] = rangeText.charCodeAt(i);

  const signed = new Uint8Array(contentsAt + (out.length - contentsEnd - 1));
  signed.set(out.subarray(0, contentsAt));
  signed.set(out.subarray(contentsEnd + 1), contentsAt);
  const cms: CmsSigner = {
    certificates,
    key,
    ...(signature.timestamp && { timestamp: timestamper(signature.timestamp) }),
  };
  const der = await signedData(await sha256(signed), cms);
  if (der.length > room) throw new PdfError('the signature is larger than the room kept for it');
  let hex = '';
  for (const byte of der) hex += hexByte(byte);
  for (let i = 0; i < hex.length; i++) out[contentsAt + 1 + i] = hex.charCodeAt(i);
  return out;
}

/** The empty signature field called `name`, as a field that is its own widget. */
function emptyField(
  doc: ReturnType<typeof parsePdf>,
  fields: readonly PdfValue[],
  name: string,
): { ref: PdfRef; dict: PdfDict } {
  for (const entry of fields) {
    const dict = dictOf(doc.follow(entry));
    const title = dict?.map.get('T');
    if (!dict || !isRef(entry) || !isPdfString(title) || decodeText(title.bytes) !== name) continue;
    if (!isName(dict.map.get('FT'), 'Sig')) {
      throw new PdfError(`signature.field: ${name} is not a signature field`);
    }
    if (dict.map.has('V')) throw new PdfError(`signature.field: ${name} is signed already`);
    if (!isName(dict.map.get('Subtype'), 'Widget')) {
      throw new PdfError(`signature.field: ${name} has no widget of its own`);
    }
    return { ref: entry, dict };
  }
  throw new PdfError(`signature.field: the file has no field ${name}`);
}

const isPdfString = (v: PdfValue | undefined): v is PdfString =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && v.kind === 'string';

/** A text string: UTF-16BE with its mark, else PDFDocEncoding read as Latin-1. */
function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode(((bytes[i] as number) << 8) | (bytes[i + 1] as number));
    }
    return out;
  }
  return latin1(bytes);
}

function text(value: string, what: string): string {
  if (value.length > LONGEST_TEXT) {
    throw new PdfError(`the signature ${what} is longer than ${LONGEST_TEXT} characters`);
  }
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff)) {
      throw new PdfError(`the signature ${what} has a control character`);
    }
  }
  return value;
}

/** The offset the file's own startxref points at. */
function lastXref(bytes: Uint8Array): number {
  const tail = latin1(bytes.subarray(Math.max(0, bytes.length - 1024)));
  const at = tail.lastIndexOf('startxref');
  if (at < 0) throw new PdfError('the file has no startxref');
  let digits = '';
  for (const char of tail.slice(at + 9)) {
    if (char >= '0' && char <= '9') digits += char;
    else if (digits !== '') break;
    else if (char !== ' ' && char !== '\r' && char !== '\n') break;
  }
  if (digits === '') throw new PdfError('the file has no startxref');
  return Number(digits);
}

function xrefSections(offsets: Map<number, { offset: number; gen: number }>): string {
  const nums = [...offsets.keys()].sort((a, b) => a - b);
  let out = '';
  for (let i = 0; i < nums.length; ) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === (nums[j] as number) + 1) j++;
    out += `${nums[i]} ${j - i + 1}\n`;
    for (let k = i; k <= j; k++) {
      const entry = offsets.get(nums[k] as number) as { offset: number; gen: number };
      out += `${String(entry.offset).padStart(10, '0')} ${String(entry.gen).padStart(5, '0')} n \n`;
    }
    i = j + 1;
  }
  return out;
}

const SHA256 = '2.16.840.1.101.3.4.2.1';

/** Asks for a timestamp on the signature value and returns the token after checking it. */
function timestamper(send: (request: Uint8Array) => Promise<Uint8Array>) {
  return async (signatureValue: Uint8Array): Promise<Uint8Array> => {
    const imprint = await sha256(signatureValue);
    const request = sequence(
      Uint8Array.of(TAG.integer, 1, 1),
      sequence(sequence(oid(SHA256)), octetString(imprint)),
      Uint8Array.of(0x01, 1, 0xff), // certReq TRUE: the TSA's certificate comes with the token
    );
    const response = await send(request);
    if (!(response instanceof Uint8Array)) throw timestampError('no response');
    return readToken(response, imprint);
  };
}

const timestampError = (message: string): PdfError =>
  new PdfError(`signature.timestamp: ${message}`);

function readToken(response: Uint8Array, imprint: Uint8Array): Uint8Array {
  const what = 'signature.timestamp response';
  const outer = readTlv(response, 0, what);
  const [status, token] = children(outer, what);
  const [code] = status ? children(status, what) : [];
  if (code?.tag !== TAG.integer || code.end - code.body !== 1)
    throw timestampError('not a response');
  const granted = response[code.body] as number;
  if (granted > 1) throw timestampError(`the authority refused (status ${granted})`);
  if (!token || token.tag !== TAG.sequence) throw timestampError('the response has no token');
  // ContentInfo -> [0] SignedData -> encapContentInfo -> [0] OCTET STRING TSTInfo -> messageImprint.
  const [type, wrapped] = children(token, what);
  if (!type || readOid(type, what) !== '1.2.840.113549.1.7.2' || !wrapped) {
    throw timestampError('the token is not SignedData');
  }
  const [signedData] = children(wrapped, what);
  const encap = signedData ? children(signedData, what)[2] : undefined;
  const eContent = encap ? children(encap, what)[1] : undefined;
  const octets = eContent ? children(eContent, what)[0] : undefined;
  if (!octets || octets.tag !== TAG.octetString) throw timestampError('the token has no TSTInfo');
  const info = readTlv(content(octets), 0, what);
  const messageImprint = children(info, what)[2];
  const hashed = messageImprint ? children(messageImprint, what)[1] : undefined;
  const got = hashed ? content(hashed) : new Uint8Array(0);
  if (got.length !== imprint.length || got.some((b, i) => b !== imprint[i])) {
    throw timestampError('the token is for other data');
  }
  return whole(token);
}

/**
 * Checks a certificate and private key before anything is made with them: both are read and a
 * test digest is signed and verified, so a key for another certificate fails here.
 */
export async function checkSigner(certificate: Uint8Array, key: Uint8Array): Promise<void> {
  const certificates = readCertificates(certificate);
  const signer = certificates[0] as (typeof certificates)[number];
  await signedData(new Uint8Array(32), {
    certificates,
    key: await importPrivateKey(key, signer),
  });
}
