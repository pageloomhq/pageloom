import { describe, expect, test } from 'bun:test';
import { unzlibSync } from 'fflate';
import {
  checkEncryption,
  createEncryptor,
  encryptStrings,
  passwordHash,
  permissionBits,
} from './encrypt';
import { latin1 } from './test-pdf';
import { createPdfWriter } from './writer';

const buf = (bytes: Uint8Array) => bytes as Uint8Array<ArrayBuffer>;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const unhex = (text: string) => Uint8Array.from(Buffer.from(text, 'hex'));
const seed = new Uint8Array(32).fill(7);

async function decrypt(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key), 'AES-CBC', false, ['decrypt']);
  const iv = data.subarray(0, 16);
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-CBC', iv: buf(iv) }, k, buf(data.subarray(16))),
  );
}

describe('password hashes', () => {
  // Answers from pypdf's AlgV5.calculate_hash, an independent implementation of algorithm 2.B.
  test('match another implementation for the user and the owner', async () => {
    const user = await passwordHash(new TextEncoder().encode('user-pw'), unhex('0001020304050607'));
    expect(hex(user)).toBe('64968c1ba06f4d5c9f4fc05912afb86c3a329c4deb7b0740ce44339b314249f6');
    const udata = Uint8Array.from({ length: 48 }, (_, i) => i);
    const owner = await passwordHash(
      new TextEncoder().encode('owner-pw'),
      unhex('08090a0b0c0d0e0f'),
      udata,
    );
    expect(hex(owner)).toBe('32ca317b947eb557e101575e84c1d59289d4c3eedb42a1f19eac3090620d5f52');
  });
});

describe('permissions', () => {
  test('set the bits of each permission over the reserved ones', () => {
    expect(permissionBits([])).toBe(0xfffff2c0 | 0);
    expect(permissionBits(['print'])).toBe(0xfffffac4 | 0);
    expect(permissionBits(['print', 'copy', 'modify', 'annotate'])).toBe(-4);
  });

  test('bad options are refused before anything is written', () => {
    expect(() => checkEncryption({ ownerPassword: '' })).toThrow('owner password');
    expect(() => checkEncryption({ ownerPassword: 'a\u0001' })).toThrow('control character');
    expect(() => checkEncryption({ ownerPassword: 'a', permissions: ['fly' as never] })).toThrow(
      'unknown permission',
    );
    expect(() => checkEncryption({ ownerPassword: 'a', seed: new Uint8Array(4) })).toThrow('seed');
  });
});

describe('strings in dictionaries', () => {
  test('literal and hex strings become encrypted hex; dictionaries stay', async () => {
    const encryptor = await createEncryptor({ ownerPassword: 'o', seed });
    const out = await encryptStrings('/A <<  /T (a\\(b\\)\\101) /H <FEFF0041> >>', encryptor);
    expect(out.startsWith('/A <<  /T <')).toBe(true);
    expect(out.endsWith('> >>')).toBe(true);
    expect(out).not.toContain('(');
  });
});

describe('an encrypted file', () => {
  const write = async (encryption: Parameters<typeof createEncryptor>[0]) => {
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(new Uint8Array(chunk)), {
      fonts: [],
      subsetter: new Uint8Array(0),
      metadata: { title: 'Plans' },
      encryption,
    });
    await writer.addPage({
      pageSize: { width: 100, height: 100 },
      commands: [
        {
          op: 'path',
          path: { segments: [['M', 10, 20], ['L', 40, 20], ['L', 40, 60], ['Z']] },
          fill: { kind: 'solid', color: [1, 0, 0] },
        },
      ],
      resources: { fonts: [], images: [] },
    } as never);
    await writer.finish();
    return Buffer.concat(chunks);
  };

  test('opens with the user password: the key from UE reads the streams', async () => {
    const file = await write({ userPassword: 'u', ownerPassword: 'o', seed });
    const text = latin1(file);
    expect(text).toContain('/Filter /Standard /V 5 /R 6');
    expect(text).toMatch(/trailer\n<< .*\/Encrypt \d+ 0 R/);
    expect(text).not.toContain('Plans');
    const u = unhex(/\/U <([0-9A-Fa-f]+)>/.exec(text)?.[1] ?? '');
    const ue = unhex(/\/UE <([0-9A-Fa-f]+)>/.exec(text)?.[1] ?? '');
    const password = new TextEncoder().encode('u');
    expect(hex(await passwordHash(password, u.subarray(32, 40)))).toBe(hex(u.subarray(0, 32)));
    const key = await passwordHash(password, u.subarray(40, 48));
    const k = await crypto.subtle.importKey('raw', buf(key), 'AES-CBC', false, ['decrypt']);
    // UE has no padding: decrypt it with a padding block made for it.
    const fileKey = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-CBC', iv: new Uint8Array(16) },
        k,
        Buffer.concat([ue, await padBlock(key, ue.subarray(16))]),
      ),
    );
    // The first stream is the page's content.
    const start = file.indexOf('stream\n') + 7;
    const length = Number(/\/Length (\d+) >>\nstream/.exec(text)?.[1]);
    const content = latin1(
      unzlibSync(await decrypt(fileKey, file.subarray(start, start + length))),
    );
    expect(content).toContain('1 0 0 rg\n10 80 m');
  });

  test('the same seed gives the same bytes; without one, files differ', async () => {
    expect(
      (await write({ ownerPassword: 'o', seed })).equals(await write({ ownerPassword: 'o', seed })),
    ).toBe(true);
    expect((await write({ ownerPassword: 'o' })).equals(await write({ ownerPassword: 'o' }))).toBe(
      false,
    );
  });
});

/** The block AES-CBC decryption expects after `last`: PKCS#7 padding of 16, encrypted. */
async function padBlock(key: Uint8Array, last: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key), 'AES-CBC', false, ['encrypt']);
  const out = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-CBC', iv: buf(last) }, k, new Uint8Array(0)),
  );
  return out;
}
