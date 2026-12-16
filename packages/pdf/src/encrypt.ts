import { PdfError } from './error';
import { hexByte } from './syntax';

/** What a reader may do without the owner password (adr/0122). */
export type PdfPermission = 'print' | 'copy' | 'modify' | 'annotate';

/** Passwords and permissions: the file is encrypted with AES-256 (PDF 2.0 standard security, R6). */
export interface PdfEncryption {
  /** Asked for when the file is opened. Empty or absent: the file opens without one. */
  userPassword?: string;
  /** Lifts every restriction. Must not be empty. */
  ownerPassword: string;
  /** Allowed without the owner password. Absent or empty: nothing but viewing. */
  permissions?: readonly PdfPermission[];
  /**
   * The keys, salts and IVs are drawn from this instead of the platform's random source, so that the
   * same seed gives the same bytes. For tests only: a known seed makes the key known.
   */
  seed?: Uint8Array;
}

/** Encrypts the strings and streams of objects, and gives the dictionary the trailer points at. */
export interface Encryptor {
  /** The entries of the `/Encrypt` dictionary, which is itself written as it is. */
  readonly dict: string;
  /** IV and data, encrypted with the file key (AES-256-CBC, padded). */
  encrypt(data: Uint8Array): Promise<Uint8Array>;
}

const PERMISSIONS: readonly PdfPermission[] = ['print', 'copy', 'modify', 'annotate'];
/** Passwords are cut to this many bytes of UTF-8, as readers cut them. */
const MOST_PASSWORD_BYTES = 127;

/**
 * The `/P` value. Bits 1 and 2 are 0, bits 7, 8 and 13 to 32 are 1; bit 10 (extraction for
 * accessibility) is always set, as PDF 2.0 asks. print: bits 3 and 12; modify: 4 and 11 (assembly);
 * copy: 5; annotate: 6 and 9 (forms).
 */
export function permissionBits(permissions: readonly PdfPermission[]): number {
  let bits = 0xfffff0c0 | (1 << 9);
  const set = new Set(permissions);
  if (set.has('print')) bits |= (1 << 2) | (1 << 11);
  if (set.has('modify')) bits |= (1 << 3) | (1 << 10);
  if (set.has('copy')) bits |= 1 << 4;
  if (set.has('annotate')) bits |= (1 << 5) | (1 << 8);
  return bits | 0;
}

/** A password as UTF-8 after NFKC, cut to 127 bytes. Throws on a control character. */
export function passwordBytes(password: string, which: string): Uint8Array {
  for (const char of password) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f)
      throw new PdfError(`${which} password has a control character`);
  }
  return new TextEncoder().encode(password.normalize('NFKC')).subarray(0, MOST_PASSWORD_BYTES);
}

/** Checks the options now, so that nothing is written before a bad value is found. */
export function checkEncryption(encryption: PdfEncryption): void {
  if (typeof encryption.ownerPassword !== 'string' || encryption.ownerPassword === '') {
    throw new PdfError('the owner password must not be empty');
  }
  passwordBytes(encryption.ownerPassword, 'the owner');
  if (encryption.userPassword !== undefined) passwordBytes(encryption.userPassword, 'the user');
  for (const permission of encryption.permissions ?? []) {
    if (!PERMISSIONS.includes(permission)) throw new PdfError(`unknown permission: ${permission}`);
  }
  if (encryption.seed !== undefined && encryption.seed.length < 16) {
    throw new PdfError('an encryption seed has at least 16 bytes');
  }
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const buffer = (bytes: Uint8Array) => bytes as Uint8Array<ArrayBuffer>;

async function digest(algorithm: string, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(algorithm, buffer(data)));
}

/** AES-CBC. Without padding the data is whole blocks; the padding block the platform adds is cut. */
async function aesCbc(
  key: Uint8Array,
  iv: Uint8Array,
  data: Uint8Array,
  pad: boolean,
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey('raw', buffer(key), 'AES-CBC', false, [
    'encrypt',
  ]);
  const out = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-CBC', iv: buffer(iv) }, cryptoKey, buffer(data)),
  );
  return pad ? out : out.subarray(0, data.length);
}

/** Algorithm 2.B of ISO 32000-2: the hash of a password with a salt and, for the owner, U. */
export async function passwordHash(
  password: Uint8Array,
  salt: Uint8Array,
  udata: Uint8Array = new Uint8Array(0),
): Promise<Uint8Array> {
  let k = await digest('SHA-256', concat(password, salt, udata));
  let e: Uint8Array = new Uint8Array(0);
  for (let round = 0; round < 64 || (e[e.length - 1] ?? 0) > round - 32; round++) {
    const one = concat(password, k, udata);
    const k1 = new Uint8Array(one.length * 64);
    for (let i = 0; i < 64; i++) k1.set(one, i * one.length);
    e = await aesCbc(k.subarray(0, 16), k.subarray(16, 32), k1, false);
    // The first 16 bytes as a number, mod 3: 256 is 1 mod 3, so their sum mod 3 is the same.
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += e[i] ?? 0;
    k = await digest(['SHA-256', 'SHA-384', 'SHA-512'][sum % 3] as string, e);
  }
  return k.subarray(0, 32);
}

/** Random bytes: from the platform, or from the seed with a counter. */
function randomSource(seed: Uint8Array | undefined): (length: number) => Promise<Uint8Array> {
  if (!seed) {
    return async (length) => crypto.getRandomValues(new Uint8Array(length));
  }
  const own = new Uint8Array(seed);
  let counter = 0;
  return async (length) => {
    const out = new Uint8Array(length);
    for (let at = 0; at < length; at += 32) {
      const count = new Uint8Array(4);
      new DataView(count.buffer).setUint32(0, counter++);
      out.set((await digest('SHA-256', concat(own, count))).subarray(0, length - at), at);
    }
    return out;
  };
}

const hex = (bytes: Uint8Array) => Array.from(bytes, hexByte).join('');

/** The keys and the `/Encrypt` dictionary of standard security R6 (AESV3). */
export async function createEncryptor(encryption: PdfEncryption): Promise<Encryptor> {
  checkEncryption(encryption);
  const random = randomSource(encryption.seed);
  const user = passwordBytes(encryption.userPassword ?? '', 'the user');
  const owner = passwordBytes(encryption.ownerPassword, 'the owner');
  const fileKey = await random(32);
  const zero = new Uint8Array(16);

  const [userValidation, userKeySalt] = [await random(8), await random(8)];
  const u = concat(await passwordHash(user, userValidation), userValidation, userKeySalt);
  const ue = await aesCbc(await passwordHash(user, userKeySalt), zero, fileKey, false);

  const [ownerValidation, ownerKeySalt] = [await random(8), await random(8)];
  const o = concat(await passwordHash(owner, ownerValidation, u), ownerValidation, ownerKeySalt);
  const oe = await aesCbc(await passwordHash(owner, ownerKeySalt, u), zero, fileKey, false);

  const p = permissionBits(encryption.permissions ?? []);
  const perms = new Uint8Array(16);
  new DataView(perms.buffer).setInt32(0, p, true);
  perms.set([0xff, 0xff, 0xff, 0xff, 0x54, 0x61, 0x64, 0x62], 4);
  perms.set(await random(4), 12);
  // One block in ECB mode is CBC with a zero IV.
  const permsOut = await aesCbc(fileKey, zero, perms, false);

  const dict = [
    '/Filter /Standard /V 5 /R 6 /Length 256',
    '/CF << /StdCF << /AuthEvent /DocOpen /CFM /AESV3 /Length 32 >> >> /StmF /StdCF /StrF /StdCF',
    `/O <${hex(o)}> /U <${hex(u)}> /OE <${hex(oe)}> /UE <${hex(ue)}> /P ${p} /Perms <${hex(permsOut)}>`,
  ].join(' ');
  return {
    dict,
    async encrypt(data) {
      const iv = await random(16);
      return concat(iv, await aesCbc(fileKey, iv, data, true));
    },
  };
}

const isHexDigit = (c: string) =>
  (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');

const ESCAPES: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12 };

/**
 * A dictionary's text with every string, literal or hex, encrypted and written as hex. The
 * dictionaries are the writer's own, so names and numbers hold no brackets.
 */
export async function encryptStrings(dict: string, encryptor: Encryptor): Promise<string> {
  let out = '';
  let i = 0;
  const encoder = new TextEncoder();
  while (i < dict.length) {
    const char = dict[i] as string;
    if (char === '<' && dict[i + 1] === '<') {
      out += '<<';
      i += 2;
    } else if (char === '<') {
      const close = dict.indexOf('>', i);
      if (close < 0) throw new PdfError('a hex string is not closed');
      let digits = '';
      for (const c of dict.slice(i + 1, close)) if (isHexDigit(c)) digits += c;
      if (digits.length % 2 === 1) digits += '0';
      const bytes = new Uint8Array(digits.length / 2);
      for (let j = 0; j < bytes.length; j++)
        bytes[j] = Number.parseInt(digits.slice(j * 2, j * 2 + 2), 16);
      out += `<${hex(await encryptor.encrypt(bytes))}>`;
      i = close + 1;
    } else if (char === '(') {
      const bytes: number[] = [];
      let depth = 1;
      i += 1;
      while (i < dict.length) {
        const c = dict[i] as string;
        if (c === '\\') {
          const next = dict[i + 1] ?? '';
          if (next >= '0' && next <= '7') {
            let digits = '';
            while (
              digits.length < 3 &&
              (dict[i + 1 + digits.length] ?? '8') <= '7' &&
              (dict[i + 1 + digits.length] ?? '') >= '0'
            ) {
              digits += dict[i + 1 + digits.length];
            }
            bytes.push(Number.parseInt(digits, 8) & 255);
            i += 1 + digits.length;
            continue;
          }
          if (next === '\n' || next === '\r') {
            i += next === '\r' && dict[i + 2] === '\n' ? 3 : 2;
            continue;
          }
          bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
          i += 2;
          continue;
        }
        if (c === '(') depth += 1;
        if (c === ')' && --depth === 0) break;
        bytes.push(...encoder.encode(c));
        i += 1;
      }
      if (depth !== 0) throw new PdfError('a literal string is not closed');
      out += `<${hex(await encryptor.encrypt(Uint8Array.from(bytes)))}>`;
      i += 1;
    } else {
      out += char;
      i += 1;
    }
  }
  return out;
}
